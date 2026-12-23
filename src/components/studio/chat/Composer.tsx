'use client';

import { useId, useMemo, useState, type ReactNode } from 'react';
import { studioJob } from '@/ai/credits';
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
import { ComposerFrame } from './ComposerFrame';
import { LongReferenceBadge, ReferenceBadge } from '../ReferenceBadge';
import { CHAT_COUNTS, type Chat, type ChatCount, type ChatKind, type ChatSettings } from './chatTypes';
import { LONG_CHAT_MESSAGES } from './long.messages';
import { keyPointName } from './PickLine';
import { briefsOf, readLocally, recentOf } from './intent';

/** A suggestion that runs itself rather than sending its words. */
export interface ChatSuggestion {
  label: string;
  onPick: () => void;
}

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
 *
 * It fills the one composer frame (`ComposerFrame`, k-0876 step 2) that every door of the ✦ Write
 * chat and the full-screen Question studio show; questions a door attached fill the same frame
 * from `panel/AttachedComposer.tsx`. Suggestions carry what one click costs.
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
  planLine,
}: {
  chat: Chat;
  running: boolean;
  /** The draft the next message is about ("Ask about this"). */
  draft?: { id: string; no: number; /** The chip's and the empty box's own words (a DRQ, k-1058); absent = the draft's number. */ chip?: string; ask?: string };
  text: string;
  onText: (text: string) => void;
  onClearDraft: () => void;
  /** `asNew`: the teacher took the guessed chip away (k-0535): write new ones. `suggestion`: a clicked suggestion, which runs as it says (k-0876 decision 1a). */
  onSend: (text: string, opts?: { asNew?: boolean; suggestion?: boolean }) => void;
  onStop: () => void;
  onAddReference: () => void;
  onRemoveReference: (id: string) => void;
  onSettings: (patch: Partial<ChatSettings>) => void;
  /** Words sent as they are (`onSend`), or a follow-up that runs itself (the ✦ Write tab's by page number, k-0905). */
  suggestions: Array<string | ChatSuggestion>;
  /** An example shown as the placeholder (✎ Describe); a new `at` puts the caret in the box. */
  hint?: { text: string; at: number };
  /** ⚙ offers MC or LQ (k-0827: the editor's ✦ Write tab); absent = MC only (the full-screen studio). */
  kinds?: boolean;
  /**
   * The plan line on the credits row (k-0876 step 3: the ✦ Write tab reads first). Given, it
   * replaces the cost of a new request and the guessed-draft chip: the plan says what and how much.
   */
  planLine?: ReactNode;
}) {
  const m = useMessages(STUDIO_CHAT_MESSAGES);
  const q = useMessages(QUESTION_STUDIO_MESSAGES);
  const l = useMessages(LONG_CHAT_MESSAGES);
  const topicId = useId();
  const mine = chat.refs.filter((r) => r.who === 'you');
  // References of either kind, whatever ⚙ says (u-hojd); the full-screen studio never has LQ ones.
  const longRefs = chat.longRefs ?? [];
  const { count, level, language, marks, parts } = chat.settings;
  // k-0840: our LQ topic set in ⚙ (one this build knows); none = the AI picks it per request.
  const topic = topicOfCode(chat.settings.topic) ? chat.settings.topic : undefined;
  // ⚙ New questions (k-0876 step 4, decision 4a): Auto (no pin) reads MC or LQ from the words, the
  // section at the cursor and the references; MC or LQ pins it. Paper 1: MC only, no row.
  const pin: ChatKind | undefined = kinds ? chat.settings.kind : 'mc';
  const kind: ChatKind = pin === 'lq' ? 'lq' : 'mc';
  // One whole LQ (k-0827); a draft chip is about an MC draft, so the message goes as MC.
  const long = kind === 'lq' && !draft;
  // The rows for MC, for LQ, or (Auto) both.
  const mcRows = pin !== 'lq';
  const lqRows = kinds && pin !== 'mc';
  const levelWord = level === 'harder' ? q.levelHarder : level === 'easier' ? q.levelEasier : m.levelSameLong;
  const langWord = language === 'en' ? q.langEn : language === 'zh' ? q.langZh : q.langBoth;
  const refsSent = mine.length + longRefs.length;
  const canSend = !running && (text.trim().length > 0 || (refsSent > 0 && !draft));
  const sides = language === 'bilingual' ? 2 : 1;

  // What the words point at, read on the computer as they are typed (k-0535): shown before
  // anything is sent, so a wrong guess is taken away (✕) before it costs a credit.
  // The guess the teacher took away (its kind and drafts): hidden while the words still read so.
  const [offFor, setOffFor] = useState<string>();
  const guess = useMemo(() => {
    if (planLine !== undefined || draft || long || !text.trim() || chat.drafts.length === 0) return undefined;
    const read = readLocally(text, briefsOf(chat), { recent: recentOf(chat) });
    return read.sure && read.kind !== 'new' && read.kind !== 'unsure' && read.drafts.length ? read : undefined;
  }, [planLine, draft, long, text, chat]);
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
    ? (draft.ask ?? m.placeholderDraft(draft.no))
    : long
      ? refsSent > 0
        ? l.placeholderRef
        : (hint?.text ?? l.placeholder)
      : refsSent > 0
        ? m.placeholderRef(count)
        : hint
          ? hint.text
          : m.placeholder;
  const atLimit = text.length >= MAX_NOTE_CHARS;

  const send = () => {
    if (!canSend) return;
    onSend(text, guessOff ? { asNew: true } : undefined);
    setOffFor(undefined);
  };

  const hasChips = mine.length > 0 || longRefs.length > 0 || draft || shownGuess;
  const chips = hasChips ? (
    <>
      {mine.map((r) => (
        <ReferenceBadge key={r.source.id} source={r.source} language={language} onRemove={() => onRemoveReference(r.source.id)} removeLabel={m.removeReference(r.source.label)} />
      ))}
      {longRefs.map((r) => (
        <LongReferenceBadge key={r.example.id} example={r.example} language={language} onRemove={() => onRemoveReference(r.example.id)} removeLabel={m.removeReference(r.example.label)} />
      ))}
      {draft && (
        <span className="inline-flex items-center gap-1 rounded-md border border-line-strong bg-surface-sunken px-1.5 py-0.5 text-[11.5px] text-ink" data-draft-chip={draft.no}>
          ✦ {draft.chip ?? m.draftChip(draft.no)}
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
    </>
  ) : undefined;

  const panel = (
    <div className="grid grid-cols-[72px_1fr] items-center gap-x-3 gap-y-2">
      {kinds && (
        <>
          <span className="text-ink-muted">{l.type}</span>
          <div className="flex w-max gap-0.5 rounded-lg bg-surface-sunken p-0.5" data-chat-kind={pin ?? 'auto'}>
            {(['auto', 'mc', 'lq'] as const).map((k) => {
              const on = (pin ?? 'auto') === k;
              return (
                <button
                  key={k}
                  type="button"
                  className={seg(on)}
                  aria-pressed={on}
                  title={k === 'auto' ? l.typeAutoTitle : undefined}
                  onClick={() => onSettings({ kind: k === 'auto' ? undefined : k })}
                  data-chat-kind-option={k}
                >
                  {k === 'auto' ? l.typeAuto : k === 'mc' ? l.typeMc : l.typeLq}
                </button>
              );
            })}
          </div>
        </>
      )}
      {lqRows && (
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
      )}
      {mcRows && (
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
        {(['en', 'zh', 'bilingual'] as LanguageMode[]).map((lang) => (
          <button key={lang} type="button" className={seg(language === lang)} aria-pressed={language === lang} onClick={() => onSettings({ language: lang })}>
            {lang === 'en' ? q.langEn : lang === 'zh' ? q.langZh : q.langBoth}
          </button>
        ))}
      </div>
      <span />
      <span className="text-[11.5px] leading-snug text-ink-subtle">{kind === 'lq' ? l.lqNote : lqRows ? l.autoNote : m.settingsNote}</span>
    </div>
  );

  // A draft's follow-ups (Make draft 2 harder, Another like draft 2) are one new MC each.
  const oneMore = studioJob({ questions: 1, sides });
  return (
    <ComposerFrame
      // The paper chat's own composer (new questions, drafts), for the checks: since k-0876 step 3 no "＋ New" chip says so.
      attrs={{ 'data-paper-composer': '' }}
      suggestions={{ label: m.suggestionsLabel, attr: 'data-chat-suggestions', items: suggestions.map((s, i) => (typeof s === 'string' ? { id: `s${i + 1}`, label: s, job: oneMore, onPick: () => onSend(s, { suggestion: true }) } : { id: `s${i + 1}`, label: s.label, job: oneMore, onPick: s.onPick })) }}
      chips={chips}
      box={{
        text,
        onText,
        placeholder,
        label: m.message,
        maxLength: MAX_NOTE_CHARS,
        // The caret waits in the box after Ask about this, a new reference or ✎ Describe; not as the chat opens.
        focusKey: `${draft?.id ?? ''}|${refsSent}|${hint?.at ?? ''}`,
        notice: atLimit ? { text: m.tooLong(MAX_NOTE_CHARS.toLocaleString('en-US')), tone: 'danger', attr: 'data-chat-limit' } : undefined,
      }}
      send={{ onSend: send, can: canSend, label: m.send }}
      stop={{ running, onStop, label: m.stop }}
      reference={{ onAdd: onAddReference, label: m.addReference, title: m.addReferenceTitle }}
      settings={{
        title: m.settings,
        summary: long
          ? l.summary([...(topic ? [topicName(topic, sidesOf(language))] : []), marks ? l.summaryMarks(marks) : l.summaryAny, ...(parts ? [l.summaryParts(parts)] : [])].join(' · '), langWord)
          : lqRows
            ? l.summaryAuto(m.settingsSummary(count, levelWord, langWord))
            : m.settingsSummary(count, levelWord, langWord),
        panel,
      }}
      job={planLine !== undefined ? null : long ? lqDraftJob(sides) : studioJob({ questions: count, sides })}
      status={planLine}
    />
  );
}
