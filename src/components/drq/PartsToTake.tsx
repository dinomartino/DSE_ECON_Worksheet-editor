'use client';

import type { ReactNode } from 'react';
import { PartChips } from '@/components/pastpapers/PastPaperLqCard';
import { useMessages } from '@/i18n/language';
import { partsAsked, sourcesForParts, type DrqPart } from '@/model/drqParts';
import type { Question } from '@/model/types';
import { DRQ_PARTS_MESSAGES } from './parts.messages';

const SMALL = 'cursor-pointer rounded-md border border-line bg-surface px-2 py-0.5 text-[11.5px] text-ink hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-40';

/** "(a), (c)" in the interface's language. */
export function useLetters(): (letters: readonly string[]) => string {
  const m = useMessages(DRQ_PARTS_MESSAGES);
  return (letters) => letters.map((l) => `(${l})`).join(m.listSep);
}

/**
 * The parts of a DRQ to take instead of the whole (u-055m), the past paper bank's ticks: which
 * Sources come with the ticked ones, what they will be lettered, and the part whose answer they
 * use. `question` may still be loading; the ticks work before it is there.
 */
export function PartsToTake({
  parts,
  taken,
  question,
  held = [],
  onTaken,
  children,
  className = '',
}: {
  parts: readonly DrqPart[];
  /** Keys of the ticked parts. */
  taken: readonly string[];
  question?: Question;
  /** Keys of the parts the paper has already. */
  held?: readonly string[];
  onTaken: (keys: string[]) => void;
  /** What to do with the ticked ones. */
  children?: ReactNode;
  className?: string;
}) {
  const m = useMessages(DRQ_PARTS_MESSAGES);
  const list = useLetters();
  if (parts.length < 2) return null;
  const on = parts.filter((p) => taken.includes(p.key));
  const some = on.length > 0 && on.length < parts.length;
  const toggle = (letter: string) => onTaken(parts.filter((p) => taken.includes(p.key) !== (p.letter === letter)).map((p) => p.key));
  const was = on.map((p) => p.letter);
  const now = on.map((_, i) => parts[i].letter);
  const sources = question && some ? sourcesForParts(question, taken) : [];
  const there = parts.filter((p) => held.includes(p.key)).map((p) => p.letter);
  return (
    <div className={`flex flex-col gap-1 text-[11.5px] leading-snug text-ink-muted ${className}`} data-drq-parts={was.join('')}>
      <PartChips parts={parts} taken={was} title={m.tick} onToggle={toggle} />
      {there.length > 0 && <p data-drq-parts-held={there.join('')}>{m.held(list(there))}</p>}
      {sources.length > 0 && (
        <p data-drq-parts-with={sources.join('')}>
          {m.comesWith(sources.join(m.listSep), sources.length > 1)}
          {was.some((l, i) => l !== now[i]) && ` ${m.printsAs(list(was), list(now))}`}
        </p>
      )}
      {question &&
        some &&
        partsAsked(question, taken).map(({ by, needs }) => (
          <p key={by + needs} className="flex flex-wrap items-center gap-1.5 text-warn-ink" data-drq-parts-asks={needs}>
            {m.asks(list([by]), list([needs]))}
            <button type="button" className={SMALL} onClick={() => toggle(needs)}>
              {m.also(list([needs]))}
            </button>
          </p>
        ))}
      {on.length > 0 && children}
    </div>
  );
}
