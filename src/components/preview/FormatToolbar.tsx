'use client';

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { TabStop, TextAlign, TextFormat } from '@/model/types';
import type { TabPreset } from '@/model/tabStops';
import { TabRuler, type RulerGeometry } from './TabRuler';
import { nextOptionAlign, optionPrintsJustified } from '@/model/edits';
import { useMessages } from '@/i18n/language';
import { useShortcutLabel } from '@/components/ui/useShortcutLabel';
import type { TextKey } from '@/i18n/catalogue';
import { FORMAT_TOOLBAR_MESSAGES } from './messages';

/**
 * Contextual formatting toolbar, docked along the top of the page column (floating
 * covered the lines above the selection). `fixed` in viewport coordinates, clear of
 * the preview's `scale()`. A label names the element being formatted; every button
 * reports current state, and toggling an active one clears back to the named style.
 */

const SIZES = [9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40];

const COLORS: Array<{ value: string | undefined; label: TextKey<typeof FORMAT_TOOLBAR_MESSAGES>; swatch: string }> = [
  { value: undefined, label: 'colourDefault', swatch: '#0f172a' }, // i18n-ignore: catalogue key
  { value: 'C00000', label: 'red', swatch: '#c00000' }, // i18n-ignore: catalogue key
  { value: '1F4E79', label: 'blue', swatch: '#1f4e79' }, // i18n-ignore: catalogue key
  { value: '2E7D32', label: 'green', swatch: '#2e7d32' }, // i18n-ignore: catalogue key
  { value: '6A1B9A', label: 'purple', swatch: '#6a1b9a' }, // i18n-ignore: catalogue key
  { value: '777777', label: 'grey', swatch: '#777777' }, // i18n-ignore: catalogue key
];

const ALIGNMENTS: Array<{ value: TextAlign; label: TextKey<typeof FORMAT_TOOLBAR_MESSAGES>; glyph: string }> = [
  { value: 'left', label: 'alignLeft', glyph: '⇤' }, // i18n-ignore: catalogue key
  { value: 'center', label: 'alignCentre', glyph: '↔' }, // i18n-ignore: catalogue key
  { value: 'right', label: 'alignRight', glyph: '⇥' }, // i18n-ignore: catalogue key
  { value: 'justify', label: 'justify', glyph: '≡' }, // i18n-ignore: catalogue key
];

