import { describe, expect, it } from 'vitest';
import { loadVectors } from './vectors';
import { MAX_BODY, MAX_DOCUMENT } from './object';
import { padme } from './padme';

interface Primitives {
  padme: { length: number; padme: number }[];
  maxDoc: number;
  maxBody: number;
}
const v = loadVectors<Primitives>('primitives');

describe('padme (spec § 6.2)', () => {
  it.each(v.padme)('padme($length) = $padme', ({ length, padme: want }) => {
    expect(padme(length)).toBe(want);
  });

  it('the caps match the frozen ones (§ 6.6)', () => {
    expect(MAX_DOCUMENT).toBe(v.maxDoc);
    expect(MAX_BODY).toBe(v.maxBody);
  });

  it('never shrinks and is idempotent', () => {
    for (let x = 8; x < 5000; x++) {
      const p = padme(x);
      expect(p).toBeGreaterThanOrEqual(x);
      expect(padme(p)).toBe(p);
    }
  });

  it('refuses sizes below 2', () => {
    expect(() => padme(1)).toThrow(RangeError);
  });
});
