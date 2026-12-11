'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { questionDraftJob, rewriteJob } from '@/ai/credits';
import { AiStatusChip } from '@/components/ai/AiStatusChip';
import { CreditEstimate } from '@/components/ai/CreditEstimate';
import { NotesToggle } from '@/components/ai/NotesToggle';
import { AnyReferenceBadge } from '@/components/studio/ReferenceBadge';
import { ReferencePicker } from '@/components/studio/ReferencePicker';
import { syllabusName } from '@/components/studio/studioView';
import { Button } from '@/components/ui';
import { CloseIcon, PastPaperIcon, SparkleIcon } from '@/components/ui/icons';
import { isImeKeydown } from '@/components/ui/ime';
import { useMessages } from '@/i18n/language';
import { MARK_CHOICES } from '@/lqDraft/types';
import { topicNamesFor } from '@/model/topics';
import { questionText } from '@/rewrite/prompt';
import { notify } from '@/store/notices';
import { useWorksheetStore } from '@/store/worksheetStore';
import { lookupCode } from '@/syllabus';
import { chatQuestionNow, nextMode, openQuestionChat, quickReady, sendsEmpty, useQuestionChat, type ChatSession, type PanelBrief } from './chatStore';
import { Turn, type M } from './ChatTurns';
import { QUESTION_CHAT_MESSAGES } from './messages';

/**
 * The question chat in the editor's ✦ Write tab: the user's "stick with the right sidebar".
 *
 * - ✦ Draft this question (u-cq0j): the selected question's settings filled in from the question
 *   and the paper (key point from its tags, level, MC form, LQ marks and parts), the references
 *   the teacher adds (Past papers · My questions, the tab's own picker), and a box for anything
 *   else. Draft with an empty box writes from the settings alone.
 * - ✦ Modify this question (k-0808, u-8hko; was a dialog): a box for what to change, and two quick
 *   actions, Rewrite question's modes folded in: Change the focus (the box asks what to test
 *   instead) and Reword (sent at once). Rewrite question… itself stays for several questions.
 *
 * Either way the replies show each proposal before it lands; Accept writes the question in place,
 * one commit with Undo (`chatStore.ts`). Close goes back to the tab it was opened from (`Sidebar.tsx`).
 */
