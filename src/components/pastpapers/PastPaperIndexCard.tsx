'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useMessages } from '@/i18n/language';
import type { LanguageMode } from '@/model/types';
import { usePastPaperBank } from '@/pastpapers/bank';
import { partLettersByTag, wholeQuestionParts } from '@/pastpapers/identity';
import { packName, sourceKey, sourceLabel } from '@/pastpapers/pack';
import { LqCardNotes } from './PastPaperLqCard';
import { PAST_PAPER_MESSAGES } from './messages';
import type { BrowseEntry } from './usePastPaperBrowse';

/** The words shown before the question is drawn, cut to about three lines. */
const EXCERPT = 260;

/**
 * A question found by the search index (k-0444) whose topic is not downloaded yet: its source
 * and its words from the index, shown at once; its topic is downloaded when the card comes
 * near the viewport, and the drawn question takes the card's place. So a search across the
 * bank downloads only the topics of the questions the teacher scrolls to.
 */
export function PastPaperIndexCard({
  entry,
  topicName,
  language,
}: {
  entry: BrowseEntry;
  /** Absent for a whole question (By year → LQ): its parts sit in several topics. */
  topicName?: string;
  language: LanguageMode;
}) {
  const m = useMessages(PAST_PAPER_MESSAGES);
  const ref = useRef<HTMLElement>(null);
  const state = usePastPaperBank((s) => s.topics[entry.topicId]);
  const row = entry.row;
  // A long-question excerpt says what it is part of, as its drawn card will (design § 3.2 item 2).
  const lqSearch = usePastPaperBank((s) => s.manifest?.lq?.search);
  const partLetters = useMemo(() => partLettersByTag(lqSearch ?? []), [lqSearch]);

  useEffect(() => {
    const element = ref.current;
    const load = () => void usePastPaperBank.getState().topic(entry.topicId);
    if (!element || typeof IntersectionObserver === 'undefined') {
      load();
      return;
    }
    const observer = new IntersectionObserver((seen) => {
      if (seen.some((s) => s.isIntersecting)) {
        load();
        observer.disconnect();
      }
    }, { rootMargin: '400px 0px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [entry.topicId]);

  if (!row) return null;
  const label = packName(sourceLabel(row.source), language);
  const text = packName(row, language);
  const words = text.slice(0, EXCERPT);
  const cut = text.length > EXCERPT;

  return (
    <article ref={ref} className="rounded-xl border border-line bg-surface p-3" data-pastpaper-index-card data-pastpaper-card={sourceKey(row.source)}>
      <div className="mb-2 flex items-center gap-2.5 px-1">
        <input type="checkbox" disabled aria-label={m.pickTitle(label)} className="h-4 w-4" />
        <span className="truncate text-[12.5px] font-medium text-ink">{label}</span>
        <span className="truncate text-[11.5px] text-ink-subtle">
          {topicName !== undefined ? m.inTopic(topicName) : row.sources ? m.drqSources(row.sources[0], row.sources[row.sources.length - 1]) : m.drq}
        </span>
        <span className="flex-1" />
        {row.pictures > 0 && <span className="shrink-0 text-[11.5px] text-ink-subtle">{m.pictures(row.pictures)}</span>}
        {row.marks !== undefined && <span className="shrink-0 text-[11.5px] tabular-nums text-ink-subtle">{m.marks(row.marks)}</span>}
      </div>
      {row.marks !== undefined && <LqCardNotes partOf={wholeQuestionParts(row.source, partLetters)} open={false} className="mb-2 px-1" />}
      <div className="rounded-md bg-surface-sunken px-4 py-3 text-[13px] leading-relaxed text-ink-muted">
        <p>
          {words}
          {cut ? '…' : ''}
        </p>
        <p className="mt-2 text-[11.5px] text-ink-subtle" role="status">
          {state?.state === 'error' ? (
            <>
              {m.topicError}{' '}
              <button type="button" className="cursor-pointer text-accent hover:underline" onClick={() => void usePastPaperBank.getState().topic(entry.topicId)}>
                {m.retry}
              </button>
            </>
          ) : state?.state === 'ready' ? (
            m.notInTopic
          ) : (
            m.showsSoon
          )}
        </p>
      </div>
    </article>
  );
}
