import { describe, expect, it } from 'vitest';
import { isEnglishOnly, isSymbolOnly } from './symbols';
import { rt } from './text';
import type { RichText } from './types';

describe('isSymbolOnly', () => {
  const symbols: Array<[string, RichText]> = [
    ['E₀', rt('E₀')],
    ['a vertAlign S₁', [{ text: 'S' }, { text: '1', vertAlign: 'subscript' }]],
    ['AD', rt('AD')],
    ['D₀ → D₁', rt('D₀ → D₁')],
    ['$14 000', rt('$14 000')],
    ['2025-26', rt('2025-26')],
    ['(%)', rt('(%)')],
    ['MC = MR', rt('MC = MR')],
    ['P*', rt('P*')],
    ['Qd', rt('Qd')],
    ['SRAS', rt('SRAS')],
    ['ΔQ', rt('ΔQ')],
    ['HK$500', rt('HK$500')],
    ['AS', rt('AS')],
    ['A', rt('A')],
    ['Pw', rt('Pw')],
  ];
  // One test per table, each row named in its assertion (k-0611: was one test per row).
  it('labels and symbols are symbol-only', () => {
    for (const [label, runs] of symbols) expect(isSymbolOnly(runs), label).toBe(true);
  });

  const words: Array<[string, RichText]> = [
    ['Tax', rt('Tax')],
    ['Price ($)', rt('Price ($)')],
    ['Good X', rt('Good X')],
    ['Qty', rt('Qty')],
    ['價格', rt('價格')],
    ['S₁ 供應', rt('S₁ 供應')],
    ['END OF PAPER', rt('END OF PAPER')],
    ['PAPER 2', rt('PAPER 2')],
    ['ECON', rt('ECON')],
    ['TOTAL', rt('TOTAL')],
    ['ONE', rt('ONE')],
    ['No', rt('No')],
    ['OR', rt('OR')],
    ['or', rt('or')],
    ['e.g.', rt('e.g.')],
    ['blank', []],
    ['whitespace', rt('  \n')],
  ];
  it('words, blanks and whitespace are not', () => {
    for (const [label, runs] of words) expect(isSymbolOnly(runs), label).toBe(false);
  });
});

describe('isEnglishOnly (k-0941)', () => {
  it('English words with no CJK are', () => {
    for (const text of ['Firms', 'Households', 'Primary\nproduction', 'Flow of money', 'e.g. tax']) {
      expect(isEnglishOnly(rt(text)), text).toBe(true);
    }
  });

  it('any Chinese, a symbol, a number or a blank is not', () => {
    for (const text of ['廠商', 'GDP 增長', 'Firms 廠商', 'S₁', 'MC = MR', 'GDP', '$14 000', '2024', 'X', '  ', '']) {
      expect(isEnglishOnly(text ? rt(text) : []), text).toBe(false);
    }
  });

  it('a paper code is not: hyphened capitals with a year or ECON (k-1090)', () => {
    for (const text of ['2026-27-ECON 1–', '2019-DSE-ECON 2–14', 'SPCC-2026-ECON 1–', 'SPCC-ECON 2–', '2026-27-MOCK/P1']) {
      expect(isEnglishOnly(rt(text)), text).toBe(false);
    }
    // Split across formatted runs, it is still one code.
    expect(isEnglishOnly([{ text: '2026-27-', bold: true }, { text: 'ECON 1–' }])).toBe(false);
  });

  it('a web or email address, or roman-numeral labels, are not (k-1090)', () => {
    for (const text of [
      'www.censtatd.gov.hk', 'https://www.hkma.gov.hk/eng/data?id=3', 'censtatd.gov.hk', '(www.info.gov.hk)',
      'www.censtatd.gov.hk, www.hkma.gov.hk', 'enquiry@school.edu.hk', '(i), (iii)', '（ii）、（iv）',
    ]) {
      expect(isEnglishOnly(rt(text)), text).toBe(false);
    }
  });

  it('English beside a code or address still is (k-1090)', () => {
    for (const text of [
      'Source: www.censtatd.gov.hk', 'Mock 2026-27-ECON 1–', '2026-27-Mock-ECON', 'PAPER 2', 'PAPER-2', 'END-OF-PAPER',
      'ECON 1', '(i) and (iii) only', 'e.g. www.gov.hk', 'Supply and demand.Then',
      // Names can't be told from English words: still counted.
      'Peter', 'Mr Chan',
    ]) {
      expect(isEnglishOnly(rt(text)), text).toBe(true);
    }
  });
});
