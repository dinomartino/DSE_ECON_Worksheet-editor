import type { McqDraft } from '@/generate/types';
import type { Side } from '@/model/textSlots';
import type { TurnPart } from './understand';

/**
 * What a change of a draft may touch (k-0964 C): the parts the teacher's words (or the target
 * chips) named, and the option letters. Everything else is to stay word for word; the computer
 * checks it did, asks the writer once more if not, and the card names what still moved.
 *
 * The same lines as a paper question's Modify (`questionChat/scope.ts`), for a draft:
 * - Stem, statements: themselves. Options: the letters named (every option when none is).
 * - The key may move with a changed stem, statements or options (or when asked for).
 * - The explanation may follow any change: a new option or stem can make its reasons wrong.
 * - Numbers, language, a diagram or a table run through every field: nothing is checked.
 */
export interface KeepScope {
  parts: readonly TurnPart[];
  /** Option indices (0 = A) the words named; absent or empty = every option. */
  options?: readonly number[];
}

/** One place in a draft. */
export type DraftSlot = { kind: 'stem' } | { kind: 'statement'; at: number } | { kind: 'option'; at: number } | { kind: 'answer' } | { kind: 'explanation' };

const SPANS: readonly TurnPart[] = ['numbers', 'language', 'diagram', 'table'];
const LETTERS = 'ABCDEFGH';

/** Whether this scope keeps anything at all. */
export const keeps = (scope: KeepScope | undefined): scope is KeepScope => scope !== undefined && scope.parts.length > 0 && !scope.parts.some((p) => SPANS.includes(p));

/** Whether a change in `scope` may move this slot. */
export function mayChange(slot: DraftSlot, scope: KeepScope): boolean {
  const has = (p: TurnPart) => scope.parts.includes(p);
  switch (slot.kind) {
    case 'stem':
      return has('stem');
    case 'statement':
      return has('statements');
    case 'option': {
      if (!has('options')) return false;
      const picked = scope.options ?? [];
      return picked.length === 0 || picked.includes(slot.at);
    }
    case 'answer':
      return has('answer') || has('options') || has('stem') || has('statements');
    case 'explanation':
      return true;
  }
}

/**
 * Words as compared: spacing is no change. English collapses it; 中文 drops it (the writer may
 * write "由 $20 提高" as "由$20提高", seen in the live run, k-0964 C).
 */
const flat = (text: string | undefined, side: Side) => (side === 'zh' ? (text ?? '').replace(/\s+/g, '') : (text ?? '').replace(/\s+/g, ' ').trim());
type Bi = Partial<Record<Side, string>>;
const differs = (a: Bi | undefined, b: Bi | undefined, sides: readonly Side[]) => sides.some((side) => flat(a?.[side], side) !== flat(b?.[side], side));

/** Every slot whose words (on the sides the draft is written in) or key differ, in reading order. */
export function changedSlots(before: McqDraft, after: McqDraft, sides: readonly Side[]): DraftSlot[] {
  const out: DraftSlot[] = [];
  if (differs(before.stem, after.stem, sides)) out.push({ kind: 'stem' });
  for (let at = 0; at < Math.max(before.statements.length, after.statements.length); at += 1) {
    if (differs(before.statements[at], after.statements[at], sides)) out.push({ kind: 'statement', at });
  }
  for (let at = 0; at < Math.max(before.options.length, after.options.length); at += 1) {
    if (differs(before.options[at], after.options[at], sides)) out.push({ kind: 'option', at });
  }
  if (before.answerIndex !== after.answerIndex) out.push({ kind: 'answer' });
  if (differs(before.explanation, after.explanation, sides)) out.push({ kind: 'explanation' });
  return out;
}

/** What moved that the scope did not ask for (none when the scope keeps nothing). */
export function unasked(before: McqDraft, after: McqDraft, sides: readonly Side[], scope: KeepScope | undefined): DraftSlot[] {
  if (!keeps(scope)) return [];
  return changedSlots(before, after, sides).filter((slot) => !mayChange(slot, scope));
}

const slotWords = (slot: DraftSlot): string =>
  slot.kind === 'stem' ? 'the stem' : slot.kind === 'statement' ? `statement (${slot.at + 1})` : slot.kind === 'option' ? `option ${LETTERS[slot.at] ?? '?'}` : slot.kind === 'answer' ? 'the key' : 'the explanation';

/** The second ask (to the writer, in English whatever the paper's language): what to put back. */
export function keepNote(slots: readonly DraftSlot[]): string {
  const words = slots.map(slotWords);
  const list = words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : (words[0] ?? '');
  return `Your last version also changed ${list}, which the teacher did not ask for. Copy those from "draft" exactly, word for word, in every language, and change only what the note asks.`;
}
