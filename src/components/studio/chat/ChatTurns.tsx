'use client';

import { Fragment, type ReactNode } from 'react';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { referenceWhat, type FindingMessages } from '../findings';
import { STUDIO_FINDING_MESSAGES } from '../findings.messages';
import type { LanguageMode } from '@/model/types';
import { localizedErrorMessage } from '@/components/ai/errorCopy';
import { ReferenceBadge } from '../ReferenceBadge';
import { referenceByLabel } from '../referenceItem';
import { RunErrorNotice } from '../StudioError';
import { SpentLine } from '@/components/ai/SpentLine';
import { STUDIO_CHAT_MESSAGES } from './chat.messages';
import { PLAN_MESSAGES } from '../plan/plan.messages';
import { topicOfCode } from '@/lqDraft/topic';
import { LayoutLines } from './LayoutLines';
import { LONG_CHAT_MESSAGES } from './long.messages';
import { drqsOf, type AiTurn, type Chat, type Note, type Step, type WhichAsk } from './chatTypes';
import { DRQ_CHAT_MESSAGES } from './drq.messages';
import { placeWords } from '../panel/drqParts';
import { keyPointName, PickLine } from './PickLine';

type M = ReturnType<typeof useMessages<typeof STUDIO_CHAT_MESSAGES>>;
type L = ReturnType<typeof useMessages<typeof LONG_CHAT_MESSAGES>>;
type D = ReturnType<typeof useMessages<typeof DRQ_CHAT_MESSAGES>>;

/** A reply about a DRQ (k-1029). */
const isDrqTurn = (turn: AiTurn) => turn.drqId !== undefined || turn.steps.some((s) => (s.kind === 'refs' || s.kind === 'write') && s.drq);

/** A reply about a long question (k-0827): its steps say so, or it wrote one. */
const isLongTurn = (turn: AiTurn) => (turn.longIds?.length ?? 0) > 0 || turn.steps.some((s) => (s.kind === 'refs' || s.kind === 'write') && s.long);