export function QuestionChatPane({ session }: { session: ChatSession }) {
  const m = useMessages(QUESTION_CHAT_MESSAGES);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const language = useWorksheetStore((s) => s.mode.language);
  const selectedId = useWorksheetStore((s) => s.selectedQuestionId);
  const store = useQuestionChat.getState();
  const [picker, setPicker] = useState(false);
  // Re-read on every edit: the question as it stands decides the next message's mode.
  const question = useMemo(() => (worksheet ? chatQuestionNow(session.questionId) : null), [worksheet, session.questionId]);
  // The open paper as a reference source (k-0827): this question itself can't be its own reference.
  const thisPaper = useMemo(() => (worksheet ? { worksheet, exclude: new Set([session.questionId]) } : undefined), [worksheet, session.questionId]);
  const other = selectedId && selectedId !== session.questionId ? chatQuestionNow(selectedId) : null;
  const where = question?.where ?? '';
  const langs = question ? question.paperSides.map((s) => (s === 'en' ? m.english : m.chinese)).join(' + ') : '';
  const brief = session.brief;
  const drafting = session.opened === 'draft';
  // The other question: Modify it when it has words, else Draft it.
  const otherMode = drafting || !other?.rewrite ? 'draft' : 'modify';

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-print-hide data-question-draft={drafting ? session.questionId : undefined} data-question-chat={session.questionId}>
      <div className="flex shrink-0 items-center gap-2 border-b border-line bg-surface-sunken/60 px-4 py-2 text-[12px]">
        <span className="min-w-0 flex-1 truncate">
          <span className="font-semibold text-ink">{drafting ? m.paneHeading(where) : m.paneHeadingModify(where)}</span>
          {question && <span className="text-ink-muted"> · {question.mc ? m.kindMc : m.kindLq} · {langs}</span>}
        </span>
        <button
          type="button"
          onClick={() => store.close()}
          title={drafting ? m.paneCloseTitle : m.paneCloseTitleModify}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] text-ink-muted hover:bg-surface-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-11 pointer-coarse:px-3"
          data-draft-close
        >
          <CloseIcon size={12} /> {m.paneClose}
        </button>
      </div>
      {other && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-4 py-1.5 text-[12px] text-ink-muted" data-draft-other={other.questionId}>
          <span>{m.otherSelected(other.where)}</span>
          <button
            type="button"
            onClick={() => openQuestionChat(other.questionId, otherMode)}
            className="cursor-pointer rounded-md font-medium text-accent-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-11"
            data-draft-switch
          >
            {otherMode === 'draft' ? m.draftThatOne(other.where) : m.modifyThatOne(other.where)}
          </button>
        </div>
      )}
      <Log session={session} m={m}>
        <div className="flex items-start gap-2 rounded-lg bg-surface-sunken px-3 py-2.5 text-[12.5px] leading-snug text-ink-muted" data-chat-intro>
          <SparkleIcon size={13} className="mt-0.5 shrink-0 text-accent" />
          {drafting ? (
            <span>
              {m.introDraft}
              {(question?.printedChars ?? 0) > 0 && <span className="mt-1 block">{m.introDraftReplaces}</span>}
            </span>
          ) : (
            <span>
              {m.introModify}
              <span className="mt-1 block">{m.introModifyKeeps}</span>
            </span>
          )}
        </div>
        {question && brief && <Settings brief={brief} mc={question.mc} language={language} onAddRef={() => setPicker(true)} m={m} />}
      </Log>
      <Composer session={session} disabled={!question} m={m} />
      {brief && (
      <ReferencePicker
        open={picker}
        language={language}
        paper={worksheet}
        onClose={() => setPicker(false)}
        thisPaper={thisPaper}
        onPick={(source) => {
          if (!useQuestionChat.getState().addRef(source)) notify({ id: 'question-draft-full', tone: 'info', body: m.refsFull });
        }}
        onPickLong={(example) => {
          if (!useQuestionChat.getState().addRef(example)) notify({ id: 'question-draft-full', tone: 'info', body: m.refsFull });
        }}
      />
      )}
    </div>
  );
}

