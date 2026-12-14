"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { fractionRuns, linearFraction } from "@/model/fraction";
import { cellsInRange, commonCellFormat, formatCells } from "@/model/table";
import { describeDelete, findTableBlock, formatsThroughRuns, isAlignOnly, isOptionTarget, isFormattable } from "@/model/edits";
import { commonRunFormat, plain, sliceRichText } from "@/model/text";
import type { BiText, RichText, RunFormat, TextFormat, Worksheet } from "@/model/types";
import type { TabPreset } from "@/model/tabStops";
import type { EditTarget } from "@/render/ir";
import type { TextKey } from "@/i18n/catalogue";
import { useMessages } from "@/i18n/language";
import { useWorksheetStore } from "@/store/worksheetStore";
import { isModalLayerOpen } from "@/components/ui/modalLayer";
import { ContextDock } from "./ContextBar";
import { FractionDialog } from "./FractionDialog";
import { DOCK_INSET_PX, FormatToolbar } from "./FormatToolbar";
import type { TextSelection } from "./InlineEditable";
import { PREVIEW_MESSAGES } from "./messages";
import type { RulerGeometry } from "./TabRuler";
import { tabColumn } from "./tabLayout";

/**
 * The page's editing bars, shared by every page a teacher types on (k-0638): the format bar
 * over the selected text, the one over a swept range of cells, the fraction dialog, and the
 * structural row for the active table cell or the selected figure (`ContextDock`). The paper
 * (`Preview`) and the Marking scheme view (`AnswerKeyPreview`) mount the same component, so
 * an answer is formatted with the very bar its question is, wherever it is typed.
 */

/** The format-bar keys that toggle on the whole element and on its runs alike (k-0479). */
export const EMPHASIS_KEYS: ReadonlySet<string> = new Set(["bold", "italic", "underline"]);

/**
 * What the format bar reports with no words selected: the element's own overrides, plus
 * bold / italic / underline when every visible character carries it on its runs. Pasted
 * bold lives on the runs, so without this B showed unpressed over bold words and a press
 * meant "bold" (GitHub #8, k-0479).
 */
export function wholeFormat(format: TextFormat | undefined, runs: RichText | undefined): TextFormat | undefined {
  const inked = (runs ?? []).filter((run) => run.text.trim().length > 0);
  if (inked.length === 0) return format;
  const out: TextFormat = { ...format };
  for (const key of ["bold", "italic", "underline"] as const) {
    if (!out[key] && inked.every((run) => run[key] === true)) out[key] = true;
  }
  return out;
}



/**
 * What the docked format toolbar says it is acting on.
 *
 * The bar sits at the top of the column rather than beside its subject, so it has to
 * name it — a toolbar in a fixed place with no label leaves the user guessing which of
 * several selectable things it will change.
 */
export const TARGET_NAME: Record<EditTarget["kind"], TextKey<typeof PREVIEW_MESSAGES>> = {
  worksheetTitle: "targetTitle",
  worksheetInstructions: "targetInstructions",
  answerKeyTitle: "targetKeyTitle",
  answerKeySubtitle: "targetKeySubtitle",
  blockText: "targetParagraph",
  blockCaption: "targetCaption",
  tableCell: "targetTableCell",
  mcqOption: "targetOption",
  mcqStatement: "targetStatement",
  mcqExplanation: "targetExplanation",
  mcqRationale: "targetRationale",
  mcqProvenance: "targetSourceNote",
  questionAnswer: "targetAnswer",
  partAnswer: "targetAnswer",
  subPartAnswer: "targetAnswer",
  schemePoint: "targetSchemePoint",
  schemeAlternative: "targetSchemeAlternative",
  schemeLevel: "targetSchemeLevel",
  schemeEc: "targetSchemeEc",
  schemeHeading: "targetSchemeHeading",
  layoutText: "targetTextElement",
  sourceLabel: "targetSourceLabel",
  sourceFootnote: "targetSourceFootnote",
  // One name for all five band lists — masthead, header, footer and their page-1
  // variants — because a `bandField` target does not say which one it came from.
  bandField: "targetField",
  labelListCell: "targetLabelRow",
  coverLine: "targetCoverLine",
  coverField: "targetCoverField",
};

