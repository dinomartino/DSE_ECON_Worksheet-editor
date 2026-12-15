import { EFF_WORDS } from './effWords';

/**
 * "Suggest a passphrase" (PLAN § 3.6): five words from EFF's 7,776-word list, ≈ 64.6 bits, picked
 * with the operating system's random numbers (never `Math.random`, `src/vault/noMathRandom.test.ts`
 * covers `src/vault`; this file keeps the same rule) and without bias (rejection sampling).
 * Shown for the teacher to keep or change; never stored or sent.
 *
 * The words are joined with `-`, and EFF's list has four entries that hold one (drop-down,
 * felt-tip, t-shirt, yo-yo). Those are drawn again, so a suggestion always reads as exactly
 * five words, the same five when typed on another computer (k-0916). The other 7,772 words
 * stay equally likely: 5 × log2(7772) ≈ 64.6 bits, as before.
 */

export const PASSPHRASE_SEPARATOR = '-';

export const PASSPHRASE_WORDS = 5;

export type RandomWords = (count: number) => Uint32Array;
const systemWords: RandomWords = (count) => globalThis.crypto.getRandomValues(new Uint32Array(count));

/** An index in [0, n) from 32-bit draws, dropping the uneven top so every index is equally likely. */
export function unbiasedIndex(n: number, draw: () => number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  for (;;) {
    const x = draw();
    if (x < limit) return x % n;
  }
}

export function suggestPassphrase(random: RandomWords = systemWords, words: readonly string[] = EFF_WORDS): string {
  let pool = random(16);
  let at = 0;
  const draw = () => {
    if (at >= pool.length) {
      pool = random(16);
      at = 0;
    }
    return pool[at++];
  };
  const pick = () => {
    for (;;) {
      const word = words[unbiasedIndex(words.length, draw)];
      if (!word.includes(PASSPHRASE_SEPARATOR)) return word;
    }
  };
  return Array.from({ length: PASSPHRASE_WORDS }, pick).join(PASSPHRASE_SEPARATOR);
}