/** The scrolling column: the intro and settings, then the turns; it follows the newest reply. */
function Log({ session, m, children }: { session: ChatSession; m: M; children: React.ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const last = session.turns[session.turns.length - 1];
  const tick = `${session.turns.length}:${last?.who === 'ai' ? `${last.status}${last.outcome ?? ''}` : ''}`;
  useEffect(() => {
    const el = scroller.current;
    if (el && session.turns.length) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [tick, session.turns.length]);
  return (
    <div ref={scroller} className="scroll-slim flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3" role="log" aria-live="polite" data-chat-turns>
      {children}
      {session.turns.map((turn) => (
        <Turn key={turn.id} turn={turn} m={m} />
      ))}
    </div>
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

/** Draft's settings: what the question and the paper already say, every one changeable, none required. */
function Settings({ brief, mc, language, onAddRef, m }: { brief: PanelBrief; mc: boolean; language: Parameters<typeof topicNamesFor>[0]; onAddRef: () => void; m: M }) {
  const store = useQuestionChat.getState();
  const busy = useQuestionChat((s) => s.session?.turns.some((t) => t.who === 'ai' && t.status === 'working') ?? false);
  // Topic names are paper words (k-0500): the paper's language, never the interface's.
  const hit = brief.keyPoint ? lookupCode(brief.keyPoint) : undefined;
  const keyName = hit ? syllabusName(hit.point ?? hit.keyPoint, topicNamesFor(language, 'wide')) : '';
  const label = 'pt-1 text-[12px] text-ink-muted pointer-coarse:pt-3';
  return (
    <section className="rounded-xl border border-line bg-surface p-3" aria-label={m.settings} data-draft-settings>
      <h3 className="text-[12.5px] font-semibold text-ink">{m.settings}</h3>
      <p className="mb-2.5 mt-0.5 text-[11.5px] leading-snug text-ink-subtle">{m.settingsNote}</p>
      <div className="grid grid-cols-[76px_minmax(0,1fr)] items-start gap-x-2.5 gap-y-2">
        <span className={label}>{m.keyPointRow}</span>
        {brief.keyPoint ? (
          <span className="inline-flex w-max max-w-full items-center gap-1 rounded-md border border-line-strong bg-surface-sunken px-1.5 py-0.5 text-[12px] text-ink pointer-coarse:min-h-11" data-draft-keypoint={brief.keyPoint}>
            <span className="min-w-0 truncate">
              <span className="font-semibold">{brief.keyPoint}</span>
              {keyName && ` · ${keyName}`}
            </span>
            <button
              type="button"
              aria-label={m.keyPointRemove}
              title={m.keyPointRemove}
              onClick={() => store.setBrief({ keyPoint: undefined })}
              className="shrink-0 cursor-pointer px-0.5 text-ink-subtle hover:text-ink pointer-coarse:px-2"
            >
              <CloseIcon size={11} />
            </button>
          </span>
        ) : (
          <span className="pt-1 text-[12px] leading-snug text-ink-subtle" data-draft-keypoint="">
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
            <Segments label={m.partsRow} data="parts" value={brief.parts} onPick={(parts) => store.setBrief({ parts })} options={numberChoices([2, 3, 4], brief.parts, m.any)} />
          </>
        )}

        <span className={label}>{m.refsRow}</span>
        <div className="flex min-w-0 flex-col items-start gap-1.5" data-draft-refs={brief.refs.length}>
          {brief.refs.length > 0 ? (
            <div className="flex max-w-full flex-wrap gap-1.5">
              {brief.refs.map((ref) => (
                <AnyReferenceBadge key={ref.id} reference={ref} language={language} onRemove={() => store.removeRef(ref.id)} removeLabel={m.removeRef(ref.label)} />
              ))}
            </div>
          ) : (
            <span className="pt-1 text-[12px] leading-snug text-ink-subtle">{m.refsNone}</span>
          )}
          <button
            type="button"
            onClick={onAddRef}
            disabled={busy}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11"
            data-draft-add-ref
          >
            <PastPaperIcon size={13} /> {m.addRef}
          </button>
        </div>
      </div>
      {!mc && brief.keyPoint && (
        <label className="mt-2.5 flex cursor-pointer items-start gap-2 text-[12px] leading-snug text-ink pointer-coarse:min-h-11 pointer-coarse:items-center" data-draft-examples>
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)] pointer-coarse:mt-0" checked={brief.examples} onChange={(event) => store.setBrief({ examples: event.target.checked })} />
          <span>{m.examples}</span>
        </label>
      )}
    </section>
  );
}

/**
 * The box at the foot. Draft: anything else (optional), then Draft; Send for a change once a draft
 * is accepted. Modify (k-0808): what to change, with Change the focus and Reword above the box;
 * Change the focus turns the box into its question (what to test instead) until sent or left.
 */
function Composer({ session, disabled, m }: { session: ChatSession; disabled: boolean; m: M }) {
  const text = useQuestionChat((s) => s.text);
  const quick = useQuestionChat((s) => s.quick);
  const working = session.turns.some((t) => t.who === 'ai' && t.status === 'working');
  const store = useQuestionChat.getState();
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const question = useMemo(() => (worksheet ? chatQuestionNow(session.questionId) : null), [worksheet, session.questionId]);
  const mode = nextMode(session, question);
  const offersQuick = !disabled && quickReady(session, question);
  const focusing = quick === 'focus' && offersQuick;
  const empty = !focusing && sendsEmpty(session, question);
  const canSend = !disabled && !working && (text.trim().length > 0 || empty);
  const pending = session.turns.some((t) => t.who === 'ai' && t.outcome === 'open');
  const placeholder = focusing
    ? m.focusPlaceholder
    : pending
      ? session.brief
        ? m.placeholderPaneFollow
        : m.placeholderFollow
      : mode === 'draft'
        ? session.brief
          ? m.placeholderPane
          : m.placeholderDraft
        : m.placeholderModify;
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focusing) box.current?.focus();
  }, [focusing]);
  const job = question
    ? mode === 'modify' && question.rewrite
      ? rewriteJob([{ mc: question.mc, text: questionText(question.rewrite) }])
      : questionDraftJob(question.mc, question.paperSides.length, question.rewrite ? questionText(question.rewrite) : '')
    : null;
  return (
    <div className="shrink-0 border-t border-line bg-surface px-3 pb-3 pt-2.5" data-chat-composer>
      {offersQuick && !focusing && <QuickActions disabled={working} m={m} />}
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
          maxLength={1200}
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
              if (canSend) store.send();
            }
          }}
          // 16 px on a phone: iOS zooms the page into any smaller field it focuses.
          className="block max-h-32 min-h-[40px] w-full resize-none bg-transparent text-[16px] leading-relaxed text-ink outline-none placeholder:text-ink-subtle sm:text-[13px]"
          data-chat-input
        />
        <div className="mt-1 flex items-center justify-end gap-2">
          {/* "Use my notes" where the teacher sends (k-0812, u-swv3); nothing when Mentor offers no notes. */}
          <NotesToggle className="mr-auto" />
          {working ? (
            <Button size="sm" className="pointer-coarse:min-h-11" onClick={store.stop} data-chat-stop>
              {m.stop}
            </Button>
          ) : (
            <Button size="sm" variant="primary" className="pointer-coarse:min-h-11" disabled={!canSend} onClick={store.send} data-chat-send>
              {focusing ? `✦ ${m.quickFocus}` : mode === 'draft' ? `✦ ${m.draftGo}` : m.send}
            </Button>
          )}
        </div>
      </div>
      {!working && (
        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" data-chat-ai-status>
          <AiStatusChip />
          <CreditEstimate job={job} showLeft={false} className="!inline" />
        </div>
      )}
    </div>
  );
}