/** The chat's log: the teacher's requests on the right, the AI's replies as steps, then what it says. */
export function ChatTurns({
  chat,
  runningTurn,
  language,
  onJump,
  onRetry,
  onDismiss,
  onChangePick,
  onAnswer,
  onWhich,
  noteSlot,
  longCard,
  drqCard,
  between,
  threadCard,
  planCard,
  draftNumber,
}: {
  chat: Chat;
  runningTurn?: string;
  language: LanguageMode;
  onJump: (draftId: string) => void;
  onRetry: (turnId: string) => void;
  onDismiss: (turnId: string) => void;
  onChangePick: (code: string) => void;
  onAnswer: (turnId: string, answer: 'rewrite' | 'keep') => void;
  /** The answer to "Which draft do you mean?" (k-0535); absent = the buttons are not offered. */
  onWhich?: (turnId: string, choice: number | 'all' | 'new') => void;
  /** Drawn under each finished reply (k-0598: the review Note box, develop builds on the desktop only). */
  noteSlot?: (turnId: string) => ReactNode;
  /** An LQ draft's card (k-0827), drawn under the newest reply about it; absent = none. */
  longCard?: (draftId: string) => ReactNode;
  /** A DRQ's card (k-1029), its plan or the DRQ, drawn under the newest reply about it; absent = none. */
  drqCard?: (id: string) => ReactNode;
  /** What else the timeline holds after `at` of these turns (k-0827 step 3: a question's Draft / Modify), called for 0…turns.length. */
  between?: (at: number) => ReactNode;
  /**
   * A kept question or rewrite thread (k-0876 step 1), drawn in its turn's place. Absent = not
   * shown (the full-screen studio keeps none); its words-only note is for older builds.
   */
  threadCard?: (turn: AiTurn) => ReactNode;
  /**
   * A read message's plan card or question back (k-0876 step 3), drawn in its turn's place.
   * Absent = its words-only note (the full-screen studio, and builds before step 3).
   */
  planCard?: (turn: AiTurn) => ReactNode;
  /**
   * The number a draft prints as on the page (the ✦ Write tab, k-0905): its jump button says
   * "→ Q5". Absent, or no number (the full-screen studio has no page): "→ Draft 2".
   */
  draftNumber?: (draftId: string) => string | undefined;
}) {
  const m = useMessages(STUDIO_CHAT_MESSAGES);
  const l = useMessages(LONG_CHAT_MESSAGES);
  const d = useMessages(DRQ_CHAT_MESSAGES);
  const drqAt = new Map(chat.turns.flatMap((t): [string, string][] => (t.role === 'ai' && t.drqId ? [[t.drqId, t.id]] : [])));
  const drqs = drqCard ? new Set(drqsOf(chat).map((x) => x.id)) : undefined;
  // Each LQ card shows once, under the newest reply that wrote or changed it.
  const cardAt = new Map<string, string>();
  for (const turn of chat.turns) if (turn.role === 'ai') for (const id of turn.longIds ?? []) cardAt.set(id, turn.id);
  // Only the newest pick can be changed: older ones are history.
  const lastTurn = chat.turns[chat.turns.length - 1]?.id;
  const lastPickTurn = [...chat.turns].reverse().find((t): t is AiTurn => t.role === 'ai' && t.steps.some((s) => s.kind === 'pick' && s.state === 'done'))?.id;
  return (
    <>
      {chat.turns.map((turn, i) => (
        <Fragment key={turn.id}>
          {between?.(i)}
          {turn.role === 'user' ? (
            <div className="max-w-[88%] self-end rounded-2xl rounded-br-md border border-line bg-surface-sunken px-3 py-2 text-[13px] leading-relaxed text-ink" data-chat-user>
              {turn.refs.length > 0 && <TurnRefs labels={turn.refs} chat={chat} language={language} />}
              {turn.draftNo !== undefined && !turn.text && (turn.how === 'harder' ? m.userHarder(turn.draftNo) : turn.how === 'easier' ? m.userEasier(turn.draftNo) : turn.how === 'another' ? m.userAnother(turn.draftNo) : m.aboutDraft(turn.draftNo))}
              {turn.text || (turn.draftNo === undefined ? (likeDrq(chat, i) ? d.likeThis : likeLong(chat, i, runningTurn) ? l.likeThis : m.likeThis(chat.settings.count)) : '')}
            </div>
          ) : turn.thread ? (
            threadCard?.(turn) ?? null
          ) : turn.plan && planCard ? (
            planCard(turn)
          ) : (
            <Fragment>
              <AiReply
                turn={turn}
                chat={chat}
                m={m}
                l={l}
                d={d}
                running={turn.id === runningTurn}
                latest={turn.id === lastTurn}
                language={language}
                pickEditable={turn.id === lastPickTurn && !runningTurn}
                onJump={onJump}
                onRetry={() => onRetry(turn.id)}
                onDismiss={() => onDismiss(turn.id)}
                onChangePick={onChangePick}
                onAnswer={(answer) => onAnswer(turn.id, answer)}
                onWhich={onWhich && !runningTurn ? (choice) => onWhich(turn.id, choice) : undefined}
                draftNumber={draftNumber}
              />
              {longCard && turn.id !== runningTurn ? (turn.longIds ?? []).filter((id) => cardAt.get(id) === turn.id).map((id) => <Fragment key={id}>{longCard(id)}</Fragment>) : null}
              {drqCard && turn.drqId && drqs?.has(turn.drqId) && drqAt.get(turn.drqId) === turn.id ? drqCard(turn.drqId) : null}
              {noteSlot && turn.id !== runningTurn ? noteSlot(turn.id) : null}
            </Fragment>
          )}
        </Fragment>
      ))}
      {between?.(chat.turns.length)}
    </>
  );
}

function StepIcon({ state }: { state: Step['state'] }) {
  if (state === 'run') return <span aria-hidden className="mt-[3px] inline-block h-2.5 w-2.5 shrink-0 animate-spin rounded-full border-[1.5px] border-[var(--color-accent)] border-t-transparent" />;
  if (state === 'fail') return <span aria-hidden className="w-3 shrink-0 text-center text-ink-subtle">–</span>;
  return <span aria-hidden className="w-3 shrink-0 text-center font-bold text-ok">✓</span>;
}

/** An empty request that wrote (or is writing) an LQ like the reference. */
function likeLong(chat: Chat, at: number, runningTurn: string | undefined): boolean {
  const next = chat.turns[at + 1];
  if (!next || next.role !== 'ai') return false;
  return isLongTurn(next) || (next.id === runningTurn && chat.settings.kind === 'lq');
}

/** An empty request that planned a DRQ like the reference. */
function likeDrq(chat: Chat, at: number): boolean {
  const next = chat.turns[at + 1];
  return next?.role === 'ai' && isDrqTurn(next);
}

