'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { questionDraftJob, rewriteJob } from '@/ai/credits';
import { AiStatusChip } from '@/components/ai/AiStatusChip';
import { CreditEstimate } from '@/components/ai/CreditEstimate';
import { NotesToggle } from '@/components/ai/NotesToggle';
import { CloseIcon, SlidersIcon } from '@/components/ui/icons';
import { isImeKeydown } from '@/components/ui/ime';
import { useMessages } from '@/i18n/language';
import { MARK_CHOICES, PART_CHOICES } from '@/lqDraft/types';
import { topicNamesFor } from '@/model/topics';
import type { LanguageMode } from '@/model/types';
import { questionText } from '@/rewrite/prompt';
import { lookupCode } from '@/syllabus';
import { useWorksheetStore } from '@/store/worksheetStore';
import { chatQuestionNow, nextMode, openQuestionChat, quickReady, sendsEmpty, useQuestionChat, type ChatSession, type PanelBrief } from '@/components/questionChat/chatStore';
import type { ChatQuestion } from '@/questionChat';
import { QUESTION_CHAT_MESSAGES } from '@/components/questionChat/messages';
import { boxCap } from '../chat/Composer';
import { STUDIO_CHAT_MESSAGES } from '../chat/chat.messages';
import { useDismiss } from '../dismiss';
import { AnyReferenceBadge } from '../ReferenceBadge';
import { QuickVerbButtons } from './QuickVerbButtons';
import { quickVerbJob, useQuickRun, type QuickVerbId } from './quickVerbs';
import { syllabusName } from '../studioView';

type M = ReturnType<typeof useMessages<typeof QUESTION_CHAT_MESSAGES>>;

/** What the question chat's box holds at most (the engine's limit, as before k-0827). */
const MAX_CHARS = 1200;

const chipBase = 'inline-flex min-w-0 max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] pointer-coarse:min-h-11';

/**
 * Another question selected on the page while the chat is open (k-0827): never swapped in
 * quietly; a dashed chip, and a tap makes it the target (Modify when it has words, else Draft).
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

/**
 * The ✦ Write chat's composer while a question is the target (k-0827 step 3): the same layout as
 * for new questions (`chat/Composer.tsx`): chips, the box, ＋ Reference, ⚙, Use my notes, Send,
 * and what it costs. The first chip is the question (✕ gives the chat back to ＋ New questions);
 * the quick buttons sit above the box while the next message edits words (Change the focus,
 * Reword: Rewrite question's modes, k-0808; Harder, Easier). Draft takes references and its
 * settings in ⚙, and may be sent with an empty box; Modify takes what to change.
 */
/** The whole ✦ AI tools in the quick row (k-0827 step 5). */
const QUICK_VERBS: readonly QuickVerbId[] = ['write.explanation', 'check.wording'];