interface Props {
  /**
   * Where to dock, in viewport coordinates: `left`/`width` span the page, `top` is the
   * top of the scrolling column.
   *
   * The page rather than the selection: the bar spans the area the document occupies,
   * so it has one resting place instead of jumping to wherever the last click landed.
   * Re-measured on scroll and resize by the host.
   */
  dock: { left: number; width: number; top: number };
  /** What is selected, e.g. "Heading" — the bar is no longer next to its subject. */
  subject?: string;
  /**
   * The size in points the selection renders at with no override — the named style's
   * default, measured off the page. Lets the size control show the real current value
   * instead of an empty placeholder.
   */
  inheritedPt?: number;
  /**
   * The alignment the selection prints with and does not store: the document's "Justify
   * text" (`Worksheet.justifyText`), measured off the page as `inheritedPt` is. Shown
   * pressed; pressing it again stores `left`, the one way to opt a line out.
   */
  inheritedAlign?: TextAlign;
  format: TextFormat | undefined;
  onChange: (patch: TextFormat) => void;
  /**
   * Raise or lower the selected characters — "S₁", "P₁+t", the naming convention of
   * every DSE diagram and half its prose.
   *
   * A separate channel from `onChange` because `vertAlign` is **run-only** and must stay
   * that way: `TextFormat` is what an *element* overrides, and a paragraph set entirely
   * in subscript is not a thing anyone wants. Passing it through the element patch would
   * make that the easiest mistake to make.
   *
   * Absent when the selection is not a character range — the bar then hides the control
   * rather than offering one that would have nothing to act on.
   */
  onVertAlign?: (value: 'superscript' | 'subscript' | undefined) => void;
  /** The vertical alignment the selected characters already carry, if uniform. */
  vertAlign?: 'superscript' | 'subscript';
  /**
   * Insert a fill-in blank at the caret, replacing any selected characters.
   *
   * A text edit rather than a format, so it travels on its own channel like
   * `onVertAlign` — and absent for the same reason: with no character caret there is
   * nowhere to put it, and the bar hides the control rather than offering a dead one.
   */
  onInsertBlank?: () => void;
  /**
   * Open the fraction dialog at the caret (k-0479, GitHub #8). A caret is enough, as for a
   * blank; absent with none, and the bar hides the control.
   */
  onInsertFraction?: () => void;
  /**
   * Offer bold, italic and underline on an `alignOnly` target: an MC option or statement
   * whose characters are selected. Its size and colour stay its question's (GitHub #8).
   */
  emphasis?: boolean;
  /**
   * Type a tab at the caret. The Tab key already does this in a paragraph; the button is
   * for a table cell, where Tab walks to the next cell as in Word. Absent with no caret.
   */
  onInsertTab?: () => void;
  /**
   * The ruler for a target whose tabs print as tabs (a text paragraph, a table cell):
   * where its text column is on screen. With `onTabStops`, the bar offers the ruler.
   */
  tabRuler?: RulerGeometry;
  /** The target's own stops, whatever characters are selected: stops are per paragraph. */
  tabStops?: TabStop[];
  onTabStops?: (stops: TabStop[] | undefined) => void;
  onTabPreset?: (preset: TabPreset, widthTwips: number) => void;
  onReset: () => void;
  /**
   * False when something else owns the target's alignment: a table cell's is its
   * `CellAlign`, set by the context bar's T⇤ T↔ T⇥ right below, and it wins over
   * `TextFormat.align` in the .docx. Hiding the group leaves any stored align alone.
   */
  alignable?: boolean;
  /**
   * The target's only format is alignment (`isAlignOnly`: an MC option's is its
   * question's): size, weight and colour would have nowhere to go, so they are hidden,
   * and of the alignments only Justify is offered, as one toggle (`nextOptionAlign`).
   */
  alignOnly?: boolean;
  /**
   * The full character bar, but alignment is the question's one Justify toggle, as for an
   * `alignOnly` target (an MC option, k-0893).
   */
  justifyOnly?: boolean;
  /** What an `alignOnly` Justify aligns: the question's options (default) or its statements. */
  alignOnlyFor?: 'options' | 'statements';
  /**
   * The document's "Justify text" (`Worksheet.justifyText`), read for an `alignOnly`
   * target: with it on, Justify shows pressed while nothing is stored.
   */
  documentJustifies?: boolean;
  /** Dismiss the bar, clearing the page selection. */
  onClose?: () => void;
  /** Structural actions offered alongside formatting. */
  onDelete?: () => void;
  onMove?: (direction: -1 | 1) => void;
  onDuplicate?: () => void;
}

// Shared with `ContextBar`, the structural second row — one button language for
// everything docked over the page. Toggles crossfade (colours ease) and press with a
// slight scale; `scale` is listed because Tailwind v4 presses with the `scale` property,
// not `transform`. The focus ring is never transitioned.
export const TOOLBAR_BTN =
  'flex h-7 min-w-7 items-center justify-center rounded px-1.5 text-xs font-medium ' +
  'transition-[background-color,border-color,color,opacity,transform,scale] duration-150 ease-out-soft active:scale-[0.97] ' +
  'hover:bg-hud-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hud-focus';

/** How far below the page column's top edge the docked bars sit. */
export const DOCK_INSET_PX = 8;

/** The seam between the format bar and the context bar docked under it. */
export const DOCK_GAP_PX = 2;

/** The format bar's height as one row: `h-7` buttons, `py-1`, a 1 px border. */
const FORMAT_BAR_ROW_PX = 38;

/** The ✕'s reserved lane: its `right-1.5` inset, its `min-w-7` box, the bar's `gap-0.5`. */
const CLOSE_LANE_PX = 6 + 28 + 2;

/*
 * The docked format bar's rendered height, published for the context bar under it: a
 * narrow page column wraps the format bar onto a second row, and a fixed one-row step
 * would lay the context bar over it. Layout height (`offsetHeight`), so the entrance
 * animation's scale never reads as a shorter bar.
 */
let formatBarHeight: number | undefined;
const formatBarListeners = new Set<() => void>();
function publishFormatBarHeight(height: number | undefined) {
  if (height === formatBarHeight) return;
  formatBarHeight = height;
  for (const listener of formatBarListeners) listener();
}
function subscribeFormatBarHeight(listener: () => void) {
  formatBarListeners.add(listener);
  return () => {
    formatBarListeners.delete(listener);
  };
}

