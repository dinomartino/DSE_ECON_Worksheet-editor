import { beforeAll, describe, expect, it } from 'vitest';
import { presetFor, THINKING_ROOM } from '@/ai/providers';
import { AiError } from '@/ai/types';
import { essayDiscussLine, referencedSources, sourceLetter } from '@/model/drq';
import { createStructuredQuestion, createWorksheet } from '@/model/factories';
import { groupPoints, isStandardEc, routeGroups, schemeMax, schemeMismatch, schemeRoutes } from '@/model/markScheme';
import { questionMarks } from '@/model/marks';
import { migrate, serializeWorksheet } from '@/model/migrations';
import { plain } from '@/model/text';
import type { ContentBlock, SourceBlock, StructuredQuestion } from '@/model/types';
import { buildCorpusIndex } from '@/questionStudio/nearCopy';
import { loadGlossary } from '@/glossary/load';
import type { Glossary } from '@/glossary/types';
import { fakeGlossary } from '@/translate/fakeGlossary';
import { scriptedClient } from '@/translate/testKit';
import { answerProblems, askedCount } from './answers';
import { drqBuild, drqQuestion, essayGroups, essayScheme } from './build';
import { copiedRuns, copyIndex } from './copy';
import { tidyCredit, VIEWS_CREDIT } from './credit';
import { sourceProblems, wordProblems } from './data';
import { applyDrqEdit, parseDrqEdit } from './edit';
import { DRQ_NOTES_TOKENS, drqDraftJob, drqEditJob, drqPlanJob, drqWriteJob } from './estimate';
import { drqText } from './exampleText';
import { figureMismatch, figuresIn } from './numbers';
import { buildEditRequest, buildPlanRequest, buildWriteRequest, DRQ_NOTES_RULE, DRQ_EDIT_SCHEMA, DRQ_EDIT_TASK_MARKER, DRQ_PLAN_SCHEMA, DRQ_PLAN_TASK_MARKER, DRQ_WRITE_SCHEMA, DRQ_WRITE_TASK_MARKER, planOutputTokens, writeOutputTokens } from './prompt';
import { editDrq, planDrq, writeDrq } from './run';
import type { BiDraft, DrqDraft, DrqExample, DrqPlan, DrqRequest, SourceDraft } from './types';
import { checkDrq, checkPlan, comparedNotes, drqTotal, parseDrqReply, parsePlanReply, type DrqCheckContext } from './validate';

/**
 * The DRQ writer's engine (k-0855, plan k-0830 § 2 Phase 2a). Every example here is made up
 * (a fictional town, invented figures): no real DRQ until the bank's whole DRQs land (1b),
 * nothing from a real paper. The model is a scripted fake; nothing is sent anywhere.
 */

const preset = presetFor('gemini');
const signal = () => new AbortController().signal;
const B = (en: string, zh = ''): { en: string; zh: string } => ({ en, zh });
const NONE = B('');

/** The real EDB terms, for the copied-words check; loaded once, as its first load is slow on a busy machine. */
let glossary: Glossary;
beforeAll(async () => {
  glossary = await loadGlossary({ choices: {}, related: {} });
}, 60_000);

/** An empty source of `kind`: every field present, as the schema makes the model write it. */
const blankSource = (letter: string, kind: SourceDraft['kind']): SourceDraft => ({
  letter,
  kind,
  caption: NONE,
  paragraphs: [],
  table: [],
  chart: { categories: [], series: [], yTitle: NONE, xTitle: NONE },
  views: [],
  issue: NONE,
  picture: '',
  credit: NONE,
  facts: [],
  illustrative: false,
});

const point = (en: string, zh: string, marks: number) => ({ text: B(en, zh), marks, alternatives: [] });
const need = (source: string, en: string, zh: string) => ({ source, words: B(en, zh) });
const scheme = (...points: Array<ReturnType<typeof point>>) => ({ groups: [{ heading: NONE, each: 0, take: 0, max: 0, points }] });

/** A made-up DRQ on shop rents in the fictional town of Maple Bay: 4 sources, 28 marks. */
function goodDraft(): DrqDraft {
  return {
    intro: B('Study the following sources about shop rents in Maple Bay.', '細閱以下有關楓灣店鋪租金的資料。'),
    facts: [
      { id: 'F1', text: B('Average monthly shop rent was $320 per square metre in 2023 and $368 in 2024.', '2023年平均每月店鋪租金為每平方米$320，2024年為$368。'), origin: 'brief', from: '' },
      { id: 'F2', text: B('Vacancy rates were 6.5% in 2023 and 4.2% in 2024.', '空置率在2023年為6.5%，2024年為4.2%。'), origin: 'brief', from: '' },
    ],
    sources: [
      {
        ...blankSource('A', 'table'),
        caption: B('Average monthly shop rent in Maple Bay', '楓灣平均每月店鋪租金'),
        table: [
          [NONE, B('2023', '2023'), B('2024', '2024')],
          [B('Rent ($ per square metre)', '租金（每平方米$）'), B('320', '320'), B('368', '368')],
        ],
        facts: ['F1'],
      },
      {
        ...blankSource('B', 'barChart'),
        caption: B('Shop vacancy rate', '店鋪空置率'),
        chart: { categories: [B('2023', '2023'), B('2024', '2024')], series: [{ label: B('Vacancy rate', '空置率'), values: [6.5, 4.2] }], yTitle: B('%', '%'), xTitle: B('Year', '年份') },
        facts: ['F2'],
      },
      {
        ...blankSource('C', 'text'),
        caption: B('A news extract', '新聞摘錄'),
        paragraphs: [B('Many small restaurants in Maple Bay say that higher rents have pushed them to raise menu prices.', '楓灣不少小型食肆表示，租金上升迫使他們提高餐牌價格。')],
        credit: B('Adapted from Maple Bay Daily, 1 May 2025', '改編自《楓灣日報》，2025年5月1日'),
      },
      {
        ...blankSource('D', 'views'),
        caption: B('Views on a rent cap', '對租金上限的意見'),
        views: [
          { who: B('A shop owner', '一名店主'), says: B('A cap on rents would save my business.', '租金上限可以救活我的生意。') },
          { who: B('A landlord', '一名業主'), says: B('A cap would make me rent out fewer shops.', '租金上限會令我減少出租店鋪。') },
        ],
      },
    ],
    parts: [
      { sources: ['A'], needs: [need('A', '320 in 2023, 368 in 2024', '2023年320，2024年368')], keyPoint: 'C.ped', text: B('Calculate the percentage change in the average rent from 2023 to 2024.', '計算2023年至2024年平均租金的百分比變化。'), marks: 2, scheme: scheme(point('(368 − 320) ÷ 320 × 100% = 15%', '(368 − 320) ÷ 320 × 100% = 15%', 2)), subParts: [] },
      { sources: ['A', 'B'], needs: [need('A', 'Rent', '租金'), need('B', 'Vacancy rate', '空置率')], keyPoint: 'C.ped', text: B('Explain how the change in the vacancy rate is related to the change in rent.', '解釋空置率的變化與租金變化的關係。'), marks: 4, scheme: scheme(point('Demand for shops rose', '對店鋪的需求上升', 2), point('so rent rose and vacancy fell', '因此租金上升而空置率下降', 2)), subParts: [] },
      { sources: ['C'], needs: [need('C', 'raise menu prices', '提高餐牌價格')], keyPoint: 'C.ped', text: B('With the aid of a diagram, explain the effect of higher rents on menu prices.', '試以圖解釋租金上升對餐牌價格的影響。'), marks: 4, scheme: scheme(point('Correct diagram: S shifts left', '正確圖表：供應曲線向左移', 2), point('Price rises', '價格上升', 2)), subParts: [] },
      { sources: ['D'], needs: [need('D', 'A cap would make me rent out fewer shops', '租金上限會令我減少出租店鋪')], keyPoint: 'C.ped', text: B('Do you agree with the landlord? Explain.', '你是否同意該業主？試加以解釋。'), marks: 4, scheme: scheme(point('Yes: a cap below equilibrium', '同意：上限低於均衡', 2), point('quantity supplied falls', '供應量下降', 2)), subParts: [] },
    ],
    essay: {
      sources: ['A', 'B', 'C', 'D'],
      keyPoint: 'C.ped',
      marks: 14,
      aim: B('help small shops', '協助小商店'),
      lead: B('Suppose the Government is considering two strategies to help small shops.', '假設政府正考慮兩項策略以協助小商店。'),
      options: [
        { who: B('Strategy 1', '策略一'), says: B('A cap on shop rents', '設立店鋪租金上限') },
        { who: B('Strategy 2', '策略二'), says: B('A rent subsidy paid to tenants', '向租戶發放租金津貼') },
      ],
      discuss: B('which strategy is more effective, in terms of shop costs and government spending.', '就商店成本及政府開支方面，哪項策略較為有效。'),
      criteria: [
        {
          name: B('shop costs', '商店成本'),
          options: [
            { points: [B('A lower rent cuts costs', '租金下降減低成本'), B('but fewer shops are for rent', '但可供出租的店鋪減少')], sources: ['A', 'D'] },
            { points: [B('Part of the subsidy goes to landlords as rent rises', '租金上升，部分津貼落入業主手中')], sources: ['B'] },
          ],
          better: 1,
          why: B('its tenants pay less for certain', '租戶必定少付租金'),
        },
        {
          name: B('government spending', '政府開支'),
          options: [
            { points: [B('Little spending is needed', '所需開支不多')], sources: [] },
            { points: [B('Spending rises with the number of tenants', '開支隨租戶數目上升')], sources: [] },
          ],
          better: 0,
          why: B('on how many tenants apply', '取決於申請的租戶數目'),
        },
      ],
      either: [B('It lowers rent at once', '即時降低租金'), B('It leaves the number of shops unhurt', '不會令店鋪數目減少')],
    },
    after: [],
  };
}

const ctx = (over: Partial<DrqCheckContext> = {}): DrqCheckContext => ({
  sides: ['en', 'zh'],
  glossary: null,
  corpus: null,
  text: 'A DRQ on shop rents. Rent $320 per square metre in 2023, $368 in 2024; vacancy 6.5% then 4.2%.',
  news: false,
  ...over,
});
const codes = (draft: DrqDraft, over: Partial<DrqCheckContext> = {}) => checkDrq(draft, ctx(over)).notes.map((n) => n.code);

function goodPlan(): DrqPlan {
  const part = (keyPoint: string, sources: string[], marks: number) => ({ keyPoint, sources, marks, asks: 'Explain …', needs: 'The rent in both years' });
  return {
    theme: B('Shop rents in Maple Bay', '楓灣店鋪租金'),
    sources: [
      { letter: 'A', kind: 'table', caption: B('Average rent', '平均租金'), shows: 'Rent in two years', origin: 'brief' },
      { letter: 'B', kind: 'barChart', caption: B('Vacancy rate', '空置率'), shows: 'Vacancy', origin: 'brief' },
      { letter: 'C', kind: 'text', caption: B('A news extract', '新聞摘錄'), shows: 'Restaurants raise prices', origin: 'illustrative' },
      { letter: 'D', kind: 'views', caption: B('Views', '意見'), shows: 'Owner and landlord', origin: 'illustrative' },
    ],
    parts: [part('C.ped', ['A'], 2), part('C.ped', ['A', 'B'], 4), part('C.ped', ['C'], 4), part('C.ped', ['D'], 4)],
    essay: { ...part('C.ped', ['A', 'B', 'C', 'D'], 14), aim: B('help small shops', '協助小商店'), criteria: [B('shop costs', '商店成本'), B('government spending', '政府開支')] },
    after: [],
  };
}

