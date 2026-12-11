'use client';

import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';

/**
 * Where a question's top labels sit (k-0847, u-j63x): the "AI-made · not checked" label
 * (`AiMadeChip`) and the "✦ n diagrams to review" mark (`MakeReviewMark`). They used to sit on the
 * box's top corners (`-top-3`) and reach into its first line; now they sit **outside** the box,
 * just above its top edge, along the top at the right (the mark, then the label at the corner),
 * while the ✦ AI chip stays outside the box's upper-right corner (k-0838).
 *
 * Above a question there is always at least one blank line (`render/questionGap.ts`: one line is
 * the floor between questions, and above the first one on a sheet is the page margin), and the
 * labels are drawn small enough to sit in it. A paper set in a small font or a header reaching
 * down could still leave less: `useTopMarkRoom` measures the free room above the label, to the
 * nearest text, and the label shrinks to fit it (`--top-fit`), leaving the page below half size
 * (the question panel still says AI-made, the ✦ AI menu still lists the diagrams to review). Its
 * hit area takes the rest of that room upwards (`--top-up`) and never reaches into the box.
 *
 * Positioned inside the box (a row at `bottom-full`, `QuestionTopMarks`), so it moves with it, and
 * inside the sheet: the room above a box is a gap or the page's top margin, which the sheet's
 * clip does not cut.
 */

/** Layout px between the label and the box's top edge (its `mb-[2px]`). */
export const TOP_MARK_CLEAR = 2;

/** Layout px kept between the label (and its hit area) and the text above. */
const TEXT_CLEAR = 1;

/** The label's height at full size, layout px (the page's zoom scales it with the text). */
export const TOP_MARK_HEIGHT = 12;

/** Below this the words would not read: the label leaves the page. */
export const TOP_MARK_MIN_FIT = 0.6;

/** How the label fits the room above the box: its scale (≤ 1) and the room left above it, layout px. */
export type TopRoom = { fit: number; up: number };

/**
 * What the room (layout px) between the box's top and the nearest text above leaves the label:
 * `whole` (across the box's width) sets its size, so both labels of a question get one; `own`
 * (over the label's own span and its hit area's reach) how far its hit area may go up.
 */
export function fitRoom(whole: number, height: number = TOP_MARK_HEIGHT, own: number = whole): TopRoom {
  const usable = whole - TOP_MARK_CLEAR - TEXT_CLEAR;
  const fit = usable >= height ? 1 : Math.max(0, Math.floor((usable / height) * 100) / 100);
  return { fit, up: Math.max(0, Math.max(own, whole) - TOP_MARK_CLEAR - TEXT_CLEAR - height * fit) };
}

/**
 * The free room above `box`, in layout px: from the box's top edge up to the lowest text above it
 * (the question above, a heading, the header) or the sheet's top edge, across its whole width
 * (`whole`) and over `span` (screen px, `own`). Text in the box itself and screen-only chrome do
 * not count. Measured on screen and divided by the page's zoom, so the answer does not change
 * with the zoom. Null off a sheet on screen (the paginator's unseen measuring copy draws the
 * labels too, and has nothing to fit).
 */
export function roomAbove(box: HTMLElement, span: { left: number; right: number }): { whole: number; own: number } | null {
  if (!box.closest('[data-page-index]')) return null;
  const sheet = box.closest<HTMLElement>('.paper');
  if (!sheet || !box.offsetHeight) return null;
  const b = box.getBoundingClientRect();
  const scale = b.height / box.offsetHeight;
  if (!scale) return null;
  const top = sheet.getBoundingClientRect().top;
  let whole = top;
  let own = top;
  const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    // Text after the box in the document is below it (or beside it): only what comes before counts.
    if (box.contains(node)) break;
    if (!node.textContent?.trim()) continue;
    if (node.parentElement?.closest('[data-print-hide]')) continue;
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) {
      if (r.width < 0.5 || r.height < 0.5 || r.top >= b.top) continue;
      if (r.right > b.left && r.left < b.right && r.bottom > whole) whole = r.bottom;
      if (r.right > span.left && r.left < span.right && r.bottom > own) own = r.bottom;
    }
  }
  return { whole: Math.max(0, (b.top - whole) / scale), own: Math.max(0, (b.top - own) / scale) };
}

