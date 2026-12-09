'use client';

import { useEffect, useMemo, useRef } from 'react';
import { questionDraftJob, rewriteJob } from '@/ai/credits';
import { AiStatusChip } from '@/components/ai/AiStatusChip';
import { CreditEstimate } from '@/components/ai/CreditEstimate';
import { errorActions, runErrorAction } from '@/components/ai/errorActions';
import { localizedErrorMessage } from '@/components/ai/errorCopy';
import { Button } from '@/components/ui';
import { Dialog, NoticeInsetSpacer } from '@/components/ui/Dialog';
import { SparkleIcon } from '@/components/ui/icons';
import { isImeKeydown } from '@/components/ui/ime';
import { sideOf, type Messages } from '@/i18n/catalogue';
import { useMessages, useUiLanguage } from '@/i18n/language';
import type { BiDraft, ItemDraft } from '@/generate/types';
import { plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import { diffText } from '@/polish/diff';
import type { ChatQuestion, DraftProposal, ModifyProposal } from '@/questionChat';
import type { MarkChange } from '@/rewrite/marks';
import { questionText } from '@/rewrite/prompt';
import type { RewriteChange, RewriteField } from '@/rewrite/types';
import { useWorksheetStore } from '@/store/worksheetStore';
import { QUESTION_CHAT_MESSAGES } from './messages';
import { chatQuestionNow, nextMode, useQuestionChat, type AiTurn, type ChatSession, type ChatTurn } from './chatStore';

export type M = Messages<typeof QUESTION_CHAT_MESSAGES>;

/**
 * The question chat (u-x2xl): the teacher's messages and the AI's replies, each reply a card
 * showing what would change in the selected question (Draft: the whole question it would
 * write; Modify: each changed text with the words taken out struck and the words put in
 * marked, a moved MC key, changed marks), and Discard / Accept. Accept is one commit with Undo.
 * The composer stays at the foot; Enter sends, Shift+Enter is a new line. Screen only.
 */
export function QuestionChatDialog() {
  const session = useQuestionChat((s) => s.session);
  // Draft this question lives in the editor's ✦ Write tab (u-cq0j, `DraftPane.tsx`); this dialog is Modify's.
  if (!session || session.brief) return null;
  return <Body session={session} />;
}

function Body({ session }: { session: ChatSession }) {
  const m = useMessages(QUESTION_CHAT_MESSAGES);
  const close = useQuestionChat((s) => s.close);
  // Re-read on every edit: the question as it stands decides the next message's mode.
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const question = useMemo(() => (worksheet ? chatQuestionNow(session.questionId) : null), [worksheet, session.questionId]);
  const where = question?.where ?? '';
  const title = session.opened === 'draft' ? m.titleDraft(where) : m.titleModify(where);
  const langs = question ? (question.rewrite?.sides ?? question.paperSides).map((s) => (s === 'en' ? m.english : m.chinese)).join(' + ') : '';
  const description = question ? `${question.mc ? m.kindMc : m.kindLq} · ${langs}` : m.gone;
  const mode = nextMode(session, question);
  const job = question
    ? mode === 'modify' && question.rewrite
      ? rewriteJob([{ mc: question.mc, text: questionText(question.rewrite) }])
      : questionDraftJob(question.mc, question.paperSides.length, question.rewrite ? questionText(question.rewrite) : '')
    : null;
  return (
    <Dialog
      title={title}
      description={description}
      onClose={close}
      width={720}
      height={820}
      scrollBody={false}
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <span className="mr-auto flex min-w-0 flex-wrap items-center gap-2">
            <AiStatusChip />
            <CreditEstimate job={job} />
          </span>
          <Button variant="primary" className="max-sm:h-11" onClick={close}>
            {m.done}
          </Button>
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col" data-print-hide data-question-chat={session.questionId}>
        <Turns session={session} question={question} m={m} />
        <Composer mode={mode} hasPending={session.turns.some((t) => t.who === 'ai' && t.outcome === 'open')} disabled={!question} m={m} />
      </div>
    </Dialog>
  );
}

function Turns({ session, question, m }: { session: ChatSession; question: ChatQuestion | null; m: M }) {
  const scroller = useRef<HTMLDivElement>(null);
  const last = session.turns[session.turns.length - 1];
  const tick = `${session.turns.length}:${last?.who === 'ai' ? `${last.status}${last.outcome ?? ''}` : ''}`;
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [tick]);
  const replaces = session.opened === 'draft' && (question?.printedChars ?? 0) > 0;
  return (
    <div ref={scroller} className="scroll-slim flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-4 sm:px-5" data-chat-turns aria-live="polite">
      <div className="flex items-start gap-2 rounded-lg bg-surface-sunken px-3 py-2.5 text-[13px] leading-snug text-ink-muted" data-chat-intro>
        <SparkleIcon size={13} className="mt-0.5 shrink-0 text-accent" />
        <span>
          {session.opened === 'draft' ? m.introDraft : m.introModify}
          {replaces && <span className="mt-1 block">{m.introDraftReplaces}</span>}
        </span>
      </div>
      {session.turns.map((turn) => (
        <Turn key={turn.id} turn={turn} m={m} />
      ))}
      <NoticeInsetSpacer />
    </div>
  );
}