/**
 * A run's shared formatting, in the shape the toolbar already speaks.
 *
 * The bar reports and edits a `TextFormat` (an element's overrides); a selection carries
 * a `RunFormat`. The overlapping fields are the ones a range can actually carry — size,
 * colour, the three flags — so the adapter is a projection rather than a conversion, and
 * paragraph-level fields (alignment, spacing) simply have no run equivalent.
 */
export function runFormatToTextFormat(run: RunFormat): TextFormat {
  return {
    ...(run.fontSize !== undefined ? { fontSize: run.fontSize } : {}),
    ...(run.color !== undefined ? { color: run.color } : {}),
    ...(run.bold !== undefined ? { bold: run.bold } : {}),
    ...(run.italic !== undefined ? { italic: run.italic } : {}),
    ...(run.underline !== undefined ? { underline: run.underline } : {}),
    ...(run.fonts !== undefined ? { fonts: run.fonts } : {}),
  };
}

/**
 * The format toolbar plus the measurement that places it. `left`/`width` track the
 * *sheet* (follows zoom); `top` tracks the *scroll container* (stays put while the
 * document scrolls). Its own component so scroll/resize re-measures don't re-render
 * the page — the dock rect used to be `Preview` state. `inheritedPt` is measured from
 * the page (the rendered value already accounts for style + CSS + override); px→pt is
 * 0.75.
 */
export function ToolbarDock({
  containerRef,
  selectionKey,
  ...toolbar
}: Omit<React.ComponentProps<typeof FormatToolbar>, "dock" | "inheritedPt" | "inheritedAlign" | "tabRuler"> & {
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** Re-measure when the selection moves; the parent only mounts this while one is live. */
  selectionKey: unknown;
}) {
  const [dockRect, setDockRect] = useState<
    { left: number; width: number; top: number } | undefined
  >();
  const [selectionPt, setSelectionPt] = useState<number | undefined>();
  const [selectionJustified, setSelectionJustified] = useState(false);
  const [ruler, setRuler] = useState<RulerGeometry | undefined>();
  // Re-measured when the stored alignment changes: unpressing it reveals the document's.
  const storedAlign = toolbar.format?.align;

  useEffect(() => {
    const container = containerRef.current;
    const sheet = container?.querySelector<HTMLElement>("#print-root .paper");
    if (!container || !sheet) return;

    // The nearest scrolling ancestor is the page column; its top edge is where the bar
    // belongs. Found rather than passed so the preview stays self-contained.
    const scroller = container.closest<HTMLElement>(".overflow-auto") ?? container;

    const measure = () => {
      const paper = sheet.getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      setDockRect({ left: paper.left, width: paper.width, top: view.top + DOCK_INSET_PX });

      // The selected text's own paragraph carries the size; the editable span inherits it.
      const selected =
        container.querySelector<HTMLElement>('[data-selected="true"]') ??
        container.querySelector<HTMLElement>('#print-root td[data-in-range="true"]');
      const box = selected?.closest("p, td, th, span") ?? selected;
      const px = box ? Number.parseFloat(getComputedStyle(box).fontSize) : NaN;
      setSelectionPt(Number.isFinite(px) ? Math.round(px * 0.75) : undefined);
      // Justified on the page but not stored: the document's "Justify text".
      setSelectionJustified(box ? getComputedStyle(box).textAlign === "justify" : false);
      // The ruler spans the text column the selection's tabs measure from (`layoutTabs`):
      // the margins, or the cell. Only where a tab prints as one.
      const host = selected?.closest<HTMLElement>("[data-tab-host], td[data-table-cell]");
      const column = host ? tabColumn(host) : undefined;
      setRuler((previous) =>
        column &&
        previous?.left === column.left &&
        previous.width === column.width &&
        previous.pxPerTwip === column.pxPerTwip &&
        previous.widthTwips === column.widthTwips
          ? previous
          : column,
      );
    };
    // After the click's re-render has committed, so the sheet is laid out.
    const frame = requestAnimationFrame(measure);
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    const observer = new ResizeObserver(measure);
    observer.observe(sheet);
    observer.observe(scroller);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
      observer.disconnect();
    };
  }, [selectionKey, containerRef, storedAlign]);

  if (!dockRect) return null;
  return (
    <FormatToolbar
      dock={dockRect}
      inheritedPt={selectionPt}
      inheritedAlign={selectionJustified && storedAlign === undefined ? "justify" : undefined}
      tabRuler={ruler}
      {...toolbar}
    />
  );
}