function stepWords(step: Step, m: M, l: L, d: D): string {
  switch (step.kind) {
    case 'read':
      return m.stepRead(step.labels.join(', '));
    case 'refs':
      if (step.drq) {
        if (step.state === 'run') return d.stepFindRun;
        const found = d.stepFindDone(step.labels.length, step.labels.join(', '));
        return step.own?.length ? `${found} · ${d.stepFindOwn(step.own.join(', '))}` : found;
      }
      if (step.long) {
        if (step.state === 'run') return l.stepFindRun;
        const found = l.stepFindDone(step.labels.length, step.labels.join(', '));
        return step.own?.length ? `${found} · ${l.stepFindOwn(step.own.join(', '))}` : found;
      }
      return step.state === 'run' ? m.stepRefsRun : m.stepRefsDone(step.labels.length, step.labels.join(', '));
    case 'write':
      if (step.drq === 'change') return step.state === 'run' ? d.stepChangeRun : d.stepChangeDone;
      if (step.drq) return step.drq === 'plan' ? (step.state === 'run' ? d.stepPlanRun : d.stepPlanDone) : step.state === 'run' ? d.stepWriteRun : d.stepWriteDone;
      if (step.long) return step.state === 'run' ? l.stepWriteRun : l.stepWriteDone;
      return step.state === 'run' ? m.stepWriteRun(step.count) : m.stepWriteDone(step.count);
    case 'check':
      return step.state === 'run' ? m.stepCheckRun : step.state === 'fail' ? m.stepCheckNot : m.stepCheckDone;
    case 'diagram':
      return step.state === 'run' ? m.stepDiagramRun : m.stepDiagramDone;
    case 'change':
      return step.state === 'run' ? m.stepChangeRun(step.draftNo, step.how) : m.stepChangeDone(step.draftNo, step.how);
    case 'pick':
      return m.stepPicking;
    case 'understand':
      return step.state === 'run' ? m.stepUnderstandRun : m.stepUnderstandDone(readWords(step, m));
  }
}

const listOf = (nos: readonly number[]) => nos.join(', ');

/** What the message was read as (k-0535). */
function readWords(step: Extract<Step, { kind: 'understand' }>, m: M): string {
  const nos = step.drafts ?? [];
  switch (step.intent) {
    case 'edit':
      return m.readEdit(listOf(nos));
    case 'another':
      return m.readAnother(nos[0]);
    case 'ask':
      return m.readAsk(nos[0]);
    case 'unsure':
      return m.readUnsure;
    default:
      return m.readNew;
  }
}

function noteWords(note: Note, m: M, l: L, d: D, drq: boolean, language: LanguageMode, fm: FindingMessages, zh: boolean): string {
  switch (note.kind) {
    case 'written':
      return m.noteWritten(note.ok, note.look, note.failed);
    case 'changed':
      // A DRQ's change that came to nothing: no new version to name.
      if (note.places && !note.places.length && !note.also) return d.changedNone;
      return m.noteChanged(note.draftNo, note.version);
    case 'figureKept':
      return m.noteFigureKept(note.draftNo);
    case 'another':
      return m.noteAnother(note.draftNo);
    case 'stopped':
      return m.noteStopped;
    case 'noPick':
      return m.noteNoPick;
    case 'pickChanged':
      return topicOfCode(note.code) ? m.notePickChangedTopic(keyPointName(note.code, language)) : m.notePickChanged(keyPointName(note.code, language));
    case 'kept':
      return m.answeredKeep;
    case 'reply':
      return note.text;
    case 'noReply':
      return m.noteNoReply(note.draftNo);
    case 'refShape':
      return fm.runReferenceShape(referenceWhat(note, fm));
    case 'longReady':
      return note.drq ? d.ready(note.draftNo, note.notes) : l.ready(note.draftNo, note.notes);
    case 'longFailed':
      if (drq) return `${d.failedHead} ${((zh && note.failsZh) || note.fails).join(d.failSep)}${d.failEnd}${d.failedHelp}`;
      return `${l.failedHead} ${note.fails.join('; ')}. ${l.failedHelp}`;
  }
}