/**
 * Modify's quick actions (k-0808): Rewrite question's two modes for this one question. Change the
 * focus asks what to test instead (in the box); Reword is sent at once. Each says what it keeps,
 * on the button where there is no hover (an iPad, an iPhone).
 */
function QuickActions({ disabled, m }: { disabled: boolean; m: M }) {
  const store = useQuestionChat.getState();
  const button =
    'flex min-w-0 flex-1 cursor-pointer flex-col items-start rounded-lg border border-line bg-surface px-2.5 py-1.5 text-left hover:border-accent/50 hover:bg-accent-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11';
  return (
    <div role="group" aria-label={m.quickGroup} className="mb-2 flex gap-2" data-quick-actions>
      <button type="button" className={button} disabled={disabled} onClick={() => store.setQuick('focus')} title={m.quickFocusHelp} data-quick="focus">
        <span className="text-[12.5px] font-medium text-ink">✦ {m.quickFocus}</span>
        <span className="text-[11px] leading-snug text-ink-muted">{m.quickFocusShort}</span>
      </button>
      <button type="button" className={button} disabled={disabled} onClick={() => store.reword()} title={m.quickRewordHelp} data-quick="reword">
        <span className="text-[12.5px] font-medium text-ink">✦ {m.quickReword}</span>
        <span className="text-[11px] leading-snug text-ink-muted">{m.quickRewordShort}</span>
      </button>
    </div>
  );
}
