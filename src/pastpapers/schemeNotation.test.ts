import { describe, expect, it } from 'vitest';
import { parseNotation } from './schemeNotation';

/**
 * HKEAA's allocation notation at the end of a plain-text answer line (u-6yzr): every spelling
 * the trial LQ export carries, and the lines left as HKEAA wrote them.
 */
describe('the notation a plain-text answer line ends in', () => {
  it('reads every spelling of "n@" and "max: m" in the public papers', () => {
    expect(parseNotation('@2; max: 4')).toEqual({ words: '', each: 2, max: 4 });
    expect(parseNotation('2@; max: 4')).toEqual({ words: '', each: 2, max: 4 });
    expect(parseNotation('1@, max: 2')).toEqual({ words: '', each: 1, max: 2 });
    expect(parseNotation('1 @, max : 3*')).toEqual({ words: '', each: 1, max: 3, star: true });
    expect(parseNotation('@1')).toEqual({ words: '', each: 1 });
    expect(parseNotation('2@')).toEqual({ words: '', each: 2 });
    expect(parseNotation('- any other relevant point @ 1; max: 2')).toEqual({ words: '- any other relevant point', each: 1, max: 2 });
    expect(parseNotation('[Mark the FIRST TWO points only.]\t@2; max: 4')).toEqual({
      words: '[Mark the FIRST TWO points only.]',
      each: 2,
      max: 4,
    });
  });

  it('leaves a line whose notation sits in prose, or says more than n@ and max, as printed', () => {
    for (const line of [
      '(1) for naming + @1; max: 3 for reasons',
      '(Answer must match with (a); @1; max: 2)',
      '@1; max: 3 (remaining marks)',
      '@4; anyone',
      '@2 (any three)',
      '2@ x 3',
      '2@ x 2 = 4',
      '@1+1; max: 4',
      'Q12@',
      'contact@1',
      '@0',
      'max: 4',
      'Demand increases.',
    ]) {
      expect(parseNotation(line), line).toBeUndefined();
    }
  });
});
