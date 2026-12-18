'use client';

import { useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { openAi } from '@/assist/menuStore';
import { AI_MENU_WIDTH } from '@/components/ai/AiMenu';
import { useMessages } from '@/i18n/language';
import { REWRITE_MESSAGES } from './messages';

/**
 * The selected question's own door to the ✦ AI menu (k-0687): "✦ AI" beside its box on the page,
 * opening the same menu as the toolbar's ✦ AI, scoped to this question, with Write with AI…
 * highlighted (k-0827 step 5: it opens the ✦ Write chat on the question, to Draft an empty one or
 * Modify one with words; Draft / Modify this question were two rows before). Screen only (`data-print-hide`,
 * absolute so nothing moves), drawn only on a page being typed on in a build with AI (the caller
 * checks).
 *
 * `variant="page"` (k-0838, u-6pw1): **outside** the question's box, at its upper-right corner, in
 * the page's right margin. It used to sit inside the box over the first line, so a teacher editing
 * a stem could neither see nor click the words under it. The sheet clips what overflows it, and a
 * zoomed-out sheet's margin is narrower than a finger (an iPad in portrait draws it at ~34%), so the
 * chip is not drawn inside the sheet: the box keeps only an invisible anchor, and the chip is placed
 * in the sheet's wrapper (`[data-page-index]`, which clips nothing) at the box's top-right corner,
 * measured in layout pixels (the stack's zoom transform does not change them). Where the margin is
 * too narrow it runs on past the page edge onto the desk rather than over any text. Its hit area
 * reaches out on every side but the box's, so it never takes a click meant for the text; on touch
 * it keeps a 44 px target on screen at any zoom (`--sheet-counter`).
 *
 * `variant="panel"`: the same door in the question's panel header (Inspector), which keeps its
 * size when the page is zoomed far out (iPad Split View, iPhone: the sheet can draw at 19%).
 */
/** The row the chip highlights in the ✦ AI menu: Write with AI… (`assist/verbs/writeChat.ts`). */
export const CHIP_PRESELECT = 'write.chat';

export function QuestionAiChip({ questionId, variant = 'page' }: { questionId: string; variant?: 'page' | 'panel' }) {
  return variant === 'panel' ? <ChipButton questionId={questionId} className={PANEL_CLASS} /> : <PageChip questionId={questionId} />;
}

/** Where the page chip goes: the sheet wrapper it is drawn in, and the box's top-right corner in it. */
type Spot = { host: HTMLElement; top: number; left: number };

/** How the chip fits the room beside the box: its scale (≤ 1) and how far its hit area reaches right, in its own px. */
type Fit = { scale: number; reach: number };

/** Below this the words would not read: the chip leaves the page to the panel header's ✦ AI. */
const MIN_FIT = 0.5;

/** The nearest ancestor that clips or scrolls (the editor's page column). */
function clipParent(el: HTMLElement): HTMLElement | null {
  for (let at = el.parentElement; at && at !== document.body; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (style.overflowX !== 'visible') return at;
  }
  return null;
}

/**
 * The room right of the chip's left edge, in screen px: to the page column's edge (where the
 * sidebar starts, and past which the chip would be cut off and make the page scroll sideways), or
 * to the sheets' edge when the page is zoomed wider than the column. Measured in the column's
 * content coordinates, so scrolling it sideways changes nothing.
 */
function roomRight(chip: HTMLElement, host: HTMLElement): number {
  const column = clipParent(host);
  const box = chip.getBoundingClientRect();
  if (!column) return window.innerWidth - box.left;
  const frame = column.getBoundingClientRect();
  const origin = frame.left + column.clientLeft - column.scrollLeft;
  const sheets = host.parentElement?.getBoundingClientRect().right ?? box.right;
  return Math.max(column.clientWidth, sheets - origin) - (box.left - origin);
}

function PageChip({ questionId }: { questionId: string }) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [fit, setFit] = useState<Fit | null>(null);
  useLayoutEffect(() => {
    const box = anchorRef.current?.parentElement;
    const host = anchorRef.current?.closest<HTMLElement>('[data-page-index]');
    if (!box || !host) return;
    const place = () => {
      // Layout offsets, summed up to the wrapper: the zoom transform on the stack above it
      // leaves them alone, so no division by the scale.
      let top = 0;
      let left = box.offsetWidth;
      let el: HTMLElement | null = box;
      while (el && el !== host) {
        top += el.offsetTop;
        left += el.offsetLeft;
        el = el.offsetParent as HTMLElement | null;
      }
      if (el !== host) return;
      setSpot((prev) => (prev && prev.host === host && prev.top === top && prev.left === left ? prev : { host, top, left }));
    };
    place();
    // The box grows as it is typed in; its column grows when anything above it does (which moves it).
    const observer = new ResizeObserver(place);
    observer.observe(box);
    if (box.parentElement) observer.observe(box.parentElement);
    return () => observer.disconnect();
  }, []);
  // Fit the chip to the room beside the box (a narrow margin on a zoomed-out page beside the
  // sidebar): smaller rather than under the sidebar, cut off, or over any text.
  useLayoutEffect(() => {
    const chip = chipRef.current;
    const host = spot?.host;
    if (!chip || !host) return;
    const measure = () => {
      const width = chip.getBoundingClientRect().width;
      if (!width || !chip.offsetWidth) return;
      const toOwn = chip.offsetWidth / width;
      const current = Number.parseFloat(chip.style.getPropertyValue('--chip-fit')) || 1;
      const full = width / current; // every width in the chip scales with the fit
      const room = roomRight(chip, host);
      const scale = room >= full ? 1 : Math.max(0, Math.floor((room / full) * 100) / 100);
      // The hit area reaches right 10 px (8 px a finger, counter-scaled) where there is room.
      const coarse = window.matchMedia('(pointer: coarse)').matches;
      const counter = Number.parseFloat(getComputedStyle(chip).getPropertyValue('--sheet-counter')) || 1;
      const wanted = coarse ? 8 * counter : 10;
      const reach = Math.max(0, Math.min(wanted, (room - full * scale) * toOwn - 0.5));
      setFit((prev) => (prev && prev.scale === scale && Math.abs(prev.reach - reach) < 0.5 ? prev : { scale, reach }));
    };
    measure();
    const column = clipParent(host);
    const observer = new ResizeObserver(measure);
    if (column) observer.observe(column);
    observer.observe(host);
    return () => observer.disconnect();
  }, [spot]);
  const shown = !fit || fit.scale >= MIN_FIT;
  return (
    <>
      <span ref={anchorRef} hidden data-print-hide="" data-item-chrome="" data-question-ai-anchor={questionId} />
      {/* Until it is placed (the server render, the first commit) it waits unseen in the box. */}
      {!spot && <ChipButton questionId={questionId} className={PAGE_CLASS} hidden />}
      {spot &&
        createPortal(
          <ChipButton
            ref={chipRef}
            questionId={questionId}
            // Unseen but still measured, so it comes back when the room does.
            className={shown ? PAGE_CLASS : `${PAGE_CLASS} invisible`}
            style={{
              top: spot.top,
              left: spot.left,
              ...(fit ? { ['--chip-fit' as string]: String(fit.scale), ['--chip-reach' as string]: `${fit.reach}px` } : {}),
            }}
          />,
          spot.host,
        )}
    </>
  );
}

