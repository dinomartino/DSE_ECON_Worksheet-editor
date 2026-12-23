import { describe, expect, it } from 'vitest';
import { factProblems, hasProblem, summaryProblems, untraced, usableFacts } from './check';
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
