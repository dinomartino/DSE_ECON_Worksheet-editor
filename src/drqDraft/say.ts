import { DRQ_NOTE_MESSAGES as M } from './messages';
import type { BiDraft } from './types';

/**
 * One finding in both interface languages (k-1037). An argument may itself be a pair (a label of
 * the draft, a place): each wording takes its own side, the other where that one is empty.
 */
type Each<A extends unknown[]> = { [K in keyof A]: A[K] | BiDraft };

const isPair = (x: unknown): x is BiDraft => typeof x === 'object' && x !== null && 'en' in x && 'zh' in x;

export function say<A extends unknown[]>(entry: { readonly en: (...args: A) => string; readonly zh: (...args: A) => string }, ...args: Each<A>): BiDraft {
  const on = (side: 'en' | 'zh') => entry[side](...(args.map((a) => (isPair(a) ? a[side] || a.en || a.zh : a)) as A));
  return { en: on('en'), zh: on('zh') };
}

/** A place as each language prints it; the English one is what a note's `where` keeps. */
export function placeWords(where: string): BiDraft {
  const source = /^Source (.+)$/.exec(where);
  if (source) return say(M.sourceAt, source[1]);
  if (where === M.aFact.en) return M.aFact;
  if (where === M.openingLine.en) return M.openingLine;
  return { en: where, zh: where };
}

/** "6.5, 4.2" / 「6.5、4.2」. */
export const listed = (items: readonly string[]): BiDraft => ({ en: items.join(', '), zh: items.join('、') });
