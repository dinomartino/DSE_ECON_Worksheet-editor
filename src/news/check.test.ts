import { beforeAll, describe, expect, it } from 'vitest';
import { copiedRuns, copyIndex } from '@/drqDraft/copy';
import { loadGlossary } from '@/glossary/load';
import type { Glossary } from '@/glossary/types';
import { newsBrief } from './brief';
import { factProblems, figureQuotes, hasProblem, summaryProblems, untraced, usableFacts } from './check';
import type { NewsFact, NewsSource } from './types';

const source = (text: string, patch: Partial<NewsSource> = {}): NewsSource => ({ id: 'S1', kind: 'text', outlet: 'Made-up Daily', date: '2026-11-03', title: '', url: '', text, ...patch });
const fact = (en: string, zh = '', patch: Partial<NewsFact> = {}): NewsFact => ({ id: 'F1', text: { en, zh }, source: 'S1', clear: true, why: { en: '', zh: '' }, ...patch });

describe('no figure without an origin', () => {
  it.each([
    ['Fares rose 20% to $6', 'Fares went up by 20 % to $6.'],
    ['票價加至6元', 'The fare is now six dollars.'],
    ['It cost HK$120 million', '工程耗資1.2億元'],
    ['1.2 trillion', '總值1.2萬億元'],
    ['between 1.2 million and 1.5 million riders', 'Between 1.2 and 1.5 million riders'],
    ['12月起實施', 'It starts in December.'],
    ['On 3 November 2026', 'It was announced on Monday.'],
    ['1,234 shops', '１２３４間店舖'],
  ])('%s stands in: %s', (words, text) => {
    expect(untraced(words, source(text))).toEqual([]);
  });

  it.each([
    ['Fares rose 25%', 'Fares went up by 20 %.', ['25']],
    ['It cost $1.2 billion', 'It cost $1.2 million.', ['1,200,000,000']],
    ['In 2019 it was lower', 'It was lower before.', ['2,019']],
    ['Use fell by 7,000', 'Use fell from 40,000 to 33,000.', ['7,000']],
  ])('%s does not stand in: %s', (words, text, figures) => {
    expect(untraced(words, source(text))).toEqual(figures);
  });

  it("a table's figure may take its unit from the heading; an article's may not", () => {
    const table = 'Tourist spending ($ billion)\n2024\t12.5';
    expect(untraced('Spending was $12.5 billion', source(table, { kind: 'table' }))).toEqual([]);
    expect(untraced('Spending was $12.5 billion', source(table))).not.toEqual([]);
  });
});

it('a sentence of the article is caught in both languages; a reworded one is not', () => {
  const sources = [source('The company said the new fare would help it pay for cleaner boats and longer hours. 公司表示新票價有助支付較環保的船隻及延長服務時間的開支。')];
  expect(factProblems(fact('The new fare would help it pay for cleaner boats and longer hours.'), sources).copied).toBeTruthy();
  expect(factProblems(fact('', '新票價有助支付較環保的船隻及延長服務時間'), sources).copied).toBeTruthy();
  expect(factProblems(fact('It wants to buy greener boats and run later.'), sources).copied).toBeUndefined();
});