/** Where the fraction dialog writes, and the fraction it edits if any (k-0479). */
export type FractionEdit = {
  target: EditTarget;
  side: "en" | "zh";
  start: number;
  end: number;
  initial?: { num: RichText; den: RichText };
};

/** The fraction dialog's state: opened from the bar's Fraction or a tap on a fraction in an open field. */
export function useFractionDialog() {
  /** A new fraction's numerator, from the words selected when Fraction was pressed. */
  const [seed, setSeed] = useState<RichText>([]);
  const [edit, setEdit] = useState<FractionEdit | undefined>(undefined);
  const open = useCallback((next: FractionEdit, selected: RichText = []) => {
    setEdit(next);
    setSeed(selected);
  }, []);
  const close = useCallback(() => {
    setEdit(undefined);
    setSeed([]);
  }, []);
  return { edit, seed, open, close };
}

export type FractionDialogState = ReturnType<typeof useFractionDialog>;

/**
 * A swept range of two or more cells, for the range's own format bar: B / I / U, size
 * and colour act on every caught cell in one commit, as selecting a row and pressing
 * ⌘B does in Word. Through `cellsInRange` like everything else that reads the sweep.
 */
export function useCellRange(worksheet: Worksheet) {
  const cellSelection = useWorksheetStore((s) => s.cellSelection);
  const cellRange = useMemo(() => {
    if (!cellSelection) return undefined;
    const block = findTableBlock(worksheet, cellSelection.blockId);
    if (!block) return undefined;
    const range = cellsInRange(
      block.rows.map((row) => row.cells),
      cellSelection.anchorId,
      cellSelection.focusId,
      (_, rowIndex, cellIndex) => block.rows[rowIndex]?.cells[cellIndex]?.id,
    );
    if (range.length < 2) return undefined;
    const cells = range.map((rect) => block.rows[rect.rowIndex].cells[rect.cellIndex]);
    return { block, range, format: commonCellFormat(cells) };
  }, [worksheet, cellSelection]);

  const formatCellRange = useCallback(
    (patch: TextFormat) => {
      if (!cellRange) return;
      useWorksheetStore
        .getState()
        .replaceBlock(cellRange.block.id, formatCells(cellRange.block, cellRange.range, patch));
    },
    [cellRange],
  );
  return { cellRange, formatCellRange };
}

export type CellRange = ReturnType<typeof useCellRange>["cellRange"];

/** The formatting channels a page hands its bars (`EditorApp` supplies them). */
export interface PageFormatHandlers {
  onFormat?: (target: EditTarget, patch: TextFormat) => void;
  formatOf?: (target: EditTarget) => TextFormat | undefined;
  textOf?: (target: EditTarget) => BiText | undefined;
  onFormatRuns?: (
    target: EditTarget,
    side: "en" | "zh",
    start: number,
    end: number,
    patch: TextFormat & { vertAlign?: "superscript" | "subscript" },
  ) => void;
  onInsertBlank?: (target: EditTarget, side: "en" | "zh", start: number, end: number) => void;
  onInsertTab?: (target: EditTarget, side: "en" | "zh", start: number, end: number) => void;
  onInsertRuns?: (target: EditTarget, side: "en" | "zh", start: number, end: number, runs: RichText) => void;
  onEmphasisWhole?: (target: EditTarget, key: "bold" | "italic" | "underline", on: boolean) => void;
  onTabPreset?: (target: EditTarget, preset: TabPreset, widthTwips: number) => void;
  onDelete?: (target: EditTarget) => void;
  onOpenBlock?: (blockId: string) => void;
}

