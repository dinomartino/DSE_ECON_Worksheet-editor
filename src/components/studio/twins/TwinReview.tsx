'use client';

import { useState } from 'react';
import type { StoreApi, UseBoundStore } from 'zustand';
import { useMessages } from '@/i18n/language';
import type { LanguageMode } from '@/model/types';
import type { Finding } from '@/questionStudio/types';
import { CheckLine } from '../CheckLine';
import { findingText } from '../findings';
import { STUDIO_FINDING_MESSAGES } from '../findings.messages';
import { PastPaperSheet } from '@/components/pastpapers/PastPaperSheet';
import { createWorksheet } from '@/model/factories';
import { Chip, type Tone } from '../parts';
import { ReferenceSheet } from '../ReferenceSheet';
import { draftItem, letterOf } from '../studioView';
import type { TwinEntry, TwinSetState } from './twinStore';
import { TWIN_SET_MESSAGES } from './twins.messages';

type TwinStore = UseBoundStore<StoreApi<TwinSetState>>;
type M = ReturnType<typeof useMessages<typeof TWIN_SET_MESSAGES>>;

const FRAME = createWorksheet();
const button =
  'cursor-pointer rounded-lg border border-line bg-surface px-3 py-1.5 text-[12.5px] text-ink hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-50';
const cta =
  'cursor-pointer rounded-lg bg-cta px-3.5 py-1.5 text-[12.5px] font-medium text-on-cta hover:bg-cta-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-50';

/** Where one twin stands, as the list and the pane say it. */
export type TwinStanding = 'waiting' | 'writing' | 'idle' | 'checked' | 'look' | 'failed' | 'accepted' | 'rejected';

export function standingOf(entry: TwinEntry): TwinStanding {
  const t = entry.twin;
  if (t.state === 'waiting' || t.state === 'writing' || t.state === 'idle') return t.state;
  if (t.state === 'failed' || !t.draft) return 'failed';
  if (t.decision !== 'open') return t.decision;
  return t.verdict ?? 'look';
}

const TONE: Record<TwinStanding, Tone> = { waiting: 'idle', writing: 'ai', idle: 'idle', checked: 'ok', look: 'look', failed: 'fail', accepted: 'ok', rejected: 'idle' };

function standingWord(m: M, s: TwinStanding): string {
  return { waiting: m.stWaiting, writing: m.stWriting, idle: m.stIdle, checked: m.stChecked, look: m.stLook, failed: m.stFailed, accepted: m.stAccepted, rejected: m.stRejected }[s];
}

/** Why a twin failed, in the teacher's words. */
function failedWords(m: M, entry: TwinEntry): string {
  const t = entry.twin;
  if (t.error === 'noKeyPoint') return m.cardNoKeyPoint;
  if (t.draft) return t.draft.checks.some((c) => c.id === 'copy' && c.state === 'fail') ? m.failedCopy : m.failedShape;
  return m.failedError;
}

function twinFindingWords(m: M, finding: Finding): string {
  return finding.id === 'twin.noDiagram' ? m.noDiagram : finding.id === 'twin.format' ? m.formatChanged : finding.id;
}

/**
 * Review and build (plan § 1, step 3): every twin with where it stands, the original beside its
 * twin, the checks in words, Accept / Reject / Another, and Build worksheet from the accepted
 * ones in the set's order. A failed twin is never offered as finished.
 */
