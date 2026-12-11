'use client';

import type { ReactNode } from 'react';
import { biTextExcerpt, blocksExcerpt } from '@/model/excerpt';
import type { BiText, ContentBlock, LanguageMode } from '@/model/types';
import { useMessages } from '@/i18n/language';
import { useWorksheetStore } from '@/store/worksheetStore';
import { PANEL_ROWS_MESSAGES } from './panelRows.messages';

/**
 * The compact rows the slimmed panels are built from.
 *
 * The sidebar no longer mirrors printed text as editable fields — the page is the one
 * place words are typed (§ the paper owns the words). What remains of a paragraph in
 * the panel is an *address*: a one-line excerpt naming the block so it can be
 * reordered, deleted, and scrolled to, never retyped here.
 */

/**
 * Scroll the page to the element rendering this edit-target key.
 *
 * The page marks its text with `data-page-target` (§ TextNodeView); a row that names
 * one can take the teacher there. Centred, because the sheet is much taller than the
 * sidebar and "nearest" routinely leaves the target under the toolbar.
 */
export function scrollPageTo(targetKey: string): void {
  const shown = document.querySelector(`#print-root [data-page-target="${CSS.escape(targetKey)}"]`);
  if (shown) {
    shown.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  // Not on the page: an empty answer or marking point, drawn only while engaged (u-mezw).
  // The page draws it, scrolls to it and opens it to type in.
  useWorksheetStore.getState().requestFieldReveal(targetKey);
}

/**
 * Scroll the page to a teacher-only field (an answer's text, k-0638), first turning the
 * Student view to Teacher where the answers do not print: the page is where the answer is
 * typed, as the question's own words are. The Marking scheme view prints them already.
 */
export function revealTeacherField(targetKey: string): void {
  const store = useWorksheetStore.getState();
  if (store.documentView !== 'answerKey' && store.mode.version !== 'teacher') {
    store.setMode({ version: 'teacher' });
    // Once the Teacher copy has rendered and laid out.
    requestAnimationFrame(() => requestAnimationFrame(() => scrollPageTo(targetKey)));
    return;
  }
  scrollPageTo(targetKey);
}

/** One line of a bilingual value in the document's language (`mode.language`), else the other side. */
export function biExcerpt(value: BiText | undefined, language: LanguageMode = 'en'): string {
  return biTextExcerpt(value, language);
}

/** The first paragraph's text in the document's language, for naming a collapsed card or a block row. */
export function excerptOfBlocks(blocks: ContentBlock[], language: LanguageMode = 'en'): string {
  return blocksExcerpt(blocks, language);
}

/**
 * A grid-sized number input for the mark scheme rows: `NumberField`'s semantics —
 * clearable means the caller handles `undefined`, an emptied box elsewhere stays 0 —
 * at a width that fits two per 400px row beside a letter and an excerpt. The name
 * rides as `aria-label`/`title` because the column header above names the column.
 */
export function MiniNumber({
  label,
  value,
  onChange,
  placeholder,
  min = 0,
}: {
  label: string;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  placeholder?: string;
  min?: number;
}) {
  return (
    <input
      type="number"
      min={min}
      value={value ?? ''}
      placeholder={placeholder}
      aria-label={label}
      title={label}
      className="h-7 w-12 shrink-0 rounded-md border border-line bg-surface px-1.5 text-right text-xs tabular-nums text-ink outline-none transition-colors placeholder:text-[10px] placeholder:text-ink-subtle focus:border-accent focus:ring-2 focus:ring-accent/25"
      onChange={(event) => {
        if (event.target.value.trim() === '') {
          onChange(undefined);
          return;
        }
        onChange(Math.max(min, Number(event.target.value) || 0));
      }}
    />
  );
}

/**
 * A row standing in for text that is typed on the page: an address, not a field.
 *
 * The marker-and-excerpt region is a button that **scrolls the page to the text it
 * names** (the reverse of the page's scroll-into-panel), so the row answers "where is
 * this?" with the page itself. `actions` dock behind the caller's hover-reveal —
 * reorder and delete arrive exactly as the old field rows did.
 */
export function ExcerptRow({
  marker,
  text,
  emptyHint,
  targetKey,
  actions,
  badge,
  teacherOnly,
}: {
  /** Short leading glyph or label: `¶`, `A.`, `(1)` … */
  marker?: ReactNode;
  text: string;
  /**
   * Shown when the excerpt is empty, so a blank block still has a visible row. A bare
   * "Empty": the group header above already says the text is typed on the page, and an
   * empty stem, parts and options would otherwise repeat that sentence down the panel.
   */
  emptyHint?: string;
  /** `data-edit-target` key, so the page's selection can scroll this row into view. */
  targetKey?: string;
  actions?: ReactNode;
  /** A state that must show without hover, e.g. "Pinned"; beside the text. */
  badge?: ReactNode;
  /** Teacher-only text (an answer's): the click shows the Teacher copy first (`revealTeacherField`). */
  teacherOnly?: boolean;
}) {
  const m = useMessages(PANEL_ROWS_MESSAGES);
  const body = (
    <>
      {marker !== undefined && (
        <span className="w-5 shrink-0 text-center text-[11px] font-medium tabular-nums text-ink-subtle">
          {marker}
        </span>
      )}
      {text ? (
        <span className="min-w-0 flex-1 truncate text-xs text-ink-muted">{text}</span>
      ) : (
        <span className="min-w-0 flex-1 truncate text-xs italic text-ink-subtle">
          {emptyHint ?? m.empty}
        </span>
      )}
    </>
  );

  return (
    <div
      data-edit-target={targetKey}
      className="group/row flex min-h-7 items-center gap-1.5 rounded-md border border-transparent px-1 py-0.5 transition-colors duration-150 ease-out-soft hover:border-line hover:bg-surface-sunken"
    >
      {targetKey ? (
        <button
          type="button"
          title={m.showOnPage}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          onClick={() => (teacherOnly ? revealTeacherField(targetKey) : scrollPageTo(targetKey))}
        >
          {body}
        </button>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-1.5">{body}</span>
      )}
      {badge}
      {actions && (
        <span className="flex shrink-0 items-center opacity-0 transition-opacity duration-150 ease-out-soft focus-within:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100">
          {actions}
        </span>
      )}
    </div>
  );
}
