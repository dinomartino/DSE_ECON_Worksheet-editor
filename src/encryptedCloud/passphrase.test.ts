import { describe, expect, it } from 'vitest';
import { EFF_WORDS } from './effWords';
import { suggestPassphrase, unbiasedIndex } from './passphrase';

describe('passphrase', () => {
  it('the word list is EFF’s whole long list, no repeats', () => {
    expect(EFF_WORDS).toHaveLength(7776);
    expect(new Set(EFF_WORDS).size).toBe(7776);
    expect(EFF_WORDS[0]).toBe('abacus');
    expect(EFF_WORDS[7775]).toBe('zoom');
  });

  it('five list words from the random source', () => {
    const phrase = suggestPassphrase();
    const words = phrase.split('-');
    expect(words).toHaveLength(5);
    for (const w of words) expect(EFF_WORDS).toContain(w);
    // Fixed draws pick fixed words: 0 → first, 7775 → last.
    let n = 0;
    const draws = [0, 7775, 1, 2, 3];
    expect(suggestPassphrase((count) => Uint32Array.from({ length: count }, () => draws[n++ % 5]))).toBe('abacus-zoom-abdomen-abdominal-abide');
  });

  it('list words that hold the separator are drawn again, so a suggestion is always five words (k-0916)', () => {
    // EFF's list itself has four hyphenated entries; CI once drew drop-down and split into six.
    const hyphenated = EFF_WORDS.filter((w) => w.includes('-'));
    expect(hyphenated).toEqual(['drop-down', 'felt-tip', 't-shirt', 'yo-yo']);
    const at = hyphenated.map((w) => EFF_WORDS.indexOf(w));
    // Every hyphenated index first, each followed by a plain word; then one more plain word.
    const queue = [at[0], 0, at[1], 7775, at[2], 1, at[3], 2, 3];
    const phrase = suggestPassphrase((count) => Uint32Array.from({ length: count }, () => queue.shift() ?? 4));
    expect(phrase).toBe('abacus-zoom-abdomen-abdominal-abide');
    expect(phrase.split('-')).toHaveLength(5);
  });

  it('draws in the uneven top of the 32-bit range are dropped, not folded in', () => {
    const limit = Math.floor(0x1_0000_0000 / 7776) * 7776;
    const queue = [limit, 0xffff_ffff, 5];
    expect(unbiasedIndex(7776, () => queue.shift()!)).toBe(5);
  });
});
