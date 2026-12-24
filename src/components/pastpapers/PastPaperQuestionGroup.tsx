'use client';

import type { ReactNode } from 'react';
import { useMessages } from '@/i18n/language';
import type { LanguageMode } from '@/model/types';
import { packName, sourceLabel, type SourceInfo } from '@/pastpapers/pack';
import { PAST_PAPER_MESSAGES } from './messages';
import type { BrowseEntry } from './usePastPaperBrowse';

/**
 * By year, the cards of one long question under its number (k-1083, user u-lqct): the bank files
 * a question's parts by topic, so they arrive as several cards; here they stand together in the
 * paper's order. Each card stays the excerpt By topic shows, with its own opening words, so
 * picking it picks the same thing. A question on one card has no box: its card names it.
 */
export function PastPaperQuestionGroup({ run, language, note, children }: {
  /** The question's entries, in part order. */
  run: readonly BrowseEntry[];
  language: LanguageMode;
  /** In place of "parts from N topics": what the picker says of a whole DRQ. */
  note?: string;
  children: ReactNode;
}) {
  const m = useMessages(PAST_PAPER_MESSAGES);
  const source = run[0].item?.source ?? run[0].row?.source;
  // The question's own name, without the first card's parts (`Q9`, not `Q9(a)`).
  const question: SourceInfo | undefined = source && { ...source, parts: undefined };
  const label = question ? packName(sourceLabel(question), language) : run[0].tag;
  return (
    <section aria-label={label} className="rounded-2xl border border-line-strong bg-surface-sunken p-2.5" data-pastpaper-question={run[0].tag}>
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 px-1">
        <h4 className="text-[13px] font-semibold tabular-nums text-ink">{label}</h4>
        <p className="text-[11.5px] leading-snug text-ink-subtle">{note ?? m.partsFromTopics(new Set(run.map((entry) => entry.topicId)).size)}</p>
      </div>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  );
}
