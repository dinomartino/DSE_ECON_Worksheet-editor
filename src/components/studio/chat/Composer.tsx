'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { studioJob } from '@/ai/credits';
import { AiStatusChip } from '@/components/ai/AiStatusChip';
import { CreditEstimate } from '@/components/ai/CreditEstimate';
import { NotesToggle } from '@/components/ai/NotesToggle';
import { SlidersIcon } from '@/components/ui/icons';
import { isImeKeydown } from '@/components/ui/ime';
import { useMessages } from '@/i18n/language';
import type { LanguageMode } from '@/model/types';
import { lqDraftJob } from '@/lqDraft/estimate';
import { MARK_CHOICES, PART_CHOICES } from '@/lqDraft/types';
import { LQ_TOPIC_KEYS, topicName, topicOfCode } from '@/lqDraft/topic';
import { lqTag } from '@/model/topicSchemes';
import { sidesOf } from '@/questionStudio/session';
import { MAX_NOTE_CHARS, type Level } from '@/questionStudio/types';
import { QUESTION_STUDIO_MESSAGES } from '../messages';
import { STUDIO_CHAT_MESSAGES } from './chat.messages';
import { useDismiss } from '../dismiss';
import { LongReferenceBadge, ReferenceBadge } from '../ReferenceBadge';
import { CHAT_COUNTS, type Chat, type ChatCount, type ChatKind, type ChatSettings } from './chatTypes';
import { LONG_CHAT_MESSAGES } from './long.messages';
import { keyPointName } from './PickLine';
import { briefsOf, readLocally, recentOf } from './intent';

/** The box grows with its text up to this, then scrolls: at most 16rem, and never more than a third of what is visible (an iPhone with its keyboard up). */
export const boxCap = (): number => {
  const seen = typeof window === 'undefined' ? 800 : (window.visualViewport?.height ?? window.innerHeight);
  return Math.max(64, Math.min(256, Math.round(seen / 3)));
};

const seg = (on: boolean) =>
  `cursor-pointer rounded-md px-2.5 py-1 text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${on ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'}`;
/** A number segment (Marks, Parts): narrower, so ⚙'s eight totals fit its 340 px panel (u-28of). */
const numSeg = (on: boolean) => seg(on).replace('px-2.5', 'px-2');

/**
 * The chat's input: the references and the draft it is about as chips, the message, and a
 * small ⚙ with how many, the level and the language (none of it required). Enter sends;
 * Shift+Enter is a new line; Send turns into Stop while the AI works. Nothing is ever typed
 * into the box for the teacher (k-0528): with a reference and an empty box, Send means "N more
 * like this" and the placeholder says so; ✎ Describe shows its example as the placeholder.
 * The ⚙ popover closes on a press outside, Esc or focus leaving it; a choice keeps it open.
 * The message may be long (a pasted brief, k-0813): the box grows, then scrolls, and only at
 * `MAX_NOTE_CHARS` (what the engine keeps whole) does it stop and say so.
 */
