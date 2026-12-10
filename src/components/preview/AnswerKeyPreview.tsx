"use client";

import { keySheetWatermarks, watermarkOf, type SheetItems } from "@/model/watermark";
import { WatermarkLayer } from "./WatermarkLayer";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { resolveAnswerKeyLayout } from "@/model/answerKeyLayout";
import { cssFontFamilies } from "@/model/fonts";
import { documentBlockIds, targetQuestionId } from "@/model/edits";
import { fractionAt } from "@/model/fraction";
import {
  BAND_ROW_TWIPS,
  bandsOverflow,
  createPageNumberField,
  headerFooterOffsets,
  pageDimensions,
  pageSetupOf,
  twipsToMm,
} from "@/model/page";
import type { BiText, HeaderFooter, LanguageMode, Worksheet } from "@/model/types";
import { answerKeyRunningHead, answerKeyTitleOverride, answerKeyView } from "@/render/answerKey";
import type { EditTarget, RenderNode, TableNode } from "@/render/ir";
import { IconButton } from "@/components/ui";
import { MinusIcon, PlusIcon } from "@/components/ui/icons";
import { useMessages } from "@/i18n/language";
import { placementKey, type KeyPageStart } from "./pagination";
import { sheetStackMargin } from "./sheetStack";
import {
  HeaderFooterBand,
  isBlankAreaClick,
  MM_TO_PX,
  NodeView,
  sameTarget,
  usePagination,
  type EditContext,
  type FlowBlock,
} from "./Preview";
import { PREVIEW_MESSAGES } from "./messages";
import { enterBreaksLine, fieldEnter, fieldJoin } from "./fieldEnter";
import { useEditorClick } from "./editorClick";
import { ANSWER_KEY_PREVIEW_MESSAGES } from "./AnswerKeyPreview.messages";
import { answerColourStyle } from "@/model/answerColour";
import { useWorksheetStore } from "@/store/worksheetStore";
import { PageFormatBars, useCellRange, useFractionDialog, usePageSelectionKeys, type PageFormatHandlers } from "./PageFormatBars";
import type { TextSelection } from "./InlineEditable";
import { useFieldReveal } from "./fieldReveal";
import { fitScale as fitToColumn } from "@/components/editor/columns";

/**
 * The Marking scheme view: the answer key (`render/answerKey.ts`) on real sheets.
 *
 * The very nodes the `.docx` key is built from, packed by the paper's own measure-then-
 * pack paginator onto the paper's page setup and fonts, under the key's page rules: no
 * header, bands or cover, a centred page number in the footer. Inside `#print-root`, so
 * the PDF path prints it as it prints the paper.
 *
 * The flow is cut where Word may break it: after every node that does not keep with the
 * next (`keepNext`), so a sheet ends where the `.docx` page does. Text carrying an edit
 * target is typed in place through the store's normal edit path (one source of truth with
 * the Teacher version); a click on a question's entry selects that question for the
 * sidebar. No paper chrome: nothing is added, dragged or reordered here.
 */

/** The key's footer: the page number, centred, unruled — what `buildAnswerKeyParts` writes. */
const KEY_FOOTER: HeaderFooter = {
  enabled: true,
  bands: [
    {
      id: "answer-key-footer",
      zones: { left: [], center: [{ ...createPageNumberField(), id: "answer-key-page" }], right: [] },
    },
  ],
  rule: false,
  showOnFirstPage: true,
};

/** Runs of items kept together: each ends at one that does not keep with the next. */
function runsOf(keeps: boolean[]): Array<{ from: number; to: number }> {
  const runs: Array<{ from: number; to: number }> = [];
  let from = 0;
  keeps.forEach((keep, index) => {
    if (!keep || index === keeps.length - 1) {
      runs.push({ from, to: index });
      from = index + 1;
    }
  });
  return runs;
}

/** Runs of nodes Word keeps together: each ends at a node that does not keep with the next. */
export function keepTogetherRuns(nodes: RenderNode[]): Array<{ from: number; to: number }> {
  return runsOf(nodes.map((node) => Boolean("keepNext" in node && node.keepNext)));
}

/**
 * What the key is packed by: a node, or one row of a table that may break between rows
 * (`TableNode.rowKeepNext`), which Word lays out row by row. A row keeps with the next
 * where the IR says so; heading rows always keep with the first row under them.
 */
