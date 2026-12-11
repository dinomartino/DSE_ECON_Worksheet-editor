import { describe, expect, it } from 'vitest';
import { presetFor } from '@/ai/providers';
import { AiError } from '@/ai/types';
import { essayDiscussLine, referencedSources, sourceLetter } from '@/model/drq';
import { createStructuredQuestion, createWorksheet } from '@/model/factories';
import { groupPoints, isStandardEc, routeGroups, schemeMax, schemeMismatch, schemeRoutes } from '@/model/markScheme';
import { questionMarks } from '@/model/marks';
import { migrate, serializeWorksheet } from '@/model/migrations';
import { plain } from '@/model/text';
import type { ContentBlock, SourceBlock, StructuredQuestion } from '@/model/types';
import { buildCorpusIndex } from '@/questionStudio/nearCopy';
import { fakeGlossary } from '@/translate/fakeGlossary';
import { scriptedClient } from '@/translate/testKit';
import { drqBuild, drqQuestion, essayScheme } from './build';
import { copiedRuns, copyIndex } from './copy';
import { drqDraftJob } from './estimate';
import { drqText } from './exampleText';
import { figureMismatch, figuresIn } from './numbers';
import { buildPlanRequest, buildWriteRequest, DRQ_PLAN_SCHEMA, DRQ_PLAN_TASK_MARKER, DRQ_WRITE_SCHEMA, DRQ_WRITE_TASK_MARKER } from './prompt';
import { planDrq, writeDrq } from './run';
import type { DrqDraft, DrqExample, DrqPlan, DrqRequest, SourceDraft } from './types';
import { checkDrq, checkPlan, drqTotal, parseDrqReply, parsePlanReply, type DrqCheckContext } from './validate';

/**
 * The DRQ writer's engine (k-0855, plan k-0830 § 2 Phase 2a). Every example here is made up
 * (a fictional town, invented figures): no real DRQ until the bank's whole DRQs land (1b),
 * nothing from a real paper. The model is a scripted fake; nothing is sent anywhere.
 */

const preset = presetFor('gemini');
const signal = () => new AbortController().signal;
const B = (en: string, zh = ''): { en: string; zh: string } => ({ en, zh });
const NONE = B('');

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
      { sources: ['A'], keyPoint: 'C.ped', text: B('Calculate the percentage change in the average rent from 2023 to 2024.', '計算2023年至2024年平均租金的百分比變化。'), marks: 2, scheme: scheme(point('(368 − 320) ÷ 320 × 100% = 15%', '(368 − 320) ÷ 320 × 100% = 15%', 2)), subParts: [] },
      { sources: ['A', 'B'], keyPoint: 'C.ped', text: B('Explain how the change in the vacancy rate is related to the change in rent.', '解釋空置率的變化與租金變化的關係。'), marks: 4, scheme: scheme(point('Demand for shops rose', '對店鋪的需求上升', 2), point('so rent rose and vacancy fell', '因此租金上升而空置率下降', 2)), subParts: [] },
      { sources: ['C'], keyPoint: 'C.ped', text: B('With the aid of a diagram, explain the effect of higher rents on menu prices.', '試以圖解釋租金上升對餐牌價格的影響。'), marks: 4, scheme: scheme(point('Correct diagram: S shifts left', '正確圖表：供應曲線向左移', 2), point('Price rises', '價格上升', 2)), subParts: [] },
      { sources: ['D'], keyPoint: 'C.ped', text: B('Do you agree with the landlord? Explain.', '你是否同意該業主？試加以解釋。'), marks: 4, scheme: scheme(point('Yes: a cap below equilibrium', '同意：上限低於均衡', 2), point('quantity supplied falls', '供應量下降', 2)), subParts: [] },
    ],
    essay: {
      sources: ['A', 'B', 'C', 'D'],
      keyPoint: 'C.ped',
      marks: 14,
      lead: B('Suppose the Government is considering two strategies to help small shops.', '假設政府正考慮兩項策略以協助小商店。'),
      options: [
        { who: B('Strategy 1', '策略一'), says: B('A cap on shop rents', '設立店鋪租金上限') },
        { who: B('Strategy 2', '策略二'), says: B('A rent subsidy paid to tenants', '向租戶發放租金津貼') },
      ],
      discuss: B('which strategy is more effective in helping small shops.', '哪項策略較能協助小商店。'),
      points: [
        { heading: B('Strategy 1: how it may help', '策略一：如何有幫助'), points: [B('Lower rent cuts costs', '租金下降減低成本')] },
        { heading: B('Strategy 1: limits', '策略一：限制'), points: [B('Fewer shops for rent', '可供出租的店鋪減少')] },
      ],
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
  const part = (keyPoint: string, sources: string[], marks: number) => ({ keyPoint, sources, marks, asks: 'Explain …' });
  return {
    theme: B('Shop rents in Maple Bay', '楓灣店鋪租金'),
    sources: [
      { letter: 'A', kind: 'table', caption: B('Average rent', '平均租金'), shows: 'Rent in two years', origin: 'brief' },
      { letter: 'B', kind: 'barChart', caption: B('Vacancy rate', '空置率'), shows: 'Vacancy', origin: 'brief' },
      { letter: 'C', kind: 'text', caption: B('A news extract', '新聞摘錄'), shows: 'Restaurants raise prices', origin: 'illustrative' },
      { letter: 'D', kind: 'views', caption: B('Views', '意見'), shows: 'Owner and landlord', origin: 'illustrative' },
    ],
    parts: [part('C.ped', ['A'], 2), part('C.ped', ['A', 'B'], 4), part('C.ped', ['C'], 4), part('C.ped', ['D'], 4)],
    essay: part('C.ped', ['A', 'B', 'C', 'D'], 14),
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
    low.parts[3].scheme = scheme(point('Yes', '同意', 1));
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
    expect(plain(discuss.en)).toBe(`${plain(essayDiscussLine().en)} which strategy is more effective in helping small shops.`);
    expect(plain(discuss.zh)).toBe(`${plain(essayDiscussLine().zh)}哪項策略較能協助小商店。`);
    const scheme = essay.scheme!;
    expect(scheme.contentMax).toBe(12);
    expect(isStandardEc(scheme.ec)).toBe(true);
    expect(scheme.levels).toBeUndefined();
    const points = routeGroups(schemeRoutes(scheme)[0]).flatMap(groupPoints);
    expect(points.map((p) => p.marks)).toEqual([undefined, undefined]);
    expect(schemeMax(scheme)).toBe(14);
    expect(essay.marks).toBe(14);
  });

  it('a 13-mark essay keeps EC 2 over content 11; no points leaves the starter\'s empty group', () => {
    expect(essayScheme({ marks: 13, points: [] }).contentMax).toBe(11);
    expect(routeGroups(schemeRoutes(essayScheme({ marks: 13, points: [] }))[0])).toHaveLength(1);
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
      model: 'fake',
    });
    expect(await planDrq(request(), deps([JSON.stringify({ ...goodPlan(), sources: [] })]), signal())).toEqual({ ok: false, fails: ['It has no sources'], model: 'fake' });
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