const request = (over: Partial<DrqRequest> = {}): DrqRequest => ({ text: 'A DRQ on shop rents, 28 marks', sides: ['en', 'zh'], examples: [], ...over });

/** A made-up whole DRQ, as the bank's whole DRQs (1b) will be: a chart source, a part, an essay. */
function exampleDrq(): DrqExample {
  const q = drqQuestion(goodDraft(), { answerSpace: false });
  return { id: 'MADEUP/P2/Q11', label: 'Made-up DRQ', question: q, marks: 28 };
}

// ---- the plan ----

describe('the plan: sources, parts, key points, marks', () => {
  it('a good plan reads and checks clean apart from its illustrative sources', () => {
    const raw = parsePlanReply(JSON.stringify(goodPlan()))!;
    const checked = checkPlan(raw, { sides: ['en', 'zh'], news: false });
    expect(checked.fails).toEqual([]);
    expect(checked.notes.map((n) => [n.code, n.severity, n.where])).toEqual([
      ['illustrative', 'check', 'Source C'],
      ['illustrative', 'check', 'Source D'],
    ]);
  });

  it('with news input an illustrative source is a red warning (D7)', () => {
    const notes = checkPlan(goodPlan(), { sides: ['en'], news: true }).notes;
    expect(notes.filter((n) => n.code === 'illustrative').map((n) => n.severity)).toEqual(['warn', 'warn']);
  });

  it('a letter that is not there, a source no part uses, an unknown key point, a total out of range', () => {
    const plan = goodPlan();
    plan.parts[3].sources = ['E'];
    plan.parts[0].keyPoint = 'Z.nothing';
    plan.essay.sources = ['A'];
    plan.essay.marks = 10;
    const notes = checkPlan(plan, { sides: ['en'], news: false }).notes.filter((n) => n.code !== 'illustrative');
    expect(notes.map((n) => [n.code, n.where])).toEqual([
      ['keyPoint', '(a)'],
      ['refer', '(d)'],
      ['unused', 'Source D'],
      ['total', undefined],
      ['essay', '(e)'],
    ]);
    expect(notes[3].detail).toBe('Totals 24 marks; HKDSE DRQs carry 26–30');
  });

  it('a total other than asked is noted; letters out of order are noted', () => {
    const plan = goodPlan();
    plan.sources[1].letter = 'C';
    plan.sources[2].letter = 'B';
    const notes = checkPlan(plan, { sides: ['en'], marks: 30, news: false }).notes;
    expect(notes.find((n) => n.code === 'total')?.detail).toBe('Totals 28 marks (asked for 30)');
    expect(notes.filter((n) => n.code === 'letters').map((n) => n.where)).toEqual(['Source C', 'Source B']);
  });

  it('a plan that cannot be followed fails: no sources, no parts, a bad kind, broken marks', () => {
    expect(checkPlan({ ...goodPlan(), sources: [], parts: [] }, { sides: ['en'], news: false }).fails).toEqual(['It has no sources', 'It has no parts before the essay']);
    const raw = parsePlanReply(JSON.stringify({ ...goodPlan(), sources: [{ letter: 'A', kind: 'pie', caption: NONE, shows: '', origin: 'x' }] }))!;
    expect(raw.sources[0].origin).toBe('illustrative');
    const plan = { ...raw, parts: [{ ...raw.parts[0], marks: 1.5 }] };
    expect(checkPlan(plan, { sides: ['en'], news: false }).fails).toEqual(['Source A is of an unknown kind', '(a) marks are not a whole number above 0']);
  });

  it('a picture source is something the teacher adds (amber)', () => {
    const plan = goodPlan();
    plan.sources[2] = { ...plan.sources[2], kind: 'picture', shows: 'A cartoon of a shop with a rent bill' };
    expect(checkPlan(plan, { sides: ['en'], news: false }).notes.find((n) => n.code === 'picture')).toMatchObject({ severity: 'check', where: 'Source C' });
  });
});

// ---- the draft's checks ----