/** How far below the format bar's top the next docked bar starts. */
export function useFormatBarStep(): number {
  const height = useSyncExternalStore(
    subscribeFormatBarHeight,
    () => formatBarHeight,
    () => undefined,
  );
  return (height ?? FORMAT_BAR_ROW_PX) + DOCK_GAP_PX;
}

/**
 * Claims the gap above a docked bar, so the page scrolled under it cannot be reached
 * there: a page hint's tooltip ("Edit the footer (double-click)") would open over the
 * bar, and a double-click would wake the region behind it.
 */
export function DockShield({ gapPx }: { gapPx: number }) {
  // `bottom-full` meets the padding box, so one more pixel covers the border.
  return (
    <span
      aria-hidden
      data-print-hide
      className="absolute -inset-x-px bottom-full"
      style={{ height: gapPx + 1 }}
    />
  );
}

const RULER_KEY = 'econgen.rulerOpen';

function readRulerOpen(): boolean {
  try {
    return window.localStorage.getItem(RULER_KEY) === '1';
  } catch {
    return false;
  }
}

/** The docked bars' entrance: dropping in from the top edge they dock to. */
export const TOOLBAR_ENTER = 'animate-pop-in origin-top';
export const TOOLBAR_ACTIVE = 'bg-hud-active text-on-hud-active hover:bg-hud-active-hover';
export const TOOLBAR_IDLE = 'text-hud-ink';
const BTN = TOOLBAR_BTN;
const ACTIVE = TOOLBAR_ACTIVE;
const IDLE = TOOLBAR_IDLE;

