import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { elideName, leadingWord, sharedStart } from './elideName';
import { FittedName } from './FittedName';

/** A box `n` characters wide (wide characters count two, as they render). */
const box = (n: number) => (text: string) =>
  [...text].reduce((w, ch) => w + (/[㐀-鿿]/.test(ch) ? 2 : 1), 0) <= n;

const P1 = 'DBS (Diocesan Boys’ School) S6 Economics 2024 Mock Paper 1';

/**
 * k-0762: papers from one school all start with its name, so an end-cut name ("DBS…")
 * left the teacher unable to tell which paper was open. The shortened name keeps the
 * school and the end, and the words where it differs from the teacher's other papers.
 */
describe('shortening a name in the middle', () => {
  it('leaves a name that fits alone', () => {
    expect(elideName('Unit 3 Demand', box(40))).toBe('Unit 3 Demand');
    expect(elideName('  Unit 3  ', box(40))).toBe('Unit 3');
  });

  it('keeps the first word and as much of the end as fits', () => {
    const out = elideName(P1, box(30));
    expect(out).toBe('DBS … 2024 Mock Paper 1');
    expect(out.endsWith('Mock Paper 1')).toBe(true);
  });

  it('cuts at a word start when one is near, not inside a word', () => {
    const out = elideName(P1, box(44));
    expect(out.startsWith('DBS … ')).toBe(true);
    const tail = out.slice('DBS … '.length);
    expect(P1.includes(` ${tail}`)).toBe(true);
  });

  it('always fits what it returns', () => {
    for (let n = 3; n <= 60; n++) {
      const out = elideName(P1, box(n));
      if (out !== '…') expect(box(n)(out), `width ${n}: ${out}`).toBe(true);
    }
  });

  it('keeps the end when even the first word has no room beside it', () => {
    expect(elideName(P1, box(8))).toBe('…Paper 1');
  });

  it('shortens a Chinese name with no spaces by its first characters', () => {
    const name = '拔萃男書院中六經濟科2024年模擬試卷一';
    const out = elideName(name, box(24));
    expect(out.startsWith('拔萃男書…')).toBe(true);
    expect(out.endsWith('模擬試卷一')).toBe(true);
  });

  it('shows where a name differs from another when the end would hide it', () => {
    const a = 'DBS S6 Economics 2023 Mock Paper 1 (final version for printing)';
    const b = 'DBS S6 Economics 2024 Mock Paper 1 (final version for printing)';
    const keepFrom = sharedStart(a, [b]);
    expect(a.slice(keepFrom)).toMatch(/^2023/);
    const out = elideName(a, box(30), { keepFrom });
    expect(out).toMatch(/^DBS … 2023 /);
    expect(out.endsWith('…')).toBe(true);
    expect(box(30)(out)).toBe(true);
  });

  it('keeps the plain end-keeping cut when it already shows the difference', () => {
    const p2 = P1.replace('Paper 1', 'Paper 2');
    expect(elideName(P1, box(30), { keepFrom: sharedStart(P1, [p2]) })).toBe(elideName(P1, box(30)));
  });
});

describe('the words a name shares with the others', () => {
  it('is the start of the first differing word', () => {
    const p2 = P1.replace('Paper 1', 'Paper 2');
    expect(P1.slice(sharedStart(P1, [p2]))).toBe('Paper 1');
  });

  it('ignores identical names and names sharing only the first word', () => {
    expect(sharedStart(P1, [P1])).toBeUndefined();
    expect(sharedStart(P1, ['DBS Form 4 quiz'])).toBeUndefined();
    expect(sharedStart(P1, [])).toBeUndefined();
  });

  it('protects from the differing character in a run of Chinese', () => {
    const a = '拔萃男書院中六經濟科模擬試卷一';
    const b = '拔萃男書院中六經濟科模擬試卷二';
    expect(a.slice(sharedStart(a, [b]))).toBe('一');
  });
});

describe('the first word kept in front', () => {
  it('is the school code, without a bracketed gloss', () => {
    expect(leadingWord(P1)).toBe('DBS');
    expect(leadingWord('DBS(Diocesan) Mock')).toBe('DBS');
    expect(leadingWord('S6A Economics')).toBe('S6A');
  });

  it('is cut short for a long run', () => {
    expect(leadingWord('拔萃男書院中六經濟')).toBe('拔萃男書');
    expect(leadingWord('Supercalifragilistic Mock')).toBe('');
  });
});

describe('FittedName without layout', () => {
  it('renders the whole name, with no tooltip, when nothing has been measured', () => {
    const html = renderToStaticMarkup(createElement(FittedName, { text: P1, className: 'truncate' }));
    expect(html).toBe(`<span class="truncate">${P1}</span>`);
  });
});