describe('the draft: checked on the computer', () => {
  it('a good draft has no findings and totals 28', () => {
    const checked = checkDrq(goodDraft(), ctx());
    expect(checked.fails).toEqual([]);
    expect(checked.notes).toEqual([]);
    expect(drqTotal(checked.draft)).toBe(28);
  });

  it('every "Refer to" letter exists: one in the sources list or in the words is noted', () => {
    const draft = goodDraft();
    draft.parts[3].sources = ['F'];
    draft.essay.sources = ['A', 'B', 'C'];
    draft.parts[1].text = B('Use Source E to explain how vacancy and rent are related.', '利用資料E解釋空置率與租金的關係。');
    const notes = checkDrq(draft, ctx()).notes;
    expect(notes.filter((n) => n.code === 'refer').map((n) => n.detail)).toEqual([
      '(d) refers to Source F, which is not there',
      '(b) names Source E, which is not there',
      '(d) names Source F, which is not there',
    ]);
    expect(notes.find((n) => n.code === 'unused')?.detail).toBe('No part refers to Source D');
  });

  it('a "Refer to …" the model wrote itself is replaced by the one the paper writes', () => {
    const draft = goodDraft();
    draft.parts[0].text = B('Refer to Source A. Calculate the change.', '參閱資料A。計算變化。');
    const checked = checkDrq(draft, ctx());
    expect(checked.draft.parts[0].text).toEqual(B('Calculate the change.', '計算變化。'));
    const q = drqQuestion(checked.draft, { answerSpace: false });
    expect(plain((q.parts[0].blocks[0] as Extract<ContentBlock, { kind: 'paragraph' }>).text.en)).toBe('Refer to Source A. Calculate the change.');
  });

  it('totals: 26–30 unless asked, the essay 13–14', () => {
    const low = goodDraft();
    low.parts[3].marks = 1;
    low.parts[3].scheme = scheme(point('Yes: fewer shops', '同意：店鋪減少', 1));
    expect(checkDrq(low, ctx()).notes.map((n) => n.detail)).toEqual(['Totals 25 marks; HKDSE DRQs carry 26–30']);
    expect(codes(goodDraft(), { marks: 30 })).toEqual(['total']);
    const essay = goodDraft();
    essay.essay.marks = 12;
    expect(codes(essay)).toEqual(['essay']);
  });

  it('each Source figure traces to a fact it names, or the source is marked illustrative', () => {
    const loose = goodDraft();
    loose.sources[0].table[1][2] = B('380', '380');
    loose.sources[1].facts = [];
    const notes = checkDrq(loose, ctx()).notes.filter((n) => n.code === 'figure');
    expect(notes.map((n) => n.detail)).toEqual([
      'Source A: 380 traces to no fact it names, and it is not marked illustrative',
      'Source B: 6.5, 4.2 trace to no fact it names, and it is not marked illustrative',
    ]);
    const marked = goodDraft();
    marked.sources[1] = { ...marked.sources[1], facts: [], illustrative: true };
    expect(checkDrq(marked, ctx()).notes.map((n) => [n.code, n.severity])).toEqual([['illustrative', 'check']]);
    expect(checkDrq(marked, ctx({ news: true, articles: [{ label: 'Maple Bay Daily', text: 'x' }] })).notes.find((n) => n.code === 'illustrative')?.severity).toBe('warn');
  });

  it('a fact said to come from the brief or an article must state what they state; an official one is checked by the teacher', () => {
    const draft = goodDraft();
    draft.facts[1] = { ...draft.facts[1], origin: 'article' };
    draft.facts.push({ id: 'F3', text: B('There were 1,200 shops in 2024.', '2024年有1,200間店鋪。'), origin: 'official', from: 'Maple Bay Statistics Office, 2024' });
    const notes = checkDrq(draft, ctx({ news: true, articles: [{ label: 'Maple Bay Daily, 1 May 2025', text: 'Vacancy fell to 4.2%.' }] })).notes;
    expect(notes.map((n) => [n.code, n.where, n.severity])).toEqual([
      ['origin', 'F2', 'warn'],
      ['official', 'F3', 'check'],
      ['credit', 'Source B', 'warn'],
    ]);
    expect(notes[0].detail).toBe('F2 says it is from the article, which does not state 6.5');
  });

  it('a source naming a fact that is not there is noted', () => {
    const draft = goodDraft();
    draft.sources[0].facts = ['F9'];
    expect(codes(draft)).toContain('figure');
  });

  it('EN and 中 numbers agree; scale words, quarters and strategy numbers read the same', () => {
    const draft = goodDraft();
    draft.parts[0].text = B('Calculate the change from $320 to $368.', '計算由$320至$386的變化。');
    const notes = checkDrq(draft, ctx()).notes;
    expect(notes.map((n) => n.detail)).toEqual(['(a): English has 368; 中文 has 386, not the other side']);
    expect(figureMismatch('Spending was $1.2 million.', '開支為120萬元。')).toEqual({ onlyEn: [], onlyZh: [] });
    expect(figureMismatch('2024 Q1 and Strategy 1', '2024年第一季及策略一')).toEqual({ onlyEn: [], onlyZh: [] });
    expect(figureMismatch('Rent rose 15%', '租金上升了15%')).toEqual({ onlyEn: [], onlyZh: [] });
    // A month spelled out in English is the same month in digits (the first live news DRQ); a wrong month is not.
    expect(figureMismatch('An October paper', '一份10月提交的文件')).toEqual({ onlyEn: [], onlyZh: [] });
    expect(figureMismatch('An October paper', '一份11月提交的文件')).toEqual({ onlyEn: [], onlyZh: ['11'] });
    expect(figureMismatch('In October', '10月有10間')).toEqual({ onlyEn: [], onlyZh: ['10'] });
    expect(figuresIn('$3,600.5 billion').map((f) => f.value)).toEqual([3600.5e9]);
  });

  it('a sentence copied from an article or an example DRQ is noted, own words are not', () => {
    const article = 'Small restaurant owners across the district complained on Monday that soaring rents had forced them to raise menu prices again.';
    const draft = goodDraft();
    draft.sources[2].paragraphs = [B(`Owners said that ${article.toLowerCase()}`, draft.sources[2].paragraphs[0].zh)];
    const notes = checkDrq(draft, ctx({ articles: [{ label: 'Maple Bay Daily', text: article }] })).notes;
    expect(notes.filter((n) => n.code === 'copied').map((n) => n.where)).toEqual(['Source C']);
    expect(notes.find((n) => n.code === 'copied')?.detail).toContain('the article (Maple Bay Daily)');
    // The same DRQ copied word for word from an example: the extract and the essay lead trip it.
    const copied = checkDrq(goodDraft(), ctx({ examples: [exampleDrq()] })).notes.filter((n) => n.code === 'copied');
    expect(copied.length).toBeGreaterThan(0);
    expect(copied[0].detail).toContain('the example MADEUP/P2/Q11');
    expect(codes(goodDraft(), { articles: [{ label: 'x', text: article }] })).toEqual([]);
  });

  it('a plain statistic of an article is not copying in a finished DRQ; the same words from an example DRQ still are (k-1038, u-7b8u)', () => {
    const stat = 'The seasonally adjusted unemployment rate rose to 3.9% in the third quarter.';
    const draft = goodDraft();
    draft.sources[2].paragraphs = [B(stat, draft.sources[2].paragraphs[0].zh)];
    const found = (more: Partial<DrqCheckContext>) => checkDrq(draft, ctx({ glossary, ...more })).notes.filter((n) => n.code === 'copied');
    const article = { label: 'Maple Bay Daily', text: `${stat} Shops along the pier were busy.` };
    expect(found({ articles: [article] })).toEqual([]);
    expect(found({ news: true, articles: [], neverCopy: [article] })).toEqual([]);
    const example = exampleDrq();
    const said = { ...example, question: drqQuestion(draft, { answerSpace: false }) };
    expect(found({ examples: [said] }).map((n) => n.where)).toContain('Source C');
    // In both: the example's stricter rule holds.
    expect(found({ articles: [article], examples: [said] }).find((n) => n.where === 'Source C')?.detail).toContain('the example MADEUP/P2/Q11');
    // The article given again after a restart is judged the same way.
    const before = checkDrq(draft, ctx({ glossary, news: true, articles: [{ ...article, text: stat, confirmed: true }] })).notes;
    expect(comparedNotes(draft, before, [article], glossary).map((n) => n.code)).not.toContain('copied');
  });

  it('confirmed facts may be used as they stand; the articles behind them are compared while open, and that is said once they are gone', () => {
    const fact = 'Small restaurant owners in the district raised their menu prices because their monthly rents had gone up.';
    const article = { label: 'Maple Bay Daily', text: 'Mr Ko, who runs a noodle shop by the pier, told reporters he had no choice but to charge customers more this spring.' };
    const draft = goodDraft();
    draft.sources[2].paragraphs = [B(fact, draft.sources[2].paragraphs[0].zh)];
    const articles = [{ label: 'Maple Bay Daily', text: fact, confirmed: true as const }];
    const found = (d: DrqDraft, neverCopy?: DrqRequest['neverCopy']) => checkDrq(d, ctx({ news: true, articles, neverCopy })).notes.filter((n) => n.code === 'copied' || n.code === 'notCompared');
    expect(found(draft, [article])).toEqual([]);
    expect(found(draft, [])).toEqual([]);
    expect(found(draft)).toMatchObject([{ code: 'notCompared', severity: 'check' }]);
    draft.sources[2].paragraphs = [B(article.text, draft.sources[2].paragraphs[0].zh)];
    expect(found(draft, [article])).toMatchObject([{ code: 'copied', severity: 'warn', where: 'Source C' }]);
    // The article given again: only what was not compared is looked at.
    const before = checkDrq(draft, ctx({ news: true, articles })).notes;
    const after = comparedNotes(draft, before, [article]);
    expect(after.map((n) => n.code)).toEqual([...before.map((n) => n.code).filter((c) => c !== 'notCompared'), 'copied']);
    expect(comparedNotes(draft, after, [article])).toEqual(after);
  });

  it('an article figure the teacher did not confirm is said to be missing from their facts', () => {
    const draft = goodDraft();
    draft.facts[0] = { ...draft.facts[0], origin: 'article', from: 'Maple Bay Daily' };
    const notes = checkDrq(draft, ctx({ news: true, neverCopy: [], articles: [{ label: 'Maple Bay Daily', text: 'Rents were $320 in 2023.', confirmed: true }] })).notes;
    expect(notes.find((n) => n.code === 'origin')?.detail).toContain('the facts you confirmed do not state 368');
  });

  it('the articles kept to compare with are never sent', () => {
    const asked = { ...request(), plan: goodPlan(), articles: [{ label: 'Maple Bay Daily', text: 'Rents rose.', confirmed: true as const }], neverCopy: [{ label: 'Maple Bay Daily', text: 'SECRET SENTENCE' }] };
    const sent = [buildPlanRequest(asked, null, preset, signal()), buildWriteRequest(asked, null, preset, signal()), buildEditRequest({ ...asked, words: 'Plainer', draft: goodDraft() }, null, preset, signal())];
    for (const r of sent) expect(JSON.stringify(r)).not.toContain('SECRET SENTENCE');
    expect(JSON.parse(sent[0].turns[0].content).articles).toEqual([{ from: 'Maple Bay Daily', text: 'Rents rose.' }]);
  });

  it('runs of figures only are not copying; short stock phrases are not either', () => {
    const index = copyIndex([{ label: 'x', en: 'In 2023 2024 2025 2026 2027 2028 2029 2030 2031 2032 2033 the rate was', zh: '' }]);
    expect(copiedRuns([{ where: 'Source A', en: 'In 2023 2024 2025 2026 2027 2028 2029 2030 2031 2032 2033 the rate was', zh: '' }], index)).toEqual([]);
  });

  it('words too close to a bank question are noted (the whole-question check)', () => {
    const draft = goodDraft();
    const words = draft.sources[2].paragraphs[0].en + ' ' + draft.parts.map((p) => p.text.en).join(' ');
    const corpus = buildCorpusIndex([{ id: 'DSE2091/P2/Q11', kind: 'bank', en: words, zh: '' }]);
    expect(checkDrq(draft, ctx({ sides: ['en'], corpus })).notes.map((n) => n.code)).toContain('nearCopy');
  });

  it('EDB terms: 中文 deny-forms fixed in place', () => {
    const draft = goodDraft();
    draft.parts[1].text = B('Explain why supply of shops rises.', '解釋為何店鋪的供給增加。');
    const checked = checkDrq(draft, ctx({ glossary: fakeGlossary() }));
    expect(checked.draft.parts[1].text.zh).toContain('供應');
    expect(checked.draft.parts[1].text.zh).not.toContain('供給');
  });

  it('a chart the editor cannot draw whole is noted, a picture is the teacher\'s to add', () => {
    const draft = goodDraft();
    draft.sources[1].chart.series[0].values = [6.5];
    draft.sources.push({ ...blankSource('E', 'picture'), picture: 'A cartoon of a landlord' });
    draft.essay.sources.push('E');
    const notes = checkDrq(draft, ctx()).notes;
    expect(notes.map((n) => [n.code, n.severity])).toEqual([
      ['chart', 'warn'],
      ['picture', 'check'],
    ]);
  });

  it('what cannot be built fails: no sources, an empty source, broken marks, no essay question', () => {
    expect(checkDrq({ ...goodDraft(), sources: [], parts: [] }, ctx()).fails).toEqual(['It has no sources', 'It has no parts before the essay']);
    const bad = goodDraft();
    bad.sources[0].table = [];
    bad.sources[1].chart.series = [];
    bad.sources[3].views = [];
    bad.parts[0].marks = 1.5;
    bad.essay.discuss = B('', '');
    expect(checkDrq(bad, ctx()).fails).toEqual([
      'Source A (a table) has no rows of figures',
      'Source B (a chart) has no figures',
      'Source D has no views',
      'Part (a) marks are not a whole number above 0',
      'The essay (e) has no question (English)',
      'The essay (e) has no question (中文)',
    ]);
    const unknown = parseDrqReply(JSON.stringify({ ...goodDraft(), sources: [{ ...blankSource('A', 'table'), kind: 'pie' }] }))!;
    expect(checkDrq(unknown, ctx()).fails).toContain('Source A is of an unknown kind');
  });

  it('a side the paper does not print is dropped, printed labels stripped', () => {
    const draft = goodDraft();
    draft.parts[0].text = B('(a) Calculate the change.', '(a) 計算變化。');
    draft.sources[0].caption = B('Source A: Rents', '資料A：租金');
    const checked = checkDrq(draft, ctx({ sides: ['en'] }));
    expect(checked.draft.parts[0].text).toEqual(B('Calculate the change.', ''));
    expect(checked.draft.sources[0].caption).toEqual(B('Rents', ''));
  });

  it('a reply that is not the JSON asked for reads as nothing', () => {
    expect(parseDrqReply('Sorry.')).toBeNull();
    expect(parseDrqReply('{"sources":[]}')).toBeNull();
    expect(parsePlanReply('[1,2]')).toBeNull();
  });
});

// ---- a real choice, needed sources, a key that answers, data that holds (k-0830) ----

describe('the essay is a real choice', () => {
  const choice = (change: (e: DrqDraft['essay']) => void) => {
    const draft = goodDraft();
    change(draft.essay);
    return checkDrq(draft, ctx()).notes.filter((n) => n.code === 'choice');
  };

  it('its aim and every criterion are stated, and the question prints them', () => {
    expect(choice((e) => { e.aim = NONE; }).map((n) => n.detail)).toEqual(['(e) states no aim for the two strategies']);
    expect(choice((e) => { e.aim = B('cut inflation', '壓抑通脹'); }).map((n) => n.detail)).toEqual(['(e) does not print its aim: "cut inflation"']);
    expect(choice((e) => { e.criteria.length = 1; }).map((n) => n.detail)).toEqual(['(e) compares the strategies by 1 criterion; it needs 2–4']);
    expect(choice((e) => { e.criteria[1].name = B('equity', '公平'); }).map((n) => n.detail)).toEqual(['(e) does not print the criterion "equity"']);
    // One language forgetting it is enough.
    expect(choice((e) => { e.criteria[1].name.zh = '公平'; })).toHaveLength(1);
  });

  it('both strategies stand under every criterion, each with a source and a case, and a verdict', () => {
    expect(choice((e) => { e.criteria[1].options[1].points = []; }).map((n) => n.detail)).toEqual(['(e) says nothing of Strategy 2 under "government spending"']);
    expect(choice((e) => { e.criteria[1].why = NONE; }).map((n) => n.detail)).toEqual(['(e) does not say which strategy does better under "government spending"']);
    expect(choice((e) => { e.criteria[0].options[1].sources = []; }).map((n) => n.detail)).toEqual(['(e) gives Strategy 2 no support from any source']);
    expect(choice((e) => { e.criteria[0].options[1].sources = ['B', 'H']; }).map((n) => n.detail)).toEqual(['(e) uses Source H under "shop costs", which is not there']);
    expect(choice((e) => { e.either.pop(); }).map((n) => n.detail)).toEqual(['(e) has no case for Strategy 2: the key should accept either, well argued']);
  });

  it('a strategy that wins every criterion is amber', () => {
    expect(choice((e) => { e.criteria[1].better = 1; })).toEqual([{ code: 'choice', severity: 'check', where: '(e)', detail: '(e) is not much of a choice: Strategy 1 does better under every criterion', zh: '(e)算不上真正的選擇：策略一在每項準則都較佳' }]);
  });

  it('the key prints the grid: each strategy with its sources, which does better, and the case for either', () => {
    const groups = essayGroups(goodDraft().essay);
    expect(groups.map((g) => g.heading.en)).toEqual(['shop costs', 'government spending', 'Conclusion (accept a well-argued case for either strategy)']);
    expect(groups[0].points.map((p) => p.en)).toEqual([
      'Strategy 1: A lower rent cuts costs',
      'Strategy 1: but fewer shops are for rent (Sources A, D)',
      'Strategy 2: Part of the subsidy goes to landlords as rent rises (Source B)',
      'Strategy 1 does better: its tenants pay less for certain',
    ]);
    expect(groups[1].points.at(-1)).toEqual(B('It depends: on how many tenants apply', '視乎情況：取決於申請的租戶數目'));
    expect(groups[0].points[1].zh).toBe('策略一：但可供出租的店鋪減少（資料A、D）');
    // A paper in one language gets no words in the other.
    const en = essayGroups(checkDrq(goodDraft(), ctx({ sides: ['en'] })).draft.essay);
    expect(en.flatMap((g) => [g.heading, ...g.points]).every((t) => t.zh === '')).toBe(true);
  });

  it('the plan states them too, and what each part needs', () => {
    const plan = goodPlan();
    plan.parts[1].needs = '';
    plan.essay.aim = NONE;
    plan.essay.criteria = [];
    const notes = checkPlan(plan, { sides: ['en', 'zh'], news: false }).notes.filter((n) => n.code !== 'illustrative');
    expect(notes.map((n) => [n.code, n.where])).toEqual([['evidence', '(b)'], ['choice', '(e)'], ['choice', '(e)']]);
    const read = parsePlanReply(JSON.stringify(goodPlan()))!;
    expect(read).toEqual(goodPlan());
    expect(parseDrqReply(JSON.stringify(goodDraft()))).toEqual(goodDraft());
  });
});