export function FormatToolbar({
  dock,
  subject,
  inheritedPt,
  inheritedAlign,
  format,
  onChange,
  onVertAlign,
  vertAlign,
  onInsertBlank,
  onInsertFraction,
  emphasis,
  onInsertTab,
  tabRuler,
  tabStops,
  onTabStops,
  onTabPreset,
  onReset,
  alignable = true,
  alignOnly = false,
  justifyOnly = false,
  alignOnlyFor = 'options',
  documentJustifies = false,
  onClose,
  onDelete,
  onMove,
  onDuplicate,
}: Props) {
  const m = useMessages(FORMAT_TOOLBAR_MESSAGES);
  const boldKey = useShortcutLabel('B');
  const italicKey = useShortcutLabel('I');
  const underlineKey = useShortcutLabel('U');
  const subKey = useShortcutLabel('=');
  const supKey = useShortcutLabel('Shift+=').replace('⌘Shift+', '⌘⇧');
  const ref = useRef<HTMLDivElement>(null);
  const [colorOpen, setColorOpen] = useState(false);
  // Word's View ▸ Ruler: once shown, it stays shown for every paragraph, across sessions.
  const [rulerOpen, setRulerOpen] = useState(readRulerOpen);
  const toggleRuler = () =>
    setRulerOpen((open) => {
      try {
        window.localStorage.setItem(RULER_KEY, open ? '0' : '1');
      } catch {
        // Private mode: the ruler just will not be remembered.
      }
      return !open;
    });
  const hasRuler = Boolean(tabRuler && onTabStops && !alignOnly);
  const [tabPanelOpen, setTabPanelOpen] = useState(false);

  useEffect(() => {
    if (!colorOpen) return;
    const close = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setColorOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [colorOpen]);

  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    publishFormatBarHeight(bar.offsetHeight);
    const observer = new ResizeObserver(() => publishFormatBarHeight(bar.offsetHeight));
    observer.observe(bar);
    return () => {
      observer.disconnect();
      publishFormatBarHeight(undefined);
    };
  }, []);

  const toggle = (key: 'bold' | 'italic' | 'underline') =>
    onChange({ [key]: format?.[key] ? undefined : true });

  const hasOverrides = Boolean(format && Object.keys(format).length > 0);

  // What prints: the stored alignment, else the document's.
  const shownAlign = format?.align ?? inheritedAlign;
  const pressAlign = (value: TextAlign) => {
    if (format?.align !== undefined) {
      onChange({ align: format.align === value ? undefined : value });
    } else {
      // Nothing stored: unpressing the document's alignment has to store the opposite.
      onChange({ align: inheritedAlign === value ? 'left' : value });
    }
  };

  // The offered steps with the current inherited size folded in, in order.
  const sizeOptions =
    inheritedPt !== undefined && !SIZES.includes(inheritedPt)
      ? [...SIZES, inheritedPt].sort((a, b) => a - b)
      : SIZES;

  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={m.toolbar}
      // Docked across the top of the page column. `flex-wrap` matters: the column is
      // narrow at small window widths, and a single non-wrapping row would push the
      // delete button out of reach rather than folding onto a second line.
      className={`fixed z-50 flex flex-wrap items-center gap-0.5 rounded-xl border border-hud-line bg-hud/95 px-1.5 py-1 shadow-xl backdrop-blur ${TOOLBAR_ENTER}`}
      style={{
        left: dock.left,
        width: dock.width,
        top: dock.top,
        // The ✕'s lane: it is pinned top-right rather than wrapping, so the controls
        // fold onto a second row before they reach it and it never sits alone on one.
        ...(onClose ? { paddingRight: CLOSE_LANE_PX } : {}),
      }}
      /*
       * Keep focus on the page so the bar never steals the selection it is acting on —
       * but *not* by cancelling mousedown outright.
       *
       * A blanket `preventDefault()` here also suppressed the one gesture that opens a
       * native `<select>` popup, so the font-size dropdown could not be opened by
       * clicking it at all. It was reachable programmatically, which is why a test that
       * called `selectOption` passed while the control was dead in the hand.
       *
       * Form controls therefore keep their default behaviour and manage their own
       * focus; everything else (the bar's padding, its dividers, its label) still
       * refuses focus, which is all that was ever needed.
       */
      onMouseDown={(event) => {
        const target = event.target as HTMLElement;
        if (target.closest("select, input, option")) return;
        event.preventDefault();
      }}
    >
      <DockShield gapPx={DOCK_INSET_PX} />
      {subject && (
        // Names the target, since the bar no longer sits beside it. `mr-auto` pushes
        // every control to the right edge, keeping them in one place as the label's
        // width changes with the selection.
        <span className="mr-1 max-w-[30%] truncate pl-1 text-[11px] font-medium text-hud-ink-muted">
          {subject}
        </span>
      )}
      {/* Font size.

          It reports the size the paragraph is *actually* rendering at, not a blank
          placeholder: with no override the value shown is the named style's own
          default, measured from the element on the page. Previously the control read
          "Size" forever, which said nothing about the current state and made the whole
          bar look inert — every other control here reports what it is showing.

          `Default` is offered as a distinct choice rather than as the resting label, so
          clearing an override back to the style is something the teacher can actually
          ask for. */}
      {!alignOnly && (
        <>
          <select
            aria-label={m.fontSize}
            title={m.fontSize}
            className="h-7 cursor-pointer rounded bg-hud-raised min-w-9 px-1 [field-sizing:content] text-xs text-hud-ink-strong outline-none transition-[background-color] duration-150 ease-out-soft hover:bg-hud-hover focus-visible:ring-2 focus-visible:ring-hud-focus"
            value={format?.fontSize ?? inheritedPt ?? ''}
            onChange={(event) =>
              onChange({ fontSize: event.target.value ? Number(event.target.value) : undefined })
            }
          >
            <option value="">
              {format?.fontSize === undefined && inheritedPt === undefined ? m.size : m.sizeDefault}
            </option>
            {/* The steps, plus the inherited size merged in when it is not already one of
                them — a style at 15pt has to be selectable to be *displayed* as selected,
                and inserting it in order keeps the list scannable rather than leading with
                an odd value. */}
            {sizeOptions.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>

          <span className="mx-0.5 h-5 w-px bg-hud-divider" aria-hidden />
        </>
      )}
      {(!alignOnly || emphasis) && (
        <>
          <button
            type="button"
            aria-label={m.bold}
            aria-pressed={Boolean(format?.bold)}
            title={`${m.bold} (${boldKey})`}
            className={`${BTN} ${format?.bold ? ACTIVE : IDLE} font-bold`}
            onClick={() => toggle('bold')}
          >
            B
          </button>
          <button
            type="button"
            aria-label={m.italic}
            aria-pressed={Boolean(format?.italic)}
            title={`${m.italic} (${italicKey})`}
            className={`${BTN} ${format?.italic ? ACTIVE : IDLE} italic`}
            onClick={() => toggle('italic')}
          >
            I
          </button>
          <button
            type="button"
            aria-label={m.underline}
            aria-pressed={Boolean(format?.underline)}
            title={`${m.underline} (${underlineKey})`}
            className={`${BTN} ${format?.underline ? ACTIVE : IDLE} underline`}
            onClick={() => toggle('underline')}
          >
            U
          </button>
        </>
      )}

      {/* Subscript and superscript, offered only for a character selection — "S₁" and
          "P₁+t" are the naming convention of the whole subject, and typing the storage
          marker `_{1}` is not something anyone should have to know. Toggling the active
          one clears it, like every other control here. */}
      {onVertAlign && (
        <>
          <button
            type="button"
            aria-label={m.subscript}
            aria-pressed={vertAlign === 'subscript'}
            title={`${m.subscriptTitle} (${subKey})`}
            className={`${BTN} ${vertAlign === 'subscript' ? ACTIVE : IDLE}`}
            onClick={() => onVertAlign(vertAlign === 'subscript' ? undefined : 'subscript')}
          >
            <span aria-hidden>
              X<sub className="text-[9px]">2</sub>
            </span>
          </button>
          <button
            type="button"
            aria-label={m.superscript}
            aria-pressed={vertAlign === 'superscript'}
            title={`${m.superscriptTitle} (${supKey})`}
            className={`${BTN} ${vertAlign === 'superscript' ? ACTIVE : IDLE}`}
            onClick={() => onVertAlign(vertAlign === 'superscript' ? undefined : 'superscript')}
          >
            <span aria-hidden>
              X<sup className="text-[9px]">2</sup>
            </span>
          </button>
        </>
      )}

      {/* A stacked fraction (k-0479, GitHub #8): ΔQ over Q in an elasticity formula. A
          dialog rather than typing in place: a numerator and a denominator are two lines
          a single-line field cannot hold. */}
      {onInsertFraction && (
        <button
          type="button"
          aria-label={m.fraction}
          title={m.fractionTitle}
          className={`${BTN} ${IDLE}`}
          onClick={onInsertFraction}
        >
          <span aria-hidden className="econ-fraction text-[9px] leading-none">
            <span className="econ-fraction-num">a</span>
            <span className="econ-fraction-den">b</span>
          </span>
        </button>
      )}

      {/* A fill-in blank. Its own action rather than a format, because it inserts
          characters: the paper runs "…is an example of using ______ to solve…" through a
          third of its questions, and the alternative is holding the space bar and
          underlining the result by hand. */}
      {onInsertBlank && (
        <button
          type="button"
          aria-label={m.insertBlank}
          title={m.insertBlankTitle}
          className={`${BTN} ${IDLE}`}
          onClick={onInsertBlank}
        >
          <span aria-hidden className="underline">&nbsp;&nbsp;&nbsp;</span>
        </button>
      )}

      {onInsertTab && tabRuler && (
        <button
          type="button"
          aria-label={m.insertTab}
          title={m.insertTabTitle}
          className={`${BTN} ${IDLE}`}
          onClick={onInsertTab}
        >
          <span aria-hidden>→|</span>
        </button>
      )}

      {hasRuler && (
        <button
          type="button"
          aria-label={m.tabStops}
          aria-pressed={rulerOpen}
          title={m.tabStopsTitle}
          className={`${BTN} ${rulerOpen ? ACTIVE : IDLE}`}
          onClick={toggleRuler}
        >
          <span aria-hidden className="font-mono">└┘</span>
        </button>
      )}
      {hasRuler && rulerOpen && (
        <button
          type="button"
          aria-expanded={tabPanelOpen}
          className={`${BTN} ${tabPanelOpen ? ACTIVE : IDLE}`}
          onClick={() => setTabPanelOpen((open) => !open)}
        >
          {m.tabStopsDialog}
        </button>
      )}

      {alignable && (alignOnly || justifyOnly) && (
        <button
          type="button"
          aria-label={alignOnlyFor === 'statements' ? m.justifyStatements : m.justifyOptions}
          aria-pressed={optionPrintsJustified(format?.align, documentJustifies)}
          title={alignOnlyFor === 'statements' ? m.justifyStatements : m.justifyOptions}
          className={`${BTN} ${optionPrintsJustified(format?.align, documentJustifies) ? ACTIVE : IDLE}`}
          onClick={() => onChange({ align: nextOptionAlign(format?.align, documentJustifies) })}
        >
          ≡
        </button>
      )}

      {alignable && !alignOnly && !justifyOnly && (
        <>
          <span className="mx-0.5 h-5 w-px bg-hud-divider" aria-hidden />
          {ALIGNMENTS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-label={m[option.label]}
              aria-pressed={shownAlign === option.value}
              title={m[option.label]}
              className={`${BTN} ${shownAlign === option.value ? ACTIVE : IDLE}`}
              onClick={() => pressAlign(option.value)}
            >
              {option.glyph}
            </button>
          ))}
        </>
      )}

      {!alignOnly && (
        <>
          <span className="mx-0.5 h-5 w-px bg-hud-divider" aria-hidden />

          <div className="relative">
            <button
              type="button"
              aria-label={m.textColour}
              aria-expanded={colorOpen}
              title={m.textColour}
              className={`${BTN} ${IDLE}`}
              onClick={() => setColorOpen((open) => !open)}
            >
              <span
                className="h-3.5 w-3.5 rounded-sm border border-hud-swatch-strong"
                style={{ background: format?.color ? `#${format.color}` : '#e2e8f0' }}
              />
            </button>
            {colorOpen && (
              <div className="absolute left-0 top-8 flex origin-top-left animate-pop-in gap-1 rounded-md border border-hud-line bg-hud p-1.5 shadow-xl">
                {COLORS.map((option) => (
                  <button
                    key={option.label}
                    type="button"
                    aria-label={m[option.label]}
                    title={m[option.label]}
                    className="h-5 w-5 rounded-sm border border-hud-swatch transition-[transform,scale] duration-150 ease-out-soft hover:scale-110 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hud-focus"
                    style={{ background: option.swatch }}
                    onClick={() => {
                      onChange({ color: option.value });
                      setColorOpen(false);
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {(onMove || onDuplicate || onDelete) && (
        <span className="mx-0.5 h-5 w-px bg-hud-divider" aria-hidden />
      )}

      {onMove && (
        <>
          <button
            type="button"
            aria-label={m.moveUp}
            title={m.moveUp}
            className={`${BTN} ${IDLE}`}
            onClick={() => onMove(-1)}
          >
            ↑
          </button>
          <button
            type="button"
            aria-label={m.moveDown}
            title={m.moveDown}
            className={`${BTN} ${IDLE}`}
            onClick={() => onMove(1)}
          >
            ↓
          </button>
        </>
      )}
      {onDuplicate && (
        <button
          type="button"
          aria-label={m.duplicate}
          title={m.duplicate}
          className={`${BTN} ${IDLE}`}
          onClick={onDuplicate}
        >
          ⧉
        </button>
      )}

      {/* Not for an align-only target: its one toggle already clears what it stored. */}
      {hasOverrides && !alignOnly && (
        <button
          type="button"
          aria-label={m.clearFormatting}
          title={m.clearFormatting}
          className={`${BTN} ${IDLE}`}
          onClick={onReset}
        >
          ⌫
        </button>
      )}

      {onDelete && (
        <button
          type="button"
          aria-label={m.deleteElement}
          title={m.deleteElement}
          className={`${BTN} text-hud-ink-soft hover:bg-hud-danger hover:text-on-hud-danger`}
          onClick={onDelete}
        >
          🗑
        </button>
      )}

      {hasRuler && rulerOpen && (
        <TabRuler
          geometry={tabRuler!}
          stops={tabStops}
          onStops={onTabStops!}
          onPreset={(preset, width) => onTabPreset?.(preset, width)}
          panelOpen={tabPanelOpen}
          onPanelOpen={setTabPanelOpen}
        />
      )}

      {onClose && (
        // Its own dismiss, because a docked bar no longer disappears just by looking
        // away from the selection — and with delete now a bin glyph, an ✕ here cannot
        // be mistaken for "delete this element". Out of the flow, in the lane the bar's
        // right padding reserves: on the first row's line whether or not the bar wraps.
        <button
          type="button"
          aria-label={m.doneFormatting}
          title={m.done}
          className={`${BTN} absolute right-1.5 top-1 ${IDLE}`}
          onClick={onClose}
        >
          ✕
        </button>
      )}
    </div>
  );
}