export interface KeyUnit {
  index: number;
  row?: number;
  keepNext: boolean;
}

export function keyUnits(nodes: RenderNode[]): KeyUnit[] {
  return nodes.flatMap((node, index): KeyUnit[] => {
    if (node.kind !== "table" || !node.rowKeepNext) {
      return [{ index, keepNext: Boolean("keepNext" in node && node.keepNext) }];
    }
    const last = node.rows.length - 1;
    return node.rows.map((_, row) => ({
      index,
      row,
      keepNext:
        row < (node.headerRows ?? 0) ||
        Boolean(node.rowKeepNext?.[row]) ||
        (row === last && Boolean(node.keepNext)),
    }));
  });
}

/**
 * One run's nodes as the sheet draws them: whole nodes, and each table cut to the rows
 * the run holds. A run opening in the middle of a table `joins` the piece above (its top
 * rule is that piece's bottom one); `lead` is how it draws when it opens a sheet instead:
 * its top ruled and the table's heading rows back on top (Word's `w:tblHeader`). `head` is
 * those heading rows alone, measured for the paginator (`PackItem.leadKey`).
 */
export function runNodes(
  nodes: RenderNode[],
  units: KeyUnit[],
): { nodes: RenderNode[]; continues: boolean[]; joins?: true; lead?: RenderNode[]; head?: RenderNode } {
  const out: RenderNode[] = [];
  const continues: boolean[] = [];
  /** A table cut to rows `rows` (indices into its own), not repeating its heading itself. */
  const cut = (table: TableNode, rows: number[]): TableNode => ({
    ...table,
    rows: rows.map((row) => table.rows[row]),
    rowHeights: rows.map((row) => table.rowHeights[row]),
    rowKeepNext: rows.map((row) => Boolean(table.rowKeepNext?.[row])),
    headerRows: undefined,
  });
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

  for (let at = 0; at < units.length; ) {
    const unit = units[at];
    const node = nodes[unit.index];
    at += 1;
    if (unit.row === undefined || node.kind !== "table") {
      out.push(node);
      continues.push(false);
      continue;
    }
    let to = unit.row;
    while (at < units.length && units[at].index === unit.index) to = units[at++].row!;
    out.push(cut(node, range(unit.row, to)));
    continues.push(to < node.rows.length - 1);
  }

  // A run opening in the middle of a table joins the piece above it (no rule of its own on
  // top, or the two rules would stack); opening a sheet, it puts its heading back on top.
  const [first] = units;
  const table = first ? nodes[first.index] : undefined;
  if (table?.kind !== "table" || first.row === undefined || first.row === 0) {
    return { nodes: out, continues };
  }
  const heading = table.headerRows ?? 0;
  if (heading === 0) return { nodes: out, continues, joins: true, lead: out };
  const shown = out[0] as TableNode;
  const headRows = range(0, heading - 1);
  return {
    nodes: out,
    continues,
    joins: true,
    head: cut(table, headRows),
    lead: [
      {
        ...shown,
        rows: [...headRows.map((row) => table.rows[row]), ...shown.rows],
        rowHeights: [...headRows.map((row) => table.rowHeights[row]), ...shown.rowHeights],
        rowKeepNext: [...headRows.map(() => true), ...(shown.rowKeepNext ?? [])],
      },
      ...out.slice(1),
    ],
  };
}

/** The selected question's runs: the page's selection tint, literal hex as on all paper. */
const SELECTED_RUN = "bg-[#0d77c9]/[0.06]";

/** The same tint on the selected question's MC cells, which share one table with the rest. */
export const selectedCellRule = (questionId: string) =>
  `#print-root[data-answer-key] td[data-question-id=${JSON.stringify(questionId)}]{background-color:rgb(13 119 201 / 0.1)}`;

/**
 * Text can carry an edit target here, and so can the cells of the key's own tables;
 * other tables and figures render without page chrome.
 */
const editable = (node: RenderNode) =>
  node.kind === "text" ||
  node.kind === "columns" ||
  (node.kind === "table" && node.rows.some((row) => row.some((cell) => cell.edit || cell.segments)));

/**
 * A node that *is* one of the document's blocks — an answer's table or picture, a mark
 * point's diagram — takes the page's block handles here as on the paper (k-0638): resize,
 * the table's rows, columns and edges, its tool row. The key's own layout tables (a Marks
 * column, the Detailed table) are no block, so they keep their typing alone.
 */
