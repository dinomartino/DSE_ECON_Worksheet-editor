'use client';

import { useMemo } from 'react';
import type { AiErrorInfo } from '@/ai/types';
import { errorActions, runErrorAction } from '@/components/ai/errorActions';
import { localizedErrorMessage } from '@/components/ai/errorCopy';
import { SpentLine } from '@/components/ai/SpentLine';
import { STUDIO_CHAT_MESSAGES } from '../chat/chat.messages';
import { Button } from '@/components/ui';
import { SparkleIcon } from '@/components/ui/icons';
import { useMessages } from '@/i18n/language';
import type { Side } from '@/model/textSlots';
import { useWorksheetStore } from '@/store/worksheetStore';
import { EntryCard, type M } from '@/components/rewrite/RewriteCards';
import { REWRITE_MESSAGES } from '@/components/rewrite/messages';
import { questionsFor, useRewrite, type ReviewEntry, type RewriteRequest, type RewriteState } from '@/components/rewrite/rewriteStore';

/** A run as the timeline draws it: the one going on (`state`), or a past one. */
export type RewriteRun =
  | { current: true; ids: string[]; state: Exclude<RewriteState, { phase: 'idle' }>; request?: RewriteRequest }
  | { current: false; ids: string[]; request: RewriteRequest; entries?: ReviewEntry[]; error?: AiErrorInfo; spent?: number; grounded?: number };

/**
 * ✦ Rewrite selected questions in the ✦ Write chat's timeline (k-0827 step 4; a dialog before):
 * a divider naming the questions, what to say (before the first request), the teacher's request
 * (Change the focus: …, or Reword), then the run: Rewriting… n of N, a plain error with its
 * actions, or one card per question (`rewrite/RewriteCards.tsx`) and Accept all as one undo
 * step. A past run is shown without any button.
 */
export function RewriteThread({ run }: { run: RewriteRun }) {
  const m = useMessages(REWRITE_MESSAGES);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const questions = useMemo(() => questionsFor(worksheet, run.ids), [worksheet, run.ids]);
  const entries = run.current ? (run.state.phase === 'review' ? run.state.entries : undefined) : run.entries;
  // A question deleted since: the label it had in the run.
  const labels = run.ids.map((id) => questions.find((q) => q.questionId === id)?.where ?? entries?.find((e) => e.questionId === id)?.where ?? '').filter(Boolean);
  const langs = (sides: Side[]) => sides.map((s) => (s === 'en' ? m.english : m.chinese)).join(' + ');
  const asking = run.current && run.state.phase === 'ask';
  const request = run.request;
  return (
    <section className="flex flex-col gap-3" data-print-hide data-rewrite-thread={run.ids.join(',')} data-rewrite-current={run.current ? 'true' : undefined} aria-label={m.divider(labels.join(', '))}>
      <div className="flex items-center gap-2 text-[11.5px] font-medium text-ink-subtle">
        <span aria-hidden className="h-px flex-1 bg-line" />
        <span className="min-w-0 truncate">✦ {m.divider(labels.join(', '))}</span>
        <span aria-hidden className="h-px flex-1 bg-line" />
      </div>
      {asking && (
        <div className="flex items-start gap-2 rounded-lg bg-surface-sunken px-3 py-2.5 text-[12.5px] leading-snug text-ink-muted" data-chat-intro data-rewrite-intro>
          <SparkleIcon size={13} className="mt-0.5 shrink-0 text-accent" />
          <div className="min-w-0">
            <p>{m.intro}</p>
            <ul className="mt-1.5 flex flex-wrap gap-1.5 text-[12px]">
              {questions.map((q) => (
                <li key={q.questionId} className="rounded-md bg-surface px-2 py-0.5">
                  {q.where} · {q.question.type === 'mcq' ? m.kindMc : m.kindLq} · {langs(q.sides)}
                </li>
              ))}
            </ul>
            <p className="mt-1.5">{m.keeps}</p>
          </div>
        </div>
      )}
      {request && (
        <div className="flex justify-end" data-turn="teacher" data-rewrite-request={request.mode}>
          <p className="max-w-[88%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md border border-line bg-surface-sunken px-3 py-2 text-[13px] leading-relaxed text-ink">
            {request.mode === 'focus' ? (
              m.askedFocus(request.focus)
            ) : (
              <>
                <span className="font-semibold">{m.reword}</span>
                <span className="block text-[12.5px] text-ink-muted">{m.rewordHelp}</span>
              </>
            )}
          </p>
        </div>
      )}
      {run.current ? <Live state={run.state} m={m} /> : <Past entries={run.entries} error={run.error} m={m} />}
      <RunFooter {...(run.current ? (run.state.phase === 'review' ? { spent: run.state.spent, grounded: run.state.grounded } : {}) : { spent: run.spent, grounded: run.grounded })} />
    </section>
  );
}

/** What a run was written with and cost (k-0876 step 4): Mentor's note passages, and its receipts. */
function RunFooter({ spent, grounded }: { spent?: number; grounded?: number }) {
  const c = useMessages(STUDIO_CHAT_MESSAGES);
  if (!spent && !grounded) return null;
  return (
    <div className="-mt-1 flex flex-col gap-0.5" data-rewrite-footer>
      {grounded ? (
        <p className="text-[12px] leading-snug text-ink-subtle" data-grounded={grounded} title={c.groundedTitle}>
          {c.groundedInNotes(grounded)}
        </p>
      ) : null}
      <SpentLine credits={spent} />
    </div>
  );
}

function Live({ state, m }: { state: Exclude<RewriteState, { phase: 'idle' }>; m: M }) {
  const store = useRewrite.getState();
  if (state.phase === 'ask') return null;
  if (state.phase === 'running') {
    return (
      <p className="flex items-center gap-2 text-[13px] text-ink-muted" role="status" data-rewrite-running>
        <span aria-hidden className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        {m.running(state.done, state.total)}
      </p>
    );
  }
  if (state.phase === 'error') {
    const control = { retry: () => store.run(), dismiss: () => store.close() };
    return (
      <div className="flex flex-col gap-2" data-rewrite-error>
        <p className="text-[13px] text-danger-ink" role="alert">
          {localizedErrorMessage(state.error)}
        </p>
        <div className="flex flex-wrap gap-2">
          {errorActions(state.error).map((action) => (
            <Button key={`${action.kind}${action.label}`} size="sm" className="max-sm:h-11 pointer-coarse:min-h-11" variant={action.kind === 'retry' ? 'primary' : 'default'} onClick={() => runErrorAction(action, state.error, control)}>
              {action.label}
            </Button>
          ))}
        </div>
      </div>
    );
  }
  const open = state.entries.filter((e) => e.status === 'open' && e.result.kind === 'proposal').length;
  return (
    <>
      {state.entries.map((entry) => (
        <EntryCard key={entry.questionId} entry={entry} m={m} />
      ))}
      {open > 1 && (
        <Button className="self-start max-sm:h-11 pointer-coarse:min-h-11" variant="primary" onClick={store.acceptAll} data-rewrite-accept-all>
          ✓ {m.acceptAll(open)}
        </Button>
      )}
    </>
  );
}

function Past({ entries, error, m }: { entries?: ReviewEntry[]; error?: AiErrorInfo; m: M }) {
  if (entries) return entries.map((entry) => <EntryCard key={entry.questionId} entry={entry} m={m} past />);
  if (error) return <p className="text-[13px] text-danger-ink">{localizedErrorMessage(error)}</p>;
  return <p className="text-[13px] text-ink-muted">{m.runStopped}</p>;
}
