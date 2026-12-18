import { describe, expect, it } from 'vitest';
import { trimmedAnswerLines } from './answerSpaceTrim';

const ADVANCE = 32;
const trim = (lines: number, pieces: number, pastPx: number) => trimmedAnswerLines({ lines, pieces, pastPx, advancePx: ADVANCE, min: 1 });

describe('trimmedAnswerLines: a part-less long question past its sheet (k-0972)', () => {
  it('a question the paginator split across two sheets keeps every line the teacher set', () => {
    // The user's Q6: its stem ends one sheet (23 px into the footer band) and its lines go on the next.
    expect(trim(6, 2, 23)).toBeUndefined();
    expect(trim(2, 2, 23)).toBeUndefined();
    expect(trim(14, 3, 400)).toBeUndefined();
  });

  it('a question drawn whole on one sheet and hanging past its edge loses only the lines that hang over', () => {
    expect(trim(12, 1, 3 * ADVANCE)).toBe(9);
    expect(trim(12, 1, 2 * ADVANCE + 1)).toBe(9);
    expect(trim(3, 1, 10 * ADVANCE)).toBe(1);
  });

  it('inside the edge, a sub-pixel wobble, one line or nothing measured: left alone', () => {
    expect(trim(6, 1, 0)).toBeUndefined();
    expect(trim(6, 1, -40)).toBeUndefined();
    expect(trim(6, 1, 1)).toBeUndefined();
    expect(trim(1, 1, 200)).toBeUndefined();
    expect(trim(6, 0, 200)).toBeUndefined();
  });
});
