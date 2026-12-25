import { describe, expect, it } from 'vitest';
import { ruledGrid as ruled } from '@/test/pdfTableFixture';
import type { PdfItem } from './pdfLayout';
import { MARKS_ONLY, ruledGrids, type Grid } from './pdfTables';

/** An item whose width is estimated from its text (Latin ~0.5 em). */
const at = (str: string, x: number, y: number, size = 11): PdfItem => ({ str, x, y, w: str.length * size * 0.5, size });
const PAGE = { width: 595, height: 842 };

const texts = (g: Grid) => g.rows.map((row) => row.cells.map((c) => (c.covered ? '~' : c.items.map((it) => it.str).join(' '))));

describe('ruledGrids (k-0661)', () => {
  it('reads rows and columns from the rules, an empty corner cell without its own border too', () => {
    const rules = ruled([90, 200, 300, 400], [700, 680, 662, 644], (kind, r, c) => (kind === 'h' && r === 0 && c === 0) || (kind === 'v' && r === 0 && c === 0));
    const items = [at('Bakery A', 210, 686), at('Bakery B', 310, 686), at('Bakers', 95, 668), at('4', 240, 668), at('6', 340, 668), at('Loaves', 95, 650), at('90', 240, 650), at('70', 340, 650)];
    const [grid, ...more] = ruledGrids(rules, items, PAGE);
    expect(more).toEqual([]);
    expect(texts(grid)).toEqual([
      ['', 'Bakery A', 'Bakery B'],
      ['Bakers', '4', '6'],
      ['Loaves', '90', '70'],
    ]);
  });

  it('merges a head over two columns that has no rule between them', () => {
    const rules = ruled([90, 200, 300, 400], [700, 682, 664, 646], (kind, r, c) => kind === 'v' && r === 0 && c === 2);
    const items = [at('Growth rate (%)', 230, 688), at('Year 1', 210, 670), at('Year 2', 310, 670), at('Wages', 95, 652), at('3', 240, 652), at('5', 340, 652)];
    const [grid] = ruledGrids(rules, items, PAGE);
    expect(grid.rows[0].cells[1].colSpan).toBe(2);
    expect(grid.rows[0].cells[2].covered).toBe(true);
    expect(texts(grid)[0]).toEqual(['', 'Growth rate (%)', '~']);
  });

  it('splits data rows ruled only above and below into rows, a wrapped label kept in its row', () => {
    const rules = ruled([90, 300, 400], [700, 682, 610]);
    const items = [
      at('Item', 95, 688),
      at('$ million', 310, 688),
      at('Exports of goods', 95, 668),
      at('300', 320, 668),
      at('Imports of goods and', 95, 655),
      at('250', 320, 655),
      at('services', 95, 642),
      at('Net income from abroad', 95, 629),
      at('-20', 320, 629),
    ];
    const [grid] = ruledGrids(rules, items, PAGE);
    expect(texts(grid)).toEqual([
      ['Item', '$ million'],
      ['Exports of goods', '300'],
      ['Imports of goods and services', '250'],
      ['Net income from abroad', '-20'],
    ]);
  });

  it('keeps a figure set level with the middle of a two-line label in that label’s row', () => {
    const rules = ruled([90, 230, 330], [700, 682, 640]);
    const items = [at('', 95, 688), at('Year 1', 240, 688), at('Hours worked per', 95, 668), at('8.5', 250, 661), at('worker per day', 95, 654)];
    expect(texts(ruledGrids(rules, items, PAGE)[0])).toEqual([
      ['', 'Year 1'],
      ['Hours worked per worker per day', '8.5'],
    ]);
  });

  it('gives a word set off by space alone its own column ("60   OR   30")', () => {
    const rules = ruled([90, 200, 400], [700, 682, 664, 646]);
    const items = [at('Tea (units)', 210, 688), at('Rice (units)', 320, 688), at('Country A', 95, 670), at('60', 225, 670), at('OR', 290, 670), at('30', 345, 670), at('Country B', 95, 652), at('40', 225, 652), at('OR', 290, 652), at('100', 345, 652)];
    const [grid] = ruledGrids(rules, items, PAGE);
    expect(texts(grid)).toEqual([
      ['', 'Tea (units)', '', 'Rice (units)'],
      ['Country A', '60', 'OR', '30'],
      ['Country B', '40', 'OR', '100'],
    ]);
  });

  it('is no table: a lone box, a grid with one filled cell, a framed page of prose', () => {
    expect(ruledGrids(ruled([90, 500], [700, 600]), [at('A boxed passage about prices.', 100, 680)], PAGE)).toEqual([]);
    expect(ruledGrids(ruled([90, 300, 500], [700, 680, 660]), [at('For examiner’s use only', 100, 686)], PAGE)).toEqual([]);
    const prose = Array.from({ length: 12 }, (_, k) => at('Explain how the price of rice is set in a free market economy.', 100, 690 - k * 14));
    expect(ruledGrids(ruled([90, 500, 540], [700, 500, 480]), [...prose, at('Marks', 505, 490)], PAGE)).toEqual([]);
  });

  it('is no table: boxes of a production chain, the payment written on the line joining them', () => {
    const box = (x: number) => ruled([x, x + 100], [700, 660]);
    const rules = [...box(90), ...box(300), { x: 190, y: 680, w: 110, h: 0.5 }];
    expect(ruledGrids(rules, [at('Farmers', 100, 677), at('$250', 230, 677), at('Bakeries', 310, 677)], PAGE)).toEqual([]);
  });
});

describe('MARKS_ONLY', () => {
  it('knows a marks cell from other text', () => {
    for (const yes of ['2', '(1)', '12', '(12@', '1@ max: 4', 'Max. 12', '1 1 2', '（2）']) expect(MARKS_ONLY.test(yes), yes).toBe(true);
    for (const no of ['', '(', '2 marks', 'max', '1.5', '(1@', '@']) expect(MARKS_ONLY.test(no), no).toBe(false);
  });

  it('answers at once for a long run of digits', () => {
    expect(MARKS_ONLY.test(`${'1'.repeat(5000)}x`)).toBe(false);
    expect(MARKS_ONLY.test(`${'12 '.repeat(2000)}x`)).toBe(false);
  });
});
