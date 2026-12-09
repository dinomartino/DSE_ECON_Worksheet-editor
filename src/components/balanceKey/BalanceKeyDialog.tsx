'use client';

import { useMemo, useState } from 'react';
import { openAi } from '@/assist/menuStore';
import { isPaused } from '@/assist/paused';
import { readRegenerate } from '@/answers/regenerate';
import { planBalance, type BalanceMove, type BalancePlan, type HoldReason } from '@/balanceKey/plan';
import { Button } from '@/components/ui';
import { Dialog } from '@/components/ui/Dialog';
import { useNotices } from '@/components/ui/NoticeLayer';
import { useMessages } from '@/i18n/language';
import type { Messages } from '@/i18n/catalogue';
import { toUpperLetter } from '@/model/numbering';
import { versionCount } from '@/model/versions';
import type { Worksheet } from '@/model/types';
import { OWN_KEY_AI_ENABLED } from '@/platform/ownKeyAi';
import { notify as notifyApp } from '@/store/notices';
import { useWorksheetStore } from '@/store/worksheetStore';
import { applyPlan, stillApplied, useBalanceKey } from './balanceStore';
import { BALANCE_KEY_MESSAGES } from './messages';

type M = Messages<typeof BALANCE_KEY_MESSAGES>;

const NOTICE_ID = 'balance-answer-key';

/** "A 12 · B 5 · C 8 · D 15" */
export function spreadText(counts: readonly number[]): string {
  return counts.map((count, i) => `${toUpperLetter(i)} ${count}`).join(' · ');
}

/**
 * Balance answer key (k-0802): the preview (counts now → after, the questions that move,
 * the ones held and why), one Apply = one commit, then the explanations that need a look,
 * each with Show and, in a build with ✦ AI, Regenerate explanation (k-0801).
 */
export function BalanceKeyHost() {
  const open = useBalanceKey((s) => s.open);
  return open ? <BalanceKeyDialog /> : null;
}

interface Done {
  committed: Worksheet;
  plan: BalancePlan;
}

function BalanceKeyDialog() {
  const m = useMessages(BALANCE_KEY_MESSAGES);
  const close = useBalanceKey((s) => s.close);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const readOnly = useWorksheetStore((s) => s.readOnly);
  const notices = useNotices();
  const [seed, setSeed] = useState(1);
  const [applied, setApplied] = useState<Done | null>(null);
  const plan = useMemo(() => planBalance(worksheet, seed), [worksheet, seed]);

  // Done while the commit holds (`stillApplied`): an Undo (⌘Z or the button) is back to the preview.
  const done = applied && stillApplied(applied.committed, worksheet) ? applied : null;

  const review = (done?.plan ?? plan).moves.filter((move) => move.unsure.length > 0);

  const finish = () => {
    if (done && review.length > 0) raiseReviewNotice(m, review);
    close();
  };

  const apply = () => {
    const result = applyPlan(plan, worksheet);
    if (result.ok) {
      setApplied({ committed: result.committed, plan });
      return;
    }
    if (result.reason === 'stale') notices.notify({ id: NOTICE_ID, tone: 'info', body: m.changedSince, autoHide: true });
    if (result.reason === 'readOnly') notices.notify({ id: NOTICE_ID, tone: 'info', body: m.readOnly, autoHide: true });
  };

  const total = plan.before.reduce((sum, count) => sum + count, 0);
  const footer = done ? (
    <div className="flex flex-wrap items-center justify-end gap-2" data-print-hide>
      <Button className="mr-auto" onClick={() => useWorksheetStore.getState().undo()} data-testid="balance-undo">
        {m.undo}
      </Button>
      <Button variant="primary" onClick={finish}>
        {m.close}
      </Button>
    </div>
  ) : (
    <div className="flex flex-wrap items-center justify-end gap-2" data-print-hide>
      {plan.moves.length > 0 && (
        <Button className="mr-auto" title={m.anotherTitle} onClick={() => setSeed((s) => s + 1)} data-testid="balance-another">
          {m.another}
        </Button>
      )}
      <Button onClick={close}>{m.cancel}</Button>
      {plan.moves.length > 0 && (
        <Button variant="primary" disabled={readOnly} onClick={apply} data-testid="balance-apply">
          {m.apply(plan.moves.length)}
        </Button>
      )}
    </div>
  );

  return (
    <Dialog title={m.title} description={m.description} onClose={done ? finish : close} width={640} footer={footer}>
      <div className="flex flex-col gap-4 px-5 py-4 text-sm text-ink" data-print-hide data-testid="balance-key" data-step={done ? 'done' : 'preview'}>
        {total === 0 ? (
          <p>{m.noMc}</p>
        ) : done ? (
          <>
            <p role="status">{m.applied(done.plan.moves.length)}</p>
            <SpreadCompare m={m} plan={done.plan} />
          </>
        ) : (
          <>
            <SpreadCompare m={m} plan={plan} />
            {plan.moves.length === 0 ? <p>{m.alreadyEven}</p> : <MoveList m={m} plan={plan} />}
            {versionCount(worksheet) > 1 && <p className="text-xs text-ink-muted">{m.versionsNote}</p>}
            {worksheet.examResults && <p className="text-xs text-ink-muted">{m.resultsNote}</p>}
          </>
        )}
        {review.length > 0 && <ReviewList m={m} moves={review} onLeave={close} />}
        {!done && plan.held.length > 0 && <HeldList m={m} plan={plan} />}
      </div>
    </Dialog>
  );
}

