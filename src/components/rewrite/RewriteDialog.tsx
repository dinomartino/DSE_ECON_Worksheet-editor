'use client';

import { useMemo } from 'react';
import type { AiErrorInfo } from '@/ai/types';
import { AiStatusChip } from '@/components/ai/AiStatusChip';
import { CreditEstimate } from '@/components/ai/CreditEstimate';
import { errorActions, runErrorAction } from '@/components/ai/errorActions';
import { localizedErrorMessage } from '@/components/ai/errorCopy';
import { Button } from '@/components/ui';
import { Dialog } from '@/components/ui/Dialog';
import { SparkleIcon } from '@/components/ui/icons';
import { sideOf, type Messages } from '@/i18n/catalogue';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import { diffText } from '@/polish/diff';
import type { RewriteChange, RewriteField, RewriteWarning } from '@/rewrite';
import { useWorksheetStore } from '@/store/worksheetStore';
import { REWRITE_MESSAGES } from './messages';
import { jobFor, questionsFor, useRewrite, type ReviewEntry, type RewriteState } from './rewriteStore';

type M = Messages<typeof REWRITE_MESSAGES>;

/**
 * ✦ Rewrite question's dialog (k-0687): ask how (Change the focus, with what to focus on, or
 * Reword), the run, then each question's original and rewritten version side by side (stacked
 * on a narrow screen), the words taken out struck in the original and the words put in marked
 * in the new one, warnings above the buttons, and Keep original / Try again / Accept. Accept is
 * one commit with Undo; nothing is written otherwise.
 */
export function RewriteDialog() {
  const state = useRewrite((s) => s.state);
  if (state.phase === 'idle') return null;
  return <Body state={state} />;
}

function Body({ state }: { state: Exclude<RewriteState, { phase: 'idle' }> }) {
  const m = useMessages(REWRITE_MESSAGES);
  const close = useRewrite((s) => s.close);
  const title = state.ids.length > 1 ? m.titleMany(state.ids.length) : m.title;
  switch (state.phase) {
    case 'ask':
      return <Ask ids={state.ids} title={title} m={m} />;
    case 'running':
      return (
        <Dialog title={title} onClose={close} width={460} footer={<Button onClick={() => useRewrite.getState().stop()}>{m.stop}</Button>}>
          <div className="flex flex-col gap-3 px-5 py-5" data-print-hide>
            <p className="flex items-center gap-2 text-sm text-ink" role="status">
              <span aria-hidden className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              {m.running(state.done, state.total)}
            </p>
            <AiStatusChip />
          </div>
        </Dialog>
      );
    case 'error':
      return <ErrorView error={state.error} title={title} />;
    case 'review':
      return <Review entries={state.entries} title={title} m={m} />;
  }
}