describe('every part needs its sources', () => {
  const evidence = (change: (d: DrqDraft) => void) => {
    const draft = goodDraft();
    change(draft);
    return checkDrq(draft, ctx()).notes.filter((n) => n.code === 'evidence').map((n) => [n.severity, n.detail]);
  };

  it('a part that names nothing, or something from a source it does not refer to', () => {
    expect(evidence((d) => { d.parts[0].needs = []; })).toEqual([['warn', '(a) does not say which figure or sentence of its sources it needs']]);
    expect(evidence((d) => { d.parts[0].needs = [need('B', '4.2', '4.2')]; })).toEqual([['warn', '(a) needs something from Source B, which it does not refer to']]);
  });

  it('a figure the source does not print is red; words it does not print are amber', () => {
    expect(evidence((d) => { d.parts[0].needs = [need('A', '368 and 412', '368及412')]; })).toEqual([['warn', '(a) needs 412 from Source A, which does not print it']]);
    // A chart's values count as printed.
    expect(evidence((d) => { d.parts[1].needs = [need('B', 'Vacancy fell to 4.2%', '空置率跌至4.2%')]; })).toEqual([]);
    expect(evidence((d) => { d.parts[2].needs = [need('C', 'menu prices were cut', '餐牌減價')]; })).toEqual([['check', '(c) needs words Source C does not print: "menu prices were cut"']]);
  });

  it('a key that never takes up what the part needs is amber', () => {
    expect(evidence((d) => { d.parts[2].scheme = scheme(point('Draw a diagram and explain it', '繪圖並加以解釋', 4)); })).toEqual([
      ['check', '(c): the key does not seem to use what it needs from Source C: "raise menu prices"'],
    ]);
  });
});

describe('the key answers the question', () => {
  const ask = (en: string, key: string[]) => answerProblems({ question: B(en), key: key.map((k) => B(k)), points: key.length }, ['en']).map((p) => p.detail);
  const askZh = (zh: string, key: string[]) => answerProblems({ question: B('', zh), key: key.map((k) => B('', k)), points: key.length }, ['zh']).map((p) => p.detail);

  it.each([
    ['Explain the effect on output in the long run.', 'AD rises and so does output', 'LRAS shifts right, so output rises'],
    ['With the aid of a supply-demand diagram, explain the change in price.', 'Price rises', 'S shifts left, so price rises'],
    ['Calculate the change in total revenue.', 'Total revenue rises', '12 × 5 − 10 × 4 = 20'],
    ['Explain why the external cost of traffic makes the outcome inefficient.', 'Congestion makes people late', 'Marginal social cost is above marginal private cost'],
  ])('%s', (question, bad, good) => {
    expect(ask(question, [bad])).toHaveLength(1);
    expect(ask(question, [good])).toEqual([]);
  });

  it('the same in 中文', () => {
    expect(askZh('試以圖解釋價格的變化。', ['價格上升'])).toEqual(['asks for a diagram; the key has none']);
    expect(askZh('試以圖解釋價格的變化。', ['供應曲線向左移，價格上升'])).toEqual([]);
    expect(askZh('解釋對長期產出的影響。', ['總需求上升'])).toHaveLength(1);
    expect(askZh('解釋交通擠塞的外部成本如何影響效率。', ['社會成本高於私人成本'])).toEqual([]);
    expect(askZh('舉出兩個原因。', ['租金上升'])).toEqual(['asks for 2; the key has 1 point']);
  });

  it('TWO reasons need two points; things already named are not counted', () => {
    expect(ask('Give TWO possible reasons for the fall.', ['Income fell'])).toEqual(['asks for 2; the key has 1 point']);
    expect(ask('Give TWO possible reasons for the fall.', ['Income fell', 'Tastes changed', 'A substitute got cheaper'])).toEqual([]);
    expect(askedCount(B('Which of the two effects is larger?', '該兩項影響中哪項較大？'))).toBe(0);
  });

  it('what only looks like asking is left alone', () => {
    expect(ask('Describe the diagram in Source B.', ['Tenants gain'])).toEqual([]);
    expect(ask('Without using a diagram, explain the change.', ['Price rises'])).toEqual([]);
    expect(askZh('毋須以圖輔助，解釋該變化。', ['價格上升'])).toEqual([]);
    expect(askZh('以港元計算的進口價格會如何改變？', ['價格上升'])).toEqual([]);
    expect(askZh('計算進口價格的變化。', ['價格上升'])).toHaveLength(1);
    expect(ask('State one external cost of traffic.', ['Noise'])).toEqual([]);
  });

  it('an externality key without the comparison is amber: HKEAA sometimes argues it by compensation', () => {
    expect(answerProblems({ question: B('Why does the external cost make it inefficient?'), key: [B('Nobody is compensated')], points: 1 }, ['en'])[0].severity).toBe('check');
  });

  it('in a draft it names the part, sub-parts and the essay included', () => {
    const draft = goodDraft();
    draft.parts[2].scheme = scheme(point('Menu prices rise', '餐牌價格上升', 4));
    draft.parts[3] = { ...draft.parts[3], marks: 0, scheme: { groups: [] }, subParts: [
      { text: B('State the view.', '指出該意見。'), marks: 2, scheme: scheme(point('A cap makes shops fewer to rent', '租金上限減少出租店鋪', 2)) },
      { text: B('Explain it in the long run.', '試就長期解釋。'), marks: 2, scheme: scheme(point('Fewer shops', '店鋪減少', 2)) },
    ] };
    draft.essay.lead.en += ' It cares about the long run.';
    const notes = checkDrq(draft, ctx()).notes.filter((n) => n.code === 'answer');
    expect(notes.map((n) => n.where)).toEqual(['(c)', '(d)(ii)', '(e)']);
  });
});

describe('the data holds together and is credited', () => {
  const table = (rows: string[][], letter = 'A'): SourceDraft => ({ ...blankSource(letter, 'table'), table: rows.map((r) => r.map((c) => B(c))) });
  const of = (...rows: string[][]) => sourceProblems([table(rows)]).map((p) => p.detail);

  it('a total row or column is the sum of its figures, rounding allowed', () => {
    expect(of(['', '2023', '2024'], ['Homes', '1,200', '1,350'], ['Shops', '800', '700'], ['Total', '2,000', '2,150'])).toEqual(['Source A: the total under "2024" is 2,150, but the figures add up to 2,050']);
    expect(of(['', 'Homes', 'Shops', 'Total'], ['2024', '3.3', '3.3', '6.7'])).toEqual([]);
    expect(of(['', 'Homes', 'Shops', 'Total'], ['2024', '3.3', '3.3', '7.7'])).toHaveLength(1);
    // "Total revenue" is a quantity of its own, not a sum of the rows over it.
    expect(of(['', '2023'], ['Price ($)', '10'], ['Quantity', '4'], ['Total revenue ($)', '40'])).toEqual([]);
  });

  it('a percentage change matches its levels, in a table', () => {
    expect(of(['', '2023', '2024'], ['Rent ($)', '320', '368'], ['Percentage change', '', '+15%'])).toEqual([]);
    expect(of(['', '2023', '2024'], ['Rent ($)', '320', '368'], ['Change (%)', '–', '13'])).toEqual(['Source A: the change to "2024" is given as 13%, but the figures give 15%']);
    expect(of(['', '2023', '2024', 'Percentage change'], ['Rent', '$400', '$300', '25%'])).toEqual(['Source A: the change of "Rent" is given as 25%, but the figures give −25%']);
    // A growth rate is of something the table may not show.
    expect(of(['', '2023', '2024'], ['Unemployment (%)', '4', '5'], ['GDP growth rate (%)', '2', '3'])).toEqual([]);
  });

  it('…and in a sentence or a working', () => {
    const says = (en: string, zh = '') => wordProblems([{ where: 'Source C', text: B(en, zh) }]).map((p) => p.detail);
    expect(says('Rent rose by 15% from $320 in 2023 to $368 in 2024.', '租金由2023年的$320升至2024年的$368，升幅為15%。')).toEqual([]);
    expect(says('Rent rose by 20% from $320 in 2023 to $368 in 2024.')).toEqual(['Source C: says 20%, but 320 to 368 is 15%']);
    expect(says('', '租金由2023年的$320升至2024年的$368，升幅為20%。')).toHaveLength(1);
    expect(says('Sales fell 25% from 4 to 3 million.')).toEqual([]);
    expect(says('Rent rose 15% from 2023 to 2024. The rate rose from 2% to 5%.')).toEqual([]);
    expect(says('(368 − 320) ÷ 320 × 100% = 15%')).toEqual([]);
    expect(says('(368 − 320) ÷ 320 × 100% = 13%')).toEqual(['Source C: the working comes to 15%, not 13%']);
  });

  it('one row uses one unit; two sources agree on the same thing', () => {
    expect(of(['', '2024', 'Change'], ['Visitors', '5 million', '8%'])).toEqual([]);
    expect(of(['', '2023', '2024'], ['Spending', '$900 million', '$1.1 billion'])).toEqual(['Source A: the row "Spending" mixes units ($ million, $ billion)']);
    const a = table([['', '2023', '2024'], ['Vacancy rate (%)', '6.5', '4.2']]);
    const chart = (values: number[], unit = '%'): SourceDraft => ({ ...blankSource('B', 'barChart'), chart: { categories: [B('2023'), B('2024')], series: [{ label: B('Vacancy rate'), values }], yTitle: B(unit), xTitle: NONE } });
    expect(sourceProblems([a, chart([6.5, 4.2])])).toEqual([]);
    expect(sourceProblems([a, chart([6.5, 2.4])])).toEqual([{ code: 'clash', where: 'Source B', detail: 'Sources A and B disagree on "vacancy rate" for 2024: 4.2 and 2.4', zh: '資料A及B的「vacancy rate」（2024）互相矛盾：4.2 與 2.4' }]);
    expect(sourceProblems([a, chart([65, 42], 'shops')]).map((p) => p.code)).toEqual(['units']);
  });

  it('official figures and an article print their credit; made-up figures credit nobody', () => {
    const credit = (change: (d: DrqDraft) => void) => {
      const draft = goodDraft();
      change(draft);
      return checkDrq(draft, ctx()).notes.filter((n) => n.code === 'credit').map((n) => n.detail);
    };
    const official = (d: DrqDraft) => { d.facts[0] = { ...d.facts[0], origin: 'official', from: 'Maple Bay Statistics Office, 2024' }; };
    expect(credit(official)).toEqual(['Source A prints no credit for its official figures (Maple Bay Statistics Office, 2024)']);
    expect(credit((d) => { official(d); d.sources[0].credit = B('Source: Maple Bay Statistics Office, 2024', '資料來源：楓灣統計處，2024年'); })).toEqual([]);
    expect(credit((d) => { d.sources[1] = { ...d.sources[1], facts: [], illustrative: true, credit: B('Source: Maple Bay Statistics Office', '資料來源：楓灣統計處') }; })).toEqual(["Source B's figures are made up, but its credit names someone"]);
  });

  it('a Source is never credited to the teacher’s notes, news or not (k-1077)', () => {
    const named = (over: (d: DrqDraft) => void, more: Partial<Parameters<typeof checkDrq>[1]> = {}) => {
      const d = goodDraft();
      over(d);
      return checkDrq(d, { ...ctx(), ...more }).notes.filter((n) => n.code === 'credit' && n.detail.includes('teaching notes'));
    };
    const credit = (en: string, zh = '') => (d: DrqDraft) => void (d.sources[0] = { ...d.sources[0], credit: B(en, zh) });
    expect(named(() => {})).toEqual([]);
    expect(named(credit('Adapted from DSEcon Mentor teaching notes'))).toMatchObject([{ where: 'Source A', severity: 'warn' }]);
    expect(named(credit('', '改編自教學筆記'), { news: true })).toHaveLength(1);
    expect(named((d) => void (d.facts[0] = { ...d.facts[0], origin: 'official', from: 'Reference notes' }))).not.toEqual([]);
    // A teacher's own article of that name is theirs to credit.
    expect(named(credit('Adapted from Teaching Notes Weekly'), { news: true, articles: [{ label: 'Teaching Notes Weekly', text: 'Rents rose.' }] })).toEqual([]);
  });

  it('a draft carries these findings beside it', () => {
    const draft = goodDraft();
    draft.parts[0].scheme = scheme(point('(368 − 320) ÷ 320 × 100% = 13%', '(368 − 320) ÷ 320 × 100% = 13%', 2));
    expect(checkDrq(draft, ctx()).notes.map((n) => [n.code, n.where])).toEqual([['percent', '(a)']]);
  });
});