const documentBlockOf = (node: RenderNode, ids: ReadonlySet<string>) =>
  (node.kind === "table" || node.kind === "image" || node.kind === "diagram" || node.kind === "figureRow") &&
  ids.has(node.blockId);

/** The page tools a key typed on takes from `EditorApp`, the paper's own (k-0638). */
export interface KeyEditingTools extends PageFormatHandlers {
  onResizeBlock?: (blockId: string, widthPx: number) => void;
  onResizeTableColumn?: (blockId: string, index: number, delta: number, columnCount: number) => void;
  onResizeTableEdge?: (blockId: string, side: "left" | "right", delta: number) => void;
  onResizeTableRow?: (blockId: string, index: number, twips: number) => void;
  onInsertTableRow?: (blockId: string, index: number) => void;
  onRemoveTableRow?: (blockId: string, index: number) => void;
  onInsertTableColumn?: (blockId: string, index: number) => void;
  onRemoveTableColumn?: (blockId: string, index: number) => void;
}

const KeyRun = memo(
  function KeyRun({
    nodes,
    continues,
    joins,
    owner,
    language,
    ctx,
    blockCtx,
    blockIds,
    selected,
    onSelect,
  }: {
    nodes: RenderNode[];
    /** Per node: a table piece whose rows go on in a later run. */
    continues?: boolean[];
    /** The first node is a table piece joining the piece above it. */
    joins?: boolean;
    owner?: string;
    language: LanguageMode;
    ctx?: EditContext;
    /** `ctx` with the block handles, for the nodes that are document blocks (`documentBlockOf`). */
    blockCtx?: EditContext;
    blockIds: ReadonlySet<string>;
    /** Flattened selection state the ctx reads at render time (see `ItemBody`). */
    ctxStamp: string;
    selected: boolean;
    onSelect: (questionId: string) => void;
  }) {
    const body = nodes.map((node, index) => (
      <NodeView
        key={index}
        node={node}
        language={language}
        ctx={documentBlockOf(node, blockIds) ? blockCtx : editable(node) ? ctx : undefined}
        tableContinues={continues?.[index]}
        tableJoinsAbove={index === 0 && joins}
      />
    ));
    if (!owner) {
      // A table of many questions (the MC grid): each cell names its own.
      return (
        <div
          onClick={(event) => {
            const cell = (event.target as Element).closest?.("td[data-question-id]");
            const id = cell?.getAttribute("data-question-id");
            if (id) onSelect(id);
          }}
        >
          {body}
        </div>
      );
    }
    return (
      <div
        data-question-id={owner}
        aria-current={selected}
        onClick={() => onSelect(owner)}
        // A question's entry spans several runs, so the selection is the wash alone: a
        // ring per run would cut one entry into boxes. Reserves no space (see `ItemBody`).
        className={`relative cursor-pointer transition-[background-color] duration-150 ease-out-soft ${
          selected ? SELECTED_RUN : ""
        }`}
      >
        {body}
      </div>
    );
  },
  (prev, next) =>
    prev.nodes === next.nodes &&
    prev.continues === next.continues &&
    prev.joins === next.joins &&
    prev.owner === next.owner &&
    prev.language === next.language &&
    prev.selected === next.selected &&
    prev.ctxStamp === next.ctxStamp &&
    prev.blockIds === next.blockIds &&
    (prev.ctx === undefined) === (next.ctx === undefined) &&
    (prev.blockCtx === undefined) === (next.blockCtx === undefined),
);