export function QuestionComposer({ session, selectedId, onAddReference }: { session: ChatSession; selectedId?: string; onAddReference: () => void }) {
  const m = useMessages(QUESTION_CHAT_MESSAGES);
  const c = useMessages(STUDIO_CHAT_MESSAGES);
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
  const brief = session.brief;
  // Draft's settings and references apply while the next message drafts; after an accept it modifies.
  const drafts = showsDraftSettings(session, question) && brief !== undefined;
  const where = question?.where ?? '';
  const placeholder = focusing ? m.focusPlaceholder : pending ? (brief ? m.placeholderPaneFollow : m.placeholderFollow) : mode === 'draft' ? (brief ? m.placeholderPane : m.placeholderDraft) : m.placeholderModify;
  const sendWord = focusing ? m.quickFocus : mode === 'draft' ? m.draftGo : m.send;

  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const settingsPop = useRef<HTMLDivElement>(null);
  useDismiss(settingsOpen && drafts, () => setSettingsOpen(false), [settingsPop, settingsButton], settingsButton);

  const box = useRef<HTMLTextAreaElement>(null);
  // Every door opens with the caret in the box (k-0827: "chip Q3, cursor in the box"); again for Change the focus.
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
  }, [session.questionId, session.opened]);
  useEffect(() => {
    if (focusing) box.current?.focus();
  }, [focusing]);
  const [cap, setCap] = useState(256);
  useEffect(() => {
    const view = window.visualViewport;
    const read = () => setCap(boxCap());
    read();
    view?.addEventListener('resize', read);
    window.addEventListener('resize', read);
    return () => {
      view?.removeEventListener('resize', read);
      window.removeEventListener('resize', read);
    };
  }, []);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    const full = el.scrollHeight;
    el.style.height = `${Math.min(full, cap)}px`;
    el.style.overflowY = full > cap ? 'auto' : 'hidden';
  }, [text, cap, placeholder]);

  // A door that armed New explanation (⌘K, Balance answer key) shows its cost on the cost line.
  const armed = useQuickRun((s) => (s.armed?.questionId === session.questionId ? s.armed.verbId : undefined));
  const targetIds = useMemo(() => [session.questionId], [session.questionId]);
  const job = armed
    ? quickVerbJob(armed, targetIds)
    : question
    ? mode === 'modify' && question.rewrite
      ? rewriteJob([{ mc: question.mc, text: questionText(question.rewrite) }])
      : questionDraftJob(question.mc, question.paperSides.length, question.rewrite ? questionText(question.rewrite) : '')
    : null;
  const send = () => {
    if (canSend) store.send();
  };
  const pill =
    'inline-flex shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full border border-line bg-surface px-2.5 py-0.5 text-[12px] text-ink-muted hover:border-accent/50 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:px-3';

  return (
    <div className="relative shrink-0 border-t border-line bg-surface px-3 pb-3 pt-2.5" data-chat-composer data-question-composer={session.questionId}>
      {offersQuick && !focusing && (
        // One row; on a phone it scrolls sideways (k-0827) instead of wrapping onto three lines.
        <div role="group" aria-label={m.quickGroup} className="scroll-slim -mx-3 mb-2 flex gap-1.5 overflow-x-auto px-3 sm:flex-wrap sm:overflow-visible" data-quick-actions>
          <button type="button" className={pill} disabled={working} onClick={() => store.reword()} title={m.quickRewordHelp} data-quick="reword">
            ✦ {m.quickReword}
          </button>
          <button type="button" className={pill} disabled={working} onClick={() => store.setQuick('focus')} title={m.quickFocusHelp} data-quick="focus">
            ✦ {m.quickFocus}
          </button>
          <button type="button" className={pill} disabled={working} onClick={() => store.send(m.askHarder)} title={m.askHarder} data-quick="harder">
            {m.quickHarder}
          </button>
          <button type="button" className={pill} disabled={working} onClick={() => store.send(m.askEasier)} title={m.askEasier} data-quick="easier">
            {m.quickEasier}
          </button>
          <QuickVerbButtons ids={targetIds} verbs={QUICK_VERBS} pill={pill} disabled={working} />
        </div>
      )}
      <div className="mb-1.5 flex min-w-0 flex-wrap gap-1.5" data-draft-refs={brief?.refs.length ?? 0}>
        <span className={`${chipBase} border border-accent/40 bg-accent-soft font-medium text-accent-ink`} data-chat-target data-question-target={session.questionId} data-target-mode={mode}>
          {/* What the next message does: Draft until a draft is accepted, then Modify (the chat goes on as Modify). */}
          <span className="truncate">✦ {mode === 'draft' ? m.targetDraft(where) : m.targetModify(where)}</span>
          <button
            type="button"
            onClick={() => store.close()}
            aria-label={session.opened === 'draft' ? m.paneCloseTitle : m.paneCloseTitleModify}
            title={session.opened === 'draft' ? m.paneCloseTitle : m.paneCloseTitleModify}
            className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded px-0.5 text-accent-ink/70 hover:text-accent-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:-my-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            data-draft-close
          >
            <CloseIcon size={11} className="mx-auto" />
          </button>
        </span>
        {drafts &&
          brief.refs.map((ref) => <AnyReferenceBadge key={ref.id} reference={ref} language={language} onRemove={() => store.removeRef(ref.id)} removeLabel={m.removeRef(ref.label)} />)}
        {selectedId && selectedId !== session.questionId && <OtherQuestionChip questionId={selectedId} />}
      </div>
      <div className="rounded-xl border border-line-strong bg-surface px-2.5 pb-1.5 pt-2 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25">
        {focusing && (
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
        )}
        <textarea
          ref={box}
          value={text}
          rows={2}
          maxLength={MAX_CHARS}
          aria-label={m.message}
          placeholder={placeholder}
          disabled={disabled}
          onChange={(event) => store.setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && focusing && !isImeKeydown(event.nativeEvent)) {
              event.preventDefault();
              store.setQuick(null);
              return;
            }
            if (event.key === 'Enter' && !event.shiftKey && !isImeKeydown(event.nativeEvent)) {
              event.preventDefault();
              send();
            }
          }}
          // 16 px on a phone: iOS zooms the page into any smaller field it focuses.
          className="block min-h-[40px] w-full resize-none overflow-y-hidden overscroll-contain bg-transparent text-[16px] leading-relaxed text-ink outline-none placeholder:text-ink-subtle sm:text-[13px]"
          data-chat-input
        />
        <div className="mt-1 flex items-center gap-1">
          {drafts && (
            <button
              type="button"
              title={c.addReferenceTitle}
              onClick={onAddReference}
              disabled={working}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-[12px] text-ink-muted hover:bg-surface-hover hover:text-ink disabled:opacity-50 pointer-coarse:min-h-11"
              data-add-reference
              data-draft-add-ref
            >
              ＋ {c.addReference}
            </button>
          )}
          {drafts && question && (
            <button
              ref={settingsButton}
              type="button"
              title={m.settings}
              aria-expanded={settingsOpen}
              aria-haspopup="dialog"
              onClick={() => setSettingsOpen((v) => !v)}
              className="inline-flex min-w-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-left text-[12px] leading-snug text-ink-muted hover:bg-surface-hover hover:text-ink pointer-coarse:min-h-11"
              data-chat-settings
            >
              <SlidersIcon size={14} className="shrink-0" />{' '}
              <span className="min-w-0 truncate sm:overflow-visible sm:whitespace-normal sm:break-keep" data-chat-settings-summary>
                {settingsLine(brief, question.mc, m)}
              </span>
            </button>
          )}
          <span className="flex-1" />
          {/* "Use my notes" beside Send (k-0812, k-0819); nothing when Mentor offers no notes. */}
          <NotesToggle className="mr-1" />
          {working ? (
            <button type="button" onClick={store.stop} aria-label={m.stop} title={m.stop} className="h-8 w-8 shrink-0 cursor-pointer rounded-lg bg-danger text-[13px] text-white hover:opacity-90 pointer-coarse:h-11 pointer-coarse:w-11" data-chat-stop>
              ■
            </button>
          ) : (
            <button
              type="button"
              onClick={send}
              disabled={!canSend}
              aria-label={sendWord}
              title={sendWord}
              className="h-8 w-8 shrink-0 cursor-pointer rounded-lg bg-cta text-[15px] text-on-cta hover:bg-cta-hover disabled:cursor-not-allowed disabled:opacity-40 pointer-coarse:h-11 pointer-coarse:w-11"
              data-chat-send
            >
              ↑
            </button>
          )}
        </div>
      </div>
      {!working && (
        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" data-chat-ai-status>
          <AiStatusChip />
          <CreditEstimate job={job} showLeft={false} className="!inline" />
        </div>
      )}
      {settingsOpen && drafts && question && (
        <div
          ref={settingsPop}
          role="dialog"
          aria-label={m.settings}
          className="absolute bottom-[calc(100%-6px)] left-3 z-20 w-[min(360px,calc(100%-24px))] rounded-xl border border-line bg-surface p-3 text-[12px] shadow-lg"
          data-chat-settings-pop
        >
          <QuestionSettings brief={brief} mc={question.mc} language={language} />
        </div>
      )}
    </div>
  );
}
