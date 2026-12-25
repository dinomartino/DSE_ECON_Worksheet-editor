import { describe, expect, it } from 'vitest';
import { plain } from '@/model/text';
import type { RichText } from '@/model/types';
import { normalizeEn, normalizeZh, traditionalize } from './normalize';

const zh = (text: string) => plain(normalizeZh([{ text }]).runs);
const en = (text: string) => plain(normalizeEn([{ text }]).runs);

describe('normalizeZh', () => {
  it('widens punctuation next to Chinese, not between digits', () => {
    expect(zh('價格上升,需求量下降.')).toBe('價格上升，需求量下降。');
    expect(zh('為甚麼?')).toBe('為甚麼？');
    expect(zh('資料A: 參考以下資料')).toBe('資料A：參考以下資料');
    expect(zh('增加1.5百萬')).toBe('增加1.5百萬');
    expect(zh('3,000')).toBe('3,000');
  });

  it('widens parentheses around Chinese only', () => {
    expect(zh('價格 ($)')).toBe('價格 ($)');
    expect(zh('本地生產總值 (GDP)')).toBe('本地生產總值 (GDP)');
    expect(zh('(提示:參考圖1)')).toBe('（提示：參考圖1）');
  });

  it('quotes Chinese with 「」 and fixes HK forms', () => {
    expect(zh('老師說"價格會上升"')).toBe('老師說「價格會上升」');
    expect(zh('什麼是住户?')).toBe('甚麼是住戶？');
    expect(zh('沿着需求曲線')).toBe('沿著需求曲線');
  });

  it('removes a typed space between CJK and Latin or digits, and keeps it around =', () => {
    expect(zh('資料 A 顯示 2025 年')).toBe('資料A顯示2025年');
    expect(zh('AD = 總需求')).toBe('AD = 總需求');
    expect(zh('MC = MR')).toBe('MC = MR');
  });

  it('spaces money in 百萬元 / 億元 as HKDSE papers print it, and nothing else (u-soxn)', () => {
    expect(zh('政府耗資30億元。')).toBe('政府耗資30 億元。');
    expect(zh('政府耗資30 億元。')).toBe('政府耗資30 億元。');
    expect(zh('名義本地生產總值為400百萬元，增加1 500百萬元')).toBe('名義本地生產總值為400 百萬元，增加1 500 百萬元');
    expect(zh('約5.5億元')).toBe('約5.5 億元');
    // The general rule stands: no space for other units, a scale without 元, or a heading's unit.
    expect(zh('增加1.5百萬')).toBe('增加1.5百萬');
    expect(zh('450 億')).toBe('450億');
    expect(zh('2025 年，$5 元')).toBe('2025年，$5元');
    expect(zh('資產（百萬元）')).toBe('資產（百萬元）');
    // A teacher's own spacing (Improve wording) is still left as typed.
    expect(plain(normalizeZh([{ text: '耗資30億元' }], { keepSpaces: true }).runs)).toBe('耗資30億元');
  });

  it('never touches subscripts or blanks, and keeps run boundaries', () => {
    const runs: RichText = [
      { text: '價格由P' },
      { text: '1', vertAlign: 'subscript' },
      { text: ' 上升,減少' },
      { text: '    ', underline: true },
      { text: '.' },
    ];
    const out = normalizeZh(runs);
    expect(out.normalized).toBe(true);
    expect(out.runs).toEqual([
      { text: '價格由P' },
      { text: '1', vertAlign: 'subscript' },
      { text: '上升，減少' },
      { text: '    ', underline: true },
      { text: '.' },
    ]);
  });

  it('reports no change as the same runs', () => {
    const runs: RichText = [{ text: '價格上升。' }];
    expect(normalizeZh(runs)).toEqual({ runs, normalized: false });
  });
});

describe('normalizeEn', () => {
  it('mirrors punctuation and widths', () => {
    expect(en('Price rises，so demand falls。')).toBe('Price rises, so demand falls.');
    expect(en('「Good X」（units）')).toBe('“Good X”(units)');
    expect(en('Ｑ１  rises')).toBe('Q1 rises');
  });
});

describe('traditionalize', () => {
  it('converts what remains and lists each pair once', () => {
    const out = traditionalize([{ text: '这个这' }]);
    expect(plain(out.runs)).toBe('這個這');
    expect(out.converted).toEqual([{ from: '这', to: '這' }, { from: '个', to: '個' }]);
  });
});

describe('normalizeZh on long or odd text', () => {
  it('reads past spaces and through nested brackets as before', () => {
    expect(zh('價格   , 上升')).toBe('價格   ，上升');
    expect(zh('甲(乙(丙)丁)戊')).toBe('甲（乙（丙）丁）戊');
    expect(zh('價格 (P(Q)) 上升')).toBe('價格 (P(Q)) 上升');
    expect(zh('甲((,))乙')).toBe('甲((,))乙');
    expect(zh('甲(，)乙')).toBe('甲(，)乙');
  });

  it('takes a time that grows with the text, not with its square', () => {
    // Each took minutes: every space looked past all the others, every bracket read all inside it.
    const start = performance.now();
    normalizeZh([{ text: `價${' '.repeat(100_000)}格` }]);
    normalizeZh([{ text: `${'('.repeat(30_000)}價${')'.repeat(30_000)}` }]);
    expect(performance.now() - start).toBeLessThan(4000);
  });
});