export function Composer({
  chat,
  running,
  draft,
  text,
  onText,
  onClearDraft,
  onSend,
  onStop,
  onAddReference,
  onRemoveReference,
  onSettings,
  suggestions,
  hint,
  kinds = false,
  target,
}: {
  chat: Chat;
  running: boolean;
  /** The draft the next message is about ("Ask about this"). */
  draft?: { id: string; no: number };
  text: string;
  onText: (text: string) => void;
  onClearDraft: () => void;
  /** `asNew`: the teacher took the guessed chip away (k-0535): write new ones. */
  onSend: (text: string, opts?: { asNew?: boolean }) => void;
  onStop: () => void;
  onAddReference: () => void;
  onRemoveReference: (id: string) => void;
  onSettings: (patch: Partial<ChatSettings>) => void;
  suggestions: string[];
  /** An example shown as the placeholder (✎ Describe); a new `at` puts the caret in the box. */
  hint?: { text: string; at: number };
  /** ⚙ offers MC or LQ (k-0827: the editor's ✦ Write tab); absent = MC only (the full-screen studio). */
  kinds?: boolean;
  /** What the AI works on (k-0827), shown as the first chip: "＋ New · after Q4". */
  target?: string;
}) {
  const m = useMessages(STUDIO_CHAT_MESSAGES);
  const q = useMessages(QUESTION_STUDIO_MESSAGES);
  const l = useMessages(LONG_CHAT_MESSAGES);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const settingsPop = useRef<HTMLDivElement>(null);
  const topicId = useId();
  useDismiss(settingsOpen, () => setSettingsOpen(false), [settingsPop, settingsButton], settingsButton);
  const mine = chat.refs.filter((r) => r.who === 'you');
  // References of either kind, whatever ⚙ says (u-hojd); the full-screen studio never has LQ ones.
  const longRefs = chat.longRefs ?? [];
  const { count, level, language, marks, parts } = chat.settings;
  // k-0840: our LQ topic set in ⚙ (one this build knows); none = the AI picks it per request.
  const topic = topicOfCode(chat.settings.topic) ? chat.settings.topic : undefined;
  // One whole LQ (k-0827); a draft chip is about an MC draft, so the message goes as MC.
  const kind: ChatKind = kinds && chat.settings.kind === 'lq' ? 'lq' : 'mc';
  const long = kind === 'lq' && !draft;
  const levelWord = level === 'harder' ? q.levelHarder : level === 'easier' ? q.levelEasier : m.levelSameLong;
  const langWord = language === 'en' ? q.langEn : language === 'zh' ? q.langZh : q.langBoth;
  const refsSent = mine.length + longRefs.length;
  const canSend = !running && (text.trim().length > 0 || (refsSent > 0 && !draft));

  useEffect(() => {
    if (draft) box.current?.focus();
  }, [draft]);
  // A reference just added, or ✎ Describe: the caret waits in the (empty) box.
  const refCount = useRef(mine.length);
  useEffect(() => {
    if (mine.length > refCount.current) box.current?.focus();
    refCount.current = mine.length;
  }, [mine.length]);
  useEffect(() => {
    if (hint) box.current?.focus();
  }, [hint]);
  // What the words point at, read on the computer as they are typed (k-0535): shown before
  // anything is sent, so a wrong guess is taken away (✕) before it costs a credit.
  // The guess the teacher took away (its kind and drafts): hidden while the words still read so.
  const [offFor, setOffFor] = useState<string>();
  const guess = useMemo(() => {
    if (draft || long || !text.trim() || chat.drafts.length === 0) return undefined;
    const read = readLocally(text, briefsOf(chat), { recent: recentOf(chat) });
    return read.sure && read.kind !== 'new' && read.kind !== 'unsure' && read.drafts.length ? read : undefined;
  }, [draft, long, text, chat]);
  const guessKey = guess ? `${guess.kind}:${guess.drafts.join(',')}` : undefined;
  const guessOff = guessKey !== undefined && guessKey === offFor;
  const shownGuess = guessOff ? undefined : guess;
  const guessWords = shownGuess
    ? shownGuess.kind === 'another'
      ? m.anotherChip(shownGuess.drafts[0])
      : shownGuess.kind === 'ask'
        ? m.askChip(shownGuess.drafts[0])
        : shownGuess.drafts.length > 1
          ? m.draftsChip(shownGuess.drafts.join(', '))
          : m.draftChip(shownGuess.drafts[0])
    : '';
  const placeholder = draft
    ? m.placeholderDraft(draft.no)
    : long
      ? refsSent > 0
        ? l.placeholderRef
        : (hint?.text ?? l.placeholder)
      : refsSent > 0
        ? m.placeholderRef(count)
        : hint
          ? hint.text
          : m.placeholder;
  // Grow with the text, then scroll; again when the visible height changes (a keyboard opening).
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
  const atLimit = text.length >= MAX_NOTE_CHARS;
  const limitId = useId();

  const send = () => {
    if (!canSend) return;
    onSend(text, guessOff ? { asNew: true } : undefined);
    setOffFor(undefined);
  };

  return (
    <div className="relative shrink-0 border-t border-line bg-surface px-3 pb-3 pt-2.5" data-chat-composer>
      {suggestions.length > 0 && !running && (
        <div className="mb-2 flex flex-wrap gap-1.5" data-chat-suggestions>
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onSend(s)}
              className="cursor-pointer rounded-full border border-line bg-surface px-2.5 py-0.5 text-[12px] text-ink-muted hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {s}
            </button>
          ))}
        </div>
      )}
      {(mine.length > 0 || longRefs.length > 0 || draft || shownGuess || (target && !draft)) && (
        <div className="mb-1.5 flex min-w-0 flex-wrap gap-1.5">
          {target && !draft && (
            <span className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md border border-accent/40 bg-accent-soft px-1.5 py-0.5 text-[11.5px] font-medium text-accent-ink" data-chat-target>
              <span className="truncate">＋ {target}</span>
            </span>
          )}
          {mine.map((r) => (
            <ReferenceBadge key={r.source.id} source={r.source} language={language} onRemove={() => onRemoveReference(r.source.id)} removeLabel={m.removeReference(r.source.label)} />
          ))}
          {longRefs.map((r) => (
            <LongReferenceBadge key={r.example.id} example={r.example} language={language} onRemove={() => onRemoveReference(r.example.id)} removeLabel={m.removeReference(r.example.label)} />
          ))}
          {draft && (
            <span className="inline-flex items-center gap-1 rounded-md border border-line-strong bg-surface-sunken px-1.5 py-0.5 text-[11.5px] text-ink" data-draft-chip={draft.no}>
              ✦ {m.draftChip(draft.no)}
              <button type="button" aria-label={m.removeDraftChip} onClick={onClearDraft} className="cursor-pointer px-0.5 text-ink-subtle hover:text-ink">
                ✕
              </button>
            </span>
          )}
          {shownGuess && (
            <span title={m.guessTitle} className="inline-flex items-center gap-1 rounded-md border border-dashed border-line-strong bg-surface px-1.5 py-0.5 text-[11.5px] text-ink" data-guess-chip={shownGuess.drafts.join(',')}>
              ✦ {guessWords}
              <button type="button" aria-label={m.removeGuess} onClick={() => setOffFor(guessKey)} className="cursor-pointer px-0.5 text-ink-subtle hover:text-ink">
                ✕
              </button>
            </span>
          )}
        </div>
      )}
      <div className="rounded-xl border border-line-strong bg-surface px-2.5 pb-1.5 pt-2 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25">
        <textarea
          ref={box}
          value={text}
          onChange={(event) => onText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !isImeKeydown(event.nativeEvent)) {
              event.preventDefault();
              send();
            }
          }}
          rows={2}
          maxLength={MAX_NOTE_CHARS}
          aria-label={m.message}
          aria-describedby={atLimit ? limitId : undefined}
          placeholder={placeholder}
          // 16 px on a phone: iOS zooms the page into any smaller field it focuses.
          className="block min-h-[40px] w-full resize-none overflow-y-hidden overscroll-contain bg-transparent text-[16px] leading-relaxed text-ink outline-none placeholder:text-ink-subtle sm:text-[13px]"
          data-chat-input
        />
        {atLimit && (
          <p id={limitId} role="status" className="mt-1 text-[12px] leading-snug text-danger" data-chat-limit>
            {m.tooLong(MAX_NOTE_CHARS.toLocaleString('en-US'))}
          </p>
        )}
        <div className="mt-1 flex items-center gap-1">
          <button
            type="button"
            title={m.addReferenceTitle}
            onClick={onAddReference}
            disabled={running}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-[12px] text-ink-muted hover:bg-surface-hover hover:text-ink disabled:opacity-50"
            data-add-reference
          >
            ＋ {m.addReference}
          </button>
          <button
            ref={settingsButton}
            type="button"
            title={m.settings}
            aria-expanded={settingsOpen}
            aria-haspopup="dialog"
            onClick={() => setSettingsOpen((v) => !v)}
            // The panel is the same width everywhere, so the rule is the window's (u-nrvk): below 640 px (a phone, a
            // narrow Split View) the summary shortens with "…" on one line, as k-0819 made it; from 640 px (Mac, iPad)
            // it shows whole, wrapping onto more lines.
            className="inline-flex min-w-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-left text-[12px] leading-snug text-ink-muted hover:bg-surface-hover hover:text-ink"
            data-chat-settings
          >
            <SlidersIcon size={14} className="shrink-0" />{' '}
            {/* keep-all: a 中文 word (相同程度) never splits when the summary wraps. */}
            <span className="min-w-0 truncate sm:overflow-visible sm:whitespace-normal sm:break-keep" data-chat-settings-summary>
              {long ? l.summary([...(topic ? [topicName(topic, sidesOf(language))] : []), marks ? l.summaryMarks(marks) : l.summaryAny, ...(parts ? [l.summaryParts(parts)] : [])].join(' · '), langWord) : m.settingsSummary(count, levelWord, langWord)}
            </span>
          </button>
          <span className="flex-1" />
          {/* "Use my notes" beside Send, as in Draft this question (k-0812, k-0819); nothing when Mentor offers no notes. */}
          <NotesToggle className="mr-1" />
          {running ? (
            <button type="button" onClick={onStop} aria-label={m.stop} title={m.stop} className="h-8 w-8 shrink-0 cursor-pointer rounded-lg bg-danger text-[13px] text-white hover:opacity-90 pointer-coarse:h-11 pointer-coarse:w-11" data-chat-stop>
              ■
            </button>
          ) : (
            <button
              type="button"
              onClick={send}
              disabled={!canSend}
              aria-label={m.send}
              title={m.send}
              className="h-8 w-8 shrink-0 cursor-pointer rounded-lg bg-cta text-[15px] text-on-cta hover:bg-cta-hover disabled:cursor-not-allowed disabled:opacity-40 pointer-coarse:h-11 pointer-coarse:w-11"
              data-chat-send
            >
              ↑
            </button>
          )}
        </div>
      </div>
      {/* What the AI is and what it has left, beside what this request costs (k-0524). */}
      {!running && (
        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" data-chat-ai-status>
          <AiStatusChip />
          <CreditEstimate job={long ? lqDraftJob(language === 'bilingual' ? 2 : 1) : studioJob({ questions: count, sides: language === 'bilingual' ? 2 : 1 })} showLeft={false} className="!inline" />
        </div>
      )}
      {settingsOpen && (
        <div
          ref={settingsPop}
          role="dialog"
          aria-label={m.settings}
          className="absolute bottom-[calc(100%-6px)] left-3 z-20 grid w-[340px] grid-cols-[72px_1fr] items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-surface p-3 text-[12px] shadow-lg"
          data-chat-settings-pop
        >
          {kinds && (
            <>
              <span className="text-ink-muted">{l.type}</span>
              <div className="flex w-max gap-0.5 rounded-lg bg-surface-sunken p-0.5" data-chat-kind>
                {(['mc', 'lq'] as ChatKind[]).map((k) => (
                  <button key={k} type="button" className={seg(kind === k)} aria-pressed={kind === k} onClick={() => onSettings({ kind: k })} data-chat-kind-option={k}>
                    {k === 'mc' ? l.typeMc : l.typeLq}
                  </button>
                ))}
              </div>
            </>
          )}
          {kind === 'lq' ? (
            <>
              {/* k-0840: one of our LQ topics, or the AI's pick (the default); named in the paper's language. */}
              <label htmlFor={topicId} className="text-ink-muted">
                {l.topic}
              </label>
              <select
                id={topicId}
                value={topic ?? ''}
                title={l.topicTitle}
                onChange={(event) => onSettings({ topic: event.target.value || undefined })}
                className="h-8 w-full min-w-0 cursor-pointer rounded-lg border border-line bg-surface px-1.5 text-[12px] text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25 pointer-coarse:h-11"
                data-chat-topic
              >
                <option value="">{l.topicAi}</option>
                {LQ_TOPIC_KEYS.map((key) => (
                  <option key={key} value={lqTag(key)}>
                    {keyPointName(lqTag(key), language)}
                  </option>
                ))}
              </select>
              <span className="text-ink-muted">{l.marks}</span>
              <div className="flex max-w-full flex-wrap gap-0.5 rounded-lg bg-surface-sunken p-0.5" data-chat-marks>
                <button type="button" className={seg(marks === undefined)} aria-pressed={marks === undefined} title={l.marksAnyTitle} onClick={() => onSettings({ marks: undefined })} data-chat-marks-option="any">
                  {l.marksAny}
                </button>
                {MARK_CHOICES.map((n) => (
                  <button key={n} type="button" className={numSeg(marks === n)} aria-pressed={marks === n} onClick={() => onSettings({ marks: n })} data-chat-marks-option={n}>
                    {n}
                  </button>
                ))}
              </div>
              <span className="text-ink-muted">{l.parts}</span>
              <div className="flex max-w-full flex-wrap gap-0.5 rounded-lg bg-surface-sunken p-0.5" data-chat-parts>
                <button type="button" className={seg(parts === undefined)} aria-pressed={parts === undefined} title={l.partsAnyTitle} onClick={() => onSettings({ parts: undefined })} data-chat-parts-option="any">
                  {l.marksAny}
                </button>
                {PART_CHOICES.map((n) => (
                  <button key={n} type="button" className={numSeg(parts === n)} aria-pressed={parts === n} onClick={() => onSettings({ parts: n })} data-chat-parts-option={n}>
                    {n}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <span className="text-ink-muted">{q.count}</span>
              <div className="flex w-max gap-0.5 rounded-lg bg-surface-sunken p-0.5">
                {CHAT_COUNTS.map((n) => (
                  <button key={n} type="button" className={seg(count === n)} aria-pressed={count === n} onClick={() => onSettings({ count: n as ChatCount })}>
                    {n}
                  </button>
                ))}
              </div>
              <span className="text-ink-muted">{q.level}</span>
              <div className="flex w-max gap-0.5 rounded-lg bg-surface-sunken p-0.5">
                {(['easier', 'same', 'harder'] as Level[]).map((lv) => (
                  <button key={lv} type="button" className={seg(level === lv)} aria-pressed={level === lv} onClick={() => onSettings({ level: lv })}>
                    {lv === 'easier' ? q.levelEasier : lv === 'harder' ? q.levelHarder : q.levelSame}
                  </button>
                ))}
              </div>
            </>
          )}
          <span className="text-ink-muted">{q.language}</span>
          <div className="flex w-max gap-0.5 rounded-lg bg-surface-sunken p-0.5">
            {(['en', 'zh', 'bilingual'] as LanguageMode[]).map((l) => (
              <button key={l} type="button" className={seg(language === l)} aria-pressed={language === l} onClick={() => onSettings({ language: l })}>
                {l === 'en' ? q.langEn : l === 'zh' ? q.langZh : q.langBoth}
              </button>
            ))}
          </div>
          <span />
          <span className="text-[11.5px] leading-snug text-ink-subtle">{kind === 'lq' ? l.lqNote : m.settingsNote}</span>
        </div>
      )}
    </div>
  );
}
