'use client';

import { useMemo } from 'react';
import { WarningIcon } from '@/components/ui/icons';
import type { Messages } from '@/i18n/catalogue';
import { useMessages } from '@/i18n/language';
import { diffText } from '@/polish/diff';
import type { DraftSlot } from '@/questionStudio/keep';
import { STUDIO_CHAT_MESSAGES } from './chat.messages';
import { groupSlots, reviewOf, runsOf } from './reviewModel';
import type { ChatDraft } from './chatTypes';
import { changeUnderReview } from './versions';

type M = Messages<typeof STUDIO_CHAT_MESSAGES>;
const LETTERS = 'ABCDEFGH';

/** Places in the catalogue's words: "the stem, options A–C, key C"; `last` joins the last two ("option D and the explanation"). */
export function slotsWords(slots: readonly DraftSlot[], key: number, m: M, sep: string, last = sep): string {
  const words = groupSlots(slots)
    .map((g) => {
      switch (g.kind) {
        case 'stem':
          return m.reviewStem;
        case 'statement':
          return (g.at.length === 1 ? m.reviewStatement : m.reviewStatements)(runsOf(g.at, (i) => `(${i + 1})`, ', '));
        case 'option':
          return (g.at.length === 1 ? m.reviewOption : m.reviewOptions)(runsOf(g.at, (i) => LETTERS[i] ?? '?', ', '));
        case 'answer':
          return key >= 0 ? m.reviewKey(LETTERS[key] ?? '?') : m.reviewKeyMoved;
        case 'explanation':
          return m.reviewExplanation;
      }
    });
  return words.length > 1 ? `${words.slice(0, -1).join(sep)}${last}${words.at(-1)}` : (words[0] ?? '');
}

/**
 * An AI change of a draft, for the teacher to review (k-0964 C, PROPOSAL.md mock 3): what changed,
 * struck and marked; what stayed; anything that moved though it was not asked for; Keep / Undo /
 * Try again. Shown until one is tapped (or another version is shown). Nothing here prints.
 */
export function ChangeReview({ draft, busy, onKeep, onUndo, onAgain }: { draft: ChatDraft; busy: boolean; onKeep: () => void; onUndo: () => void; onAgain: () => void }) {
  const m = useMessages(STUDIO_CHAT_MESSAGES);
  const review = changeUnderReview(draft);
  const sides = draft.entry.request.sides;
  const model = useMemo(() => (review ? reviewOf(review.before, review.after, review.ask, sides) : undefined), [review, sides]);
  if (!review || !model || draft.state === 'added') return null;
  const fromNo = review.before.version ?? 0;
  const small =
    'cursor-pointer rounded-lg border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50';
  return (
    <section aria-label={m.reviewLabel} className="mx-3 my-2 rounded-lg border border-line bg-surface px-3 py-2 text-[12.5px] leading-snug" data-change-review data-print-hide>
      <p className="font-semibold text-ink">{model.changed.length ? m.reviewTitle(slotsWords(model.changed.map((r) => r.slot), -1, m, m.reviewSep, m.reviewLast)) : m.reviewNothing}</p>
      {model.changed.map((row, i) => (
        <div key={i} className="mt-1.5" data-review-row={row.slot.kind}>
          <p className="text-[10.5px] font-semibold uppercase tracking-wide text-ink-subtle">{slotsWords([row.slot], -1, m, '')}</p>
          {row.sides.map(({ side, before, after }) => (
            <p key={side} lang={side === 'zh' ? 'zh-HK' : 'en'} className="whitespace-pre-wrap break-words text-ink">
              {(before === after ? [{ op: 'same' as const, text: after }] : diffText(before, after)).map((part, k) =>
                part.op === 'same' ? (
                  <span key={k}>{part.text}</span>
                ) : part.op === 'del' ? (
                  <del key={k} data-diff-op="del" className="rounded-sm bg-danger-soft text-danger-ink decoration-danger-ink/60">
                    {part.text}
                  </del>
                ) : (
                  <ins key={k} data-diff-op="ins" className="rounded-sm bg-accent-soft text-accent-ink no-underline">
                    {part.text}
                  </ins>
                ),
              )}
            </p>
          ))}
        </div>
      ))}
      {model.unchanged.length > 0 && (
        <p className="mt-1.5 text-[11.5px] text-ink-muted" data-review-unchanged>
          {m.reviewUnchanged(slotsWords(model.unchanged, model.key, m, m.reviewDot))}
        </p>
      )}
      {model.notAsked.length > 0 && (
        <p className="mt-1.5 flex items-start gap-1.5 text-[12px] text-danger-ink" role="note" data-review-not-asked>
          <WarningIcon size={13} className="mt-0.5 shrink-0" /> {m.reviewNotAsked(slotsWords(model.notAsked, -1, m, m.reviewSep, m.reviewLast))}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <button type="button" className="cursor-pointer rounded-lg bg-ok px-2.5 py-1 text-[12px] font-medium text-white hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" title={m.reviewKeepTitle} onClick={onKeep} data-review-keep>
          {m.reviewKeep}
        </button>
        <button type="button" className={small} disabled={busy} title={m.reviewUndoTitle(fromNo)} onClick={onUndo} data-review-undo>
          {m.reviewUndo}
        </button>
        <button type="button" className={small} disabled={busy} title={m.reviewAgainTitle(fromNo)} onClick={onAgain} data-review-again>
          {m.reviewAgain}
        </button>
      </div>
    </section>
  );
}
