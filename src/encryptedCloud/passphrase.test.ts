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

  it('draws in the uneven top of the 32-bit range are dropped, not folded in', () => {
    const limit = Math.floor(0x1_0000_0000 / 7776) * 7776;
    const queue = [limit, 0xffff_ffff, 5];
    expect(unbiasedIndex(7776, () => queue.shift()!)).toBe(5);
  });
});
