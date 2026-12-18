'use client';

import { useMemo } from 'react';
import { questionDraftJob, rewriteJob } from '@/ai/credits';
import { useAiRun } from '@/assist/runStore';
import { CloseIcon } from '@/components/ui/icons';
import { useMessages } from '@/i18n/language';
import { MARK_CHOICES, PART_CHOICES } from '@/lqDraft/types';
import { topicNamesFor } from '@/model/topics';
import type { LanguageMode } from '@/model/types';
import { questionText } from '@/rewrite/prompt';
import { questionAnswerJob } from '@/answers/propose';
import { lookupCode } from '@/syllabus';
import { useWorksheetStore } from '@/store/worksheetStore';
import { answerModeOf, chatQuestionNow, nextMode, openQuestionChat, pendingTurn, proposalFits, quickReady, sendsEmpty, useQuestionChat, type ChatSession, type PanelBrief } from '@/components/questionChat/chatStore';
import type { ChatQuestion } from '@/questionChat';
import { QUESTION_CHAT_MESSAGES } from '@/components/questionChat/messages';
import { REWRITE_MESSAGES } from '@/components/rewrite/messages';
import { jobFor, questionsFor, useRewrite } from '@/components/rewrite/rewriteStore';
import { ComposerFrame, type Suggestion } from '../chat/ComposerFrame';
import { STUDIO_CHAT_MESSAGES } from '../chat/chat.messages';
import { AnyReferenceBadge } from '../ReferenceBadge';
import { quickVerbJob, quickVerbOffered, runQuickVerb, useQuickRun, type QuickVerbId } from './quickVerbs';
import { WRITE_PANEL_MESSAGES } from './panel.messages';
import { syllabusName } from '../studioView';
import { readsFirst, sendPlanned } from './planFlow';
import { usePlanLine } from '../plan/PlanLine';

/**
 * Questions a door attached to the ✦ Write chat (k-0876 step 2, DESIGN.md § 1): one question
 * (Draft / Modify this question, its ✦ AI, ⌘K) or several (Rewrite selected questions). They fill
 * the same composer frame as the paper's chat: a chip "Question 3 attached" (✕ takes it away),
 * suggestions with what each costs, the box, ＋ Reference and ⚙ while the question is still to be
 * drafted, Notes, Send. Until the chat reads every request first (step 3), the attached chip
 * still decides what Send does, as before: an empty question is drafted, one with words is
 * changed in place, several are rewritten with what is typed as the new focus.
 */

/** What the box holds at most (the engines' limit, as before k-0827). */
const MAX_CHARS = 1200;

const chipBase = 'inline-flex min-w-0 max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] pointer-coarse:min-h-11';
const attachedChip = `${chipBase} border border-accent/40 bg-accent-soft font-medium text-accent-ink`;
const closeButton =
  'inline-flex shrink-0 cursor-pointer items-center justify-center rounded px-0.5 text-accent-ink/70 hover:text-accent-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:-my-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11';

/**
 * Another question selected on the page while the chat is open (k-0827): never swapped in
 * quietly; a dashed chip, and a click attaches it instead (Modify when it has words, else Draft).
 */