const CHIP_CLASS =
  "inline-flex cursor-pointer select-none items-center border border-accent/40 bg-surface-raised font-sans font-semibold leading-none text-accent-ink shadow-sm transition-colors duration-100 before:absolute before:content-[''] hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

const PANEL_CLASS = `${CHIP_CLASS} relative h-8 shrink-0 rounded-md px-2.5 text-[12px] before:-inset-2.5`;

/**
 * 4 px clear of the box (whose own padding is 4 px past the text), so 8 px from the words. The hit
 * area grows up, right (`--chip-reach`, as far as there is room) and down, but not left, towards
 * the text. On touch the chip and its target are counter-scaled with the page's zoom: a 24 px chip
 * in a 44 px tall target, on screen. `--chip-fit` shrinks the chip where the room beside the box
 * is narrower than it; the target keeps its 44 px height (the margin above and below is free).
 */
const PAGE_CLASS = [
  CHIP_CLASS,
  'absolute z-20 ml-1 whitespace-nowrap',
  'h-[calc(24px*var(--chip-fit,1))] rounded-[calc(6px*var(--chip-fit,1))] px-[calc(8px*var(--chip-fit,1))] text-[calc(11px*var(--chip-fit,1))]',
  'before:-inset-y-2.5 before:left-0 before:right-[calc(var(--chip-reach,10px)*-1)]',
  'pointer-coarse:h-[calc(24px*var(--sheet-counter,1)*var(--chip-fit,1))] pointer-coarse:rounded-[calc(6px*var(--sheet-counter,1)*var(--chip-fit,1))] pointer-coarse:border-[calc(1px*var(--sheet-counter,1))]',
  'pointer-coarse:px-[calc(9px*var(--sheet-counter,1)*var(--chip-fit,1))] pointer-coarse:text-[calc(12px*var(--sheet-counter,1)*var(--chip-fit,1))]',
  'pointer-coarse:ml-[calc(4px*var(--sheet-counter,1))]',
  'pointer-coarse:before:top-[calc((24px*var(--chip-fit,1)-44px)/2*var(--sheet-counter,1))] pointer-coarse:before:bottom-[calc((24px*var(--chip-fit,1)-44px)/2*var(--sheet-counter,1))]',
  'pointer-coarse:before:right-[calc(var(--chip-reach,calc(8px*var(--sheet-counter,1)))*-1)]',
].join(' ');

function ChipButton({ questionId, className, style, hidden, ref }: { questionId: string; className: string; style?: CSSProperties; hidden?: boolean; ref?: Ref<HTMLButtonElement> }) {
  const m = useMessages(REWRITE_MESSAGES);
  return (
    <button
      ref={ref}
      type="button"
      hidden={hidden}
      data-print-hide=""
      data-question-ai={questionId}
      title={m.chipTitle}
      aria-label={m.chipTitle}
      aria-haspopup="dialog"
      // The page keeps its selection; the click is the chip's, not the question's.
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        event.stopPropagation();
        const box = event.currentTarget.getBoundingClientRect();
        openAi({
          scope: { kind: 'questions', ids: [questionId] },
          anchor: { x: box.right - AI_MENU_WIDTH, y: box.bottom + 6 },
          preselect: CHIP_PRESELECT,
        });
      }}
      className={className}
      style={style}
    >
      {m.chip}
    </button>
  );
}
