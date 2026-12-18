import type { Side } from '@/model/textSlots';
import { changedSlots, keeps, mayChange, type DraftSlot, type KeepScope } from '@/questionStudio/keep';
import type { Refinement, StudioDraft } from '@/questionStudio/types';
import { TURN_PARTS } from '@/questionStudio/understand';

/**
 * An AI change of a draft, as its review shows it (k-0964 C): each place that changed with its
 * words before and after (the diff is drawn from these), the places that stayed, and the ones that
 * moved though the teacher's words did not ask (after the writer was asked once more). Codes only;
 * the words are the catalogue's.
 */
export interface ReviewRow {
  slot: DraftSlot;
  /** Per side the draft is written in: its words before and after (the key: its letters). */
  sides: Array<{ side: Side; before: string; after: string }>;
}

export interface ChangeReviewModel {
  changed: ReviewRow[];
  unchanged: DraftSlot[];
  /** Changed, though outside the parts asked for. */
  notAsked: DraftSlot[];
  /** The key letter now (for "key C" among the unchanged). */
  key: number;
}

const LETTERS = 'ABCDEFGH';

/** What the ask let the change touch, as the keep check reads it (no parts named: nothing is held). */
export function scopeOfAsk(ask: Refinement): KeepScope | undefined {
  if (ask.kind !== 'change' || !ask.parts?.length) return undefined;
  const parts = TURN_PARTS.filter((p) => ask.parts!.includes(p));
  return { parts, ...(ask.options?.length ? { options: ask.options } : {}) };
}

const textAt = (d: StudioDraft, slot: DraftSlot, side: Side): string => {
  const draft = d.draft;
  switch (slot.kind) {
    case 'stem':
      return draft.stem[side] ?? '';
    case 'statement':
      return draft.statements[slot.at]?.[side] ?? '';
    case 'option':
      return draft.options[slot.at]?.[side] ?? '';
    case 'answer':
      return LETTERS[draft.answerIndex] ?? '?';
    case 'explanation':
      return draft.explanation[side] ?? '';
  }
};

const same = (a: DraftSlot, b: DraftSlot) => a.kind === b.kind && ('at' in a ? a.at : -1) === ('at' in b ? b.at : -1);

export function reviewOf(before: StudioDraft, after: StudioDraft, ask: Refinement, sides: readonly Side[]): ChangeReviewModel {
  const changed = changedSlots(before.draft, after.draft, sides);
  const all: DraftSlot[] = [
    { kind: 'stem' },
    ...after.draft.statements.map((_, at) => ({ kind: 'statement' as const, at })),
    ...after.draft.options.map((_, at) => ({ kind: 'option' as const, at })),
    { kind: 'answer' },
    { kind: 'explanation' },
  ];
  const scope = scopeOfAsk(ask);
  const written = sides.filter((side) => [before, after].some((d) => (d.draft.stem[side] ?? '').trim()));
  const shownSides: Side[] = written.length ? written : [...sides];
  return {
    changed: changed.map((slot) => ({
      slot,
      sides: (slot.kind === 'answer' ? shownSides.slice(0, 1) : shownSides).map((side) => ({ side, before: textAt(before, slot, side), after: textAt(after, slot, side) })),
    })),
    unchanged: all.filter((slot) => !changed.some((c) => same(c, slot))),
    notAsked: keeps(scope) ? changed.filter((slot) => !mayChange(slot, scope)) : [],
    key: after.draft.answerIndex,
  };
}

/**
 * Places as a short list, in reading order: neighbouring statements and options run together
 * ("options A–C", "statements (1), (2)"). `words` says one group in the catalogue's words.
 */
export function groupSlots(slots: readonly DraftSlot[]): Array<{ kind: DraftSlot['kind']; at: number[] }> {
  const out: Array<{ kind: DraftSlot['kind']; at: number[] }> = [];
  for (const slot of slots) {
    const last = out.at(-1);
    if (last && last.kind === slot.kind && 'at' in slot) last.at.push(slot.at);
    else out.push({ kind: slot.kind, at: 'at' in slot ? [slot.at] : [] });
  }
  return out;
}

/** Indices as labels: three or more in a row as a range ("A–C"), else listed ("A, C"). */
export function runsOf(at: readonly number[], label: (i: number) => string, sep: string): string {
  const parts: string[] = [];
  let i = 0;
  while (i < at.length) {
    let j = i;
    while (j + 1 < at.length && at[j + 1] === at[j] + 1) j += 1;
    if (j - i >= 2) parts.push(`${label(at[i])}–${label(at[j])}`);
    else for (let k = i; k <= j; k += 1) parts.push(label(at[k]));
    i = j + 1;
  }
  return parts.join(sep);
}