describe('a plain fact is not a copied sentence (k-1038, u-7b8u)', () => {
  let glossary: Glossary;
  // Its first load compiles the glossary's own chunk, which is slow on a busy machine.
  beforeAll(async () => {
    glossary = await loadGlossary({ choices: {}, related: {} });
  }, 60_000);
  const copied = (en: string, zh: string, text: string) => factProblems(fact(en, zh), [source(text)], glossary).copied;

  // The twelve facts of the first live run; a made-up release around the statistical phrases four of them share with it.
  const FACTS = [
    'Revised real GDP grew by 5.2% year-on-year in Q3 2026, up from 4.2% in Q2 2026.',
    'Real GDP for the first three quarters of 2026 combined expanded by 5.1% year-on-year.',
    'Real total exports of goods rose by 30.3% year-on-year in Q3 2026, up from 28.9% in Q2 2026.',
    'Real exports of services expanded by 4.3% year-on-year in Q3 2026, up from 3.2% in Q2 2026.',
    'Real private consumption expenditure grew by 2.9% year-on-year in Q3 2026.',
    'Real government consumption expenditure increased by 1.7% year-on-year in Q3 2026.',
    'Real gross domestic fixed capital formation rose by 7.5% year-on-year in Q3 2026, while private sector investment expenditure rose by 11.6% year-on-year.',
    'The seasonally adjusted unemployment rate edged up to 3.9% in Q3 2026 as the labour force grew faster than total employment.',
    'Median monthly employment earnings (excluding foreign domestic helpers) increased by 3.1% year-on-year in nominal terms in Q3 2026.',
    'The underlying Composite CPI rose by 2.0% year-on-year in Q3 2026 (up from 1.7% in Q2), while the headline Composite CPI rose by 1.7% year-on-year (down from 1.9% in Q2).',
    'The government revised its full-year 2026 real GDP growth forecast up to 4.8%, from 3.5% – 4.5% in the August review.',
    'The government revised its 2026 underlying and headline inflation forecasts down to 1.9% and 2.0% respectively, from 2.5% and 2.6% in the August review.',
  ];
  const RELEASE = `Analysed by component, gross domestic fixed capital formation rose by 7.5% year-on-year in real terms, and shoppers were cheerful.
    The seasonally adjusted unemployment rate edged up to 3.9% in the third quarter. Officials also said that the headline Composite CPI rose by 1.7% year-on-year.
    Both forecasts were lowered, down to 1.9% and 2.0% respectively, from 2.5% and 2.6% in the August round of review.`;

  it('all twelve facts of a GDP release pass; the old rule took four of them for copies', () => {
    const strict = copyIndex([{ label: 'x', en: RELEASE, zh: '' }]);
    expect(FACTS.flatMap((en, i) => (copiedRuns([{ where: '', en, zh: '' }], strict).length ? [i + 1] : []))).toEqual([7, 8, 10, 12]);
    for (const en of FACTS) expect(copied(en, '', RELEASE), en).toBeUndefined();
  });

  it.each([
    'Real exports of goods surged by 9% in the quarter as buyers overseas rushed to stock up on electronic parts.',
    'The unemployment rate rose to 3.9% because many small shops closed their doors after the summer holidays.',
    'Residents of Maple Bay queued overnight for cheaper rice after the typhoon damaged two warehouses near the pier.',
  ])('a sentence with the journalist\'s own words is still copied, with other figures too: %s', (sentence) => {
    expect(copied(sentence, '', `It was a busy month. ${sentence} More will follow.`)).toBeTruthy();
    expect(copied(sentence.replace(/\d+(\.\d+)?/g, '7'), '', `It was a busy month. ${sentence} More will follow.`)).toBeTruthy();
  });

  it.each(['受海外買家趕購電子零件帶動，貨物出口在第三季急升9%。', '多間小店在暑假後相繼結業，令失業率上升至3.9%。', '颱風吹毀碼頭附近兩個貨倉後，居民通宵排隊搶購平價白米。'])('and in 中文: %s', (sentence) => {
    expect(copied('', sentence, `本月十分繁忙。${sentence}稍後再公布。`)).toBeTruthy();
  });

  it('a long stretch taken unbroken is copied, though every word of it is statistics; a shorter one is not', () => {
    const en = 'The seasonally adjusted unemployment rate rose to 3.9% in the third quarter, up from 3.7% in the second quarter of the year.';
    expect(copied(en, '', `${en} Shops were busy.`)).toBeTruthy();
    expect(copied('The seasonally adjusted unemployment rate rose to 3.9% in the third quarter.', '', `${en} Shops were busy.`)).toBeUndefined();
    const zh = '經季節性調整的失業率在第三季上升至3.9%，較第二季的3.7%為高，而去年同期為3.1%。';
    expect(copied('', zh, `${zh}商店生意暢旺。`)).toBeTruthy();
    expect(copied('', '經季節性調整的失業率在第三季上升至3.9%。', `${zh}商店生意暢旺。`)).toBeUndefined();
  });

  it("a headline's capitals do not make names of its words", () => {
    const text = 'Harbour Ferry Asks Commuters To Pay More For Cleaner Boats And Longer Hours\nThe ferry asks commuters to pay more. It wants cleaner boats and longer hours at the harbour.';
    expect(copied('Harbour ferry asks commuters to pay more for cleaner boats and longer hours.', '', text)).toBeTruthy();
  });

  it('the facts that go on to the DRQ are judged with the same glossary', () => {
    const f = fact('Real gross domestic fixed capital formation rose by 7.5% year-on-year in Q3.');
    const s1 = [source(`${RELEASE} It was Q3.`)];
    expect(usableFacts({ facts: [f] }, s1, glossary)).toEqual([f]);
    // Not loaded yet: stricter, never looser.
    expect(usableFacts({ facts: [f] }, s1)).toEqual([]);
    expect(newsBrief({ facts: [f], concepts: [] }, s1, ['en'], glossary).news).toHaveLength(1);
  });
});

