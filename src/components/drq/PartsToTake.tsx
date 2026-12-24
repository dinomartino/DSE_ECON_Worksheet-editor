'use client';

import { useState, type ReactNode } from 'react';
import { PAST_PAPER_MESSAGES } from '@/components/pastpapers/messages';
import { PartChips } from '@/components/pastpapers/PastPaperLqCard';
import { useMessages } from '@/i18n/language';
import { partsAsked, sourcesForParts, type DrqPart } from '@/model/drqParts';
import type { Question } from '@/model/types';
import { togglePart } from '@/pastpapers/whole';
import { DRQ_PARTS_MESSAGES } from './parts.messages';

const SMALL = 'cursor-pointer rounded-md border border-line bg-surface px-2 py-0.5 text-[11.5px] text-ink hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-40';
const FILLED = 'cursor-pointer rounded-md bg-cta px-2.5 py-0.5 text-[11.5px] font-medium text-on-cta hover:bg-cta-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-40';

/** "(a), (c)" in the interface's language. */
export function useLetters(): (letters: readonly string[]) => string {
  const m = useMessages(DRQ_PARTS_MESSAGES);
  return (letters) => letters.map((l) => `(${l})`).join(m.listSep);
}

/** The letters of the parts whose keys are given, in printed order. */
export const lettersOfKeys = (parts: readonly DrqPart[], keys: readonly string[]): string[] => parts.filter((p) => keys.includes(p.key)).map((p) => p.letter);

/**
 * The parts of a DRQ to take instead of the whole (u-055m), the past paper bank's ticks: which
 * Sources come with the ticked ones, what they will be lettered, and the part whose answer they
 * use. A part the paper has can't be ticked. `question` may still be loading; the ticks work
 * before it is there.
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
  const p = useMessages(PAST_PAPER_MESSAGES);
  const list = useLetters();
  if (parts.length < 2) return null;
  const all = parts.map((part) => part.letter);
  const was = lettersOfKeys(parts, taken);
  const now = was.map((_, i) => all[i]);
  const there = lettersOfKeys(parts, held);
  const some = was.length > 0 && was.length < all.length;
  const toggle = (letter: string) => {
    const next = togglePart(all, was, letter) ?? all;
    onTaken(parts.filter((part) => next.includes(part.letter)).map((part) => part.key));
  };
  const sources = question && some ? sourcesForParts(question, taken) : [];
  return (
    <div className={`flex flex-col gap-1 text-[11.5px] leading-snug text-ink-muted ${className}`} data-drq-parts={was.join('')}>
      <PartChips parts={parts} taken={was} held={there} onToggle={toggle} />
      {there.length > 0 && <p data-drq-parts-held={there.join('')}>{p.partsInPaper(there.length, all.length)}</p>}
      {sources.length > 0 && (
        <p data-drq-parts-with={sources.join('')}>
          {m.comesWith(sources.join(m.listSep), sources.length > 1)}
          {was.some((l, i) => l !== now[i]) && ` ${m.printsAs(list(was), list(now))}`}
        </p>
      )}
      {question &&
        some &&
        partsAsked(question, taken)
          .filter(({ needs }) => !there.includes(needs))
          .map(({ by, needs }) => (
            <p key={by + needs} className="flex flex-wrap items-center gap-1.5 text-warn-ink" data-drq-parts-asks={needs}>
              {m.asks(list([by]), list([needs]))}
              <button type="button" className={SMALL} onClick={() => toggle(needs)}>
                {m.also(list([needs]))}
              </button>
            </p>
          ))}
      {was.length > 0 && children}
    </div>
  );
}

/** The two ways a DRQ goes into the open paper, side by side: the whole of it, or the parts ticked. */
export function DrqInserts({
  parts,
  question,
  held = [],
  disabled,
  onTicked,
  onInsert,
  className,
}: {
  parts: readonly DrqPart[];
  question?: Question;
  held?: readonly string[];
  disabled?: boolean;
  /** Something is ticked: a list that reads its questions late reads this one now. */
  onTicked?: () => void;
  /** Keys of the parts to insert; undefined = the whole DRQ. */
  onInsert: (keys: string[] | undefined) => void;
  className?: string;
}) {
  const m = useMessages(DRQ_PARTS_MESSAGES);
  const list = useLetters();
  const [ticked, setTicked] = useState<readonly string[]>([]);
  // One that went in since it was ticked is not inserted twice.
  const taken = ticked.filter((key) => !held.includes(key));
  const insert = (keys: string[] | undefined) => {
    setTicked([]);
    onInsert(keys);
  };
  return (
    <div className={`flex flex-col items-start gap-1.5 ${className ?? ''}`} data-drq-inserts>
      <button type="button" className={FILLED} title={m.wholeTitle} disabled={disabled} onClick={() => insert(undefined)} data-drq-insert-whole>
        {m.whole}
      </button>
      <PartsToTake
        parts={parts}
        taken={taken}
        question={question}
        held={held}
        onTaken={(keys) => {
          setTicked(keys);
          if (keys.length > 0) onTicked?.();
        }}
      >
        <button type="button" className={`${FILLED} self-start`} disabled={disabled} onClick={() => insert(taken)} data-drq-insert-parts>
          {m.insert(list(lettersOfKeys(parts, taken)))}
        </button>
      </PartsToTake>
    </div>
  );
}
