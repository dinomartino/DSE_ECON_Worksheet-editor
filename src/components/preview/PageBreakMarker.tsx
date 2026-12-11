"use client";

import { CloseIcon, PageBreakIcon } from "@/components/ui/icons";
import { useMessages } from "@/i18n/language";
import { PREVIEW_MESSAGES } from "./messages";

/**
 * The gap between two sheets, in sheet pixels: the stack's `gap-6`. The marker fills it
 * exactly, so its dashed line sits where the page edge is.
 */
export const SHEET_GAP_PX = 24;

/** The smallest tap target on a touch screen, in screen pixels (Apple's 44 pt). */
export const MARKER_TAP_PX = 44;

/**
 * The most the chip is scaled back up. A fitted page on the smallest iPhone in use (375 px wide,
 * beside the add rail and the two panel strips, `editor/columns.ts`) is ~0.25 and needs 4; the
 * column rules keep the page from fitting smaller than that from 375 px up (pinned by
 * `columns.test.ts`). The cap stays because an unbounded counter-scale drew the chip across the
 * whole UI when a Split View column could fit the sheet to a few per cent (before u-tctp).
 */
export const MAX_COUNTER_SCALE = 4.5;

/**
 * How much on-page editing chrome is scaled back up so it keeps its screen size at the
 * stack's zoom `scale` (capped by `MAX_COUNTER_SCALE`). The sheet stack also publishes it as
 * the CSS variable `--sheet-counter`, for chrome sized in CSS (a header field's touch ✕).
 */
export function counterScale(scale: number): number {
  return scale > 0 && scale !== 1 ? Math.min(1 / scale, MAX_COUNTER_SCALE) : 1;
}

/**
 * The visible mark of a page break the teacher inserted (k-0818, u-1vqe).
 *
 * A manual page break is a `pageBreak` layout element. It takes no room on the page: the
 * paginator starts a new sheet at it (`PackItem.forceBreak`) and records which sheet it
 * opened (`openedBy`). Drawn as nothing, a break was impossible to find again after a few
 * edits, and the only way to remove it was Undo. So each sheet a break opened carries this
 * marker in the gap above it: a dashed line across the page edge with a "Page break" chip.
 *
 * - Clicking (or tapping) the chip selects the break, the way clicking any layout element
 *   does, so Delete/Backspace removes it through the page's existing layout-delete key and
 *   Undo brings it back.
 * - The × removes it in one step.
 *
 * Editing chrome only: rendered by the page while it can be edited (never in Print preview,
 * a read-only paper, the paginator's measuring copy or a print job), outside the `.paper`
 * box so it can never change what the sheet measures, and `data-print-hide` on top. It is
 * not in the IR, so the `.docx`, PDF and Copy for Word never see it.
 *
 * Not drawn for the automatic breaks (a full sheet) or a question's own *Start on a new page*
 * (`startsSheet`): neither is an element a teacher can delete, and `openedBy` names only
 * the manual ones.
 *
 * `scale` is the stack's zoom. The chip is counter-scaled so it keeps its size, and its
 * 44 px tap targets, down to a zoom of 1 / `MAX_COUNTER_SCALE`; the stack's transform would
 * otherwise shrink them with the paper (a fitted iPad page is ~0.8, an iPhone ~0.26).
 */
export function PageBreakMarker({
  breakId,
  selected,
  scale,
  onSelect,
  onRemove,
}: {
  breakId: string;
  selected: boolean;
  scale: number;
  onSelect: () => void;
  onRemove: () => void;
}) {
  const m = useMessages(PREVIEW_MESSAGES);
  const counter = counterScale(scale);
  return (
    <div
      data-print-hide
      data-page-break-marker={breakId}
      data-selected={selected ? "" : undefined}
      // In the gap above the sheet, centred on the page edge; only the chip takes the pointer.
      className="pointer-events-none absolute inset-x-0 bottom-full z-20 flex items-center justify-center"
      style={{ height: SHEET_GAP_PX }}
    >
      <span
        aria-hidden
        // Stops short of the right corner, where the sheet before prints its "n / N" page count.
        className={`absolute left-0 right-12 top-1/2 -translate-y-1/2 border-t-2 border-dashed transition-colors duration-150 ease-out-soft ${
          selected ? "border-accent" : "border-[#b9b2aa]"
        }`}
      />
      <span
        className="pointer-events-auto relative flex items-center"
        style={counter === 1 ? undefined : { transform: `scale(${counter})` }}
      >
        <button
          type="button"
          data-page-break-select
          aria-pressed={selected}
          aria-label={m.pageBreakSelect}
          title={m.pageBreakSelect}
          onClick={(event) => {
            event.stopPropagation();
            onSelect();
          }}
          // A 44 px tall target around the visible chip; the chip itself stays slim.
          className="group flex cursor-pointer items-center rounded-full focus-visible:outline-none"
          style={{ minHeight: MARKER_TAP_PX }}
        >
          <span
            className={`flex h-[26px] items-center gap-1.5 whitespace-nowrap rounded-full border pl-2.5 pr-8 font-sans text-[12px] font-medium leading-none shadow-sm transition-colors duration-150 ease-out-soft group-focus-visible:ring-2 group-focus-visible:ring-accent ${
              selected
                ? "border-accent bg-accent-soft text-accent"
                : "border-[#cfc9c2] bg-surface-raised text-ink-muted group-hover:border-[#a9a29a] group-hover:text-ink"
            }`}
          >
            <PageBreakIcon size={14} />
            {m.pageBreakMarker}
          </span>
        </button>
        <button
          type="button"
          data-page-break-remove
          aria-label={m.pageBreakRemove}
          title={m.pageBreakRemove}
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
          // Sits over the chip's right end; the button is the full 44 × 44 target.
          className="group/x absolute right-[-9px] top-1/2 flex -translate-y-1/2 cursor-pointer items-center justify-center rounded-full focus-visible:outline-none"
          style={{ width: MARKER_TAP_PX, height: MARKER_TAP_PX }}
        >
          <span
            className={`flex h-[20px] w-[20px] items-center justify-center rounded-full transition-colors duration-150 ease-out-soft group-hover/x:bg-[#e8e3dd] group-hover/x:text-ink group-focus-visible/x:ring-2 group-focus-visible/x:ring-accent ${
              selected ? "text-accent" : "text-ink-muted"
            }`}
          >
            <CloseIcon size={12} />
          </span>
        </button>
      </span>
    </div>
  );
}