export function OtherQuestionChip({ questionId }: { questionId: string }) {
  const m = useMessages(QUESTION_CHAT_MESSAGES);
  const other = chatQuestionNow(questionId);
  if (!other) return null;
  const mode = other.rewrite ? 'modify' : 'draft';
  return (
    <button
      type="button"
      onClick={() => openQuestionChat(questionId, mode)}
      title={mode === 'draft' ? m.draftThatOne(other.where) : m.modifyThatOne(other.where)}
      className={`${chipBase} cursor-pointer border border-dashed border-line-strong bg-surface text-ink-muted hover:border-accent hover:text-accent-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
      data-draft-other={questionId}
      data-draft-switch
    >
      <span className="truncate">＋ {m.otherChip(other.where)}</span>
    </button>
  );
}

type M = ReturnType<typeof useMessages<typeof QUESTION_CHAT_MESSAGES>>;

const seg = (on: boolean) =>
  `min-w-9 cursor-pointer rounded-md px-2 py-1 text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-11 pointer-coarse:px-3 ${
    on ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
  }`;

function Segments<T extends string | number | undefined>({ label, value, options, onPick, data }: { label: string; value: T; options: Array<{ value: T; label: string; title?: string }>; onPick: (value: T) => void; data: string }) {
  return (
    <div role="group" aria-label={label} className="flex w-max max-w-full flex-wrap gap-0.5 rounded-lg bg-surface-sunken p-0.5" data-draft-setting={data}>
      {options.map((option) => (
        <button key={String(option.value)} type="button" title={option.title} className={seg(value === option.value)} aria-pressed={value === option.value} onClick={() => onPick(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** The choices of a number: Any, the usual ones, and the question's own when it is not among them. */
const numberChoices = (usual: readonly number[], current: number | undefined, any: string) =>
  [undefined, ...[...new Set([...usual, ...(current ? [current] : [])])].sort((a, b) => a - b)].map((value) => ({ value, label: value === undefined ? any : String(value) }));

/** ⚙'s one line for Draft this question: the key point (or the AI's), the level, the form or the marks and parts. */
export function settingsLine(brief: PanelBrief, mc: boolean, m: M): string {
  const level = brief.level === 'harder' ? m.levelHarder : brief.level === 'easier' ? m.levelEasier : m.levelSame;
  const rest = mc
    ? brief.form === 'plain'
      ? [m.formPlain]
      : brief.form === 'combination'
        ? [m.formCombination]
        : []
    : [...(brief.marks ? [m.marks(brief.marks)] : []), ...(brief.parts ? [m.partsN(brief.parts)] : [])];
  return [brief.keyPoint ?? m.keyPointAiShort, level, ...rest].join(' · ');
}

/**
 * Draft this question's settings in ⚙ (k-0827 step 3; the form card of u-cq0j): what the question
 * and the paper already say, every one changeable, none required. Key point (the AI's when taken
 * away, no picker: u-lm1c), level, MC form or LQ marks and parts, and for an LQ with a key point
 * whether real long questions on it go as examples.
 */
export function QuestionSettings({ brief, mc, language }: { brief: PanelBrief; mc: boolean; language: LanguageMode }) {
  const m = useMessages(QUESTION_CHAT_MESSAGES);
  const store = useQuestionChat.getState();
  // Topic names are paper words (k-0500): the paper's language, never the interface's.
  const hit = brief.keyPoint ? lookupCode(brief.keyPoint) : undefined;
  const keyName = hit ? syllabusName(hit.point ?? hit.keyPoint, topicNamesFor(language, 'wide')) : '';
  const label = 'pt-1 text-ink-muted pointer-coarse:pt-3';
  return (
    <div className="grid grid-cols-[72px_minmax(0,1fr)] items-start gap-x-3 gap-y-2" data-draft-settings>
      <span className={label}>{m.keyPointRow}</span>
      {brief.keyPoint ? (
        <span className="inline-flex w-max max-w-full items-center gap-1 rounded-md border border-line-strong bg-surface-sunken px-1.5 py-0.5 text-[12px] text-ink pointer-coarse:min-h-11" data-draft-keypoint={brief.keyPoint}>
          <span className="min-w-0 truncate">
            <span className="font-semibold">{brief.keyPoint}</span>
            {keyName && ` · ${keyName}`}
          </span>
          <button type="button" aria-label={m.keyPointRemove} title={m.keyPointRemove} onClick={() => store.setBrief({ keyPoint: undefined })} className="shrink-0 cursor-pointer px-0.5 text-ink-subtle hover:text-ink pointer-coarse:px-2">
            <CloseIcon size={11} />
          </button>
        </span>
      ) : (
        <span className="pt-1 leading-snug text-ink-subtle" data-draft-keypoint="">
          {m.keyPointAi}
        </span>
      )}
      <span className={label}>{m.levelRow}</span>
      <Segments
        label={m.levelRow}
        data="level"
        value={brief.level}
        onPick={(level) => store.setBrief({ level })}
        options={[
          { value: 'easier', label: m.levelEasier },
          { value: 'same', label: m.levelSame },
          { value: 'harder', label: m.levelHarder },
        ]}
      />
      {mc ? (
        <>
          <span className={label}>{m.formRow}</span>
          <Segments
            label={m.formRow}
            data="form"
            value={brief.form}
            onPick={(form) => store.setBrief({ form })}
            options={[
              { value: 'any', label: m.any },
              { value: 'plain', label: m.formPlain },
              { value: 'combination', label: m.formCombination, title: m.formCombinationTitle },
            ]}
          />
        </>
      ) : (
        <>
          <span className={label}>{m.marksRow}</span>
          <Segments label={m.marksRow} data="marks" value={brief.marks} onPick={(marks) => store.setBrief({ marks })} options={numberChoices(MARK_CHOICES, brief.marks, m.any)} />
          <span className={label}>{m.partsRow}</span>
          <Segments label={m.partsRow} data="parts" value={brief.parts} onPick={(parts) => store.setBrief({ parts })} options={numberChoices(PART_CHOICES, brief.parts, m.any)} />
        </>
      )}
      {!mc && brief.keyPoint && (
        <label className="col-span-2 flex cursor-pointer items-start gap-2 leading-snug text-ink pointer-coarse:min-h-11 pointer-coarse:items-center" data-draft-examples>
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)] pointer-coarse:mt-0" checked={brief.examples} onChange={(event) => store.setBrief({ examples: event.target.checked })} />
          <span>{m.examples}</span>
        </label>
      )}
      <span />
      <span className="text-[11.5px] leading-snug text-ink-subtle">{m.settingsNote}</span>
    </div>
  );
}

/** Whether ＋ Reference and ⚙ (Draft's settings) are offered: Draft this question, while the next message drafts (after an accept it modifies). */
export const showsDraftSettings = (session: ChatSession, question: ChatQuestion | null): session is ChatSession & { brief: PanelBrief } =>
  session.brief !== undefined && nextMode(session, question) === 'draft';


/** The whole ✦ AI tools a question offers among its suggestions (k-0827 step 5). */
const QUESTION_VERBS: readonly QuickVerbId[] = ['write.explanation', 'check.wording'];

/** New explanation · Improve wording for these questions, where each would run (`quickVerbs.ts`). */
function useVerbSuggestions(ids: readonly string[], verbs: readonly QuickVerbId[], disabled: boolean): Suggestion[] {
  const m = useMessages(QUESTION_CHAT_MESSAGES);
  // Subscribed so every edit re-reads what is offered (an explanation written, a question emptied).
  useWorksheetStore((s) => s.worksheet);
  useWorksheetStore((s) => s.readOnly);
  const running = useAiRun((s) => s.phase.kind === 'running');
  const armed = useQuickRun((s) => s.armed);
  return verbs
    .filter((verb) => quickVerbOffered(verb, ids))
    .map((verb) => ({
      id: verb === 'write.explanation' ? 'explanation' : 'wording',
      label: `✦ ${verb === 'write.explanation' ? m.quickExplanation : m.quickWording}`,
      title: verb === 'write.explanation' ? m.quickExplanationHelp : m.quickWordingHelp,
      job: quickVerbJob(verb, ids),
      onPick: () => runQuickVerb(verb, ids),
      disabled: disabled || running,
      armed: armed?.verbId === verb && ids.length === 1 && armed.questionId === ids[0],
    }));
}

/**
 * One attached question (k-0827 step 3's target, k-0876 step 2's look). Draft takes references
 * and its settings in ⚙, and may be sent with an empty box; Modify takes what to change, with
 * Reword · Change the focus · Harder · Easier · New explanation · Improve wording offered.
 */
export function AttachedQuestion({ session, selectedId, onAddReference }: { session: ChatSession; selectedId?: string; onAddReference: () => void }) {
  const m = useMessages(QUESTION_CHAT_MESSAGES);
  const c = useMessages(STUDIO_CHAT_MESSAGES);
  const w = useMessages(WRITE_PANEL_MESSAGES);
  const text = useQuestionChat((s) => s.text);
  const quick = useQuestionChat((s) => s.quick);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const language = useWorksheetStore((s) => s.mode.language);
  const store = useQuestionChat.getState();
  // Re-read on every edit: the question as it stands decides the next message's mode.
  const question = useMemo(() => (worksheet ? chatQuestionNow(session.questionId) : null), [worksheet, session.questionId]);
  const working = session.turns.some((t) => t.who === 'ai' && t.status === 'working');
  const disabled = !question;
  const mode = nextMode(session, question);
  const offersQuick = !disabled && quickReady(session, question);
  const focusing = quick === 'focus' && offersQuick;
  const empty = !focusing && sendsEmpty(session, question);
  const canSend = !disabled && !working && (text.trim().length > 0 || empty);
  const pending = session.turns.some((t) => t.who === 'ai' && t.outcome === 'open');
  const waitingTurn = pendingTurn(session);
  const brief = session.brief;
  // Draft's settings and references apply while the next message drafts; after an accept it modifies.
  const drafts = showsDraftSettings(session, question) && brief !== undefined;
  const where = question?.where ?? '';
  const placeholder = focusing ? m.focusPlaceholder : pending ? (brief ? m.placeholderPaneFollow : m.placeholderFollow) : mode === 'draft' ? (brief ? m.placeholderPane : m.placeholderDraft) : m.placeholderModify;
  const sendWord = focusing ? m.quickFocus : mode === 'draft' ? m.draftGo : m.send;

  const ids = useMemo(() => [session.questionId], [session.questionId]);
  // A change to this question's words: Reword, Change the focus, Harder, Easier and a typed change.
  const changeJob = question?.rewrite ? rewriteJob([{ mc: question.mc, text: questionText(question.rewrite) }]) : null;
  // A door that armed New explanation (⌘K, Balance answer key) shows its cost on the credits row.
  const armed = useQuickRun((s) => (s.armed?.questionId === session.questionId ? s.armed.verbId : undefined));
  const job = armed
    ? quickVerbJob(armed, ids)
    : question
      ? mode === 'answer'
        ? questionAnswerJob(worksheet, session.questionId, { language }, !question.mc, answerModeOf(waitingTurn))
        : mode === 'modify' && question.rewrite
        ? changeJob
        : questionDraftJob(question.mc, question.paperSides.length, question.rewrite ? questionText(question.rewrite) : '')
      : null;
  const verbs = useVerbSuggestions(ids, QUESTION_VERBS, working);
  // Write the answer (k-0971, u-sz5w): offered while the question lacks an answer, as one card.
  const answerJob = question && !armed ? questionAnswerJob(worksheet, session.questionId, { language }, !question.mc) : null;
  const answerItem: Suggestion[] = answerJob
    ? [{ id: 'answer', label: `✦ ${m.quickAnswer}`, title: m.quickAnswerHelp, job: answerJob, onPick: () => store.writeAnswer(), disabled: working }]
    : [];
  // The plan line (k-0876 step 3) for typed words; an armed tool, Change the focus and an empty Draft keep their own cost.
  const attached = useMemo(() => ({ questionIds: ids }), [ids]);
  const planLine = usePlanLine(text, attached, language, () => store.setText(''));
  const lined = planLine !== undefined && !armed && !focusing && !(empty && !text.trim());
  const items: Suggestion[] =
    offersQuick && !focusing
      ? [
          ...answerItem,
          { id: 'reword', label: `✦ ${m.quickReword}`, title: m.quickRewordHelp, job: changeJob, onPick: () => store.reword(), disabled: working },
          { id: 'focus', label: `✦ ${m.quickFocus}`, title: m.quickFocusHelp, job: changeJob, onPick: () => store.setQuick('focus'), disabled: working },
          { id: 'harder', label: m.quickHarder, title: m.askHarder, job: changeJob, onPick: () => store.send(m.askHarder), disabled: working },
          { id: 'easier', label: m.quickEasier, title: m.askEasier, job: changeJob, onPick: () => store.send(m.askEasier), disabled: working },
          ...verbs,
        ]
      : focusing
        ? []
        : answerItem;

  return (
    <ComposerFrame
      attrs={{ 'data-question-composer': session.questionId }}
      suggestions={{ label: m.quickGroup, attr: 'data-quick-actions', items }}
      chipsAttrs={{ 'data-draft-refs': String(brief?.refs.length ?? 0) }}
      chips={
        <>
          <span className={attachedChip} data-chat-target data-question-target={session.questionId} data-target-mode={mode}>
            <span className="truncate">✦ {w.attached(where)}</span>
            <button type="button" onClick={() => store.close()} aria-label={w.detach(where)} title={w.detach(where)} className={closeButton} data-draft-close>
              <CloseIcon size={11} className="mx-auto" />
            </button>
          </span>
          {drafts && brief.refs.map((ref) => <AnyReferenceBadge key={ref.id} reference={ref} language={language} onRemove={() => store.removeRef(ref.id)} removeLabel={m.removeRef(ref.label)} />)}
          {selectedId && selectedId !== session.questionId && <OtherQuestionChip questionId={selectedId} />}
        </>
      }
      inBox={
        focusing ? (
          <div className="mb-1 flex items-start gap-2" data-quick-asking="focus">
            <p className="min-w-0 flex-1 text-[12px] leading-snug text-ink-muted">
              <span className="font-semibold text-ink">{m.quickFocus}</span> · {m.focusLabel}
            </p>
            <button
              type="button"
              onClick={() => store.setQuick(null)}
              aria-label={m.quickLeave}
              title={m.quickLeave}
              className="shrink-0 cursor-pointer rounded-md px-1 text-ink-subtle hover:bg-surface-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-11 pointer-coarse:min-w-11"
              data-quick-leave
            >
              <CloseIcon size={12} className="mx-auto" />
            </button>
          </div>
        ) : waitingTurn && !working ? (
          // A proposal still waits above (k-0964 I): said where the teacher types, so the same words aren't sent twice.
          <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1" data-print-hide data-proposal-waiting={waitingTurn.id}>
            <p className="min-w-0 flex-1 text-[12px] leading-snug text-ink-muted">{m.pendingLine(where)}</p>
            <span className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => document.querySelector(`[data-turn="ai"][data-outcome="open"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })}
                className="cursor-pointer rounded-md px-1.5 py-0.5 text-[12px] text-accent-ink hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-11"
                data-proposal-show
              >
                {m.pendingShow}
              </button>
              {proposalFits(waitingTurn) && (
                <button
                  type="button"
                  onClick={() => store.accept(waitingTurn.id)}
                  className="cursor-pointer rounded-md border border-accent bg-accent-soft px-2 py-0.5 text-[12px] font-medium text-accent-ink hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-11"
                  data-proposal-accept
                >
                  {m.pendingAccept}
                </button>
              )}
            </span>
          </div>
        ) : undefined
      }
      box={{
        text,
        onText: (value) => store.setText(value),
        placeholder,
        label: m.message,
        maxLength: MAX_CHARS,
        disabled,
        onEscape: () => {
          if (!focusing) return false;
          store.setQuick(null);
          return true;
        },
        // Every door opens with the caret in the box (k-0827: "chip Q3, cursor in the box"); again for Change the focus.
        focusKey: `${session.questionId}|${session.opened}|${focusing}`,
        focusOnMount: true,
      }}
      send={{
        onSend: () => {
          // Typed words are read first (k-0876 step 3); Change the focus and an empty Draft say what already.
          if (readsFirst() && !focusing && text.trim()) {
            if (sendPlanned(text, attached)) store.setText('');
            return;
          }
          store.send();
        },
        can: canSend,
        label: sendWord,
      }}
      stop={{ running: working, onStop: store.stop, label: m.stop }}
      reference={drafts ? { onAdd: onAddReference, label: c.addReference, title: c.addReferenceTitle, disabled: working, attrs: { 'data-draft-add-ref': '' } } : undefined}
      settings={drafts && question ? { title: m.settings, summary: settingsLine(brief, question.mc, m), panel: <QuestionSettings brief={brief} mc={question.mc} language={language} /> } : undefined}
      job={lined ? null : job}
      status={lined ? planLine : undefined}
    />
  );
}