// ---- the built question ----

describe('the draft as the editor\'s own DRQ', () => {
  const built = (answerSpace = false) => drqQuestion(checkDrq(goodDraft(), ctx()).draft, { answerSpace });
  const sources = (q: StructuredQuestion) => q.blocks.filter((b): b is SourceBlock => b.kind === 'source');

  it('an opening line, then Sources A–D through today\'s builders, captioned as the papers', () => {
    const q = built();
    expect(q.blocks.map((b) => b.kind)).toEqual(['paragraph', 'source', 'source', 'source', 'source']);
    const [a, b, c, d] = sources(q);
    expect(sources(q).map((s, i) => sourceLetter(s, i))).toEqual(['A', 'B', 'C', 'D']);
    expect(plain(a.label!.en)).toBe('Source A: Average monthly shop rent in Maple Bay');
    expect(plain(a.label!.zh)).toBe('資料A：楓灣平均每月店鋪租金');
    const table = a.blocks[0] as Extract<ContentBlock, { kind: 'table' }>;
    expect(table.rows.map((r) => r.cells.map((cell) => plain(cell.text.en)))).toEqual([
      ['', '2023', '2024'],
      ['Rent ($ per square metre)', '320', '368'],
    ]);
    const chart = (b.blocks[0] as Extract<ContentBlock, { kind: 'diagram' }>).diagram.chart!;
    expect(chart.kind).toBe('bar');
    expect(chart.series[0].values).toEqual([6.5, 4.2]);
    expect(plain(chart.xTitle!.zh)).toBe('年份');
    expect(c.blocks.map((x) => x.kind)).toEqual(['paragraph']);
    expect(plain(c.footnote!.en)).toBe('Adapted from Maple Bay Daily, 1 May 2025');
    const views = d.blocks[0] as Extract<ContentBlock, { kind: 'table' }>;
    expect(views.rows.map((r) => plain(r.cells[0].text.en))).toEqual(['A shop owner', 'A landlord']);
    expect(views.rows[0].minHeight).toBeGreaterThan(0);
  });

  it('forum, stakeholders, line chart and picture sources build too', () => {
    const draft = goodDraft();
    draft.sources = [
      { ...blankSource('A', 'forum'), caption: B('Online forum'), views: [{ who: B('A tenant:'), says: B('Rents are too high.') }] },
      { ...blankSource('B', 'stakeholders'), caption: B('Who is affected'), issue: B('A rent cap'), views: [{ who: B('Tenants'), says: B('Lower costs.') }] },
      { ...blankSource('C', 'lineChart'), caption: B('Rent index'), chart: { categories: [B('Q1'), B('Q2')], series: [{ label: B('Index'), values: [100, 104] }], yTitle: NONE, xTitle: NONE }, illustrative: true },
      { ...blankSource('D', 'picture'), caption: B('A cartoon'), picture: 'A landlord counting money' },
    ];
    const q = drqQuestion(draft, { answerSpace: false });
    const [a, b, c, d] = sources(q);
    const diagram = (s: SourceBlock) => (s.blocks[0] as Extract<ContentBlock, { kind: 'diagram' }>).diagram;
    expect(diagram(a).forum!.bubbles.map((x) => [x.slot, plain(x.speaker.en)])).toEqual([['topLeft', 'A tenant:']]);
    expect(plain(diagram(b).stakeholder!.issue.en)).toBe('A rent cap');
    expect(diagram(c).chart!.kind).toBe('line');
    expect(diagram(c).chart!.yTitle).toBeUndefined();
    expect(d.blocks.map((x) => x.kind)).toEqual(['paragraph']);
    expect(JSON.stringify(d)).not.toContain('landlord counting');
  });

  it('parts open "Refer to Source X." as the panel reads it, and carry their schemes', () => {
    const q = built();
    expect(q.parts.slice(0, 4).map((p) => referencedSources(p.blocks))).toEqual([['A'], ['A', 'B'], ['C'], ['D']]);
    expect(plain((q.parts[1].blocks[0] as Extract<ContentBlock, { kind: 'paragraph' }>).text.zh)).toBe('參閱資料A及B。解釋空置率的變化與租金變化的關係。');
    for (const p of q.parts.slice(0, 4)) expect(schemeMismatch(p.scheme, p.marks)).toBeUndefined();
  });

  it('the essay: its note, the two-strategy table, the discuss line, unmarked points under content max 12 + HKEAA EC (D5)', () => {
    const essay = built().parts[4];
    expect(plain((essay.blocksBefore![0] as Extract<ContentBlock, { kind: 'paragraph' }>).text.en)).toMatch(/^For part \(e\), candidates are required/);
    expect(essay.blocks.map((b) => b.kind)).toEqual(['paragraph', 'table', 'paragraph']);
    const table = essay.blocks[1] as Extract<ContentBlock, { kind: 'table' }>;
    expect(table.rows.map((r) => r.cells.map((c) => plain(c.text.zh)))).toEqual([
      ['策略一', '設立店鋪租金上限'],
      ['策略二', '向租戶發放租金津貼'],
    ]);
    const discuss = (essay.blocks[2] as Extract<ContentBlock, { kind: 'paragraph' }>).text;
    expect(plain(discuss.en)).toBe(`${plain(essayDiscussLine().en)} which strategy is more effective, in terms of shop costs and government spending.`);
    expect(plain(discuss.zh)).toBe(`${plain(essayDiscussLine().zh)}就商店成本及政府開支方面，哪項策略較為有效。`);
    const scheme = essay.scheme!;
    expect(scheme.contentMax).toBe(12);
    expect(isStandardEc(scheme.ec)).toBe(true);
    expect(scheme.levels).toBeUndefined();
    const points = routeGroups(schemeRoutes(scheme)[0]).flatMap(groupPoints);
    expect(points).toHaveLength(9);
    expect(points.every((p) => p.marks === undefined)).toBe(true);
    expect(schemeMax(scheme)).toBe(14);
    expect(essay.marks).toBe(14);
  });

  it('a 13-mark essay keeps EC 2 over content 11; no points leaves the starter\'s empty group', () => {
    expect(essayScheme({ marks: 13, criteria: [], either: [], options: [] }).contentMax).toBe(11);
    expect(routeGroups(schemeRoutes(essayScheme({ marks: 13, criteria: [], either: [], options: [] }))[0])).toHaveLength(1);
  });

  it('totals 28 derived, tagged with its key points, AI-made, answer space on a booklet only', () => {
    const q = built(true);
    expect(questionMarks(q)).toBe(28);
    expect(q.tags).toEqual(['C.ped']);
    expect(q.aiMade).toBe(true);
    expect(q.parts.every((p) => (p.answerSpace ?? 0) > 0)).toBe(true);
    expect(built(false).parts[0].answerSpace).toBeUndefined();
  });

  it('a part after the essay takes the next letter', () => {
    const draft = goodDraft();
    draft.after = [{ ...draft.parts[0], marks: 2 }];
    const q = drqQuestion(draft, { answerSpace: false });
    expect(q.parts).toHaveLength(6);
    expect(plain((q.parts[4].blocksBefore![0] as Extract<ContentBlock, { kind: 'paragraph' }>).text.en)).toContain('For part (e)');
    expect(referencedSources(q.parts[5].blocks)).toEqual(['A']);
  });

  it('nothing new is stored: it saves and opens again unchanged', () => {
    const q = built(true);
    const ws = { ...createWorksheet(), questions: [q] };
    const back = migrate(JSON.parse(JSON.stringify(serializeWorksheet(ws))));
    expect(back.questions[0]).toEqual(q);
  });

  it('what the store inserts is a structured build', () => {
    const build = drqBuild(goodDraft(), { answerSpace: false });
    expect(build.typeId).toBe('structured');
    expect((build.fill(createStructuredQuestion()) as StructuredQuestion).parts).toHaveLength(5);
  });
});

// ---- the requests ----

/** Strict mode: every object lists all its properties as required and allows no others. */
function strict(schema: unknown, path = '$'): string[] {
  if (!schema || typeof schema !== 'object') return [];
  const s = schema as Record<string, unknown>;
  const out: string[] = [];
  if (s.type === 'object') {
    const props = Object.keys((s.properties ?? {}) as object);
    if (s.additionalProperties !== false) out.push(`${path}: additionalProperties`);
    if (JSON.stringify([...props].sort()) !== JSON.stringify([...((s.required as string[]) ?? [])].sort())) out.push(`${path}: required`);
    for (const [k, v] of Object.entries((s.properties ?? {}) as object)) out.push(...strict(v, `${path}.${k}`));
  }
  if (s.items) out.push(...strict(s.items, `${path}[]`));
  return out;
}

