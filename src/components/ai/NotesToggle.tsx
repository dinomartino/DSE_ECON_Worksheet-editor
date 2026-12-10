'use client';

import { useMessages } from '@/i18n/language';
import { NOTES_SETTINGS, useNotesOffered } from '@/settings/grounding';
import { useSettings } from '@/settings/store';
import { AI_UI_MESSAGES } from './messages';

/**
 * "Use my notes · 使用我的筆記" (k-0812, u-3mwo): the teacher's switch for notes grounding in the
 * AI writing actions, beside the AI credits line where they act (the ✦ Write tab, Draft an LQ)
 * and under the account in Settings → AI. Shown only when `/ai/credits` offers grounding to this
 * account (`useNotesOffered`); otherwise nothing renders, never a dead switch. On by default,
 * kept on this device (`NOTES_SETTINGS`); off, those actions send no `grounding` at all.
 * `detail` adds the one-line explanation under the label (Settings has room; the inline one
 * keeps it in the tooltip).
 */
export function NotesToggle({ detail = false, className = '' }: { detail?: boolean; className?: string }) {
  const offered = useNotesOffered();
  const [{ useMyNotes: on }, update] = useSettings(NOTES_SETTINGS);
  return <NotesSwitch offered={offered} on={on} onChange={(next) => update({ useMyNotes: next })} detail={detail} className={className} />;
}

/** The switch itself, given whether it is offered and its state (`NotesToggle` wires both live). */
export function NotesSwitch({ offered, on, onChange, detail = false, className = '' }: { offered: boolean; on: boolean; onChange: (on: boolean) => void; detail?: boolean; className?: string }) {
  const m = useMessages(AI_UI_MESSAGES);
  if (!offered) return null;
  return (
    <label
      className={`inline-flex min-w-0 cursor-pointer select-none gap-2 pointer-coarse:min-h-11 ${detail ? 'items-start' : 'items-center'} ${className}`}
      title={detail ? undefined : m.useMyNotesTitle}
      data-notes-toggle={on ? 'on' : 'off'}
      data-print-hide
    >
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span
        aria-hidden
        className={`relative inline-flex h-4 w-7 ${detail ? 'mt-px pointer-coarse:mt-1' : ''} shrink-0 items-center rounded-full transition-colors duration-150 ease-out-soft peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface ${
          on ? 'bg-accent' : 'bg-line-strong'
        }`}
      >
        <span className={`absolute left-0.5 size-3 rounded-full bg-surface shadow-sm transition-transform duration-150 ease-out-soft ${on ? 'translate-x-3' : ''}`} />
      </span>
      <span className="min-w-0">
        <span className={`block whitespace-nowrap font-sans text-[12px] leading-4 ${on ? 'text-ink' : 'text-ink-muted'}`}>{m.useMyNotes}</span>
        {detail && <span className="mt-0.5 block text-xs text-ink-muted">{m.useMyNotesTitle}</span>}
      </span>
    </label>
  );
}
