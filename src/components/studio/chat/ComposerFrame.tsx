'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { creditsFor, roundCredits, type CreditJob } from '@/ai/credits';
import { AiStatusChip } from '@/components/ai/AiStatusChip';
import { CreditEstimate } from '@/components/ai/CreditEstimate';
import { AI_UI_MESSAGES } from '@/components/ai/messages';
import { NotesToggle } from '@/components/ai/NotesToggle';
import { SlidersIcon } from '@/components/ui/icons';
import { isImeKeydown } from '@/components/ui/ime';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { useAiStatus } from '@/settings/aiSettings';
import { useMentorAccount } from '@/settings/mentorAccount';
import { formatCredits } from '@/components/settings/sections/aiSection/MentorAccountCard';
import { STUDIO_CHAT_MESSAGES } from './chat.messages';
import { useDismiss } from '../dismiss';

/** The box grows with its text up to this, then scrolls: at most 16rem, and never more than a third of what is visible. */
export const boxCap = (): number => {
  const seen = typeof window === 'undefined' ? 800 : (window.visualViewport?.height ?? window.innerHeight);
  return Math.max(64, Math.min(256, Math.round(seen / 3)));
};

/**
 * One request the chat offers above the box (k-0876 step 2, DESIGN.md § 1): what it does and what
 * it costs, sent with one click. `id` is its `data-quick` name.
 */
export interface Suggestion {
  id: string;
  label: string;
  title?: string;
  /** What one click spends; its rounded credits show beside the words (Mentor credits only). */
  job?: CreditJob | null;
  onPick: () => void;
  disabled?: boolean;
  /** The one a door opened the chat for (⌘K's New explanation): ringed. */
  armed?: boolean;
}

/** Credits a job would use, rounded, when AI goes through the Mentor account; null otherwise. */
export function useCreditsAbout(job: CreditJob | null | undefined): number | null {
  const status = useAiStatus();
  const mentor = useMentorAccount();
  if (!job || status.provider !== 'mentor' || mentor.kind !== 'signedIn' || !mentor.account) return null;
  const raw = creditsFor(job, mentor.account);
  return raw === null ? null : roundCredits(raw);
}