describe('the two requests', () => {
  it('both schemas fit strict mode', () => {
    expect(strict(DRQ_PLAN_SCHEMA)).toEqual([]);
    expect(strict(DRQ_WRITE_SCHEMA)).toEqual([]);
  });

  it('the plan request: its marker, the syllabus, the asked total, the examples with their figures as words', () => {
    const req = buildPlanRequest(request({ examples: [exampleDrq()], marks: 28 }), null, preset, signal());
    expect(req.system.startsWith(DRQ_PLAN_TASK_MARKER)).toBe(true);
    expect(req.schema).toBe(DRQ_PLAN_SCHEMA);
    expect(req.feature).toBe('studio.write');
    const payload = JSON.parse(req.turns[0].content);
    expect(payload).toMatchObject({ task: 'drq-plan', totalMarks: 28, languages: ['en', 'zh'] });
    expect(payload.syllabus.length).toBeGreaterThan(5);
    expect(payload.examples[0].source).toBe('MADEUP/P2/Q11');
    expect(payload.examples[0].en).toContain('[bar chart (%): 2023, 2024 | Vacancy rate: 6.5, 4.2]');
    expect(payload.examples[0].zh).toContain('資料A：');
    expect(payload.articles).toBeUndefined();
  });

  it('both prompts ask for a real choice, needed sources, credited data and a key that answers', () => {
    const plan = buildPlanRequest(request(), null, preset, signal()).system;
    const write = buildWriteRequest({ ...request(), plan: goodPlan() }, null, preset, signal()).system;
    for (const words of [plan, write]) {
      expect(words).toContain('neither wins under every criterion');
      expect(words).toContain('`needs`');
      expect(words).toContain('two sources never give different figures');
    }
    expect(write).toContain('Source: <department>, <year>');
    expect(write).toContain('The scheme answers the question asked');
  });

  it('the write request: the plan, its key points, news, and Try again\'s previous; Any = 26–30', () => {
    const req = buildWriteRequest(
      { ...request(), plan: goodPlan(), previous: goodDraft(), articles: [{ label: 'Maple Bay Daily', text: 'Rents rose.' }], brief: ['Rent $368 in 2024'] },
      null,
      preset,
      signal(),
    );
    expect(req.system.startsWith(DRQ_WRITE_TASK_MARKER)).toBe(true);
    expect(req.schema).toBe(DRQ_WRITE_SCHEMA);
    const payload = JSON.parse(req.turns[0].content);
    expect(payload.totalMarks).toBe('26–30');
    expect(payload.plan.sources).toHaveLength(4);
    expect(payload.keyPoints.map((k: { code: string }) => k.code)).toEqual(['C.ped']);
    expect(payload.articles).toEqual([{ from: 'Maple Bay Daily', text: 'Rents rose.' }]);
    expect(payload.brief).toEqual(['Rent $368 in 2024']);
    expect(payload.previous.parts).toHaveLength(4);
  });

  it('the teacher’s notes: their rule comes last in each prompt, and only when they may come (k-1077)', () => {
    const ways = [
      (notes: { notes?: true }) => buildPlanRequest(request(notes), null, preset, signal()),
      (notes: { notes?: true }) => buildWriteRequest({ ...request(notes), plan: goodPlan() }, null, preset, signal()),
      (notes: { notes?: true }) => buildEditRequest({ text: '', words: 'Make (a) harder', draft: goodDraft(), sides: ['en', 'zh'], examples: [], ...notes }, null, preset, signal()),
    ];
    for (const build of ways) {
      const [off, on] = [build({}), build({ notes: true })];
      expect(off.system).not.toMatch(/notes are never evidence/i);
      expect(on.system).toBe(`${off.system}\n${DRQ_NOTES_RULE}`);
      expect(on.turns).toEqual(off.turns);
    }
  });

  it('every call leaves room to think where the model thinks (k-0992)', () => {
    const [claude, still] = [presetFor('anthropic'), { ...presetFor('anthropic'), thinkingOff: true as const }];
    for (const size of [planOutputTokens, (p: typeof claude) => writeOutputTokens(2, p)]) {
      const answer = size({ ...still, outputCap: 1e6 });
      expect(size({ ...claude, outputCap: 1e6 }) - answer).toBe(THINKING_ROOM);
      expect(size({ ...preset, outputCap: 1e6 }) - answer).toBe(4096);
    }
  });

  it('at most two example DRQs are sent', () => {
    const payload = JSON.parse(buildPlanRequest(request({ examples: [exampleDrq(), exampleDrq(), exampleDrq()] }), null, preset, signal()).turns[0].content);
    expect(payload.examples).toHaveLength(2);
  });

  it('an example\'s text: sources, parts with marks and schemes', () => {
    const text = drqText(exampleDrq().question, 'en');
    expect(text).toContain('Source D: Views on a rent cap');
    expect(text).toContain('(a) Refer to Source A. Calculate the percentage change');
    expect(text).toContain('(2 marks)');
    expect(text).toContain('Marking scheme:');
  });

  it('the estimate grows with the sides and the examples', () => {
    expect(drqDraftJob(2).inputTokens).toBeGreaterThan(drqDraftJob(1).inputTokens);
    expect(drqDraftJob(1, 0).inputTokens).toBeLessThan(drqDraftJob(1).inputTokens);
    expect(drqDraftJob(1).feature).toBe('studio.write');
  });

  it('notes add the same to every call, once each (k-1077)', () => {
    for (const [off, on] of [[drqPlanJob(2, 2, 90), drqPlanJob(2, 2, 90, true)], [drqWriteJob(2, 2, 90), drqWriteJob(2, 2, 90, true)], [drqEditJob(2, 90), drqEditJob(2, 90, true)]]) {
      expect(on).toEqual({ ...off, inputTokens: off.inputTokens + DRQ_NOTES_TOKENS });
    }
    expect(drqDraftJob(1, 2, 0, true).inputTokens - drqDraftJob(1).inputTokens).toBe(2 * DRQ_NOTES_TOKENS);
  });

  it('both calls count the example DRQs they are sent (k-1037)', () => {
    for (const sides of [1, 2]) {
      const plan = drqPlanJob(sides).inputTokens - drqPlanJob(sides, 0).inputTokens;
      const write = drqWriteJob(sides).inputTokens - drqWriteJob(sides, 0).inputTokens;
      expect(plan).toBeGreaterThan(0);
      expect(write).toBe(plan);
      expect(drqDraftJob(sides).inputTokens - drqDraftJob(sides, 0).inputTokens).toBe(plan + write);
      expect(drqEditJob(sides).outputTokens).toBeLessThan(drqWriteJob(sides).outputTokens);
    }
  });
});

// ---- the run (a scripted model; nothing is sent) ----

describe('plan, then write', () => {
  const deps = (replies: Parameters<typeof scriptedClient>[0]) => ({ client: scriptedClient(replies), preset, glossary: null });

  it('a good plan and a good draft come back checked', async () => {
    const plan = await planDrq(request(), deps([JSON.stringify(goodPlan())]), signal());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const d = deps([JSON.stringify(goodDraft())]);
    const out = await writeDrq({ ...request({ text: ctx().text! }), plan: plan.plan }, d, { corpus: null }, signal());
    expect(out).toMatchObject({ ok: true, notes: [], model: 'fake' });
    expect(d.client.requests).toHaveLength(1);
  });

  it('an unreadable or cut-off reply is asked once more, then reported', async () => {
    const again = deps(['not json', JSON.stringify(goodPlan())]);
    expect((await planDrq(request(), again, signal())).ok).toBe(true);
    expect(again.client.requests).toHaveLength(2);
    const cut = deps([{ text: '{"intro"', finish: 'length', dialect: 'openai-jsonSchema', model: 'fake', ms: 1 }]);
    expect(await writeDrq({ ...request(), plan: goodPlan() }, cut, { corpus: null }, signal())).toMatchObject({ ok: false, error: { kind: 'truncated' } });
    expect(cut.client.requests).toHaveLength(2);
  });

  it('a draft or plan that cannot be built comes back as failures, not a question', async () => {
    expect(await writeDrq({ ...request(), plan: goodPlan() }, deps([JSON.stringify({ ...goodDraft(), sources: [], parts: [] })]), { corpus: null }, signal())).toEqual({
      ok: false,
      fails: ['It has no sources', 'It has no parts before the essay'],
      failsZh: ['沒有任何資料', '論述題之前沒有分題'],
      model: 'fake',
    });
    expect(await planDrq(request(), deps([JSON.stringify({ ...goodPlan(), sources: [] })]), signal())).toEqual({ ok: false, fails: ['It has no sources'], failsZh: ['沒有任何資料'], model: 'fake' });
  });

  it('a provider error or a safety stop is reported, never thrown', async () => {
    const thrown = deps([new AiError({ kind: 'quota', provider: 'gemini', message: 'quota' } as never)]);
    expect((await planDrq(request(), thrown, signal())).ok).toBe(false);
    const safety = deps([{ text: '', finish: 'safety', dialect: 'openai-jsonSchema', model: 'fake', ms: 1 }]);
    expect(await writeDrq({ ...request(), plan: goodPlan() }, safety, { corpus: null }, signal())).toMatchObject({ ok: false, error: { kind: 'safety' } });
  });

  it('news input makes an illustrative source red in the plan', async () => {
    const out = await planDrq(request({ articles: [{ label: 'Maple Bay Daily', text: 'Rents rose 15%.' }] }), deps([JSON.stringify(goodPlan())]), signal());
    expect(out.ok && out.notes.filter((n) => n.code === 'illustrative').every((n) => n.severity === 'warn')).toBe(true);
  });
});

// ---- a change to a written DRQ (k-1037) ----