/**
 * Fits a top label to the room above its question's box, measured before
 * paint and again whenever the box or anything above it changes size. `active` false (nothing
 * drawn) measures nothing.
 */
export function useTopMarkRoom(ref: RefObject<HTMLElement | null>, active = true, height: number = TOP_MARK_HEIGHT): TopRoom | null {
  const [room, setRoom] = useState<TopRoom | null>(null);
  useLayoutEffect(() => {
    const mark = ref.current;
    const box = mark?.closest<HTMLElement>('[data-question-id]');
    if (!active || !mark || !box) return;
    const measure = () => {
      // The label's span and its hit area's reach (screen px): 4 px right, and left 4 px or as far
      // as a 44 px touch target needs (`TOP_MARK_REACH_LEFT`), whichever is more.
      const m = mark.getBoundingClientRect();
      const free = roomAbove(box, { left: m.left - Math.max(4, 44 - m.width), right: m.right + 4 });
      if (free === null) return;
      const next = fitRoom(free.whole, height, free.own);
      setRoom((prev) => (prev && prev.fit === next.fit && Math.abs(prev.up - next.up) < 0.5 ? prev : next));
    };
    measure();
    // The box grows as it is typed in; its column when anything above it does (which moves it).
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (box.parentElement) observer.observe(box.parentElement);
    return () => observer.disconnect();
  }, [ref, active, height]);
  return room;
}

/** The label's custom properties for a measured room (none before it is measured: full size). */
export function topMarkStyle(room: TopRoom | null): CSSProperties | undefined {
  return room ? { ['--top-fit' as string]: String(room.fit), ['--top-up' as string]: `${room.up}px` } : undefined;
}

/** Shown, or left to the panel and the ✦ AI menu because the room is too small to read it. */
export const topMarkShown = (room: TopRoom | null): boolean => !room || room.fit >= TOP_MARK_MIN_FIT;

/**
 * The row the labels sit in (`QuestionTopMarks`): outside the box, `TOP_MARK_CLEAR` above its top
 * edge, at its right (the review mark, then the AI-made label at the corner), so nothing is drawn
 * above the question number at the left, where a finger on the number would be drawn to a button.
 * Absolute, so it takes no room; it lets the pointer through between the labels.
 */
export const TOP_MARK_ROW_CLASS = 'pointer-events-none absolute bottom-full right-1 z-20 mb-[2px] flex items-end gap-2';

/**
 * One label: `TOP_MARK_HEIGHT` tall at full size and scaled by `--top-fit`. The hit area
 * (`::before`) reaches 4 px left and right and down to the box's edge, never into it; up into the
 * free room above (`--top-up`), at most 4 px for a mouse, and on touch as far as a 44 px target
 * needs (counter-scaled with the page's zoom, `--sheet-counter`).
 */
export const TOP_MARK_CLASS = [
  'pointer-events-auto relative inline-flex select-none items-center whitespace-nowrap font-semibold leading-none',
  'h-[calc(12px*var(--top-fit,1))] gap-[calc(3px*var(--top-fit,1))] rounded-[calc(3px*var(--top-fit,1))] px-[calc(5px*var(--top-fit,1))] text-[calc(9px*var(--top-fit,1))]',
  '[&>svg]:size-[calc(8px*var(--top-fit,1))] [&>svg]:shrink-0',
  "before:absolute before:content-[''] before:-left-1 before:-right-1 before:bottom-[-2px] before:top-[calc(-1*min(var(--top-up,0px),4px))]",
  'pointer-coarse:before:top-[calc(-1*min(var(--top-up,0px),max(0px,44px*var(--sheet-counter,1)-100%-2px)))]',
].join(' ');

/**
 * The review mark's touch target is 44 px wide on screen at any zoom: it reaches left (the free
 * end of the row) as far as that needs, never right over the AI-made label.
 */
export const TOP_MARK_REACH_LEFT = 'pointer-coarse:before:left-[min(-4px,calc(100%-44px*var(--sheet-counter,1)))]';