function AiReply({
  turn,
  chat,
  m,
  l,
  d,
  running,
  latest,
  language,
  pickEditable,
  onJump,
  onRetry,
  onDismiss,
  onChangePick,
  onAnswer,
  onWhich,
  draftNumber,
}: {
  turn: AiTurn;
  chat: Chat;
  m: M;
  l: L;
  d: D;
  running: boolean;
  latest: boolean;
  language: LanguageMode;
  pickEditable: boolean;
  onJump: (draftId: string) => void;
  onRetry: () => void;
  onDismiss: () => void;
  onChangePick: (code: string) => void;
  onAnswer: (answer: 'rewrite' | 'keep') => void;
  onWhich?: (choice: number | 'all' | 'new') => void;
  draftNumber?: (draftId: string) => string | undefined;
}) {
  const fm = useMessages(STUDIO_FINDING_MESSAGES);
  const zh = useUiLanguage() !== 'en';
  const pm = useMessages(PLAN_MESSAGES);
  const made = turn.draftIds.map((id) => chat.drafts.find((d) => d.id === id)).filter((d) => d !== undefined);
  /** "Q5" where the draft prints on the page (one number space, k-0905), else its own "Draft 2". */
  const jumpWords = (d: { id: string; no: number }) => {
    const n = draftNumber?.(d.id);
    return n ? pm.q(n) : m.jump(d.no);
  };
  return (
    <div className="self-stretch text-[13px] leading-relaxed" data-chat-ai aria-busy={running}>
      <div className="mb-1 flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--color-ai,#6a4fd8)]">✦ {m.studio}</div>
      {turn.steps.length > 0 && (
        <ul className="mb-1.5 flex flex-col gap-1 text-[12px] text-ink-muted" data-chat-steps>
          {turn.steps.map((step, i) => (
            <li key={`${step.kind}:${i}`} className="flex items-start gap-2" data-step={step.kind} data-state={step.state}>
              <StepIcon state={step.kind === 'pick' && step.picks.length > 0 ? 'done' : step.state} />
              {step.kind === 'pick' && step.picks.length > 0 ? (
                <PickLine picks={step.picks} by={step.by} language={language} editable={pickEditable} onChange={onChangePick} />
              ) : (
                <span className="min-w-0">
                  {step.kind === 'refs' && step.state === 'done' && step.labels.length > 0 && !step.long ? <ChosenRefs labels={step.labels} chat={chat} language={language} m={m} /> : stepWords(step, m, l, d)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {turn.grounded ? (
        <p className="mt-1 text-[12px] leading-snug text-ink-subtle" data-grounded={turn.grounded} title={m.groundedTitle}>
          {m.groundedInNotes(turn.grounded)}
        </p>
      ) : null}
      {turn.notes.map((note, i) => (
        <p key={`${note.kind}:${i}`} className={`mt-1 text-ink ${note.kind === 'reply' ? 'whitespace-pre-line' : ''}`} data-note={note.kind}>
          {noteWords(note, m, l, d, isDrqTurn(turn), language, fm, zh)}
          {note.kind === 'changed' && note.places && (note.places.length > 0 || note.also) && <span className="block text-[12px] text-ink-muted" data-drq-places={note.places.length} data-drq-also={note.also?.length}>{note.also ? d.changedAlso(placeWords(note.places, d), placeWords(note.also, d)) : d.changedAt(placeWords(note.places, d))}</span>}
          {note.kind === 'changed' && note.layout && <LayoutLines layout={note.layout} words={{ before: m.layoutBefore, after: m.layoutAfter, item: m.layoutItem, whole: m.layoutWhole }} />}
        </p>
      ))}
      {/* Its plan has just come: the reply says what to do with the card under it. */}
      {turn.drq && turn.drq.versions.length === 0 && turn.drq.state === 'open' && (
        <p className="mt-1 text-ink" data-drq-plan-ready>
          {d.planReady}
        </p>
      )}
      {turn.ask?.kind === 'which' && <WhichAskView ask={turn.ask} m={m} onWhich={onWhich} />}
      {turn.ask?.kind === 'rewrite' && (
        <div className="mt-1.5" data-chat-ask>
          <p className="text-ink">{topicOfCode(turn.ask.code) ? m.askRewriteTopic : m.askRewrite}</p>
          {turn.ask.answer ? (
            <p className="mt-1 text-[12px] text-ink-muted">{turn.ask.answer === 'rewrite' ? m.answeredRewrite : m.answeredKeep}</p>
          ) : (
            <div className="mt-1.5 flex gap-1.5">
              <button type="button" onClick={() => onAnswer('rewrite')} className="cursor-pointer rounded-lg bg-cta px-3 py-1 text-[12.5px] font-medium text-on-cta hover:bg-cta-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                ↻ {m.rewriteThem}
              </button>
              <button type="button" onClick={() => onAnswer('keep')} className="cursor-pointer rounded-lg border border-line bg-surface px-3 py-1 text-[12.5px] text-ink hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                {m.keepThem}
              </button>
            </div>
          )}
        </div>
      )}
      {made.length > 0 && !running && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {made.map((d) => (
            <button
              key={d.id}
              type="button"
              title={m.jumpTitle}
              onClick={() => onJump(d.id)}
              data-jump={d.no}
              className="cursor-pointer rounded-lg border border-line bg-surface px-2 py-0.5 text-[12px] text-ink-muted hover:border-accent hover:text-accent-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              → {jumpWords(d)}
            </button>
          ))}
        </div>
      )}
      {!running && <SpentLine credits={turn.spent} className="mt-1" />}
      {turn.error && (
        <p className="mt-1.5 text-[12.5px] text-danger-ink" data-chat-error>
          {localizedErrorMessage(turn.error)}
          {turn.error.kind === 'timeout' && (made.length > 0 ? m.timedOutPart : m.timedOutNone)}
          {latest && (
            <button type="button" onClick={onRetry} className="ml-2 cursor-pointer text-accent underline underline-offset-2 hover:text-accent-hover">
              {m.retry}
            </button>
          )}
        </p>
      )}
      {/* The app's notice (with the error's own actions), for the newest reply only. */}
      {latest && <RunErrorNotice error={turn.errorSeen ? undefined : turn.error} onRetry={onRetry} onDismiss={onDismiss} />}
    </div>
  );
}

/** A past request's references (k-0533): each one found in the chat opens its preview; a lost one stays words. */
function TurnRefs({ labels, chat, language }: { labels: readonly string[]; chat: Chat; language: LanguageMode }) {
  return (
    <div className="mb-1 flex flex-wrap items-center gap-x-1.5 text-[11.5px] text-ink-muted">
      {labels.map((label, i) => {
        const source = referenceByLabel(chat, label);
        return (
          <span key={`${label}-${i}`} className="inline-flex min-w-0 items-center">
            {source ? <ReferenceBadge source={source} language={language} tone="quiet" /> : label}
            {i < labels.length - 1 && ','}
          </span>
        );
      })}
    </div>
  );
}

/** "Chose 3 real HKDSE questions to write like: …", each one a badge that opens it (k-0547). */
function ChosenRefs({ labels, chat, language, m }: { labels: readonly string[]; chat: Chat; language: LanguageMode; m: M }) {
  return (
    <>
      {m.stepRefsChose(labels.length)}{' '}
      {labels.map((label, i) => {
        const source = referenceByLabel(chat, label, { auto: true });
        return (
          <span key={`${label}-${i}`} className="inline-flex min-w-0 items-center" data-step-ref={source ? source.id : undefined}>
            {source ? <ReferenceBadge source={source} language={language} tone="quiet" /> : label}
            {i < labels.length - 1 && ','}
          </span>
        );
      })}
    </>
  );
}

const choiceBtn =
  'cursor-pointer rounded-lg border border-line bg-surface px-2.5 py-1 text-[12.5px] text-ink hover:border-accent hover:text-accent-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50';

/** "Which draft do you mean?" with a button per draft, all of them (when more than one), and new ones (k-0535). */
function WhichAskView({ ask, m, onWhich }: { ask: WhichAsk; m: M; onWhich?: (choice: number | 'all' | 'new') => void }) {
  const answered = ask.answer === undefined ? undefined : ask.answer === 'all' ? m.whichAll : ask.answer === 'new' ? m.whichNew : m.whichDraft(ask.answer);
  return (
    <div className="mt-1.5" data-chat-ask="which">
      <p className="text-ink">{m.askWhich}</p>
      {answered ? (
        <p className="mt-1 text-[12px] text-ink-muted" data-which-answered>
          {m.answeredWhich(answered)}
        </p>
      ) : (
        <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label={m.askWhich}>
          {ask.options.map((n) => (
            <button key={n} type="button" className={choiceBtn} disabled={!onWhich} onClick={() => onWhich?.(n)} data-which={n}>
              {m.whichDraft(n)}
            </button>
          ))}
          {ask.wanted === 'edit' && ask.options.length > 1 && (
            <button type="button" className={choiceBtn} disabled={!onWhich} onClick={() => onWhich?.('all')} data-which="all">
              {m.whichAll}
            </button>
          )}
          {ask.wanted !== 'ask' && (
            <button type="button" className={choiceBtn} disabled={!onWhich} onClick={() => onWhich?.('new')} data-which="new">
              {m.whichNew}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
