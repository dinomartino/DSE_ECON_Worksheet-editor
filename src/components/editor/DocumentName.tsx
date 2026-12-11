'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useWorksheetStore } from '@/store/worksheetStore';
import { worksheetTitle } from '@/storage';
import { useMessages } from '@/i18n/language';
import { SIDEBAR_MESSAGES } from './shell.messages';
import { isImeKeydown } from '@/components/ui/ime';
import { FittedName } from '@/components/ui/FittedName';
import { useLibraryNames } from './useLibraryNames';

/**
 * What a typed name does to the stored name — the whole decision, as a pure function.
 *
 * `undefined` means "store nothing", and it is the answer in two cases that are easy to
 * get wrong in a component and invisible once they are:
 *
 * - **Blank keeps the current name.** Emptying the box and clicking away is a slip far
 *   more often than a request for a document with no name, and the result would be a
 *   worksheet reading "Untitled" in a list of them. The start screen's dialog answers
 *   the same question by disabling its button; there is no button here, so declining to
 *   commit is what says no.
 * - **Unchanged text spends no undo entry**, so tabbing through the bar cannot push a
 *   rename that renamed nothing onto the history stack.
 */
export function renamedName(current: string, typed: string): string | undefined {
  const trimmed = typed.trim();
  if (!trimmed || trimmed === current) return undefined;
  return trimmed;
}

/**
 * The open document's name, renamed in place.
 *
 * The bar used to print the *app's* name where this sits. That is the one thing on
 * screen a teacher never needs told — they know which app they opened — while the
 * document's own name, which they do need (several worksheets differ only by title, and
 * the `.docx` downloads under it), appeared nowhere in the editor at all. Renaming
 * meant knowing to open Setup and find the Title field, or leaving for the file list.
 *
 * It renames **in place** rather than opening the start screen's dialog: a dialog for
 * one short string is a modal to dismiss, and the name is already the label being
 * pointed at. Click (or tap) reveals a field over the same box, so the text does not move;
 * it wraps, so the whole name shows there even on a phone (k-0762).
 *
 * It writes `worksheet.name`, **not** `worksheet.title`: what a document is called and
 * what heading it prints are different questions, and renaming a file for filing must
 * not stamp that name across the top of the paper. `name` is a plain string because a
 * file name is one — the bilingual pair belongs to `title`, which is the thing that
 * actually prints.
 */
export function DocumentName() {
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const updateWorksheet = useWorksheetStore((s) => s.updateWorksheet);
  const m = useMessages(SIDEBAR_MESSAGES);
  const others = useLibraryNames(worksheet.id);

  const name = worksheetTitle(worksheet);
  // The box opens on the stored name only. `worksheetTitle` may be showing a fallback —
  // the printed title, or "Untitled" — and neither is text the teacher typed *here*, so
  // neither should arrive pre-filled for them to edit.
  const authored = worksheet.name ?? '';

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing) fieldRef.current?.select();
  }, [editing]);

  // The field wraps, so it grows a line at a time: the whole name is always in view.
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    // Never past the window's right edge: on a phone the name sits after the mark, so a
    // fixed width would run off the screen.
    const left = field.getBoundingClientRect().left;
    field.style.maxWidth = `${Math.max(160, window.innerWidth - left - 16)}px`;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, [editing, draft]);

  const open = () => {
    setDraft(authored);
    setEditing(true);
  };

  /** Commit on blur and on Enter, discard on Escape — a text field's own conventions. */
  const commit = () => {
    const next = renamedName(authored, draft);
    if (next !== undefined) updateWorksheet({ name: next });
    setEditing(false);
  };

  return (
    /* `max-w` so a very long name cannot take the whole bar on a wide screen; `min-w-0`
       lets it give way when the bar is short. Then the name is shortened in the middle
       (k-0762): papers from one school share their start, so an end-cut "DBS S6 Econ…"
       left every one of them looking alike. */
    <span className="relative flex min-w-0 max-w-[60ch]">
      <button
        type="button"
        onClick={open}
        title={m.renameTitle(name)}
        className="min-w-0 truncate flex flex-col rounded-md px-1.5 py-1 text-left text-[13px] font-semibold leading-tight text-ink transition-colors duration-150 ease-out-soft hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        data-document-name
      >
        {/* The whole name, invisible and flat: it is what the bar sizes the button by, so
            the button takes all the room the bar can spare and no more. */}
        <span aria-hidden className="invisible h-0 overflow-hidden whitespace-pre">
          {name}
        </span>
        <FittedName
          text={name}
          others={others}
          titleWhenCut={false}
          className="block min-w-0 truncate"
        />
      </button>
      {editing && (
        /* Over the same box, so the text does not move, but wider and wrapping: a tap on
           a phone shows the whole name, ready to rename. */
        <textarea
          ref={fieldRef}
          value={draft}
          autoFocus
          rows={1}
          aria-label={m.documentName}
          placeholder={m.documentName}
          // A name is one line: a pasted line break becomes a space.
          onChange={(event) => setDraft(event.target.value.replace(/\s*[\r\n]+\s*/g, ' '))}
          onBlur={commit}
          onKeyDown={(event) => {
            if (isImeKeydown(event.nativeEvent)) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              commit();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              setEditing(false);
            }
            // The page's own shortcuts (Delete, ⌘Z) listen on `window` and all fire, so a
            // keystroke meant for this field must not also reach them.
            event.stopPropagation();
          }}
          className="absolute left-0 top-0 z-50 block w-[min(32rem,calc(100vw-2rem))] resize-none overflow-hidden rounded-md border border-accent bg-surface px-1.5 py-1 text-[13px] font-semibold leading-tight text-ink shadow-lg outline-none ring-2 ring-accent/25 placeholder:font-normal placeholder:text-ink-subtle"
        />
      )}
    </span>
  );
}