export function TwinReview({ store, onBuild }: { store: TwinStore; onBuild: () => void }) {
  const m = useMessages(TWIN_SET_MESSAGES);
  const entries = store((s) => s.entries);
  const language = store((s) => s.options.language);
  const busy = store((s) => s.busy);
  const state = store.getState();
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const open = entries.find((e) => e.original.id === chosen) ?? entries[0];
  const standings = entries.map(standingOf);
  const accepted = standings.filter((s) => s === 'accepted').length;
  const look = standings.filter((s) => s === 'look').length;
  const failed = standings.filter((s) => s === 'failed').length;
  const checked = entries.filter((_, i) => standings[i] === 'checked');

  return (
    <>
      <div className="flex min-h-0 flex-1">
        <nav className="scroll-slim w-[280px] shrink-0 overflow-y-auto border-r border-line bg-surface-sunken py-2 max-lg:w-[240px]" aria-label={m.stepReview} data-twin-review-list>
          <ol>
            {entries.map((e, i) => {
              const s = standings[i];
              const here = e === open;
              return (
                <li key={e.original.id}>
                  <button
                    type="button"
                    aria-current={here ? 'true' : undefined}
                    onClick={() => setChosen(e.original.id)}
                    className={`flex w-full cursor-pointer items-center gap-2 px-4 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${here ? 'bg-surface' : 'hover:bg-surface/60'}`}
                    data-twin-item={e.original.id}
                    data-standing={s}
                  >
                    <span className="w-5 shrink-0 text-right text-[12px] tabular-nums text-ink-subtle">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink">{e.original.source.label}</span>
                    <Chip tone={TONE[s]}>{standingWord(m, s)}</Chip>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
        <div className="scroll-slim min-h-0 min-w-0 flex-1 overflow-y-auto bg-desk px-6 py-4">
          {open && <TwinPane entry={open} language={language} busy={busy !== undefined} store={store} />}
        </div>
      </div>
      <footer className="flex shrink-0 flex-wrap items-center gap-3 border-t border-line bg-surface px-5 py-3" data-print-hide>
        <span className="text-[12.5px] text-ink-muted" data-twin-counts>
          {m.reviewCounts(entries.length, accepted, look, failed)}
        </span>
        <span className="hidden min-w-0 max-w-[420px] text-[12px] leading-snug text-ink-subtle xl:block">{m.buildHint}</span>
        <span className="flex-1" />
        <button type="button" className={button} disabled={busy !== undefined} onClick={() => state.clear()}>
          {m.newSet}
        </button>
        <button
          type="button"
          className={button}
          disabled={checked.length === 0}
          onClick={() => {
            for (const e of checked) state.decide(e.original.id, 'accepted');
          }}
          data-twin-accept-checked
        >
          {m.acceptChecked}
        </button>
        <button type="button" className={cta} disabled={accepted === 0 || busy !== undefined} onClick={onBuild} data-twin-build>
          {m.build(accepted)}
        </button>
      </footer>
    </>
  );
}

function TwinPane({ entry, language, busy, store }: { entry: TwinEntry; language: LanguageMode; busy: boolean; store: TwinStore }) {
  const m = useMessages(TWIN_SET_MESSAGES);
  const f = useMessages(STUDIO_FINDING_MESSAGES);
  const state = store.getState();
  const { original, twin } = entry;
  const standing = standingOf(entry);
  const id = original.id;
  const item = twin.draft && twin.request ? draftItem({ draft: twin.draft, request: twin.request }) : undefined;
  const key = twin.draft ? letterOf(twin.draft.draft.answerIndex) : undefined;
  const offered = twin.draft && standing !== 'failed';

  return (
    <div className="flex flex-col gap-3" data-twin-pane={id}>
      <div className="grid grid-cols-2 gap-4 max-lg:grid-cols-1">
        <section aria-label={m.originalHead(original.source.label)}>
          <h3 className="mb-1.5 text-[12px] font-medium text-ink-muted">{m.originalHead(original.source.label)}</h3>
          <ReferenceSheet reference={original.source} {...(entry.item ? { item: entry.item } : {})} language={language} />
        </section>
        <section aria-label={m.twinHead} data-twin-draft>
          <h3 className="mb-1.5 text-[12px] font-medium text-ink-muted">{m.twinHead}</h3>
          <article className="overflow-hidden rounded-xl border border-line bg-surface shadow-sm">
            <header className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
              <Chip tone="ai">{m.aiMade}</Chip>
              <span className="flex-1" />
              {key && offered && <span className="rounded-md bg-surface-sunken px-2 py-0.5 text-[11.5px] font-medium text-ink">{m.answerLine(key)}</span>}
              <Chip tone={TONE[standing]}>{standingWord(m, standing)}</Chip>
            </header>
            {standing === 'waiting' || standing === 'idle' ? (
              <p className="px-3 py-6 text-[12.5px] text-ink-muted">{m.twinWaiting}</p>
            ) : standing === 'writing' ? (
              <p className="px-3 py-6 text-[12.5px] text-ink-muted" role="status">
                {m.twinWriting}
              </p>
            ) : (
              <>
                {standing === 'failed' && <p className="border-b border-line bg-danger-soft px-3 py-2 text-[12.5px] text-danger-ink" data-twin-failed>{failedWords(m, entry)}</p>}
                {item && (
                  <div className="bg-white px-2 pt-1" data-twin-sheet>
                    <PastPaperSheet item={item} doc={FRAME} language={language} compact />
                  </div>
                )}
              </>
            )}
          </article>
        </section>
      </div>
      {twin.draft && (
        <section aria-label={m.checks} className="rounded-xl border border-line bg-surface px-4 py-1 text-[12.5px]">
          <ul className="divide-y divide-line">
            {entry.twin.findings.map((finding, i) => (
              <li key={`${finding.id}:${i}`} className="py-2.5 text-ink-muted" data-twin-finding={finding.id}>
                <Chip tone="look">!</Chip> {twinFindingWords(m, finding)}
              </li>
            ))}
            {twin.draft.checks.map((row) => (
              <CheckLine key={row.id} row={row} {...(row.id === 'key' && twin.draft?.solve ? { solve: twin.draft.solve } : {})} words={(finding) => findingText(finding, f)} />
            ))}
          </ul>
        </section>
      )}
      <div className="flex flex-wrap items-center gap-2" data-print-hide>
        {offered && twin.decision === 'open' && (
          <>
            <button type="button" className={cta} onClick={() => state.decide(id, 'accepted')} data-twin-accept>
              {m.accept}
            </button>
            <button type="button" className={button} onClick={() => state.decide(id, 'rejected')} data-twin-reject>
              {m.reject}
            </button>
          </>
        )}
        {offered && twin.decision !== 'open' && (
          <button type="button" className={button} onClick={() => state.decide(id, 'open')} data-twin-undo>
            {m.undo}
          </button>
        )}
        {(standing === 'failed' || standing === 'idle' || offered) && (
          <button type="button" className={button} disabled={busy} title={m.anotherTitle} onClick={() => void state.another(id)} data-twin-another>
            {standing === 'failed' ? m.tryAgain : standing === 'idle' ? m.write(1) : m.another}
          </button>
        )}
      </div>
    </div>
  );
}
