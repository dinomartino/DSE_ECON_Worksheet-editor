'use client';

import { useMessages } from '@/i18n/language';
import { NOTES_SETTINGS, useNotesOffered } from '@/settings/grounding';
import { useSettings } from '@/settings/store';
import { AI_UI_MESSAGES } from './messages';

/**
 * "Use my notes · 使用我的筆記" (k-0812; u-3mwo, u-c6fd, u-swv3): the teacher's switch for notes
 * grounding: the AI writing actions and the notes hints of Check syllabus coverage and ✦ Tag
 * topics. It sits where the teacher sends: beside Draft / Send in the ✦ Write tab's message box
 * and beside Draft in Draft an LQ (one stored value, `NOTES_SETTINGS`, so both are the same
 * switch; Settings has none, u-swv3). Shown only when `/ai/credits` offers grounding to this
 * account (`useNotesOffered`); otherwise nothing renders, never a dead switch. On by default,
 * kept on this device; off, nothing sends `grounding` or asks `/ai/ground`. 44 px tall on touch.
 */
export function NotesToggle({ className = '' }: { className?: string }) {
  const offered = useNotesOffered();
  const [{ useMyNotes: on }, update] = useSettings(NOTES_SETTINGS);
  return <NotesSwitch offered={offered} on={on} onChange={(next) => update({ useMyNotes: next })} className={className} />;
}

/** The switch itself, given whether it is offered and its state (`NotesToggle` wires both live). */
export function NotesSwitch({ offered, on, onChange, className = '' }: { offered: boolean; on: boolean; onChange: (on: boolean) => void; className?: string }) {
  const m = useMessages(AI_UI_MESSAGES);
  if (!offered) return null;
  return (
    <label
      className={`inline-flex min-w-0 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-md px-1 hover:bg-surface-hover pointer-coarse:min-h-11 ${className}`}
      title={m.useMyNotesTitle}
      data-notes-toggle={on ? 'on' : 'off'}
      data-print-hide
    >
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span
        aria-hidden
        className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors duration-150 ease-out-soft peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface ${
          on ? 'bg-accent' : 'bg-line-strong'
        }`}
      >
        <span className={`absolute left-0.5 size-3 rounded-full bg-surface shadow-sm transition-transform duration-150 ease-out-soft ${on ? 'translate-x-3' : ''}`} />
      </span>
      <span className={`whitespace-nowrap font-sans text-[12px] leading-4 ${on ? 'text-ink' : 'text-ink-muted'}`}>{m.useMyNotes}</span>
    </label>
  );
}
