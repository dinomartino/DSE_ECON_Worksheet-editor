'use client';

import { Button } from '@/components/ui';
import { SparkleIcon } from '@/components/ui/icons';
import { localizedErrorMessage } from '@/components/ai/errorCopy';
import { sideOf, type Messages } from '@/i18n/catalogue';
import { useUiLanguage } from '@/i18n/language';
import { plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import { diffText } from '@/polish/diff';
import type { RewriteChange, RewriteField, RewriteWarning } from '@/rewrite';
import { useWorksheetStore } from '@/store/worksheetStore';
import { REWRITE_MESSAGES } from './messages';
import { useRewrite, type ReviewEntry } from './rewriteStore';

export type M = Messages<typeof REWRITE_MESSAGES>;

/**
 * One question's card in a ✦ Rewrite selected questions run (k-0687; in the ✦ Write chat's
 * timeline since k-0827 step 4, `studio/panel/RewriteThread.tsx`): the AI's summary, the
 * original and the rewritten version stacked (the sidebar is one column), the words taken out
 * struck in the original and the words put in marked in the new one, warnings above the
 * buttons, and Keep original / Try again / Accept. Accept is one commit with Undo; nothing is
 * written otherwise. A past run's card (`past`) shows no buttons.
 */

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
    case 'cell':
    case 'diagram':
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

export function EntryCard({ entry, m, past = false }: { entry: ReviewEntry; m: M; past?: boolean }) {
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
        <div className="grid grid-cols-1 gap-y-3" data-testid="rewrite-columns">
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
      {!past && (
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        {status === 'accepted' && entry.undo?.live() && (
          <Button size="sm" className="max-sm:h-11 pointer-coarse:min-h-11" onClick={() => store.undo(entry.questionId)}>
            {m.undo}
          </Button>
        )}
        {!done && (
          <>
            {proposal && status === 'open' && (
              <Button size="sm" className="max-sm:h-11 pointer-coarse:min-h-11" onClick={() => store.keep(entry.questionId)} data-rewrite-keep>
                {m.keepOriginal}
              </Button>
            )}
            <Button size="sm" className="max-sm:h-11 pointer-coarse:min-h-11" disabled={entry.busy} onClick={() => store.retry(entry.questionId)} data-rewrite-again>
              {m.tryAgain}
            </Button>
            {proposal && status === 'open' && (
              <Button size="sm" variant="primary" className="max-sm:h-11 pointer-coarse:min-h-11" disabled={entry.busy} onClick={() => store.accept(entry.questionId)} data-rewrite-accept>
                {m.accept}
              </Button>
            )}
          </>
        )}
      </div>
      )}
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