export function PageFormatBars({
  containerRef,
  worksheet,
  selectedElement,
  onCloseElement,
  textSelection,
  setFormatting,
  fraction,
  cellRange,
  formatCellRange,
  figureBlockId,
  alignOnlyAlignable,
  onFormat,
  formatOf,
  textOf,
  onFormatRuns,
  onInsertBlank,
  onInsertTab,
  onInsertRuns,
  onEmphasisWhole,
  onTabPreset,
  onDelete,
  onOpenBlock,
}: PageFormatHandlers & {
  containerRef: React.RefObject<HTMLDivElement | null>;
  worksheet: Worksheet;
  /** The text selected on the page, by target and language side. */
  selectedElement: { target: EditTarget; side: "en" | "zh" } | undefined;
  onCloseElement: () => void;
  /** The characters selected inside the open field, if a range is live. */
  textSelection: TextSelection | undefined;
  /** Hold the open field across a bar click (`EditContext.keepEditing`). */
  setFormatting: (holding: boolean) => void;
  fraction: FractionDialogState;
  cellRange: CellRange;
  formatCellRange: (patch: TextFormat) => void;
  /** The picture or diagram selected on the page, for the structural row. */
  figureBlockId?: string;
  /** Whether an MC option or statement prints as a paragraph of its own, so it can align. */
  alignOnlyAlignable: (target: EditTarget) => boolean;
}) {
  const m = useMessages(PREVIEW_MESSAGES);
  const cellSelection = useWorksheetStore((s) => s.cellSelection);

  /*
   * The live text range the toolbar should format, with the formatting those characters
   * already share. Present only when a range is genuinely selected inside the element the
   * page is acting on — a caret publishes no selection, and a range left over from a
   * *different* element is discarded by the side check. Undefined = the whole element.
   */
  const runRange = useMemo(() => {
    if (!textSelection || !selectedElement) return undefined;
    if (textSelection.side !== selectedElement.side) return undefined;
    if (textSelection.start >= textSelection.end) return undefined;

    const text = textOf?.(selectedElement.target);
    if (!text) return undefined;
    const common = commonRunFormat(text[textSelection.side], textSelection.start, textSelection.end);
    return {
      side: textSelection.side,
      start: textSelection.start,
      end: textSelection.end,
      common: runFormatToTextFormat(common),
      // Carried beside `common` rather than folded into it: `vertAlign` is a run-only
      // attribute and `TextFormat` describes what an *element* overrides.
      vertAlign: common.vertAlign,
    };
  }, [textSelection, selectedElement, textOf]);

  /** Where an *insertion* would land — a caret, not a range (a blank goes between two words). */
  const runCaret = useMemo(() => {
    if (!textSelection || !selectedElement) return undefined;
    if (textSelection.side !== selectedElement.side) return undefined;
    return {
      side: textSelection.side,
      start: textSelection.start,
      end: textSelection.end,
    };
  }, [textSelection, selectedElement]);

  /*
   * The format bar for the selection, if it gets one. An align-only target (an MC
   * option) has nothing else to offer, so it gets no bar where it cannot be aligned.
   * Answer and marking-scheme text (`formatsThroughRuns`) is no paragraph of its own:
   * it takes the character formats, without alignment or tab stops.
   */
  const formatBar = useMemo(() => {
    if (!selectedElement || !isFormattable(selectedElement.target)) return undefined;
    const target = selectedElement.target;
    if (isOptionTarget(target)) {
      // k-0893: the stem's bar (size, B/I/U, colour, font on the characters); only the
      // alignment differs, one Justify toggle for all of the question's options.
      return {
        alignOnly: false,
        justifyOnly: true,
        paragraph: false,
        alignable: alignOnlyAlignable(target),
        range: runRange,
        caret: runCaret,
      };
    }
    if (!isAlignOnly(target)) {
      const paragraph = !formatsThroughRuns(target);
      // A cell's alignment is the context bar's T⇤ T↔ T⇥ (`CellAlign`); a second set of
      // arrows here would mean "text" right above ▦ arrows meaning "table".
      return {
        alignOnly: false,
        paragraph,
        alignable: paragraph && target.kind !== "tableCell",
        range: runRange,
        caret: runCaret,
      };
    }
    const alignable = alignOnlyAlignable(target);
    if (!alignable && !runCaret) return undefined;
    return { alignOnly: true, paragraph: true, alignable, range: runRange, caret: runCaret };
  }, [selectedElement, alignOnlyAlignable, runRange, runCaret]);

  const barRange = formatBar?.range;
  const barCaret = formatBar?.caret;

  return (
    <>
      {/* A swept range of cells formats as one (§ `cellRange`); its bar wins over a
          single field's, since the range is the selection while it is live. */}
      {onFormat && cellRange && (
        <ToolbarDock
          containerRef={containerRef}
          selectionKey={cellSelection}
          subject={m.cellsSelected(cellRange.range.length)}
          alignable={false}
          format={cellRange.format}
          onChange={formatCellRange}
          onReset={() =>
            formatCellRange({
              fontSize: undefined,
              bold: undefined,
              italic: undefined,
              underline: undefined,
              color: undefined,
              fonts: undefined,
            })
          }
          onClose={() => useWorksheetStore.getState().setCellSelection(undefined)}
        />
      )}

      {/* Only formattable targets get a toolbar (`formatBar`). */}
      {onFormat &&
        !cellRange &&
        selectedElement &&
        formatBar && (
          <ToolbarDock
            containerRef={containerRef}
            selectionKey={selectedElement}
            /*
             * The bar names what a click will change: the selected words when a range is
             * live, the whole element otherwise. Without this the same button silently
             * means two different things and the teacher cannot tell which they will get.
             */
            subject={
              barRange
                ? m.selectedText(m[TARGET_NAME[selectedElement.target.kind]])
                : m[TARGET_NAME[selectedElement.target.kind]]
            }
            onClose={() => onCloseElement()}
            alignable={formatBar.alignable}
            alignOnly={formatBar.alignOnly}
            justifyOnly={"justifyOnly" in formatBar && formatBar.justifyOnly}
            alignOnlyFor={selectedElement.target.kind === "mcqStatement" ? "statements" : "options"}
            documentJustifies={worksheet.justifyText === true}
            /*
             * Report the *selection's* own formatting when a range is live, so the bar
             * shows what those characters actually carry — reporting the element's
             * format there would claim 11pt for a phrase the teacher just set to 14pt.
             */
            /*
             * With a range live the bar reports **only what those characters carry**,
             * not the element's own overrides merged underneath.
             *
             * Merging them was wrong in a way that silently inverted a click: the Title
             * style is bold, so the merged format said `bold: true` for a selection that
             * carried no bold of its own, and `toggle` therefore sent "clear bold" —
             * un-bolding the selection instead of bolding it, while the size dropdown
             * reported the element's size rather than the selection's.
             */
            format={
              barRange
                ? // The paragraph's own alignment still shows, so Justify reads true with words selected.
                  { ...barRange.common, align: formatOf?.(selectedElement.target)?.align }
                : wholeFormat(formatOf?.(selectedElement.target), textOf?.(selectedElement.target)?.[selectedElement.side])
            }
            emphasis={formatBar.alignOnly && Boolean(barRange)}
            vertAlign={barRange?.vertAlign}
            onInsertFraction={
              barCaret && onInsertRuns
                ? () => {
                    const { side, start, end } = barCaret;
                    // A selection becomes the numerator: select "ΔQ", press the button.
                    const selected = start < end ? sliceRichText(textOf?.(selectedElement.target)?.[side], start, end) : [];
                    fraction.open({ target: selectedElement.target, side, start, end }, selected);
                  }
                : undefined
            }
            /* Offered only with characters selected: raising or lowering needs a range
               to act on, and there is no sensible element-wide meaning for it. */
            onVertAlign={
              barRange && onFormatRuns
                ? (value) => {
                    // Same hold-open dance as `onChange`: the click has already blurred
                    // the field, and without the flag its blur handler would commit and
                    // close, discarding the range before the format could be applied.
                    setFormatting(true);
                    onFormatRuns(
                      selectedElement.target,
                      barRange.side,
                      barRange.start,
                      barRange.end,
                      { vertAlign: value },
                    );
                    window.setTimeout(() => setFormatting(false), 0);
                  }
                : undefined
            }
            /* A caret is enough, unlike the format channels above: a blank goes
               *between* two words, and demanding a selection would mean selecting the
               characters you do not want to lose. A live range still works and replaces
               what it covers, exactly as typing does. Same hold-open dance — the click
               has already blurred the field. */
            onInsertBlank={
              barCaret && onInsertBlank
                ? () => {
                    setFormatting(true);
                    onInsertBlank(
                      selectedElement.target,
                      barCaret.side,
                      barCaret.start,
                      barCaret.end,
                    );
                    window.setTimeout(() => setFormatting(false), 0);
                  }
                : undefined
            }
            /* A tab, typed at the caret: how a table cell, whose Tab key walks to the
               next cell, gets one. Same hold-open dance as the blank. */
            onInsertTab={
              barCaret && onInsertTab
                ? () => {
                    setFormatting(true);
                    onInsertTab(selectedElement.target, barCaret.side, barCaret.start, barCaret.end);
                    window.setTimeout(() => setFormatting(false), 0);
                  }
                : undefined
            }
            /* Stops belong to the paragraph, so they are the element's even with words
               selected: never through `onFormatRuns`. */
            tabStops={formatBar.paragraph ? formatOf?.(selectedElement.target)?.tabStops : undefined}
            onTabStops={
              formatBar.alignOnly || !formatBar.paragraph
                ? undefined
                : (tabStops) => {
                    setFormatting(true);
                    onFormat(selectedElement.target, { tabStops });
                    window.setTimeout(() => setFormatting(false), 0);
                  }
            }
            onTabPreset={
              onTabPreset && formatBar.paragraph
                ? (preset, width) => {
                    setFormatting(true);
                    onTabPreset(selectedElement.target, preset, width);
                    window.setTimeout(() => setFormatting(false), 0);
                  }
                : undefined
            }
            onChange={(patch) => {
              const keys = Object.keys(patch);
              // Alignment belongs to the paragraph, whatever words are selected.
              if (keys.length === 1 && keys[0] === "align") {
                onFormat(selectedElement.target, patch);
                return;
              }
              if (!barRange && onEmphasisWhole && keys.length === 1 && EMPHASIS_KEYS.has(keys[0])) {
                // No words selected: the whole element, including bold that came with a paste.
                const key = keys[0] as "bold" | "italic" | "underline";
                onEmphasisWhole(selectedElement.target, key, patch[key] === true);
                return;
              }
              if (barRange && onFormatRuns) {
                /*
                 * Hold the editor open across the commit. The click already blurred the
                 * textarea; without this flag its blur handler would commit and close,
                 * throwing away the range before the next click could format it too.
                 * Released on the following tick, once the store has applied the edit.
                 */
                setFormatting(true);
                onFormatRuns(
                  selectedElement.target,
                  barRange.side,
                  barRange.start,
                  barRange.end,
                  patch,
                );
                window.setTimeout(() => setFormatting(false), 0);
                return;
              }
              onFormat(selectedElement.target, patch);
            }}
            onReset={() => {
              const current = formatOf?.(selectedElement.target);
              if (!current) return;
              // Clear by setting every set key back to undefined, which the model's
              // merge treats as "inherit from the named style again".
              const cleared = Object.fromEntries(
                Object.keys(current).map((key) => [key, undefined]),
              ) as TextFormat;
              onFormat(selectedElement.target, cleared);
            }}
            onDelete={
              onDelete && describeDelete(selectedElement.target)
                ? () => {
                    onDelete(selectedElement.target);
                    onCloseElement();
                  }
                : undefined
            }
          />
        )}

      {/* The fraction dialog (k-0479, GitHub #8): Fraction on the bar inserts at the caret,
          a tap on a fraction in an open field edits it. One commit, one undo step. */}
      {fraction.edit && onInsertRuns && (
        <FractionDialog
          initial={fraction.edit.initial ?? (fraction.seed.length > 0 ? { num: fraction.seed, den: [] } : undefined)}
          lang={fraction.edit.side}
          onClose={() => {
            fraction.close();
          }}
          onSubmit={(num, den) => {
            const { target, side, start, end } = fraction.edit!;
            onInsertRuns(target, side, start, end, fractionRuns(num, den));
            fraction.close();
          }}
          onRemove={
            fraction.edit.initial
              ? () => {
                  // Back to one line of text, keeping each part's own marks: "(Q₂ − Q₁)/Q₁".
                  const { target, side, start, end, initial } = fraction.edit!;
                  const linear = linearFraction(plain(initial!.num), plain(initial!.den));
                  const bracketed = linear.startsWith("(");
                  const runs: RichText = [
                    ...(bracketed ? [{ text: "(" }] : []),
                    ...initial!.num,
                    ...(bracketed ? [{ text: ")" }] : []),
                    { text: "/" },
                    ...(linear.endsWith(")") ? [{ text: "(" }, ...initial!.den, { text: ")" }] : initial!.den),
                  ];
                  onInsertRuns(target, side, start, end, runs);
                  fraction.close();
                }
              : undefined
          }
        />
      )}

      {/* The structural second row — table tools for the active cell, figure tools
          for a selected picture (§ ContextBar). Gated on `onFormat` like the format
          bar: both are editing chrome, and a read-only host passes neither. */}
      {onFormat && (
        <ContextDock
          containerRef={containerRef}
          worksheet={worksheet}
          figureBlockId={figureBlockId}
          onOpenBlock={onOpenBlock}
          belowFormatBar={Boolean(cellRange || (selectedElement && formatBar))}
        />
      )}
    </>
  );
}

