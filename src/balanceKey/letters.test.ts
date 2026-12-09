import { describe, expect, it } from 'vitest';
import { rt } from '@/model/text';
import type { RichText } from '@/model/types';
import { letterMentions, namesOptions, remapLetters } from './letters';

/**
 * Option letters in a question's words (k-0802). A swap of A and C (`moveTo = [2, 1, 0, 3]`)
 * is what Balance answer key does to a question; these pin what it rewrites, what it leaves,
 * and what it reports as unsure.
 */

const SWAP_AC = [2, 1, 0, 3];
const text = (runs: RichText) => runs.map((run) => run.text).join('');
const remap = (source: string, moveTo = SWAP_AC) => {
  const result = remapLetters(rt(source), moveTo);
  return { text: text(result.text), changed: result.changed, unsure: result.unsure };
};

describe('English option references are remapped', () => {
  it.each([
    ['(A) is correct because demand rises.', '(C) is correct because demand rises.'],
    ['Option A is wrong.', 'Option C is wrong.'],
    ['Options A and C are wrong.', 'Options C and A are wrong.'],
    ['A is correct.', 'C is correct.'],
    ['A and B are incorrect.', 'C and B are incorrect.'],
    ['The answer is A.', 'The answer is C.'],
    ['Hence, the correct answer is C.', 'Hence, the correct answer is A.'],
    ['C is the answer.', 'A is the answer.'],
    ['A: the price falls.\nC: the price rises.', 'C: the price falls.\nA: the price rises.'],
    ['Wrong. B: it falls. A) is also wrong', 'Wrong. B: it falls. C) is also wrong'],
    ['options A, C and D are not correct', 'options C, A and D are not correct'],
  ])('%s', (before, after) => {
    const result = remap(before);
    expect(result.text).toBe(after);
    expect(result.unsure).toEqual([]);
  });
});

describe('中文 option references are remapped', () => {
  it.each([
    ['選項A正確。', '選項C正確。'],
    ['選項 A 及 C 均不正確。', '選項 C 及 A 均不正確。'],
    ['答案是A。', '答案是C。'],
    ['答案為 C', '答案為 A'],
    ['故選A。', '故選C。'],
    ['（A）錯誤，因為需求上升。', '（C）錯誤，因為需求上升。'],
    ['A項不正確', 'C項不正確'],
    ['A、B和C都錯誤', 'C、B和A都錯誤'],
    ['答案：Ａ', '答案：Ｃ'],
  ])('%s', (before, after) => {
    const result = remap(before);
    expect(result.text).toBe(after);
    expect(result.unsure).toEqual([]);
  });
});

describe('letters that might be labels are left and reported, never guessed', () => {
  it.each([
    ['At point A, MC = MR.', 'point A'],
    ['Area A is the consumer surplus.', 'Area A'],
    ['Demand shifts from D to C.', 'to C'],
    ['Country A has a comparative advantage.', 'Country A'],
    ['Firm C earns a profit.', 'Firm C'],
    ['價格在A點上升。', 'A點'],
    ['曲線C向右移。', '曲線C'],
    ['If Q = A − bP, then', 'Q = A'],
    ['The equilibrium moves to point (A).', 'point (A)'],
  ])('%s', (source, fragment) => {
    const result = remap(source);
    expect(result.text).toBe(source);
    expect(result.changed).toBe(0);
    expect(result.unsure.length).toBeGreaterThan(0);
    expect(result.unsure).toContain(fragment);
  });

  it("names a curve D' as unsure, never as option D", () => {
    const mentions = letterMentions("Supply shifts to D' and price rises.", 4);
    expect(mentions.map((m) => [m.index, m.kind])).toEqual([[3, 'unsure']]);
  });

  it('names a list of labels as one phrase', () => {
    expect(remap('Prices at points A, B and C are lower.').unsure).toEqual(['points A, B and C']);
    expect(remap('A、B及C點的價格較低。').unsure).toEqual(['A、B及C點']);
  });

  it('reports nothing about a letter whose option did not move', () => {
    // B and D stay where they are in an A↔C swap, label or not.
    expect(remap('At point B, and at point D, the price is higher.')).toEqual({
      text: 'At point B, and at point D, the price is higher.',
      changed: 0,
      unsure: [],
    });
  });

  it('remaps the clear mention and keeps the label in one explanation', () => {
    const result = remap('At point A the firm makes a loss, so A is wrong.');
    expect(result.text).toBe('At point A the firm makes a loss, so C is wrong.');
    expect(result.changed).toBe(1);
    expect(result.unsure).toEqual(['point A']);
  });
});

describe('words that are not letters at all', () => {
  it.each([
    'A rise in price lowers quantity demanded.',
    'The firm earns AC = AR at the margin.',
    'D1 shifts to D2.',
    'MC = MR, so the firm maximises profit.',
    'Price rises. A fall in supply follows.',
  ])('%s', (source) => {
    expect(remap(source)).toEqual({ text: source, changed: 0, unsure: [] });
  });

  it('ignores letters past the question’s options', () => {
    expect(remap('Option E is wrong.', [1, 0, 2, 3])).toEqual({ text: 'Option E is wrong.', changed: 0, unsure: [] });
  });
});

describe('rich text keeps its runs', () => {
  it('rewrites a letter in its own bold run and leaves the formatting', () => {
    const rich: RichText = [{ text: 'The answer is ' }, { text: 'A', bold: true }, { text: '.' }];
    const result = remapLetters(rich, SWAP_AC);
    expect(result.text).toEqual([{ text: 'The answer is ' }, { text: 'C', bold: true }, { text: '.' }]);
  });

  it('hands back the same array when nothing changes', () => {
    const rich = rt('No letters here.');
    expect(remapLetters(rich, SWAP_AC).text).toBe(rich);
  });
});

describe('namesOptions', () => {
  it('finds a stem that refers to option letters', () => {
    expect(namesOptions('Which of the following explains why option A is wrong?', 4)).toBe(true);
    expect(namesOptions('Which of the following is correct?', 4)).toBe(false);
    expect(namesOptions('Refer to point A in the diagram.', 4)).toBe(false);
  });
});