/** One turn of the chat: the teacher's message, or the AI's reply with its proposal card (also the ✦ Write tab's Draft pane, u-cq0j). */
export function Turn({ turn, m }: { turn: ChatTurn; m: M }) {
  if (turn.who === 'teacher') {
    return (
      <div className="flex justify-end" data-turn="teacher">
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-accent-soft px-3 py-2 text-[14px] leading-relaxed text-ink">
          <span className="sr-only">{m.you}: </span>
          {turn.text || <span className="text-ink-muted">{m.fromSettings}</span>}
        </p>
      </div>
    );
  }
  return <AiReply turn={turn} m={m} />;
}

function AiReply({ turn, m }: { turn: AiTurn; m: M }) {
  const side = sideOf(useUiLanguage());
  const store = useQuestionChat.getState();
  const pick = (t: { en: string; zh: string }) => (side === 'zh' ? t.zh || t.en : t.en || t.zh);
  let body: React.ReactNode;
  if (turn.status === 'working') {
    body = (
      <p className="flex items-center gap-2 text-[13px] text-ink-muted" role="status">
        <span aria-hidden className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        {m.working}
      </p>
    );
  } else if (turn.status === 'stopped') {
    body = <Line text={m.stopped} retry={() => store.retry(turn.id)} m={m} />;
  } else if (turn.status === 'error') {
    if (turn.gone || !turn.error) body = <p className="text-[13px] text-danger-ink">{m.gone}</p>;
    else {
      const error = turn.error;
      const control = { retry: () => store.retry(turn.id), dismiss: () => {} };
      body = (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] text-danger-ink" role="alert">
            {localizedErrorMessage(error)}
          </p>
          <div className="flex flex-wrap gap-2">
            {errorActions(error).map((action) => (
              <Button key={`${action.kind}${action.label}`} size="sm" className="max-sm:h-11" variant={action.kind === 'retry' ? 'primary' : 'default'} onClick={() => runErrorAction(action, error, control)}>
                {action.label}
              </Button>
            ))}
          </div>
        </div>
      );
    }
  } else if (turn.result?.kind === 'failed') {
    body = <Line text={turn.result.error ? localizedErrorMessage(turn.result.error) : m.failed} danger retry={() => store.retry(turn.id)} m={m} />;
  } else if (turn.result?.kind === 'unchanged') {
    body = <p className="text-[14px] leading-relaxed text-ink">{pick(turn.result.summary) || m.unchanged}</p>;
  } else if (turn.result?.kind === 'proposal') {
    body = <ProposalCard turn={turn} proposal={turn.result.proposal} m={m} />;
  }
  return (
    <div className="flex items-start gap-2" data-turn="ai" data-status={turn.status} data-outcome={turn.outcome}>
      <SparkleIcon size={14} className="mt-1 shrink-0 text-accent" />
      <div className="min-w-0 flex-1">
        {turn.grounded ? (
          <p className="mb-1 text-[12px] leading-snug text-ink-subtle" data-grounded={turn.grounded} title={m.groundedTitle}>
            {m.groundedInNotes(turn.grounded)}
          </p>
        ) : null}
        {turn.followed?.length ? (
          <p className="mb-1 text-[12px] leading-snug text-ink-subtle" data-followed={turn.followed.length}>
            {m.followed(turn.followed.join(' · '))}
          </p>
        ) : null}
        {body}
      </div>
    </div>
  );
}

function Line({ text, danger, retry, m }: { text: string; danger?: boolean; retry(): void; m: M }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className={`text-[13px] ${danger ? 'text-danger-ink' : 'text-ink-muted'}`}>{text}</p>
      <Button size="sm" className="max-sm:h-11" onClick={retry}>
        {m.tryAgain}
      </Button>
    </div>
  );
}