it('only clear facts with an origin, in our words, are usable', () => {
  const sources = [source('Fares went up by 20%.'), source('Ridership was 40,000.', { id: 'S2' })];
  const good = fact('Fares rose 20%');
  const facts = [good, fact('Fares may rise again', '', { id: 'F2', clear: false }), fact('Fares rose 30%', '', { id: 'F3' }), fact('Use was 40,000', '', { id: 'F4' }), fact('Gone', '', { id: 'F5', source: 'S9' })];
  expect(usableFacts({ facts }, sources)).toEqual([good]);
  expect(usableFacts({ facts }, [])).toEqual([]);
  expect(factProblems(fact('Fares rose 20%', '票價上升30%'), [source('20% or 30%')]).mismatch).toBe(true);
});

it('the summary may draw on any source, but not on none', () => {
  const sources = [source('Fares went up by 20%.'), source('Ridership was 40,000.', { id: 'S2' })];
  expect(hasProblem(summaryProblems({ en: 'Fares rose 20% for 40,000 riders.', zh: '' }, sources))).toBe(false);
  expect(summaryProblems({ en: 'Fares rose 50%.', zh: '' }, sources).untraced).toEqual(['50']);
});

describe('the sentence a figure stands in', () => {
  const said = (f: NewsFact, s: NewsSource) => figureQuotes(f, [s]).quotes.map((q) => q.map((p) => (p.hit ? `[${p.text}]` : p.text)).join(''));

  it('shows a right number on the wrong fact', () => {
    const s = source('Bus fares rose by 20% on Monday. Fuel cost 5% more than last year. Riders were not asked.');
    const wrong = fact('Fuel rose 20%');
    expect(hasProblem(factProblems(wrong, [s]))).toBe(false);
    expect(said(wrong, s)).toEqual(['Bus fares rose by [20%] on Monday.']);
  });

  it('every figure of the fact, across languages and scale words, in the order of the source', () => {
    const s = source('工程耗資1.2億元。\n約４萬人每日乘搭渡輪。\n公司沒有回應。');
    expect(said(fact('It cost $120 million and 40,000 people use it', '工程耗資1.2億元，每日4萬人使用'), s)).toEqual(['工程耗資[1.2]億元。', '約[４]萬人每日乘搭渡輪。']);
  });

  it('the likeliest two of many, and how many more', () => {
    const s = source('Rents rose 5%. Wages rose 5%. Ferry fares rose 5%. Tolls rose 5%.');
    const { quotes, more } = figureQuotes(fact('Ferry fares went up 5%'), [s]);
    expect(quotes.map((q) => q.map((p) => p.text).join(''))).toContain('Ferry fares rose 5%.');
    expect([quotes.length, more]).toEqual([2, 2]);
  });

  it("a table's row comes with its headings; no figure, no source or no such figure quotes nothing", () => {
    expect(said(fact('Spending was $12.5 billion in 2024'), source('Year\tSpending ($ billion)\n2023\t11.0\n2024\t12.5', { kind: 'table' }))).toEqual(['Year | Spending ($ billion) / [2024] | [12.5]']);
    const s = source('Fares rose by 20%.');
    for (const f of [fact('Fares rose'), fact('Fares rose 20%', '', { source: 'S9' }), fact('Fares rose 30%')]) expect(figureQuotes(f, [s])).toEqual({ quotes: [], more: 0 });
  });
});