export function AnswerKeyPreview({
  worksheet,
  language,
  selectedQuestionId,
  onSelectQuestion,
  onEdit,
  title,
  runningHead: sharedHead,
  measureOnly,
  onPageStarts,
  paperSheets,
  part,
  tools,
}: {
  worksheet: Worksheet;
  language: LanguageMode;
  /** The key's title, when it is one part of a combined key (`answerKeyPartTitle`). */
  title?: BiText;
  /** The Marks head every sheet carries, when a combined key's part shares it. */
  runningHead?: string;
  /** A hidden copy that only paginates (`measurePageStarts`): no `#print-root`, no zoom. */
  measureOnly?: boolean;
  /**
   * One part of the whole set's key on screen (`SetKeyPreview`, k-0299 step C): no
   * `#print-root`, zoom or fit of its own (the set's stack has them), its pages numbered on
   * from the parts before it, as the combined `.docx` numbers them; `onSheets` says how many.
   */
  part?: { firstPage: number; pageCount?: number; onSheets: (count: number) => void };
  /**
   * Where each sheet after the first begins, once measured (§ `joinWithPageBreaks`), and
   * where each sheet carrying the watermark begins (§ `keySheetWatermarks`).
   */
  onPageStarts?: (starts: KeyPageStart[], watermarkHeads?: KeyPageStart[]) => void;
  /**
   * The paper's sheets, as its preview packs them: the key's pages take the watermark state
   * each question has on the paper (§ `keySheetWatermarks`). Absent, each question takes the
   * choice stored under its own id, else the paper's switch.
   */
  paperSheets?: readonly SheetItems[];
  selectedQuestionId?: string;
  /** Select a question for the sidebar, or clear the selection. */
  onSelectQuestion?: (questionId?: string) => void;
  /** Commit an in-place edit. Omit to render read-only (print preview, a newer file). */
  onEdit?: (target: EditTarget, next: BiText) => void;
  /**
   * The paper's page tools (k-0638): its format bar, fraction, table tools and block
   * handles, so an answer is edited here exactly as on the paper. Read with `onEdit`.
   */
  tools?: KeyEditingTools;
}) {
  const km = useMessages(ANSWER_KEY_PREVIEW_MESSAGES);
  const containerRef = useRef<HTMLDivElement>(null);

  // The key and its keep-together runs, rebuilt only when the document or language does.
  // The key's own lines (title, subtitle) take their edit targets here, on the page's
  // copy only: the export's nodes stay exactly as `renderAnswerKey` gives them.
  // Typed on, the key also draws an empty mark point, so the one Enter made takes the caret:
  // in the layouts that print a scheme a line per point (`renderMarkScheme`).
  const typing = Boolean(onEdit) && !measureOnly;
  const lqLayout = resolveAnswerKeyLayout(worksheet.answerKeyLayout).lqLayout;
  const pointsAreLines = lqLayout === "compact" || lqLayout === "marksColumn";
  const { nodes, runs, empty, runningHead } = useMemo(() => {
    const view = answerKeyView(worksheet, language, { ...(title ? { title } : {}), ...(typing ? { editing: true } : {}) });
    const shown = view.nodes.map((node, index) => {
      const field = view.fields.find((entry) => entry.index === index);
      return field && node.kind === "text" ? { ...node, edit: field.edit } : node;
    });
    // Packed by unit, so a table that may break between rows does (`keyUnits`).
    const units = keyUnits(shown);
    return {
      nodes: shown,
      empty: view.owners.every((owner) => owner === undefined),
      runningHead: sharedHead ?? answerKeyRunningHead(view.nodes, language),
      runs: runsOf(units.map((unit) => unit.keepNext)).map(({ from, to }) => {
        const held = units.slice(from, to + 1);
        const first = held[0];
        return {
          key: `key-${first.index}${first.row !== undefined ? `r${first.row}` : ""}`,
          start: { node: first.index, ...(first.row !== undefined ? { row: first.row } : {}) } as KeyPageStart,
          // One measured heading per table, however many runs repeat it.
          headKey: `head-${first.index}`,
          ...runNodes(shown, held),
          owner: held.map((unit) => view.owners[unit.index]).find((owner) => owner !== undefined),
        };
      }),
    };
  }, [worksheet, language, title, sharedHead, typing]);

  const [selectedElement, setSelectedElement] = useState<
    { target: EditTarget; side: "en" | "zh" } | undefined
  >();
  // A panel row's address to an answer line drawn only while engaged (u-mezw).
  const revealedTarget = useFieldReveal(Boolean(onEdit) && !measureOnly, containerRef, selectedElement);
  // The page's selection state, as the paper keeps it (§ `Preview`): the characters selected
  // in the open field, a bar click in flight, the fraction dialog, the selected figure.
  const [textSelection, setTextSelection] = useState<TextSelection | undefined>();
  const [formatting, setFormatting] = useState(false);
  const fraction = useFractionDialog();
  const [selectedBlockId, setSelectedBlockId] = useState<string | undefined>();
  const activeCell = useWorksheetStore((s) => s.activeCell);
  const setActiveCell = useWorksheetStore((s) => s.setActiveCell);
  const cellSelection = useWorksheetStore((s) => s.cellSelection);
  const setCellSelection = useWorksheetStore((s) => s.setCellSelection);
  const { cellRange, formatCellRange } = useCellRange(worksheet);
  const blockIds = useMemo(() => documentBlockIds(worksheet), [worksheet]);
  const editingTools = onEdit && !measureOnly && !part ? tools : undefined;

  const selectOwner = (target: EditTarget) => {
    const owner = targetQuestionId(worksheet, target);
    if (owner) onSelectQuestion?.(owner);
  };

  // A typed title keeps following the document's title on the sides left as derived.
  const write = (target: EditTarget, next: BiText) =>
    onEdit?.(target, target.kind === "answerKeyTitle" ? answerKeyTitleOverride(worksheet, next) : next);
  const ctx: EditContext | undefined = onEdit
    ? {
        onEdit: (target, next) => {
          write(target, next);
          setSelectedElement(undefined);
        },
        onEditKeepingSelection: write,
        onSelectElement: (target, side) => {
          setSelectedElement({ target, side });
          setSelectedBlockId(undefined);
          selectOwner(target);
        },
        // Enter and Backspace as on the paper (k-0200, § `fieldEnter`). Where the layout
        // draws the points its own way (Suggested answers' bullets, the Detailed table) an
        // empty point has no line to type in, so Enter in a point is a new line in it there.
        onFieldEnter: fieldEnter,
        onFieldJoin: (target, side, direction) =>
          target.kind === "schemePoint" && !pointsAreLines ? undefined : fieldJoin(target, side, direction),
        enterBreaksLine: (target) => (target.kind === "schemePoint" ? !pointsAreLines : enterBreaksLine(target)),
        onClearSelection: () => setSelectedElement(undefined),
        isSelected: (target, side) =>
          selectedElement?.side === side && sameTarget(selectedElement.target, target),
        revealedTarget,
        ...(editingTools
          ? {
              textSelection,
              onTextSelectionChange: setTextSelection,
              onOpenFraction: editingTools.onInsertRuns
                ? (target: EditTarget, side: "en" | "zh", range: { start: number; end: number }) => {
                    const found = fractionAt(editingTools.textOf?.(target)?.[side], range.start);
                    if (!found) return;
                    fraction.open({ target, side, start: found.start, end: found.end, initial: { num: found.num, den: found.den } });
                  }
                : undefined,
              keepEditing: formatting || fraction.edit !== undefined,
            }
          : {}),
      }
    : undefined;
  const ctxStamp = [
    selectedElement ? `${JSON.stringify(selectedElement.target)}|${selectedElement.side}` : "",
    formatting ? "1" : "0",
    activeCell ? JSON.stringify(activeCell) : "",
    cellSelection ? JSON.stringify(cellSelection) : "",
    selectedBlockId ?? "",
    // An answer line asked for by a panel row is drawn while it waits (u-mezw).
    revealedTarget ?? "",
  ].join("·");
  const select = (questionId: string) => onSelectQuestion?.(questionId);

  // Page geometry from the model the exporter reads; the footer is one page-number row.
  const setup = pageSetupOf(worksheet);
  const dimensions = pageDimensions(setup);
  const pageWidthMm = twipsToMm(dimensions.width);
  const pageHeightMm = twipsToMm(dimensions.height);
  // A Marks column's running head is a one-row header, as `buildAnswerKeyParts` writes it.
  const headHeight = runningHead ? BAND_ROW_TWIPS : 0;
  const offsets = headerFooterOffsets(setup.margins, headHeight, BAND_ROW_TWIPS);
  const footerOffset = offsets.footer;
  const overflow = bandsOverflow(setup.margins, headHeight, BAND_ROW_TWIPS);
  const contentHeightPx = Math.floor(
    (pageHeightMm -
      twipsToMm(setup.margins.top + overflow.header) -
      twipsToMm(setup.margins.bottom + overflow.footer)) *
      MM_TO_PX,
  );
  const fontFamily = `${cssFontFamilies(worksheet.fonts)}, serif`;
  const fontSize = worksheet.baseFontSize !== undefined ? { fontSize: `${worksheet.baseFontSize}pt` } : {};

  // Fit the true-size sheet to the column, times the reader's zoom (as the paper does).
  const [fitScale, setFitScale] = useState(1);
  const [zoom, setZoom] = useState(1);
  const scale = fitScale * zoom;

  // The printable text column in page pixels: the widest a figure may be dragged.
  const contentWidthPx = Math.round(
    (pageWidthMm - twipsToMm(setup.margins.left) - twipsToMm(setup.margins.right)) * MM_TO_PX,
  );
  /*
   * The block handles, as the paper hands them out (§ `Preview` ctx): a cell selects the
   * question holding its table, a figure is selected to resize, open or delete it.
   */
  const blockCtx: EditContext | undefined =
    ctx && editingTools
      ? {
          ...ctx,
          activeCell,
          onActivateCell: (cell) => {
            setActiveCell(cell);
            if (cell) {
              setSelectedBlockId(undefined);
              selectOwner({ kind: "blockText", blockId: cell.blockId });
            }
          },
          cellSelection,
          onSelectCells: setCellSelection,
          tableColumns:
            editingTools.onResizeTableColumn && editingTools.onResizeTableEdge && editingTools.onResizeTableRow
              ? {
                  scale,
                  onResizeColumn: editingTools.onResizeTableColumn,
                  onResizeEdge: editingTools.onResizeTableEdge,
                  onResizeRow: editingTools.onResizeTableRow,
                }
              : undefined,
          tableGrid:
            editingTools.onInsertTableRow &&
            editingTools.onRemoveTableRow &&
            editingTools.onInsertTableColumn &&
            editingTools.onRemoveTableColumn
              ? {
                  scale,
                  onInsertRow: editingTools.onInsertTableRow,
                  onRemoveRow: editingTools.onRemoveTableRow,
                  onInsertColumn: editingTools.onInsertTableColumn,
                  onRemoveColumn: editingTools.onRemoveTableColumn,
                }
              : undefined,
          resize: editingTools.onResizeBlock
            ? {
                scale,
                maxWidthPx: contentWidthPx,
                selectedBlockId,
                onSelectBlock: (blockId) => {
                  setSelectedBlockId(blockId);
                  setSelectedElement(undefined);
                  setActiveCell(undefined);
                  selectOwner({ kind: "blockText", blockId });
                },
                onOpenBlock: editingTools.onOpenBlock,
                onResizeBlock: editingTools.onResizeBlock,
              }
            : undefined,
        }
      : undefined;

  // Delete / Backspace and Escape on the selected text or figure, as on the paper.
  usePageSelectionKeys({
    selectedElement: editingTools ? selectedElement : undefined,
    clearElement: () => setSelectedElement(undefined),
    selectedBlockId: editingTools ? selectedBlockId : undefined,
    clearBlock: () => setSelectedBlockId(undefined),
    onDelete: editingTools?.onDelete,
  });

  const keyRun = (run: (typeof runs)[number], nodes: RenderNode[], joins?: boolean) => (
    <KeyRun
      nodes={nodes}
      continues={run.continues}
      joins={joins}
      owner={run.owner}
      language={language}
      ctx={ctx}
      blockCtx={blockCtx}
      blockIds={blockIds}
      ctxStamp={ctxStamp}
      selected={run.owner !== undefined && run.owner === selectedQuestionId}
      onSelect={select}
    />
  );
  const blocks: FlowBlock[] = runs.map((run) => ({
    key: run.key,
    node: keyRun(run, run.nodes, run.joins),
    // Opening a sheet mid-table, the run closes its top and draws the heading again.
    ...(run.lead ? { lead: keyRun(run, run.lead) } : {}),
    ...(run.head ? { leadKey: run.headKey } : {}),
  }));
  /** Each repeated heading alone, measured so the packer can charge it (`leadKey`). */
  const heads = [
    ...new Map(
      runs.flatMap((run) =>
        run.head
          ? [[run.headKey, { key: run.headKey, node: <NodeView node={run.head} language={language} tableContinues /> }] as const]
          : [],
      ),
    ).values(),
  ];

  const { pages, fragments, probeRef, heights, isFresh } = usePagination(blocks, contentHeightPx, [
    nodes,
    language,
    contentHeightPx,
  ]);

  // Where the sheets begin, for the `.docx`'s page breaks, from a settled measurement only.
  const startOf = new Map(runs.map((run) => [run.key, run.start]));
  const starts = pages.slice(1).flatMap((page) => {
    const start = page[0] && startOf.get(page[0].key);
    return start ? [start] : [];
  });
  const startsReady = blocks.every((block) => heights.has(block.key)) && isFresh();

  // The paper's watermark, on the key's sheets as on the paper's (k-0242, user u-hggh).
  const watermark = watermarkOf(worksheet);
  const ownerOf = new Map(runs.map((run) => [run.key, run.owner]));
  const keyMarks = keySheetWatermarks(
    watermark,
    pages.map((page) => page.map((block) => ownerOf.get(block.key))),
    paperSheets,
  );
  // A sheet that opens part-way through a table is Word's to break: no unit to anchor in.
  const watermarkHeads = pages.flatMap((page, index) => {
    const start = keyMarks[index] && page[0] ? startOf.get(page[0].key) : undefined;
    return start && !start.row ? [start] : [];
  });
  const startsKey = [...starts, { node: -1 }, ...watermarkHeads]
    .map((start) => `${start.node}r${start.row ?? ""}`)
    .join("|");
  useEffect(() => {
    if (startsReady) onPageStarts?.(starts, watermarkHeads);
    // Keyed on the flattened starts: `starts` is a fresh array every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startsKey, startsReady, onPageStarts]);

  const onSheets = part?.onSheets;
  useEffect(() => {
    onSheets?.(pages.length);
  }, [onSheets, pages.length]);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const fit = () => {
      const available = element.clientWidth;
      const pageWidth = pageWidthMm * MM_TO_PX;
      setFitScale(fitToColumn(available, pageWidth));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [pageWidthMm]);

  /** A click that is the open text editor's own, e.g. a drag-select released past it (k-0484). */
  const editorClick = useEditorClick();
  // A question chosen in the sidebar scrolls its entry into view; a click here does not.
  const selfSelected = useRef(false);
  useEffect(() => {
    if (!selectedQuestionId) return;
    if (selfSelected.current) {
      selfSelected.current = false;
      return;
    }
    containerRef.current
      ?.querySelector(`#print-root [data-question-id="${CSS.escape(selectedQuestionId)}"]`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [selectedQuestionId]);

  const pageStyle: React.CSSProperties = {
    width: `${pageWidthMm}mm`,
    height: `${pageHeightMm}mm`,
    paddingTop: `${twipsToMm(setup.margins.top + overflow.header)}mm`,
    paddingRight: `${twipsToMm(setup.margins.right)}mm`,
    paddingBottom: `${twipsToMm(setup.margins.bottom + overflow.footer)}mm`,
    paddingLeft: `${twipsToMm(setup.margins.left)}mm`,
    fontFamily,
    ...fontSize,
    ...answerColourStyle(worksheet),
  };

  return (
    <div
      ref={containerRef}
      className="flow-root w-full"
      onClickCapture={(event) => {
        if ((event.target as Element).closest?.("[data-question-id]")) selfSelected.current = true;
      }}
    >
      {!measureOnly && !part && <SheetZoom zoom={zoom} scale={scale} onZoom={setZoom} />}

      {selectedQuestionId && <style>{selectedCellRule(selectedQuestionId)}</style>}
      <div
        id={measureOnly || part ? undefined : "print-root"}
        data-answer-key={part ? undefined : ""}
        data-key-part={part ? worksheet.id : undefined}
        aria-label={part ? undefined : km.sheets}
        className="flex flex-col items-center gap-6"
        style={
          part
            ? { width: `${pageWidthMm}mm` }
            : {
                width: `${pageWidthMm}mm`,
                marginLeft: `calc(max(0px, (100% - ${scale * pageWidthMm}mm) / 2) - ${((1 - scale) * pageWidthMm) / 2}mm)`,
                transform: scale === 1 ? undefined : `scale(${scale})`,
                transformOrigin: "top center",
                marginBottom: sheetStackMargin(scale, pageHeightMm, pages.length),
              }
        }
      >
        {pages.map((pageBlocks, pageIndex) => (
          <div key={pageIndex} data-page-index={pageIndex} className="relative">
            <div
              className={`paper paper-shadow relative flex flex-col overflow-hidden rounded-[2px]${
                watermark && keyMarks[pageIndex] ? " isolate" : ""
              }`}
              data-tab-origin=""
              style={pageStyle}
              lang={language === "zh" ? "zh-HK" : "en"}
              onClick={(event) => {
                // A drag-select in an open point released on blank paper is the editor's (k-0484).
                if (editorClick(event) || !isBlankAreaClick(event.target)) return;
                setSelectedElement(undefined);
                setSelectedBlockId(undefined);
                if (editingTools) setActiveCell(undefined);
                onSelectQuestion?.(undefined);
              }}
            >
              {watermark && keyMarks[pageIndex] && <WatermarkLayer mark={watermark} setup={setup} />}
              <div className="min-h-0 flex-1">
                {pageBlocks.map((block, blockIndex) => {
                  const piece = fragments.get(placementKey(pageIndex, blockIndex));
                  return (
                    <div
                      key={piece ? `${block.key}#${piece.from}` : block.key}
                      className={blockIndex === 0 ? "leads-sheet" : undefined}
                    >
                      {piece && block.slice
                        ? block.slice(piece)
                        : blockIndex === 0 && block.lead
                          ? block.lead
                          : block.node}
                    </div>
                  );
                })}
                {empty && pageIndex === 0 && (
                  <p
                    data-print-hide
                    className="mt-6 rounded-lg border border-dashed border-[#ddd8d2] px-4 py-3 text-center font-sans text-[12px] text-[#8f8a86]"
                  >
                    {km.empty}
                  </p>
                )}
              </div>
              {runningHead && (
                <div
                  data-band-box="header"
                  className="text-right font-bold"
                  style={{
                    position: "absolute",
                    left: `${twipsToMm(setup.margins.left)}mm`,
                    right: `${twipsToMm(setup.margins.right)}mm`,
                    top: `${twipsToMm(offsets.header)}mm`,
                    whiteSpace: "nowrap",
                  }}
                >
                  {runningHead}
                </div>
              )}
              <div
                data-band-box="footer"
                style={{
                  position: "absolute",
                  left: `${twipsToMm(setup.margins.left)}mm`,
                  right: `${twipsToMm(setup.margins.right)}mm`,
                  bottom: `${twipsToMm(footerOffset)}mm`,
                }}
              >
                <HeaderFooterBand
                  value={KEY_FOOTER}
                  language={language}
                  edge="footer"
                  pageNumber={pageIndex + (part?.firstPage ?? 1)}
                  pageCount={part?.pageCount ?? pages.length}
                  totalMarks={0}
                />
              </div>
            </div>
            <span
              data-print-hide
              className="paper-page-number pointer-events-none absolute -bottom-5 right-0 text-[10px] font-medium tabular-nums text-ink-subtle"
            >
              {pageIndex + (part?.firstPage ?? 1)} / {part?.pageCount ?? pages.length}
            </span>
          </div>
        ))}
      </div>

      {editingTools && (
        <PageFormatBars
          containerRef={containerRef}
          worksheet={worksheet}
          selectedElement={selectedElement}
          onCloseElement={() => setSelectedElement(undefined)}
          textSelection={textSelection}
          setFormatting={setFormatting}
          fraction={fraction}
          cellRange={cellRange}
          formatCellRange={formatCellRange}
          figureBlockId={selectedBlockId}
          // The key edits no MC option or statement as a paragraph of its own.
          alignOnlyAlignable={() => false}
          {...editingTools}
        />
      )}

      {/* The measurement probe: the same runs at true content width, as the paper's.
          Zero-height and clipped, or it scrolls the window (and prints blank pages). */}
      <div
        aria-hidden
        data-print-hide
        // Typed tabs measure from the text column's edge (`tabLayout.ts`).
        data-tab-origin=""
        data-measure-probe
        className="paper pointer-events-none invisible absolute -z-10 h-0 overflow-hidden"
        style={{
          position: "absolute",
          top: 0,
          left: -99999,
          width: `calc(${pageWidthMm}mm - ${twipsToMm(setup.margins.left)}mm - ${twipsToMm(setup.margins.right)}mm)`,
          fontFamily,
          ...fontSize,
        }}
      >
        <div ref={probeRef}>
          {[...blocks, ...heads].map((block) => (
            <div key={block.key} data-block-key={block.key}>
              {block.node}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The key's zoom, bottom right: −, the scale (a click resets it), +. Shared with `SetKeyPreview`. */
export function SheetZoom({
  zoom,
  scale,
  onZoom,
}: {
  zoom: number;
  scale: number;
  onZoom: (update: (zoom: number) => number) => void;
}) {
  const m = useMessages(PREVIEW_MESSAGES);
  const setZoom = onZoom;
  return (
    <div className="pointer-events-none fixed bottom-4 right-[calc(var(--side-panel-w,400px)+16px)] z-30">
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
          onClick={() => setZoom(() => 1)}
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
    </div>
  );
}
