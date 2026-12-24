'use client';

import { WarningIcon } from '@/components/ui/icons';
import { useMessages } from '@/i18n/language';
import { PAST_PAPER_MESSAGES } from './messages';
import type { PastPaperItem } from '@/pastpapers/pack';
import { drqSources, type WholePart } from '@/pastpapers/whole';
import type { SchemeFacts } from './pastPaperPreview';

/**
 * A long question's card in the Past paper bank, the pieces the screen and the editor's 題庫 tab
 * share (design § 3.2 item 2, k-0784): the Marking scheme button, folded by default, and the
 * lines under the card's bar: "part of a 3-part question", and with the scheme open each leaf
 * whose official scheme adds up to other than its printed marks. HKEAA's numbers are shown as
 * they are, never corrected (the user's D3).
 */

/** Marking scheme / 評卷參考: a real button (keyboard, screen readers), 44 px tall under a finger. */
export function SchemeButton({ open, facts, onToggle }: { open: boolean; facts: SchemeFacts; onToggle: () => void }) {
  const m = useMessages(PAST_PAPER_MESSAGES);
  const none = !facts.teacher;
  return (
    <button
      type="button"
      aria-expanded={none ? undefined : open}
      disabled={none}
      title={none ? m.schemeNone : open ? m.schemeHide : m.schemeShow}
      onClick={onToggle}
      data-pastpaper-scheme-button
      className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11.5px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-45 pointer-coarse:min-h-11 pointer-coarse:px-3 ${
        open ? 'border-accent bg-accent/10 font-medium text-ink' : 'border-line text-ink-muted hover:border-line-strong hover:text-ink'
      }`}
    >
      {m.scheme}
      {!none && (
        <svg aria-hidden="true" viewBox="0 0 12 12" className={`h-2.5 w-2.5 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}>
          <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </button>
  );
}

/**
 * A whole question's parts, each a switch (k-0830): take the question whole, or only the parts
 * ticked ("Q12(a), (c)"); its Sources always come along. `taken` undefined = every part.
 */
export function PartChips({ parts, taken, none = false, onToggle, title, className = '' }: {
  parts: readonly WholePart[];
  taken: readonly string[] | undefined;
  /** Nothing is picked yet: every switch reads off. */
  none?: boolean;
  onToggle: (letter: string) => void;
  /** What a tick does, where the Sources don't all come along. */
  title?: string;
  className?: string;
}) {
  const m = useMessages(PAST_PAPER_MESSAGES);
  if (parts.length < 2) return null;
  const on = (letter: string) => !none && (taken === undefined || taken.includes(letter));
  const count = parts.filter((part) => on(part.letter)).length;
  return (
    <div role="group" aria-label={m.takeParts} className={`flex flex-wrap items-center gap-1 text-[11.5px] ${className}`} data-pastpaper-part-chips>
      <span className="mr-0.5 text-ink-subtle">{m.takeParts}</span>
      {parts.map((part) => (
        <button
          key={part.letter}
          type="button"
          aria-pressed={on(part.letter)}
          aria-label={m.takePart(part.letter, part.marks)}
          title={title ?? m.takePartTitle}
          onClick={() => onToggle(part.letter)}
          data-pastpaper-part={part.letter}
          className={`cursor-pointer rounded-md border px-1.5 py-0.5 tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-11 pointer-coarse:min-w-11 ${
            on(part.letter) ? 'border-accent bg-accent/10 font-medium text-ink' : 'border-line text-ink-muted hover:border-line-strong hover:text-ink'
          }`}
        >
          ({part.letter}) <span className="font-normal text-ink-subtle">{part.marks}</span>
        </button>
      ))}
      {count > 0 && count < parts.length && <span className="ml-1 tabular-nums text-ink-subtle">{m.partsTaken(count, parts.length)}</span>}
    </div>
  );
}

/** "DRQ · Sources A to E", in the place an excerpt's card names its topic. */
export function DrqTag({ item }: { item: Pick<PastPaperItem, 'question'> }) {
  const m = useMessages(PAST_PAPER_MESSAGES);
  const letters = drqSources(item);
  return <span className="shrink-0 text-[11.5px] text-ink-subtle">{letters.length > 0 ? m.drqSources(letters[0], letters[letters.length - 1]) : m.drq}</span>;
}

/** The lines under the card's bar: what the excerpt is of, and the scheme's totals that differ (open only). */
export function LqCardNotes({ partOf, facts, open, className = '' }: { partOf?: number; facts?: SchemeFacts; open: boolean; className?: string }) {
  const m = useMessages(PAST_PAPER_MESSAGES);
  const off = open ? (facts?.mismatches ?? []) : [];
  if (partOf === undefined && off.length === 0) return null;
  return (
    <div className={`space-y-0.5 text-[11.5px] leading-snug ${className}`}>
      {partOf !== undefined && (
        <p className="text-ink-subtle" data-pastpaper-part-of>
          {m.partOf(partOf)}
        </p>
      )}
      {off.map((miss) => (
        <p key={miss.label} className="flex items-start gap-1 text-warn-ink" data-pastpaper-scheme-mismatch>
          <span className="mt-px shrink-0">
            <WarningIcon size={12} />
          </span>
          <span>{(miss.stated ? m.schemeStatesOff : m.schemeOff)(miss.label, miss.scheme, miss.printed)}</span>
        </p>
      ))}
    </div>
  );
}