function SuggestionButton({ s }: { s: Suggestion }) {
  const c = useMessages(STUDIO_CHAT_MESSAGES);
  const a = useMessages(AI_UI_MESSAGES);
  const lang = useUiLanguage();
  const credits = useCreditsAbout(s.job);
  const cost = credits === null ? undefined : formatCredits(credits, lang);
  return (
    <button
      type="button"
      className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border bg-surface px-2.5 py-0.5 text-[12px] text-ink-muted hover:border-accent/50 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:px-3 ${
        s.armed ? 'border-accent text-ink ring-2 ring-accent/40' : 'border-line'
      }`}
      disabled={s.disabled}
      onClick={s.onPick}
      title={[s.title, cost === undefined ? undefined : a.creditsAbout(cost, credits === 1)].filter(Boolean).join(' · ') || undefined}
      data-quick={s.id}
      {...(s.armed ? { 'data-quick-armed': '' } : {})}
    >
      <span>{s.label}</span>
      {cost !== undefined && (
        <span className="tabular-nums text-ink-subtle" data-quick-cost={credits ?? undefined}>
          {c.suggestionCost(cost)}
        </span>
      )}
    </button>
  );
}

/**
 * The ✦ Write chat's one composer (k-0876 step 2, DESIGN.md § 1, decision 8a): every door and the
 * full-screen Question studio show this same frame, whatever is attached. Top to bottom:
 * suggestions with their costs, the context chips (what is attached, references), the box,
 * ＋ Reference · ⚙ · Notes · Send (Stop while the AI works), and the credits row. What it is
 * about only changes what fills it (`chat/Composer.tsx` for the paper's chat and the studio,
 * `panel/AttachedComposer.tsx` for questions attached by a door), never its layout.
 *
 * Enter sends, Shift+Enter is a new line. The box grows with its text, then scrolls. ⚙ opens a
 * panel above the box that closes on a press outside, Esc or focus leaving it.
 */
export function ComposerFrame({
  attrs,
  suggestions,
  chips,
  chipsAttrs,
  inBox,
  box,
  send,
  stop,
  reference,
  settings,
  notes = true,
  job,
  status,
}: {
  /** Data attributes on the frame (which composer it is, for the browser checks). */
  attrs?: Record<string, string>;
  /** `attr` names the row for the checks (`data-quick-actions`, `data-chat-suggestions`). */
  suggestions?: { label: string; items: Suggestion[]; attr: string };
  /** What is attached and the references, as chips above the box. */
  chips?: ReactNode;
  chipsAttrs?: Record<string, string>;
  /** A line inside the box, above the text (Change the focus: what should it test?). */
  inBox?: ReactNode;
  box: {
    text: string;
    onText: (text: string) => void;
    placeholder: string;
    label: string;
    maxLength: number;
    disabled?: boolean;
    /** Esc in the box: true when it was used. */
    onEscape?: () => boolean;
    /** A change puts the caret in the box; `onMount` too as it opens. */
    focusKey?: string;
    focusOnMount?: boolean;
    /** A line under the text (too long, too short), read out. */
    notice?: { text: string; tone: 'danger' | 'warn'; attr: string };
  };
  send: { onSend: () => void; can: boolean; label: string };
  stop: { running: boolean; onStop: () => void; label: string };
  reference?: { onAdd: () => void; label: string; title: string; disabled?: boolean; attrs?: Record<string, string> };
  settings?: { summary: ReactNode; title: string; panel: ReactNode; attrs?: Record<string, string> };
  /** "Use my notes" beside Send (k-0812, k-0819); nothing when Mentor offers no notes. */
  notes?: boolean;
  /** What Send would spend, on the credits row. */
  job: CreditJob | null;
  /** More words on the credits row, after the cost. */
  status?: ReactNode;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const settingsPop = useRef<HTMLDivElement>(null);
  useDismiss(settingsOpen && settings !== undefined, () => setSettingsOpen(false), [settingsPop, settingsButton], settingsButton);
  const noticeId = useId();

  // The caret goes to the box when what it is about changes (a door, a reference, ✎ Describe).
  const mounted = useRef(false);
  useEffect(() => {
    if (box.focusKey === undefined) return;
    if (mounted.current || box.focusOnMount) ref.current?.focus({ preventScroll: !mounted.current });
    mounted.current = true;
  }, [box.focusKey, box.focusOnMount]);

  // Grow with the text, then scroll; again when the visible height changes.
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
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    const full = el.scrollHeight;
    el.style.height = `${Math.min(full, cap)}px`;
    el.style.overflowY = full > cap ? 'auto' : 'hidden';
  }, [box.text, cap, box.placeholder]);

  const offered = suggestions?.items ?? [];
  const tool = 'inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-[12px] text-ink-muted hover:bg-surface-hover hover:text-ink disabled:opacity-50 pointer-coarse:min-h-11';
  return (
    <div className="relative shrink-0 border-t border-line bg-surface px-3 pb-3 pt-2.5" data-chat-composer {...attrs}>
      {suggestions && offered.length > 0 && !stop.running && (
        <div role="group" aria-label={suggestions.label} className="mb-2 flex flex-wrap gap-1.5" {...{ [suggestions.attr]: '' }}>
          {offered.map((s) => (
            <SuggestionButton key={s.id} s={s} />
          ))}
        </div>
      )}
      {chips && (
        <div className="mb-1.5 flex min-w-0 flex-wrap items-center gap-1.5" {...chipsAttrs}>
          {chips}
        </div>
      )}
      <div className="rounded-xl border border-line-strong bg-surface px-2.5 pb-1.5 pt-2 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25">
        {inBox}
        <textarea
          ref={ref}
          value={box.text}
          rows={2}
          maxLength={box.maxLength}
          aria-label={box.label}
          aria-describedby={box.notice ? noticeId : undefined}
          placeholder={box.placeholder}
          disabled={box.disabled}
          onChange={(event) => box.onText(event.target.value)}
          onKeyDown={(event) => {
            if (isImeKeydown(event.nativeEvent)) return;
            if (event.key === 'Escape' && box.onEscape?.()) {
              event.preventDefault();
              return;
            }
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              if (send.can) send.onSend();
            }
          }}
          // 16 px below 640: a browser zooms into any smaller field it focuses.
          className="block min-h-[40px] w-full resize-none overflow-y-hidden overscroll-contain bg-transparent text-[16px] leading-relaxed text-ink outline-none placeholder:text-ink-subtle sm:text-[13px]"
          data-chat-input
        />
        {box.notice && (
          <p id={noticeId} role="status" className={`mt-1 text-[12px] leading-snug ${box.notice.tone === 'danger' ? 'text-danger' : 'text-warn-ink'}`} {...{ [box.notice.attr]: '' }}>
            {box.notice.text}
          </p>
        )}
        <div className="mt-1 flex items-center gap-1">
          {reference && (
            <button type="button" title={reference.title} onClick={reference.onAdd} disabled={reference.disabled || stop.running} className={tool} data-add-reference {...reference.attrs}>
              ＋ {reference.label}
            </button>
          )}
          {settings && (
            <button
              ref={settingsButton}
              type="button"
              title={settings.title}
              aria-expanded={settingsOpen}
              aria-haspopup="dialog"
              onClick={() => setSettingsOpen((v) => !v)}
              // Below 640 px the summary shortens with "…" on one line; from 640 px it shows whole, wrapping.
              className="inline-flex min-w-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-left text-[12px] leading-snug text-ink-muted hover:bg-surface-hover hover:text-ink pointer-coarse:min-h-11"
              data-chat-settings
              {...settings.attrs}
            >
              <SlidersIcon size={14} className="shrink-0" />{' '}
              {/* keep-all: a 中文 word (相同程度) never splits when the summary wraps. */}
              <span className="min-w-0 truncate sm:overflow-visible sm:whitespace-normal sm:break-keep" data-chat-settings-summary>
                {settings.summary}
              </span>
            </button>
          )}
          <span className="flex-1" />
          {notes && <NotesToggle className="mr-1" />}
          {stop.running ? (
            <button type="button" onClick={stop.onStop} aria-label={stop.label} title={stop.label} className="h-8 w-8 shrink-0 cursor-pointer rounded-lg bg-danger text-[13px] text-white hover:opacity-90 pointer-coarse:h-11 pointer-coarse:w-11" data-chat-stop>
              ■
            </button>
          ) : (
            <button
              type="button"
              onClick={() => send.can && send.onSend()}
              disabled={!send.can}
              aria-label={send.label}
              title={send.label}
              className="h-8 w-8 shrink-0 cursor-pointer rounded-lg bg-cta text-[15px] text-on-cta hover:bg-cta-hover disabled:cursor-not-allowed disabled:opacity-40 pointer-coarse:h-11 pointer-coarse:w-11"
              data-chat-send
            >
              ↑
            </button>
          )}
        </div>
      </div>
      {/* What the AI is and what it has left, beside what this request costs (k-0524). */}
      {!stop.running && (
        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" data-chat-ai-status>
          <AiStatusChip />
          <CreditEstimate job={job} showLeft={false} className="!inline" />
          {status}
        </div>
      )}
      {settingsOpen && settings && (
        <div
          ref={settingsPop}
          role="dialog"
          aria-label={settings.title}
          className="absolute bottom-[calc(100%-6px)] left-3 z-20 w-[min(360px,calc(100%-24px))] rounded-xl border border-line bg-surface p-3 text-[12px] shadow-lg"
          data-chat-settings-pop
        >
          {settings.panel}
        </div>
      )}
    </div>
  );
}