/** Whether focus sits in a field, where Delete and Backspace are the field's own keys. */
function typingInField(): boolean {
  const active = document.activeElement;
  return (
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLInputElement ||
    (active instanceof HTMLElement && active.isContentEditable)
  );
}

/**
 * Delete / Backspace on a page's selected text element or figure, and Escape off a figure —
 * the keys the paper gives its selections, for a page that mounts `PageFormatBars` beside
 * its own (the Marking scheme view, k-0638). The figure, the finer selection, wins. Skipped
 * while a field has focus or a modal surface owns the keyboard.
 */
export function usePageSelectionKeys({
  selectedElement,
  clearElement,
  selectedBlockId,
  clearBlock,
  onDelete,
}: {
  selectedElement: { target: EditTarget; side: "en" | "zh" } | undefined;
  clearElement: () => void;
  selectedBlockId: string | undefined;
  clearBlock: () => void;
  onDelete?: (target: EditTarget) => void;
}) {
  useEffect(() => {
    if (!selectedBlockId && (!selectedElement || !onDelete)) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (selectedBlockId && event.key === "Escape") {
        clearBlock();
        return;
      }
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      if (isModalLayerOpen() || typingInField() || !onDelete) return;
      event.preventDefault();
      if (selectedBlockId) {
        // `blockText` is the target whose delete unit is the block (`describeDelete`).
        onDelete({ kind: "blockText", blockId: selectedBlockId });
        clearBlock();
      } else if (selectedElement) {
        onDelete(selectedElement.target);
        clearElement();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedElement, selectedBlockId, onDelete, clearElement, clearBlock]);
}