function Ask({ ids, title, m }: { ids: string[]; title: string; m: M }) {
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const mode = useRewrite((s) => s.mode);
  const focus = useRewrite((s) => s.focus);
  const store = useRewrite.getState();
  const questions = useMemo(() => questionsFor(worksheet, ids), [worksheet, ids]);
  const short = mode === 'focus' && focus.trim().length < 3;
  const ready = questions.length > 0 && !short;
  const langs = (sides: Side[]) => sides.map((s) => (s === 'en' ? m.english : m.chinese)).join(' + ');
  return (
    <Dialog
      title={title}
      onClose={store.close}
      width={560}
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <span className="mr-auto flex min-w-0 flex-wrap items-center gap-2">
            <AiStatusChip />
            <CreditEstimate job={jobFor(questions)} />
          </span>
          <Button onClick={store.close}>{m.cancel}</Button>
          <Button variant="primary" disabled={!ready} onClick={store.run}>
            {m.rewrite}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-5" data-print-hide data-testid="rewrite-ask">
        <ul className="flex flex-wrap gap-1.5 text-[12px] text-ink-muted">
          {questions.slice(0, 6).map((q) => (
            <li key={q.questionId} className="rounded-md bg-surface-sunken px-2 py-0.5">
              {q.where} · {q.question.type === 'mcq' ? m.kindMc : m.kindLq} · {langs(q.sides)}
            </li>
          ))}
          {questions.length > 6 && <li className="px-1 py-0.5">+{questions.length - 6}</li>}
        </ul>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-[13px] font-medium text-ink">{m.modeLabel}</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup">
            {(['focus', 'reword'] as const).map((value) => {
              const on = mode === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  data-mode={value}
                  onClick={() => store.setMode(value)}
                  className={`flex min-h-[44px] cursor-pointer flex-col items-start gap-0.5 rounded-lg border px-3 py-2.5 text-left transition-colors duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    on ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-line-strong hover:bg-surface-hover'
                  }`}
                >
                  <span className={`text-[13px] font-medium ${on ? 'text-accent-ink' : 'text-ink'}`}>{value === 'focus' ? m.focus : m.reword}</span>
                  <span className="text-[12px] leading-snug text-ink-muted">{value === 'focus' ? m.focusHelp : m.rewordHelp}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
        {mode === 'focus' && (
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink">{m.focusLabel}</span>
            <textarea
              autoFocus
              rows={3}
              value={focus}
              placeholder={m.focusPlaceholder}
              onChange={(event) => store.setFocus(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && ready) {
                  event.preventDefault();
                  store.run();
                }
              }}
              className="scroll-slim resize-y rounded-lg border border-line bg-surface px-2.5 py-2 text-[14px] leading-relaxed text-ink outline-none transition-colors placeholder:text-ink-subtle focus:border-accent focus:ring-2 focus:ring-accent/25"
            />
            {short && focus.trim().length > 0 && <span className="text-[12px] text-warn-ink">{m.focusShort}</span>}
          </label>
        )}
        <p className="text-[12px] leading-snug text-ink-muted">{m.keeps}</p>
      </div>
    </Dialog>
  );
}

function ErrorView({ error, title }: { error: AiErrorInfo; title: string }) {
  const m = useMessages(REWRITE_MESSAGES);
  const store = useRewrite.getState();
  const actions = errorActions(error);
  const control = { retry: () => store.run(), dismiss: () => store.close() };
  return (
    <Dialog
      title={title}
      onClose={store.close}
      width={480}
      footer={
        <>
          <Button onClick={store.back}>{m.changeRequest}</Button>
          {actions.map((action) => (
            <Button key={`${action.kind}${action.label}`} variant={action.kind === 'retry' ? 'primary' : 'default'} onClick={() => runErrorAction(action, error, control)}>
              {action.label}
            </Button>
          ))}
        </>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-5" data-print-hide>
        <p className="text-sm text-danger-ink" role="alert">
          {localizedErrorMessage(error)}
        </p>
        <AiStatusChip />
      </div>
    </Dialog>
  );
}

function Review({ entries, title, m }: { entries: ReviewEntry[]; title: string; m: M }) {
  const store = useRewrite.getState();
  const open = entries.filter((e) => e.status === 'open' && e.result.kind === 'proposal').length;
  return (
    <Dialog
      title={title}
      onClose={store.close}
      width={960}
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <Button className="mr-auto" variant="subtle" onClick={store.back}>
            {m.changeRequest}
          </Button>
          {open > 1 && <Button onClick={store.acceptAll}>{m.acceptAll(open)}</Button>}
          <Button variant="primary" onClick={store.close}>
            {m.done}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 px-4 py-4 sm:px-5" data-print-hide data-testid="rewrite-review">
        {entries.map((entry) => (
          <EntryCard key={entry.questionId} entry={entry} m={m} />
        ))}
      </div>
    </Dialog>
  );
}

function fieldLabel(field: Pick<RewriteField, 'kind' | 'label'>, m: M): string {
  switch (field.kind) {
    case 'stem':
      return m.stem;
    case 'option':
      return m.option(field.label);
    case 'statement':
      return m.statement(field.label);
    case 'part':
    case 'key':
      return field.label;
  }
}

function warningText(w: RewriteWarning, m: M, side: Side): string {
  switch (w.code) {
    case 'numbers':
      return m.warnNumbers(w.label === 'Stem' ? m.stem : w.label, w.detail);
    case 'order':
      return m.warnOrder;
    case 'key':
      return m.warnKey(w.from, w.to);
    case 'answer':
      return m.warnAnswer(side === 'zh' ? w.why.zh || w.why.en : w.why.en || w.why.zh);
    case 'term':
      return m.warnTerm(w.label === 'Stem' ? m.stem : w.label, w.en, w.expected, w.found ?? '');
  }
}

function EntryCard({ entry, m }: { entry: ReviewEntry; m: M }) {
  const side = sideOf(useUiLanguage());
  const store = useRewrite.getState();
  // Re-read on every history move, so Undo goes once a later edit retires it.
  useWorksheetStore((s) => s.past.length + s.future.length * 1000);
  const { result, status } = entry;
  const proposal = result.kind === 'proposal' ? result.proposal : null;
  const changeBy = new Map((proposal?.changes ?? []).map((c) => [c.path, c]));
  const summary = proposal ? (side === 'zh' ? proposal.summary.zh || proposal.summary.en : proposal.summary.en || proposal.summary.zh) : '';
  const done = status === 'accepted' || status === 'kept';
  const message =
    status === 'stale'
      ? m.stale
      : result.kind === 'unchanged'
        ? m.unchanged
        : result.kind === 'failed'
          ? result.error
            ? localizedErrorMessage(result.error)
            : m.failed
          : result.kind === 'stopped'
            ? m.stopped
            : '';
  return (
    <section
      data-rewrite-entry={entry.questionId}
      data-status={status}
      aria-busy={entry.busy || undefined}
      className={`rounded-xl border border-line bg-surface p-3 sm:p-4 ${done ? 'opacity-80' : ''}`}
    >
      <header className="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h3 className="text-[14px] font-semibold text-ink">{entry.where}</h3>
        <span className="text-[11px] font-medium text-ink-subtle">{entry.mc ? m.kindMc : m.kindLq}</span>
        {status === 'accepted' && <span className="rounded bg-ok-soft px-1.5 text-[11px] font-medium text-ok">{m.accepted}</span>}
        {status === 'kept' && <span className="rounded bg-surface-sunken px-1.5 text-[11px] font-medium text-ink-muted">{m.kept}</span>}
      </header>
      {summary && (
        <p className="mb-3 flex items-start gap-1.5 text-[13px] leading-snug text-ink">
          <SparkleIcon size={13} className="mt-0.5 shrink-0 text-accent" />
          <span>{summary}</span>
        </p>
      )}
      {proposal && status !== 'stale' && (
        <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2" data-testid="rewrite-columns">
          <Column title={m.original} entry={entry} changeBy={changeBy} which="before" m={m} />
          <Column title={m.rewritten} entry={entry} changeBy={changeBy} which="after" m={m} />
        </div>
      )}
      {message && <p className={`text-[13px] ${status === 'stale' || result.kind === 'failed' ? 'text-danger-ink' : 'text-ink-muted'}`}>{message}</p>}
      {proposal && status === 'open' && (proposal.warnings.length > 0 || proposal.termFixes.length > 0) && (
        <div className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-[12px] leading-snug text-warn-ink" role="note">
          {proposal.warnings.length > 0 && <div className="mb-0.5 font-semibold">{m.warnTitle}</div>}
          <ul className="space-y-0.5">
            {proposal.warnings.map((w, i) => (
              <li key={i} data-warning={w.code}>
                {warningText(w, m, side)}
              </li>
            ))}
            {proposal.termFixes.map((f, i) => (
              <li key={`t${i}`} className="text-ink-muted" lang="zh-HK">
                {m.termFixed(f.from, f.to)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        {status === 'accepted' && entry.undo?.live() && (
          <Button size="sm" onClick={() => store.undo(entry.questionId)}>
            {m.undo}
          </Button>
        )}
        {!done && (
          <>
            {proposal && status === 'open' && (
              <Button size="sm" onClick={() => store.keep(entry.questionId)}>
                {m.keepOriginal}
              </Button>
            )}
            <Button size="sm" disabled={entry.busy} onClick={() => store.retry(entry.questionId)}>
              {m.tryAgain}
            </Button>
            {proposal && status === 'open' && (
              <Button size="sm" variant="primary" disabled={entry.busy} onClick={() => store.accept(entry.questionId)}>
                {m.accept}
              </Button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Column({
  title,
  entry,
  changeBy,
  which,
  m,
}: {
  title: string;
  entry: ReviewEntry;
  changeBy: Map<string, RewriteChange>;
  which: 'before' | 'after';
  m: M;
}) {
  const both = entry.sides.length > 1;
  return (
    <div data-column={which} className={`min-w-0 rounded-lg px-3 py-2 ${which === 'after' ? 'bg-surface ring-1 ring-accent/30' : 'bg-surface-sunken'}`}>
      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">{title}</div>
      <ol className="space-y-2">
        {entry.fields.map((field) => {
          const change = changeBy.get(field.path);
          return (
            <li key={field.path} className="text-[13px] leading-relaxed">
              <div className="text-[11px] font-medium text-ink-subtle">{fieldLabel(field, m)}</div>
              {entry.sides.map((side) => {
                const before = plain(field.text[side]);
                const after = change ? plain(change.after[side]) : before;
                if (!before && !after) return null;
                return (
                  <p key={side} lang={side === 'zh' ? 'zh-HK' : 'en'} className="whitespace-pre-wrap break-words text-ink">
                    {both && <span className="mr-1 text-[10px] font-semibold text-ink-subtle">{side === 'zh' ? '中' : 'EN'}</span>}
                    <DiffText before={before} after={after} which={which} />
                  </p>
                );
              })}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function DiffText({ before, after, which }: { before: string; after: string; which: 'before' | 'after' }) {
  if (before === after) return <span className={which === 'after' ? 'text-ink-muted' : ''}>{before}</span>;
  return (
    <>
      {diffText(before, after).map((part, i) => {
        if (part.op === 'same') return <span key={i}>{part.text}</span>;
        if (part.op === 'del') {
          return which === 'before' ? (
            <del key={i} data-diff-op="del" className="rounded-sm bg-danger-soft text-danger-ink decoration-danger-ink/60">
              {part.text}
            </del>
          ) : null;
        }
        return which === 'after' ? (
          <ins key={i} data-diff-op="ins" className="rounded-sm bg-accent-soft text-accent-ink no-underline">
            {part.text}
          </ins>
        ) : null;
      })}
    </>
  );
}