/**
 * Several attached questions (Rewrite selected questions, k-0827 step 4): Reword, New
 * explanation and Improve wording offered, sent at once; what is typed is Change the focus (what they should test
 * instead, a few words at least). Send runs it on every one of them; while it runs, Send is Stop.
 */
export function AttachedQuestions({ ids }: { ids: string[] }) {
  const m = useMessages(REWRITE_MESSAGES);
  const w = useMessages(WRITE_PANEL_MESSAGES);
  const focus = useRewrite((s) => s.focus);
  const phase = useRewrite((s) => s.state.phase);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const store = useRewrite.getState();
  const questions = useMemo(() => questionsFor(worksheet, ids), [worksheet, ids]);
  const running = phase === 'running';
  const short = focus.trim().length < 3;
  const canSend = !running && questions.length > 0 && !short;
  const job = jobFor(questions);
  // New explanation too (k-0901): several MC run as one request (k-0907).
  const verbs = useVerbSuggestions(ids, QUESTION_VERBS, running);
  const language = useWorksheetStore((s) => s.mode.language);
  const attached = useMemo(() => ({ questionIds: ids }), [ids]);
  const planLine = usePlanLine(focus, attached, language, () => useRewrite.getState().setFocus(''));
  const items: Suggestion[] = [{ id: 'reword', label: `✦ ${m.reword}`, title: m.rewordHelp, job, onPick: () => store.reword(), disabled: running || questions.length === 0 }, ...verbs];
  return (
    <ComposerFrame
      attrs={{ 'data-rewrite-composer': ids.join(',') }}
      suggestions={{ label: m.modeLabel, attr: 'data-quick-actions', items }}
      chipsAttrs={{ 'data-chat-target': '', 'data-rewrite-target': ids.join(',') }}
      chips={
        <>
          <span className="text-[11.5px] font-medium text-accent-ink">✦ {w.attachedMany}</span>
          {questions.map((q) => (
            <span key={q.questionId} className={attachedChip} data-rewrite-chip={q.questionId}>
              <span className="truncate">{q.where}</span>
            </span>
          ))}
          <button type="button" onClick={() => store.close()} aria-label={w.detachMany} title={w.detachMany} className={`${closeButton} px-1`} data-rewrite-close>
            <CloseIcon size={11} className="mx-auto" />
          </button>
        </>
      }
      box={{
        text: focus,
        onText: (value) => store.setFocus(value),
        placeholder: m.placeholder,
        label: m.focusLabel,
        maxLength: MAX_CHARS,
        focusKey: ids.join(','),
        focusOnMount: true,
        notice: short && focus.trim().length > 0 ? { text: m.focusShort, tone: 'warn', attr: 'data-rewrite-short' } : undefined,
      }}
      send={{
        onSend: () => {
          // Read first (k-0876 step 3): "reword them" or "make Q4 harder too" is not always a new focus.
          if (readsFirst()) {
            if (sendPlanned(focus, attached)) store.setFocus('');
            return;
          }
          store.setMode('focus');
          store.run();
        },
        can: canSend,
        label: m.focus,
      }}
      stop={{ running, onStop: store.stop, label: m.stop }}
      notes={false}
      job={planLine !== undefined ? null : job}
      status={planLine}
    />
  );
}