function ProposalCard({ turn, proposal, m }: { turn: AiTurn; proposal: DraftProposal | ModifyProposal; m: M }) {
  const side = sideOf(useUiLanguage());
  const store = useQuestionChat.getState();
  // Re-read on every history move, so Undo goes once a later edit retires it.
  useWorksheetStore((s) => s.past.length + s.future.length * 1000);
  const summary = side === 'zh' ? proposal.summary.zh || proposal.summary.en : proposal.summary.en || proposal.summary.zh;
  const outcome = turn.outcome ?? 'open';
  const folded = outcome === 'replaced' || outcome === 'discarded';
  const sides = turn.question?.paperSides ?? ['en'];
  return (
    <div className="flex flex-col gap-2">
      {summary && <p className="text-[14px] leading-relaxed text-ink">{summary}</p>}
      <section
        data-proposal={proposal.kind}
        className={`rounded-xl border bg-surface p-3 sm:p-4 ${outcome === 'open' ? 'border-accent/40 shadow-sm' : 'border-line'} ${folded ? 'opacity-70' : ''}`}
      >
        <header className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="text-[12px] font-semibold uppercase tracking-wide text-ink-subtle">{proposal.kind === 'draft' ? m.proposalDraft : m.proposalModify}</h3>
          {outcome === 'accepted' && <span className="rounded bg-ok-soft px-1.5 text-[11px] font-medium text-ok">{m.accepted}</span>}
          {outcome === 'discarded' && <span className="rounded bg-surface-sunken px-1.5 text-[11px] font-medium text-ink-muted">{m.discarded}</span>}
          {outcome === 'replaced' && <span className="rounded bg-surface-sunken px-1.5 text-[11px] font-medium text-ink-muted">{m.replaced}</span>}
        </header>
        {!folded &&
          (proposal.kind === 'draft' ? (
            <DraftPreview draft={proposal.draft} sides={sides} m={m} />
          ) : (
            <ChangeList proposal={proposal} fields={turn.question?.rewrite?.fields ?? []} sides={turn.question?.rewrite?.sides ?? sides} m={m} />
          ))}
        {outcome === 'open' && proposal.kind === 'modify' && (proposal.warnings.length > 0 || proposal.termFixes.length > 0) && (
          <div className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-[12px] leading-snug text-warn-ink" role="note">
            {proposal.warnings.length > 0 && <div className="mb-0.5 font-semibold">{m.warnTitle}</div>}
            <ul className="space-y-0.5">
              {proposal.warnings.flatMap((w, i) =>
                w.code === 'term' ? [<li key={i} data-warning="term">{m.warnTerm(w.en, w.expected, w.found ?? '')}</li>] : [],
              )}
              {proposal.termFixes.map((f, i) => (
                <li key={`t${i}`} className="text-ink-muted" lang="zh-HK">
                  {m.termFixed(f.from, f.to)}
                </li>
              ))}
            </ul>
          </div>
        )}
        {outcome === 'stale' && <p className="mt-2 text-[13px] text-danger-ink">{m.stale}</p>}
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          {outcome === 'accepted' && turn.undo?.live() && (
            <Button size="sm" className="max-sm:h-11" onClick={() => store.undo(turn.id)}>
              {m.undo}
            </Button>
          )}
          {outcome === 'stale' && (
            <Button size="sm" className="max-sm:h-11" onClick={() => store.retry(turn.id)}>
              {m.tryAgain}
            </Button>
          )}
          {outcome === 'open' && (
            <>
              <Button size="sm" className="max-sm:h-11" onClick={() => store.discard(turn.id)} data-chat-discard>
                {m.discard}
              </Button>
              <Button size="sm" variant="primary" className="max-sm:h-11" onClick={() => store.accept(turn.id)} data-chat-accept>
                {m.accept}
              </Button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

// ---- Draft: the whole question ----

/** `**bold**`, the draft's one markup, as the paper will print it. */
function Bold({ text }: { text: string }) {
  const parts = text.split(/\*\*([^*\n]+)\*\*/g);
  return <>{parts.map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : <span key={i}>{part}</span>))}</>;
}

function Texts({ text, sides, m }: { text: BiDraft; sides: readonly Side[]; m: M }) {
  const both = sides.length > 1;
  return (
    <>
      {sides.map((side) =>
        text[side].trim() ? (
          <p key={side} lang={side === 'zh' ? 'zh-HK' : 'en'} className="whitespace-pre-wrap break-words text-ink">
            {both && <span className="mr-1 text-[10px] font-semibold text-ink-subtle">{side === 'zh' ? m.chinese : m.english}</span>}
            <Bold text={text[side]} />
          </p>
        ) : null,
      )}
    </>
  );
}

const LETTERS = 'ABCDEFGH';
const PART = 'abcdefgh';

function Row({ label, teacher, children, m }: { label: string; teacher?: boolean; children: React.ReactNode; m: M }) {
  return (
    <li className="text-[13px] leading-relaxed">
      <div className="flex flex-wrap items-baseline gap-1.5 text-[11px] font-medium text-ink-subtle">
        <span>{label}</span>
        {teacher && <span className="rounded bg-surface-sunken px-1 text-[10px]">{m.teacherOnly}</span>}
      </div>
      {children}
    </li>
  );
}

function DraftPreview({ draft, sides, m }: { draft: ItemDraft; sides: readonly Side[]; m: M }) {
  if (draft.kind === 'mcq') {
    return (
      <ol className="space-y-2" data-draft-preview="mc">
        <Row label={m.stem} m={m}>
          <Texts text={draft.stem} sides={sides} m={m} />
        </Row>
        {draft.statements.map((s, i) => (
          <Row key={`s${i}`} label={m.statement(`(${i + 1})`)} m={m}>
            <Texts text={s} sides={sides} m={m} />
          </Row>
        ))}
        {draft.options.map((o, i) => (
          <Row key={`o${i}`} label={`${m.option(LETTERS[i])}${i === draft.answerIndex ? ' ✓' : ''}`} m={m}>
            <div className={i === draft.answerIndex ? 'rounded-md bg-ok-soft/60 px-1.5' : ''} data-key={i === draft.answerIndex || undefined}>
              <Texts text={o} sides={sides} m={m} />
            </div>
          </Row>
        ))}
        <Row label={m.answerKey(LETTERS[draft.answerIndex] ?? '?')} teacher m={m}>
          {(draft.explanation.en || draft.explanation.zh) && (
            <div className="text-ink-muted">
              <Texts text={draft.explanation} sides={sides} m={m} />
            </div>
          )}
        </Row>
      </ol>
    );
  }
  return (
    <ol className="space-y-3" data-draft-preview="lq">
      <Row label={m.stem} m={m}>
        <Texts text={draft.stem} sides={sides} m={m} />
      </Row>
      {draft.parts.map((part, i) => (
        <li key={i} className="space-y-1.5 border-t border-line pt-2 text-[13px] leading-relaxed">
          <div className="flex items-baseline gap-2 text-[11px] font-medium text-ink-subtle">
            <span>{m.part(`(${PART[i] ?? i + 1})`)}</span>
            <span className="tabular-nums" data-part-marks={part.marks}>
              {m.marks(part.marks)}
            </span>
          </div>
          <Texts text={part.stem} sides={sides} m={m} />
          {(part.answer.en || part.answer.zh) && (
            <div className="rounded-md bg-surface-sunken px-2 py-1 text-ink-muted">
              <div className="text-[10px] font-semibold text-ink-subtle">
                {m.modelAnswer} · {m.teacherOnly}
              </div>
              <Texts text={part.answer} sides={sides} m={m} />
            </div>
          )}
          {part.points.length > 0 && (
            <div className="rounded-md bg-surface-sunken px-2 py-1 text-ink-muted" data-points={part.points.length}>
              <div className="text-[10px] font-semibold text-ink-subtle">
                {m.markingPoints} · {m.teacherOnly}
              </div>
              <ul className="space-y-1">
                {part.points.map((p, j) => (
                  <li key={j} className="flex gap-2">
                    <span className="min-w-0 flex-1">
                      <Texts text={p.text} sides={sides} m={m} />
                    </span>
                    <span className="shrink-0 tabular-nums">({p.marks})</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

// ---- Modify: what changes ----

function fieldLabel(field: Pick<RewriteField, 'kind' | 'label' | 'slotKind'>, m: M): string {
  switch (field.kind) {
    case 'stem':
      return m.stem;
    case 'option':
      return m.option(field.label);
    case 'statement':
      return m.statement(field.label);
    case 'part':
      return field.label ? m.part(field.label) : m.stem;
    case 'key': {
      const what =
        field.slotKind === 'explanation' || field.slotKind === 'rationale'
          ? m.keyExplanation
          : field.slotKind === 'schemePoint'
            ? m.keyPoint
            : field.slotKind === 'schemeLevel'
              ? m.keyLevel
              : field.slotKind === 'schemeEc'
                ? m.keyEc
                : m.keyAnswer;
      return field.label ? `${field.label} ${what}` : what;
    }
  }
}

function markLabel(c: MarkChange, m: M): string {
  return c.of === 'point' ? `${c.label} ${m.keyPoint} ${c.point ?? ''}`.trim() : m.part(c.label);
}

function ChangeList({ proposal, fields, sides, m }: { proposal: ModifyProposal; fields: readonly RewriteField[]; sides: readonly Side[]; m: M }) {
  const both = sides.length > 1;
  const rest = Math.max(0, fields.length - proposal.changes.length);
  return (
    <div className="space-y-2" data-change-list>
      <ol className="space-y-2">
        {proposal.changes.map((change: RewriteChange) => (
          <Row key={change.path} label={fieldLabel(change, m)} teacher={change.kind === 'key'} m={m}>
            {sides.map((side) => {
              const before = plain(change.before[side]);
              const after = plain(change.after[side]);
              if (!before && !after) return null;
              return (
                <p key={side} lang={side === 'zh' ? 'zh-HK' : 'en'} className="whitespace-pre-wrap break-words text-ink">
                  {both && <span className="mr-1 text-[10px] font-semibold text-ink-subtle">{side === 'zh' ? m.chinese : m.english}</span>}
                  <Diff before={before} after={after} />
                </p>
              );
            })}
          </Row>
        ))}
        {proposal.answer && (
          <li className="text-[13px] font-medium text-ink" data-answer-move>
            {m.answerMoves(proposal.answer.from, proposal.answer.to)}
          </li>
        )}
        {proposal.marks.map((c) => (
          <li key={c.key} className="flex flex-wrap items-baseline gap-2 text-[13px] text-ink" data-mark-change={c.key}>
            <span className="text-[11px] font-medium text-ink-subtle">{markLabel(c, m)}</span>
            <span className="tabular-nums">
              <del className="rounded-sm bg-danger-soft text-danger-ink">{m.marks(c.from)}</del> → <ins className="rounded-sm bg-accent-soft text-accent-ink no-underline">{m.marks(c.to)}</ins>
            </span>
          </li>
        ))}
      </ol>
      {rest > 0 && <p className="text-[12px] text-ink-subtle">{m.unchangedRest(rest)}</p>}
    </div>
  );
}

/** One text, before and after in one line: the words taken out struck, the words put in marked. */
function Diff({ before, after }: { before: string; after: string }) {
  if (before === after) return <span className="text-ink-muted">{after}</span>;
  return (
    <>
      {diffText(before, after).map((part, i) =>
        part.op === 'same' ? (
          <span key={i}>{part.text}</span>
        ) : part.op === 'del' ? (
          <del key={i} data-diff-op="del" className="rounded-sm bg-danger-soft text-danger-ink decoration-danger-ink/60">
            {part.text}
          </del>
        ) : (
          <ins key={i} data-diff-op="ins" className="rounded-sm bg-accent-soft text-accent-ink no-underline">
            {part.text}
          </ins>
        ),
      )}
    </>
  );
}

// ---- The composer ----

function Composer({ mode, hasPending, disabled, m }: { mode: 'draft' | 'modify'; hasPending: boolean; disabled: boolean; m: M }) {
  const text = useQuestionChat((s) => s.text);
  const working = useQuestionChat((s) => s.session?.turns.some((t) => t.who === 'ai' && t.status === 'working') ?? false);
  const store = useQuestionChat.getState();
  const canSend = !disabled && !working && text.trim().length > 0;
  const placeholder = hasPending ? m.placeholderFollow : mode === 'draft' ? m.placeholderDraft : m.placeholderModify;
  return (
    <div className="shrink-0 border-t border-line bg-surface px-3 pb-3 pt-2.5 sm:px-5" data-chat-composer>
      <div className="flex items-end gap-2 rounded-xl border border-line-strong bg-surface px-2.5 py-2 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25">
        <textarea
          autoFocus
          value={text}
          rows={2}
          maxLength={1200}
          aria-label={m.message}
          placeholder={placeholder}
          disabled={disabled}
          onChange={(event) => store.setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !isImeKeydown(event.nativeEvent)) {
              event.preventDefault();
              if (canSend) store.send();
            }
          }}
          // 16 px on a phone: iOS zooms the page into any smaller field it focuses.
          className="block max-h-40 min-h-[44px] min-w-0 flex-1 resize-none bg-transparent text-[16px] leading-relaxed text-ink outline-none placeholder:text-ink-subtle sm:text-[14px]"
          data-chat-input
        />
        {working ? (
          <Button size="md" className="max-sm:h-11" onClick={store.stop} data-chat-stop>
            {m.stop}
          </Button>
        ) : (
          <Button size="md" variant="primary" className="max-sm:h-11" disabled={!canSend} onClick={store.send} data-chat-send>
            {m.send}
          </Button>
        )}
      </div>
      <p className="mt-1 hidden text-[11px] text-ink-subtle sm:block">{m.enterHint}</p>
    </div>
  );
}
