"use client";

import { OWN_KEY_AI_ENABLED } from "@/ai/launch";
import { fractionAt, fractionRuns, hasFraction, linearFraction, textSegments } from "@/model/fraction";
import { AiMadeChip } from "./AiMadeChip";
import { FractionDialog } from "./FractionDialog";
import { Fragment, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BAND_ROW_TWIPS,
  bandsHeight,
  bandsShouldRender,
  contentWidth,
  headerFooterOffsets,
  defaultFooter,
  defaultHeader,
  firstPageHeaderFooter,
  headerFooterOf,
  isHeaderFooterActive,
  pageBandScope,
  pageDimensions,
  pageSetupOf,
  twipsToMm,
  twipsToPt,
  versionRowStandsAlone,
} from "@/model/page";
import { versionHeaderText } from "@/model/versions";
import {
  derivedMarksOnPageOne,
  TEACHER_HEADER_JOIN,
  TEACHER_HEADER_MARK,
  teacherMarkPlacement,
} from "@/model/headerMarks";
import { TableColumnResizer } from "./TableColumnResizer";
import { TableGridControls } from "./TableGridControls";
import { sheetStackMargin } from "./sheetStack";
import { zonesOf, type ZoneName } from "@/model/bands";
import { bandFieldPrintText, mirrorBilingualEdit } from "@/model/bandSegments";
import { COVER_GRID, COVER_PANEL } from "@/model/cover";
import {
  describeDelete,
  editTargetKey,
  findFigureBlock,
  findTableBlock,
  insideSourceBody,
  isAlignOnly,
  isFormattable,
  sourceCountAround,
  targetLayoutElementId,
  targetQuestionId,
} from "@/model/edits";
import {
  createDiagramBlock,
  createParagraphBlock,
  createSourceBlock,
  createTableBlock,
  nextSourceLetter,
} from "@/model/factories";
import { imageBlockFromFile } from "@/export/imageImport";
import { worksheetMarks } from "@/model/marks";
import {
  commonRunFormat,
  emptyBiText,
  marksAnchorRuns,
  plain,
  runLines,
  sliceRichText,
  trailingBlankLines,
} from "@/model/text";
import type {
  Band,
  BandFieldSide,
  BiText,
  HeaderFooter,
  CaptionPlacement,
  LanguageMode,
  OutputMode,
  PageFurniture,
  PageSetup,
  RichText,
  RunFormat,
  TableAlign,
  TextFormat,
  Watermark,
  Worksheet,
} from "@/model/types";
import {
  frameBottomIntrusion,
  furnitureBoxes,
  MARGIN_NOTE_JOINER,
  marginNoteSetting,
  marginNoteSides,
} from "@/model/pageFurniture";
import {
  cellsInRange,
  commonCellFormat,
  columnCountOf,
  defaultTableIndent,
  formatCells,
  isMerged,
  locateCell,
  mergeDown,
  mergeRight,
  unmerge,
  withHeaderRows,
} from "@/model/table";
import {
  fillCells,
  gridFromClipboard,
  rangeToClipboard,
  type TextGrid,
} from "@/model/tableClipboard";
import { isModalLayerOpen } from "@/components/ui/modalLayer";
import { offerPastedQuestions, pastePicture } from "@/components/editor/pasteActions";
import { useWorksheetStore, type BandScope } from "@/store/worksheetStore";
import { enterBreaksLine, fieldEnter, fieldJoin } from "./fieldEnter";
import { diagramNodeSvg } from "@/render/diagramPage";
import {
  AnswerGraphOnPage,
  answerGraphKey,
  type AnswerGraphPageControls,
} from "./AnswerGraphView";
import {
  BLANK_LINE_PT,
  type CoverGridRender,
  type CoverRenderNode,
  type EditTarget,
  type NodeStyle,
  type RenderNode,
  type SchemeAddress,
  type TableNode,
  type TextNode,
  bandCellPageText,
  trailLabel,
} from "@/render/ir";
import { renderWorksheet, type RenderedItem, type RenderedQuestion } from "@/render/worksheet";
import { listQuestionTypes, requireQuestionType } from "@/registry";
import {
  computeNumbering,
  DEFAULT_LIST_INDENTS,
  listIndentScheme,
  type ListIndentScheme,
} from "@/model/numbering";
import { documentShape } from "@/model/documentShape";
import { cssFontFamilies } from "@/model/fonts";
import { resolveMessages, type TextKey } from "@/i18n/catalogue";
import { uiLanguage, useMessages, useUiLanguage } from "@/i18n/language";
import { PREVIEW_MESSAGES } from "./messages";

/** The context menu's hidden image input, reached by id from the menu item. */
const PAGE_MENU_IMAGE_INPUT = 'page-menu-image-input';

/** Human name per layout kind, for the drag ghost. */
const LAYOUT_DRAG_NAME: Record<string, TextKey<typeof PREVIEW_MESSAGES>> = {
  heading: "layoutHeading",
  text: "layoutText",
  spacer: "layoutSpacer",
  divider: "layoutDivider",
  pageBreak: "layoutPageBreak",
  answerLines: "layoutAnswerLines",
  answerSpace: "layoutAnswerSpace",
  partHeader: "layoutPartHeader",
  labelList: "layoutLabelList",
};
import { IconButton } from "@/components/ui";
import { DragGhost, hideNativeDragImage } from "@/components/ui/DragGhost";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  GripIcon,
  ListIcon,
  McqIcon,
  MinusIcon,
  PlusIcon,
  StructuredIcon,
} from "@/components/ui/icons";
import { BandEditor, BandTrailText, SheetPageContext, bandFieldStyle, withPageNumber, type BandTrail } from "./BandEditor";
import { hasTab, TAB_ATTR, tabColumn, useTabLayout } from "./tabLayout";
import type { RulerGeometry } from "./TabRuler";
import type { TabPreset } from "@/model/tabStops";
import { BAND_FIELD_SEPARATOR, BAND_ZONE_CLASS, BandRowFrame, headerZonesPrinting } from "./bandRow";

/**
 * What an editable row of zones needs from its host.
 *
 * One shape for the masthead, the header and the footer: they are all `Band[]` and all
 * edited through `BandEditor`, so a second spelling of these four verbs would only be a
 * place for them to drift apart.
 */
export interface BandEditingHandlers {
  /** Move a field to a zone, landing before `beforeId` when given. */
  onMove: (bandId: string, fieldId: string, zone: ZoneName, beforeId?: string) => void;
  /** Write authored text into one side of a field; see `BandEditor`'s own prop. */
  onEditField: (fieldId: string, text: BiText, side: BandFieldSide) => void;
  onRemoveField: (fieldId: string) => void;
  onAddField: (bandId: string, zone: ZoneName) => void;
  /**
   * Add a whole printed row, and remove one.
   *
   * On the page rather than only in the settings dialog, because a header's *rows* are
   * as visible as its text and the dialog is the one place you cannot see them — it
   * covers the page it is describing. Optional so a read-only preview stays read-only.
   */
  onAddRow?: (scope: BandScope) => void;
  onRemoveRow?: (bandId: string) => void;
  /** Selection, so a band field can carry the format toolbar like any other text. */
  selection?: {
    isSelected: (fieldId: string, side: BandFieldSide) => boolean;
    onSelect: (fieldId: string, side: BandFieldSide) => void;
    onClear: () => void;
  };
}
import { ContextDock, mergeSweep } from "./ContextBar";
import { DOCK_INSET_PX, FormatToolbar } from "./FormatToolbar";
import { useEditorClick } from "./editorClick";
import {
  PageContextMenu,
  type PageMenuGroup,
  type PageMenuItem,
  type PageMenuPayload,
} from "./PageContextMenu";
import {
  InlineEditable,
  OPEN_FIELD_EVENT,
  type ArrowDirection,
  type TextSelection,
} from "./InlineEditable";
import { spacedLineTwips } from "@/render/lineBox";
import { ResizableBlock } from "./ResizableBlock";
import { ResizableRows } from "./ResizableRows";
import { MIN_ANSWER_LINES, MIN_SPACER_PT } from "@/model/flow";
import {
  ANSWER_LINE_HEIGHT_TWIPS,
  LQ_LINE_PITCH_TWIPS,
  LQ_LINE_SPACE_BEFORE_TWIPS,
} from "@/export/docx/styles";
import {
  compositionKey as keyOfComposition,
  composePages,
  marqueeBounds,
  marqueeCatches,
  packPages,
  pageStarts as pageStartsOf,
  placementKey,
  resolveFillCounts,
  // Aliased: `Fragment` is React's own name in a .tsx file, and the paginator's piece of
  // an item is a different thing entirely.
  type Fragment as ItemFragment,
  type PackItem,
  type PageComposition,
  type PageStart,
} from "./pagination";
import { keptTogetherOf, startsSheetOf } from "./flowFlags";
import { bodyEntries, joinedRows, pageNodes } from "./pageNodes";
import { PAGE_AI_ITEM, pageAiScope } from "@/components/translate/translateMenu";
import { collectTexts, slotsForTarget } from "@/model/textWalk";
import { openAi } from "@/assist/menuStore";
import { scopeFromSelection } from "@/assist/scope";
import { coverWatermark, sheetWatermarks, watermarkOf, withCoverWatermark, withSheetWatermark, withCenteredPlacement, withFittedPlacement, isFitted } from "@/model/watermark";
import { SheetWatermarkToggle, WatermarkAdjuster, WatermarkLayer } from "./WatermarkLayer";
import { isPanelOnlyDiagram } from "@/model/diagram";
import { answerColourStyle } from "@/model/answerColour";

// Re-exported so the page rail keeps importing the type from the component that
// publishes it, rather than having to know pagination is factored out.
export type { PageComposition };

/**
 * Live print preview — the centrepiece of the editor (§5.1), and the third consumer
 * of the render IR, so it always agrees with the .docx on content, ordering,
 * numbering and teacher-only filtering. It approximates the Word output; the .docx
 * is the source of truth for appearance.
 *
 * Clicking a question selects it and loads its inputs into the right sidebar.
 */

/** CSS reference pixels per millimetre (96 dpi / 25.4). */
export const MM_TO_PX = 96 / 25.4;

/** CSS reference pixels per point (96 dpi / 72). */
const PT_TO_PX = 96 / 72;

/**
 * One ruled answer line's pitch, in page pixels.
 *
 * Taken from the exporter's `ANSWER_LINE_HEIGHT_TWIPS` rather than chosen here, because
 * the two have to agree about how tall N lines are. The preview used `1.2em` plus a
 * `mb-3` margin, which is a different height *and* a font-relative one — so a block of
 * twenty lines occupied one amount of page on screen and another in Word. That was
 * cosmetic while the paginator kept every element whole; it stops being cosmetic once
 * the block can split across a page boundary, since the sheet it splits on is decided
 * by this number.
 */
const ANSWER_LINE_PITCH_PX = (ANSWER_LINE_HEIGHT_TWIPS / 20) * PT_TO_PX;

/** One QAB dotted line's pitch, from the exporter's constant for the same reason. */
const LQ_LINE_PITCH_PX = (LQ_LINE_PITCH_TWIPS / 20) * PT_TO_PX;

/** The 1.5pt gap above each dotted line, from the same constant the style spells. */
const LQ_LINE_SPACE_BEFORE_PX = (LQ_LINE_SPACE_BEFORE_TWIPS / 20) * PT_TO_PX;

/**
 * One dotted line's full advance — box plus the gap above it. The paginator steps by
 * this, not by the pitch, or the preview fits more lines per sheet than Word does.
 */
const LQ_LINE_ADVANCE_PX = LQ_LINE_PITCH_PX + LQ_LINE_SPACE_BEFORE_PX;

/** How much one drag step changes a spacer. Points are too fine to drag one at a time. */
const SPACER_STEP_PT = 6;

/**
 * A line's text with each typed tab as its own `[data-tab]` span, which `layoutTabs`
 * sizes to Word's gap. Without one the text is returned as it is, so a document with no
 * tabs renders the very DOM it always did.
 */
function tabbedLine(line: string): React.ReactNode {
  if (!line.includes("\t")) return line;
  return line.split("\t").map((piece, index) => (
    <Fragment key={index}>
      {index > 0 && <span {...{ [TAB_ATTR]: "" }}>{"\t"}</span>}
      {piece}
    </Fragment>
  ));
}

/** The runs of one side, with their tabs laid out (`useTabLayout`). */
function TabScope({ children }: { children: React.ReactNode }) {
  const ref = useTabLayout<HTMLSpanElement>();
  return <span ref={ref}>{children}</span>;
}

function runSpans(runs: BiText["en"], key: string): React.JSX.Element[] {
  // A stacked fraction (k-0479) draws its two parts with this same function, so Q₁ in a
  // numerator renders exactly as Q₁ does in a stem. A field without one renders the very
  // DOM it always did.
  if (hasFraction(runs)) {
    return textSegments(runs).flatMap((segment, index) =>
      segment.kind === "runs"
        ? plainRunSpans(segment.runs, `${key}-s${index}`)
        : [
            <span key={`${key}-f${index}`} className="econ-fraction" data-fraction="">
              <span className="econ-fraction-num">{plainRunSpans(segment.num, `${key}-f${index}n`)}</span>
              <span className="econ-fraction-den">{plainRunSpans(segment.den, `${key}-f${index}d`)}</span>
            </span>,
          ],
    );
  }
  return plainRunSpans(runs, key);
}

function plainRunSpans(runs: BiText["en"], key: string): React.JSX.Element[] {
  const spans = runs.map((runItem, index) => {
    // A hard line break (Shift+Enter, stored as `\n`) becomes a real <br/>. Rendered
    // as raw text it would collapse to a space, exactly as it does in Word and in the
    // clipboard HTML — the page has to agree with what exports.
    const lines = runLines(runItem.text);
    let content: React.ReactNode =
      lines.length === 1
        ? tabbedLine(runItem.text)
        : lines.map((line, lineIndex) => (
            <Fragment key={lineIndex}>
              {lineIndex > 0 && <br />}
              {tabbedLine(line)}
            </Fragment>
          ));
    if (runItem.bold) content = <strong>{content}</strong>;
    if (runItem.italic) content = <em>{content}</em>;
    if (runItem.underline) content = <u>{content}</u>;
    if (runItem.vertAlign === "superscript") content = <sup>{content}</sup>;
    if (runItem.vertAlign === "subscript") content = <sub>{content}</sub>;

    /*
     * A run's own size, colour and font, mirroring `richTextRuns` in the exporter — this
     * is what makes a 14pt phrase inside an 11pt stem visible on the page rather than
     * only in Word.
     *
     * `lineHeight` is deliberately left alone. The sheet is on a fixed 12pt grid (see
     * `.paper`), and a taller run inside a line must not push that line apart, exactly
     * as `w:lineRule="exact"` refuses to grow. So an enlarged run overflows its line box
     * on screen the same way it does in print.
     */
    const style: React.CSSProperties = {};
    if (runItem.fontSize !== undefined) style.fontSize = `${runItem.fontSize}pt`;
    if (runItem.color) style.color = `#${runItem.color}`;
    if (runItem.fonts) {
      style.fontFamily = `${cssFontFamilies(runItem.fonts)}, serif`;
    }
    const styled = Object.keys(style).length > 0 ? style : undefined;

    return (
      <span key={`${key}-${index}`} style={styled}>
        {content}
      </span>
    );
  });
  return hasTab(runs) ? [<TabScope key={`${key}-tabs`}>{spans}</TabScope>] : spans;
}

/** The format-bar keys that toggle on the whole element and on its runs alike (k-0479). */
const EMPHASIS_KEYS: ReadonlySet<string> = new Set(["bold", "italic", "underline"]);

/**
 * What the format bar reports with no words selected: the element's own overrides, plus
 * bold / italic / underline when every visible character carries it on its runs. Pasted
 * bold lives on the runs, so without this B showed unpressed over bold words and a press
 * meant "bold" (GitHub #8, k-0479).
 */
function wholeFormat(format: TextFormat | undefined, runs: RichText | undefined): TextFormat | undefined {
  const inked = (runs ?? []).filter((run) => run.text.trim().length > 0);
  if (inked.length === 0) return format;
  const out: TextFormat = { ...format };
  for (const key of ["bold", "italic", "underline"] as const) {
    if (!out[key] && inked.every((run) => run[key] === true)) out[key] = true;
  }
  return out;
}

/** Whether `text` prints nothing in `language`, as `biTextRuns` trims it for the `.docx`. */
function printsNothing(text: BiText | undefined, language: LanguageMode): boolean {
  if (!text) return true;
  const en = plain(text.en).trim().length === 0;
  const zh = plain(text.zh).trim().length === 0;
  return language === "en" ? en : language === "zh" ? zh : en && zh;
}

/**
 * Render a bilingual value, making each language side editable in place when the IR
 * gave it an edit target.
 *
 * In bilingual mode both sides render but stay *separately* editable, so clicking
 * the Chinese line writes only `zh`. Without a target (derived text such as a marks
 * total) it falls through to plain, non-editable spans.
 */
function richNodes(
  text: BiText | undefined,
  language: LanguageMode,
  edit?: EditTarget,
  ctx?: EditContext,
  /**
   * Supplied only by table cells, so a table walks and types like Word's: Tab between
   * cells, arrows out at the text's edge, one click to type, Enter a new line
   * (`InlineEditable.cell`).
   */
  cellNav?: {
    onTab: (backwards: boolean) => boolean;
    onArrowOut: (direction: ArrowDirection) => boolean;
    onPasteGrid?: (grid: TextGrid, side: "en" | "zh") => boolean;
  },
  /**
   * Render empty sides with a **short** prompt (a table cell cannot absorb a
   * sentence — the long prompt wrapped and changed the measured row height). The
   * field stretches to the cell's width (`fillWidth`) so the whole cell stays the
   * click target while the box stays one line tall.
   */
  compactPlaceholder?: boolean,
  /**
   * Stretch the field to its container's width without shortening the prompt.
   *
   * A table cell wants both (its column is too narrow for a sentence); a source
   * panel's own lines want only this. The label sits alone on a line inside a frame,
   * so the selection rectangle — a sibling at `inset-0` of the paragraph — spans the
   * whole column while the field itself hugs the words: a 589px box over a 53px
   * target, which reads as a control that ignores most of its own clicks.
   *
   * Safe here for the reason a cell is safe and a numbered stem is not: neither
   * carries a list marker, so `inline-block` has no hanging indent to break.
   */
  fillWidth?: boolean,
  /** Empty sides take the quiet prompt (§ `QUIET_PROMPT_STYLES`). */
  quietPrompt?: boolean,
  /** Single-side call whose side prints nothing: its prompt floats (§ `floating`). */
  floatSide?: boolean,
) {
  if (!text) return null;

  const editable = (sideKey: "en" | "zh", placeholder: string, floating = false) => {
    const rendered = runSpans(text[sideKey], sideKey);
    if (!edit || !ctx) return rendered;
    return (
      <InlineEditable
        // Keyed by side: a side moving between flow and float keeps its open editor.
        key={sideKey}
        value={text}
        side={sideKey}
        placeholder={placeholder}
        floating={floating}
        promptTitle={floating ? (sideKey === "zh" ? pm.addChineseLong : pm.addEnglishLong) : undefined}
        selected={ctx.isSelected(edit, sideKey)}
        onSelect={() => ctx.onSelectElement(edit, sideKey)}
        onDeselect={ctx.onClearSelection}
        onCommit={(next) => ctx.onEdit(edit, next)}
        onFlush={(next) => ctx.onEditKeepingSelection(edit, next)}
        onSelectionChange={ctx.onTextSelectionChange}
        keepEditing={ctx.keepEditing}
        fillWidth={compactPlaceholder || fillWidth}
        quietPlaceholder={quietPrompt && !compactPlaceholder}
        onTab={cellNav?.onTab}
        cell={
          cellNav
            ? { onArrowOut: cellNav.onArrowOut, onPasteGrid: cellNav.onPasteGrid }
            : undefined
        }
        // Word's Enter and Backspace between paragraphs and options (k-0200, § `onEnter`).
        fieldKey={editTargetKey(edit)}
        onEnter={ctx.onFieldEnter && !cellNav ? (range) => ctx.onFieldEnter!(edit, sideKey, range) : undefined}
        onJoin={ctx.onFieldJoin && !cellNav ? (direction) => ctx.onFieldJoin!(edit, sideKey, direction) : undefined}
        enterBreaksLine={Boolean(ctx.onFieldEnter) && !cellNav && (ctx.enterBreaksLine ?? enterBreaksLine)(edit)}
        // A paste that reads as questions is offered as questions; a picture is inserted (k-0201).
        onPasted={
          cellNav
            ? undefined
            : ({ html, text, before, side }) => offerPastedQuestions({ html, text }, { target: edit, side, before })
        }
        onPastePicture={(file) => void pastePicture(file, edit)}
        onOpenFraction={ctx.onOpenFraction ? (range) => ctx.onOpenFraction!(edit, sideKey, range) : undefined}
      >
        {rendered}
      </InlineEditable>
    );
  };

  /*
   * The prompt each empty side shows. A cell takes the compact form for the reason
   * `compactPlaceholder` records: the long one wraps and changes the row's height.
   *
   * A middle dot rather than a truncated sentence — it reads as "there is a field
   * here", fits the narrowest figure column at any font size, and cannot be mistaken
   * for content the way an abbreviated instruction ("Add English…") could in a figure
   * column. A quiet field's short prompt is safe: it is grey and sits beside its marker.
   */
  const pm = resolveMessages(PREVIEW_MESSAGES, uiLanguage());
  /** A floating prompt sits beside text, so it takes the short form (long one as its title). */
  const prompt = (sideKey: "en" | "zh", floating = false) => {
    const [long, short] =
      sideKey === "en"
        ? [pm.addEnglishLong, pm.addEnglishShort]
        : [pm.addChineseLong, pm.addChineseShort];
    return compactPlaceholder ? "·" : quietPrompt || floating ? short : long;
  };

  if (language === "en" || language === "zh") {
    return editable(language, prompt(language, floatSide), floatSide);
  }

  // Trimmed, as `biTextRuns` decides what the .docx prints.
  const hasEn = plain(text.en).trim().length > 0;
  const hasZh = plain(text.zh).trim().length > 0;

  // A soft break rather than block elements, so the English half stays on the same
  // line as its list marker — this mirrors the docx, where the two languages share
  // one numbered paragraph separated by `w:br` (§5.4).
  if (hasEn && hasZh) {
    return (
      <>
        {editable("en", prompt("en"))}
        <br key="br" />
        {editable("zh", prompt("zh"))}
      </>
    );
  }
  if (!edit || !ctx) return editable(hasZh ? "zh" : "en", "");

  /*
   * One side prints nothing, so its prompt floats after the line instead of opening one:
   * the page then measures what Word prints. Both empty: English holds the line Word's
   * empty paragraph does.
   */
  const shown = hasZh ? "zh" : "en";
  const floated = shown === "zh" ? "en" : "zh";
  // An empty field that fills its width leaves no line end to float from: English only.
  const widthFilled = !hasEn && !hasZh && (compactPlaceholder || fillWidth);
  return (
    <>
      {editable(shown, prompt(shown))}
      {!widthFilled && editable(floated, prompt(floated, true), true)}
    </>
  );
}

/**
 * A paragraph made of several fields joined by derived wording (`TextNode.segments`): a
 * scheme point with its `/` alternatives, "Level 1: " and its descriptor. Each field is
 * its own editable span; the wording between them is plain text, never editable.
 */
function segmentNodes(
  segments: NonNullable<TextNode["segments"]>,
  language: LanguageMode,
  ctx: EditContext,
  quietPrompt: boolean,
) {
  /*
   * A side that prints nothing (no pieces, or every piece empty) opens no line: only its
   * first field renders, its prompt floating (§ `richNodes`), as the .docx prints the
   * other side alone. Keyed throughout so a field keeps its open editor as it lands.
   */
  const blank = (key: "en" | "zh") =>
    segments[key].every(
      (segment) => plain("runs" in segment ? segment.runs : segment.value[key]).trim().length === 0,
    );
  const side = (key: "en" | "zh", float = false) => {
    const first = segments[key].findIndex((segment) => !("runs" in segment));
    return (
      <Fragment key={key}>
        {segments[key].map((segment, index) =>
          float && index !== first ? null : (
            <Fragment key={`${key}-${index}`}>
              {"runs" in segment
                ? runSpans(segment.runs, `${key}-${index}`)
                : richNodes(segment.value, key, segment.edit, ctx, undefined, undefined, false, quietPrompt, float)}
            </Fragment>
          ),
        )}
      </Fragment>
    );
  };
  if (language === "en") return side("en");
  if (language === "zh") return side("zh");
  const enBlank = blank("en");
  const zhBlank = blank("zh");
  if (!enBlank && !zhBlank) {
    return (
      <>
        {side("en")}
        <br key="br" />
        {side("zh")}
      </>
    );
  }
  return enBlank && !zhBlank ? (
    <>
      {side("zh")}
      {side("en", true)}
    </>
  ) : (
    <>
      {side("en")}
      {side("zh", true)}
    </>
  );
}

/*
 * Only the text that stands for a whole item (a stem, heading, note, title) keeps the
 * full blue prompt. Everything that hangs under a question's stem is quiet (short, grey)
 * so an empty question still reads as its shape; table cells keep their own "·".
 */
const QUIET_PROMPT_STYLES: ReadonlySet<NodeStyle> = new Set<NodeStyle>([
  "MCQ Option",
  "Statement",
  "Sub-question",
  "Sub-sub-question",
  "Table Caption",
  "Image Caption",
  "Answer",
  "Marking Scheme",
]);

/*
 * Paper styles carry no vertical margin.
 *
 * The .docx sets every paragraph to a fixed 12pt line with `w:before`/`w:after` of zero
 * (see `export/docx/styles.ts`), mirroring the reference paper, so the preview must not
 * add margins of its own: a `mt-3` here is a gap that exists on screen and not in Word,
 * and the paginator measures the screen — every such margin is a page that breaks in the
 * wrong place. Font size and leading come from `.paper`, which pins both to the exported
 * values; only the size *deltas* (title, headings, captions) are named here.
 */
const STYLE_CLASS: Record<string, string> = {
  "Worksheet Title": "text-center font-bold paper-line-16",
  Instructions: "italic",
  "Section Heading": "font-bold paper-line-14",
  "Question Stem": "",
  /*
   * No margin of their own, for the same reason the sub-question styles below carry
   * none: the indent is list geometry, and list geometry is what exports.
   *
   * These carried `ml-8` *on top of* the `paddingLeft` derived from
   * `STATEMENT_LIST_INDENT` / `OPTION_LIST_INDENT`, so both blocks sat 32px right of
   * where Word puts them — invisible until compared against a real paper, and wrong for
   * pagination, which measures these boxes. It also defeated the statement indent
   * itself: a statement marker is meant to start exactly where the stem's text starts,
   * and no value of `left`/`hanging` can land there while a class adds 32px underneath.
   */
  Statement: "",
  "MCQ Option": "",
  /*
   * No margin of their own: a part's indent comes from the list geometry.
   *
   * These carried `ml-6` / `ml-12` *on top of* the `paddingLeft` derived from
   * `QUESTION_LIST_INDENTS`, so every part and sub-part was indented twice — once by the
   * numbering the export uses and again by a class the export knows nothing about. The
   * preview therefore started (a) and (i) further right than Word does and wrapped their
   * text earlier, which is half of why long parts broke lines in the wrong places.
   *
   * A part with no `listRef` (a continuation paragraph) is positioned by `node.indent`
   * instead, which the registry sets from the same constants.
   */
  "Sub-question": "",
  "Sub-sub-question": "",
  Marks: "text-right",
  "Table Caption": "text-center italic paper-line-10",
  "Image Caption": "text-center italic paper-line-10",
  Answer: "font-bold text-red-700 dark:text-red-400",
  // The document's answer colour (`model/answerColour.ts`), set on each sheet as `--answer-colour`.
  "Marking Scheme": "text-[color:var(--answer-colour,#4a30c2)] ml-4",
  Body: "",
};

/** Shown once in bilingual mode, in English (§ `marksRuns` in the .docx exporter). */
function marksLabel(marks: number, language: LanguageMode): string {
  const en = `(${marks} ${marks === 1 ? "mark" : "marks"})`;
  return language === "zh" ? `（${marks}分）` : en;
}

/**
 * "(4 marks)" sits at the right-hand end of the paragraph's **last line** — the
 * .docx's right tab stop. No CSS property expresses that (`float:right` lands on the
 * first line with room and overprints when it drops; `text-align-last: justify`
 * stretches word spacing), so reserving and placing are separated:
 *
 * - an **invisible twin** of the label rides inline at the end of the text — in flow,
 *   it shortens only the actual last line and reserves exactly the label's width;
 * - the **visible copy is pinned `bottom: 0; right: 0`** in the (already relative)
 *   paragraph.
 *
 * When the marks don't fit, the twin wraps and carries the last word with it — Word's
 * behaviour. `aria-hidden` on the twin; both copies `nowrap`.
 */
function MarksTrail({
  label,
  blankLines,
  column = false,
  tabbed = false,
  ownLine = false,
}: {
  /** "(4 marks)", or a scheme's `trail` (§ `TextNode.trail`) — the same placement. */
  label: string;
  blankLines: number;
  /**
   * The line it anchors to holds a typed tab. Word sets the label behind a tab of its
   * own, and a tab is a place the line may break: text the typed tab pushed to the
   * margin stays there and only the label moves down (§ `layoutTabs`).
   */
  tabbed?: boolean;
  /**
   * The paragraph keeps a Marks column clear (`TextNode.marksColumn`, its right padding):
   * the label sits in that column on the paragraph's *first* line (HKEAA), so no line
   * reserves anything for it.
   */
  column?: boolean;
  /** The IR put the label on a line of its own (`TextNode.trailOwnLine`): always the extra line. */
  ownLine?: boolean;
}) {
  const labelRef = useRef<HTMLSpanElement>(null);
  /*
   * Whether the label needs a line of its own. Only the trailing-break case: the twin
   * sits *after* the breaks (it cannot ride inside the contenteditable), so it
   * protects nothing on the lifted-to line. The anchor line is measured, and when the
   * label cannot fit beside its last character the trail renders an explicit extra
   * line \u2014 the same line Word's wrap produces.
   */
  const [needsOwnLine, setNeedsOwnLine] = useState(false);

  useLayoutEffect(() => {
    if (ownLine && !column) {
      setNeedsOwnLine(true);
      return;
    }
    if (blankLines === 0 || column) {
      setNeedsOwnLine(false);
      return;
    }
    const visibleLabel = labelRef.current;
    // The trail's own wrapper is an inline span; the box to measure against is the
    // paragraph that owns the line — the nearest block ancestor.
    const paragraph = visibleLabel?.closest('p');
    if (!visibleLabel || !paragraph) return;

    /*
     * The last character of the *text* (twin, label and trailing blank lines
     * excluded), against the **label's own width without the twin's em gap** \u2014 Word's
     * tab needs exactly the label, and the em pushed a borderline paragraph the .docx
     * kept on one line. Position-independent: measuring the label's own position
     * would un-push after every push and loop.
     */
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT, {
      // A floating prompt prints nothing, so it is not the line's last character; nor is
      // an open field's caret line (`CARET_LINE_ATTR`), the blank line's zero-width space.
      acceptNode: (node) =>
        node.parentElement?.closest('[data-marks-trail], [data-floating-prompt], [data-caret-line]')
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    });
    let lastText: Text | undefined;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if ((node.textContent ?? '').trim().length > 0) lastText = node as Text;
    }
    if (!lastText) {
      setNeedsOwnLine(false);
      return;
    }
    // The last *visible* character. The node's own tail can be the trailing `\n`
    // itself (newline is run text), and a newline's rect sits on the blank line it
    // opens — measuring it would report the empty line's left edge and never push.
    const content = lastText.textContent ?? '';
    const end = content.replace(/\s+$/, '').length;
    const range = document.createRange();
    range.setStart(lastText, Math.max(0, end - 1));
    range.setEnd(lastText, end);
    const lastCharRect = range.getBoundingClientRect();
    const paragraphRect = paragraph.getBoundingClientRect();
    const room = visibleLabel.getBoundingClientRect().width;
    setNeedsOwnLine(lastCharRect.right + room > paragraphRect.right + 0.5);
  });

  return (
    <span data-marks-trail>
      {/*
        The extra line the label sits on when the anchor line is full \u2014 rendered only
        then, so the ordinary case keeps its height. Word produces the same line by
        wrapping the (unbreakable \u2014 \u00a7 `marksText`) label at the same width.
      */}
      {needsOwnLine && <br aria-hidden />}
      {tabbed && !column && <wbr />}
      {/*
        The reserve can only ride at the very end of the inline flow: the text is owned by
        a contenteditable (`InlineEditable`), and injecting a sibling inside it would put
        React in charge of nodes the browser is mutating (\u00a7 a contenteditable is an
        uncontrolled input). So when the text ends in hard breaks the reserve lands on the
        trailing blank line and shortens *that* \u2014 harmless, since nothing is written there.
      */}
      <span className="whitespace-nowrap" aria-hidden style={{ visibility: "hidden" }}>
        {/*
          An em space (U+2003), spelled as an escape because an invisible character
          cannot be seen to be load-bearing. It must not be a plain space: the twin
          abuts the text's own inline content and HTML collapses a space at that
          boundary, so the gap would vanish and the marks could butt against the last
          word. It rides inside the hidden twin, so it reserves room without printing.
        */}
        {/* In a Marks column the label has its own room: a zero-width space only holds
            the line open, as the twin does, and reserves no width on it. */}
        {column ? "\u200b" : `\u2003${label}`}
      </span>
      <span
        ref={labelRef}
        className="absolute right-0 whitespace-nowrap"
        style={{
          /*
           * `bottom: 0` is the paragraph's last line \u2014 which is an *empty* one when the
           * text ends in hard breaks. Lifting by one line-height per trailing blank line
           * puts the label back on the last line that says something, while the blank
           * lines still print as the vertical space they are. When the label takes its
           * own line the same lift lands it there \u2014 the extra line grew the paragraph
           * by one, so `blankLines` up from the bottom is now the line after the text,
           * exactly where Word's wrap puts it.
           *
           * `lh` resolves against this element's own computed line-height, so it stays
           * correct on the styles that scale their exact line box (\u00a7 `exact` does not
           * grow) instead of assuming the 12pt body grid.
           */
          ...(column ? { top: 0 } : { bottom: blankLines ? `${blankLines}lh` : 0 }),
        }}
      >
        {label}
      </span>
    </span>
  );
}

/**
 * What the docked format toolbar says it is acting on.
 *
 * The bar sits at the top of the column rather than beside its subject, so it has to
 * name it — a toolbar in a fixed place with no label leaves the user guessing which of
 * several selectable things it will change.
 */
const TARGET_NAME: Record<EditTarget["kind"], TextKey<typeof PREVIEW_MESSAGES>> = {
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
function runFormatToTextFormat(run: RunFormat): TextFormat {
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
 * The `w:ind` geometry of each numbered level, in twips — the same numbers the docx
 * numbering writes. Word's model: text column at `left`, marker alone pulled back by
 * `hanging`, every wrapped line at `left`. CSS `text-indent` is a different shape
 * (first line only), hence `padding-left` + absolutely positioned marker.
 */
/*
 * The same twips `export/docx/numbering.ts` writes into `w:ind`, taken from the one
 * definition in `model/numbering.ts` rather than restated — the paginator measures these
 * boxes, so a preview on different geometry breaks pages where Word will not.
 */
export const listIndentTwips = (
  scheme: ListIndentScheme,
): Record<string, { left: number; hanging: number }> => ({
  'question:0': scheme.question[0],
  'question:1': scheme.question[1],
  'question:2': scheme.question[2],
  'option:0': scheme.option,
  'statement:0': scheme.statement,
});

/** The fallback for a ctx-less render; the editor always supplies the document's own. */
const DEFAULT_INDENT_TWIPS = listIndentTwips(DEFAULT_LIST_INDENTS);

/** Twips to points, the unit the preview lays the paper out in. */
const TWIPS_PER_PT = 20;

type EditHandler = (target: EditTarget, next: BiText) => void;

/** Everything the editable spans need, bundled so it threads through one prop. */
export interface EditContext {
  onEdit: EditHandler;
  /**
   * Commit text **without** ending the selection — used to flush typing that has not
   * been committed yet before the toolbar formats a range of it.
   *
   * Separate from `onEdit` because that one clears `selectedElement` (an edit normally
   * *is* the end of the interaction), and clearing it here would take the toolbar away
   * mid-gesture, before the click that opened it could act.
   */
  onEditKeepingSelection: EditHandler;
  onSelectElement: (target: EditTarget, side: "en" | "zh") => void;
  /**
   * Word's Enter in an open field (k-0200): the move to make once the field closes (a
   * paragraph splits, an option hands over to the next), or `undefined` where Enter
   * finishes the field. Absent on read-only and key-only paths.
   */
  onFieldEnter?: (
    target: EditTarget,
    side: "en" | "zh",
    range: { start: number; end: number },
  ) => (() => void) | undefined;
  /**
   * Whether Enter is a line break in `target` (`InlineEditable.enterBreaksLine`); absent
   * reads `fieldEnter.ts:enterBreaksLine`. A view that lays a field out its own way says so.
   */
  enterBreaksLine?: (target: EditTarget) => boolean;
  /** Word's Backspace at a paragraph's start / Delete at its end: join it to its neighbour. */
  onFieldJoin?: (
    target: EditTarget,
    side: "en" | "zh",
    direction: "backward" | "forward",
  ) => (() => void) | undefined;
  onClearSelection: () => void;
  isSelected: (target: EditTarget, side: "en" | "zh") => boolean;
  /**
   * The characters selected inside the field being edited, so the format toolbar can
   * act on a range rather than on the whole element (§ per-run formatting).
   *
   * `undefined` means no range — a caret, or no open editor — and the toolbar falls
   * back to formatting the element as a whole, which is still the right default for
   * "make this whole heading bigger".
   */
  textSelection?: TextSelection;
  onTextSelectionChange?: (selection: TextSelection | undefined) => void;
  /** A tap on a stacked fraction in an open field: open it to edit (k-0479). */
  onOpenFraction?: (target: EditTarget, side: "en" | "zh", range: { start: number; end: number }) => void;
  /** True while a toolbar click is in flight, so the field must not close on blur. */
  keepEditing?: boolean;
  /**
   * The document's list geometry as a `definition:level` map (§ `listIndentScheme`) —
   * the exam paper renders on its own. Absent falls back to the default scheme.
   */
  listIndents?: Record<string, { left: number; hanging: number }>;
  /**
   * The table cell being worked in, and how to change it.
   *
   * The sidebar's table panel is structure-only (§tables): its align, merge and
   * insert-row-above verbs all need a subject, and the subject is chosen here, on the
   * page, because that is where a table is legible at full width. So the page reports
   * the cell and the panel acts on it — the alternative was the panel rendering its own
   * grid of inputs, which is what made a 13-row table 26 tiny fields in a 380px column.
   */
  activeCell?: { blockId: string; cellId: string };
  onActivateCell?: (cell: { blockId: string; cellId: string }) => void;
  /**
   * Open the page's right-click menu for a component (§ PageContextMenu). The render
   * site resolves what was clicked and hands the payload over — never a DOM walk.
   * Absent on read-only paths, which lets the browser's own menu through there.
   * Returns whether a menu opened (one with nothing to offer does not).
   */
  contextMenu?: (payload: PageMenuPayload, at: { x: number; y: number }) => boolean;
  /**
   * A rectangular run of cells swept by dragging across the table — Excel's selection,
   * for the panel's bulk verbs (align every caught cell at once). Corner ids, not
   * positions, so the live table re-derives the rectangle (§ `cellsInRange`).
   */
  cellSelection?: { blockId: string; anchorId: string; focusId: string };
  onSelectCells?: (
    selection: { blockId: string; anchorId: string; focusId: string } | undefined,
  ) => void;
  /**
   * Dragging a table's column boundaries on the page.
   *
   * Separate from `resize` (pictures) and `resizeRows` (answer lines) because it names a
   * *boundary inside* a block rather than the block itself, and its unit is a fraction of
   * the table rather than pixels or a count of lines. Folding it into either would need an
   * index whose meaning depends on what kind of thing the id happens to point at.
   *
   * Omitted when the host passes no handler, which keeps the print path, the read-only
   * preview and the page-rail thumbnails free of handles.
   */
  tableColumns?: {
    /** Preview zoom, so a pointer delta converts back to page pixels. */
    scale: number;
    onResizeColumn: (
      blockId: string,
      index: number,
      delta: number,
      columnCount: number,
    ) => void;
    /** An outer edge, moved by a fraction of the content width. */
    onResizeEdge: (blockId: string, side: 'left' | 'right', delta: number) => void;
    /** A floor on one row's height, in twips. */
    onResizeRow: (blockId: string, index: number, twips: number) => void;
  };
  /**
   * Adding and removing rows and columns on the page.
   *
   * Separate from `tableColumns` because these are *structural* — they change what the
   * table is, not how big it is — and a host may reasonably offer one without the other:
   * the print path and the thumbnails take neither, while a future read-only-but-resizable
   * preview could take the drags alone.
   */
  tableGrid?: {
    scale: number;
    onInsertRow: (blockId: string, index: number) => void;
    onRemoveRow: (blockId: string, index: number) => void;
    onInsertColumn: (blockId: string, index: number) => void;
    onRemoveColumn: (blockId: string, index: number) => void;
  };
  /**
   * Adding/removing a cover's instruction lines on the page. Structural like
   * `tableGrid`; a read-only preview takes neither. Instructions only — the other
   * regions' line counts are the paper's identity.
   */
  coverLines?: {
    onAdd: (afterId?: string) => void;
    onRemove: (lineId: string) => void;
  };
  /**
   * Resizing a picture on the page.
   *
   * Separate from the text selection above because a block has no language side: a
   * diagram is one object, not an English half and a Chinese half, so folding it into
   * `selectedElement` would need a meaningless `side` and would let the format toolbar
   * point at something with no text to format.
   *
   * Omitted when the host passes no resize handler, which is what keeps a read-only
   * preview free of handles.
   */
  resize?: {
    /** Preview zoom, so a pointer delta converts back to page pixels. */
    scale: number;
    /** The text column in page pixels — the widest a block may be dragged. */
    maxWidthPx: number;
    selectedBlockId?: string;
    onSelectBlock: (blockId: string) => void;
    onResizeBlock: (blockId: string, widthPx: number) => void;
    /**
     * Open a block's own editor — double-clicking a diagram on the page opens the
     * drawing canvas. Absent when the host provides no editor to open, which is what
     * keeps a plain uploaded picture from advertising an action it does not have.
     */
    onOpenBlock?: (blockId: string) => void;
  };
  /**
   * Extending answer lines and spacers on the page.
   *
   * Separate from `resize` above because the two address different things in different
   * units: `resize` sizes a *block* inside a question by width, these size a *layout
   * element* by a count of lines or points. Sharing one handler would mean an id whose
   * meaning depends on which kind of element it happens to name.
   *
   * Selection is deliberately not separate — a layout element is already selectable on
   * the page (that is what arms Delete for it), so the handles simply appear on the
   * element that selection already points at.
   */
  resizeRows?: {
    /** Preview zoom, so a pointer delta converts to page pixels. */
    scale: number;
    selectedElementId?: string;
    onSelectElement: (elementId: string) => void;
    onResizeRows: (elementId: string, value: number) => void;
    /**
     * Page pixels this element could still grow into before its sheet is full.
     *
     * Read at pointer-down rather than passed as a number, because the blocks that
     * carry the handles are built before this render's pagination has run — see
     * `slackRef`.
     */
    slackFor: (elementId: string) => number;
  };
  /**
   * Selecting and resizing a graph answer space (§ `AnswerGraphNode.owner`). Its own
   * entry because it addresses a question leaf, not a layout element or a block, in
   * whole 12pt lines. Absent on read-only paths, which keeps them free of handles.
   */
  answerGraph?: AnswerGraphPageControls;
}

/**
 * Per-element overrides as inline CSS.
 *
 * Only what the teacher set is emitted, so the Tailwind class for the named style
 * still supplies everything else — the same layering the .docx uses, which is what
 * keeps the two in agreement.
 */
function formatStyle(format: TextFormat | undefined): React.CSSProperties {
  if (!format) return {};
  return {
    /*
     * An enlarged element needs a line box to match, or it overprints the line above.
     *
     * The page runs on a fixed 12pt line with no paragraph spacing (§ one fixed line),
     * and a 28pt title drawn into a 12pt box spills over its neighbours — three cover
     * title lines landed on top of each other. The exporter already restates `w:line`
     * from `exactLineFor()` whenever `fontSize` is set (`formatParagraphProps`); this is
     * the same rule in the same place for the page, so the two agree and the paginator
     * measures the height Word will print.
     */
    ...(format.fontSize !== undefined
      ? {
          fontSize: `${format.fontSize}pt`,
          // `exactLineFor`'s rule exactly: at or under 11pt stays on the shared 12pt
          // line (the exporter emits `w:line="240"` for those); only larger text grows
          // its box. The bare ratio shrank a 10pt line to 10.9pt — a box Word never
          // prints, which the paginator would then measure.
          lineHeight: format.fontSize <= 11 ? "12pt" : 12 / 11,
        }
      : {}),
    ...(format.bold !== undefined
      ? { fontWeight: format.bold ? 700 : 400 }
      : {}),
    ...(format.italic !== undefined
      ? { fontStyle: format.italic ? "italic" : "normal" }
      : {}),
    ...(format.underline !== undefined
      ? { textDecoration: format.underline ? "underline" : "none" }
      : {}),
    ...(format.align ? { textAlign: format.align } : {}),
    ...(format.color ? { color: `#${format.color}` } : {}),
    ...(format.spaceBefore !== undefined
      ? { marginTop: `${format.spaceBefore}pt` }
      : {}),
    ...(format.spaceAfter !== undefined
      ? { marginBottom: `${format.spaceAfter}pt` }
      : {}),
    ...(format.fonts
      ? {
          fontFamily: `${cssFontFamilies(format.fonts)}, serif`,
        }
      : {}),
  };
}

function TextNodeView({
  node,
  language,
  ctx,
}: {
  node: TextNode;
  language: LanguageMode;
  ctx?: EditContext;
}) {
  // The document's own geometry when a ctx supplies it (the exam paper differs);
  // the default scheme otherwise (§ `listIndentScheme`).
  const indentMap = ctx?.listIndents ?? DEFAULT_INDENT_TWIPS;
  const listIndent = node.listRef
    ? (indentMap[`${node.listRef.definition}:${node.listRef.level}`] ??
      indentMap['question:0'])
    : undefined;

  /*
   * HTML drops the line box after a block's final <br>, but Word prints the empty line
   * a trailing hard break opens — and `pushGap` counts that break *as* the separating
   * gap, so without a filler the text sits flush on what follows and the paginator
   * measures one line short of the .docx. One extra <br> materializes exactly the
   * collapsed line. A marks-bearing paragraph already holds it open (the hidden twin
   * rides at the very end of the inline flow), so the filler would add a line there.
   * The tail side mirrors what `richNodes` renders last in the flow: an empty Chinese
   * side's prompt floats, so English ends the line.
   */
  const tailRuns =
    language === "bilingual"
      ? plain(node.text.zh).trim().length > 0
        ? node.text.zh
        : node.text.en
      : node.text[language];
  const trailText =
    node.marks !== undefined
      ? marksLabel(node.marks, language)
      : node.trail
        ? trailLabel(node.trail, language)
        : "";
  const trailingBreakFiller = !trailText && trailingBlankLines(tailRuns) > 0;
  /*
   * The blank line a trailing hard break opens is the paragraph's, not its field's: the
   * idle field ends with the words, and the line below is the filler's or the marks
   * label's. A click there landed on no field, so the line could be seen but never
   * reached to delete (k-0468). It opens the field at its end, which is that line.
   */
  const blankTail = trailText ? trailingBlankLines(marksAnchorRuns(node.text, language)) : trailingBlankLines(tailRuns);
  const openAtBlankTail =
    ctx && node.edit && blankTail > 0
      ? (event: React.MouseEvent<HTMLParagraphElement>) => {
          const fields = event.currentTarget.querySelectorAll<HTMLElement>('[data-field-key][role="textbox"]');
          const field = fields[fields.length - 1];
          if (!field || field.contains(event.target as Node)) return;
          const rects = field.getClientRects();
          const lastLine = rects[rects.length - 1];
          if (!lastLine || event.clientY <= lastLine.bottom) return;
          event.stopPropagation();
          field.dispatchEvent(new CustomEvent(OPEN_FIELD_EVENT, { detail: { at: "end" } }));
        }
      : undefined;
  /*
   * A text that prints nothing in this language still prints a paragraph in Word — the
   * "1." or "A." line of a 中文-only stem in an English copy — and the marker is drawn
   * out of flow, so without a filler the paragraph collapsed to nothing here. Editing, the
   * field's "Add English" prompt holds that line; a measuring copy (the `.docx` breaks,
   * the anonymised copy's preview) or a field-less paragraph has no prompt, and measured a
   * line short of both the editor and the export (k-0263). A zero-width space, as an empty
   * table cell has: it holds the line and prints nothing.
   */
  const emptyLineFiller = !trailText && !(ctx && node.edit) && printsNothing(node.text, language);

  return (
    <p
      className={`${STYLE_CLASS[node.style] ?? ""} relative`}
      // Marks this paragraph as the one carrying a *boundary* gap, so the sheet-leading
      // rule can drop it (§ `.leads-sheet` in `globals.css`). Keyed on the IR's own flag
      // rather than on the presence of `spaceBefore`: spacing a teacher authored is
      // theirs to keep, and must survive at the top of a page.
      data-gap-carrier={node.boundaryGap ? "" : undefined}
      // Tab types a tab here (`RichTextEditable.tabInserts`), and its tabs go to these
      // stops (`layoutTabs`). Only a text paragraph: an MC option or a band field is
      // already laid out with tab stops of its own, so Tab keeps moving on there.
      data-tab-host=""
      data-tab-stops={node.format?.tabStops?.length ? JSON.stringify(node.format.tabStops) : undefined}
      // The marks ride a right stop at the margin in the .docx (`textNodeXml`), and Word
      // starts its default stops only after the last custom one: a typed tab here goes
      // to that stop, so the page lays it out the same way.
      data-tab-marks={
        (node.marks !== undefined || trailText) && node.marksColumn === undefined ? "" : undefined
      }
      // The page-side half of the panel-row link: a sidebar row naming this target
      // scrolls here (§ `scrollPageTo`). The panel's own controls carry the same key
      // as `data-edit-target`; a distinct attribute so neither query doubles.
      data-page-target={node.edit ? editTargetKey(node.edit) : undefined}
      // A line only made to be typed in (an empty mark point) never reaches paper.
      data-print-hide={node.editOnly ? "" : undefined}
      onClick={openAtBlankTail}
      // The Word reflex: right-click offers this paragraph's own verbs. Only where an
      // edit target names it — derived text (marks totals, numbers) bubbles to the
      // question's box and gets the question's menu (§ `ItemBody`).
      onContextMenu={
        ctx?.contextMenu && node.edit
          ? (event) => {
              event.preventDefault();
              event.stopPropagation();
              ctx.contextMenu!(
                { kind: "text", target: node.edit! },
                { x: event.clientX, y: event.clientY },
              );
            }
          : undefined
      }
      style={{
        ...(node.indent ? { marginLeft: `${node.indent / 20}pt` } : undefined),
        // The Marks column (`w:ind w:right`): the text stops short of it; the label,
        // pinned `right: 0` on the padding box, lands inside it.
        ...(node.marksColumn ? { paddingRight: `${node.marksColumn / 20}pt` } : undefined),
        /*
         * Word's `w:ind`, expressed directly: the whole paragraph sits at `left`, and
         * the marker hangs back into the margin (drawn absolutely, below). *No*
         * `text-indent` — that moves only the first line, which is what made line 1
         * start left of every other line and read as "the second line is indented".
         */
        ...(listIndent
          ? { paddingLeft: `${listIndent.left / TWIPS_PER_PT}pt` }
          : undefined),
        // Applied last so a deliberate override beats the style default.
        ...formatStyle(node.format),
        // The document's line spacing (k-0468): the very box the .docx states for this
        // paragraph, from its style and size (§ `spacedLineTwips`), so the paginator
        // measures the height Word prints.
        ...(node.lineSpacing !== undefined
          ? { lineHeight: `${spacedLineTwips(node.style, node.format?.fontSize, node.lineSpacing) / 20}pt` }
          : undefined),
      }}
    >
      {listIndent && node.listRef && (
        /*
         * The marker is derived, never stored, so it always matches the export.
         *
         * Positioned out of the flow rather than sitting at the head of the text: an
         * in-flow marker has to be pulled left by `text-indent`, which drags the whole
         * first *line* with it. Taking it out of the flow moves the number alone and
         * leaves every line of the paragraph flush at `left`, exactly as Word lays a
         * `w:hanging` list out and as the reference paper prints.
         */
        <span
          className="absolute font-medium"
          style={{ left: `${(listIndent.left - listIndent.hanging) / TWIPS_PER_PT}pt` }}
        >
          {node.listRef.marker}
        </span>
      )}
      {node.segments && ctx
        ? segmentNodes(node.segments, language, ctx, QUIET_PROMPT_STYLES.has(node.style))
        : richNodes(
            node.text,
            language,
            node.edit,
            ctx,
            undefined,
            undefined,
            /*
             * A source panel's own lines claim their whole line as the click target.
             *
             * They sit alone above and below a frame, so the selection rectangle — a
             * sibling at the paragraph's `inset-0` — spanned the full column while the
             * field hugged the words: a 589px box over a 53px target. Every other
             * paragraph is exempt, because its box really is the text column.
             */
            node.edit?.kind === "sourceLabel" || node.edit?.kind === "sourceFootnote",
            QUIET_PROMPT_STYLES.has(node.style),
          )}
      {emptyLineFiller && <span aria-hidden>{"\u200B"}</span>}
      {trailingBreakFiller && <br aria-hidden />}
      {trailText && (
        <MarksTrail
          label={trailText}
          // Trailing hard breaks print, but the marks must not hang on an empty final
          // line. Counted from the text actually being shown, so a language mode that
          // renders only one side counts that side's breaks.
          blankLines={trailingBlankLines(marksAnchorRuns(node.text, language))}
          column={node.marksColumn !== undefined}
          tabbed={hasTab(marksAnchorRuns(node.text, language))}
          ownLine={node.trailOwnLine === true && node.marks === undefined}
        />
      )}
    </p>
  );
}

/**
 * A diagram on the page, drawn as live SVG rather than as the exported PNG.
 *
 * It stays sharp at any preview zoom, and it comes out of the very same renderer the
 * .docx exporter rasterizes — so what is on the page cannot disagree with what prints.
 * Its own component because it needs the worksheet font pair from the store, and a
 * hook cannot live inside `NodeView`'s branch.
 */
/**
 * A block's caption, on whichever side it prints.
 *
 * One helper for all three block kinds, so a caption cannot end up above the diagram and
 * below the table by accident. Returns nothing when there is no caption — a block without
 * one reserves no space at all, which is what keeps the caption genuinely optional rather
 * than an empty line every picture has to carry.
 */
function BlockCaption({
  node,
  side,
  style,
  language,
  ctx,
}: {
  node: { caption?: BiText; captionPlacement: CaptionPlacement; captionEdit?: EditTarget };
  side: CaptionPlacement;
  style: 'Image Caption' | 'Table Caption';
  language: LanguageMode;
  ctx?: EditContext;
}) {
  if (!node.caption || node.captionPlacement !== side) return null;
  return (
    <p className={STYLE_CLASS[style]}>
      {richNodes(
        node.caption,
        language,
        node.captionEdit,
        ctx,
        undefined,
        undefined,
        undefined,
        QUIET_PROMPT_STYLES.has(style),
      )}
    </p>
  );
}

/**
 * How a figure sits in the content column, as the CSS equivalent of `w:jc` on the
 * picture's paragraph.
 *
 * `text-align` rather than a flex or `mx-auto` rule, because that is the property Word's
 * `w:jc` actually maps to — the picture is an inline box in a paragraph, and centring it
 * any other way would place it correctly on screen while the `.docx` used a different
 * mechanism. `mx-auto` in particular reads as "centre" whatever `align` says, which is
 * why neither figure carries it any more.
 */
/**
 * A picture's line box: the `.docx` puts it alone in an auto-spaced paragraph that is
 * exactly its height (LibreOffice measures it so). A margin or the strut's descent here
 * made every figure taller on the page than in the file, so the sheets broke earlier.
 */
const PICTURE_BOX: React.CSSProperties = { lineHeight: 0 };

function figureAlignClass(align: TableAlign): string {
  return align === "center" ? "text-center" : align === "right" ? "text-right" : "text-left";
}

/**
 * A box as wide as its figure, placed where the figure alone would sit (by the figure's own
 * `align`), so a label inside it starts at the figure's left edge (k-0555,
 * `render/figureLabel.ts`). The `.docx` reaches the same place with a left indent.
 */
function figureBoxStyle(align: TableAlign): React.CSSProperties {
  return {
    width: "fit-content",
    maxWidth: "100%",
    marginLeft: align === "left" ? 0 : "auto",
    marginRight: align === "right" ? 0 : "auto",
    textAlign: "left",
  };
}

/**
 * A table cell whose text is a diagram's number over its picture (§ `TableNodeCell.labelAtImage`):
 * both in one box as wide as the picture, centred as the picture always is in a cell, so the
 * number starts at the picture's left edge. Any other cell renders exactly as before.
 */
function LabelAtImageBox({ on, children }: { on?: true; children: React.ReactNode }) {
  if (!on) return <>{children}</>;
  return <div style={figureBoxStyle("center")}>{children}</div>;
}

/** A figure grid cell's box (§ `OptionRowNode.figureLabels`): placed as its figure is. */
function figureLabelBox(cell: RenderNode[]): React.CSSProperties {
  const figure = cell.find(
    (child): child is Extract<RenderNode, { kind: "image" | "diagram" }> =>
      child.kind === "image" || child.kind === "diagram",
  );
  return figureBoxStyle(figure?.align ?? "center");
}

function DiagramNodeView({
  node,
  language,
  ctx,
}: {
  node: Extract<RenderNode, { kind: "diagram" }>;
  language: LanguageMode;
  ctx?: EditContext;
}) {
  const fonts = useWorksheetStore((s) => s.worksheet.fonts);

  // Rendered at the stored size and then scaled to whatever the drag is showing, so an
  // in-flight resize does not re-run the SVG renderer on every pointer move — the
  // geometry is unchanged, only the box it fills is.
  //
  // Memoised on exactly the four inputs, because the string is handed to
  // `dangerouslySetInnerHTML`: a fresh-but-identical string makes React replace the
  // markup, so the browser reparses and re-lays-out the whole SVG. Unmemoised that
  // happened on every ancestor render — every hover, every marquee frame — which is the
  // one case where re-running a pure function is not the expensive half.
  const svg = useMemo(
    // Shared with the draw canvas's Preview (`render/diagramPage.ts`).
    () =>
      diagramNodeSvg(
        { diagram: node.diagram, widthPx: node.widthPx, heightPx: node.heightPx, answers: node.answers },
        language,
        fonts,
      ),
    [node.diagram, node.widthPx, node.heightPx, language, fonts, node.answers],
  );

  const picture = (
    <div
      className="inline-block h-full w-full"
      style={{ lineHeight: 0 }}
      role="img"
      aria-label={
        // i18n-ignore: alt text of the printed diagram
          plain(node.altText.en) || plain(node.altText.zh) || "Economics diagram"
      }
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );

  // No caption either side: a diagram's words are `diagram.title`, drawn inside the SVG
  // above and rasterized into the same PNG on export. The page must show exactly what
  // Word will print, so there is nothing to add around the picture here.
  //
  // Exactly the picture's height, as the `.docx`'s picture paragraph is: no margin, and
  // `lineHeight: 0` so the line's strut adds no descent under it (§ `PICTURE_BOX`).
  return (
    <div className={figureAlignClass(node.align)} style={PICTURE_BOX}>
      <SizedBlock
        blockId={node.blockId}
        widthPx={node.widthPx}
        heightPx={node.heightPx}
        ctx={ctx}
        fallbackWidth
        openable
      >
        {picture}
      </SizedBlock>
    </div>
  );
}

/**
 * A picture on the page, resizable when the host allows editing.
 *
 * Two renderings of the same block rather than one that conditionally grows handles,
 * because a read-only preview (and the print output) must contain no interactive chrome
 * at all — not hidden chrome, none. `fallbackWidth` keeps the diagram's original
 * fixed-width wrapper for that path, since an SVG told to fill `100%` of an unsized box
 * would collapse.
 */
function SizedBlock({
  blockId,
  widthPx,
  heightPx,
  ctx,
  fallbackWidth,
  openable,
  children,
}: {
  blockId: string;
  widthPx: number;
  heightPx: number;
  ctx?: EditContext;
  fallbackWidth?: boolean;
  /** Does this block have an editor to open on double-click? Diagrams do. */
  openable?: boolean;
  children: React.ReactNode;
}) {
  const resize = ctx?.resize;
  if (!resize) {
    return fallbackWidth ? (
      <div
        className="mx-auto inline-block"
        style={{ width: widthPx, height: heightPx, lineHeight: 0 }}
      >
        {children}
      </div>
    ) : (
      <>{children}</>
    );
  }

  return (
    <ResizableBlock
      blockId={blockId}
      widthPx={widthPx}
      heightPx={heightPx}
      // Taken from the block's *current* size rather than from the model's natural
      // dimensions, so the ratio the drag locks is the one already on the page.
      ratio={heightPx / widthPx}
      scale={resize.scale}
      maxWidthPx={resize.maxWidthPx}
      selected={resize.selectedBlockId === blockId}
      onSelect={() => resize.onSelectBlock(blockId)}
      onOpen={
        openable && resize.onOpenBlock ? () => resize.onOpenBlock?.(blockId) : undefined
      }
      onContextMenu={
        ctx?.contextMenu
          ? (at) => ctx.contextMenu!({ kind: "block", blockId }, at)
          : undefined
      }
      onResize={resize.onResizeBlock}
    >
      {children}
    </ResizableBlock>
  );
}

/**
 * The ruled lines themselves.
 *
 * The pitch is fixed in points rather than in `em`, so N lines occupy the same height
 * here as the exporter's N `AnswerLine` paragraphs do. The rule sits on the bottom of
 * each row, which is what makes the *last* line ruled rather than leaving a bare gap —
 * the same shape `w:between` plus `w:bottom` produces in Word (§"Answer lines are a
 * style").
 */
function AnswerLinesView({ lines }: { lines: number }) {
  return (
    <div>
      {Array.from({ length: Math.max(0, lines) }, (_, index) => (
        <div
          key={index}
          className="border-b border-slate-400"
          style={{ height: ANSWER_LINE_PITCH_PX }}
        />
      ))}
    </div>
  );
}

/**
 * The QAB's dotted answer space at the exporter's pitch: a dotted bottom border per
 * row. The 1.5pt `w:before` is drawn as **padding inside each row**, never a margin —
 * a first-child margin escapes the border box and understates the measured height by
 * one gap, so `resolveFillCounts` divided an overstated room. Padding keeps measured
 * height exactly `lines × LQ_LINE_ADVANCE_PX`.
 */
function AnswerSpaceView({ lines }: { lines: number }) {
  return (
    <div>
      {Array.from({ length: Math.max(0, lines) }, (_, index) => (
        <div
          key={index}
          style={{
            // The row's *outer* box is the whole advance, with the gap as padding
            // inside it — `border-box` so the padding and the dotted border come out of
            // that height rather than adding to it. Sized any other way the rendered
            // pitch stops matching `LQ_LINE_ADVANCE_PX`, and the paginator's arithmetic
            // and the drawn page part company.
            height: LQ_LINE_ADVANCE_PX,
            paddingTop: LQ_LINE_SPACE_BEFORE_PX,
            boxSizing: "border-box",
            borderBottom: "1px dotted #000000",
          }}
        />
      ))}
    </div>
  );
}

/**
 * The QAB's per-page furniture: frame and rotated margin notes, one layer per sheet.
 *
 * Mirrors the exported header's anchored shapes (§ `furnitureHeaderXml`) — same
 * geometry, from the same `furnitureBoxes`, drawn here as absolutely positioned CSS.
 * `pointer-events-none` and `aria-hidden` because the layer is print output, not an
 * editing surface, and it must swallow no click aimed at the page. Deliberately *not*
 * `data-print-hide`: the furniture is the one piece of on-page chrome that must print.
 *
 * The margin note's direction is **per script**, and `noteStyle` says why.
 */
function PageFurnitureLayer({
  furniture,
  setup,
  language,
}: {
  furniture: PageFurniture;
  setup: PageSetup;
  language: LanguageMode;
}) {
  const { width, height } = pageDimensions(setup);
  const mm = (twips: number) => `${twipsToMm(twips)}mm`;
  const place = (box: { left: number; top: number; width: number; height: number }) => ({
    left: mm(box.left),
    top: mm(box.top),
    width: mm(box.width),
    height: mm(box.height),
  });
  // Which sides print and how, from the helpers the exporter calls (§ `marginNoteSides`).
  const note = furniture.marginNote;
  const sides = marginNoteSides(note, language);
  const setting = marginNoteSetting(sides, language);
  const zhSide = setting.verticalNote;
  const noteLines = note ? sides.map((side) => plain(note[side])) : [];
  const noteText = noteLines.join(MARGIN_NOTE_JOINER);
  const boxes = furnitureBoxes(width, height, setup.margins, setting);

  /*
   * Latin is rotated (-90° over a horizontal line); Chinese is set vertically
   * (`writing-mode: vertical-rl`, upright glyphs, no rotation). The script decides the
   * mechanism — either single-mechanism answer prints one script wrong — hence the
   * swapped box below for the rotated case only.
   */
  const noteStyle = (box: Parameters<typeof place>[0]): React.CSSProperties => {
    const shared: React.CSSProperties = {
      position: 'absolute',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontSize: '9pt',
      lineHeight: 1,
      color: '#000000',
      whiteSpace: 'nowrap',
    };
    // Vertical Chinese needs no rotation, so it simply fills the strip as it stands.
    if (zhSide) return { ...shared, ...place(box), writingMode: 'vertical-rl' };
    // The rotated case lays the line out at the strip's *length*, so width and height
    // swap against the box; the square-centred origin puts the turned line back in it.
    return {
      ...shared,
      left: mm(box.left + box.width / 2 - box.height / 2),
      top: mm(box.top + box.height / 2 - box.width / 2),
      width: mm(box.height),
      height: mm(box.width),
      transform: 'rotate(-90deg)',
    };
  };

  // Stacked bilingual lines sit on the 12pt line the exported textbox keeps.
  const stripText = setting.stackedNote ? (
    <div style={{ lineHeight: '12pt', textAlign: 'center' }}>
      {noteLines.map((text, index) => (
        <div key={index}>{text}</div>
      ))}
    </div>
  ) : (
    noteText
  );

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {furniture.frame && (
        <div
          className="absolute"
          style={{ ...place(boxes.frame), border: '0.75pt solid #000000' }}
        />
      )}
      {noteText && (
        <>
          <div style={noteStyle(boxes.noteLeft)}>{stripText}</div>
          <div style={noteStyle(boxes.noteRight)}>{stripText}</div>
          {/* The same sentence horizontal below the frame, as the reference's footer
              textbox has it — ranged left, not centred. */}
          <div
            style={{
              position: 'absolute',
              ...place(boxes.noteBottom),
              fontSize: '9pt',
              lineHeight: 1,
              color: '#000000',
              whiteSpace: 'nowrap',
            }}
          >
            {noteText}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Answer lines or a spacer, extendable when the host allows editing.
 *
 * Two renderings of the same element rather than one that conditionally grows a handle,
 * for the reason `SizedBlock` gives: a read-only preview and the print output must
 * contain no interactive chrome at all, not hidden chrome. An element the IR gave no
 * `elementId` — anything rendered outside the document flow — also takes the plain
 * path, since there would be nothing for a commit to address.
 */
function SizedRows({
  node,
  ctx,
  value,
  pxPerUnit,
  min,
  step,
  unit,
  children,
}: {
  node: { elementId?: string };
  ctx?: EditContext;
  value: number;
  pxPerUnit: number;
  min: number;
  step: number;
  unit: [string, string];
  /** Draw at a given size — the in-flight one while dragging, the stored one otherwise. */
  children: (value: number) => React.ReactNode;
}) {
  const resize = ctx?.resizeRows;
  const elementId = node.elementId;
  if (!resize || !elementId) return <>{children(value)}</>;

  return (
    <ResizableRows
      elementId={elementId}
      value={value}
      pxPerUnit={pxPerUnit}
      min={min}
      maxFor={() => resize.slackFor(elementId)}
      step={step}
      unit={unit}
      scale={resize.scale}
      selected={resize.selectedElementId === elementId}
      onSelect={() => resize.onSelectElement(elementId)}
      onResize={resize.onResizeRows}
    >
      {children}
    </ResizableRows>
  );
}

/**
 * The cell above or below `fromCellId` in the same grid column, for an arrow key
 * leaving a cell (§ `TableNodeView.arrowOut`). The IR keeps covered slots in place, so
 * a slot under a merge is resolved to the cell whose span covers it; a merged cell
 * starts from its own first column and steps past its own rows.
 */
export function cellInDirection(
  rows: TableNode["rows"],
  fromCellId: string,
  direction: "up" | "down",
): { blockId: string; cellId: string } | undefined {
  const idOf = (rowIndex: number, cellIndex: number) => {
    const edit = rows[rowIndex]?.[cellIndex]?.edit;
    return edit?.kind === "tableCell" ? edit : undefined;
  };
  let fromRow = -1;
  let fromColumn = -1;
  rows.forEach((row, rowIndex) =>
    row.forEach((cell, cellIndex) => {
      if (!cell.covered && idOf(rowIndex, cellIndex)?.cellId === fromCellId) {
        fromRow = rowIndex;
        fromColumn = cellIndex;
      }
    }),
  );
  if (fromRow < 0) return undefined;
  const span = rows[fromRow][fromColumn].rowSpan;
  const rowIndex = direction === "up" ? fromRow - 1 : fromRow + Math.max(1, span);
  if (rowIndex < 0 || rowIndex >= rows.length) return undefined;
  // The uncovered cell whose span reaches this slot: up the column, then left.
  for (let r = rowIndex; r >= 0; r -= 1) {
    for (let c = fromColumn; c >= 0; c -= 1) {
      const cell = rows[r]?.[c];
      if (!cell || cell.covered) continue;
      if (r + cell.rowSpan > rowIndex && c + cell.colSpan > fromColumn) {
        const found = idOf(r, c);
        return found && found.cellId !== fromCellId ? found : undefined;
      }
    }
  }
  return undefined;
}

/**
 * A table on the page. Three things must match the exporter exactly (the paginator
 * measures these boxes): `table-layout: fixed` with a `colgroup` (Word is
 * fixed-layout; browser auto-layout sizes from content); padding in points from the
 * resolved twips (one resolver feeds this and `w:tcMar`); text wraps and the row
 * grows (no `overflow-x-auto` — a scrollbar hid overflow from pagination).
 */
function TableNodeView({
  node,
  language,
  ctx,
  continues,
  joinsAbove,
  rowOffset = 0,
  pieceRows,
  headingCopy,
  totalRows,
}: {
  node: TableNode;
  language: LanguageMode;
  ctx?: EditContext;
  /** More of this table's rows follow in another piece (see `NodeView.tableContinues`). */
  continues?: boolean;
  /** Its first row goes on from a piece above (see `NodeView.tableJoinsAbove`). */
  joinsAbove?: boolean;
  /**
   * The index in the whole table of this view's first row, when it draws a run of rows
   * (`pageNodes`). Row verbs — resize, insert, delete — address the whole table by it.
   */
  rowOffset?: number;
  /** Rows per piece this view joins (see `NodeView.tablePieceRows`). */
  pieceRows?: number[];
  /** A repeated heading (see `NodeView.tableHeadingCopy`). */
  headingCopy?: boolean;
  /** The whole table's row count, when this view draws a run of it. */
  totalRows?: number;
}) {
  /*
   * Widths being dragged towards, or undefined when no gesture is running.
   *
   * Local, and committed to the store only on pointer-up (§ drag gestures commit once).
   * The table redraws under the pointer from this, so the boundary tracks the cursor
   * without every intermediate width becoming an undo entry.
   */
  const [draftWidths, setDraftWidths] = useState<number[] | undefined>();
  /** The table's own box while an outer edge is being dragged. */
  const [draftBox, setDraftBox] = useState<{ width: number; indent: number } | undefined>();
  /** The row height being dragged towards, if any. */
  const [draftRow, setDraftRow] = useState<{ index: number; twips: number } | undefined>();
  const tableRef = useRef<HTMLTableElement>(null);

  /*
   * The in-flight cell sweep: anchor and focus cell of a drag that has not been
   * released. Local while the pointer is down (§ drag gestures commit once — the store
   * is written on pointer-up), so live highlight costs no undo entries and no sibling
   * re-renders.
   */
  const [sweepRange, setSweepRange] = useState<
    { anchorId: string; focusId: string } | undefined
  >();

  const resize = ctx?.tableColumns;
  const grid = ctx?.tableGrid;
  const widths = draftWidths ?? node.columnWidths;
  /*
   * An in-flight edge drag places the table by its indent, whatever it was aligned as.
   * Dragging the left edge *is* choosing an indent (`resizeTableEdge` clears `align` on
   * commit), so a centred table that kept `margin: auto` under the pointer would sit
   * still while the draft indent changed, then jump on release.
   */
  const box = draftBox
    ? { ...draftBox, align: 'left' as const }
    : { width: node.width, indent: node.indent, align: node.align };
  const rowHeights = node.rowHeights;

  /** Interior column boundaries, cumulative, shared by the resizer and the + buttons. */
  const columnOffsets = widths.slice(0, -1).map((_, i) =>
    widths.slice(0, i + 1).reduce((sum, w) => sum + w, 0),
  );

  /*
   * Tab order: every editable cell, row by row.
   *
   * Built from the IR rather than from the DOM, so it is the document's own order and
   * not whatever the browser's focus traversal makes of nested contenteditables.
   * Covered cells are excluded — they print nothing, so landing in one would write
   * text that never appears.
   */
  const tabOrder = node.rows
    .flatMap((row) => row)
    .filter((cell) => !cell.covered && cell.edit?.kind === "tableCell")
    .map((cell) => cell.edit as { blockId: string; cellId: string });

  /**
   * Open a cell's field with the caret at its start or end, once it is on the page.
   *
   * The fields are contenteditables created on demand, so there is no persistent
   * element to `.focus()`: the idle span is asked to open (`OPEN_FIELD_EVENT`). It
   * waits a frame for the outgoing field to unmount — without it the event lands on a
   * node React is replacing — and keeps waiting a few more for a cell that does not
   * exist yet (a row Tab has just added, which may paginate onto the next sheet).
   * Scoped to `#print-root`: the pagination probe holds a second copy of every cell.
   */
  const openCell = (cellId: string, at: "start" | "end") => {
    let frames = 0;
    const attempt = () => {
      const field = document.querySelector<HTMLElement>(
        `#print-root [data-table-cell="${CSS.escape(cellId)}"] [role="textbox"]`,
      );
      if (field) {
        field.dispatchEvent(new CustomEvent(OPEN_FIELD_EVENT, { detail: { at } }));
        return;
      }
      if (++frames < 12) requestAnimationFrame(attempt);
    };
    requestAnimationFrame(attempt);
  };

  /**
   * Move to the neighbouring cell, or report that there is none.
   *
   * **Tab in the last cell adds a row** and moves into it, as Word does — only in the
   * piece that holds the table's last row (`continues` is false), so a table split
   * across sheets grows at its real end.
   */
  const moveCell = (fromCellId: string, backwards: boolean): boolean => {
    const at = tabOrder.findIndex((cell) => cell.cellId === fromCellId);
    const next = at < 0 ? undefined : tabOrder[at + (backwards ? -1 : 1)];
    if (!next) {
      if (backwards || at < 0 || at !== tabOrder.length - 1 || continues || !grid) {
        return false;
      }
      const block = findTableBlock(useWorksheetStore.getState().worksheet, node.blockId);
      if (!block) return false;
      grid.onInsertRow(node.blockId, block.rows.length);
      const grown = findTableBlock(useWorksheetStore.getState().worksheet, node.blockId);
      const first = grown?.rows[grown.rows.length - 1]?.cells[0];
      if (!first) return false;
      ctx?.onActivateCell?.({ blockId: node.blockId, cellId: first.id });
      openCell(first.id, "start");
      return true;
    }
    ctx?.onActivateCell?.(next);
    openCell(next.cellId, "end");
    return true;
  };

  /**
   * A table pasted while typing in a cell: Word's overwrite-cells paste, from this cell
   * on, the table growing to fit (`fillCells`). Not in a key's tables, which have no grid
   * of their own to grow.
   */
  const pasteGrid = (cellId: string, pasted: TextGrid, side: "en" | "zh"): boolean => {
    if (!grid) return false;
    const store = useWorksheetStore.getState();
    const block = findTableBlock(store.worksheet, node.blockId);
    const at = block ? locateCell(block, cellId) : undefined;
    if (!block || !at) return false;
    store.replaceBlock(block.id, fillCells(block, at.rowIndex, at.cellIndex, pasted, side));
    return true;
  };

  /**
   * An arrow key leaving a cell's text: the next cell left/right in reading order, or
   * the cell above/below in the same grid column. A merged cell is entered through
   * whichever grid slot it covers; the caret lands at the end it was approached from.
   */
  const arrowOut = (fromCellId: string, direction: ArrowDirection): boolean => {
    if (direction === "left" || direction === "right") {
      const at = tabOrder.findIndex((cell) => cell.cellId === fromCellId);
      const next = at < 0 ? undefined : tabOrder[at + (direction === "left" ? -1 : 1)];
      if (!next) return false;
      ctx?.onActivateCell?.(next);
      openCell(next.cellId, direction === "left" ? "end" : "start");
      return true;
    }
    const target = cellInDirection(node.rows, fromCellId, direction);
    if (!target) return false;
    ctx?.onActivateCell?.(target);
    openCell(target.cellId, direction === "up" ? "end" : "start");
    return true;
  };

  /*
   * Drag across cells to select a rectangle — Excel's gesture, for the panel's bulk
   * verbs (§ `cellSelection`). A press on a cell arms; ~4px of travel begins the sweep,
   * so an ordinary click stays a click; release commits the range to the store **once**
   * (§ drag gestures commit once). The focus cell is found by `elementFromPoint`, which
   * respects the handle overlays' `pointer-events-none` — no coordinate math against
   * the preview scale.
   *
   * A press inside an *open* editor is text selection within that field and never arms.
   * On an idle cell, `selectstart` is suppressed for the duration of the press: the
   * idle spans are plain text, so the browser would otherwise paint its own blue
   * selection across them mid-sweep.
   */
  const beginCellSweep = (event: React.PointerEvent) => {
    const commitSelection = ctx?.onSelectCells;
    if (!commitSelection || event.button !== 0) return;
    const target = event.target as HTMLElement;
    // Only an *open* editor blocks the sweep — a press there is text selection within
    // that field. The idle spans also carry role="textbox" (they are the same
    // component, unfocused), so the test must be contenteditable, not the role.
    if (target.isContentEditable) return;
    const pressed = target.closest<HTMLElement>("td[data-table-cell]");
    if (!pressed || !tableRef.current?.contains(pressed)) return;
    const anchorId = pressed.dataset.tableCell;
    if (!anchorId) return;

    const startX = event.clientX;
    const startY = event.clientY;
    let dragging = false;
    let focusId = anchorId;

    const blockNativeSelection = (e: Event) => e.preventDefault();
    const onMove = (e: PointerEvent) => {
      if (!dragging && Math.hypot(e.clientX - startX, e.clientY - startY) < 4) return;
      if (!dragging) {
        dragging = true;
        // A selection may have begun on the press itself — drop it with the sweep live.
        window.getSelection()?.removeAllRanges();
      }
      const over = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest<HTMLElement>("td[data-table-cell]");
      // Clamped to this table: a sweep that leaves it keeps its last in-table focus,
      // as Excel clamps a drag to the sheet's grid.
      if (!over || !tableRef.current?.contains(over)) return;
      const id = over.dataset.tableCell;
      if (id && id !== focusId) {
        focusId = id;
        setSweepRange({ anchorId, focusId: id });
      }
    };
    const finish = (commit: boolean) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("selectstart", blockNativeSelection);
      // A sweep that travelled commits its rectangle; one that never left the anchor
      // is a click, which the cell's own click handling already reports.
      if (commit && dragging && focusId !== anchorId) {
        commitSelection({ blockId: node.blockId, anchorId, focusId });
      }
      setSweepRange(undefined);
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("selectstart", blockNativeSelection);
  };

  /*
   * The rectangle to paint: the live sweep while the pointer is down, else the store's
   * committed range when it names this table. Re-derived from the node's own rows, so
   * the highlight is exactly the set the panel's bulk verb will touch — one helper
   * (`cellsInRange`) serves both, which is what keeps them from disagreeing over a
   * merged cell at the rectangle's edge.
   *
   * The paint is Excel's language: a light fill on every caught cell and **one
   * continuous outline around the range's outer boundary** — each cell draws only the
   * boundary edges its own grid rect touches. While a range is active no cell is
   * special, so the anchor's single-cell ring is withheld: two selection chromes at
   * once read as a locked cell inside the sweep, which is not a state that exists.
   */
  const activeRange =
    sweepRange ??
    (ctx?.cellSelection && ctx.cellSelection.blockId === node.blockId
      ? ctx.cellSelection
      : undefined);
  const rangeEdges = (() => {
    if (!activeRange) return undefined;
    const rects = cellsInRange(
      node.rows,
      activeRange.anchorId,
      activeRange.focusId,
      (_, rowIndex, cellIndex) => {
        const edit = node.rows[rowIndex][cellIndex].edit;
        return edit?.kind === "tableCell" ? edit.cellId : undefined;
      },
    );
    if (rects.length < 2) return undefined;
    const r0 = Math.min(...rects.map((rect) => rect.r0));
    const c0 = Math.min(...rects.map((rect) => rect.c0));
    const r1 = Math.max(...rects.map((rect) => rect.r1));
    const c1 = Math.max(...rects.map((rect) => rect.c1));
    const edges = new Map<
      string,
      { top: boolean; left: boolean; bottom: boolean; right: boolean }
    >();
    for (const rect of rects) {
      const edit = node.rows[rect.rowIndex][rect.cellIndex].edit;
      if (edit?.kind !== "tableCell") continue;
      edges.set(edit.cellId, {
        top: rect.r0 === r0,
        left: rect.c0 === c0,
        bottom: rect.r1 === r1,
        right: rect.c1 === c1,
      });
    }
    return edges;
  })();

  return (
    /*
     * No margins of its own: the space around a table is the document's, not the view's.
     * Above, the IR's separating blank line (§ a table takes one blank line before it);
     * below, the strip drawn at the bottom of this block. The old CSS margin pair was a
     * third spelling of the gap that neither the exporter nor the paginator could see —
     * margins sit outside the measured box — so the page showed ~6pt where the paper
     * printed 12, unequal above and below (guarded in tableGeometry.test.ts).
     */
    <div
      data-table-pieces={pieceRows && pieceRows.length > 1 ? pieceRows.join(",") : undefined}
      data-heading-rows={pieceRows && rowOffset === 0 ? node.headerRows : undefined}
    >
      {/* Above the table, and outside the `relative` wrapper below: the caption is
          document text, not part of the box the column handles measure themselves
          against. */}
      <BlockCaption node={node} side="above" style="Table Caption" language={language} ctx={ctx} />
      {/* `relative` so the handles can be positioned against the table's own box; they
          are absolute and `data-print-hide`, so they reserve no space.

          The wrapper takes the table's width and indent rather than the `<table>` itself,
          so the handles' percentage offsets are measured against the same box the columns
          divide — a handle positioned inside a full-width parent would drift as soon as
          the table was narrowed. */}
      {/*
        The hover zone reaches past the table into the margins its chrome sits in
        (§ hover chrome needs a hit path). The *wrapper* grows while an inner div holds
        the table at its true size — growing the positioning context would move every
        handle's 0%/100%. The padding is transparent and reserves no printed space.
      */}
      {/*
        Alignment is `auto` margins, not a computed offset.

        That is the same thing Word does — a centred table is positioned from the column's
        edges rather than from a stored left edge — so the two stay agreed when the paper
        or the margins change, which is exactly what an indent chosen to look centred does
        not do. `box.indent` is already 0 for anything but `left` (`resolveTableBox`), so
        the two placements cannot both apply.
      */}
      <div
        className="group/table relative"
        style={{
          width: `${box.width * 100}%`,
          marginLeft: box.align === 'left' ? `${box.indent * 100}%` : 'auto',
          marginRight: box.align === 'left' ? undefined : box.align === 'center' ? 'auto' : 0,
        }}
      >
        {/*
          The hover pad: an absolutely-positioned transparent box, larger than the table,
          giving `group-hover/table` a reach into the margins the chrome sits in.

          Absolute, so it reserves no space — the page must break where Word breaks it.
          It *does* take pointer events, since that is the whole point (`:hover` follows
          a box that can be hit), but `-z-10` puts it behind the table, so every click on
          a cell reaches the cell and only the surrounding margin lands here.
        */}
        <div
          aria-hidden
          data-print-hide
          className="absolute -top-12 -right-4 -bottom-4 -left-12 -z-10"
        />
        <table
          ref={tableRef}
          data-table-block={node.blockId}
          data-row-offset={rowOffset}
          data-heading-copy={headingCopy || undefined}
          onPointerDown={beginCellSweep}
          className={`w-full table-fixed border-collapse ${
            // The frame of a boxed stimulus, on the table rather than its edge cells so
            // it stays one unbroken rectangle however the rows are merged.
            node.borders === "box" ? "border border-slate-500" : ""
          }`}
          // A boxed piece under its repeated heading: the heading's frame closes above.
          style={joinsAbove && node.borders === "box" ? { borderTop: "none" } : undefined}
        >
          <colgroup>
            {widths.map((fraction, index) => (
              <col key={index} style={{ width: `${(fraction * 100).toFixed(4)}%` }} />
            ))}
          </colgroup>
          <tbody>
            {node.rows.map((row, rowIndex) => (
              <tr
                key={rowIndex}
                style={{
                  // A floor, matching `w:trHeight hRule="atLeast"`: CSS `height` on a
                  // table row is already a minimum, so a row whose text needs more space
                  // still grows and the paginator measures the taller box.
                  height:
                    (draftRow?.index === rowIndex ? draftRow.twips : rowHeights[rowIndex]) !==
                    undefined
                      ? `${twipsToPt(
                          (draftRow?.index === rowIndex
                            ? draftRow.twips
                            : rowHeights[rowIndex]) as number,
                        )}pt`
                      : undefined,
                }}
              >
                {row.map((cell, cellIndex) => {
                  if (cell.covered) return null;
                  const address =
                    cell.edit?.kind === "tableCell" ? cell.edit : undefined;
                  // The single-cell ring steps aside while a range is active — the
                  // range is the selection then, and no cell inside it is special.
                  const isActive =
                    address !== undefined &&
                    !rangeEdges &&
                    ctx?.activeCell?.blockId === address.blockId &&
                    ctx.activeCell.cellId === address.cellId;
                  // Caught by the swept rectangle — a light fill, plus this cell's
                  // share of the range's outer outline. Inset box-shadow segments, so
                  // the outline reserves no space and cannot shift the grid; literal
                  // hex per the paper rule.
                  const rangeEdge = address ? rangeEdges?.get(address.cellId) : undefined;
                  const rangeOutline = rangeEdge
                    ? [
                        rangeEdge.top ? "inset 0 2px 0 0 #0d77c9" : "",
                        rangeEdge.bottom ? "inset 0 -2px 0 0 #0d77c9" : "",
                        rangeEdge.left ? "inset 2px 0 0 0 #0d77c9" : "",
                        rangeEdge.right ? "inset -2px 0 0 0 #0d77c9" : "",
                      ]
                        .filter(Boolean)
                        .join(", ")
                    : undefined;
                  return (
                    <td
                      key={cellIndex}
                      data-table-cell={address?.cellId}
                      // A cell's tabs measure from its own text edge, to its own stops.
                      data-tab-stops={cell.format?.tabStops?.length ? JSON.stringify(cell.format.tabStops) : undefined}
                      // Caught by the sweep: what the range's format bar measures its size off.
                      data-in-range={rangeEdge ? "true" : undefined}
                      // An answer key's MC cell names its question (`TableNodeCell.questionId`).
                      data-question-id={cell.questionId}
                      colSpan={cell.colSpan > 1 ? cell.colSpan : undefined}
                      rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                      onContextMenu={
                        ctx?.contextMenu && address
                          ? (event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              // The menu's verbs act on the clicked cell, so it becomes
                              // the active one — what a right-click means in Word. Inside
                              // a swept range the range stays, as in Word: its menu
                              // offers Merge cells over it.
                              if (!rangeEdge) ctx.onActivateCell?.(address);
                              ctx.contextMenu!(
                                {
                                  kind: "cell",
                                  blockId: address.blockId,
                                  cellId: address.cellId,
                                },
                                { x: event.clientX, y: event.clientY },
                              );
                            }
                          : undefined
                      }
                      /*
                       * Uniform, plain-ruled cells — no header shading or bold of the
                       * table's own, which no HKDSE table has (§tables); a fill is per cell. Literal hex is the token rule, since
                       * this is drawn on the paper and must not follow the app theme.
                       *
                       * An inset ring marks the active cell, not a tint: the selected
                       * *question* already paints `#eef6fc` across its whole box, so a
                       * tinted cell was invisible inside it — which left the sidebar
                       * saying "cell R2C1" with nothing on the page to say which one that
                       * was. A ring paints inside the border box, so it also reserves no
                       * space and cannot shift the table's geometry.
                       */
                      className={`${
                        // A boxed stimulus rules its frame only — the frame is on the
                        // <table>, so the cells inside carry no rule of their own. A
                        // T-account rules per cell and draws its edges below, so it
                        // takes no uniform border either.
                        node.borders === "box" || node.borders === "none" || cell.edges
                          ? ""
                          : "border border-slate-500"
                      } ${cell.vAlign === "top" ? "align-top" : cell.vAlign === "bottom" ? "align-bottom" : "align-middle"} ${cell.questionId ? "cursor-pointer" : ""} ${isActive ? "ring-2 ring-inset ring-[#0d77c9]" : ""} ${
                        rangeEdge ? "bg-[#0d77c9]/[0.12]" : ""
                      }`}
                      style={{
                        /*
                         * A T-account's own edges (§`TableCellEdges`), from the IR the
                         * exporter reads — the two must draw the identical table.
                         *
                         * Literal hex rather than a token, per the paper rule, and the
                         * same `slate-500` the uniform border resolves to. `border-collapse`
                         * on the table already shares an edge between neighbours, so the
                         * divider is drawn once by the cell on each side of it and the
                         * two coincide.
                         */
                        ...(cell.edges
                          ? {
                              borderTop: cell.edges.top ? "1px solid #64748b" : "none",
                              borderLeft: cell.edges.left ? "1px solid #64748b" : "none",
                              borderBottom: cell.edges.bottom ? "1px solid #64748b" : "none",
                              borderRight: cell.edges.right ? "1px solid #64748b" : "none",
                            }
                          : {}),
                        // The piece above already rules this edge (`joinsAbove`).
                        ...(joinsAbove && rowIndex === 0 ? { borderTop: "none" } : {}),
                        // A teacher's grey fill (`TableCell.shading`), as `w:shd` paints it.
                        // The range tint wins while a sweep is live, so the selection shows.
                        ...(cell.shading && !rangeEdge ? { backgroundColor: `#${cell.shading}` } : {}),
                        /*
                         * The "does not apply" slash (§`TableCell.diagonal`). A painted
                         * gradient rather than a child element, so it reserves no space
                         * and cannot shift the row height the paginator measures.
                         *
                         * `to bottom right` draws the bottom-left → top-right slash that
                         * `w:tr2bl` draws in Word — both the opposite of the obvious
                         * guess, as the cover's corner diagonal already records. The line
                         * is pinned to 1px by two stops a hair apart, so it stays hairline
                         * whatever the cell's aspect.
                         */
                        ...(cell.diagonal
                          ? {
                              backgroundImage:
                                "linear-gradient(to bottom right, transparent calc(50% - 0.5px), #64748b calc(50% - 0.5px), #64748b calc(50% + 0.5px), transparent calc(50% + 0.5px))",
                            }
                          : {}),
                        // Points from the resolved twips, the same winner `w:tcMar` gets.
                        paddingTop: `${twipsToPt(cell.padding.top)}pt`,
                        paddingRight: `${twipsToPt(cell.padding.right)}pt`,
                        paddingBottom: `${twipsToPt(cell.padding.bottom)}pt`,
                        paddingLeft: `${twipsToPt(cell.padding.left)}pt`,
                        /*
                         * Wrap long words rather than letting one push the column wider.
                         * `table-fixed` already holds the column, so without this a long
                         * unbroken string (a URL, a run of digits) overflows the cell's
                         * border instead of wrapping — Word breaks it.
                         */
                        overflowWrap: "break-word",
                        // This cell's share of the range outline (see `rangeOutline`).
                        ...(rangeOutline ? { boxShadow: rangeOutline } : {}),
                        ...formatStyle(cell.format),
                        // After the format: `CellAlign` wins over a stored `format.align`,
                        // as `cellParagraph` writes it (§ A cell formats like any other text).
                        textAlign: cell.align,
                      }}
                      /*
                       * Capture, not bubble.
                       *
                       * The cell's editable text calls `stopPropagation` on click —
                       * rightly, since selecting the *question* is the wrapper's job and
                       * a click on the text means the text. But that also stopped the
                       * cell ever being reported, so the sidebar's align and merge
                       * buttons had no subject and never appeared. Capture runs on the
                       * way down, before the child can stop anything, and it changes
                       * nothing about what the click then goes on to do.
                       */
                      onClickCapture={() => {
                        if (address) ctx?.onActivateCell?.(address);
                      }}
                      /*
                       * A click on the cell's padding — beside or under short text —
                       * opens its field too: one click in a cell types there, wherever
                       * in the cell it landed (§ `InlineEditable.cell`). A click on the
                       * words never reaches here (the field stops it), nor does a
                       * sweep's tail click, which lands on the row or the table.
                       */
                      onClick={(event) => {
                        if (!address || !ctx) return;
                        const target = event.target as HTMLElement;
                        if (target.closest('[role="textbox"]')) return;
                        target
                          .closest("td")
                          ?.querySelector<HTMLElement>('[role="textbox"]:not([contenteditable])')
                          ?.dispatchEvent(
                            new CustomEvent(OPEN_FIELD_EVENT, { detail: { at: "end" } }),
                          );
                      }}
                    >
                      <LabelAtImageBox on={cell.labelAtImage}>
                      {cell.segments && ctx
                        ? // Several fields in one cell (the answer key's tables), each
                          // typed alone, as a paragraph's segments are.
                          segmentNodes(cell.segments, language, ctx, true)
                        : richNodes(
                            cell.text,
                            language,
                            cell.edit,
                            ctx,
                            address
                              ? {
                                  onTab: (backwards) => moveCell(address.cellId, backwards),
                                  onArrowOut: (direction) =>
                                    arrowOut(address.cellId, direction),
                                  onPasteGrid: (grid, side) =>
                                    pasteGrid(address.cellId, grid, side),
                                }
                              : undefined,
                            // A cell's box is as narrow as its column, so the prompt has to
                            // fit one (§`compactPlaceholder`).
                            true,
                          )}
                      {/* An empty cell holds a line, as Word's empty paragraph in it does.
                          Editing, the field's prompt holds it; without one (a read-only or
                          measuring copy) the row collapsed to its padding, and the page
                          measured the table a line a row short of the export. */}
                      {!ctx && !cell.covered && printsNothing(cell.text, language) && (
                        <span aria-hidden>{"\u200B"}</span>
                      )}
                      {/* A picture inside the cell, under its words — the boxed
                          stimulus that frames an extract and a photograph together. */}
                      {cell.image && (
                        <div className="text-center">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={cell.image.src}
                            alt={
                              plain(cell.image.altText.en) ||
                              plain(cell.image.altText.zh) ||
                              ""
                            }
                            width={cell.image.widthPx}
                            height={cell.image.heightPx}
                            className="inline-block"
                          />
                        </div>
                      )}
                      </LabelAtImageBox>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>

        {/* Handles only where the preview is editable, so a read-only sheet, the
            print path and the page-rail thumbnails stay free of them. */}
        {resize && (
          <TableColumnResizer
            widths={widths}
            box={box}
            rowHeights={rowHeights}
            scale={resize.scale}
            tableRef={tableRef}
            onPreviewWidths={setDraftWidths}
            onPreviewBox={setDraftBox}
            onPreviewRow={setDraftRow}
            onResizeColumn={(index, delta) =>
              resize.onResizeColumn(node.blockId, index, delta, node.columnCount)
            }
            onResizeEdge={(side, delta) => resize.onResizeEdge(node.blockId, side, delta)}
            onResizeRow={(index, twips) =>
              resize.onResizeRow(node.blockId, index + rowOffset, twips)
            }
            rowNumberOffset={rowOffset}
            merges={node.rows.flatMap((row, r) =>
              row.flatMap((cell, c) =>
                !cell.covered && (cell.colSpan > 1 || cell.rowSpan > 1)
                  ? [{ r0: r, c0: c, r1: r + cell.rowSpan, c1: c + cell.colSpan }]
                  : [],
              ),
            )}
          />
        )}

        {/*
          Insert and delete, revealed together on hover.

          Revealed with `opacity`, never `display`: a zero-size box cannot be hovered at
          all. And revealed from the *wrapper* rather than per button, because these sit
          outside the table — above it and in the left margin — so a per-element `:hover`
          would hide each one as the pointer travelled to it (§ hover chrome needs a hit
          path). `pointer-events` follows the opacity so the hidden layer cannot swallow
          a click meant for the text underneath.
        */}
        {grid && (
          <div
            /*
             * The layer is *inset negatively* so it spans the table plus the margins the
             * buttons sit in. A layer clipped to the table would end at its border, and
             * the pointer would leave the hover zone on its way to a button that lives
             * outside it — the button vanishing as it is reached (§ hover chrome needs a
             * hit path). This box is what `group-hover/table` covers.
             */
            /*
             * Flush with the table (`inset-0`), because every control inside positions
             * itself from the table's own edges — a row's measured `top`, a column
             * boundary's percentage. An inset layer adds its own offset on top of those,
             * which put the chips a wrapper's-worth above the table and over the heading
             * before it. Reaching *past* the table is the hover pad's job, not this one's.
             */
            className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-150 ease-out-soft group-hover/table:opacity-100 focus-within:opacity-100"
            data-print-hide
          >
            <TableGridControls
              columnOffsets={columnOffsets}
              columnCount={node.columnCount}
              rowCount={node.rows.length}
              rowNumberOffset={rowOffset}
              tableRowCount={totalRows}
              scale={grid.scale}
              tableRef={tableRef}
              onInsertRow={(index) => grid.onInsertRow(node.blockId, index + rowOffset)}
              onRemoveRow={(index) => grid.onRemoveRow(node.blockId, index + rowOffset)}
              onInsertColumn={(index) => grid.onInsertColumn(node.blockId, index)}
              onRemoveColumn={(index) => grid.onRemoveColumn(node.blockId, index)}
            />
          </div>
        )}
      </div>
      {!continues && (
        <BlockCaption node={node} side="below" style="Table Caption" language={language} ctx={ctx} />
      )}
      {/*
        The structural blank line Word requires after every table: `tableNodeXml` emits
        an empty Body paragraph — one fixed 12pt line — after the table (and the below
        caption), so the preview draws the identical 12pt. A real block, not a margin,
        because the paginator measures boxes and a margin sits outside them.
      */}
      {!continues && <div style={{ height: `${BLANK_LINE_PT}pt` }} aria-hidden />}
    </div>
  );
}

/**
 * The cover page (§ `model/cover.ts`).
 *
 * Mirrors what the `.docx` emits, which is the rule the whole preview follows: the
 * exporter writes a two-column section, so this draws two columns at the *same twip
 * widths*, converted to a percentage of the text column. Anything else and the preview
 * would be lying about where the panel sits.
 *
 * Regions are ordinary `RenderNode`s, so each one goes through `NodeView` and inherits
 * click-to-select and double-click-to-edit for free — the cover is edited on the page
 * exactly like everything else, not in a dialog.
 */
function CoverSheet({
  cover,
  language,
  ctx,
  margins,
}: {
  cover: CoverRenderNode;
  language: LanguageMode;
  ctx?: EditContext;
  /** The page margins in twips, for pinning the foot block inside the bottom one. */
  margins: { left: number; right: number };
}) {
  const m = useMessages(PREVIEW_MESSAGES);
  const { left, gap, right } = cover.columns;
  const total = left + gap + right;
  const pct = (value: number) => `${(value / total) * 100}%`;

  const region = (nodes: RenderNode[], name: string) =>
    nodes.length === 0 ? null : (
      <div data-cover-region={name}>
        {nodes.map((node, index) => (
          <NodeView key={index} node={node} language={language} ctx={ctx} />
        ))}
      </div>
    );

  /*
   * The instructions region: the one cover region whose *length* is the teacher's.
   * Each line gets a ✕; the block gets "+ Instruction". Chrome is `data-print-hide`,
   * absolutely positioned (reserves no space), and wrapped in a `pointer-events-none`
   * strip back to its line (§ hover chrome needs a hit path). A line's id comes from
   * the authored cell's own edit target, not an index a re-render could shift.
   */
  const instructionsRegion = () => {
    const lines = cover.instructions;
    if (lines.length === 0 && !ctx?.coverLines) return null;

    const lineIdOf = (node: RenderNode): string | undefined => {
      if (node.kind !== "columns") return undefined;
      for (const cell of node.cells) {
        if (cell.edit?.kind === "coverLine") return cell.edit.lineId;
      }
      return undefined;
    };

    return (
      <div data-cover-region="instructions" className="group/instructions relative">
        {lines.map((node, index) => {
          const lineId = lineIdOf(node);
          return (
            <div key={index} className={lineId ? "group/instruction relative" : undefined}>
              {lineId && ctx?.coverLines && (
                <span
                  data-print-hide
                  className="pointer-events-none absolute -left-6 top-0 bottom-0 flex w-6 items-center justify-start opacity-0 transition-opacity duration-150 ease-out-soft group-hover/instruction:opacity-100"
                >
                  <button
                    type="button"
                    aria-label={m.removeInstruction}
                    title={m.removeInstruction}
                    onClick={() => ctx.coverLines?.onRemove(lineId)}
                    className="pointer-events-auto cursor-pointer px-1 py-0.5 text-[10px] leading-none text-[#a5a09b] transition-[color,scale] duration-150 ease-out-soft hover:text-[#dc2626] active:scale-[0.97]"
                  >
                    ✕
                  </button>
                </span>
              )}
              <NodeView node={node} language={language} ctx={ctx} />
            </div>
          );
        })}

        {ctx?.coverLines && (
          // Appends to the end of the list, which is where a teacher adding a rule to a
          // paper means to put it. Reaches back up over its own gap so the pointer does
          // not leave the group on the way down to it.
          <span
            data-print-hide
            className="pointer-events-none absolute left-0 right-0 flex items-start pt-1 opacity-0 transition-opacity duration-150 ease-out-soft group-hover/instructions:opacity-100"
          >
            <button
              type="button"
              onClick={() => ctx.coverLines?.onAdd()}
              className="pointer-events-auto cursor-pointer rounded px-1.5 py-0.5 text-[9px] font-medium text-[#8f8a86] transition-[background-color,color,scale] duration-150 ease-out-soft hover:bg-[#d9ebf8] hover:text-[#0a5c9e] active:scale-[0.97]"
            >
              {m.addInstruction}
            </button>
          </span>
        )}
      </div>
    );
  };

  return (
    <div data-cover className="flex" style={{ gap: pct(gap) }}>
      <div
        className="relative min-w-0"
        // Padded to clear the floated corner block, which occupies no flow space.
        style={{
          width: cover.panel.present ? pct(left) : "100%",
          paddingTop: cover.corner.length > 0 ? "1.5in" : undefined,
        }}
      >
        {/*
          The corner block, with the reference's diagonal.

          The rule is an absolutely placed SVG line: no flow space, not selectable. Not a
          CSS gradient — WebKit's print (the desktop PDF) fills a hard-stop gradient's
          whole box black.
        */}
        {/*
          The corner block **floats**, matching the anchored group the .docx emits
          (§ `cornerGroupXml`): it hangs off the top-left of the sheet, outside the text
          column, so it costs the flow no vertical space and the identity lines start at
          the top of the page. In the flow it pushed everything down and could never
          reach the corner.
        */}
        {cover.corner.length > 0 && (
          <div
            className="absolute"
            // The exported group's own box: 1730375×1720850 EMU (§ `cornerGroupXml`),
            // anchored the same distance outside the text column.
            style={{ left: "-0.65in", top: "-0.25in", width: "1.893in", height: "1.882in" }}
          >
            {/* The textbox: child (0,312) 1520×1350 of the 2725-wide space, in inches. */}
            <div className="whitespace-nowrap" style={{ paddingTop: "0.217in", width: "1.056in" }}>
              {region(cover.corner, "corner")}
            </div>
            {cover.cornerRule && (
              // The diagonal spans the whole corner square, corner to corner, as the
              // reference's does — at the body size the code lines occupy only the
              // square's upper-left, so the line clears them (§ `cornerGroupXml`).
              <span aria-hidden className="pointer-events-none absolute inset-0">
                {/* The "/" diagonal (bottom-left to top-right), in points over the
                    1.893 × 1.882in box, at the 3pt weight the shape exports. */}
                <svg
                  className="block h-full w-full"
                  viewBox="0 0 136.3 135.5"
                  preserveAspectRatio="none"
                >
                  <line x1="0" y1="135.5" x2="136.3" y2="0" stroke="#000" strokeWidth="3" />
                </svg>
              </span>
            )}
          </div>
        )}

        {/* The head→INSTRUCTIONS gap is the last head line's own gapAfter, already in
            the IR — a CSS margin here doubled it, and doubled it differently from the
            .docx's blank paragraph. */}
        {region(cover.head, "head")}
        {instructionsRegion()}
        {cover.examinerGrid?.placement === "main" && (
          <ExaminerGridView grid={cover.examinerGrid} language={language} ctx={ctx} />
        )}
      </div>

      {/*
        The foot block is the cover's *footer*, as the reference has it — pinned to the
        page bottom, not flowed after the instructions. The `.paper` is the positioned
        ancestor, so the offsets measure from the sheet edge: 0.5in is the `w:footer`
        offset the exported section carries, and the sides are the page margins the
        flex row above expresses as padding.
      */}
      {(cover.foot.length > 0 || cover.footNote) && (
        <div
          className="absolute flex items-end"
          style={{
            bottom: "0.5in",
            left: `${margins.left / 1440}in`,
            right: `${margins.right / 1440}in`,
          }}
        >
          <div className="min-w-0 flex-1">{region(cover.foot, "foot")}</div>
          {cover.footNote && (
            // The reference P1's boxed note, bottom-right, level with the foot lines.
            // 3200tw wide, matching `COVER_FOOT_NOTE_WIDTH` in the .docx.
            <div
              className="border border-[#000] p-1"
              style={{ width: `${3200 / 1440}in` }}
              data-cover-region="footNote"
            >
              <NodeView node={cover.footNote} language={language} ctx={ctx} />
            </div>
          )}
        </div>
      )}

      {cover.panel.present && (
        // The rule between the columns is the *column boundary*, which Word draws as the
        // gap between two columns — here a left border on the right column, so it sits in
        // the same place at any split.
        <div
          className="min-w-0 pl-4"
          style={{
            width: pct(right),
            // 1.5pt, matching the shape the .docx draws (§ `coverRuleXml`) — the one
            // place the two backends use different mechanisms for the same picture, so
            // the weight has to be stated on both sides or only one of them is right.
            borderLeft: "1.5pt solid #000",
          }}
          data-cover-region="panel"
        >
          {/* The panel's geometry is the reference's, shared with the .docx through
              `COVER_PANEL` (twips, drawn here as inches: 1440tw/in). */}
          {cover.panel.note && (
            <div
              className="mb-4 border border-[#000] p-2"
              style={{
                marginLeft: `${COVER_PANEL.indent / 1440}in`,
                minHeight: `${COVER_PANEL.noteMinHeight / 1440}in`,
              }}
            >
              <NodeView node={cover.panel.note} language={language} ctx={ctx} />
            </div>
          )}
          {(cover.panel.fieldLabel || cover.panel.boxes > 0) && (
            <div
              className="flex items-stretch"
              style={{
                marginLeft: `${COVER_PANEL.indent / 1440}in`,
                // The blank line the .docx writes after the boxes' table, shown only
                // when something follows it (the examiner's grid).
                marginBottom:
                  cover.examinerGrid?.placement === "panel" ? `${BLANK_LINE_PT}pt` : undefined,
              }}
            >
              {cover.panel.fieldLabel && (
                <div
                  className="flex items-center"
                  style={{ width: `${COVER_PANEL.labelWidth / 1440}in` }}
                >
                  <NodeView node={cover.panel.fieldLabel} language={language} ctx={ctx} />
                </div>
              )}
              {Array.from({ length: cover.panel.boxes }).map((_, index) => (
                <span
                  key={index}
                  aria-hidden
                  className="border border-[#000]"
                  style={{
                    width: `${COVER_PANEL.boxWidth / 1440}in`,
                    height: `${COVER_PANEL.boxHeight / 1440}in`,
                    marginLeft: index ? "-1px" : 0,
                  }}
                />
              ))}
            </div>
          )}
          {cover.examinerGrid?.placement === "panel" && (
            <ExaminerGridView grid={cover.examinerGrid} language={language} ctx={ctx} />
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The cover's "For examiner's use" grid (§ `CoverGridRender`), drawn as the `.docx`
 * draws it: a ruled table per band at the IR's twip widths (as inches), cells padded
 * by `COVER_GRID.cellMargin`, rows at their floor heights, a blank line after each
 * band but where `trailingBlank` says otherwise. Its numbers are derived, so nothing in it is editable.
 */
function ExaminerGridView({
  grid,
  language,
  ctx,
}: {
  grid: CoverGridRender;
  language: LanguageMode;
  ctx?: EditContext;
}) {
  const inches = (twips: number) => `${twips / 1440}in`;
  return (
    <div data-cover-region="examinerGrid">
      {grid.heading.map((node, index) => (
        <NodeView key={index} node={node} language={language} ctx={ctx} />
      ))}
      {grid.bands.map((band, bandIndex) => (
        <table
          key={bandIndex}
          className="border-collapse"
          style={{
            tableLayout: "fixed",
            width: inches(band.columns.reduce((sum, value) => sum + value, 0)),
            marginLeft: inches(grid.indent),
            // The blank paragraph the .docx writes after a band (§ `trailingBlank`).
            marginBottom:
              grid.trailingBlank || bandIndex < grid.bands.length - 1 ? `${BLANK_LINE_PT}pt` : undefined,
          }}
        >
          <colgroup>
            {band.columns.map((width, index) => (
              <col key={index} style={{ width: inches(width) }} />
            ))}
          </colgroup>
          <tbody>
            {band.rows.map((row, rowIndex) => (
              <tr key={rowIndex} style={{ height: inches(row.height) }}>
                {row.cells.map((cell, cellIndex) => (
                  <td
                    key={cellIndex}
                    className="border-[0.5pt] border-solid border-[#000] align-middle"
                    style={{
                      padding: `0 ${inches(COVER_GRID.cellMargin)}`,
                    }}
                  >
                    <NodeView node={cell} language={language} ctx={ctx} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}

export function NodeView({
  node,
  language,
  ctx,
  tableContinues,
  tableJoinsAbove,
  tableRowOffset,
  tablePieceRows,
  tableHeadingCopy,
  tableRowCount,
}: {
  node: RenderNode;
  language: LanguageMode;
  ctx?: EditContext;
  /** A table drawn from row pieces: the first row's index in the whole table. */
  tableRowOffset?: number;
  /** Rows per joined piece, for the probe to measure each (`bodyEntries`). */
  tablePieceRows?: number[];
  /** A continuation's repeated heading rows: a picture of rows edited elsewhere. */
  tableHeadingCopy?: boolean;
  /** The whole table's row count, for a view of some of its rows. */
  tableRowCount?: number;
  /**
   * A table drawn in pieces (`TableNode.rowKeepNext`) whose rows go on below: no
   * caption or closing blank line yet, which belong to its last piece only.
   */
  tableContinues?: boolean;
  /** A table piece going on from the piece above: its top rule is that piece's bottom one. */
  tableJoinsAbove?: boolean;
}) {
  if (node.kind === "text")
    return <TextNodeView node={node} language={language} ctx={ctx} />;

  if (node.kind === "table") {
    return (
      <TableNodeView
        node={node}
        language={language}
        ctx={ctx}
        continues={tableContinues}
        joinsAbove={tableJoinsAbove}
        rowOffset={tableRowOffset}
        pieceRows={tablePieceRows}
        headingCopy={tableHeadingCopy}
        totalRows={tableRowCount}
      />
    );
  }

  if (node.kind === "columns" && node.band) {
    return <MastheadBandRow node={node} language={language} />;
  }

  if (node.kind === "columns") {
    // `at` is already a fraction of the row's own width (the IR normalises for
    // `indent`), so a percentage inside the shifted container is exactly right.
    const span = (from: number, to: number) => `${(to - from) * 100}%`;

    return (
      <div
        className={`${STYLE_CLASS[node.style] ?? ""} flex ${
          node.rule ? "border-b border-slate-400 pb-0.5" : ""
        }`}
        // See `TextNodeView`: only a boundary gap is dropped at the top of a sheet.
        data-gap-carrier={node.boundaryGap ? "" : undefined}
        style={{
          /*
           * `hanging` pulls the first line back in Word (§ ColumnsNode.hanging). Here the
           * cells are already separate flex boxes, so a wrapped cell hangs at its own left
           * edge for free — what has to match is the *block's* position: Word's text
           * column sits at `left`, with the marker pulled back into the gutter at
           * `left - hanging`. So the row starts there and the marker cell is given that
           * gutter as its width, which lands both columns where the .docx puts them.
           */
          marginLeft: node.indent
            ? `${(node.indent - (node.hanging ?? 0)) / 20}pt`
            : undefined,
          // The boundary gap, when this row leads its item (§ `withLeadingGap`).
          marginTop:
            node.spaceBefore !== undefined ? `${node.spaceBefore}pt` : undefined,
          // The document's line spacing, the box the .docx states (§ `spacedLineTwips`).
          lineHeight:
            node.lineSpacing !== undefined
              ? `${spacedLineTwips(node.style, undefined, node.lineSpacing) / 20}pt`
              : undefined,
        }}
      >
        {node.cells.map((cell, index) => (
          <span
            key={index}
            className="min-w-0"
            // A cell's own text, as a paragraph's (see `TextNodeView`): an option in a
            // row layout is "this text", its letter included. No edit target bubbles
            // to the question's box.
            onContextMenu={
              ctx?.contextMenu && cell.edit
                ? (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    ctx.contextMenu!(
                      { kind: "text", target: cell.edit! },
                      { x: event.clientX, y: event.clientY },
                    );
                  }
                : undefined
            }
            style={{
              // The last cell takes the rest of the row so long text can still wrap.
              // With a hang, the first cell is exactly the gutter the marker sits in —
              // a fixed pt width, not a fraction, so the text column lands on `indent`
              // in both backends (§ ColumnsNode.hanging).
              flex:
                node.hanging && index === 0
                  ? `0 0 ${node.hanging / 20}pt`
                  : index < node.cells.length - 1
                    ? `0 0 ${span(cell.at, node.cells[index + 1].at)}`
                    : "1 1 auto",
              ...formatStyle(cell.format),
              // The cell's tab stop places it; Word has no per-cell `w:jc` for a stored
              // `format.align`, so the stop's alignment wins here too.
              textAlign: cell.align,
            }}
          >
            {cell.marker && (
              <span className="font-medium">{cell.marker}&nbsp;</span>
            )}
            {cell.segments && ctx
              ? segmentNodes(cell.segments, language, ctx, QUIET_PROMPT_STYLES.has(node.style))
              : richNodes(
                  cell.text,
                  language,
                  cell.edit,
                  ctx,
                  undefined,
                  undefined,
                  undefined,
                  QUIET_PROMPT_STYLES.has(node.style),
                )}
          </span>
        ))}
      </div>
    );
  }

  if (node.kind === "spacer") {
    return (
      <SizedRows
        node={node}
        ctx={ctx}
        value={node.heightPt}
        pxPerUnit={PT_TO_PX}
        min={MIN_SPACER_PT}
        step={SPACER_STEP_PT}
        unit={["pt", "pt"]}
      >
        {(heightPt) => <div style={{ height: `${heightPt}pt` }} aria-hidden />}
      </SizedRows>
    );
  }

  if (node.kind === "divider") {
    return <hr className="my-2 border-t border-slate-400" />;
  }

  if (node.kind === "answerLines") {
    return (
      <SizedRows
        node={node}
        ctx={ctx}
        value={node.lines}
        pxPerUnit={ANSWER_LINE_PITCH_PX}
        min={MIN_ANSWER_LINES}
        step={1}
        unit={["line", "lines"]}
      >
        {(lines) => <AnswerLinesView lines={lines} />}
      </SizedRows>
    );
  }

  if (node.kind === "answerSpace") {
    return (
      <SizedRows
        node={node}
        // A fill element's count is the paginator's output, so the drag handle is
        // withheld — a dragged value would be overwritten by the next resolution.
        ctx={node.fill ? undefined : ctx}
        value={node.lines}
        pxPerUnit={LQ_LINE_ADVANCE_PX}
        min={MIN_ANSWER_LINES}
        step={1}
        unit={["line", "lines"]}
      >
        {(lines) => <AnswerSpaceView lines={lines} />}
      </SizedRows>
    );
  }

  if (node.kind === "answerGraph") {
    return <AnswerGraphOnPage node={node} language={language} controls={ctx?.answerGraph} />;
  }

  if (node.kind === "pageBreak") {
    // Nothing is drawn here. A manual page break is handled by the paginator, which
    // starts a new sheet at this point — so the break shows up as an actual page
    // edge rather than as a marker printed inside one long page. Rendering anything
    // would put a stray gap at the top of the following page.
    return null;
  }

  if (node.kind === "source") {
    /*
     * A labelled source panel (§ SourceNode).
     *
     * A bordered `div`, deliberately **not** a `<table>` — the cell-selection and
     * marquee queries are scoped to `#print-root` and find every table in it, so a
     * frame that was itself a table would join a sweep started in the real table
     * inside it. The .docx needs the layout table; the screen does not, and the probe
     * measures this box either way.
     */
    return (
      <div
        data-block-id={node.blockId}
        // The .docx frame is a one-cell table, so its text tabs from the cell's edge.
        data-tab-origin=""
        style={{
          border: node.framed ? "1px solid #000" : undefined,
          // Literal hex and points: this is on the paper, not chrome.
          padding: node.framed ? "5.65pt" : undefined,
          // The frame lines up with its own label rather than the page margin — the
          // reference puts the stem sentence, every "Source X:" and every frame edge on
          // one column, with only the question number out in the gutter. Twips to
          // points, the same conversion every other indented node makes.
          ...(node.indent ? { marginLeft: `${node.indent / 20}pt` } : undefined),
        }}
      >
        {node.nodes.map((child, index) => (
          <NodeView key={index} node={child} language={language} ctx={ctx} />
        ))}
      </div>
    );
  }

  if (node.kind === "figureRow") {
    // The figure and its companion table, vertically centred beside each other — the
    // reference's own alignment (§ FigureRowNode). The children are ordinary nodes
    // rendered through this same view, so the figure keeps its resize handles and the
    // table its grid controls; only the flex frame is new. The table's fractional
    // width resolves against its own flex column, exactly as the .docx resolves the
    // nested table against its cell.
    const figure = (
      <div className="min-w-0 shrink-0" style={{ maxWidth: "70%" }}>
        <NodeView node={node.figure} language={language} ctx={ctx} />
      </div>
    );
    const table = (
      <div className="min-w-0 flex-1">
        <TableNodeView node={node.table} language={language} ctx={ctx} />
      </div>
    );
    return (
      <div className="flex items-center gap-4">
        {node.tableSide === "left" ? (
          <>
            {table}
            {figure}
          </>
        ) : (
          <>
            {figure}
            {table}
          </>
        )}
      </div>
    );
  }

  if (node.kind === "optionRow") {
    // A row of figure-bearing MCQ options (§ OptionRowNode): equal columns, top
    // aligned so the letters sit level whatever their figures' heights — the .docx's
    // borderless layout table, drawn as a flex row. The children are ordinary nodes
    // rendered through this same view, so the lettered line stays editable and a
    // figure keeps its resize handles; only the grid frame is new.
    // A text grid flows its cells `perRow` to a row from its indent, a gap clear after
    // every column but the last: the .docx's table, cell for cell.
    const grid = node.textGrid;
    const perRow = grid ? grid.perRow : Math.max(1, node.cells.length);
    const rows: RenderNode[][][] = [];
    for (let start = 0; start < node.cells.length; start += perRow) {
      rows.push(node.cells.slice(start, start + perRow));
    }
    return (
      <div style={grid ? { marginLeft: `${grid.indent / 20}pt` } : undefined}>
        {rows.map((row, rowIndex) => (
          <div key={rowIndex} className="flex items-start">
            {row.map((cell, index) => (
              <div
                key={index}
                className="min-w-0 flex-1"
                style={
                  grid && index < perRow - 1 ? { paddingRight: `${grid.gap / 20}pt` } : undefined
                }
              >
                {node.figureLabels ? (
                  // A figure grid's label sits at its figure's upper-left corner (k-0555):
                  // label and figure share a box as wide as the figure, placed where the
                  // figure alone was, so the label starts where the figure does.
                  <div style={figureLabelBox(cell)}>
                    {cell.map((child, childIndex) => (
                      <NodeView key={childIndex} node={child} language={language} ctx={ctx} />
                    ))}
                  </div>
                ) : (
                  cell.map((child, childIndex) => (
                    <NodeView key={childIndex} node={child} language={language} ctx={ctx} />
                  ))
                )}
              </div>
            ))}
          </div>
        ))}
        {/* The structural blank line Word requires after every table — `optionRowXml`
            emits an empty 12pt paragraph after the grid. A real block, not a margin,
            because the paginator measures boxes (§ tables' own trailing spacer). */}
        <div style={{ height: `${BLANK_LINE_PT}pt` }} aria-hidden />
      </div>
    );
  }

  if (node.kind === "diagram") {
    return <DiagramNodeView node={node} language={language} ctx={ctx} />;
  }

  if (node.kind === "image") {
    return (
      <div className={figureAlignClass(node.align)}>
        <BlockCaption node={node} side="above" style="Image Caption" language={language} ctx={ctx} />
        <div style={PICTURE_BOX}>
          <SizedBlock
            blockId={node.blockId}
            widthPx={node.widthPx}
            heightPx={node.heightPx}
            ctx={ctx}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={node.src}
              alt={plain(node.altText.en) || plain(node.altText.zh) || ""}
              width={node.widthPx}
              height={node.heightPx}
              // At its stored size, as the `.docx` places it: the base style's
              // `height: auto` would take the file's own ratio instead, and a page with
              // no editing (a read-only or measuring copy) would paginate a picture the
              // export draws at another height. Editing, `ResizableBlock` sizes it.
              style={{ width: node.widthPx, height: node.heightPx }}
              className="inline-block"
            />
          </SizedBlock>
        </div>
        <BlockCaption node={node} side="below" style="Image Caption" language={language} ctx={ctx} />
      </div>
    );
  }

  return null;
}

/**
 * The click target that activates a dimmed region. Double-click (Word's rule — a
 * single click would activate on every journey to the toolbar); a `button` so Enter
 * works without a pointer; no styling of its own — the dimming is the affordance.
 */
function RegionWake({
  label,
  onWake,
  single,
}: {
  label: string;
  onWake: () => void;
  /**
   * Wake on a single click rather than a double.
   *
   * Word asks for a double-click to step *into* the furniture, but only a single click to
   * come back out to the body — leaving is the cheaper, more common move, and the body is
   * where a worksheet is mostly written. It also keeps the escape route honest: with the
   * body dimmed and inert, a click on blank paper cannot reach the sheet's own
   * "clear the selection" handler, so without this there is no one-click way back.
   */
  single?: boolean;
}) {
  const m = useMessages(PREVIEW_MESSAGES);
  return (
    <button
      type="button"
      data-print-hide
      aria-label={label}
      title={single ? label : m.doubleClickSuffix(label)}
      className="paper-region-wake"
      onDoubleClick={(event) => {
        // The sheet's own click handler treats a landing on non-selectable space as
        // "clear everything", which includes returning focus to the body — so without
        // this the activation would be undone by the same gesture that made it.
        event.stopPropagation();
        onWake();
      }}
      // A single click must not fall through to the paper underneath either: that would
      // clear the selection as a side effect of aiming at an inactive region.
      onClick={(event) => {
        event.stopPropagation();
        if (single) onWake();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          onWake();
        }
      }}
    />
  );
}

/**
 * Header / footer chrome.
 *
 * Rendered in the page margin at true scale so the teacher sees the printed layout.
 *
 * Page-number tokens render twice, and which one is seen depends on the medium. On
 * screen they are a chip (`#` / `N`), because the .docx carries them as Word `PAGE`
 * and `NUMPAGES` *fields* whose value only exists once Word paginates — printing a
 * literal "1" in the preview would be a promise the export cannot keep. In print they
 * become the real number, because the PDF *is* the final paginated artifact and a
 * chip on paper would be a defect. The two are swapped by the print stylesheet.
 */
/**
 * A masthead band read-only (the page-count probe, a preview without editing): the same
 * frame and zones as `BandEditor` and `ReadOnlyBandRow`, so all three agree. A page
 * number prints the sheet's (`SheetPageContext`), as Word's field does.
 */
function MastheadBandRow({
  node,
  language,
}: {
  node: Extract<RenderNode, { kind: "columns" }>;
  language: LanguageMode;
}) {
  const page = useContext(SheetPageContext);
  const cellsIn = (align: ZoneName) =>
    node.cells.filter((cell) => (cell.align ?? "left") === align);
  const zone = (align: ZoneName) => (
    <span data-band-zone="" className={BAND_ZONE_CLASS}>
      {cellsIn(align).map((cell, index) => (
        <Fragment key={index}>
          {index > 0 && BAND_FIELD_SEPARATOR}
          <span className="whitespace-pre-wrap" style={bandFieldStyle({ format: cell.format })}>
            {richNodes(bandCellPageText(cell, language, page), language)}
          </span>
        </Fragment>
      ))}
    </span>
  );
  return (
    <BandRowFrame
      kind="masthead"
      // The exporter writes a stop for every zone with a cell (`bandStops`).
      occupied={{
        left: cellsIn("left").length > 0,
        center: cellsIn("center").length > 0,
        right: cellsIn("right").length > 0,
      }}
      zones={{ left: zone("left"), center: zone("center"), right: zone("right") }}
      className={`${STYLE_CLASS[node.style] ?? ""} ${node.rule ? "border-b border-[#999999] pb-0.5" : ""}`}
    />
  );
}

export function HeaderFooterBand({
  value,
  language,
  edge,
  pageNumber,
  firstOfSection = pageNumber === 1,
  pageCount,
  totalMarks,
  editing,
  editable,
  versionRow,
  teacherMark,
}: {
  value: HeaderFooter;
  language: LanguageMode;
  edge: "header" | "footer";
  /** A versioned paper's "Version B" (`versionHeaderText`), placed as the `.docx` places it. */
  versionRow?: string;
  /** The Teacher version's marker (`teacherMarkPlacement`), placed as the `.docx` places it. */
  teacherMark?: boolean;
  /** 1-based index of the sheet this band belongs to. */
  pageNumber: number;
  /**
   * The body's first sheet, which prints page 1's header and footer. Word's `w:titlePg`
   * belongs to the body section, so on a paper with a cover this is sheet 2 (the cover
   * is its own section). Defaults to `pageNumber === 1`.
   */
  firstOfSection?: boolean;
  pageCount: number;
  totalMarks: number;
  /**
   * Editing handlers, or undefined for a read-only preview.
   *
   * Present means the rows render through `BandEditor` — the same surface the masthead
   * uses — so clicking header text edits it in place and a field can be dragged between
   * the three zones. That reuse is the whole point of a header row being a `Band`.
   */
  editing?: BandEditingHandlers;
  /**
   * Whether this preview allows editing at all — which is *not* the same question as
   * whether this region is the one currently being edited.
   *
   * The two were one flag, and conflating them broke the idle state: an idle region
   * receives no handlers, so a header whose rows are all blank (the default) counted as
   * "nothing to draw" and rendered nothing — leaving no rows to see and nothing to
   * double-click back into. A region must stay visible while it is inactive, or it cannot
   * be reactivated. Only a genuinely read-only preview (a thumbnail, the print path)
   * should collapse an empty band list.
   */
  editable?: boolean;
}) {
  /*
   * Page 1 may print something different, or nothing at all (§ `HeaderFooter.firstPage`).
   * Resolved through the same helper the exporter uses, so what is previewed on page 1 is
   * what Word puts there — the preview used to ignore this entirely, which is why a
   * header suppressed on page 1 still appeared on the first sheet on screen.
   */
  const m = useMessages(PREVIEW_MESSAGES);
  const resolved =
    firstOfSection
      ? firstPageHeaderFooter(value)
      : { bands: value.bands ?? [], rule: value.rule, differs: false };

  // Derived and read-only: the last row, under the running rows wherever they print, or
  // the whole header (every page, no rule) when the document's own prints nothing.
  const versionAlone = versionRow !== undefined && versionRowStandsAlone(value);
  const derivedHere = !firstOfSection || derivedMarksOnPageOne(value, versionRow !== undefined);
  const versionLine =
    versionRow !== undefined && derivedHere ? (
      <div className="flex items-baseline justify-end">
        <span className="mx-0.5 whitespace-pre-wrap font-bold">{versionRow}</span>
      </div>
    ) : null;
  // The teacher marker joins the running rows' last row, or stands alone on a line of its own.
  const markHere = Boolean(teacherMark) && derivedHere;
  const markOnly = markHere && !isHeaderFooterActive(value);
  const place = markHere ? teacherMarkPlacement(value, { totalMarks }, language) : undefined;
  const markLineOf = (drawn: Band[]) =>
    place && !(place.bandId && drawn.some((band) => band.id === place.bandId)) ? (
      <div className="flex items-baseline justify-end">
        <BandTrailText text={TEACHER_HEADER_MARK} />
      </div>
    ) : null;
  if ((versionAlone || markOnly) && !(value.enabled && (editing || editable))) {
    return (
      <div data-band-rows className="mb-2 flex items-baseline gap-2 text-[#111111]">
        <div className="flex-1">
          {markLineOf([])}
          {versionLine}
        </div>
      </div>
    );
  }

  if (!value.enabled) return null;

  // Which row list a structural edit here belongs to (`pageBandScope`): page 1 edits the
  // running rows only in "same" mode, so a row added to a blank page 1 becomes its own.
  const scope: BandScope = pageBandScope(value, firstOfSection ? 1 : Math.max(2, pageNumber));

  /*
   * An empty band list still renders while editing, so there is somewhere to put the
   * first row. Returning null here meant a header whose page-1 rows had all been deleted
   * vanished from the sheet entirely, leaving no surface to rebuild it on and no way back
   * except the dialog.
   *
   * `bandsShouldRender` owns the rule so it can be tested without a DOM — the inline
   * version of it was wrong in a way that only showed up as a surface vanishing mid-edit.
   *
   * Keyed on `editable`, not on `editing`: an idle region has no handlers but must still
   * be drawn, or there is nothing left on the page to double-click back into.
   */
  const bands = resolved.bands;
  const drawsBands = bandsShouldRender(bands, Boolean(editing) || Boolean(editable));
  const markLine = markLineOf(drawsBands ? bands : []);
  if (!drawsBands && !versionLine && !markLine) return null;
  // A blank page 1 is an empty part in Word, with no rule under nothing.
  const blankHere = resolved.differs && resolved.bands.length === 0;
  const rule = versionAlone || markOnly || blankHere ? false : resolved.rule;
  const trail: BandTrail | undefined =
    place?.bandId && drawsBands && !markLine
      ? {
          bandId: place.bandId,
          zone: place.zone,
          text: place.alone ? TEACHER_HEADER_MARK : `${TEACHER_HEADER_JOIN}${TEACHER_HEADER_MARK}`,
        }
      : undefined;

  const body = !drawsBands ? null : editing ? (
    <BandEditor
      bands={bands}
      kind="header"
      language={language}
      totalMarks={totalMarks}
      onMove={editing.onMove}
      onEditField={editing.onEditField}
      onRemoveField={editing.onRemoveField}
      onAddField={editing.onAddField}
      onAddRow={editing.onAddRow ? () => editing.onAddRow!(scope) : undefined}
      onRemoveRow={editing.onRemoveRow}
      page={{ number: pageNumber, count: pageCount }}
      // Named per surface, and page 1 says so — three band lists print on one sheet and
      // they look alike, so "which header am I changing" has to be visible where the
      // change is made rather than only in a dialog that covers it.
      label={
        scope === "firstPage"
          ? edge === "header"
            ? m.page1Header
            : m.page1Footer
          : firstPageHeaderFooter(value).differs
            ? edge === "header"
              ? m.headerPages2
              : m.footerPages2
            : edge === "header"
              ? m.headerEvery
              : m.footerEvery
      }
      selection={editing.selection}
      trail={trail}
    />
  ) : (
    bands.map((band) => (
      <ReadOnlyBandRow
        key={band.id}
        band={band}
        language={language}
        totalMarks={totalMarks}
        page={{ number: pageNumber, count: pageCount }}
        trail={trail?.bandId === band.id ? trail : undefined}
      />
    ))
  );

  return (
    <div
      // The printed rows, and the only thing the paginator may measure — the region's
      // wake overlay is a sibling and would otherwise be counted as header height.
      data-band-rows
      /*
       * Header and footer text is **black**, like every other mark on the paper.
       *
       * It was `text-slate-600`, which is wrong twice over. The exporter writes no
       * `w:color` for these runs, so Word prints them black — a grey preview was
       * therefore lying about the document, the same way the dropped `w:jc` was. And a
       * `slate` token is a *chrome* colour: the paper never themes, so anything drawn on
       * it takes a literal value (§ UI tokens vs the paper).
       *
       * The rule keeps its own grey: it is a hairline, and `#999999` is the literal the
       * exporter puts in `w:pBdr`, 1pt from the text (`w:space="1"`), as Word sets it.
       *
       * **No size of its own**: the exporter writes these paragraphs in `Normal`, the
       * document's body size (`baseFontSize`) on the fixed 12pt line, so the rows take
       * `.paper`'s. A 9pt preview wrapped long rows where Word does not.
       */
      className={`flex items-baseline gap-2 text-[#111111] ${
        edge === "header"
          ? rule
            ? "mb-2 border-b border-[#999999] pb-[1pt]"
            : "mb-2"
          : rule
            ? "mt-2 border-t border-[#999999] pt-[1pt]"
            : "mt-2"
      }`}
    >
      {/* `min-w-0`: a band row in its one-line layout is as wide as its text at least,
          and without it that width would widen the header past the margin. */}
      <div className="min-w-0 flex-1">
        {body}
        {markLine}
        {versionLine}
      </div>
    </div>
  );
}

/**
 * One header row, rendered without any editing chrome.
 *
 * Used by the read-only preview and the print path, where `BandEditor`'s zone outlines
 * and add buttons must not appear at all — not hidden, absent (§ read-only preview).
 */
function ReadOnlyBandRow({
  band,
  language,
  totalMarks,
  page,
  trail,
}: {
  band: Band;
  language: LanguageMode;
  totalMarks: number;
  /** The sheet being drawn, so a page-number field prints its number (§ `withPageNumber`). */
  page?: { number: number; count: number };
  trail?: BandTrail;
}) {
  const zones = zonesOf(band);
  const cell = (name: ZoneName) => {
    const trailHere = trail?.zone === name;
    const fields = zones[name].map((field, index) => (
      <Fragment key={field.id}>
        {index > 0 && BAND_FIELD_SEPARATOR}
        {/* `bandFieldStyle` is shared with `BandEditor` rather than reimplemented, and it
            was previously missing here entirely: a field's `fontSize`, weight, colour and
            font were dropped, so a 14pt bold title previewed *and printed* at the
            container's 12pt. That also made the region focus look like a bug — entering
            the header seemed to enlarge its text, when the idle state was the wrong one.
            `whitespace-pre-wrap` for the reason `BandEditor` sets it: a field's wording
            carries its own spacing ("Full marks: " · 45 · " marks"), and HTML would
            collapse it away — here on the path that actually prints and becomes the PDF. */}
        <span
          className={trailHere ? "whitespace-pre" : "whitespace-pre-wrap"}
          style={bandFieldStyle(field)}
        >
          {/* The sheet is passed to `bandFieldPrintText`, which substitutes the page
              number only when one is given — the .docx backend passes none, so Word
              still gets the placeholder it needs to emit a live PAGE field rather than a
              literal frozen to whichever page the preview happened to draw. In bilingual
              mode it empties a side that would repeat the other, so a paper code or a
              bare page number prints once, as in the .docx (§ `bandFieldPrintSides`).

              Rendered through `richNodes` in every case, including page numbers: the
              wording around a number is authored rich text now, so flattening it to
              `plain` here would drop a bold or coloured run that the editing path and
              the export both honour. */}
          {richNodes(bandFieldPrintText(field, { totalMarks, page }, language), language)}
        </span>
      </Fragment>
    ));
    return (
      <span data-band-zone="" className={BAND_ZONE_CLASS}>
        {trailHere ? (
          // The marker runs on along its zone's line, as in Word; it never wraps.
          <span className="whitespace-pre">
            {fields}
            <BandTrailText text={trail.text} />
          </span>
        ) : (
          fields
        )}
      </span>
    );
  };
  return (
    <BandRowFrame
      kind="header"
      occupied={headerZonesPrinting(band, { totalMarks }, language, trail)}
      zones={{ left: cell("left"), center: cell("center"), right: cell("right") }}
    />
  );
}

/**
 * One draggable item on the page.
 *
 * Direct manipulation is the point: the teacher grabs the thing itself rather than a
 * proxy row in a list. The drop indicator is drawn on the hovered item's leading or
 * trailing edge depending on which half the pointer is in, so the insertion point is
 * always visible before the drop commits.
 *
 * The handle is a hover-revealed grip rather than the whole element, because the
 * element's text is already a click target for editing — making the text itself
 * draggable would make it impossible to select a word.
 */
/*
 * How tall a row must be to carry the grip's chevrons.
 *
 * The full pill is 34px: a 12px grip glyph, two 8px chevrons and 2px of padding. Below
 * that the chevrons come off and the glyph alone stands in, so a short row's handle cannot
 * spill onto its neighbours'.
 *
 * The 34 is deliberately a **constant, not a measurement** — see `showChevrons` for why
 * measuring it closes a loop.
 */
const CHEVRON_MIN_HEIGHT_PX = 34;

/** One blank body line in page pixels — what a gap drag steps by. */
const GAP_LINE_PX = BLANK_LINE_PT * PT_TO_PX;

/**
 * Drag-to-adjust for the between-question gap, on any paper shape (§ `Question.gapBefore`).
 *
 * Mounted over the question's leading blank lines. The pill sits in the **right
 * margin**: the centre of the boundary belongs to the insert caret's `+`, and the left
 * margin to the reorder grips, so the right edge is the one clear lane. Revealed by
 * hovering the question (`group/drag`), like the rest of its chrome.
 *
 * Standard gesture rules: delta ÷ scale, in-flight value local with a live readout,
 * one commit on release, no commit without travel. The page does not reflow until the
 * release — the readout is the feedback, exactly as a spacer drag reads.
 */
function GapAdjuster({
  gapLines,
  renderedLines,
  scale,
  onCommit,
}: {
  /** The boundary's current target width in blank lines (§ `adjustableGap`). */
  gapLines: number;
  /** Leading spacers actually rendered, for sizing the strip the pill centres in. */
  renderedLines: number;
  scale: number;
  onCommit: (lines: number) => void;
}) {
  const m = useMessages(PREVIEW_MESSAGES);
  const [draft, setDraft] = useState<number | undefined>();
  const gesture = useRef<{ startY: number; start: number; pointerId: number } | null>(null);
  const latest = useRef<number | undefined>(undefined);

  const finish = () => {
    const active = gesture.current;
    const next = latest.current;
    gesture.current = null;
    latest.current = undefined;
    setDraft(undefined);
    if (!active || next === undefined) return;
    // A click that merely brushed the pill must not spend an undo entry.
    if (next !== active.start) onCommit(next);
  };

  const live = draft ?? gapLines;
  const stripHeight = Math.max(renderedLines, 1) * GAP_LINE_PX;

  return (
    <span
      aria-hidden={draft === undefined}
      data-print-hide
      // The strip spans the gap but must not catch clicks meant for blank paper or the
      // marquee — only the pill itself is interactive (§ hover chrome needs a hit path).
      className="pointer-events-none absolute inset-x-0 top-0 z-10"
      style={{ height: stripHeight }}
    >
      <button
        type="button"
        aria-label={m.gapAdjustLabel(live)}
        title={m.gapAdjustTitle}
        data-print-hide
        style={{
          cursor: "ns-resize",
          touchAction: "none",
          // Constant on-screen size at any zoom, like every other grip.
          height: 12 / (scale || 1),
          width: 26 / (scale || 1),
          right: -34 / (scale || 1),
        }}
        className={`pointer-events-auto absolute top-1/2 -translate-y-1/2 rounded-full border shadow-sm transition-[opacity,background-color,border-color,color] duration-150 ease-out-soft ${
          draft !== undefined
            ? "border-[#0d77c9] bg-[#0d77c9] text-white opacity-100"
            : "border-[#8fc2e9] bg-white text-[#0d77c9] opacity-0 group-hover/drag:opacity-100"
        }`}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.setPointerCapture(event.pointerId);
          gesture.current = { startY: event.clientY, start: gapLines, pointerId: event.pointerId };
          latest.current = gapLines;
          setDraft(gapLines);
        }}
        onPointerMove={(event) => {
          const active = gesture.current;
          if (!active || event.pointerId !== active.pointerId) return;
          const delta = (event.clientY - active.startY) / (scale || 1) / GAP_LINE_PX;
          const next = Math.min(9, Math.max(1, Math.round(active.start + delta)));
          latest.current = next;
          setDraft(next);
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        onClick={(event) => event.stopPropagation()}
      >
        {/* Two hairlines: the glyph for "this edge drags vertically". */}
        <span className="pointer-events-none absolute inset-x-1.5 top-[35%] h-px bg-current opacity-60" />
        <span className="pointer-events-none absolute inset-x-1.5 bottom-[35%] h-px bg-current opacity-60" />
      </button>
      {/* The live readout, so the drag is a measurement rather than a guess. */}
      {draft !== undefined && (
        <span
          className="pointer-events-none absolute top-1/2 -translate-y-1/2 rounded bg-[#2c2a28] font-sans text-white shadow-sm"
          style={{
            right: -34 / (scale || 1) - 60 / (scale || 1),
            padding: `${1 / (scale || 1)}px ${4 / (scale || 1)}px`,
            fontSize: 11 / (scale || 1),
            lineHeight: 1.4,
          }}
        >
          {m.lineCount(live)}
        </span>
      )}
    </span>
  );
}

function DraggableItem({
  id,
  dragId,
  onDragStart,
  onDragEnd,
  onDrop,
  multiSelected,
  dragCount,
  runRole,
  runLength,
  isInsertAnchor,
  onAnchorHere,
  onInsertHere,
  children,
  className = "",
}: {
  id: string;
  dragId?: string;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDrop: (position: "before" | "after") => void;
  /** Part of a marquee/⌘A multi-selection. */
  multiSelected?: boolean;
  /**
   * How many items this grip would carry — the selection size when the item is part of
   * one, otherwise 1. Only used to decide whether the whole selection should read as
   * in-flight, so the other members dim alongside the one under the pointer.
   */
  dragCount?: number;
  /**
   * Where this item sits in an unbroken run of selected items.
   *
   * A selection of adjacent items shows **one** tall pill spanning the run rather than
   * a stack of identical small ones: the run moves as a single thing, so one handle is
   * the honest control for it, and a column of pills invites aiming at a particular one
   * as though they did different things. `head` draws the pill and stretches it over
   * the members below; `tail` members draw none. A gap in the selection starts a new
   * run, so two separate groups keep two separate handles.
   */
  runRole?: "head" | "tail";
  /** How many items the pill must span, when this item is a run's `head`. */
  runLength?: number;
  /**
   * This item is the add rail's insertion anchor: the next thing added lands directly
   * below it, and the caret says so.
   */
  isInsertAnchor?: boolean;
  /** Claim this item's trailing edge as the insert position, from the gap's `+`. */
  onAnchorHere?: () => void;
  /** Open the insert menu for this position. */
  onInsertHere?: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  const [edge, setEdge] = useState<"before" | "after" | undefined>();
  // In flight either because this is the grabbed item, or because it travels with it as
  // part of the same selection. Without the second case a bulk drag dimmed one item
  // while four others sat still, reading as "only this one is moving".
  const isDragging =
    dragId === id || (Boolean(dragId) && multiSelected && (dragCount ?? 1) > 1);
  const m = useMessages(PREVIEW_MESSAGES);
  const isTarget = Boolean(dragId) && !isDragging;

  /*
   * How far a run's merged pill has to stretch.
   *
   * Measured rather than derived: the members are separate siblings of unknown and
   * unequal height — a one-line divider and a five-part structured question are both
   * one item — so the span is only knowable from the laid-out DOM. It is re-measured
   * whenever the run's identity or length changes, and on resize, because a reflow that
   * rewraps a question changes the run's height without changing its membership.
   *
   * The pill is positioned from *this* item's top, so the height wanted is the distance
   * from here to the last member's bottom.
   */
  const rootRef = useRef<HTMLDivElement>(null);
  const [runHeight, setRunHeight] = useState<number | undefined>();
  const isRunHead = runRole === "head" && (runLength ?? 1) > 1;

  /*
   * This item's own height, so the grip can never be taller than the row it belongs to.
   *
   * The document runs on a fixed 12pt line with no paragraph spacing (§ One fixed line),
   * so a one-line item's row is ~20px while the grip's intrinsic content — two chevrons,
   * a grip glyph and its padding — is 34px. Every short row therefore grew a pill that
   * spilled 14–26px into its neighbours, and a column of headings and questions rendered
   * as a stack of overlapping chips.
   */
  const [itemHeight, setItemHeight] = useState<number | undefined>();

  /*
   * Measured, and only stored when it actually changes. The observer's result styles a
   * child of the node it observes — a feedback loop. Rounding gives it a fixed point
   * (sub-pixel heights never settle → "Maximum update depth exceeded"), and comparing
   * before setting makes the steady state free.
   */
  useEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    const measure = () => {
      const next = Math.round(node.getBoundingClientRect().height);
      setItemHeight((current) => (current === next ? current : next));
    };
    const frame = requestAnimationFrame(measure);
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [id]);

  /*
   * Does this row have room for the chevrons? A merged pill always keeps them; other
   * rows decide from `itemHeight` — a bistable feedback loop unless the threshold is a
   * **fixed constant** (never derived from what is drawn) and the observer rounds.
   * Before first measurement chevrons are off: a pill drawn too tall overlaps its
   * neighbours, one too short merely looks plain.
   */
  const showChevrons = isRunHead || (itemHeight ?? 0) >= CHEVRON_MIN_HEIGHT_PX;

  useEffect(() => {
    // A stale height on a non-head needs no clearing: the pill below only reads
    // `runHeight` when `isRunHead`, and the next run this item heads re-measures before
    // painting. Clearing it here would be a synchronous setState in an effect for a
    // value nothing is currently rendering.
    if (!isRunHead) return;
    const measure = () => {
      const node = rootRef.current;
      if (!node) return;
      /*
       * Walk the *wrappers*, not this element.
       *
       * Each block is rendered inside its own `<div key={block.key}>` on the sheet, so
       * `DraggableItem`'s root has no siblings at all — walking from it found nothing
       * and the pill stayed one item tall. The wrapper is what sits in the page's flex
       * column beside the run's other members.
       */
      let last: Element = node.parentElement ?? node;
      for (let step = 1; step < (runLength ?? 1); step += 1) {
        const next = last.nextElementSibling;
        // A run split by a page break loses its remaining members to the next sheet, so
        // the walk simply stops and the pill spans the part on this page.
        if (!next) break;
        last = next;
      }
      // Rounded and compared before storing, for the same reason `itemHeight` is: this
      // observes the whole page column and writes a `height` back onto a node inside it,
      // so an unconditional setState is a loop that a fractional pixel keeps alive.
      const next = Math.round(
        last.getBoundingClientRect().bottom - node.getBoundingClientRect().top,
      );
      setRunHeight((current) => (current === next ? current : next));
    };
    // After the selection's re-render has committed, so the run is laid out — and so
    // the first measurement is not a synchronous setState inside the effect, which
    // cascades a second render before the browser has painted the first.
    const frame = requestAnimationFrame(measure);
    const observer = new ResizeObserver(measure);
    // The run's own box and its last member both move it; observing the page column
    // catches a reflow anywhere above that shifts the whole run.
    if (rootRef.current) observer.observe(rootRef.current);
    // The sheet's flex column: a reflow in any member changes where the run ends.
    const column = rootRef.current?.parentElement?.parentElement;
    if (column) observer.observe(column);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [isRunHead, runLength, id]);

  return (
    <div
      ref={rootRef}
      data-flow-id={id}
      onDragOver={(event) => {
        if (!isTarget) return;
        event.preventDefault();
        const bounds = event.currentTarget.getBoundingClientRect();
        setEdge(
          event.clientY < bounds.top + bounds.height / 2 ? "before" : "after",
        );
      }}
      onDragLeave={() => setEdge(undefined)}
      onDrop={(event) => {
        if (!isTarget || !edge) return;
        event.preventDefault();
        onDrop(edge);
        setEdge(undefined);
      }}
      className={`group/drag relative rounded ${isDragging ? "opacity-40" : ""} ${
        multiSelected ? MULTI_SELECTED_ITEM : ""
      } ${className}`}
    >
      {edge && (
        // The insertion line, with a cap at each end. A bare 2px rule was easy to
        // mistake for the document's own divider element; the caps read unambiguously
        // as "this is where it lands".
        <span
          aria-hidden
          className={`pointer-events-none absolute inset-x-0 z-20 flex items-center ${
            edge === "before" ? "-top-0.5" : "-bottom-0.5"
          }`}
        >
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#0d77c9]" />
          <span className="h-0.5 flex-1 bg-[#0d77c9]" />
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#0d77c9]" />
        </span>
      )}

      {/*
       * The insert gap. Reserves no space (absolutely positioned across the trailing
       * edge — the page must break where Word breaks). The caret is the drop
       * indicator's own dot–line–dot shape: a drop and an insert put an item in the
       * identical position. `data-print-hide`; absent in print preview.
       */}
      {onInsertHere && (
        /*
         * Hovering **previews** the position; it does not take it.
         *
         * An earlier version moved the anchor on `mouseenter`, which meant sweeping the
         * pointer down the page silently rewrote where the rail would insert — the
         * destination then depended on where the mouse came to rest, which is not a
         * decision anyone made. The anchor moves on a click or on the `+`; the gap under
         * the pointer just shows what taking it would mean.
         */
        <span
          data-print-hide
          className="group/gap absolute inset-x-0 -bottom-1.5 z-10 flex h-3 items-center"
        >
          {/*
           * Three weights, because these are three different claims. The anchored gap is
           * a *standing* state — it sits on the page until something moves it, so at full
           * strength it reads as a rule the document owns, and on the last item it looks
           * like a divider. Half strength says "here" without competing with the text.
           * Hovering is fainter still: it is only a preview.
           */}
          <span
            aria-hidden
            className={`pointer-events-none flex flex-1 items-center transition-opacity duration-150 ease-out-soft ${
              isInsertAnchor
                ? "opacity-55 group-hover/gap:opacity-100"
                : "opacity-0 group-hover/gap:opacity-30"
            }`}
          >
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#0d77c9]" />
            <span className="h-0.5 flex-1 bg-[#0d77c9]" />
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#0d77c9]" />
          </span>
          {/*
           * The + sits centred **on** the caret line, not in the margin (the margin
           * is the drag grips' column). It carries the paper's own background so the
           * rule passes behind it — literal hex per the token rule.
           */}
          <button
            type="button"
            data-print-hide
            aria-label={m.insertHere}
            title={m.insertHere}
            onClick={(event) => {
              event.stopPropagation();
              onAnchorHere?.();
              onInsertHere();
            }}
            className={`absolute left-1/2 flex h-4 w-4 -translate-x-1/2 cursor-pointer items-center justify-center rounded-full border border-[#8fc2e9] bg-white text-[#0d77c9] shadow-sm transition-[opacity,background-color,border-color,scale] duration-150 ease-out-soft hover:border-[#0d77c9] hover:bg-[#eef6fc] active:scale-[0.97] ${
              isInsertAnchor
                ? "opacity-55 group-hover/gap:opacity-100"
                : "opacity-0 group-hover/gap:opacity-100"
            }`}
          >
            <PlusIcon size={10} />
          </button>
        </span>
      )}
      {/*
       * The drag grip, in the page margin so it never covers content. A quiet but
       * always-visible pill (hiding it made reordering undiscoverable; muted with
       * colour, not opacity, which faded the border that makes it read as a control),
       * chevrons to say which axis it moves, ~20x30 hit target held inside `-left-7`
       * so the narrow margin preset doesn't hang it off the sheet.
       */}
      {/*
       * A run's non-head members draw no grip at all: the head's pill already spans
       * them, and a second control inside the same span would offer a choice that does
       * not exist — every one of them moves the identical run.
       */}
      {runRole !== "tail" && (
      <span
        draggable
        // Marks the one place a pointer-down belongs to drag-to-reorder rather than to
        // a marquee sweep. The sweep guard tests for this attribute, so the two
        // gestures divide by *where* the press lands instead of the sweep conceding
        // every item body to a drag that can only ever start on this grip.
        data-drag-grip
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          // The native drag image would be a full-page-width slab of text scaled by
          // the preview's zoom; `DragGhost` draws a compact chip instead.
          hideNativeDragImage(event);
          onDragStart();
        }}
        onDragEnd={() => {
          onDragEnd();
          setEdge(undefined);
        }}
        role="button"
        tabIndex={-1}
        data-print-hide
        aria-label={m.dragToReorder}
        title={m.dragToReorder}
        /*
         * Literal hex throughout: this sits on the paper, which never themes, so a
         * semantic token would paint a dark chip on a white page in dark mode.
         *
         * Height: a merged pill spans its whole run, so it is sized in px from the
         * measurement above rather than hugging one item's first line. Every other grip
         * is **capped at its own row's height**, because on a 12pt line an item can be
         * shorter than the grip's intrinsic content and the overflow lands on top of the
         * neighbouring grips. `top-0.5` is dropped from the budget so the cap accounts
         * for the offset the pill is already sitting at.
         */
        style={
          isRunHead && runHeight
            ? { height: `${runHeight}px` }
            : itemHeight
              ? { maxHeight: `${Math.max(itemHeight - 2, 12)}px` }
              : undefined
        }
        className={`absolute -left-[26px] top-0.5 flex w-[18px] cursor-grab flex-col items-center justify-center gap-0 overflow-hidden rounded border py-0.5 leading-none transition-colors duration-150 ease-out-soft active:cursor-grabbing ${
          isDragging
            ? "border-[#0d77c9] bg-[#0d77c9] text-white shadow-sm"
            : isRunHead
              // A selected run's handle is already "on", so it takes the accent at rest
              // rather than the quiet paper grey — it is describing a live selection,
              // not offering an affordance that has yet to be engaged.
              ? "border-[#5ba8dd] bg-[#d9ebf8] text-[#0d77c9] shadow-[0_1px_1.5px_rgba(0,0,0,0.07)] hover:!border-[#0d77c9] hover:!bg-[#bcdcf2]"
              : "border-[#cfc9c2] bg-[#faf9f8] text-[#9a948e] shadow-[0_1px_1.5px_rgba(0,0,0,0.07)] group-hover/drag:border-[#8fc2e9] group-hover/drag:bg-white group-hover/drag:text-[#6b6764] hover:!border-[#0d77c9] hover:!bg-[#d9ebf8] hover:!text-[#0d77c9]"
        }`}
      >
        {/* Resting opacity is carried by the *colour*, not by `opacity`: fading the
            whole pill washed out its border too, which is the part that makes it read
            as a control at all. Colour-only muting keeps the shape crisp while it
            recedes. */}
        {/*
         * On a merged pill the chevrons pin to the two ends of the span while the count
         * holds the middle, so the handle reads as bracketing the run it covers. Packed
         * together in the centre they described only their own 34px, leaving a tall
         * pill looking like a short one floating in a tall box.
         *
         * They are **dropped entirely on a short row**. The chevrons are decorative —
         * they say "this can move up or down", which the grip glyph already implies —
         * and they are the ~16px that does not fit beside a single 12pt line. Clipping
         * them instead would leave half an arrowhead against the pill's edge.
         */}
        {showChevrons && <ChevronUpIcon size={8} />}
        {isRunHead ? (
          <span className="flex flex-1 flex-col items-center justify-center gap-1">
            <GripIcon size={12} />
            <span className="text-[9px] font-semibold tabular-nums">{runLength}</span>
            <GripIcon size={12} />
          </span>
        ) : (
          <GripIcon size={12} />
        )}
        {showChevrons && <ChevronDownIcon size={8} />}
      </span>
      )}
      {children}
    </div>
  );
}

/**
 * One item in the printed flow, with the node that renders it.
 *
 * The packing rules — what opens a page, which trailing page survives — live in
 * `pagination.ts` as pure functions over `PackItem`; this adds only the React node,
 * which is the part that cannot be tested without a DOM.
 */
export interface FlowBlock extends PackItem {
  node: React.ReactNode;
  /**
   * Drawn instead of `node` when the block opens a sheet: a table continued from the sheet
   * before, its heading rows on top again (§ `PackItem.leadKey`, which charges for them).
   */
  lead?: React.ReactNode;
  /**
   * The same content re-rendered for one slice of its nodes, for a block the paginator
   * had to break across sheets. Absent on blocks that cannot be split (the masthead, the
   * instructions, a page break), which is why `node` stays the thing sheets normally draw.
   */
  slice?: (range: { from: number; to: number }) => React.ReactNode;
  /**
   * Node indices this block may be broken *after*, from the IR's own `keepNext` chain.
   *
   * The measured heights land beside them as `breakPoints` once the probe has run
   * (§`usePagination`). Kept separate from the heights because the two come from different
   * places and only one of them changes when a teacher retypes a line.
   */
  breakAfter?: number[];
}

/**
 * Where an item's nodes may be broken across sheets: after any node that does not keep
 * with the next one.
 *
 * `keepNext` is the IR's existing statement of "these two belong together", authored by the
 * block builders (a source's label keeps to its frame, a stem to its parts, part (d)'s
 * lead-in to its table) and read natively by Word. Deriving the preview's break candidates
 * from the *same* field is what makes the sheet the screen ends and the page the `.docx`
 * ends the same one — on the reference booklet's question 11 both break before part (d).
 *
 * The last node is never a candidate: a break after it would leave an empty continuation.
 */
export function breakAfterNodes(nodes: RenderNode[]): number[] {
  const indices: number[] = [];
  for (let index = 0; index < nodes.length - 1; index += 1) {
    const node = nodes[index];
    const keeps = 'keepNext' in node ? node.keepNext : undefined;
    if (!keeps) indices.push(index);
  }
  return indices;
}

/** Whether an item's last node keeps with whatever follows it, as Word reads `keepNext`. */
export function keepsWithNext(nodes: RenderNode[]): boolean {
  const last = nodes[nodes.length - 1];
  return Boolean(last && 'keepNext' in last && last.keepNext);
}

/**
 * Splits the flow across real sheets. Pagination is *measured*, not computed (only
 * the browser knows font metrics, bilingual stacking and wrapping): the flow renders
 * once in a hidden probe at true content width, heights are recorded, blocks pack
 * into page-height buckets.
 *
 * A block that fits is kept whole. One that does not is broken where Word breaks it: at
 * the last boundary its IR's `keepNext` chain allows that fits (§ `packPages`). The probe
 * therefore measures each block's *nodes* as well as the block, so the packer has
 * boundaries to choose from.
 */
/** Never mutated: each measurement is a new map. */
const NO_HEIGHTS: Map<string, number> = new Map();
const NO_NODE_HEIGHTS: Map<string, number[]> = new Map();

/**
 * Where the probe files an item's repeated-heading heights, one per node (0 = none),
 * beside its node bottoms in the same map so one comparison covers both.
 */
const headingLeadsKey = (key: string) => `${key}\u0000heading`;

export function usePagination(
  blocks: FlowBlock[],
  contentHeightPx: number,
  deps: unknown[],
): {
  pages: FlowBlock[][];
  /** For each page, the id of the manual break that opened it, if one did. */
  openedBy: (string | undefined)[];
  /** Each block's measured height, for callers that need to reason about a page's fill. */
  heights: Map<string, number>;
  /** Each block's boundary gap, shed when it leads a sheet. */
  leadGaps: Map<string, number>;
  /** The slice each placement renders, for the blocks that had to be broken. */
  fragments: Map<string, ItemFragment>;
  probeRef: React.RefObject<HTMLDivElement | null>;
  /**
   * Whether this render packed from the latest measurement. False for the one render
   * after a change whose re-measure is still on its way: effects that write what they
   * measure back into the model wait for the next (a cancelled 題庫 drag must leave the
   * document exactly as it was).
   */
  isFresh: () => boolean;
} {
  const probeRef = useRef<HTMLDivElement>(null);
  const [heights, setHeights] = useState<Map<string, number>>(NO_HEIGHTS);
  /** Per block: the cumulative bottom of each of its nodes, from the block's own top. */
  const [nodeHeights, setNodeHeights] = useState<Map<string, number[]>>(NO_NODE_HEIGHTS);
  /**
   * The last measurement handed to the setters. Compared *before* calling them: the
   * effect runs on every keystroke, and even an updater that returns `prev` schedules a
   * second render of the whole document (React cannot bail out eagerly right after an
   * update) — under fast input those pile up into "Maximum update depth exceeded".
   * Starts as the state's own maps, so `isFresh` holds before anything is measured.
   */
  /** Per block: the boundary gap it sheds when it leads a sheet (§ `packPages` `leadGaps`). */
  const [leadGaps, setLeadGaps] = useState<Map<string, number>>(NO_HEIGHTS);
  const lastMeasured = useRef<{
    heights: Map<string, number>;
    nodes: Map<string, number[]>;
    leads: Map<string, number>;
  }>({
    heights: NO_HEIGHTS,
    nodes: NO_NODE_HEIGHTS,
    leads: NO_HEIGHTS,
  });

  // Measure after paint, and re-measure whenever the content or the page geometry
  // changes. A ResizeObserver on the probe catches reflows the dependency list cannot
  // see — a web font finishing loading, or a diagram image arriving late.
  useEffect(() => {
    const probe = probeRef.current;
    if (!probe) return;

    /*
     * Each block's height is the distance from the *previous* block's bottom to its
     * own — summing box + margins double-counts collapsed margins and let a page
     * accept a row too many, so the partition asks the browser what it actually did.
     *
     * Bottom-to-bottom, not top-to-top: the space between two wrapper boxes is the
     * lower block's own leading gap (`spaceBefore` collapses through the wrapper; no
     * style adds any other margin), and it must be charged to the block that owns it.
     * Measured top-to-top, every block absorbed the *next* block's gap instead — so
     * the last item of a page was charged a gap that dies at the page top anyway, and
     * a question Word fits on page 1 broke onto page 2. The final block measures to
     * the probe's end.
     */
    const measure = () => {
      const next = new Map<string, number>();
      const nodeTops = new Map<string, number[]>();
      const nextLeads = new Map<string, number>();
      const children = Array.from(probe.children) as HTMLElement[];
      const probeRect = probe.getBoundingClientRect();
      const probeEnd = probeRect.bottom;
      // Computed margins are layout px; rects are screen px.
      const probeScale = probe.offsetWidth > 0 ? probeRect.width / probe.offsetWidth : 1;
      let prevBottom = probeRect.top;
      for (const [index, child] of children.entries()) {
        const key = child.dataset.blockKey;
        if (!key) continue;
        const bottom =
          index === children.length - 1
            ? Math.max(probeEnd, child.getBoundingClientRect().bottom)
            : child.getBoundingClientRect().bottom;
        const height = Math.max(0, bottom - prevBottom);
        next.set(key, height);
        prevBottom = bottom;

        // What `.leads-sheet [data-gap-carrier]` removes when this block leads a sheet.
        let lead = 0;
        for (const carrier of Array.from(child.querySelectorAll<HTMLElement>("[data-gap-carrier]"))) {
          lead += (parseFloat(getComputedStyle(carrier).marginTop) || 0) * probeScale;
        }
        if (lead > 0) nextLeads.set(key, Math.min(lead, height));

        /*
         * The cumulative bottom of each of the block's nodes, measured from the block's
         * own top — the raw material for the split's candidate boundaries.
         *
         * Read off the item wrapper's DOM children, which are 1:1 with the IR nodes
         * because `ItemBody` maps one `NodeView` per node. Measured only here, in the
         * probe: the sheets render the *same* markup, but a block already split has only
         * part of it on each one, and measuring a piece cannot tell us where the whole
         * would have broken.
         */
        const item = child.firstElementChild?.matches?.('[data-question-id],[data-layout-id]')
          ? child.firstElementChild
          : child.querySelector('[data-question-id],[data-layout-id]');
        if (item) {
          const top = item.getBoundingClientRect().top;
          const below = (element: Element) =>
            Math.max(0, element.getBoundingClientRect().bottom - top);
          const tops: number[] = [];
          const leads: number[] = [];
          for (const node of Array.from(item.children) as HTMLElement[]) {
            /*
             * A table drawn from several row pieces is one element for several nodes
             * (`bodyEntries`): each piece ends at its last row's bottom, the last at the
             * element's own (its caption and closing blank line). A piece after the first
             * that opens a sheet draws the heading rows again, measured here as they print.
             */
            const counts = node.dataset.tablePieces?.split(",").map(Number);
            const table = counts
              ? node.querySelector<HTMLTableElement>("table[data-table-block]")
              : null;
            if (!counts || !table) {
              tops.push(below(node));
              leads.push(0);
              continue;
            }
            const heading = Number(node.dataset.headingRows ?? 0);
            const headingPx =
              heading > 0 && table.rows[heading - 1] && table.rows[0]
                ? table.rows[heading - 1].getBoundingClientRect().bottom -
                  table.rows[0].getBoundingClientRect().top
                : 0;
            let row = 0;
            counts.forEach((count, index) => {
              row += count;
              const last = index === counts.length - 1;
              tops.push(last || !table.rows[row - 1] ? below(node) : below(table.rows[row - 1]));
              leads.push(index > 0 ? headingPx : 0);
            });
          }
          nodeTops.set(key, tops);
          if (leads.some((lead) => lead > 0)) nodeTops.set(headingLeadsKey(key), leads);
        }
      }
      // Bail out rather than re-render on an identical measurement.
      const last = lastMeasured.current;
      if (!(last.heights.size === next.size && [...next].every(([k, v]) => last.heights.get(k) === v))) {
        last.heights = next;
        setHeights(next);
      }
      // Compared by value for the reason the block heights are: the effect re-runs per
      // measurement pass, and a fresh Map every time would re-pack on every keystroke.
      if (
        !(
          last.nodes.size === nodeTops.size &&
          [...nodeTops].every(([key, tops]) => {
            const was = last.nodes.get(key);
            return was?.length === tops.length && tops.every((top, i) => was[i] === top);
          })
        )
      ) {
        last.nodes = nodeTops;
        setNodeHeights(nodeTops);
      }
      if (!(last.leads.size === nextLeads.size && [...nextLeads].every(([k, v]) => last.leads.get(k) === v))) {
        last.leads = nextLeads;
        setLeadGaps(nextLeads);
      }
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(probe);
    for (const child of Array.from(probe.children)) observer.observe(child);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  /*
   * Attach the measured boundaries to the blocks that declared legal ones.
   *
   * `breakAfter` (from the IR's `keepNext`) says *where* a break is allowed; the probe says
   * *how tall* the item is up to there. Both halves are needed, and neither is useful
   * alone — so they are joined here, once, rather than inside the packer, which stays pure.
   */
  const packable = useMemo(
    () =>
      blocks.map((block) => {
        const tops = nodeHeights.get(block.key);
        if (!tops || !block.breakAfter || tops.length < 2) return block;
        const breakPoints = block.breakAfter
          .filter((index) => index < tops.length - 1)
          .map((index) => ({ index, height: tops[index] }));
        // Every node boundary, for a keep chain longer than a sheet (§ `looseBreakPoints`).
        const looseBreakPoints = tops.slice(0, -1).map((height, index) => ({ index, height }));
        // A table piece opening a sheet draws its heading again (§ `PackItem.leadAt`).
        const leads = nodeHeights.get(headingLeadsKey(block.key));
        const leadAt = leads
          ? new Map(leads.flatMap((px, index) => (px > 0 ? [[index, px] as const] : [])))
          : undefined;
        return {
          ...block,
          ...(breakPoints.length > 0 ? { breakPoints } : {}),
          looseBreakPoints,
          ...(leadAt && leadAt.size > 0 ? { leadAt } : {}),
        };
      }),
    [blocks, nodeHeights],
  );

  const { pages, openedBy, fragments } = useMemo(
    () => packPages(packable, heights, contentHeightPx, leadGaps),
    [packable, heights, contentHeightPx, leadGaps],
  );

  const isFresh = useCallback(
    () =>
      lastMeasured.current.heights === heights &&
      lastMeasured.current.nodes === nodeHeights &&
      lastMeasured.current.leads === leadGaps,
    [heights, nodeHeights, leadGaps],
  );

  return { pages, openedBy, heights, leadGaps, fragments, probeRef, isFresh };
}

/**
 * Did this click land on empty page? Asked of the click's *target*, walking up
 * (whitespace below the last question is a child of the paper). Anything matching no
 * selectable marker (`data-question-id`, `data-flow-id`, `data-field-id`, a real
 * `button`) is background. The exemption list must name attributes something actually
 * renders — a selector for a non-existent attribute fails silently — so
 * `blankClick.test.ts` asserts the two agree.
 */
/**
 * Two edit targets naming the same model address.
 *
 * Every `EditTarget` is a flat record of scalars, so key-by-key equality is the whole
 * comparison. This runs once per editable node per render — the page asks it for every
 * text on the sheet — which is why it is not a `JSON.stringify` pair: serializing both
 * sides of a comparison that almost always fails on `kind` alone spent the cost of the
 * whole string on its first character.
 */
export function sameTarget(a: EditTarget, b: EditTarget): boolean {
  if (a === b) return true;
  if (a.kind !== b.kind) return false;
  // The union of both key sets, so a key present-but-undefined on one side compares
  // equal to the same key absent on the other — the reading `JSON.stringify` gave it.
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if ((a as Record<string, unknown>)[key] !== (b as Record<string, unknown>)[key]) {
      return false;
    }
  }
  return true;
}

/**
 * Whether `target` prints as a paragraph of its own somewhere in the questions, rather
 * than as one slot of a tab-stop row (`ColumnsNode`) where alignment means nothing.
 */
function printsAsParagraph(questions: RenderedQuestion[], target: EditTarget): boolean {
  return questions.some((question) =>
    question.nodes.some(
      (node) => node.kind === "text" && node.edit !== undefined && sameTarget(node.edit, target),
    ),
  );
}

export function isBlankAreaClick(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return !target.closest(BLANK_CLICK_EXEMPT);
}

/**
 * What a click may land on without counting as "blank paper".
 *
 * Exported so a test can mount the real band rows and assert every field they draw is
 * matched by it — the mismatch above was invisible from either side alone.
 */
export const BLANK_CLICK_EXEMPT =
  "[data-question-id],[data-flow-id],[data-doc-field],[data-field-id],[data-band-rows],button,a,input,textarea,select,[contenteditable='true']";

/**
 * The two printed blocks that are document *fields*, not flow items: title and
 * instructions. They have no flow id, so they carry `data-doc-field` (keyed by
 * `EditTarget` kind — there is exactly one of each) so the marquee can catch them and
 * a click on one is not blank paper. Deleting empties the field rather than removing
 * a row.
 */
const DOC_FIELD_TARGETS: Record<string, EditTarget> = {
  worksheetTitle: { kind: "worksheetTitle" },
  worksheetInstructions: { kind: "worksheetInstructions" },
};

function DocumentField({
  target,
  multiSelected,
  children,
}: {
  target: EditTarget;
  /** Part of a marquee/⌘A selection — styled exactly as `DraggableItem` styles one. */
  multiSelected?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      data-doc-field={target.kind}
      className={`rounded-[3px] ${multiSelected ? MULTI_SELECTED_ITEM : ""}`}
    >
      {children}
    </div>
  );
}

/**
 * One flow item's printed body — the memo boundary that makes a keystroke cheap
 * (paired with `renderWorksheet`'s per-question cache, which keeps an untouched
 * question's nodes array referentially stable). The comparator ignores ctx/handler
 * identity, safe under two contracts: everything ctx closures **read at render time**
 * is flattened into `ctxStamp` (selection, active cell, scale, content width — a
 * missing value is a silent staleness bug), and host handlers close over stable
 * things (`useCallback` over store actions, fresh state via `getState()`).
 */
interface ItemBodyProps {
  item: RenderedItem;
  language: LanguageMode;
  ctx?: EditContext;
  /** Flattened render-relevant volatile state — see the contract above. */
  ctxStamp: string;
  /** This item is the page's single selection (question or layout element). */
  selected: boolean;
  /**
   * The question was written by the Question studio and not checked yet (`Question.aiMade`):
   * the page labels it. Screen only (`AiMadeChip`), and set only on a page being typed on.
   */
  aiMade?: boolean;
  onSelect: (event: React.MouseEvent) => void;
  /**
   * The slice of the item's nodes this copy renders, when it was split across sheets
   * (§ *An item breaks where its keep chain allows*). Absent renders all of
   * them, which is every item in a document with nothing too tall in it.
   */
  range?: { from: number; to: number };
}

/**
 * How a selected flow item reads on the page.
 *
 * The selection is chrome drawn *on the paper*, so it must say "this one" without
 * repainting the text it contains — an earlier treatment stacked three signals (a 4px
 * accent bar in the gutter, a lavender wash, and a ring) and the question read as
 * highlighted content rather than as a selected object.
 *
 * One signal does it: a soft accent outline, drawn as a `box-shadow` so it **reserves
 * no space** (a `ring`/`border` on a measured box moves the paginator's numbers), over
 * a tint faint enough that the black text on white keeps its own contrast. The paper
 * takes literal hex, never the theme tokens — they flip in dark mode and would paint a
 * dark box on a white page.
 */
const SELECTED_ITEM = "bg-[#0d77c9]/[0.04] shadow-[0_0_0_1px_#bcdcf2]";

/**
 * A member of a marquee/⌘A selection. Deliberately the *other* half of the vocabulary:
 * a set of items reads as a continuous wash, and the outline is what marks the single
 * selection the sidebar is inspecting — so the two stay distinguishable when a swept
 * run is on screen. Shared by `DraggableItem` and `DocumentField`, which must agree.
 */
const MULTI_SELECTED_ITEM = "bg-[#0d77c9]/[0.10]";

/** Questions drawn in place that are not in the document (the ✦ Write panel's drafts), and their frame. */
export interface GhostLayer {
  ids: ReadonlySet<string>;
  frame: (id: string, body: React.ReactNode) => React.ReactNode;
}

/**
 * The 題庫 drag's provisional question: drawn where it would land, faded under a dashed
 * outline. Outline and tag reserve no space (the paginator measures the real height);
 * `data-print-hide` because it is never in the document. `data-flow-id` so the drag can
 * find it on the sheet, `data-bank-ghost` so it is told apart.
 */
function ProvisionalItem({ id, children }: { id: string; children: React.ReactNode }) {
  const m = useMessages(PREVIEW_MESSAGES);
  return (
    <div
      data-flow-id={id}
      data-bank-ghost
      data-print-hide
      aria-hidden
      className="pointer-events-none relative rounded-[3px] bg-[#0d77c9]/[0.04] outline-dashed outline-[1.5px] outline-offset-2 outline-[#0d77c9]"
    >
      <div className="opacity-55">{children}</div>
      <span className="absolute -top-2 right-1 rounded-[3px] bg-[#0d77c9] px-1.5 py-px font-sans text-[9px] font-semibold leading-tight text-white">
        {m.bankTag}
      </span>
    </div>
  );
}

// As the sheets draw and break them: a question's answer space one node per line (§ `pageNodes`).
const itemBodyNodes = (item: RenderedItem) =>
  pageNodes(item.type === "question" ? item.question.nodes : item.layout.nodes);
const itemBodyId = (item: RenderedItem) =>
  item.type === "question" ? item.question.questionId : item.layout.elementId;

/**
 * An item body's nodes as views: one per node, except a table's row pieces that land on
 * one sheet, which draw as a single table (`bodyEntries`). A piece continued from the
 * sheet before draws the table's heading rows again on top (Word's `w:tblHeader`) — a
 * read-only copy, since the rows themselves are edited where they first print.
 */
function bodyViews(
  nodes: Array<{ node: RenderNode; index: number }>,
  language: LanguageMode,
  ctx: EditContext | undefined,
): React.ReactNode[] {
  return bodyEntries(nodes).flatMap((entry) => {
    if (entry.kind === "node") {
      return [<NodeView key={entry.index} node={entry.node} language={language} ctx={ctx} />];
    }
    const heading = entry.continued ? Math.min(entry.source.headerRows ?? 0, entry.rowOffset) : 0;
    return [
      heading > 0 && (
        <NodeView
          key={`heading-${entry.index}`}
          node={{ ...joinedRows(entry.source, 0, heading - 1), caption: undefined }}
          language={language}
          tableContinues
          tableHeadingCopy
        />
      ),
      <NodeView
        key={entry.index}
        node={entry.node}
        language={language}
        ctx={ctx}
        tableContinues={entry.continues}
        tableJoinsAbove={heading > 0}
        tableRowOffset={entry.rowOffset}
        tablePieceRows={entry.pieceRows}
        tableRowCount={entry.source.rows.length}
      />,
    ];
  });
}

const ItemBody = memo(
  function ItemBody({ item, language, ctx: pageCtx, selected, aiMade, onSelect, range }: ItemBodyProps) {
    const questionId = item.type === "question" ? item.question.questionId : undefined;
    // A right-click inside a question names it, so the question acted on is the one
    // clicked whatever is selected. Nothing new is read at render time.
    const ctx = useMemo(() => {
      const open = pageCtx?.contextMenu;
      if (!pageCtx || !open || questionId === undefined) return pageCtx;
      return {
        ...pageCtx,
        contextMenu: (payload: PageMenuPayload, at: { x: number; y: number }) =>
          open(payload.questionId ? payload : { ...payload, questionId }, at),
      };
    }, [pageCtx, questionId]);
    const all = itemBodyNodes(item);
    // The slice keeps the node's own index as its React key, so a continuation's nodes
    // keep the identity they had before the split and React reuses their DOM.
    const nodes = range
      ? all
          .map((node, index) => ({ node, index }))
          .filter(({ index }) => index >= range.from && index <= range.to)
      : all.map((node, index) => ({ node, index }));
    if (item.type === "layout") {
      // Layout elements take no number and have nothing for the sidebar to inspect,
      // but they still need to be selectable — otherwise a divider or a page break
      // could be added on the page and then only removed from the sidebar. Selecting
      // one is what arms Delete for it.
      return (
        <div
          data-layout-id={item.layout.elementId}
          onClick={onSelect}
          aria-current={selected}
          className={`relative -mx-1 cursor-pointer rounded-[3px] px-1 transition-[background-color,box-shadow] duration-150 ease-out-soft ${
            selected ? SELECTED_ITEM : "hover:bg-black/[0.03]"
          }`}
        >
          {bodyViews(nodes, language, ctx)}
        </div>
      );
    }
    const questionMenu = pageCtx?.contextMenu;
    return (
      <div
        data-question-id={item.question.questionId}
        onClick={onSelect}
        // Right-click anywhere in the box that no finer target claimed (the padding,
        // beside a figure, the number, option letters, marks): the question's menu.
        // Selects first, like a block or cell, so the menu describes what is selected.
        // The browser's menu stays only when there is nothing to offer (read-only).
        onContextMenu={
          questionMenu
            ? (event) => {
                const at = { x: event.clientX, y: event.clientY };
                const payload = { kind: "question", questionId: item.question.questionId } as const;
                if (!questionMenu(payload, at)) return;
                event.preventDefault();
                onSelect(event);
              }
            : undefined
        }
        aria-current={selected}
        className={`relative -mx-1 cursor-pointer rounded-[3px] px-1 transition-[background-color,box-shadow] duration-150 ease-out-soft ${
          selected ? SELECTED_ITEM : "hover:bg-black/[0.03]"
        }`}
      >
        {/* On the sheet a split question starts on, once (an MC is never split). */}
        {aiMade && (!range || range.from === 0) && <AiMadeChip />}
        {bodyViews(nodes, language, ctx)}
      </div>
    );
  },
  (prev, next) =>
    // The nodes array is the content: `renderWorksheet` returns the same array for an
    // unchanged question and a new one for any change, including renumbering.
    itemBodyNodes(prev.item) === itemBodyNodes(next.item) &&
    itemBodyId(prev.item) === itemBodyId(next.item) &&
    prev.item.type === next.item.type &&
    prev.language === next.language &&
    prev.selected === next.selected &&
    prev.aiMade === next.aiMade &&
    prev.ctxStamp === next.ctxStamp &&
    // The rendered slice is content too: a repagination that moves the break inside a
    // split item changes nothing else about it, so comparing by value here is what keeps
    // the two halves showing the right nodes.
    prev.range?.from === next.range?.from &&
    prev.range?.to === next.range?.to &&
    // Editable and read-only renders differ structurally, so ctx presence matters even
    // though its identity does not.
    (prev.ctx === undefined) === (next.ctx === undefined),
);

/**
 * The format toolbar plus the measurement that places it. `left`/`width` track the
 * *sheet* (follows zoom); `top` tracks the *scroll container* (stays put while the
 * document scrolls). Its own component so scroll/resize re-measures don't re-render
 * the page — the dock rect used to be `Preview` state. `inheritedPt` is measured from
 * the page (the rendered value already accounts for style + CSS + override); px→pt is
 * 0.75.
 */
function ToolbarDock({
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

interface Props {
  worksheet: Worksheet;
  mode: OutputMode;
  selectedQuestionId?: string;
  /**
   * Select a question, or clear the selection when called with nothing — clicking blank
   * paper has to be able to say "no question is selected", and leaving that impossible
   * kept a question armed for Delete after the user had visibly clicked away from it.
   */
  onSelectQuestion?: (questionId?: string) => void;
  /** Commit an in-place edit made on the page. Omit to render read-only. */
  onEdit?: EditHandler;
  /** Delete the element named by a target (Delete/Backspace on the page). */
  onDelete?: (target: EditTarget) => void;
  /**
   * Empty a swept range of table cells in one commit. Separate from `onDelete`, which
   * takes one target and one commit each — a range cleared cell by cell would cost as
   * many undos as it held cells.
   */
  onClearCells?: (blockId: string, cellIds: readonly string[]) => void;
  /** Delete a whole question selected on the page. Omit to disable that key. */
  onDeleteQuestion?: (questionId: string) => void;
  /** Delete a layout element selected on the page. Omit to disable that key. */
  onDeleteLayout?: (elementId: string) => void;
  /**
   * The page's layout-element selection, mirrored out as it changes (undefined on
   * deselect). The selection itself stays local — it mostly exists to give Delete a
   * target — but a stimulus has a sidebar panel, so the host needs to know.
   */
  onLayoutSelectionChange?: (elementId?: string) => void;
  /** Delete several flow items (questions and/or layout elements) at once. */
  onBulkDelete?: (ids: string[]) => void;
  /** Duplicate several flow items at once — what paste does. */
  onBulkDuplicate?: (ids: string[]) => void;
  /** Merge formatting into the element named by a target. Omit to hide the toolbar. */
  onFormat?: (target: EditTarget, patch: TextFormat) => void;
  /**
   * Resize an image or diagram block dragged on the page. Omit to render pictures
   * without handles, which is what keeps this component usable as a read-only preview.
   *
   * Called once per gesture, when the pointer is released: the in-flight size is local
   * to the handle so a drag cannot fill the undo stack (§ResizableBlock).
   */
  onResizeBlock?: (blockId: string, widthPx: number) => void;
  /**
   * Extend answer lines or a spacer dragged on the page. Omit to render them without a
   * handle, the same way `onResizeBlock` is what makes pictures resizable.
   *
   * The value is a line count for `answerLines` and a height in points for `spacer`;
   * the element's own kind decides which, so the host passes it straight to
   * `updateLayoutElement`. Called once per gesture, on release.
   */
  onResizeRows?: (elementId: string, value: number) => void;
  /**
   * Set a graph answer space's height, dragged on the page; once per gesture, on
   * release. Omit to draw the boxes without a handle.
   */
  onResizeAnswerGraph?: (owner: SchemeAddress, lines: number) => void;
  /** Remove a selected graph answer space (Delete). */
  onRemoveAnswerGraph?: (owner: SchemeAddress) => void;
  /**
   * Move a table's column boundary, dragged on the page. Omit to render tables without
   * boundary handles, which is what keeps the print path and the thumbnails clean.
   *
   * `delta` is a fraction of the table's width; `index` names the boundary *after* that
   * column. Called once per gesture, on release, like the other two resize handlers.
   */
  onResizeTableColumn?: (
    blockId: string,
    index: number,
    delta: number,
    columnCount: number,
  ) => void;
  /** Move a table's outer edge, resizing it as a whole. Paired with the above. */
  onResizeTableEdge?: (blockId: string, side: 'left' | 'right', delta: number) => void;
  /** Set a floor on one table row's height, in twips. Paired with the above. */
  onResizeTableRow?: (blockId: string, index: number, twips: number) => void;
  /**
   * Add and remove table rows and columns from the page. Omit all four to render tables
   * without insert/delete chrome, which is what the print path and the thumbnails want.
   */
  onInsertTableRow?: (blockId: string, index: number) => void;
  onRemoveTableRow?: (blockId: string, index: number) => void;
  onInsertTableColumn?: (blockId: string, index: number) => void;
  onRemoveTableColumn?: (blockId: string, index: number) => void;
  /**
   * Add and remove a cover's numbered instructions, on the page.
   *
   * Optional together, like the table pair above: a preview given neither stays
   * read-only, which is what the print path and the page thumbnails want.
   */
  onAddCoverInstruction?: (afterId?: string) => void;
  onRemoveCoverLine?: (lineId: string) => void;
  /**
   * Divide answer lines into two elements, when a drag asks for more rows than the
   * sheet can hold. Omit to cap the drag instead, with no way to exceed a page.
   *
   * `keep` stays on this element and `overflow` becomes new ones immediately after it,
   * each no taller than `perPage` so no piece outgrows its own sheet.
   */
  onSplitRows?: (
    elementId: string,
    keep: number,
    overflow: number,
    perPage: number,
  ) => void;
  /**
   * Trim a question's own answer space to what fits its sheet. Unlike a layout
   * element it cannot split — a question is one atomic block, so a space a few pixels
   * too tall moves the whole question to the next sheet and strands a blank one.
   */
  onTrimQuestionAnswerSpace?: (questionId: string, lines: number) => void;
  /**
   * Report the resolved line counts for `fill` answer spaces, after pagination.
   *
   * The paginator is the only place that knows the remaining room on a sheet (§3.2),
   * so the preview resolves and the host records — into the model, so the exporter
   * reads the same number rather than recomputing it. Omit to leave fill elements at
   * their stored counts (read-only hosts, thumbnails).
   */
  onResolveFills?: (counts: Map<string, number>) => void;
  /**
   * Open a block's own editor, from a double-click on the page.
   *
   * Only diagrams have one. The preview does not know what that editor is — it reports
   * "this block was double-clicked" and the host decides, which is what keeps the
   * drawing canvas out of the render path (§ read-only preview).
   */
  onOpenBlock?: (blockId: string) => void;
  /** Current formatting of a target, so the toolbar can show its state. */
  formatOf?: (target: EditTarget) => TextFormat | undefined;
  /**
   * The current text of a target, so the toolbar can read what a selected *range*
   * already carries. Without it the bar would report the element's formatting for a
   * selection that overrides it.
   */
  textOf?: (target: EditTarget) => BiText | undefined;
  /**
   * Format just the characters in `[start, end)` of one language side — the per-run
   * path. Omit to keep formatting whole-element only.
   */
  onFormatRuns?: (
    target: EditTarget,
    side: "en" | "zh",
    start: number,
    end: number,
    /**
     * The element-level fields, plus the one that is **run-only**.
     *
     * `vertAlign` deliberately does not live on `TextFormat`: a whole paragraph set in
     * subscript is meaningless, so it must not be reachable from the element path. It is
     * spelled out here instead of cast in at the call site, so the type says which fields
     * this channel really carries.
     */
    patch: TextFormat & { vertAlign?: "superscript" | "subscript" },
  ) => void;
  /**
   * Insert a fill-in blank at the caret, replacing `[start, end)`.
   *
   * A text edit, not a format, so it is its own channel rather than a `onFormatRuns`
   * patch — the paper's "…using ______ to solve the problem of ______." shape.
   */
  onInsertBlank?: (
    target: EditTarget,
    side: "en" | "zh",
    start: number,
    end: number,
  ) => void;
  /** Type a tab at a caret: the format bar's button, for a cell whose Tab key moves on. */
  onInsertTab?: (target: EditTarget, side: "en" | "zh", start: number, end: number) => void;
  /**
   * Put runs over `[start, end)` of one side, keeping their marks: how a stacked fraction
   * goes in or is replaced (k-0479). Omit and the bar offers no Fraction button.
   */
  onInsertRuns?: (target: EditTarget, side: "en" | "zh", start: number, end: number, runs: RichText) => void;
  /**
   * Bold / italic / underline for the whole element with no words selected; off also
   * clears the runs' own mark, which is where pasted bold lives (k-0479, GitHub #8).
   */
  onEmphasisWhole?: (target: EditTarget, key: "bold" | "italic" | "underline", on: boolean) => void;
  /** Give an element a ready-made tab layout (`model/tabStops.ts:tabPresetStops`). */
  onTabPreset?: (target: EditTarget, preset: TabPreset, widthTwips: number) => void;
  /**
   * Move `id` to `targetId`'s position in the document flow. Omit to disable page drag.
   * `position` says which side of the target to land on.
   */
  onReorder?: (id: string, targetId: string, position: "before" | "after") => void;
  /**
   * Move a whole marquee selection at once, as one undo entry.
   *
   * Separate from `onReorder` rather than folded into it as an array: the two are
   * different store verbs — one orders a single item, the other a run — and a run
   * preserves *document* order among its members regardless of the order they were
   * selected in. Omit to leave a multi-selection dragging one item at a time.
   */
  onReorderMany?: (ids: string[], targetId: string, position: "before" | "after") => void;
  /**
   * Live masthead editing. Omit to render bands read-only, which is what keeps this
   * component usable for a non-interactive preview.
   */
  bandEditing?: BandEditingHandlers;
  /**
   * The same four verbs for the page header and footer.
   *
   * Separate props rather than one shared set because they address different parts of
   * the document — a field id is only unique within its own band list — but the shape is
   * identical, which is what lets `BandEditor` serve all three surfaces.
   */
  headerEditing?: BandEditingHandlers;
  footerEditing?: BandEditingHandlers;
  /**
   * Add a first question straight from the empty page. Omit to render the empty state
   * as plain prose — a read-only preview has nowhere to put the click.
   */
  onAddQuestion?: (typeId: string) => void;
  /** Open the 題庫 tab from the empty page (a third button beside the question types). */
  onOpenBank?: () => void;
  /** Open a filled sample paper from the empty page, as a new document (k-0201). */
  onOpenSample?: () => void;
  /**
   * How the flow ended up divided across sheets, published after each repagination.
   *
   * Pages are derived here by measurement (§usePagination) and exist nowhere else, so
   * anything outside this component that needs to talk about "page 3" — the page rail
   * — has to be told. Reporting the composition rather than just a count is what lets
   * the rail delete or move a page in terms the store understands: flow ids.
   */
  onPagesChange?: (pages: PageComposition[]) => void;
  /**
   * The flow items being dragged, published so the rail can offer its cards as drop
   * targets. It is the *run*, not the grabbed id — a drag on a multi-selection member
   * carries the whole selection, and the target cannot re-derive it.
   */
  onDragItemChange?: (ids: string[] | undefined) => void;
  /**
   * A question drawn in place but not in the document: the 題庫 drag's provisional copy
   * (`bank/bankDrag.tsx`). Drawn faded and inert, `data-print-hide`; while it is set the
   * page is a preview, so nothing measured off it is written back (split, trim, fill).
   */
  provisionalId?: string;
  /**
   * The ✦ Write panel's AI drafts drawn in place (k-0516, `studio/panel/ghosts.ts`): not in the
   * document, inert, framed by `frame` (their Accept / Reject). While any is shown the page is
   * a preview like the 題庫 drag's, so nothing measured off it is written back.
   */
  ghosts?: GhostLayer;
  /**
   * A hidden second copy that only paginates (`PageCountProbe`): no `#print-root` id, so
   * page-scoped queries and the print still see the one real stack; no zoom control.
   */
  measureOnly?: boolean;
  /**
   * Where each sheet after the first begins, once every block is measured: what the
   * `.docx` puts its page breaks at (`measurePageStarts`, § `joinWithPageBreaks`).
   */
  onPageStarts?: (starts: PageStart[], watermarkHeads?: PageStart[], sheets?: PageComposition[]) => void;
}

/**
 * What an empty worksheet offers.
 *
 * The previous version was three lines of grey text telling the teacher to go and
 * find two named buttons in "the panel on the right" — an instruction, not an
 * affordance, and one that went stale the moment those buttons moved to the add rail.
 * An empty document is the best possible moment to offer the first action, so the
 * buttons are simply *here*, doing what the sentence used to describe.
 */
function EmptyState({
  onAddQuestion,
  onOpenBank,
  onOpenSample,
}: {
  onAddQuestion: (typeId: string) => void;
  onOpenBank?: () => void;
  onOpenSample?: () => void;
}) {
  const m = useMessages(PREVIEW_MESSAGES);
  const zh = useUiLanguage() === "zh-HK";
  return (
    <div className="mt-10 rounded-2xl border-2 border-dashed border-[#ddd8d2] px-6 py-12 text-center">
      <p className="text-[15px] font-semibold text-[#4a4643]">
        {m.startTitle}
      </p>
      <p className="mt-1 text-[13px] text-[#8f8a86]">
        {m.startHint}
      </p>
      {!zh && <p className="mt-1 text-[12px] text-[#a5a09b]">開始製作工作紙</p>}

      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        {listQuestionTypes().map((definition, index) => (
          <button
            key={definition.id}
            type="button"
            onClick={() => onAddQuestion(definition.id)}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-medium transition-[background-color,border-color,color,opacity,filter,transform,scale] duration-150 ease-out-soft active:scale-[0.97] ${
              index === 0
                ? 'bg-[var(--accent)] text-white shadow-sm hover:brightness-110'
                : 'border border-[#ddd8d2] bg-white text-[#4a4643] hover:bg-[#f6f5f4]'
            }`}
          >
            {definition.id === 'mcq' ? <McqIcon size={16} /> : <StructuredIcon size={16} />}
            {plain(zh ? definition.displayName.zh : definition.displayName.en)}
          </button>
        ))}
        {onOpenBank && (
          <button
            type="button"
            onClick={onOpenBank}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#ddd8d2] bg-white px-4 py-2.5 text-[13px] font-medium text-[#4a4643] transition-[background-color,border-color,color,opacity,filter,transform,scale] duration-150 ease-out-soft hover:bg-[#f6f5f4] active:scale-[0.97]"
          >
            <ListIcon size={16} />
            {m.fromBank}
          </button>
        )}
      </div>
      {/* A finished paper to look at first, opened beside this one (k-0201). */}
      {onOpenSample && (
        <button
          type="button"
          data-open-sample
          onClick={onOpenSample}
          className="mt-4 cursor-pointer text-[12.5px] text-[#6f6a66] underline decoration-[#ddd8d2] underline-offset-4 transition-colors duration-150 ease-out-soft hover:text-[#4a4643] hover:decoration-current"
        >
          {m.openSample}
        </button>
      )}
    </div>
  );
}

/**
 * A deliberately added, still-empty page: says it is empty on purpose, accepts drops
 * (landing *after the break* that opened it — the only position on this sheet), and
 * offers add buttons. All chrome is `data-print-hide`.
 */
function BlankPage({
  breakId,
  dragId,
  onDropItem,
  onAddQuestion,
  selected,
  onSelect,
}: {
  breakId: string;
  dragId?: string;
  onDropItem?: (position: "before" | "after") => void;
  onAddQuestion?: (typeId: string) => void;
  selected: boolean;
  onSelect: () => void;
}) {
  const m = useMessages(PREVIEW_MESSAGES);
  const zh = useUiLanguage() === "zh-HK";
  const [over, setOver] = useState(false);
  const receiving = Boolean(dragId) && dragId !== breakId && Boolean(onDropItem);

  return (
    <div
      data-print-hide
      data-layout-id={breakId}
      onClick={(event) => {
        event.stopPropagation();
        onSelect();
      }}
      onDragOver={(event) => {
        if (!receiving) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        if (!receiving) return;
        event.preventDefault();
        setOver(false);
        onDropItem?.("after");
      }}
      aria-current={selected}
      className={`flex h-full min-h-0 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed transition-colors duration-150 ease-out-soft ${
        over
          ? "border-[#0d77c9] bg-[#eef6fc]"
          : selected
            ? "border-[#8fc2e9] bg-[#f9f7ff]"
            : "border-[#e2ded8] hover:border-[#cfc9c2]"
      }`}
    >
      <p className="text-[13px] font-semibold text-[#6b6764]">
        {over ? m.dropHere : m.newPage}
      </p>
      {(!over || !zh) && (
        <p className="mt-1 text-[12px] text-[#a5a09b]">{over ? "放置於此頁" : m.newPageHint}</p>
      )}

      {onAddQuestion && !over && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {listQuestionTypes().map((definition) => (
            <button
              key={definition.id}
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onAddQuestion(definition.id);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#ddd8d2] bg-white px-3 py-1.5 text-[12px] font-medium text-[#4a4643] transition-[background-color,border-color,color,opacity,transform,scale] duration-150 ease-out-soft hover:bg-[#f6f5f4] active:scale-[0.97]"
            >
              {definition.id === "mcq" ? (
                <McqIcon size={14} />
              ) : (
                <StructuredIcon size={14} />
              )}
              {plain(definition.displayName.en)}
            </button>
          ))}
        </div>
      )}

      <p className="mt-4 text-[11px] text-[#b5b0ab]">
        {m.pageEmpty}
      </p>
    </div>
  );
}

/** Band heights within a twip of each other: the same measurement. */
function sameBands(
  a: { header: number; footer: number } | undefined,
  b: { header: number; footer: number },
): boolean {
  return a !== undefined && Math.abs(a.header - b.header) < 1 && Math.abs(a.footer - b.footer) < 1;
}

export function Preview({
  worksheet,
  mode,
  selectedQuestionId,
  onSelectQuestion,
  onEdit,
  onDelete,
  onClearCells,
  onDeleteQuestion,
  onDeleteLayout,
  onLayoutSelectionChange,
  onBulkDelete,
  onBulkDuplicate,
  onFormat,
  formatOf,
  textOf,
  onFormatRuns,
  onInsertBlank,
  onInsertTab,
  onInsertRuns,
  onEmphasisWhole,
  onTabPreset,
  onResizeBlock,
  onResizeRows,
  onResizeAnswerGraph,
  onRemoveAnswerGraph,
  onResizeTableColumn,
  onResizeTableEdge,
  onResizeTableRow,
  onInsertTableRow,
  onAddCoverInstruction,
  onRemoveCoverLine,
  onRemoveTableRow,
  onInsertTableColumn,
  onRemoveTableColumn,
  onSplitRows,
  onTrimQuestionAnswerSpace,
  onResolveFills,
  onOpenBlock,
  onReorder,
  onReorderMany,
  bandEditing,
  headerEditing,
  footerEditing,
  onAddQuestion,
  onOpenBank,
  onOpenSample,
  onPagesChange,
  onDragItemChange,
  provisionalId: dragProvisionalId,
  ghosts,
  measureOnly,
  onPageStarts,
}: Props) {
  // Either kind of drawn-in question makes the page a preview (nothing measured is written back).
  const provisionalId = dragProvisionalId ?? (ghosts && ghosts.ids.size > 0 ? "ghost-drafts" : undefined);
  /*
   * The one document walk, memoised on its only two inputs.
   *
   * `renderWorksheet` resolves the flow, computes numbering, totals marks and renders
   * every question's nodes — the whole document, every call. This component holds ~25
   * pieces of view state (hover, drag, marquee, zoom, text selection, dock rect), and a
   * bare call re-ran that walk on every one of them: a marquee sweep or a resize drag
   * re-rendered the entire worksheet on each pointer frame. The output depends on
   * nothing else, so it only has to be rebuilt when the document or the mode changes.
   */
  // The page being typed on also draws the lines only made to be typed in (an empty mark
  // point, `TextNode.editOnly`); a measuring copy, print preview or a read-only file does not.
  const typing = useWorksheetStore((s) => !s.printPreview && !s.readOnly) && Boolean(onEdit) && !measureOnly;
  const renderMode = useMemo(() => (typing ? { ...mode, editing: true } : mode), [mode, typing]);
  const rendered = useMemo(() => renderWorksheet(worksheet, renderMode), [worksheet, renderMode]);
  // Questions the Question studio wrote that nobody has checked: the page being typed on labels
  // them (`AiMadeChip`, screen only). Nothing here reaches `renderWorksheet`, so no backend sees it.
  const aiMadeIds = useMemo(
    () => (typing ? new Set(worksheet.questions.filter((question) => question.aiMade === true).map((question) => question.id)) : undefined),
    [worksheet.questions, typing],
  );
  const { language } = mode;
  // Which of the four papers this is (derived, § documentShape) and the list geometry
  // that follows from it — the exam paper renders on its own scheme.
  const shape = documentShape(worksheet);
  const listIndents = useMemo(() => listIndentTwips(listIndentScheme(shape)), [shape]);
  const containerRef = useRef<HTMLDivElement>(null);
  const bandsRef = useRef<HTMLDivElement>(null);

  /*
   * Print preview makes the page a picture, so every *gesture* is off too.
   *
   * CSS gets the appearance (`body.print-preview`, shared with `@media print`), but it
   * cannot stop a gesture that listens on `window`: the marquee sweep starts from a
   * mousedown on the scrolling column and then tracks globally, so `pointer-events:
   * none` on the sheets left drag-to-multi-select fully working over an inert page.
   * The handlers therefore check this directly — read from the store rather than
   * threaded as a prop, since this component already subscribes.
   */
  const printPreview = useWorksheetStore((s) => s.printPreview);
  // Only for the multi-select pill's Translate: a read-only document offers none.
  const readOnly = useWorksheetStore((s) => s.readOnly);

  /*
   * Where the add rail will put the next item.
   *
   * Read from the store for the same reason `printPreview` is: the rail lives outside
   * this component, so a prop would have to be threaded through `EditorApp` for no
   * reason other than to arrive back here. The page both *sets* it — selecting an item,
   * or pointing at a gap — and *draws* it, as the insertion caret.
   */
  const insertAnchorId = useWorksheetStore((s) => s.insertAnchorId);
  const setInsertAnchor = useWorksheetStore((s) => s.setInsertAnchor);
  const requestInsertMenu = useWorksheetStore((s) => s.requestInsertMenu);
  const updateQuestion = useWorksheetStore((s) => s.updateQuestion);

  /*
   * Which table cell the sidebar's structure panel acts on.
   *
   * In the store rather than local state because the *sidebar* is the consumer, and it is
   * a sibling of this component — the same reason `insertAnchorId` lives there.
   */
  const activeCell = useWorksheetStore((s) => s.activeCell);
  const setActiveCell = useWorksheetStore((s) => s.setActiveCell);
  // The swept rectangle, for the same sibling (§ `cellSelection` in the store).
  const cellSelection = useWorksheetStore((s) => s.cellSelection);
  const setCellSelection = useWorksheetStore((s) => s.setCellSelection);

  const m = useMessages(PREVIEW_MESSAGES);
  const uiLang = useUiLanguage();
  const [fitScale, setFitScale] = useState(1);
  // User zoom, multiplied onto the auto-fit scale rather than replacing it, so
  // "100%" always means "as wide as this column allows" — the reading a teacher
  // expects — and zooming never clips the page against the sidebar.
  const [zoom, setZoom] = useState(1);
  const scale = fitScale * zoom;

  // Page geometry comes from the same model the exporter reads, converted from
  // twips, so changing paper or margins moves the preview and the .docx together.
  const setup = pageSetupOf(worksheet);
  const dimensions = pageDimensions(setup);
  const pageWidthMm = twipsToMm(dimensions.width);
  const pageHeightMm = twipsToMm(dimensions.height);
  // The printable text column, in the same CSS pixels a block's `widthPx` is measured
  // in. This is the ceiling on a resize: a picture wider than the column is clipped in
  // the preview and rescaled by Word, so the size the teacher dragged to would not be
  // the size that prints. Derived from the page setup, so a margin change moves it.
  /** The same column in twips, which a ruler stop at the margin is placed at. */
  const columnTwips = dimensions.width - setup.margins.left - setup.margins.right;
  const contentWidthPx = Math.round(
    (pageWidthMm - twipsToMm(setup.margins.left) - twipsToMm(setup.margins.right)) *
      MM_TO_PX,
  );
  const header = headerFooterOf(worksheet.header, defaultHeader);
  const footer = headerFooterOf(worksheet.footer, defaultFooter);

  /*
   * Where the bands sit in the margin, and how much text column they cost — normally
   * none: only genuine overflow past the margin is subtracted (§ headerFooterOffsets).
   * Sized from the **running** rows, matching the exporter — a five-row page-1 cover
   * must not dictate every other sheet's geometry.
   */
  const runningBands = (value: HeaderFooter) =>
    value.enabled ? bandsHeight(value.bands ?? [], value.rule) : 0;

  // A versioned paper's "Version B" row joins the running header (`versionHeaderText`),
  // and the Teacher version's marker at least a row of its own (as the `.docx` sizes them).
  const versionRow = versionHeaderText(worksheet, mode);
  const teacherMark = mode.version === "teacher";
  const runningHeader = teacherMark
    ? Math.max(
        BAND_ROW_TWIPS,
        header.enabled
          ? bandsHeight(header.bands ?? [], isHeaderFooterActive(header) ? header.rule : undefined)
          : 0,
      )
    : runningBands(header);
  const headerEstimate =
    versionRow === undefined
      ? runningHeader
      : versionRowStandsAlone(header) && !teacherMark
        ? BAND_ROW_TWIPS
        : runningHeader + BAND_ROW_TWIPS;
  const footerEstimate = runningBands(footer);
  const edgeOffsets = headerFooterOffsets(setup.margins, headerEstimate, footerEstimate);

  /*
   * The rendered height of the bands, measured (the estimate falls back only before
   * first layout). Word still gets the estimate — it lays the rows out itself.
   * Measured off a **running** sheet, never page 1's cover.
   */
  const [measured, setMeasured] = useState<{ header: number; footer: number }>();

  /**
   * Page 1's own rows, measured rather than estimated.
   *
   * `firstPageOverflow` used to scale `bandsHeight()` by the ratio the running sheet
   * found. That estimate assumes a ~264tw line box per row and cannot know a field's
   * `fontSize`, so a cover of 14pt title rows came out far short — page 1 reserved less
   * room than its header occupies and the first line of the body printed on top of the
   * title block. The preview has a DOM and can simply ask, which is the rule
   * § "the preview measures the bands; only the exporter estimates them" already sets:
   * Word still gets the estimate, because Word lays the rows out itself.
   */
  const [measuredFirst, setMeasuredFirst] = useState<{ header: number; footer: number }>();
  const sheetsRef = useRef<HTMLDivElement>(null);

  /**
   * The sheet whose bands are measured: the first one showing the *running* rows.
   *
   * Page 1 only differs when the document says so, so in the ordinary case this is 0 and
   * nothing changes. When page 1 does carry its own cover, sheet 1 is the first that
   * shows what the rest of the document prints — and if there is no sheet 1, there is no
   * running page to shape the margin around, so the estimate stands.
   */
  const measuredPageIndex =
    header.firstPage || footer.firstPage || header.showOnFirstPage === false ? 1 : 0;

  /*
   * Read from the DOM rather than through refs on the band boxes.
   *
   * Which sheet to measure depends on `pages`, and `pages` comes out of the paginator
   * that consumes this measurement — a ref pinned at render time would close the loop.
   * Querying the container by `data-page-index` breaks it: the effect runs after layout,
   * so it simply asks what is on screen now.
   */
  useEffect(() => {
    const root = sheetsRef.current;
    if (!root) return;

    const read = () => {
      const toTwips = (px: number) => (px / 96) * 1440;
      /*
       * No fallback to page 1 when the running sheet is absent — the measurement is
       * skipped, not redirected. Falling back read a page-1 cover *as* the running
       * header and the sheet count oscillated 1 ↔ 2 forever.
       */
      const sheet = root.querySelector<HTMLElement>(
        `[data-page-index="${measuredPageIndex}"]`,
      );
      /*
       * Measure the *rows*, not the region box.
       *
       * The box now also holds the region-focus wake overlay, which is editing chrome —
       * and chrome must never reach a measurement the printed page depends on. Reading
       * the box's own `offsetHeight` let the overlay inflate the header by its own
       * height, so the padding the paginator derives from this no longer matched the
       * rows and the first question printed over the header.
       *
       * `data-band-rows` names the one child that is the printed content, rather than
       * assuming a child order the overlay's presence changes.
       */
      const box = (edge: string) => {
        const region = sheet?.querySelector<HTMLElement>(`[data-band-box="${edge}"]`);
        const rows = region?.querySelector<HTMLElement>('[data-band-rows]');
        return rows?.offsetHeight ?? region?.offsetHeight ?? 0;
      };

      if (sheet) {
        const next = { header: toTwips(box('header')), footer: toTwips(box('footer')) };
        // Only commit a real change, or the state write re-renders forever. Checked
        // before calling the setter too: this runs after every render, and even a
        // no-op updater schedules a second render of the whole document per keystroke
        // (React cannot bail out eagerly right after an update) — which, under fast
        // input, piles up into "Maximum update depth exceeded".
        if (!sameBands(measured, next)) setMeasured((prev) => (sameBands(prev, next) ? prev : next));
      }

      // Page 1 separately, since it may print a taller cover than the running rows and
      // its padding is applied to that sheet alone (`pageStyleFor`).
      const first = root.querySelector<HTMLElement>('[data-page-index="0"]');
      const firstBox = (edge: string) =>
        first
          ?.querySelector<HTMLElement>(`[data-band-box="${edge}"]`)
          ?.querySelector<HTMLElement>('[data-band-rows]')?.offsetHeight ?? 0;
      const nextFirst = {
        header: toTwips(firstBox('header')),
        footer: toTwips(firstBox('footer')),
      };
      if (!sameBands(measuredFirst, nextFirst)) {
        setMeasuredFirst((prev) => (sameBands(prev, nextFirst) ? prev : nextFirst));
      }
    };

    read();
    // Observing the whole sheet container catches both a band's own content changing and
    // a repagination that moves which sheet is the running one.
    const observer = new ResizeObserver(read);
    observer.observe(root);
    root.querySelectorAll('[data-band-box]').forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  });

  const headerRowsTwips = measured?.header ?? headerEstimate;
  const footerRowsTwips = measured?.footer ?? footerEstimate;

  /*
   * What the bands overrun their margin by, per edge.
   *
   * Kept as two numbers rather than a sum, because they do two different things: the
   * header's overflow moves the top of the text column **down**, and the footer's moves
   * the bottom **up**. Only subtracting the total from the pagination budget — which is
   * all this did at first — shrinks the column without moving it, so the header simply
   * printed on top of the first lines of content instead of pushing them clear.
   */
  /*
   * Against the offset the rows are drawn at (`edgeOffsets`, Word's `w:header`, from the
   * estimate), not one re-derived from the measured height: a wrapped row the estimate
   * cannot see still starts there in Word, so the body moves by what it really overruns.
   */
  const overflow = {
    header: Math.max(0, edgeOffsets.header + headerRowsTwips - setup.margins.top),
    footer: Math.max(0, edgeOffsets.footer + footerRowsTwips - setup.margins.bottom),
  };
  // The paginator works in CSS pixels at 96dpi; twips are 1/1440".
  const bandsOverflowPx = ((overflow.header + overflow.footer) / 1440) * 96;

  /*
   * Page 1's own overflow, when it prints different rows: the cover's extra height
   * pads page 1 only, while every other sheet keeps the plain margin. Estimated, not
   * measured — the measurement deliberately reads a running sheet.
   */
  const firstPageOverflow = (() => {
    const h = header.enabled
      ? bandsHeight(firstPageHeaderFooter(header).bands, header.rule)
      : 0;
    const f = footer.enabled
      ? bandsHeight(firstPageHeaderFooter(footer).bands, footer.rule)
      : 0;
    // The measured rows win when they exist: the estimate cannot see a field's font size,
    // so a cover of 14pt title rows was judged far shorter than it draws and page 1
    // reserved too little room — the first body line printed over the title block. The
    // estimate is kept as the pre-layout fallback, scaled the way it always was.
    const ratio = headerEstimate > 0 ? headerRowsTwips / headerEstimate : 1;
    const headerRows = Math.max(measuredFirst?.header ?? h * ratio, headerRowsTwips);
    const footerRows = Math.max(measuredFirst?.footer ?? f, footerRowsTwips);

    /*
     * Measured against the offset page 1 is actually drawn at, not one re-derived from
     * its own height.
     *
     * `bandsOverflow` recomputes `headerFooterOffsets` internally, and a taller cover
     * makes that come out *smaller* — but every sheet is placed at `edgeOffsets`, which
     * is shaped around the running rows (one `w:header` serves the section, § "the
     * offsets are sized from the running rows"). Page 1 therefore starts lower than the
     * re-derived offset assumes, and the difference was left as overlap: the cover ran
     * to 185px while the body began at 156px.
     */
    return {
      header: Math.max(0, edgeOffsets.header + headerRows - setup.margins.top),
      footer: Math.max(0, edgeOffsets.footer + footerRows - setup.margins.bottom),
    };
  })();

  // Set while handling a click inside the preview, so the scroll effect below does
  // not yank the page under someone who just clicked what they were already looking at.
  const selfSelected = useRef(false);

  // The element the user has selected on the page. Identified by its edit target
  // plus language side, so the two halves of a bilingual line select separately.
  const [selectedElement, setSelectedElement] = useState<
    { target: EditTarget; side: "en" | "zh" } | undefined
  >();

  /*
   * The characters selected inside the field being edited.
   *
   * Its own state rather than part of `selectedElement`: that one says *which element*
   * the page is acting on and survives the editor closing, while this says *which
   * characters within it* and exists only while a range is live. Folding them together
   * would make every element selection carry a meaningless range.
   *
   * `formatting` is held for exactly one commit — see `applyFormat` below.
   */
  const [textSelection, setTextSelection] = useState<TextSelection | undefined>();
  const [formatting, setFormatting] = useState(false);
  /** A new fraction's numerator, from the words selected when Fraction was pressed. */
  const [fractionSeed, setFractionSeed] = useState<RichText>([]);
  /** The fraction dialog: where it writes, and the fraction it edits if any (k-0479). */
  const [fractionEdit, setFractionEdit] = useState<
    | { target: EditTarget; side: "en" | "zh"; start: number; end: number; initial?: { num: RichText; den: RichText } }
    | undefined
  >(undefined);

  // The picture selected for resizing. Its own state rather than a variant of
  // `selectedElement`, because a block has no language side and nothing to format —
  // see `EditContext.resize`. The two are mutually exclusive: selecting one clears the
  // other, so Delete and the format toolbar always have an unambiguous subject.
  const [selectedBlockId, setSelectedBlockIdOnly] = useState<string | undefined>();
  // The graph answer space selected on the page. Every path that sets or drops the
  // picture selection drops this too (`setSelectedBlockId`), so it can never linger
  // armed for Delete beside whatever was clicked next.
  const [selectedGraph, setSelectedGraph] = useState<SchemeAddress | undefined>();
  const setSelectedBlockId = useCallback((blockId: string | undefined) => {
    setSelectedBlockIdOnly(blockId);
    setSelectedGraph(undefined);
  }, []);

  // The item being dragged on the page. Local rather than in the store, because it is
  // transient interaction state that must never reach an undo entry or a save.
  const [dragId, setDragId] = useState<string | undefined>();

  /*
   * End the drag from the window: `dragend` is delivered to the source node, which a
   * cross-sheet drop unmounts first — `dragId` then stuck forever. The window sees
   * both terminators whoever consumed the drop; the per-item handler stays for the
   * common in-page case.
   */
  useEffect(() => {
    if (!dragId) return;
    const end = () => setDragId(undefined);
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    return () => {
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", end);
    };
  }, [dragId]);

  /*
   * Auto-scroll while dragging near the top/bottom edge — the browser does not scroll
   * a container during a native drag, so a drop on another sheet was unreachable.
   * Speed ramps with depth into the hot zone; `dragover` on the window is the pointer
   * source (`mousemove` doesn't fire during a drag, and the pointer strays over the
   * rails).
   */
  useEffect(() => {
    if (!dragId) return;
    const scroller = containerRef.current?.closest("main");
    if (!scroller) return;

    const HOT_ZONE_PX = 96;
    const MAX_SPEED_PX = 22;
    let velocity = 0;
    let frame = 0;

    const step = () => {
      if (velocity !== 0) scroller.scrollTop += velocity;
      frame = requestAnimationFrame(step);
    };

    const onDragOver = (event: DragEvent) => {
      const bounds = scroller.getBoundingClientRect();
      const fromTop = event.clientY - bounds.top;
      const fromBottom = bounds.bottom - event.clientY;
      if (fromTop < HOT_ZONE_PX) {
        velocity = -MAX_SPEED_PX * Math.min(1, (HOT_ZONE_PX - fromTop) / HOT_ZONE_PX);
      } else if (fromBottom < HOT_ZONE_PX) {
        velocity = MAX_SPEED_PX * Math.min(1, (HOT_ZONE_PX - fromBottom) / HOT_ZONE_PX);
      } else {
        velocity = 0;
      }
    };

    // Without a preventDefault somewhere on the path, the drag is refused outright
    // over any region that is not itself a drop target, and no dragover arrives.
    const allowDrop = (event: DragEvent) => event.preventDefault();

    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragover", allowDrop);
    frame = requestAnimationFrame(step);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragover", allowDrop);
      cancelAnimationFrame(frame);
    };
  }, [dragId]);

  // A selected layout element. Questions already have store-level selection because
  // the sidebar inspects them; a divider or a page break has nothing to inspect, so
  // its selection is local — it exists only to give Delete something to act on.
  const [selectedLayoutId, setSelectedLayoutId] = useState<string | undefined>();

  // Mirrored out, not lifted: this component stays the owner (every set site keeps
  // working), and the host only needs to *know* — a stimulus has a sidebar panel.
  useEffect(() => {
    onLayoutSelectionChange?.(selectedLayoutId);
  }, [selectedLayoutId, onLayoutSelectionChange]);

  // The one write the mirror accepts back: the panel's close button clears the store,
  // and the ring here must not outlive it. **Subscribed, not rendered** (see AddRail):
  // this is an event — "the sidebar closed the panel" — and it clears only on the
  // transition to undefined, so the mirror's own echo can never fight a fresh click.
  useEffect(
    () =>
      useWorksheetStore.subscribe((state, previous) => {
        if (state.selectedElementId === undefined && previous.selectedElementId !== undefined) {
          setSelectedLayoutId(undefined);
        }
      }),
    [],
  );

  /*
   * Mirror the page's component selection out as a key, so the sidebar can scroll the
   * matching control into view (§ `editTargetKey`).
   *
   * The three fine selections in one effect because they are alternatives, not layers:
   * selecting any one clears the others, so at most one is live and the key is
   * whichever it is. Text wins the read order for the same reason it wins Delete — it
   * is the finest of the three.
   *
   * A picture and a cell publish `blockText`/`tableCell` keys even though neither is
   * *edited* through that target on the page; the key is an address, and the panel
   * control for a block is the same control however the block was reached.
   */
  const selectedTargetKey = selectedElement
    ? editTargetKey(selectedElement.target)
    : selectedBlockId
      ? editTargetKey({ kind: "blockText", blockId: selectedBlockId })
      : activeCell
        ? editTargetKey({ kind: "tableCell", ...activeCell })
        : undefined;

  useEffect(() => {
    // A hidden measuring copy has no selection of its own to publish.
    if (measureOnly) return;
    useWorksheetStore.getState().setSelectedTargetKey(selectedTargetKey);
  }, [selectedTargetKey, measureOnly]);

  // A block selection asked for from outside the page (`blockSelectRequest`), taken once.
  useEffect(() => {
    // A request is for the page the teacher sees, never a hidden measuring copy.
    if (measureOnly) return;
    const take = (blockId: string | undefined) => {
      if (!blockId) return;
      useWorksheetStore.getState().requestBlockSelection(undefined);
      setSelectedElement(undefined);
      setSelectedBlockId(blockId);
    };
    take(useWorksheetStore.getState().blockSelectRequest);
    return useWorksheetStore.subscribe((state, previous) => {
      if (state.blockSelectRequest !== previous.blockSelectRequest) take(state.blockSelectRequest);
    });
  }, [setSelectedBlockId, measureOnly]);

  /*
   * How much taller this element could get before running past its page. Measured off
   * the rendered sheet (the probe omits on-page wrapper chrome, so the packer's
   * numbers were wrong by it). A function, not a value: `ctx` is built before the
   * blocks are packed, and a drag calls this at pointer-down.
   */
  const measureSlack = useCallback((elementId: string) => {
    const root = containerRef.current;
    const element = root?.querySelector<HTMLElement>(
      `#print-root [data-layout-id="${CSS.escape(elementId)}"]`,
    );
    // The flexible child of the sheet is the text column; the bands around it are not.
    const column = element?.closest<HTMLElement>(".flex-1");
    if (!element || !column) return 0;
    const room =
      column.getBoundingClientRect().bottom - element.getBoundingClientRect().bottom;
    // Divided by the preview transform, since both rectangles are in screen pixels and
    // the caller works in page pixels.
    return Math.max(0, room / (scale || 1));
  }, [scale]);

  /*
   * Multi-selection: a set of flow ids (questions and layout elements together),
   * separate from `selectedQuestionId` (which drives the single-question inspector).
   * The marquee catches what it **touches** — page items span the whole column, so
   * full containment would mean dragging margin-to-margin (the diagram canvas keeps
   * containment, because there a curve spans the whole plot).
   */
  const [multiIds, setMultiIds] = useState<Set<string>>(new Set());
  // Mirrored one way for the AI door's scope (§ `selectedFlowIds`).
  useEffect(() => {
    useWorksheetStore.getState().setSelectedFlowIds(multiIds.size > 0 ? [...multiIds] : undefined);
  }, [multiIds]);
  /*
   * The sweep rectangle, positioned imperatively rather than through state.
   *
   * The rectangle moves on every mousemove of a sweep, and holding it in state meant
   * every one of those frames re-rendered this entire component — the whole document,
   * twice over (sheets and pagination probe) — to move one absolutely-positioned div.
   * The overlay is always mounted and hidden; the gesture writes its geometry straight
   * onto the node, which is chrome the document never measures.
   */
  const marqueeRef = useRef<HTMLDivElement>(null);

  /**
   * Set when a sweep actually travelled, and read by the click that follows it.
   *
   * A drag that ends over blank paper still emits a `click` on the paper, whose handler
   * drops every page selection — so releasing the mouse cleared the very items the
   * sweep had just caught. A ref rather than state because the click arrives before any
   * re-render, and this must be readable synchronously inside that handler.
   */
  const sweptRef = useRef(false);
  /** A click that is the open text editor's own: caret, double-click, drag-select (k-0484). */
  const editorClick = useEditorClick();

  /**
   * The document fields a sweep caught, held apart from `multiIds`.
   *
   * `multiIds` is a set of *flow* ids, and `removeMany` deletes by filtering the
   * `questions`, `layout` and `flow` lists — so the title and the instructions can never
   * be members of it without inventing ids that address nothing. They are deleted by
   * emptying their field instead, which is a different verb, so they are tracked in a
   * different set and dispatched to `deleteTarget`.
   */
  const [multiFields, setMultiFields] = useState<Set<string>>(new Set());

  // Tell the page rail what is in flight. An effect rather than a call beside each
  // `setDragId`, so every path that ends a drag — drop, escape, dragend — reports it.
  //
  // The payload is the whole run the drag carries, resolved by the same rule the
  // in-page drop uses: a member of the multi-selection brings the selection with it,
  // anything else travels alone. Reporting only the grabbed id is what let a drop on
  // the rail move one item out of a swept five — the rail cannot infer the rest.
  useEffect(() => {
    if (!dragId) {
      onDragItemChange?.(undefined);
      return;
    }
    onDragItemChange?.(multiIds.has(dragId) ? [...multiIds] : [dragId]);
  }, [dragId, multiIds, onDragItemChange]);

  /**
   * Which of the sheet's three regions is being edited — Word's rule: inactive
   * regions grey out and go inert until double-clicked, keeping clicks and header
   * chrome out of regions the teacher isn't working in. `body` is the default;
   * returning to it is part of `clearPageSelection`.
   */
  const [focusRegion, setFocusRegion] = useState<"body" | "header" | "footer">("body");

  /**
   * The classes that make a region active or idle. `relative` is unconditional: the wake
   * overlay is absolutely positioned and would otherwise escape to the nearest positioned
   * ancestor — the sheet — and cover the whole page.
   */
  const regionClass = (region: "body" | "header" | "footer") =>
    `paper-region relative${focusRegion === region ? "" : " paper-region-idle"}`;

  /**
   * Move the edit focus to a region.
   *
   * Selections are dropped on the way, because they address the region being left: a
   * question stays selected when the teacher steps into the header, and Delete would then
   * remove that question while every visible affordance pointed at the header.
   */
  const enterRegion = (region: "body" | "header" | "footer") => {
    clearPageSelection();
    setFocusRegion(region);
  };

  /**
   * Runs one sweep, mousedown to mouseup, in one closure (the gesture's start is a
   * ref, which an effect cannot see; locals cannot be staled by a mid-drag render).
   * Listeners go on `window` — a sweep routinely continues past the paper's edge.
   */
  /**
   * Drop every page-level selection at once, so none can be left silently armed.
   *
   * A plain function, not a `useCallback`: it closes over nothing but `useState` and
   * store setters, both of which are stable. Declared above `beginSweep` so the
   * sweep can call it without a ref or a dependency that would re-create the gesture
   * handler on every selection change.
   */
  const clearPageSelection = () => {
    setSelectedElement(undefined);
    setSelectedLayoutId(undefined);
    setSelectedBlockId(undefined);
    setMultiIds(new Set());
    setMultiFields(new Set());
    // A table cell is a page selection like any other, and it lives in the store, so
    // it survived every local reset: a cell stayed ringed and the sidebar stayed on
    // the table panel however far away the teacher clicked next.
    setActiveCell(undefined);
    // The question selection lives in the store rather than here, and the whole-item
    // Delete handler acts on it — so leaving it set meant a blank click deselected
    // everything visible while Delete still removed the entire question.
    onSelectQuestion?.(undefined);
    // Returning to the body is part of dropping the selection, the way Escape is in
    // Word: a click on blank paper means "I am done with that region".
    setFocusRegion("body");
  };

  const beginSweep = useCallback(
    (
      originX: number,
      originY: number,
      additive: boolean,
      /**
       * Whether the press landed on blank paper rather than on an item. Only a blank
       * press that never travels clears the selection; one that starts on an item is
       * that item's click to handle, and clearing here would fight it.
       */
      onBlank: boolean,
      /**
       * The selection as it stood when the press landed.
       *
       * A shift-sweep adds to *that*, not to whatever the last mouse-move produced.
       * Reading live state instead would make each frame add to the previous frame's
       * result, so items swept over once could never be released by shrinking the box.
       */
      baseIds: Set<string>,
      /** The document fields selected at press time, for the same reason as `baseIds`. */
      baseFields: Set<string>,
    ) => {
      let box: { x0: number; y0: number; x1: number; y1: number } | undefined;

      /*
       * Which items the box currently touches — run on every move so the catch is
       * visible while it can still be corrected, and rebuilt (not accumulated) so
       * shrinking the box releases what it no longer covers.
       */
      const catchItems = (current: { x0: number; y0: number; x1: number; y1: number }) => {
        const bounds = marqueeBounds(current);

        setMultiIds((prev) => {
          // `additive` (shift) starts from what was already selected; a plain sweep
          // starts empty. `baseIds` is captured once at press time, so re-running this
          // mid-drag keeps comparing against the original selection rather than
          // against the previous frame's result.
          const caught = new Set(additive ? baseIds : []);
          // Scoped to `#print-root` — the *visible* sheets. The pagination probe
          // renders the very same blocks (with the same ids) off-screen to be
          // measured, so an unscoped query returns every item twice, and the probe's
          // copies sit at coordinates no marquee can ever contain.
          for (const node of containerRef.current?.querySelectorAll<HTMLElement>(
            "#print-root [data-flow-id]",
          ) ?? []) {
            const id = node.dataset.flowId;
            if (!id) continue;
            // Touched, not contained — the rule lives in `marqueeCatches`.
            if (marqueeCatches(bounds, node.getBoundingClientRect())) caught.add(id);
          }
          // Most frames of a sweep catch exactly what the last frame caught; returning
          // the previous set then skips the re-render, so the document only re-renders
          // on the frames where the selection genuinely changed.
          if (caught.size === prev.size && [...caught].every((id) => prev.has(id))) {
            return prev;
          }
          return caught;
        });

        // The title and instructions, swept by the same box but collected separately
        // because they are deleted by emptying a field rather than by removing a row.
        setMultiFields((prev) => {
          const caught = new Set(additive ? baseFields : []);
          for (const node of containerRef.current?.querySelectorAll<HTMLElement>(
            "#print-root [data-doc-field]",
          ) ?? []) {
            const kind = node.dataset.docField;
            if (!kind) continue;
            if (marqueeCatches(bounds, node.getBoundingClientRect())) caught.add(kind);
          }
          if (caught.size === prev.size && [...caught].every((kind) => prev.has(kind))) {
            return prev;
          }
          return caught;
        });
      };

      const onMove = (event: MouseEvent) => {
        // A few pixels of slop, so an ordinary click that drifts by a pixel stays a
        // click and does not clear the selection through a zero-size marquee.
        if (
          !box &&
          Math.abs(event.clientX - originX) < 4 &&
          Math.abs(event.clientY - originY) < 4
        ) {
          return;
        }
        // Dragging across a page of text would otherwise start a native text
        // selection, which fights the marquee for the same gesture and leaves the
        // page streaked blue once it ends.
        event.preventDefault();
        document.body.style.userSelect = "none";
        box = { x0: originX, y0: originY, x1: event.clientX, y1: event.clientY };
        // Claim the click that will follow the release, before it can clear what this
        // sweep is catching.
        sweptRef.current = true;
        const overlay = marqueeRef.current;
        if (overlay) {
          overlay.style.display = "block";
          overlay.style.left = `${Math.min(box.x0, box.x1)}px`;
          overlay.style.top = `${Math.min(box.y0, box.y1)}px`;
          overlay.style.width = `${Math.abs(box.x1 - box.x0)}px`;
          overlay.style.height = `${Math.abs(box.y1 - box.y0)}px`;
        }
        catchItems(box);
      };

      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        document.body.style.userSelect = "";
        if (marqueeRef.current) marqueeRef.current.style.display = "none";

        if (!box) {
          // A click rather than a sweep. On empty paper that means "deselect"; on an
          // item it belongs to that item, so leave the selection alone.
          //
          // *Every* page selection is dropped, not just the marquee set. Clearing only
          // `multiIds` left a selected question, layout element or picture still armed
          // after the user had visibly clicked away from it — which is the state a
          // stray Delete then acts on.
          if (!additive && onBlank) clearPageSelection();
          return;
        }

        // The last move already caught everything under the final box, so release only
        // ends the gesture. Re-running the hit-test here would re-measure a layout that
        // the highlighting itself may have reflowed.
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [],
  );

  // The page-local clipboard for copy/paste. The system clipboard is not used: a
  // question has no sensible text/plain form to round-trip through, and reading the
  // system clipboard needs a permission prompt mid-edit. Same reasoning as the
  // diagram canvas's own clip.
  const [clip, setClip] = useState<string[]>([]);

  /*
   * The live text range the toolbar should format, with the formatting those characters
   * already share.
   *
   * Present only when a range is genuinely selected inside the element the page is
   * acting on — a caret publishes no selection, and a range left over from a *different*
   * element is discarded by the side check, so the bar can never apply a size to text
   * the teacher is no longer looking at.
   *
   * When this is undefined the toolbar formats the whole element, which stays the right
   * behaviour for "make this entire heading bigger".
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
      // attribute and `TextFormat` describes what an *element* overrides, where a
      // wholly-subscript paragraph is meaningless.
      vertAlign: common.vertAlign,
    };
  }, [textSelection, selectedElement, textOf]);

  /**
   * Where an *insertion* would land — a caret, not a range.
   *
   * Deliberately separate from `runRange`, which requires `start < end` because
   * formatting nothing is meaningless. Inserting into nothing is the ordinary case: a
   * fill-in blank goes *between* two words, so gating it on a selection would make the
   * teacher select the very characters they do not want to lose. A range still works and
   * replaces what it covers, matching how typing behaves.
   */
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
   * option) has nothing else to offer, so it gets no bar where it cannot be aligned;
   * its character ranges stay unformatted, since its one format is element-wide.
   */
  const formatBar = useMemo(() => {
    if (!selectedElement || !isFormattable(selectedElement.target)) return undefined;
    const target = selectedElement.target;
    if (!isAlignOnly(target)) {
      // A cell's alignment is the context bar's T⇤ T↔ T⇥ (`CellAlign`); a second set of
      // arrows here would mean "text" right above ▦ arrows meaning "table".
      return { alignOnly: false, alignable: target.kind !== "tableCell", range: runRange, caret: runCaret };
    }
    /*
     * An MC option or statement: its size and alignment are its question's, but its
     * characters are its own (GitHub #8): with a caret or a range it gets bold, italic,
     * underline, X₂ X² and a fraction, like any stem. Justify only where it can align.
     */
    const alignable = printsAsParagraph(rendered.questions, target);
    if (!alignable && !runCaret) return undefined;
    return { alignOnly: true, alignable, range: runRange, caret: runCaret };
  }, [selectedElement, rendered, runRange, runCaret]);

  const barRange = formatBar?.range;
  const barCaret = formatBar?.caret;

  const isEmpty = rendered.questions.length === 0;


  /*
   * Selection for band text, injected into all three band surfaces.
   *
   * Built here rather than in `EditorApp` because the selection lives in this
   * component's state — the host supplies the *mutations* for each band list, while
   * which field is selected is a preview concern. One object serves the masthead, the
   * header and the footer, since a `bandField` target is keyed by field id alone.
   *
   * Field *and* side, because a computed field has two independently authored halves:
   * selecting "Full marks: " must not also select " marks", or the toolbar would format
   * both and there would be no way to make only the label bold.
   */
  const bandSelection = {
    isSelected: (fieldId: string, side: BandFieldSide) =>
      selectedElement?.target.kind === "bandField" &&
      selectedElement.target.fieldId === fieldId &&
      (selectedElement.target.side ?? "prefix") === side,
    onSelect: (fieldId: string, side: BandFieldSide) => {
      setSelectedElement({
        target: { kind: "bandField", fieldId, side },
        side: language === "zh" ? "zh" : "en",
      });
      setSelectedBlockId(undefined);
    },
    onClear: () => setSelectedElement(undefined),
  };

  const withSelection = (handlers?: BandEditingHandlers) =>
    handlers ? { ...handlers, selection: bandSelection } : undefined;

  /**
   * Selecting a component also selects the item that contains it.
   *
   * A sub-component — an MCQ option, a sub-part's answer, a cell, a caption — is a
   * *finer* selection, not a different one: it is still somewhere inside one question
   * or one layout element, and that container is what the sidebar can actually offer
   * a panel for. Without this the two disagreed. Clicking option C selected the
   * option, armed Delete for it and docked the toolbar over it, while the sidebar sat
   * on whatever had been selected before — or on nothing, showing an empty Edit tab
   * beside a component the teacher had visibly just clicked. Only *typing* pulled the
   * question over (`EditorApp.handleEdit`), so the panel appeared one interaction
   * later than the selection it describes.
   *
   * The finer selection still wins where it matters: `deletePrecedence` has the
   * whole-item handler stand down whenever a finer one is set, so selecting the
   * parent here cannot make Delete take the question. It only tells the sidebar
   * which question is being worked in.
   *
   * The owner is resolved from the *model*, never from the DOM — a click handler
   * reading `closest('[data-question-id]')` would bind selection to how the page
   * happens to be nested, and the block-bearing layout elements (a stimulus owns
   * blocks that are not in any question) nest identically to questions.
   */
  const selectOwnerOf = (target: EditTarget) => {
    const owner = targetQuestionId(worksheet, target);
    if (owner) {
      // The mirror of the layout branch: the sidebar prefers a question when both are
      // somehow set, so a stale layout selection would keep its panel over the
      // question just clicked into.
      setSelectedLayoutId(undefined);
      onSelectQuestion?.(owner);
      return;
    }
    const layoutOwner = targetLayoutElementId(worksheet, target);
    if (layoutOwner) {
      onSelectQuestion?.(undefined);
      setSelectedLayoutId(layoutOwner);
    }
    // Neither: a band field, a cover line, the title. These belong to the page rather
    // than to a flow item, and selecting a container for them would be inventing one.
  };

  /*
   * The page's right-click menu (§ PageContextMenu). The payload is resolved by the
   * render site that owns the click — a paragraph knows its edit target, a cell its
   * address, a picture its block id — so nothing here walks the DOM.
   */
  const [pageMenu, setPageMenu] = useState<
    { groups: PageMenuGroup[]; at: { x: number; y: number } } | undefined
  >();
  /*
   * The Image item needs a file first. The picker is reached by element id, not a
   * ref: the menu's item closures are stored in state and rendered, and a captured
   * ref there reads as a render-time ref access to the compiler. The pending
   * destination rides in the input's own dataset for the same reason.
   */

  /**
   * The right-click menu's contents for a payload (§ PageContextMenu). Built when the
   * menu opens, against the live document; verbs reuse the page's existing routes —
   * the `tableGrid` handlers, `describeDelete`/`onDelete`, and the store's
   * `insertBlockAfter`/`replaceBlock` (the canvases' route, so nested tables work).
   */
  const buildPageMenu = (payload: PageMenuPayload, at: { x: number; y: number }): PageMenuGroup[] => {
    const store = useWorksheetStore.getState();
    const groups: PageMenuGroup[] = [];

    if (payload.kind === "cell") {
      const table = findTableBlock(worksheet, payload.blockId);
      const at = table ? locateCell(table, payload.cellId) : undefined;
      const cell = table && at ? table.rows[at.rowIndex]?.cells[at.cellIndex] : undefined;
      if (table && at && cell) {
        if (onInsertTableRow && onRemoveTableRow && onInsertTableColumn && onRemoveTableColumn) {
          groups.push({
            label: m.rowsAndColumns,
            items: [
              {
                label: m.insertRowAbove,
                onSelect: () => onInsertTableRow(table.id, at.rowIndex),
              },
              {
                label: m.insertRowBelow,
                onSelect: () => onInsertTableRow(table.id, at.rowIndex + 1),
              },
              {
                label: m.insertColumnLeft,
                onSelect: () => onInsertTableColumn(table.id, at.cellIndex),
              },
              {
                label: m.insertColumnRight,
                onSelect: () => onInsertTableColumn(table.id, at.cellIndex + 1),
              },
              {
                label: m.deleteRow,
                danger: true,
                disabled: table.rows.length <= 1,
                onSelect: () => onRemoveTableRow(table.id, at.rowIndex),
              },
              {
                label: m.deleteColumn,
                danger: true,
                disabled: columnCountOf(table) <= 1,
                onSelect: () => onRemoveTableColumn(table.id, at.cellIndex),
              },
            ],
          });
        }
        // Right-clicked inside a swept range: Merge cells acts on the whole range.
        const sweep = store.cellSelection;
        const range =
          sweep?.blockId === table.id
            ? cellsInRange(
                table.rows.map((row) => row.cells),
                sweep.anchorId,
                sweep.focusId,
                (_, r, c) => table.rows[r]?.cells[c]?.id,
              )
            : [];
        const inRange =
          range.length > 1 &&
          range.some((rect) => table.rows[rect.rowIndex]?.cells[rect.cellIndex]?.id === cell.id);
        groups.push({
          label: m.cell,
          items: inRange
            ? [{ label: m.mergeCells, onSelect: () => mergeSweep(table, range) }]
            : isMerged(cell)
            ? [
                {
                  label: m.splitCell,
                  onSelect: () =>
                    store.replaceBlock(table.id, unmerge(table, at.rowIndex, at.cellIndex)),
                },
              ]
            : [
                {
                  label: m.mergeRight,
                  onSelect: () =>
                    store.replaceBlock(table.id, mergeRight(table, at.rowIndex, at.cellIndex)),
                },
                {
                  label: m.mergeBelow,
                  onSelect: () =>
                    store.replaceBlock(table.id, mergeDown(table, at.rowIndex, at.cellIndex)),
                },
              ],
        });
        /*
         * The whole table: Word's Select ▸ Table and Delete ▸ Table. Select sweeps
         * first cell to last (the range the bar's bulk verbs act on); Delete is the
         * figure's block delete, one undo.
         */
        const cells = table.rows.flatMap((row) => row.cells);
        const first = cells[0];
        const last = table.rows[table.rows.length - 1]?.cells.at(-1);
        // Word's "Repeat as header row": the heading is the top rows down to the one
        // clicked; clicking inside the heading shortens it to the rows above.
        const heading = table.headerRows ?? 0;
        const tableItems: PageMenuItem[] = [
            at.rowIndex < heading
              ? {
                  label: m.stopRepeatHeading,
                  onSelect: () =>
                    store.replaceBlock(table.id, withHeaderRows(table, at.rowIndex)),
                }
              : {
                  label: m.repeatHeading(at.rowIndex + 1),
                  onSelect: () =>
                    store.replaceBlock(table.id, withHeaderRows(table, at.rowIndex + 1)),
                },
            ...(first && last && first !== last
              ? [
                  {
                    label: m.selectTable,
                    onSelect: () =>
                      store.setCellSelection({
                        blockId: table.id,
                        anchorId: first.id,
                        focusId: last.id,
                      }),
                  },
                ]
              : []),
            ...(onDelete
              ? [
                  {
                    label: m.deleteTable,
                    danger: true,
                    onSelect: () => onDelete({ kind: "blockText", blockId: table.id }),
                  },
                ]
              : []),
        ];
        if (tableItems.length > 0) groups.push({ label: m.tableGroup, items: tableItems });
      }
    }

    // The figure's own verbs lead its menu.
    if (payload.kind === "block") {
      const figure = findFigureBlock(worksheet, payload.blockId);
      const items: PageMenuItem[] = [];
      if (figure?.kind === "diagram" && !isPanelOnlyDiagram(figure.diagram) && onOpenBlock) {
        items.push({
          label: m.editDrawing,
          onSelect: () => onOpenBlock(payload.blockId),
        });
      }
      if (onDelete) {
        items.push({
          label: m.deleteFigure,
          danger: true,
          onSelect: () => onDelete({ kind: "blockText", blockId: payload.blockId }),
        });
      }
      if (items.length > 0) groups.push({ items });
    }

    /*
     * Where an insert can land: any payload that names a block. A text target inside
     * a source or figure row still inserts — `insertBlockAfter` resolves a child to
     * its row's own position — and a cell inserts below its whole table.
     */
    // A model answer's blocks are a list too (u-0c5q): what lands after one is part of the answer.
    const insertAfterId =
      payload.kind === "question"
        ? undefined
        : payload.kind === "text"
          ? "blockId" in payload.target
            ? payload.target.blockId
            : undefined
          : payload.blockId;
    if (insertAfterId) {
      groups.push({
        label: payload.kind === "cell" ? m.insertBelowTable : m.insertBelow,
        items: [
          {
            label: m.paragraph,
            onSelect: () =>
              store.insertBlockAfter(insertAfterId, createParagraphBlock(emptyBiText())),
          },
          {
            // Word's size grid, in the menu's place, then a table of that size at the
            // stem's own indent, where the menu was opened. The sidebar strip keeps
            // the named templates.
            label: m.tableSized,
            onSelect: () => {},
            pickTableSize: (rows, columns) =>
              store.insertBlockAfter(insertAfterId, {
                ...createTableBlock(rows, columns),
                indent: defaultTableIndent(contentWidth(pageSetupOf(worksheet))),
              }),
          },
          {
            label: m.image,
            onSelect: () => {
              const input = document.getElementById(
                PAGE_MENU_IMAGE_INPUT,
              ) as HTMLInputElement | null;
              if (!input) return;
              input.dataset.insertAfter = insertAfterId;
              input.click();
            },
          },
          {
            label: m.diagramBlank,
            onSelect: () => store.insertBlockAfter(insertAfterId, createDiagramBlock()),
          },
          // Withheld inside a source's body — a source may not contain another.
          ...(insideSourceBody(worksheet, insertAfterId)
            ? []
            : [
                {
                  label: m.sourcePanel,
                  onSelect: () =>
                    store.insertBlockAfter(
                      insertAfterId,
                      createSourceBlock(
                        nextSourceLetter(sourceCountAround(worksheet, insertAfterId)),
                      ),
                    ),
                },
              ]),
        ],
      });
    }

    /*
     * AI on what was right-clicked: the store's live document (a memoised item may hold
     * an older closure), keyed by the emitting question so a duplicate's copy is the one
     * acted on. Read-only documents get nothing (the menu is absent there anyway).
     */
    if (!store.readOnly && OWN_KEY_AI_ENABLED) {
      const live = store.worksheet;
      const scope = pageAiScope(payload, {
        slotsForTarget: (target) => slotsForTarget(live, target),
        slots: () => collectTexts(live),
      });
      groups.push({ items: [{ label: PAGE_AI_ITEM, onSelect: () => openAi({ scope, anchor: at }) }] });
    }

    if (payload.kind === "text" && onDelete) {
      const plan = describeDelete(payload.target);
      if (plan) {
        groups.push({
          items: [
            {
              label: m.deleteThing(plan.label),
              danger: true,
              onSelect: () => onDelete(payload.target),
            },
          ],
        });
      }
    }

    return groups;
  };

  /*
   * Deliberately not memoized: it closes over the live worksheet and props, and the
   * groups are built once per open — at event time, never during render. A menu with
   * nothing to offer never opens, so the browser's own menu was suppressed for a
   * reason the teacher can see.
   */
  const openPageMenu = (payload: PageMenuPayload, at: { x: number; y: number }) => {
    if (isModalLayerOpen()) return false;
    const groups = buildPageMenu(payload, at);
    if (groups.length === 0) return false;
    setPageMenu({ groups, at });
    return true;
  };

  // A cover line printed once edits both of its identical sides (§ `coverLinePrintsOnce`).
  const mirrored = (target: EditTarget, next: BiText) => {
    if (target.kind !== "coverLine") return next;
    const before = textOf?.(target);
    return before ? mirrorBilingualEdit(before, next, language) : next;
  };

  const ctx: EditContext | undefined = onEdit
    ? {
        contextMenu: openPageMenu,
        onEdit: (target, next) => {
          onEdit(target, mirrored(target, next));
          setSelectedElement(undefined);
        },
        onEditKeepingSelection: (target, next) => onEdit(target, mirrored(target, next)),
        onSelectElement: (target, side) => {
          setSelectedElement({ target, side });
          // Selecting text drops the picture selection, so the handles never linger
          // beside a caption that is now the thing being edited.
          setSelectedBlockId(undefined);
          selectOwnerOf(target);
        },
        onFieldEnter: (target, side, range) => fieldEnter(target, side, range),
        onFieldJoin: (target, side, direction) => fieldJoin(target, side, direction),
        onClearSelection: () => setSelectedElement(undefined),
        isSelected: (target, side) =>
          selectedElement?.side === side && sameTarget(selectedElement.target, target),
        textSelection,
        onTextSelectionChange: setTextSelection,
        onOpenFraction: onInsertRuns
          ? (target, side, range) => {
              const fraction = fractionAt(textOf?.(target)?.[side], range.start);
              if (!fraction) return;
              setFractionEdit({ target, side, start: fraction.start, end: fraction.end, initial: { num: fraction.num, den: fraction.den } });
            }
          : undefined,
        keepEditing: formatting || fractionEdit !== undefined,
        listIndents,
        activeCell,
        // A cell selects the item holding its table, like every other component
        // (§ `selectOwnerOf`). Clearing the cell selects nothing new — the press that
        // cleared it has its own opinion about what to select.
        onActivateCell: (cell) => {
          setActiveCell(cell);
          if (cell) selectOwnerOf({ kind: "blockText", blockId: cell.blockId });
        },
        cellSelection,
        // A travelled cell sweep ends with a click on the common ancestor of its
        // press and release — the row, the table, or the question body — never on a
        // cell, so the question wrapper's clearing branch would wipe the range this
        // very gesture just committed (`setActiveCell(undefined)` drops
        // `cellSelection` with it). Marked as a sweep so that click stands down,
        // exactly as the marquee's own tail click does (§ `sweptRef`).
        onSelectCells: (selection) => {
          sweptRef.current = true;
          setCellSelection(selection);
        },
        // No selection of its own: a column boundary is not a selectable object — there
        // is nothing to delete or format — so the handles are revealed on hover and need
        // no click-to-arm step, unlike a picture or a run of answer lines.
        tableColumns:
          onResizeTableColumn && onResizeTableEdge && onResizeTableRow
            ? {
                scale,
                onResizeColumn: onResizeTableColumn,
                onResizeEdge: onResizeTableEdge,
                onResizeRow: onResizeTableRow,
              }
            : undefined,
        tableGrid:
          onInsertTableRow && onRemoveTableRow && onInsertTableColumn && onRemoveTableColumn
            ? {
                scale,
                onInsertRow: onInsertTableRow,
                onRemoveRow: onRemoveTableRow,
                onInsertColumn: onInsertTableColumn,
                onRemoveColumn: onRemoveTableColumn,
              }
            : undefined,
        coverLines:
          onAddCoverInstruction && onRemoveCoverLine
            ? { onAdd: onAddCoverInstruction, onRemove: onRemoveCoverLine }
            : undefined,
        resize: onResizeBlock
          ? {
              scale,
              maxWidthPx: contentWidthPx,
              selectedBlockId,
              onSelectBlock: (blockId) => {
                setSelectedBlockId(blockId);
                setSelectedElement(undefined);
                // A picture is a component like any other: selecting it points the
                // sidebar at the question or stimulus holding it (§ `selectOwnerOf`).
                // `blockText` is the target kind that addresses a block by id — the
                // owner lookups key on the id, not on which half of the block it names.
                selectOwnerOf({ kind: "blockText", blockId });
              },
              onOpenBlock,
              onResizeBlock,
            }
          : undefined,
        // Reuses `selectedLayoutId` rather than introducing a fourth selection: a
        // layout element is already selectable on the page — that is what arms Delete
        // for it — so the handle simply appears on what selection already points at.
        // A second id for the same element would let the outline and the handle
        // disagree about which one is current.
        resizeRows: onResizeRows
          ? {
              scale,
              selectedElementId: selectedLayoutId,
              onSelectElement: (elementId) => {
                setSelectedLayoutId(elementId);
                setSelectedElement(undefined);
                setSelectedBlockId(undefined);
                // The same clearing the ItemBody layout branch does: the sidebar
                // prefers a question when both selections are set, so without this a
                // stale question kept its panel over the element just clicked.
                onSelectQuestion?.(undefined);
                setInsertAnchor(elementId);
              },
              onResizeRows,
              slackFor: (elementId) => measureSlack(elementId),
            }
          : undefined,
        answerGraph: onResizeAnswerGraph
          ? {
              scale,
              selectedKey: selectedGraph ? answerGraphKey(selectedGraph) : undefined,
              onSelect: (owner) => {
                setSelectedElement(undefined);
                setSelectedBlockId(undefined);
                setSelectedLayoutId(undefined);
                // Selected from the page: the question is already where the teacher is
                // looking, so the sidebar-driven scroll stands down.
                selfSelected.current ||= selectedQuestionId !== owner.questionId;
                // Points the sidebar at the question holding the box (§ `selectOwnerOf`).
                selectOwnerOf({ kind: "questionAnswer", questionId: owner.questionId });
                setSelectedGraph(owner);
              },
              onResize: onResizeAnswerGraph,
            }
          : undefined,
      }
    : undefined;

  /*
   * Everything volatile that `ctx`'s closures capture *and read at render time*,
   * flattened for `ItemBody`'s comparator (see its contract). A value missing from
   * this list is a silent staleness bug: the item skips its re-render and keeps
   * painting the old value. Kept beside the ctx it describes so the two are reviewed
   * together.
   */
  const ctxStamp = [
    selectedElement
      ? `${JSON.stringify(selectedElement.target)}|${selectedElement.side}`
      : "",
    formatting ? "1" : "0",
    activeCell ? JSON.stringify(activeCell) : "",
    cellSelection ? JSON.stringify(cellSelection) : "",
    scale,
    contentWidthPx,
    selectedBlockId ?? "",
    selectedLayoutId ?? "",
    selectedGraph ? answerGraphKey(selectedGraph) : "",
    // The indent map is derived from the shape, so the shape stands in for it.
    shape,
    // Empty-field prompts are chrome text read at render time.
    uiLang,
  ].join("·");

  // Delete / Backspace removes the selected element. Scoped to the page and skipped
  // whenever focus sits in a field, so it can never eat a character being typed.
  useEffect(() => {
    if (!selectedElement || !onDelete) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      // A modal surface on top owns the keyboard. `window` is the same target for
      // every one of these listeners, so `stopPropagation` in the overlay cannot
      // silence them — deleting one curve in the drawing canvas used to fire this
      // handler too and take the whole diagram block with it.
      if (isModalLayerOpen()) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLInputElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      onDelete(selectedElement.target);
      setSelectedElement(undefined);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedElement, onDelete]);

  /*
   * Keys that act on a selected picture.
   *
   * Escape deselects, matching every other selection on the page. Delete removes the
   * block, which routes through the same `blockText`-style target machinery — a picture
   * selected for resizing is still a block, so there is no reason it should be the one
   * selection Delete ignores.
   *
   * Registered ahead of the whole-item handler below and guarded on `selectedBlockId`,
   * so it is the more specific selection that wins — the same precedence a selected
   * text target already takes over its containing question.
   */
  useEffect(() => {
    if (!selectedBlockId) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedBlockId(undefined);
        return;
      }
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      // A modal surface on top owns the keyboard. `window` is the same target for
      // every one of these listeners, so `stopPropagation` in the overlay cannot
      // silence them — deleting one curve in the drawing canvas used to fire this
      // handler too and take the whole diagram block with it.
      if (isModalLayerOpen()) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLInputElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      // `blockText` is the target kind whose delete unit is "the block" — exactly what
      // removing a picture means (`describeDelete`), so no new kind is needed.
      onDelete?.({ kind: "blockText", blockId: selectedBlockId });
      setSelectedBlockId(undefined);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedBlockId, onDelete, setSelectedBlockId]);

  /*
   * Keys that act on a selected graph answer space: Escape deselects, Delete removes the
   * box (not the question holding it). The more specific selection, so the whole-item
   * handler below stands down while it is set.
   */
  useEffect(() => {
    if (!selectedGraph) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedGraph(undefined);
        return;
      }
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      if (isModalLayerOpen()) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLInputElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      onRemoveAnswerGraph?.(selectedGraph);
      setSelectedGraph(undefined);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedGraph, onRemoveAnswerGraph]);

  /*
   * Delete / Backspace on a whole selected item (question or layout element). Never
   * fires while focus is in a field, and defers to every finer-grained selection —
   * the more specific selection wins.
   *
   * "Finer-grained" is all three of them, not just the text target. Clicking any
   * component inside a question also selects the *question* on the way up, so a
   * picture or a table cell left this handler armed alongside the specific one: Delete
   * removed the picture **and** the question that held it, or wiped a whole MCQ while
   * the only thing ringed on the page was one cell. Every window keydown listener
   * fires (§ modalLayer), so standing down is the only way to yield the key.
   */
  useEffect(() => {
    if (selectedElement) return; // The text-target handler above owns this key.
    if (selectedBlockId) return; // The picture handler above owns it.
    if (selectedGraph) return; // The graph handler above owns it.
    if (activeCell) return; // The cell handler below owns it.
    if (!selectedQuestionId && !selectedLayoutId) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      // A modal surface on top owns the keyboard. `window` is the same target for
      // every one of these listeners, so `stopPropagation` in the overlay cannot
      // silence them — deleting one curve in the drawing canvas used to fire this
      // handler too and take the whole diagram block with it.
      if (isModalLayerOpen()) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLInputElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      if (selectedLayoutId) onDeleteLayout?.(selectedLayoutId);
      else if (selectedQuestionId) onDeleteQuestion?.(selectedQuestionId);
      setSelectedLayoutId(undefined);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    selectedElement,
    selectedBlockId,
    selectedGraph,
    activeCell,
    selectedQuestionId,
    selectedLayoutId,
    onDeleteQuestion,
    onDeleteLayout,
  ]);

  /*
   * The cells Delete would clear: the swept rectangle, or the single active cell.
   *
   * Expanded through the same `cellsInRange` the page paints with, so the cells that
   * clear are exactly the ones drawn as caught. A stale range yields nothing and the
   * active cell stands alone — the fallback the panel already takes.
   */
  const cellIdsToClear = useMemo(() => {
    if (!activeCell) return [];
    const block = findTableBlock(worksheet, activeCell.blockId);
    if (!block) return [];
    if (cellSelection?.blockId !== activeCell.blockId) return [activeCell.cellId];
    const range = cellsInRange(
      block.rows.map((row) => row.cells),
      cellSelection.anchorId,
      cellSelection.focusId,
      (_, rowIndex, cellIndex) => block.rows[rowIndex]?.cells[cellIndex]?.id,
    );
    const ids = range.map(
      (position) => block.rows[position.rowIndex].cells[position.cellIndex].id,
    );
    return ids.length > 0 ? ids : [activeCell.cellId];
  }, [worksheet, activeCell, cellSelection]);

  /*
   * A swept range of two or more cells, for the range's own format bar: B / I / U, size
   * and colour act on every caught cell in one commit, as selecting a row and pressing
   * ⌘B does in Word. Through `cellsInRange` like everything else that reads the sweep.
   */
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

  // ⌘B ⌘I ⌘U over a swept range: on for all unless the whole range already has it.
  useEffect(() => {
    if (!cellRange || !onFormat) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      const key = ({ b: "bold", i: "italic", u: "underline" } as const)[
        event.key.toLowerCase() as "b" | "i" | "u"
      ];
      if (!key) return;
      if (isModalLayerOpen()) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLInputElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      formatCellRange({ [key]: cellRange.format[key] ? undefined : true });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cellRange, formatCellRange, onFormat]);

  /*
   * The clipboard over selected cells that are not being typed in: ⌘C copies a swept
   * range as a table (HTML for Word, tabbed text for Excel), and a table pasted lands in
   * the cells from the range's top-left — or the active cell's — on, growing the table
   * as needed. Typing in a cell pastes through its own field (`onPasteGrid`).
   */
  useEffect(() => {
    if (!onFormat || !activeCell) return;
    const typing = () => {
      const active = document.activeElement;
      return (
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLInputElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      );
    };
    const onCopy = (event: ClipboardEvent) => {
      if (!cellRange || typing() || isModalLayerOpen() || !event.clipboardData) return;
      const { html, text } = rangeToClipboard(cellRange.block, cellRange.range, language);
      event.preventDefault();
      event.clipboardData.setData("text/html", html);
      event.clipboardData.setData("text/plain", text);
    };
    const onPaste = (event: ClipboardEvent) => {
      if (typing() || isModalLayerOpen() || !event.clipboardData) return;
      const block = findTableBlock(useWorksheetStore.getState().worksheet, activeCell.blockId);
      if (!block) return;
      const html = event.clipboardData.getData("text/html");
      const text = event.clipboardData.getData("text/plain");
      const grid = gridFromClipboard({ html, text }) ?? (text ? [[text]] : undefined);
      if (!grid) return;
      const top = cellRange?.range.reduce((best, rect) =>
        rect.r0 < best.r0 || (rect.r0 === best.r0 && rect.c0 < best.c0) ? rect : best,
      );
      const at = top ?? locateCell(block, activeCell.cellId);
      if (!at) return;
      event.preventDefault();
      useWorksheetStore
        .getState()
        .replaceBlock(
          block.id,
          fillCells(block, at.rowIndex, at.cellIndex, grid, language === "zh" ? "zh" : "en"),
        );
    };
    document.addEventListener("copy", onCopy);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("paste", onPaste);
    };
  }, [onFormat, activeCell, cellRange, language]);

  /*
   * Delete / Backspace on a table cell clears *that cell's contents* — the unit
   * `describeDelete` already names for `tableCell` — rather than the question holding
   * the table. Over a swept range every cell in it is cleared, matching what the page
   * paints as caught, in one commit so one undo brings the range back. The cell
   * selection survives, as Excel's does: clearing a cell does not deselect it.
   */
  useEffect(() => {
    if (!activeCell || !onClearCells || cellIdsToClear.length === 0) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      // A modal surface on top owns the keyboard (§ modalLayer) — every window
      // listener fires, so each one has to ask.
      if (isModalLayerOpen()) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLInputElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      onClearCells(activeCell.blockId, cellIdsToClear);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeCell, cellIdsToClear, onClearCells]);

  /*
   * Bulk keyboard actions on the multi-selection.
   *
   * Copy and paste go through a page-local clip rather than the system clipboard (see
   * `clip` above). Paste duplicates the copied questions at the end of their section,
   * which is what `onDuplicate` already does for one — so a multi-paste is just that
   * applied across the set, and it inherits the same fresh-id handling.
   */
  useEffect(() => {
    // Deliberately unguarded on "is anything selected". ⌘A is how a selection gets
    // *made*, so gating the listener on a non-empty selection would make it
    // unreachable — the shortcut could never run because it had not already run.
    // Each branch below decides for itself whether it has anything to act on.
    const onKeyDown = (event: KeyboardEvent) => {
      // A modal surface on top owns the keyboard. `window` is the same target for
      // every one of these listeners, so `stopPropagation` in the overlay cannot
      // silence them — deleting one curve in the drawing canvas used to fire this
      // handler too and take the whole diagram block with it.
      if (isModalLayerOpen()) return;

      const meta = event.metaKey || event.ctrlKey;

      /*
       * Print preview owns nothing selectable, so ⌘A/⌘C/⌘X/⌘V and Delete are all off.
       *
       * This branch cannot lean on "is anything selected?" the way the single-selection
       * handlers can: ⌘A is what *creates* the selection, so it would still arm a bulk
       * selection over a page that is supposed to be a picture.
       *
       * ⌘A is additionally *swallowed* rather than merely ignored: returning early hands
       * it to the browser, whose native select-all then highlights the entire app —
       * toolbar, rails and sidebar — which is a stranger result than the shortcut doing
       * nothing at all.
       */
      if (printPreview) {
        if (meta && event.key.toLowerCase() === "a") event.preventDefault();
        return;
      }

      const active = document.activeElement;
      if (
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLInputElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return;
      }

      if (meta && event.key.toLowerCase() === "a") {
        event.preventDefault();
        const all = new Set<string>();
        for (const node of containerRef.current?.querySelectorAll<HTMLElement>(
          "#print-root [data-flow-id]",
        ) ?? []) {
          if (node.dataset.flowId) all.add(node.dataset.flowId);
        }
        setMultiIds(all);
        // "Everything" means the printed page, so the title and instructions are part
        // of it — leaving them out would make ⌘A disagree with a sweep of the same area.
        const fields = new Set<string>();
        for (const node of containerRef.current?.querySelectorAll<HTMLElement>(
          "#print-root [data-doc-field]",
        ) ?? []) {
          if (node.dataset.docField) fields.add(node.dataset.docField);
        }
        setMultiFields(fields);
        return;
      }

      if (meta && (event.key.toLowerCase() === "c" || event.key.toLowerCase() === "x")) {
        if (multiIds.size === 0) return;
        event.preventDefault();
        setClip([...multiIds]);
        if (event.key.toLowerCase() === "x") {
          onBulkDelete?.([...multiIds]);
          setMultiIds(new Set());
        }
        return;
      }

      if (meta && event.key.toLowerCase() === "v") {
        // A selected table cell takes the system clipboard's paste (§ cell paste).
        if (clip.length === 0 || useWorksheetStore.getState().activeCell) return;
        event.preventDefault();
        onBulkDuplicate?.(clip);
        return;
      }

      if (event.key === "Delete" || event.key === "Backspace") {
        if (multiIds.size === 0 && multiFields.size === 0) return;
        event.preventDefault();
        if (multiIds.size > 0) onBulkDelete?.([...multiIds]);
        // Two verbs, because the two sets mean different things: a flow item is removed
        // from the document, a field is emptied and stops rendering.
        for (const kind of multiFields) {
          const target = DOC_FIELD_TARGETS[kind];
          if (target) onDelete?.(target);
        }
        setMultiIds(new Set());
        setMultiFields(new Set());
        return;
      }

      if (event.key === "Escape") {
        setMultiIds(new Set());
        setMultiFields(new Set());
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [multiIds, multiFields, clip, onBulkDelete, onBulkDuplicate, onDelete, printPreview]);

  // Selecting a question in the sidebar brings it into view here, so the two panes
  // stay in step instead of scrolling independently.
  useEffect(() => {
    if (!selectedQuestionId) return;
    if (selfSelected.current) {
      selfSelected.current = false;
      return;
    }
    const target = containerRef.current?.querySelector(
      `[data-question-id="${CSS.escape(selectedQuestionId)}"]`,
    );
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [selectedQuestionId]);

  // The page keeps true A4 dimensions and is scaled down to fit the centre column,
  // so proportions stay honest instead of the page being clipped (§5.1).
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    const fit = () => {
      const available = element.clientWidth;
      const pageWidth = pageWidthMm * MM_TO_PX;
      setFitScale(
        available > 0 && available < pageWidth ? available / pageWidth : 1,
      );
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
    // Re-fit when the paper size or orientation changes, not just on resize.
  }, [pageWidthMm]);

  // The printed flow, flattened into the blocks the paginator packs onto sheets.
  // Everything that occupies vertical space on the page is one entry here — the
  // masthead, the instructions, each section heading, and each question or layout
  // element — so a page boundary can fall between any two of them.
  const blocks: FlowBlock[] = [];

  // A document with neither a masthead nor a title pushes no block at all. Pushing an
  // empty one would reserve its height on the sheet, so a cleared title would still
  // print as a gap the teacher cannot reach — the whole point of letting it go.
  const mastheadBands =
    worksheet.bands && worksheet.bands.length > 0 ? worksheet.bands : undefined;
  if (mastheadBands || rendered.title) {
    blocks.push({
      key: "masthead",
      structural: true,
      node: mastheadBands ? (
        bandEditing ? (
          <BandEditor
            bands={mastheadBands}
            kind="masthead"
            language={language}
            totalMarks={worksheetMarks(worksheet)}
            onMove={bandEditing.onMove}
            onEditField={bandEditing.onEditField}
            onRemoveField={bandEditing.onRemoveField}
            onAddField={bandEditing.onAddField}
            onAddRow={bandEditing.onAddRow ? () => bandEditing.onAddRow!("running") : undefined}
            onRemoveRow={bandEditing.onRemoveRow}
            label={m.titleBlock}
            selection={bandSelection}
          />
        ) : (
          rendered.bands.map((node, index) => (
            <NodeView key={index} node={node} language={language} ctx={ctx} />
          ))
        )
      ) : (
        <DocumentField
          target={{ kind: "worksheetTitle" }}
          multiSelected={multiFields.has("worksheetTitle")}
        >
          <NodeView node={rendered.title!} language={language} ctx={ctx} />
        </DocumentField>
      ),
    });
  }

  if (rendered.versionLabel) {
    blocks.push({
      key: "version-label",
      structural: true,
      node: <NodeView node={rendered.versionLabel} language={language} ctx={ctx} />,
    });
  }

  if (mode.version === "teacher") {
    blocks.push({
      key: "teacher-banner",
      structural: true,
      node: (
        <p className="mb-2 text-center font-bold text-red-700">
          {/* i18n-ignore: prints on the paper */}
          Teacher Version / 教師版
        </p>
      ),
    });
  }

  if (rendered.instructions) {
    blocks.push({
      key: "instructions",
      structural: true,
      node: (
        <DocumentField
          target={{ kind: "worksheetInstructions" }}
          multiSelected={multiFields.has("worksheetInstructions")}
        >
          <NodeView node={rendered.instructions} language={language} ctx={ctx} />
        </DocumentField>
      ),
    });
  }

  /*
   * Selected items grouped into unbroken runs, so each run shows one merged grip.
   *
   * Computed over the *flow* rather than over the paginated sheets, because the blocks
   * are built before pagination has run. A run split across a page boundary therefore
   * still counts as one, and its pill is measured from the DOM — where the members that
   * moved to the next sheet are no longer siblings, so the walk stops early and the
   * pill spans only the part on this page. That is the right answer either way: a
   * handle cannot stretch across a sheet gap.
   */
  const runHeadOf = new Map<string, number>();
  const runTails = new Set<string>();
  {
    const flowIds = rendered.items.map((item) =>
      item.type === "question" ? item.question.questionId : item.layout.elementId,
    );
    let index = 0;
    while (index < flowIds.length) {
      if (!multiIds.has(flowIds[index])) {
        index += 1;
        continue;
      }
      let end = index;
      while (end + 1 < flowIds.length && multiIds.has(flowIds[end + 1])) end += 1;
      const length = end - index + 1;
      // A run of one keeps the ordinary single-item pill: there is nothing to merge,
      // and a "1" badge would be noise.
      if (length > 1) {
        runHeadOf.set(flowIds[index], length);
        for (let step = index + 1; step <= end; step += 1) runTails.add(flowIds[step]);
      }
      index = end + 1;
    }
  }

  {
    for (const item of rendered.items) {
      const id =
        item.type === "question"
          ? item.question.questionId
          : item.layout.elementId;

      // A manual page break carries no content — it only tells the paginator to start
      // a new sheet here, which is what lets a teacher add a page before the current
      // one has filled up.
      const isManualBreak =
        item.type === "layout" &&
        item.layout.nodes.some((node) => node.kind === "pageBreak");

      // A fill answer space consumes whatever is left of its sheet, whatever its
      // stored (last-resolved) count says (§3.2) — packing it by measured height let a
      // stale count jump it onto its own fresh sheet, a second stable state nobody
      // asked for.
      const fillsPage =
        item.type === "layout" &&
        item.layout.nodes.some((node) => node.kind === "answerSpace" && node.fill);

      // Built per rendered slice, so a block the paginator broke can draw its head on one
      // sheet and its tail on the next through the identical path. `undefined` — the
      // ordinary case — renders every node, exactly as before.
      const bodyFor = (range?: { from: number; to: number }) => (
        <ItemBody
          item={item}
          range={range}
          language={language}
          // The provisional question is a picture of the drop, not something to edit.
          ctx={id === provisionalId || ghosts?.ids.has(id) ? undefined : ctx}
          ctxStamp={ctxStamp}
          selected={
            item.type === "layout"
              ? selectedLayoutId === id
              : selectedQuestionId === id
          }
          aiMade={item.type === "question" && aiMadeIds?.has(id) === true}
          onSelect={
            item.type === "layout"
              ? (event) => {
                  // The tail click of a cell sweep (its press and release straddle
                  // two cells, so the click fires here, on their ancestor) — not a
                  // selection of this element. Read, not consumed: the paper's own
                  // click handler owns resetting the flag.
                  if (sweptRef.current) return;
                  event.stopPropagation();
                  // A click inside its open text (a source's words) is the editor's (k-0484).
                  if (editorClick(event)) return;
                  setSelectedLayoutId(id);
                  setSelectedElement(undefined);
                  setSelectedBlockId(undefined);
                  // The mirror of the question branch clearing `selectedLayoutId`: the
                  // sidebar prefers a question when both selections are somehow set, so
                  // a stale question kept its panel over the stimulus just clicked.
                  onSelectQuestion?.(undefined);
                  // Selecting a layout element points the rail at it, exactly as
                  // selecting a question does. Without this the rail could not see this
                  // selection at all — it is local to the preview — and silently
                  // appended instead.
                  setInsertAnchor(id);
                }
              : (event) => {
                  // The tail click of a cell sweep, fired on the cells' common
                  // ancestor — not a click on the question's body. Read, not
                  // consumed: the paper's click handler owns resetting the flag.
                  if (sweptRef.current) return;
                  /*
                   * A click inside the open text box — the caret moved to a word, a word
                   * double-clicked, a drag-select released past the box — is the editor's,
                   * not a click on the question (k-0484): handled here, it dropped the text
                   * selection and the format bar with it while the caret was still in the box.
                   */
                  if (editorClick(event)) return;
                  selfSelected.current = true;
                  onSelectQuestion?.(id);
                  setSelectedLayoutId(undefined);
                  /*
                   * The question's own body is a coarser selection than anything inside
                   * it, so landing here drops the finer ones — the mirror of the layout
                   * branch above.
                   *
                   * This handler cannot be reached by a click on a child: every finer
                   * selection path (`InlineEditable`, `ResizableBlock`, the cell's own
                   * text) calls `stopPropagation` precisely because selecting the
                   * question is this wrapper's job. The open editor is the exception, and
                   * `editorClick` above turns it away. So a click that arrives here landed
                   * on the question and nothing else — the gap between two parts, the
                   * padding beside a stem — and leaving the old selection set meant a
                   * teacher could only deselect a component by clicking another one or
                   * leaving the question entirely. The component stayed ringed, the
                   * sidebar stayed on it, and Delete stayed armed for it.
                   *
                   * A table cell is the one exception: it activates in *capture*
                   * (§`onClickCapture`), on the way down, so a click on the cell's
                   * padding sets the cell and then arrives here. Clearing it would undo
                   * the selection this very click just made.
                   */
                  if ((event.target as HTMLElement).closest("[data-table-cell]")) return;
                  setSelectedElement(undefined);
                  setSelectedBlockId(undefined);
                  setActiveCell(undefined);
                }
          }
        />
      );

      // The chrome around the body is the same whichever slice is inside it, so it is
      // built from the body rather than around one fixed copy of it.
      const wrap = (body: React.ReactNode) =>
        id === dragProvisionalId ? (
          <ProvisionalItem id={id}>{body}</ProvisionalItem>
        ) : ghosts?.ids.has(id) ? (
          ghosts.frame(id, body)
        ) : !onReorder ? (
          body
        ) : (
          <DraggableItem
            id={id}
            dragId={dragId}
            multiSelected={multiIds.has(id)}
            /*
             * Dragging a member of a multi-selection moves the whole selection.
             *
             * That is what the selection is *for*: having swept five questions, the
             * natural next move is to drag them somewhere as a group, and moving only
             * the one under the pointer would silently discard the work of selecting
             * the rest. Dragging an item that is *not* in the selection stays a
             * single-item move — grabbing something the selection does not contain is
             * how a user means "just this one", and it leaves the group intact.
             */
            dragCount={multiIds.has(id) ? multiIds.size : 1}
            runRole={
              runHeadOf.has(id) ? "head" : runTails.has(id) ? "tail" : undefined
            }
            runLength={runHeadOf.get(id)}
            isInsertAnchor={insertAnchorId === id}
            onAnchorHere={() => setInsertAnchor(id)}
            /*
             * The gap is offered only where inserting is possible at all: a read-only
             * preview has no reorder handler, and in print preview the sheet must show
             * exactly what prints (§print preview is the print rules) — so the
             * affordance disappears rather than merely being unclickable.
             */
            onInsertHere={
              printPreview ? undefined : () => requestInsertMenu(id)
            }
            onDragStart={() => setDragId(id)}
            onDragEnd={() => setDragId(undefined)}
            onDrop={(position) => {
              if (dragId) {
                // Ordered by the flow, not by the set: `moveRunInFlow` re-reads
                // document order anyway, but passing the set directly would make the
                // no-op guard below depend on iteration order.
                const run = multiIds.has(dragId) ? [...multiIds] : undefined;
                // Dropping a run onto one of its own members would be a move relative
                // to itself; the store guards this too, but stopping here avoids an
                // undo entry that changes nothing.
                if (run && onReorderMany && !run.includes(id)) {
                  onReorderMany(run, id, position);
                } else if (!run || !run.includes(id)) {
                  onReorder(dragId, id, position);
                }
              }
              setDragId(undefined);
            }}
          >
            {/*
             * The between-question gap drags where it is, on any paper shape (§ GapAdjuster).
             * Offered only in edit mode, like the insert affordance — print preview
             * must show exactly what prints.
             */}
            {!printPreview &&
              item.type === "question" &&
              item.question.adjustableGap !== undefined && (
                <GapAdjuster
                  gapLines={item.question.adjustableGap}
                  renderedLines={Math.max(
                    0,
                    item.question.nodes.findIndex((node) => node.kind !== "spacer"),
                  )}
                  scale={scale}
                  onCommit={(lines) => updateQuestion(id, { gapBefore: lines })}
                />
              )}
            {body}
          </DraggableItem>
        );

      // The teacher's "Start on a new page" (§ `sheetOpeners`): this item opens a sheet. It is
      // content, so unlike a manual break it is placed on the sheet it opens and owns no
      // `breakId`, and the `.docx` takes the page start from the measured sheets.
      const startsSheet = startsSheetOf(item);
      // "Keep this question on one page" (§ `keptTogether`): no legal boundary inside it, so it
      // moves whole and is cut only where it is taller than a sheet (the empty list still
      // measures `looseBreakPoints` for that cut).
      const keptTogether = keptTogetherOf(item);

      blocks.push({
        key: id,
        forceBreak: isManualBreak,
        breakId: isManualBreak ? id : undefined,
        ...(startsSheet ? { startsSheet: true } : {}),
        fillsPage,
        // A manual break and a fill answer space are positioning instructions, not prose:
        // neither has interior boundaries worth breaking at, and a fill is never split
        // (§`packPages`), so neither offers any.
        breakAfter:
          isManualBreak || fillsPage
            ? undefined
            : keptTogether
              ? []
              : breakAfterNodes(itemBodyNodes(item)),
        keepsWithNext: !isManualBreak && !fillsPage && keepsWithNext(itemBodyNodes(item)),
        node: wrap(bodyFor()),
        slice: (range) => wrap(bodyFor(range)),
      });
    }
  }

  if (isEmpty && onAddQuestion) {
    blocks.push({
      key: "empty-state",
      structural: true,
      node: <EmptyState onAddQuestion={onAddQuestion} onOpenBank={onOpenBank} onOpenSample={onOpenSample} />,
    });
  }

  // What the drag ghost should say. Derived from the model rather than from the
  // rendered DOM, so the chip names the thing ("Question 3") instead of echoing
  // whatever text happens to be at the top of it.
  const dragLabel = (() => {
    if (!dragId) return undefined;
    // Dragging a member of the selection carries the whole selection, so the chip has
    // to say how many — a ghost reading "Question 3" while five questions move is the
    // gesture lying about its own scope.
    if (multiIds.has(dragId) && multiIds.size > 1) {
      return {
        label: m.itemCount(multiIds.size),
        detail: m.movingTogether,
      };
    }
    const numbering = computeNumbering(worksheet);
    const question = worksheet.questions.find((q) => q.id === dragId);
    if (question) {
      const number = numbering.byQuestionId.get(dragId)?.number;
      const stem = question.blocks.find((b) => b.kind === "paragraph");
      const excerpt =
        stem && stem.kind === "paragraph"
          ? plain(stem.text.en) || plain(stem.text.zh)
          : "";
      // The type's own name comes from the registry, so a new question type labels
      // its ghost correctly without this file learning about it (§9).
      return {
        label: number ? m.questionN(number) : m.question,
        detail:
            excerpt ||
            plain(requireQuestionType(question).displayName[uiLanguage() === "zh-HK" ? "zh" : "en"]),
      };
    }
    const element = worksheet.layout.find((e) => e.id === dragId);
    if (element) {
      return { label: m[LAYOUT_DRAG_NAME[element.kind]], detail: m.layoutElement };
    }
    return { label: m.item };
  })();

  /*
   * The usable text column: the sheet minus its margins, minus whatever the header and
   * footer bands take. Derived from the same twips the exporter writes, so a paper-size
   * or margin change moves the preview and the .docx together.
   *
   * **Floored.** The browser lays the column out at a whole number of pixels, and the
   * packer comparing against the unrounded value let a page accept one sub-pixel more
   * than the column had — which is enough to admit a whole 32px ruled line. On a real
   * document that put the last of 21 answer lines 21px below the column and 13px into
   * the footer, on screen and again in Word. A fraction of a pixel of optimism is not
   * worth a row of writing space printed over the page number.
   */
  /*
   * The QAB frame closes above the bottom margin, so on a framed page it — not the
   * margin — is where the writing area ends (§ `frameBottomIntrusion`). Taken off only
   * when the frame is actually drawn, so an ordinary worksheet keeps exactly the column
   * it had and repaginates not at all. Only what a footer overrunning the margin has not
   * already taken: the `.docx` ends the column at whichever is higher (§ `bodyMargins`).
   */
  const framePx = worksheet.pageFurniture?.frame
    ? twipsToMm(frameBottomIntrusion({ ...setup.margins, bottom: setup.margins.bottom + overflow.footer })) * MM_TO_PX
    : 0;

  const contentHeightPx = Math.floor(
    (pageHeightMm - twipsToMm(setup.margins.top) - twipsToMm(setup.margins.bottom)) *
      MM_TO_PX -
      // Only what the bands genuinely overflow their margin by, which is usually zero —
      // a header living inside the top margin costs the text column nothing.
      bandsOverflowPx -
      framePx,
  );

  const {
    pages,
    openedBy,
    heights: heightsOf,
    leadGaps,
    fragments,
    probeRef,
    isFresh,
  } = usePagination(blocks, contentHeightPx, [
    // Deliberately *not* keyed on the selection or the drag: selection chrome paints
    // rings and absolutely-positioned grips that reserve no space (that is its own
    // invariant — an affordance that pushed content down would make the preview lie
    // about the document), so re-measuring every block on each click was pure waste.
    // The ResizeObserver inside still catches anything that genuinely changes size.
    worksheet,
    mode,
    contentHeightPx,
  ]);

  /*
   * Whether the probe has reported a height for every rendered block.
   *
   * Until it has, `pages` is packed from missing numbers and the sheets paint a
   * transient layout — on a cold mount every item lands on sheet 1. The three effects
   * below all *write into the model* from what they measure, and measuring that
   * transient wrote real damage: a leaf question's 11-line answer space hung far past
   * the first sheet's column, was "trimmed" to 1, and autosave persisted the cut —
   * every reload shrank it again. A trim only ever shrinks, so unlike the fill
   * resolver it cannot heal when the settled layout arrives a frame later.
   */
  const measurementsSettled = useMemo(
    () => blocks.every((block) => heightsOf.has(block.key)),
    [blocks, heightsOf],
  );

  /*
   * Hand back rows that no longer fit when something above pushed them off: the
   * overflow becomes its own element on the next page. Three rules keep a
   * measurement-driven commit safe: only when it misses by more than one row (no
   * sub-pixel wobble splits), never during a gesture, and once per element per
   * overflow (`splitting` latches the id until the split is measured).
   */
  const splitting = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!onSplitRows || dragId || provisionalId || !measurementsSettled || !isFresh()) return;
    const root = containerRef.current;
    if (!root) return;

    // Measured off the rendered sheet, exactly as `measureSlack` is, so the cap that
    // stops a drag and the test that triggers a split can never disagree about where
    // the page ends.
    for (const element of worksheet.layout) {
      if (element.kind !== 'answerLines' && element.kind !== 'answerSpace') continue;
      // A fill element's size is the paginator's own output — it can never genuinely
      // overflow, and splitting it would turn a derived value into two stored ones.
      if (element.kind === 'answerSpace' && element.fill) continue;
      // The two line elements split identically; only the pitch dividing overflow into
      // rows differs, and each uses its own (§ the LQ line is a different primitive).
      const pitch =
        element.kind === 'answerSpace' ? LQ_LINE_ADVANCE_PX : ANSWER_LINE_PITCH_PX;
      const node = root.querySelector<HTMLElement>(
        `#print-root [data-layout-id="${CSS.escape(element.id)}"]`,
      );
      const column = node?.closest<HTMLElement>('.flex-1');
      if (!node || !column) continue;

      const past =
        (node.getBoundingClientRect().bottom - column.getBoundingClientRect().bottom) /
        (scale || 1);
      // Any real overflow counts, however small: a block hanging 21px off a column is
      // 21px into the footer, which is what the teacher sees. The tolerance is only
      // there so a sub-pixel rounding wobble cannot split a block that exactly fills
      // its page — it is deliberately far below one row rather than equal to it, since
      // a partial row over the edge still prints on top of the footer.
      if (past <= 1) continue;

      const over = Math.ceil(past / pitch);
      const keep = Math.max(MIN_ANSWER_LINES, element.lines - over);
      if (keep >= element.lines) continue;

      // The latch keys on the element *and its size*, so one overflow commits once
      // while a still-overflowing remainder — a different size — is a fresh case and
      // splits again. Keying on the id alone stopped after a single cut and left the
      // block hanging over the footer; keying on nothing would re-fire the identical
      // commit before its own repaint and shred the element.
      const attempt = `${element.id}:${element.lines}`;
      if (splitting.current === attempt) return;
      splitting.current = attempt;
      const perPage = Math.max(1, Math.floor(contentHeightPx / pitch));
      onSplitRows(element.id, keep, element.lines - keep, perPage);
      return;
    }
    // Nothing overflows any more, so the latch can be released for the next one.
    splitting.current = undefined;
  }, [pages, worksheet, contentHeightPx, onSplitRows, dragId, provisionalId, scale, measurementsSettled, isFresh]);

  /*
   * Trim a leaf question's answer space to what its sheet can hold — same
   * measure-off-the-page rule and latch as the split above, but a question has
   * nowhere to spill, so the count comes down. Measured against the question's *own*
   * box: that is the atomic block the paginator packs.
   */
  const trimming = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!onTrimQuestionAnswerSpace || dragId || provisionalId || !measurementsSettled || !isFresh()) return;
    const root = containerRef.current;
    if (!root) return;

    for (const question of worksheet.questions) {
      if (question.type !== 'structured') continue;
      // Only the part-less shape carries its own room (§`StructuredQuestion.answerSpace`).
      const lines = question.parts.length === 0 ? question.answerSpace : undefined;
      if (lines === undefined || lines <= MIN_ANSWER_LINES) continue;

      const node = root.querySelector<HTMLElement>(
        `#print-root [data-question-id="${CSS.escape(question.id)}"]`,
      );
      const column = node?.closest<HTMLElement>('.paper-region-body');
      if (!node || !column) continue;

      // The column's own padding is the frame's reserved band (§`frameBottomIntrusion`),
      // so the usable edge is inside it — the same edge `contentHeightPx` was floored to.
      const pad = parseFloat(getComputedStyle(column).paddingBottom || '0') || 0;
      const edge = column.getBoundingClientRect().bottom - pad;
      const past = (node.getBoundingClientRect().bottom - edge) / (scale || 1);
      // The split's tolerance, for its reason: a sub-pixel wobble must not trim a
      // question that exactly fills its page.
      if (past <= 1) continue;

      const keep = Math.max(MIN_ANSWER_LINES, lines - Math.ceil(past / LQ_LINE_ADVANCE_PX));
      if (keep >= lines) continue;

      const attempt = `${question.id}:${lines}`;
      if (trimming.current === attempt) return;
      trimming.current = attempt;
      onTrimQuestionAnswerSpace(question.id, keep);
      return;
    }
    trimming.current = undefined;
  }, [pages, worksheet, contentHeightPx, onTrimQuestionAnswerSpace, dragId, provisionalId, scale, measurementsSettled, isFresh]);

  /*
   * Resolve every fill answer-space to the room left on its sheet (§3.2).
   *
   * Runs off the same packed pages the sheets draw, so the resolved count and the page
   * it fills cannot disagree. Publishing is double-gated — here against the stored
   * counts, and in the store against the same — because the effect re-fires per
   * measurement pass and an unconditional write would loop measure → write → measure.
   * Never during a drag, for the auto-split's reason: a gesture is already reshaping
   * the page every frame.
   */
  useEffect(() => {
    // Settled-gated like the trim above: a resolution against the transient packing
    // self-heals a frame later, but it still writes junk counts through autosave.
    if (!onResolveFills || dragId || provisionalId || !measurementsSettled || !isFresh()) return;
    const fillPitch = new Map<string, number>();
    for (const element of worksheet.layout) {
      if (element.kind === 'answerSpace' && element.fill) {
        fillPitch.set(element.id, LQ_LINE_ADVANCE_PX);
      }
    }
    if (fillPitch.size === 0) return;

    const counts = resolveFillCounts(
      pages,
      heightsOf,
      contentHeightPx,
      (key) => fillPitch.get(key),
      MIN_ANSWER_LINES,
      fragments,
      leadGaps,
    );
    if (counts.size === 0) return;

    const stored = new Map(
      worksheet.layout
        .filter((element) => element.kind === 'answerSpace')
        .map((element) => [element.id, element.lines]),
    );
    let differs = false;
    for (const [id, lines] of counts) {
      if (stored.get(id) !== lines) {
        differs = true;
        break;
      }
    }
    if (differs) onResolveFills(counts);
  }, [
    pages,
    heightsOf,
    leadGaps,
    fragments,
    contentHeightPx,
    worksheet,
    onResolveFills,
    dragId,
    provisionalId,
    measurementsSettled,
    isFresh,
  ]);

  /*
   * Tell the page rail how the flow landed on sheets.
   *
   * Derived from `pages` with a memo and reported from an effect, so the parent's
   * setState happens after this render rather than during it. The memo is compared by
   * value, not identity: `pages` is rebuilt on every measurement pass, so publishing
   * on identity alone would re-notify the parent on every keystroke and — since the
   * parent stores what it is told — loop.
   */
  const composition = useMemo<PageComposition[]>(
    () => composePages({ pages, openedBy, fragments }),
    // `blocks` is rebuilt every render by construction; `pages` is the memoised result
    // that actually changes, and every item that matters is reachable through it.
    [pages, openedBy, fragments],
  );

  const compositionKey = keyOfComposition(composition);

  useEffect(() => {
    onPagesChange?.(composition);
    // Keyed on the flattened composition so an identical repagination is not reported
    // twice. `composition` itself is intentionally not a dependency — see above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compositionKey, onPagesChange]);

  // Where the sheets begin, for the `.docx`'s page breaks: only from a settled, current
  // measurement, so a cold mount's everything-on-sheet-1 is never reported.
  const starts = useMemo(() => pageStartsOf({ pages, openedBy, fragments }), [pages, openedBy, fragments]);
  const startsReady = measurementsSettled && isFresh();

  // Which sheets carry the watermark (§ `sheetWatermarks`), and, for a `.docx` whose sheets
  // differ, where each one that does begins: the picture is anchored in its first paragraph.
  const storedWatermark = watermarkOf(worksheet);
  const sheetMarks = useMemo(() => sheetWatermarks(storedWatermark, composition), [storedWatermark, composition]);
  const watermarkHeads = useMemo(
    () =>
      pages.flatMap((page, index) =>
        sheetMarks[index] && page.length > 0
          ? [{ key: page[0].key, node: fragments.get(placementKey(index, 0))?.from ?? 0 }]
          : [],
      ),
    [pages, sheetMarks, fragments],
  );
  const startsKey = [...starts, { key: "#wm", node: 0 }, ...watermarkHeads]
    .map((start) => `${start.key}:${start.node}`)
    .join("|") + `#${compositionKey}`;
  useEffect(() => {
    if (startsReady) onPageStarts?.(starts, watermarkHeads, composition);
    // Keyed on the flattened starts, as the composition is above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startsKey, startsReady, onPageStarts]);

  /*
   * The header and footer live in the margin, not in the text column.
   *
   * Word grows a header downward from `w:header` and only pushes the body text down once
   * it passes `w:top`. The preview stacked them inside the padded box instead, so every
   * header row ate a row of content — the sheet on screen disagreed with the exported
   * page, and both disagreed with what a teacher expects a margin to be for.
   *
   * Mirroring Word means positioning the bands absolutely in the margin and leaving the
   * padding to define the text column, so the two views cannot drift (§ `headerFooterOffsets`).
   */
  /*
   * Per sheet, because page 1 can print taller rows than every other page.
   *
   * The overflow is added to the margin rather than replacing it: a header that runs past
   * `w:top` pushes the body text down by exactly that much, which is what Word does and
   * what stops the header printing over the first question. In the ordinary case both
   * numbers are zero and every sheet gets the plain authored margin.
   */
  /*
   * The cover is a real sheet, and Word's `PAGE` field counts it: the reference's own
   * cover footer prints "1", and the first body sheet of a covered booklet prints "2".
   * The paginator never sees the cover (§ `worksheet.cover` is its own field), so the
   * band numbers must add it back — without this the preview's footer read one lower
   * than the exported file's on every covered page, caught by the lq-verify contact
   * sheet (preview "3" beside docx "4" on the same physical sheet).
   */
  const pageNumberOffset = rendered.cover ? 1 : 0;

  // The watermark's per-page switches and Move or resize: editing chrome, on a page being
  // edited only. While a drag is under way `watermarkDraft` is what every sheet draws, and
  // the release commits it (one undo step, § `WatermarkAdjuster`).
  const [watermarkDraft, setWatermarkDraft] = useState<Watermark | undefined>();
  const [adjustingWatermarkState, setAdjustingWatermark] = useState(false);
  const watermark = storedWatermark ? (watermarkDraft ?? storedWatermark) : undefined;
  const watermarkSwitches = Boolean(watermark) && typing;
  const adjustingWatermark = adjustingWatermarkState && watermarkSwitches && Boolean(watermark?.on || sheetMarks.some(Boolean));
  const setWatermark = useWorksheetStore((s) => s.updateWorksheet);
  const commitWatermark = (next: Watermark) => {
    setWatermarkDraft(undefined);
    setWatermark({ watermark: next });
  };
  const watermarkAdjuster = (on: boolean) =>
    adjustingWatermark && on && watermark ? (
      <WatermarkAdjuster
        mark={watermark}
        setup={setup}
        onDraft={setWatermarkDraft}
        onCommit={commitWatermark}
        onDone={() => {
          setWatermarkDraft(undefined);
          setAdjustingWatermark(false);
        }}
      />
    ) : null;
  const centerWatermark = () => {
    if (!watermark) return;
    commitWatermark(withCenteredPlacement(watermark));
  };
  const fitWatermark = watermark && !isFitted(watermark) ? () => commitWatermark(withFittedPlacement(watermark)) : undefined;
  const toggleSheetWatermark = (pageIndex: number) => {
    if (!watermark) return;
    const next = withSheetWatermark(watermark, composition[pageIndex] ?? { flowIds: [] }, pageIndex, !sheetMarks[pageIndex]);
    if (next) setWatermark({ watermark: next });
  };

  const pageStyleFor = (pageIndex: number): React.CSSProperties => {
    const over = pageIndex === 0 ? firstPageOverflow : overflow;
    return {
      width: `${pageWidthMm}mm`,
      height: `${pageHeightMm}mm`,
      // Margins are authored in twips and mirrored here, so the text column the
      // teacher sees is the one Word will use.
      paddingTop: `${twipsToMm(setup.margins.top + over.header)}mm`,
      paddingRight: `${twipsToMm(setup.margins.right)}mm`,
      paddingBottom: `${twipsToMm(setup.margins.bottom + over.footer)}mm`,
      paddingLeft: `${twipsToMm(setup.margins.left)}mm`,
      fontFamily: `${cssFontFamilies(worksheet.fonts)}, serif`,
      // The document's own body size (the QAB is 10pt), over `.paper`'s 11pt default.
      // The line-height deliberately stays `.paper`'s fixed 12pt: the exporter keeps
      // every ≤11pt size on the shared 240-twip line (§ `exactLineFor`), so shrinking
      // the leading here would pack sheets Word does not print.
      ...(worksheet.baseFontSize !== undefined
        ? { fontSize: `${worksheet.baseFontSize}pt` }
        : {}),
      ...answerColourStyle(worksheet),
    };
  };

  /**
   * Where a band sits in the margin, matching the `w:header`/`w:footer` offset.
   *
   * The same offset on every sheet, including a page 1 whose rows are taller: Word has
   * one `w:header` per section, so a cover that outgrows it hangs further *down* rather
   * than starting further up — which is why page 1 gets the extra padding instead.
   */
  const bandBoxStyle = (edge: "header" | "footer"): React.CSSProperties => ({
    position: "absolute",
    left: `${twipsToMm(setup.margins.left)}mm`,
    right: `${twipsToMm(setup.margins.right)}mm`,
    ...(edge === "header"
      ? { top: `${twipsToMm(edgeOffsets.header)}mm` }
      : { bottom: `${twipsToMm(edgeOffsets.footer)}mm` }),
  });

  return (
    <div
      ref={containerRef}
      // `flow-root` keeps the sheets' scale-reclaiming negative margin inside this box.
      // Collapsed through it, the box kept the unscaled height and the scroller ran on
      // past the last sheet, ignoring its own bottom padding.
      className="flow-root w-full"
      /*
       * A sweep begins anywhere — including *on* an item (a full sheet often has no
       * blank paper to start from); only the drag grip (`data-drag-grip`) is conceded
       * to reorder. Bound on the whole preview area, not `.paper`. Click-to-edit is
       * safe: under 4px of travel is a click and belongs to the item's own handlers.
       */
      onMouseDown={(event) => {
        if (event.button !== 0) return;
        // Nothing is selectable while the page is a picture of itself.
        if (printPreview) return;
        const target = event.target as HTMLElement;
        if (target.closest("[data-drag-grip]")) return;
        // A press inside an open editor is text selection within that field, not a
        // sweep across the page.
        if (target.isContentEditable) return;
        // A press on a table cell is the table's own gesture — the Excel-style cell
        // sweep — and the page marquee running under it would select items through
        // the very drag that is choosing cells.
        if (target.closest("[data-table-cell]")) return;
        // Ignore the floating chrome (zoom, selection badge) layered over the canvas.
        // The table's own controls — the resize grips and the insert/delete chips — are
        // buttons too, so this also keeps a press on them from dropping the very cell
        // they act on.
        if (target.closest("button, a, input, textarea, select")) return;
        // The docked bars are chrome over the page: a press on the ruler's track or a
        // bar's padding is not a sweep, and must not drop the selection the bar acts on.
        if (target.closest('[role="toolbar"]')) return;
        // Anywhere else means the teacher has left the cell. The cell selection lives
        // in the store, so no local reset reached it: it stayed ringed, and the sidebar
        // stayed on the table panel, however far away the next click landed. Done here
        // rather than in each selection handler because the cell is activated in
        // *capture* on the way down — a clear inside a bubbling `onSelect` would wipe
        // the cell the same click just chose.
        setActiveCell(undefined);
        // Shift extends the selection rather than replacing it.
        // One definition of "blank", shared with the paper's own click handler, so the
        // two cannot disagree about whether a click deselects.
        beginSweep(
          event.clientX,
          event.clientY,
          event.shiftKey,
          isBlankAreaClick(target),
          multiIds,
          multiFields,
        );
      }}
    >
      {/* Zoom sits with the canvas, floating at its bottom-right the way every
          document tool places it, rather than in the toolbar among the export
          actions — it changes how the page is *viewed*, never what it contains. */}
      {!measureOnly && <div className="pointer-events-none fixed bottom-4 right-[416px] z-30">
        <div className="pointer-events-auto flex items-center gap-0.5 rounded-lg border border-line bg-surface-raised p-1 shadow-md">
          <IconButton
            label={m.zoomOut}
            onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.1) * 10) / 10))}
            disabled={zoom <= 0.5}
          >
            <MinusIcon size={14} />
          </IconButton>
          <button
            type="button"
            onClick={() => setZoom(1)}
            title={m.zoomReset}
            className="min-w-[3.25rem] cursor-pointer rounded-md px-1 text-center text-[11px] font-semibold tabular-nums text-ink-muted transition-[color,scale] duration-150 ease-out-soft hover:text-ink active:scale-[0.97]"
          >
            {Math.round(scale * 100)}%
          </button>
          <IconButton
            label={m.zoomIn}
            onClick={() => setZoom((z) => Math.min(2, Math.round((z + 0.1) * 10) / 10))}
            disabled={zoom >= 2}
          >
            <PlusIcon size={14} />
          </IconButton>
        </div>
      </div>}

      {/*
        The sheets.

        One `.paper` element per page, each a fixed A4 box that clips rather than
        grows, so a page that is full looks full. The zoom transform is applied to the
        stack as a whole rather than per sheet, which keeps the gaps between pages
        scaling with them.
      */}
      <div
        id={measureOnly ? undefined : "print-root"}
        data-sheet-stack
        ref={sheetsRef}
        className="flex flex-col items-center gap-6"
        style={{
          width: `${pageWidthMm}mm`,
          // Place the *scaled* sheet: centred while it fits the column, else from the
          // column's left edge so all of it scrolls into reach. `mx-auto` placed the
          // unscaled box, which is wider than a narrow column (1024 with the sidebar
          // open), so the scale about its top centre drew the page under the sidebar.
          // The scale's own shift, (1 − s)·w / 2, is taken back out.
          marginLeft: `calc(max(0px, (100% - ${scale * pageWidthMm}mm) / 2) - ${((1 - scale) * pageWidthMm) / 2}mm)`,
          transform: scale === 1 ? undefined : `scale(${scale})`,
          transformOrigin: "top center",
          // A transform does not change layout size, so the scroll area would keep
          // reserving the unscaled height. Reclaim the difference — negative when
          // scaled down, positive when zoomed in, which is what lets a zoomed page
          // actually scroll to its own bottom. The cover is a sheet too.
          marginBottom: sheetStackMargin(scale, pageHeightMm, pages.length + (rendered.cover ? 1 : 0)),
        }}
      >
        {/*
          The cover is its own sheet, ahead of everything the paginator packed.

          It is deliberately outside `pages`: the paginator measures body content into
          sheets, and a cover neither flows nor shares a page with question 1. Giving it
          to the packer would mean teaching every measurement path about a page that is
          never split — for a sheet whose height is fixed by definition.
        */}
        {rendered.cover && (
          <div data-page-index={-1} data-cover-page className="relative">
            {watermarkSwitches && watermark && (
              <SheetWatermarkToggle
                cover
                on={coverWatermark(watermark)}
                adjusting={adjustingWatermark}
                onAdjust={setAdjustingWatermark}
                onCenter={centerWatermark}
                onFit={fitWatermark}
                onToggle={() =>
                  setWatermark({ watermark: withCoverWatermark(watermark, !coverWatermark(watermark)) })
                }
              />
            )}
            <div
              className={`paper paper-shadow relative flex flex-col overflow-hidden rounded-[2px]${
                watermark && coverWatermark(watermark) ? " isolate" : ""
              }`}
              // Typed tabs measure from the margin, which is this box's content edge.
              data-tab-origin=""
              data-tab-width={columnTwips}
              style={pageStyleFor(0)}
              lang={language === "zh" ? "zh-HK" : "en"}
              onClick={(event) => {
                const swept = sweptRef.current;
                sweptRef.current = false;
                if (swept || editorClick(event)) return;
                if (isBlankAreaClick(event.target)) clearPageSelection();
              }}
            >
              {watermark && coverWatermark(watermark) && <WatermarkLayer mark={watermark} setup={setup} />}
              {watermark && watermarkAdjuster(coverWatermark(watermark))}
              <div className="flex-1">
                <CoverSheet
                  cover={rendered.cover}
                  language={language}
                  ctx={ctx}
                  margins={setup.margins}
                />
              </div>
            </div>
          </div>
        )}

        {pages.map((pageBlocks, pageIndex) => (
          // `data-page-index` is what the page rail scrolls to. The sheet is the
          // scroll target rather than its first block, so a click lands on the top of
          // the paper including its header, which is where "page 3" visually begins.
          <div key={pageIndex} data-page-index={pageIndex} className="relative">
            {watermarkSwitches && (
              <SheetWatermarkToggle
                on={sheetMarks[pageIndex] ?? false}
                adjusting={adjustingWatermark}
                onAdjust={setAdjustingWatermark}
                onCenter={centerWatermark}
                onFit={fitWatermark}
                disabled={pageIndex > 0 && (composition[pageIndex]?.flowIds.length ?? 0) === 0}
                onToggle={() => toggleSheetWatermark(pageIndex)}
              />
            )}
            <div
              ref={pageIndex === 0 ? bandsRef : undefined}
              // `relative` so the header and footer can be placed in the margin rather
              // than stacked in the text column (§ `bandBoxStyle`). `isolate` keeps a
              // watermark behind the page's lines and above its white (§ `WatermarkLayer`).
              className={`paper paper-shadow relative flex flex-col overflow-hidden rounded-[2px]${
                watermark && sheetMarks[pageIndex] ? " isolate" : ""
              }`}
              // Typed tabs measure from the margin, which is this box's content edge.
              data-tab-origin=""
              data-tab-width={columnTwips}
              style={pageStyleFor(pageIndex)}
              lang={language === "zh" ? "zh-HK" : "en"}
              // Clicking the page background drops the selection, so Delete stops
              // being armed once the user has moved on.
              //
              // "Background" is decided by what the click *landed on*, not by whether it
              // hit this exact node. The old `target !== currentTarget` test only fired
              // on a direct hit, and the paper is a flex column of nested divs — so the
              // empty space below the last question belongs to a child, and clicking
              // there deselected nothing. `closest` walks up from the target and asks
              // whether anything selectable was under the pointer.
              onClick={(event) => {
                // A sweep that travelled ends with a click on whatever is under the
                // pointer, usually blank paper. That is the tail of the drag, not a new
                // click, so it must not clear what the sweep just selected. Consumed
                // unconditionally, or a suppressed click would leak into the next one.
                const swept = sweptRef.current;
                sweptRef.current = false;
                if (swept || editorClick(event)) return;
                if (isBlankAreaClick(event.target)) clearPageSelection();
              }}
            >
              {watermark && sheetMarks[pageIndex] && <WatermarkLayer mark={watermark} setup={setup} />}
              {watermarkAdjuster(Boolean(sheetMarks[pageIndex]))}
              {worksheet.pageFurniture && (
                <PageFurnitureLayer
                  furniture={worksheet.pageFurniture}
                  setup={setup}
                  language={language}
                />
              )}
              <div
                // Measured on the first sheet only; every sheet's bands are the same
                // height, and observing all of them would just re-report one number.
                data-band-box="header"
                className={regionClass("header")}
                style={bandBoxStyle("header")}
              >
                <HeaderFooterBand
                  value={header}
                  language={language}
                  edge="header"
                  pageNumber={pageIndex + 1 + pageNumberOffset}
                  firstOfSection={pageIndex === 0}
                  pageCount={pages.length + pageNumberOffset}
                  totalMarks={worksheetMarks(worksheet)}
                  // Editing handlers are withheld while the region is idle, so the band
                  // renders exactly as it prints — no zone outlines, no ✕, no "+ Row".
                  // Hiding that chrome with CSS alone would leave it in the tab order and
                  // reachable by keyboard while the region says it is inactive.
                  editing={
                    focusRegion === "header" ? withSelection(headerEditing) : undefined
                  }
                  editable={Boolean(headerEditing)}
                  versionRow={versionRow}
                  teacherMark={teacherMark}
                />
                {focusRegion !== "header" && (
                  <RegionWake
                    label={m.editHeader}
                    onWake={() => enterRegion("header")}
                  />
                )}
              </div>

              {/*
                `paddingBottom` for the frame's intrusion, so the drawn column ends where
                the paginator says it does. Without it the region still stretched to the
                bottom margin and happily drew the very line the packer had excluded —
                below the frame, across the margin note.
              */}
              <div
                className={`min-h-0 flex-1 paper-region-body ${regionClass("body")}`}
                style={framePx ? { paddingBottom: framePx } : undefined}
              >
                {focusRegion !== "body" && (
                  <RegionWake
                    single
                    label={m.backToBody}
                    onWake={() => enterRegion("body")}
                  />
                )}
                {/* The sheet's page, for a title-block page number (`SheetPageContext`). */}
                <SheetPageContext.Provider
                  value={{ number: pageIndex + 1 + pageNumberOffset, count: pages.length + pageNumberOffset }}
                >
                {pageBlocks.length === 0 && openedBy[pageIndex] ? (
                  // A page the teacher added that nothing has landed on yet. Rendered
                  // as an affordance rather than as bare paper, because a truly blank
                  // sheet gives no clue that it is there on purpose — which is exactly
                  // the doubt that makes someone add the page a second time.
                  <BlankPage
                    breakId={openedBy[pageIndex]!}
                    dragId={dragId}
                    selected={selectedLayoutId === openedBy[pageIndex]}
                    onSelect={() => {
                      setSelectedLayoutId(openedBy[pageIndex]);
                      setSelectedElement(undefined);
                      setSelectedBlockId(undefined);
                    }}
                    onAddQuestion={onAddQuestion}
                    onDropItem={
                      onReorder
                        ? (position) => {
                            // The break's own id is the anchor. Naming the section that
                            // owned it used to be necessary too, which is why the walk
                            // above kept a break → section map; a flat flow needs only
                            // the id.
                            const breakId = openedBy[pageIndex]!;
                            if (dragId) {
                              // Carries the whole selection when the drag started
                              // inside one — the same rule `DraggableItem`'s drop
                              // follows, or filling a new page with a swept group
                              // would move one item and leave the rest behind.
                              const run = multiIds.has(dragId) ? [...multiIds] : undefined;
                              if (run && onReorderMany && !run.includes(breakId)) {
                                onReorderMany(run, breakId, position);
                              } else if (!run || !run.includes(breakId)) {
                                onReorder(dragId, breakId, position);
                              }
                            }
                            setDragId(undefined);
                          }
                        : undefined
                    }
                  />
                ) : (
                  pageBlocks.map((block, blockIndex) => {
                    // The piece of this block the sheet shows, for one the paginator broke
                    // across sheets. Absent — every block of an ordinary document — draws
                    // the whole thing through the same path it always did.
                    const piece = fragments.get(placementKey(pageIndex, blockIndex));
                    return (
                      // A boundary gap dies at the top of a sheet: the air belongs to the
                      // *boundary* between two items, and once that boundary is a page
                      // break the air is only a shifted top margin — on the exam paper's
                      // three-line boundary it reads as a missing question. Word applies
                      // the same rule to `w:before` natively; this is the preview's half
                      // (§ `withLeadingGap`). A class, not a prop, because the gap sits on
                      // a paragraph nested inside the block's already-built node.
                      <div
                        // The piece is part of the key: a continuation and a head are
                        // different renderings of one id, and reusing the element across a
                        // repagination that moved the break would keep the old slice.
                        key={piece ? `${block.key}#${piece.from}` : block.key}
                        className={blockIndex === 0 ? "leads-sheet" : undefined}
                      >
                        {piece && block.slice ? block.slice(piece) : block.node}
                      </div>
                    );
                  })
                )}
                </SheetPageContext.Provider>
              </div>

              <div
                data-band-box="footer"
                className={regionClass("footer")}
                style={bandBoxStyle("footer")}
              >
                <HeaderFooterBand
                  value={footer}
                  language={language}
                  edge="footer"
                  pageNumber={pageIndex + 1 + pageNumberOffset}
                  firstOfSection={pageIndex === 0}
                  pageCount={pages.length + pageNumberOffset}
                  totalMarks={worksheetMarks(worksheet)}
                  editing={
                    focusRegion === "footer" ? withSelection(footerEditing) : undefined
                  }
                  editable={Boolean(footerEditing)}
                />
                {focusRegion !== "footer" && (
                  <RegionWake
                    label={m.editFooter}
                    onWake={() => enterRegion("footer")}
                  />
                )}
              </div>
            </div>

            {/* Page number, on the desk beside the sheet rather than printed on it —
                this is preview chrome and must never look like page furniture the
                export will contain. */}
            <span
              data-print-hide
              className="paper-page-number pointer-events-none absolute -bottom-5 right-0 text-[10px] font-medium tabular-nums text-ink-subtle"
            >
              {pageIndex + 1} / {pages.length}
            </span>
          </div>
        ))}
      </div>

      {/*
        The measurement probe: the same blocks rendered once at true content width,
        out of flow and out of the accessibility tree — it exists to be measured. It
        must carry `.paper` (the typographic contract with the exporter); without it
        the probe inherits the shell's 16px/1.5 and measures every block taller than
        it renders. Zero-height and clipped: its containing block sits outside the
        scrolling desk, so an unclipped probe made the whole window scroll.
      */}
      <div
        aria-hidden
        data-print-hide
        // The probe is the text column itself: tabs measure from its left edge.
        data-tab-origin=""
        data-tab-width={columnTwips}
        data-measure-probe
        className="paper pointer-events-none invisible absolute -z-10 h-0 overflow-hidden"
        style={{
          position: "absolute",
          top: 0,
          left: -99999,
          width: `calc(${pageWidthMm}mm - ${twipsToMm(setup.margins.left)}mm - ${twipsToMm(setup.margins.right)}mm)`,
          fontFamily: `${cssFontFamilies(worksheet.fonts)}, serif`,
          // The probe must measure at the size the sheets draw (§ pageStyleFor), or
          // every wrapped line is counted at the wrong width and pages break early.
          ...(worksheet.baseFontSize !== undefined
            ? { fontSize: `${worksheet.baseFontSize}pt` }
            : {}),
        }}
      >
        {/* Measured as the first body sheet, where the masthead prints. */}
        <SheetPageContext.Provider value={{ number: 1 + pageNumberOffset, count: pages.length + pageNumberOffset }}>
        <div ref={probeRef}>
          {blocks.map((block) => (
            <div key={block.key} data-block-key={block.key}>
              {block.node}
            </div>
          ))}
        </div>
        </SheetPageContext.Provider>
      </div>

      {/* The sweep rectangle. Fixed-positioned in viewport coordinates because it is
          drawn from raw pointer coordinates — deriving it inside the preview's
          `scale()` transform would put it under the cursor at any zoom but 100%.
          Always mounted and positioned imperatively by the sweep (§beginSweep), so a
          pointer frame moves one div instead of re-rendering the document. */}
      <div
        ref={marqueeRef}
        aria-hidden
        className="pointer-events-none fixed z-40 rounded-sm border border-accent bg-accent/10"
        style={{ display: "none" }}
      />

      {/* What is selected and what can be done with it. A multi-selection is otherwise
          invisible once the pointer is up — the rings alone do not say how many, and
          nothing on screen would mention the shortcuts. */}
      {multiIds.size + multiFields.size > 0 && (
        <div className="pointer-events-none fixed bottom-16 left-[76px] right-[400px] z-40 flex justify-center">
          <div className="pointer-events-auto flex animate-slide-up-in items-center gap-3 rounded-full border border-line bg-surface-raised/95 py-2 pl-4 pr-2 text-[12px] shadow-xl backdrop-blur">
            <span className="font-medium text-ink">
              {m.selectedCount(multiIds.size + multiFields.size)}
            </span>
            <span className="text-[11px] text-ink-subtle">
              {m.selectionKeys}
            </span>
            {multiIds.size > 0 && !readOnly && OWN_KEY_AI_ENABLED && (
              <button
                type="button"
                title={m.aiTools}
                onClick={(event) => {
                  const box = event.currentTarget.getBoundingClientRect();
                  const worksheet = useWorksheetStore.getState().worksheet;
                  openAi({
                    scope: scopeFromSelection({ worksheet, selectedFlowIds: [...multiIds] }),
                    // Too low to open below: the menu flips above this point.
                    anchor: { x: box.left, y: box.top - 6 },
                  });
                }}
                className="cursor-pointer rounded-full px-2.5 py-1 text-[12px] font-medium text-accent-ink transition-colors duration-150 ease-out-soft hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                ✦ AI
              </button>
            )}
            <IconButton
              label={m.clearSelection}
              onClick={() => {
                setMultiIds(new Set());
                setMultiFields(new Set());
              }}
            >
              <CloseIcon size={14} />
            </IconButton>
          </div>
        </div>
      )}

      {/* The chip that follows the cursor while reordering. */}
      <DragGhost
        label={dragLabel?.label}
        detail={dragLabel?.detail}
      />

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
            onClose={() => setSelectedElement(undefined)}
            alignable={formatBar.alignable}
            alignOnly={formatBar.alignOnly}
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
                    setFractionEdit({
                      target: selectedElement.target,
                      side,
                      start,
                      end,
                      initial: undefined,
                    });
                    setFractionSeed(selected);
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
            tabStops={formatOf?.(selectedElement.target)?.tabStops}
            onTabStops={
              formatBar.alignOnly
                ? undefined
                : (tabStops) => {
                    setFormatting(true);
                    onFormat(selectedElement.target, { tabStops });
                    window.setTimeout(() => setFormatting(false), 0);
                  }
            }
            onTabPreset={
              onTabPreset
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
                    setSelectedElement(undefined);
                  }
                : undefined
            }
          />
        )}

      {/* The fraction dialog (k-0479, GitHub #8): Fraction on the bar inserts at the caret,
          a tap on a fraction in an open field edits it. One commit, one undo step. */}
      {fractionEdit && onInsertRuns && (
        <FractionDialog
          initial={fractionEdit.initial ?? (fractionSeed.length > 0 ? { num: fractionSeed, den: [] } : undefined)}
          lang={fractionEdit.side}
          onClose={() => {
            setFractionEdit(undefined);
            setFractionSeed([]);
          }}
          onSubmit={(num, den) => {
            const { target, side, start, end } = fractionEdit;
            onInsertRuns(target, side, start, end, fractionRuns(num, den));
            setFractionEdit(undefined);
            setFractionSeed([]);
          }}
          onRemove={
            fractionEdit.initial
              ? () => {
                  // Back to one line of text, keeping each part's own marks: "(Q₂ − Q₁)/Q₁".
                  const { target, side, start, end, initial } = fractionEdit;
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
                  setFractionEdit(undefined);
                }
              : undefined
          }
        />
      )}

      {/* The page's right-click menu, and the hidden input its Image item opens.
          Built per open, not per render — the payload is the fresh document's. */}
      {onEdit && pageMenu && (
        <PageContextMenu
          at={pageMenu.at}
          groups={pageMenu.groups}
          onClose={() => setPageMenu(undefined)}
        />
      )}
      {onEdit && (
        <input
          id={PAGE_MENU_IMAGE_INPUT}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            const afterId = event.target.dataset.insertAfter;
            // Cleared straight away so the same file can be picked again.
            event.target.value = "";
            delete event.target.dataset.insertAfter;
            if (!file || !afterId) return;
            void imageBlockFromFile(file).then((block) =>
              useWorksheetStore.getState().insertBlockAfter(afterId, block),
            );
          }}
        />
      )}

      {/* The structural second row — table tools for the active cell, figure tools
          for a selected picture (§ ContextBar). Gated on `onFormat` like the format
          bar: both are editing chrome, and a read-only host passes neither. */}
      {onFormat && (
        <ContextDock
          containerRef={containerRef}
          worksheet={worksheet}
          figureBlockId={selectedBlockId}
          onOpenBlock={onOpenBlock}
          belowFormatBar={Boolean(cellRange || (selectedElement && formatBar))}
        />
      )}
    </div>
  );
}