function SpreadCompare({ m, plan }: { m: M; plan: BalancePlan }) {
  const max = Math.max(1, ...plan.before, ...plan.after);
  const row = (label: string, counts: number[], testid: string) => (
    <div className="flex flex-col gap-1.5" data-testid={testid} aria-label={m.spreadAria(label, spreadText(counts))}>
      <span className="font-sans text-xs font-medium text-ink-muted">{label}</span>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${counts.length}, minmax(0, 1fr))` }} aria-hidden>
        {counts.map((count, i) => (
          <div key={i} className="flex flex-col items-stretch gap-1">
            <div className="flex h-12 items-end rounded-md bg-surface-sunken px-1.5">
              <div className="w-full rounded-sm bg-accent/70" style={{ height: `${Math.max(4, (count / max) * 100)}%` }} />
            </div>
            <span className="text-center font-sans text-[13px] tabular-nums">
              <span className="font-semibold">{toUpperLetter(i)}</span> {count}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {row(m.before, plan.before, 'balance-before')}
        {row(m.after, plan.after, 'balance-after')}
      </div>
      {plan.longestRunBefore !== plan.longestRunAfter && (
        <p className="text-xs text-ink-muted">{m.longestRun(plan.longestRunBefore, plan.longestRunAfter)}</p>
      )}
    </div>
  );
}

function MoveList({ m, plan }: { m: M; plan: BalancePlan }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-sans text-[13px] font-semibold">{m.movesHeading(plan.moves.length)}</h3>
      <ul className="flex max-h-64 flex-col divide-y divide-line overflow-y-auto rounded-lg border border-line bg-surface">
        {plan.moves.map((move) => (
          <li key={move.questionId} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2.5" data-testid="balance-move" data-question={move.questionId}>
            <span className="w-14 shrink-0 font-sans font-medium">{m.questionLabel(move.number)}</span>
            <span className="min-w-0 flex-1 text-[13px]">{m.moveRow(toUpperLetter(move.from), toUpperLetter(move.to))}</span>
            {move.remapped > 0 && <span className="basis-full pl-[4.25rem] text-xs text-ink-muted max-sm:pl-0">{m.remapped(move.remapped)}</span>}
            {move.unsure.length > 0 && <span className="basis-full pl-[4.25rem] text-xs text-warn-ink max-sm:pl-0">{m.unsureRow(quoteAll(move.unsure))}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

const quoteAll = (mentions: string[]) => mentions.map((s) => `“${s}”`).join(', ');

function canRegenerate(questionId: string): boolean {
  if (!OWN_KEY_AI_ENABLED || isPaused('write.explanation')) return false;
  const { worksheet, mode } = useWorksheetStore.getState();
  return readRegenerate(worksheet, questionId, mode).ok;
}

function ReviewList({ m, moves, onLeave }: { m: M; moves: BalanceMove[]; onLeave: () => void }) {
  const select = useWorksheetStore((s) => s.select);
  return (
    <section className="flex flex-col gap-2" data-testid="balance-review">
      <h3 className="font-sans text-[13px] font-semibold">{m.reviewHeading(moves.length)}</h3>
      <p className="text-xs text-ink-muted">{m.reviewHint}</p>
      <ul className="flex flex-col gap-2">
        {moves.map((move) => (
          <li key={move.questionId} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-surface px-4 py-3" data-testid="balance-review-row" data-question={move.questionId}>
            <span className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
              <span className="font-sans font-medium">{m.questionLabel(move.number)}</span>
              <span className="text-xs text-warn-ink">{quoteAll(move.unsure)}</span>
            </span>
            <span className="flex flex-wrap gap-2">
              <Button
                size="sm"
                className="pointer-coarse:min-h-[44px]"
                title={m.showTitle}
                onClick={() => {
                  select(move.questionId);
                  onLeave();
                }}
              >
                {m.show}
              </Button>
              {canRegenerate(move.questionId) && (
                <Button
                  size="sm"
                  className="pointer-coarse:min-h-[44px]"
                  title={m.regenerateTitle}
                  data-testid="balance-regenerate"
                  onClick={() => {
                    select(move.questionId);
                    onLeave();
                    openAi({ scope: { kind: 'questions', ids: [move.questionId] }, preselect: 'write.explanation' });
                  }}
                >
                  {m.regenerate}
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Each reason's line, after its questions ("Q3, Q7: numbers in order"). */
const HELD_LINE: Record<HoldReason, (m: M) => (questions: string) => string> = {
  noKey: (m) => m.heldNoKey,
  statements: (m) => m.heldStatements,
  ordered: (m) => m.heldOrdered,
  positional: (m) => m.heldPositional,
  pinned: (m) => m.heldPinned,
  emptyOptions: (m) => m.heldEmptyOptions,
  namesLetters: (m) => m.heldNamesLetters,
  optionCount: (m) => m.heldOptionCount,
};

function HeldList({ m, plan }: { m: M; plan: BalancePlan }) {
  const byReason = new Map<HoldReason, number[]>();
  for (const held of plan.held) byReason.set(held.reason, [...(byReason.get(held.reason) ?? []), held.number]);
  return (
    <section className="flex flex-col gap-1.5" data-testid="balance-held">
      <h3 className="font-sans text-[13px] font-semibold">{m.heldHeading(plan.held.length)}</h3>
      <ul className="flex flex-col gap-1 text-xs text-ink-muted">
        {[...byReason].map(([reason, numbers]) => (
          <li key={reason} data-reason={reason}>
            {HELD_LINE[reason](m)(numbers.map((n) => m.questionLabel(n)).join(m.listSeparator))}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * After Done: the explanations to look at stay listed on the page until dismissed. No Undo
 * here: fixing the first one would retire it and take the list with it (⌘Z still undoes).
 */
function raiseReviewNotice(m: M, moves: BalanceMove[]) {
  notifyApp({
    id: NOTICE_ID,
    tone: 'info',
    body: m.reviewHeading(moves.length),
    rows: moves.map((move) => ({
      label: m.questionLabel(move.number),
      meta: quoteAll(move.unsure),
      action: {
        label: m.show,
        keepOpen: true,
        run: () => useWorksheetStore.getState().select(move.questionId),
      },
    })),
  });
}
