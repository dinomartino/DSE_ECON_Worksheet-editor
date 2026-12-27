import { describe, expect, it } from 'vitest';
import { asksNewFigures, figuresIn, onlyHowToWrite, sameFiguresAs } from './sameQuestion';

/** u-e05m: what a short message about a picked question says, read on the computer. */

const USER = 'New long question. Yeah, but change the number.';

describe('onlyHowToWrite: the words name no topic and no setting', () => {
  it.each([
    USER,
    '',
    'One more like this, 5 marks',
    'make it harder please',
    'Same question with parts (a) and (b), in Chinese',
    'I just want to recreate this exact same question with the number changes',
    '出一條新長題目，不過改數字',
    '同一題，換過啲數字',
    '跟這題一樣，只改數據，要深啲',
    '按参考题出一题，数字改一改',
  ])('%s', (text) => expect(onlyHowToWrite(text)).toBe(true));

  it.each([
    'New long question on elasticity, change the number',
    'change the number and make it about a ferry company',
    'Gains from trade',
    'something on tax',
    'interest',
    'money',
    '改數字，但課題轉做彈性',
    '出一條關於分工的題目',
    '貿易',
    '利率',
    '貨幣',
  ])('something to be about: %s', (text) => expect(onlyHowToWrite(text)).toBe(false));
});

describe('"MC" that is marginal cost is a topic (k-1137)', () => {
  it('so the question picked does not decide it', () => {
    expect(onlyHowToWrite('a question on P = MC')).toBe(false);
    expect(onlyHowToWrite('another MC like this')).toBe(true);
  });
});

describe('asksNewFigures: the same question, other figures', () => {
  it.each([
    USER,
    'I just want to recreate this exact same question with the number changes',
    'the same question with different numbers',
    'Swap all the figures',
    'numbers should be changed',
    'use a new set of figures',
    'the exact same question',
    'New question on elasticity, change the numbers',
    '改數字',
    '出一條新長題目，不過改數字',
    '同一題，換過啲數字',
    '数字改一改',
    '用不同的數據再出一題',
  ])('%s', (text) => expect(asksNewFigures(text)).toBe(true));

  it.each([
    'New question like this',
    'one more like this',
    'the same question in Chinese',
    'the same one but harder',
    'keep the numbers, make it harder',
    "don't change the numbers",
    'a question on how the number of firms changes in the long run',
    'change the number of parts to 2',
    'change the figure to a demand curve',
    'Gains from trade',
    '再出一條類似的題目',
    '不要改數字，只改情境',
    '數字不變，改做中文',
    '關於貨幣數量的題目',
    '',
  ])('not: %s', (text) => expect(asksNewFigures(text)).toBe(false));
});

describe('sameFiguresAs: whether anything was changed', () => {
  it('the same set of numbers, however written; a question with none is never "the same"', () => {
    expect([...figuresIn('$1,200 for 3 units, 5.5% off, 3 again')]).toEqual(['1200', '3', '5.5']);
    expect(sameFiguresAs('| 1 | 20 |\n| 2 | 22 |', 'With 2 workers, 22; with 1, 20.')).toBe(true);
    expect(sameFiguresAs('| 1 | 20 |\n| 2 | 22 |', '| 1 | 20 |\n| 2 | 24 |')).toBe(false);
    expect(sameFiguresAs('State the law.', 'State the law.')).toBe(false);
  });
});