describe('changing a written DRQ', () => {
  const NO_EDIT = { intro: [], facts: [], dropFacts: [], sources: [], dropSources: [], sourceOrder: [], parts: [], essay: [], dropParts: [], partOrder: [] };
  type Reply = { [K in keyof typeof NO_EDIT]?: unknown[] };
  const reply = (over: Reply) => JSON.stringify({ ...NO_EDIT, ...over });
  const edited = (over: Reply, draft = goodDraft()) => applyDrqEdit(draft, parseDrqEdit(reply(over))!);
  const newPart = (text: string, sources = ['A']) => ({ ...goodDraft().parts[0], sources, needs: sources.map((s) => need(s, 'x', 'x')), text: B(text, text) });

  it('what the reply leaves out stays word for word', () => {
    expect(edited({})).toEqual(goodDraft());
    const part = { ...goodDraft().parts[2], text: B('Explain why menu prices rose.', '解釋餐牌價格上升的原因。') };
    const want = goodDraft();
    want.parts[2] = part;
    expect(edited({ parts: [{ at: 'c', part }] })).toEqual(want);
    // However the letter is written.
    expect(edited({ parts: [{ at: '(c)', part }] })).toEqual(want);
  });

  it('the opening, a fact, a source and the essay change alone', () => {
    const draft = goodDraft();
    const fact = { ...draft.facts[0], origin: 'official' as const, from: 'Rating Office, 2024' };
    const source = { ...draft.sources[1], caption: B('Empty shops', '空置店鋪') };
    const essay = { ...draft.essay, marks: 12 };
    expect(edited({ intro: [B('Read these.', '細閱資料。')], facts: [fact], sources: [source], essay: [essay] })).toEqual({
      ...draft,
      intro: B('Read these.', '細閱資料。'),
      facts: [fact, draft.facts[1]],
      sources: [draft.sources[0], source, draft.sources[2], draft.sources[3]],
      essay,
    });
  });

  it('a new part comes last before the essay, or where the reply puts it; one can go', () => {
    const texts = (d: DrqDraft | null) => d!.parts.map((p) => p.text.en);
    const was = texts(goodDraft());
    expect(texts(edited({ parts: [{ at: 'f', part: newPart('New') }] }))).toEqual([...was, 'New']);
    expect(texts(edited({ parts: [{ at: 'f', part: newPart('New') }], partOrder: ['a', 'f', 'b', 'c', 'd', 'e'] }))).toEqual([was[0], 'New', ...was.slice(1)]);
    const after = edited({ parts: [{ at: 'f', part: newPart('Last') }], partOrder: ['a', 'b', 'c', 'd', 'e', 'f'] })!;
    expect([after.parts.length, after.after.map((p) => p.text.en)]).toEqual([4, ['Last']]);
    expect(texts(edited({ dropParts: ['b'] }))).toEqual([was[0], was[2], was[3]]);
  });

  it('a source that goes, comes or moves letters the rest again, and every reference follows', () => {
    const draft = goodDraft();
    draft.parts[3].text = B('Refer to Sources C and D. Do you agree?', '參閱資料C及D。你是否同意？');
    const gone = edited({ dropSources: ['B'], parts: [{ at: 'b', part: newPart('Explain the change.') }] }, draft)!;
    expect(gone.sources.map((s) => [s.letter, s.kind])).toEqual([['A', 'table'], ['B', 'text'], ['C', 'views']]);
    expect(gone.parts.map((p) => p.sources)).toEqual([['A'], ['A'], ['B'], ['C']]);
    expect(gone.parts[3].needs[0].source).toBe('C');
    expect(gone.parts[3].text).toEqual(B('Refer to Sources B and C. Do you agree?', '參閱資料B及C。你是否同意？'));
    expect(gone.essay.sources).toEqual(['A', 'B', 'C']);
    expect(gone.essay.criteria[0].options.map((o) => o.sources)).toEqual([['A', 'C'], []]);

    const forum = { ...blankSource('E', 'forum'), caption: B('A forum', '討論區') };
    const come = edited({ sources: [forum], sourceOrder: ['A', 'E', 'B', 'C', 'D'] })!;
    expect(come.sources.map((s) => s.caption.en).slice(0, 3)).toEqual(['Average monthly shop rent in Maple Bay', 'A forum', 'Shop vacancy rate']);
    expect(come.sources.map((s) => s.letter)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(come.parts.map((p) => p.sources)).toEqual([['A'], ['A', 'C'], ['D'], ['E']]);
  });

  it('pieces that do not fit the DRQ are refused, not guessed', () => {
    for (const bad of [
      { dropParts: ['z'] },
      { dropParts: ['e'] }, // the essay
      { parts: [{ at: 'e', part: newPart('In the essay’s place') }] },
      { parts: [{ at: '', part: newPart('Nowhere') }] },
      { partOrder: ['b', 'a'] }, // leaves parts out without dropping them
      { dropSources: ['H'] },
      { sourceOrder: ['A', 'B', 'C'] },
    ]) expect(edited(bad), JSON.stringify(bad)).toBeNull();
    // A text that still names a source taken out.
    const draft = goodDraft();
    draft.parts[0].text.en = 'Refer to Source B.';
    expect(edited({ dropSources: ['B'] }, draft)).toBeNull();
    expect(parseDrqEdit(JSON.stringify(goodDraft().essay))).toBeNull();
    expect(parseDrqEdit('no')).toBeNull();
  });

  const deps = (replies: Parameters<typeof scriptedClient>[0]) => ({ client: scriptedClient(replies), preset, glossary: null });
  const ask = (over: Partial<Parameters<typeof editDrq>[0]> = {}) => ({ text: ctx().text!, words: 'Make (c) plainer', sides: ['en', 'zh'] as Array<'en' | 'zh'>, draft: goodDraft(), examples: [], ...over });

  it('the request holds the DRQ with its letters and the words, never the examples', () => {
    const req = buildEditRequest(ask({ examples: [exampleDrq()] }), null, preset, signal());
    expect(req.system.startsWith(DRQ_EDIT_TASK_MARKER)).toBe(true);
    expect(req.schema).toBe(DRQ_EDIT_SCHEMA);
    expect(strict(DRQ_EDIT_SCHEMA)).toEqual([]);
    const payload = JSON.parse(req.turns[0].content);
    expect(payload).toMatchObject({ change: 'Make (c) plainer', writtenFor: ctx().text });
    expect(payload.drq.parts.map((p: { at: string }) => p.at)).toEqual(['a', 'b', 'c', 'd']);
    expect(payload.drq.essay.at).toBe('e');
    expect(payload.examples).toBeUndefined();
  });

  it('pieces that do not fit are asked for once more, then reported', async () => {
    const again = deps([reply({ dropParts: ['z'] }), reply({ dropParts: ['a'] })]);
    const out = await editDrq(ask(), again, { corpus: null }, signal());
    expect(out.ok && out.draft.parts).toHaveLength(3);
    expect(again.client.requests).toHaveLength(2);
    expect(await editDrq(ask(), deps([reply({ dropParts: ['z'] }), reply({ dropParts: ['z'] })]), { corpus: null }, signal())).toMatchObject({ ok: false, error: { kind: 'badOutput' } });
  });

  it('the changed DRQ is checked whole: a figure in it does not vouch for itself, one in the words does', async () => {
    const run = async (words: string) => {
      const draft = goodDraft();
      const fact = { ...draft.facts[0], text: B('Rent was $320 in 2023 and $400 in 2024.', '租金在2023年為$320，2024年為$400。') };
      const out = await editDrq(ask({ words }), deps([reply({ facts: [fact] })]), { corpus: null }, signal());
      return out.ok ? out.notes.filter((n) => n.code === 'origin') : [];
    };
    expect(await run('Change the rent')).not.toEqual([]);
    expect(await run('Make the 2024 rent $400')).toEqual([]);
  });

  it('it is still checked against the DRQs it was written like', async () => {
    const example = exampleDrq();
    const copied = drqText(example.question, 'en').split('\n').sort((a, b) => b.length - a.length)[0];
    const part = { ...goodDraft().parts[2], text: B(copied, '解釋租金上升的影響。') };
    const out = await editDrq(ask({ examples: [example] }), deps([reply({ parts: [{ at: 'c', part }] })]), { corpus: null }, signal());
    expect(out.ok && out.notes.map((n) => n.code)).toContain('copied');
  });

  it('a DRQ on the paper is not a copy of itself; another question’s words still are (k-1058)', async () => {
    const q = exampleDrq().question;
    const doc = (id: string) => ({ id, kind: 'mine' as const, en: drqText(q, 'en'), zh: drqText(q, 'zh') });
    const near = async (id: string, self?: string) => {
      const put = deps([reply({ intro: [B('Read these.', '細閱資料。')] })]);
      const out = await editDrq(ask(self ? { self } : {}), put, { corpus: buildCorpusIndex([doc(id)]) }, signal());
      expect(JSON.stringify(put.client.requests[0])).not.toContain('paper/q');
      return out.ok && out.notes.some((n) => n.code === 'nearCopy');
    };
    expect(await near('paper/q2')).toBe(true);
    expect(await near('paper/q2', 'paper/q2')).toBe(false);
    expect(await near('other/q9', 'paper/q2')).toBe(true);
  });

  it('a scheme left short of its new marks is asked for once more, told what is off, and kept with its note if it stays so (k-1058)', async () => {
    const five = { ...goodDraft().parts[2], marks: 5 };
    const right = { ...five, scheme: scheme(point('Correct diagram: S shifts left', '正確圖表：供應曲線向左移', 2), point('Price rises', '價格上升', 3)) };
    const put = deps([reply({ parts: [{ at: 'c', part: five }] }), reply({ parts: [{ at: 'c', part: right }] })]);
    const out = await editDrq(ask({ words: 'Make (c) 5 marks' }), put, { corpus: null }, signal());
    expect(out.ok && out.draft.parts[2].scheme).toEqual(right.scheme);
    expect(JSON.parse(put.client.requests[1].turns[0].content).fix).toEqual(['(c): the scheme awards 4, the part carries 5']);
    // No better, or no use at all: the change that was asked for stands.
    for (const second of [reply({ parts: [{ at: 'c', part: five }] }), 'no']) {
      const twice = deps([reply({ parts: [{ at: 'c', part: five }] }), second]);
      const kept = await editDrq(ask({ words: 'Make (c) 5 marks' }), twice, { corpus: null }, signal());
      expect(kept.ok && [kept.draft.parts[2].marks, kept.notes.map((n) => n.code).includes('scheme')]).toEqual([5, true]);
      expect(twice.client.requests).toHaveLength(2);
    }
    // One that was off before is not this change's doing.
    const off = goodDraft();
    off.parts[1].marks = 6;
    const plain = deps([reply({ parts: [{ at: 'c', part: right }] })]);
    expect((await editDrq(ask({ draft: off }), plain, { corpus: null }, signal())).ok).toBe(true);
    expect(plain.client.requests).toHaveLength(1);
  });

  it('news figures changed on request: the credit says so, in amber, and stops saying so when they are the article’s again (k-1058)', async () => {
    const news = goodDraft();
    const credit = B('Adapted from Maple Bay Daily, 1 May 2025', '改編自《楓灣日報》，2025年5月1日');
    news.facts = news.facts.map((f) => ({ ...f, origin: 'article' as const, from: 'Maple Bay Daily, 1 May 2025' }));
    news.sources[0] = { ...news.sources[0], credit };
    news.sources[1] = { ...news.sources[1], credit };
    const articles = [{ label: 'Maple Bay Daily, 1 May 2025', text: 'Rent was $320 in 2023 and $368 in 2024. Vacancy was 6.5% in 2023 and 4.2% in 2024.', confirmed: true as const }];
    const table = structuredClone(news.sources[0]);
    table.table[1][2] = B('400', '400');
    const fact = { ...news.facts[0], text: B('Rent was $320 in 2023 and $400 in 2024.', '租金在2023年為$320，2024年為$400。'), origin: 'brief' as const, from: '' };
    const run = async (draft: DrqDraft, words: string, over: Reply) => {
      const out = await editDrq(ask({ draft, words, articles, neverCopy: [] }), deps([reply(over)]), { corpus: null }, signal());
      if (!out.ok) throw new Error('no draft');
      return out;
    };
    const changed = await run(news, 'Make the 2024 rent $400', { sources: [table], facts: [fact] });
    expect(changed.draft.sources[0].credit).toEqual(B('Adapted from Maple Bay Daily, 1 May 2025 (figures changed for this exercise)', '改編自《楓灣日報》，2025年5月1日（數字經改動）'));
    expect(changed.draft.sources.slice(1)).toEqual(news.sources.slice(1));
    expect(changed.notes).toContainEqual(expect.objectContaining({ code: 'changed', where: 'Source A', severity: 'check' }));
    // $320 is still the article's: the teacher need not have said it.
    expect(changed.notes.map((n) => n.code)).not.toContain('origin');
    // Only the table was sent, or the fact is called made up: the same mark.
    for (const over of [{ sources: [table] }, { sources: [table], facts: [{ ...fact, origin: 'illustrative' as const }] }]) {
      const out = await run(news, 'Use a higher rent', over);
      expect(out.draft.sources[0].credit.en).toContain('figures changed');
      expect(out.notes.map((n) => n.code)).not.toContain('illustrative');
    }
    // A change of words marks nothing, and does not take the mark off.
    const part = { ...news.parts[2], text: B('Explain why menu prices rose.', '解釋餐牌價格上升的原因。') };
    expect((await run(news, 'Make (c) plainer', { parts: [{ at: 'c', part }] })).draft.sources).toEqual(news.sources);
    expect((await run(changed.draft, 'Make (c) plainer', { parts: [{ at: 'c', part }] })).draft.sources).toEqual(changed.draft.sources);
    const back = await run(changed.draft, 'Put the article’s rent back', { sources: [{ ...news.sources[0], credit: changed.draft.sources[0].credit }], facts: [news.facts[0]] });
    expect(back.draft.sources[0].credit).toEqual(credit);
  });
});

describe('the weak spots of the first live news DRQs (k-1038)', () => {
  const LABEL = 'HKSAR Government Press Releases, 2026-11-13';
  const CREDIT = B(`Adapted from ${LABEL}`, '改編自香港特別行政區政府新聞公報，2026-11-13');
  const articles = [{ label: LABEL, text: 'Rent was $320 in 2023 and $368 in 2024. Vacancy was 6.5% in 2023 and 4.2% in 2024.', confirmed: true as const }];
  /** A news DRQ as the model wrote it: everything credited to the outlet, its made-up people too. */
  function fromNews(change: (d: DrqDraft) => void = () => {}): DrqDraft {
    const draft = goodDraft();
    draft.facts = draft.facts.map((f) => ({ ...f, origin: 'article' as const, from: LABEL }));
    draft.sources = draft.sources.map((s) => ({ ...s, credit: CREDIT }));
    change(draft);
    return draft;
  }
  const deps = (draft: unknown) => ({ client: scriptedClient([JSON.stringify(draft)]), preset, glossary: null });
  async function written(draft: DrqDraft, over: Partial<DrqRequest> = { articles, neverCopy: [] }) {
    const out = await writeDrq({ ...request(), plan: goodPlan(), ...over }, deps(draft), { corpus: null }, signal());
    if (!out.ok) throw new Error('no draft');
    return out;
  }
  const at = (out: { notes: Array<{ code: string; where?: string; severity: string; detail: string }> }, code: string) => out.notes.filter((n) => n.code === code).map((n) => [n.where, n.severity]);

  it.each(['views', 'forum', 'stakeholders'] as const)('%s the AI wrote say so in both languages, whatever the model credits them to', async (kind) => {
    const out = await written(fromNews((d) => { Object.assign(d.sources[3], { kind, issue: B('A rent cap', '租金上限'), illustrative: true }); }));
    expect(out.draft.sources[3].credit).toEqual(B('Views written for this exercise', '意見為本練習而擬寫'));
    expect(at(out, 'credit')).toEqual([]);
    // Its people are made up, not its figures: it has none.
    expect(at(out, 'illustrative')).toEqual([]);
    const printed = JSON.stringify(drqQuestion(out.draft, { answerSpace: false }).blocks[4]);
    expect(printed).toContain('Views written for this exercise');
    expect(printed).not.toMatch(/Adapted|改編|Press Releases/);
    // The report's own data and extract keep their outlet.
    expect(out.draft.sources[2].credit).toEqual(B('Adapted from HKSAR Government Press Releases, 13 November 2026', '改編自香港特別行政區政府新聞公報，2026年11月13日'));
  });

  it('with no news, only a credit it should not have is replaced; views the teacher gave keep theirs', async () => {
    const views = async (change: (d: DrqDraft) => void) => {
      const draft = goodDraft();
      change(draft);
      return (await written(draft, {})).draft.sources[3].credit;
    };
    expect(await views(() => {})).toEqual(NONE);
    expect(await views((d) => { d.sources[3].credit = CREDIT; })).toEqual(VIEWS_CREDIT);
    const given = B('Adapted from the class survey', '改編自班內調查');
    expect(await views((d) => { d.sources[3].credit = given; d.facts[0].origin = 'brief'; d.sources[3].facts = ['F1']; })).toEqual(given);
  });

  it('a change to the views says so again; one that leaves them alone leaves their credit, with a note', async () => {
    const old = fromNews();
    const run = async (sources: SourceDraft[]) => {
      const reply = { intro: [], facts: [], dropFacts: [], sources, dropSources: [], sourceOrder: [], parts: [{ at: 'a', part: { ...old.parts[0], text: B('Calculate the percentage change in rent.', '計算租金的百分比變化。') } }], essay: [], dropParts: [], partOrder: [] };
      const out = await editDrq({ text: 'x', words: 'Make it plainer', sides: ['en', 'zh'], draft: old, examples: [], articles, neverCopy: [] }, deps(reply), { corpus: null }, signal());
      if (!out.ok) throw new Error('no draft');
      return out;
    };
    const left = await run([]);
    expect(left.draft.sources).toEqual(old.sources);
    expect(at(left, 'credit')).toEqual([['Source D', 'check']]);
    const views = [{ who: B('A shop owner', '一名店主'), says: B('A cap would help me.', '上限對我有幫助。') }];
    const changed = await run([{ ...old.sources[3], views }]);
    expect(changed.draft.sources[3].credit).toEqual(VIEWS_CREDIT);
    expect(changed.draft.sources.slice(0, 3)).toEqual(old.sources.slice(0, 3));
    expect(at(changed, 'credit')).toEqual([]);
  });

  it.each([
    ['Adapted from HKSAR Government Press Releases, 2026-11-13 (Note: Real GDP for the first three quarters of 2026 combined expanded by 5.1% year-on-year.)', 'Adapted from HKSAR Government Press Releases, 13 November 2026'],
    ['Adapted from Maple Bay Daily, 2026-12-08. Rents rose by 15% in all.', 'Adapted from Maple Bay Daily, 8 December 2026.'],
    ['Adapted from Maple Bay Daily, 1 May 2025; Note: rents are averages', 'Adapted from Maple Bay Daily, 1 May 2025'],
    ['Source: Census and Statistics Department (Table 310-30001), 2024', 'Source: Census and Statistics Department (Table 310-30001), 2024'],
    ['Adapted from Maple Bay Daily, 2026-02-03, and Harbour News, 2026-02-04', 'Adapted from Maple Bay Daily, 3 February 2026, and Harbour News, 4 February 2026'],
  ])('a credit is a name and a date: %s', (credit, printed) => {
    expect(tidyCredit(B(credit)).en).toBe(printed);
  });

  it('and in 中文', () => {
    expect(tidyCredit(B('', '改編自《楓灣日報》，2026-12-08（註：首三季合計增長5.1%。）')).zh).toBe('改編自《楓灣日報》，2026年12月8日');
    expect(tidyCredit(B('', '資料來源：政府統計處（表310-30001），2024年')).zh).toBe('資料來源：政府統計處（表310-30001），2024年');
  });

  it('a chart of figures a table already gives is noted; one new figure and it is not', () => {
    const rows = (values: string[]) => [[NONE, B('2024', '2024')], ...values.map((v, i) => [B(`Item ${i + 1}`, `項目${i + 1}`), B(v, v)])];
    const run = (chart: number[]) => {
      const draft = goodDraft();
      draft.sources[0].table = rows(['30.3', '4.3', '2.9', '1.7', '5.2']);
      draft.sources[1].chart = { ...draft.sources[1].chart, categories: chart.map((_, i) => B(`Item ${i + 1}`, `項目${i + 1}`)), series: [{ label: B('Change', '變化'), values: chart }] };
      return at(checkDrq(draft, ctx()), 'repeat');
    };
    expect(run([30.3, 4.3, 2.9, 1.7])).toEqual([['Source B', 'check']]);
    expect(run([30.3, 4.3, 2.9, 1.8])).toEqual([]);
    // Two figures alike are no repeat.
    expect(run([30.3, 4.3])).toEqual([]);
  });

  it('"net exports rose" from the data needs a figure for imports; a statement of theory does not', () => {
    const run = (words: BiDraft, change: (d: DrqDraft) => void = () => {}) => {
      const draft = goodDraft();
      draft.parts[1].scheme = scheme(point(words.en, words.zh, 4));
      change(draft);
      return checkDrq(draft, ctx()).notes.filter((n) => n.detail.includes('net exports')).map((n) => [n.where, n.severity]);
    };
    const claim = B('Exports of goods rose by 30.3%, increasing the net exports component of AD.', '貨物出口上升30.3%，令總需求中的淨出口增加。');
    expect(run(claim)).toEqual([['(b)', 'check']]);
    expect(run(claim, (d) => { d.sources[0].table.push([B('Imports of goods', '貨物進口'), B('20', '20'), B('25', '25')]); })).toEqual([]);
    expect(run(claim, (d) => { d.sources[2].paragraphs.push(B('Imports rose by 12.5% over the year.', '進口全年上升12.5%。')); })).toEqual([]);
    // Imports are talked of, but with no figure.
    expect(run(claim, (d) => { d.sources[3].views[0].says = B('Vouchers leak abroad through imports.', '消費券會經進口流失。'); })).toEqual([['(b)', 'check']]);
    expect(run(B('A weaker currency raises net exports.', '貨幣貶值會令淨出口增加。'))).toEqual([]);
  });

  it('2 marks for only naming a term are noted; 1 mark, or an explanation, is not', () => {
    const run = (question: BiDraft, words: BiDraft, marks: number, heading = NONE) => {
      const draft = goodDraft();
      draft.parts[2].text = question;
      draft.parts[2].scheme = { groups: [{ heading, each: 0, take: 0, max: 0, points: [{ text: words, marks, alternatives: [] }] }, ...scheme(point('Correct diagram: S shifts left', '正確圖表：供應曲線向左移', 4 - marks)).groups] };
      return checkDrq(draft, ctx()).notes.filter((n) => n.detail.includes('naming')).map((n) => [n.where, n.severity]);
    };
    const ask = B('Identify the type of price control and explain, with the aid of a diagram, its effect.', '指出屬於哪一種價格管制，並以圖解釋其影響。');
    const name = B('Price ceiling / maximum price control.', '價格上限／最高價格管制。');
    expect(run(ask, name, 2)).toEqual([['(c)', 'check']]);
    expect(run(B('Explain the effect with a diagram.', '以圖解釋其影響。'), name, 2, B('Identification', '指出干預類型'))).toEqual([['(c)', 'check']]);
    expect(run(ask, name, 1)).toEqual([]);
    expect(run(ask, B('Price ceiling, as the fare is held below equilibrium', '價格上限，因為車費低於均衡水平'), 2)).toEqual([]);
    expect(run(ask, name, 2, B('Effect', '影響'))).toEqual([]);
  });

  it('the write and change prompts ask for all of it', () => {
    const asked = { ...request(), plan: goodPlan() };
    for (const { system } of [buildWriteRequest(asked, null, preset, signal()), buildEditRequest({ ...asked, words: 'Plainer', draft: goodDraft() }, null, preset, signal())]) {
      for (const words of ['written for this exercise', 'Each source adds something', 'no notes and no figures', 'needs imports as well as exports', 'only names or identifies something earns 1 mark']) expect(system).toContain(words);
    }
  });
});

describe('what the checks found, in both languages (k-1037)', () => {
  it('every note and failure has its 中文, with the same figures and no English left in it', () => {
    const broken = goodDraft();
    broken.parts[0].sources = ['H'];
    broken.parts[1].keyPoint = 'nope';
    broken.essay.criteria.length = 1;
    broken.facts[0].origin = 'illustrative';
    broken.sources[1].chart!.series[0].values = [6.5, 2.4];
    const { notes } = checkDrq(broken, ctx({ marks: 40 }));
    expect(new Set(notes.map((n) => n.code)).size).toBeGreaterThan(4);
    for (const n of notes) {
      expect(n.zh, n.detail).toMatch(/[一-鿿]/);
      expect(n.zh, n.detail).not.toMatch(/\b(?:Source|Sources|Strategy|marks|refers|the|is|to)\b/);
    }
  });
});
