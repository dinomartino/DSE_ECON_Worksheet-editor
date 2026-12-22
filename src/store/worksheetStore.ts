'use client';

import { create } from 'zustand';
import {
  addField,
  createBand,
  HEADER_TITLE_LINE_SIZE,
  moveField,
  removeField,
  updateField,
  type ZoneName,
} from '@/model/bands';
import { clampAnswerGraphLines } from '@/model/answerGraph';
import {
  applyAnswerGraph,
  applyClearCells,
  applyDeleteTarget,
  applyEditTarget,
  applyFormatTarget,
  applyEmphasisWhole,
  applyInsertBlank,
  applyInsertRuns,
  applyInsertTab,
  applyTabPreset,
  applyRunFormatTarget,
  applyResizeBlock,
  insertBlockAfter,
  mapTableBlock,
  replaceBlockById,
} from '@/model/edits';
import {
  insertColumn,
  insertRow,
  removeColumn,
  removeRow,
  resizeColumn,
  resizeTableEdge,
  setRowHeight,
} from '@/model/table';
import { createWorksheet, newId } from '@/model/factories';
import { isOriginId, newOriginId, withOriginId } from '@/model/origin';
import { paperLanguage } from '@/settings/paperLanguage';
import { copyQuestion, freshIds } from '@/model/lineage';
import {
  applyOrder,
  clampAnswerLines,
  clampSpacerPt,
  createAnswerLinesElement,
  createAnswerSpaceElement,
  flowOf,
  insertQuestionAt,
  moveInFlow,
  moveRunInFlow,
  nudgeInFlow,
  sectionShortLabel,
  type FlowMove,
} from '@/model/flow';
import { applyBandFieldSide } from '@/model/bandSegments';
import { isNewerThanBuild } from '@/model/migrations';
import { withAnswerKeyLayout } from '@/model/answerKeyLayout';
import { withExamResults } from '@/model/examResults';
import type { ApplyReport, TranslationWrite } from '@/model/textSlots';
import { applyTranslationBatch } from '@/model/translationApply';
import { documentShape } from '@/model/documentShape';
import { appendBlockToHost, insertHostFor, newHostQuestionType } from '@/model/insertHost';
import { sectionSpans } from '@/model/sectionFit';
import {
  addCoverLine,
  createCoverPage,
  removeCoverLine,
  setCoverLineFormat,
  setCoverLineText,
  type CoverOptions,
  type CoverPage,
  type CoverRegion,
} from '@/model/cover';
import {
  defaultFooter,
  defaultHeader,
  headerFooterOf,
  type BandScope,
  type FirstPageMode,
} from '@/model/page';
import type {
  AnswerKeyLayout,
  ExamResults,
  Band,
  BandField,
  BandFieldSide,
  BiText,
  ContentBlock,
  HeaderFooter,
  LayoutElement,
  OutputMode,
  PageSetup,
  FlowItem,
  Question,
  RichText,
  RunFormatPatch,
  TextFormat,
  Worksheet,
} from '@/model/types';
import type { EditTarget, SchemeAddress } from '@/render/ir';
import type { TabPreset } from '@/model/tabStops';
import { listQuestionTypes } from '@/registry';
import { worksheetStore } from '@/storage';
import { applyAnswerWrites } from '@/answers/apply';
import type { AnswerApplyReport, AnswerWrite } from '@/answers/types';

/**
 * The document store. **Every mutation goes through `commit`** — a pure recipe plus an
 * undo push — so undo/redo needs no per-action knowledge. Actions are thin; the real
 * work lives in pure model functions (`model/edits`, `model/flow`, `model/bands`).
 */

/** How many steps of history to keep. Beyond this the oldest are dropped. */
const HISTORY_LIMIT = 100;

/**
 * Typing on one field is one undo step, not one per keystroke.
 *
 * A field commits on every input (§ `onFlush` in `InlineEditable`), so without this ⌘Z
 * took back a single character. A keystroke joins the run before it when it edits the
 * same target, nothing else has touched the document since (`after` is still the live
 * worksheet — any other commit, an undo or a load replaces it), and the pause is short.
 */
const TYPING_PAUSE_MS = 1000;
let typingRun: { key: string; at: number; after: Worksheet } | undefined;

/**
 * Commits made inside `edit` join the run `key`, as keystrokes in one field do: for an edit
 * that reaches the store through a chain of `onChange` props (the diagram canvas's nudges,
 * k-1007). No key: a plain call.
 */
let enclosingRun: string | undefined;
export function commitInRun(key: string | undefined, edit: () => void): void {
  const outer = enclosingRun;
  enclosingRun = key;
  try {
    edit();
  } finally {
    enclosingRun = outer;
  }
}

/** A read-only document without an origin id: the id its exports carry this session (k-0558). */
let sessionOrigin: { id: string; originId: string } | undefined;

interface WorksheetState {
  worksheet: Worksheet;
  mode: OutputMode;
  /**
   * Showing the sheets as they will print. Deliberately not part of `OutputMode`
   * (that is what the exporter reads); editor state, not persisted.
   */
  printPreview: boolean;
  /**
   * Which document the page shows: the paper, or its answer key (the Marking scheme
   * view, `render/answerKey.ts`). Editor state like `printPreview`, never stored and not
   * part of `OutputMode`: the view picks *which* IR the page renders, not how, so every
   * `version` rule (the student leak guards, the IR cache) is untouched by it.
   */
  documentView: DocumentView;
  /** Unsaved changes since the last `markSaved`. */
  dirty: boolean;
  /**
   * The document was saved by a newer build (`isNewerThanBuild`): shown, never changed
   * or written. Set by `replaceWorksheet`, never stored — the document has no say in it.
   * `commit`, undo/redo and `save` are inert, and the page stays in print preview.
   */
  readOnly: boolean;
  lastSavedAt?: string;
  /**
   * When a save the teacher asked for (⌘S, ⋯ → Save now) last landed, as `Date.now()`. The
   * save status shows the word "Saved" for a moment after it changes, the answer Word
   * users expect from ⌘S; autosave stays a quiet dot. Editor state, never stored.
   */
  savedByHandAt?: number;
  selectedQuestionId?: string;
  /**
   * The layout element selected on the page, mirrored from the preview's own local
   * selection (§ Preview `onLayoutSelectionChange`) so the sidebar can offer a panel
   * for the kinds that have one (the stimulus). Editor state, never persisted.
   */
  selectedElementId?: string;
  /**
   * A request from the sidebar to select a layout element **on the page** (the Content list's
   * page break row, k-0818 u-2169). The page owns its layout selection (`selectedElementId` is
   * only its mirror), so the sidebar asks rather than writes: the page selects the element,
   * scrolls to it and mirrors the selection back. `n` makes a second request for the same id
   * a new event. Editor state, never persisted.
   */
  elementSelectRequest?: { id: string; n: number };
  /**
   * The component selected on the page, as an `editTargetKey` — the finest of the
   * page's selections, mirrored so the sidebar can scroll its matching control into
   * view. A **key**, not the target: the sidebar only ever compares it with the keys
   * its own controls carry, and storing the object would invite a second address for
   * the same component.
   *
   * Mirrored one way, like `selectedElementId`: the page publishes, the sidebar reads.
   * Editor state, never persisted.
   */
  selectedTargetKey?: string;
  /** The page's multi-selection (marquee / modifier-click) as flow ids, mirrored one way
   *  for the AI door's scope. Undefined when empty. Editor state, never persisted. */
  selectedFlowIds?: readonly string[];
  /**
   * The flow id a new item lands after, or undefined to append. A **position**, not a
   * selection (two of the page's selections are preview-local and the rail cannot see
   * them). Selecting anything sets it; the gap affordance sets it without selecting.
   */
  insertAnchorId?: string;
  /**
   * A request from the page to open the add rail's insert menu. A counter, not a
   * boolean — two clicks on two gaps must both open it. The rail owns rendering it.
   */
  insertMenuRequest: number;
  /**
   * The table cell last clicked on the page. The sidebar's structural verbs need a
   * subject, and the teacher is in the cell *on the page*. Editor state, never
   * persisted.
   */
  activeCell?: { blockId: string; cellId: string };
  /**
   * A rectangular run of swept cells, stored as two corner **ids** (re-derived from
   * the live table so a structural edit cannot strand it). Editor state.
   */
  cellSelection?: { blockId: string; anchorId: string; focusId: string };
  /** The question currently being dragged on the page, if any. */
  dragQuestionId?: string;
  /**
   * A block the page should select when it next renders (a graph placed from the Graphs
   * screen, before the editor mounted). The preview takes it and clears it. Editor state.
   */
  blockSelectRequest?: string;
  /**
   * A text field (`editTargetKey`) the page should draw and open: a panel row's address
   * whose answer line is drawn only while engaged (u-mezw, `scrollPageTo`). The page takes
   * it and clears it. Editor state.
   */
  fieldRevealRequest?: string;
  past: Worksheet[];
  future: Worksheet[];

  // --- History ---------------------------------------------------------------
  /** `typing` names the field being typed in; consecutive keystrokes there share one undo. */
  commit: (recipe: (draft: Worksheet) => Worksheet, typing?: string) => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  /**
   * A batch of translation writes as one commit (one undo), each stale-guarded. Refused
   * when read-only or when `worksheetId` is no longer the open document.
   */
  applyTranslations: (writes: readonly TranslationWrite[], opts: { worksheetId: string }) => ApplyReport;

  // --- Document --------------------------------------------------------------
  /** Load a document. Resets history: a load is not an undoable edit. */
  replaceWorksheet: (worksheet: Worksheet) => void;
  updateWorksheet: (patch: Partial<Worksheet>) => void;
  /**
   * Change the answer key's layout (`model/answerKeyLayout.ts`) through one undoable
   * commit. `recipe` maps the stored deltas to the next; undefined removes the field.
   */
  updateAnswerKeyLayout: (
    recipe: (layout: AnswerKeyLayout | undefined) => AnswerKeyLayout | undefined,
  ) => void;
  /**
   * Replace the exam results (`model/examResults.ts`, k-0471) through one undoable commit;
   * empty or undefined removes the field.
   */
  updateExamResults: (results: ExamResults | undefined) => void;
  markSaved: () => void;
  /**
   * The open document with its origin id (k-0558), for an export to carry. One without
   * gets it now, outside history (every snapshot carries it), and is marked dirty so
   * autosave stores it: every later export of the document carries the same id. Read-only
   * (a newer build's file, never written): an id for this session only.
   */
  ensureOrigin: () => Worksheet;
  /**
   * What a save of `worksheet` writes (every editor save goes through it): the open
   * document, given its origin id first if it has none (k-0558), so its first save stores
   * one and the editor's copy is the value written. Opening a document never does this:
   * a load is not an edit. Any other value, or read-only, is returned as it is.
   */
  forSave: (worksheet: Worksheet) => Worksheet;
  /** Persist to storage now, rather than waiting for the autosave debounce. */
  save: () => Promise<void>;
  setMode: (patch: Partial<OutputMode>) => void;
  /** Show the paper or the Marking scheme view. A view change: no history, not dirty. */
  setDocumentView: (view: DocumentView) => void;
  setPrintPreview: (on: boolean) => void;
  select: (questionId?: string) => void;
  /** Mirror the page's layout-element selection; see `selectedElementId`. */
  selectElement: (elementId?: string) => void;
  /** Ask the page to select (and show) a layout element; see `elementSelectRequest`. */
  requestElementSelect: (elementId: string) => void;
  /** Mirror the page's component selection; see `selectedTargetKey`. */
  setSelectedTargetKey: (key?: string) => void;
  /** Mirror the page's multi-selection; see `selectedFlowIds`. */
  setSelectedFlowIds: (ids?: readonly string[]) => void;
  /** Point the add rail at a position: new items land after `flowId`. */
  setInsertAnchor: (flowId?: string) => void;
  /** Anchor at `flowId` and ask the rail to open its insert menu. */
  requestInsertMenu: (flowId?: string) => void;
  /** Report which table cell the page is in, so the sidebar can act on it. */
  setActiveCell: (cell?: { blockId: string; cellId: string }) => void;
  setCellSelection: (
    selection?: { blockId: string; anchorId: string; focusId: string },
  ) => void;
  setDragQuestionId: (questionId?: string) => void;
  /** Ask the page to select this block; see `blockSelectRequest`. */
  requestBlockSelection: (blockId?: string) => void;
  /** Ask the page to draw and open this field; see `fieldRevealRequest`. */
  requestFieldReveal: (targetKey?: string) => void;

  // --- Questions --------------------------------------------------------------
  /** Add a question, after `afterId` when given and at the end otherwise. */
  /** `build` makes the question instead of the type's blank one (the DRQ starter, k-0474). */
  addQuestion: (typeId: string, afterId?: string, build?: () => Question) => void;
  updateQuestion: (questionId: string, patch: Partial<Question>) => void;
  removeQuestion: (questionId: string) => void;
  duplicateQuestion: (questionId: string) => void;
  /** Nudge a question by `delta` places in the flow (a page break or heading is a place). */
  moveQuestion: (questionId: string, delta: number) => void;
  /** Drag-reorder: put `questionId` immediately before `targetId`. */
  reorderQuestion: (questionId: string, targetId: string) => void;

  // --- Layout elements and flow ----------------------------------------------
  addLayoutElement: (element: LayoutElement, afterId?: string) => void;
  updateLayoutElement: (elementId: string, patch: Partial<LayoutElement>) => void;
  removeLayoutElement: (elementId: string) => void;
  nudgeFlowItem: (id: string, direction: -1 | 1) => void;
  reorderFlowItem: (id: string, targetId: string, position?: 'before' | 'after') => void;
  /** Move a whole page's worth of items, as dragged in the page rail. */
  movePage: (sourceIds: string[], targetIds: string[], position: 'before' | 'after') => void;
  /**
   * Move a run to the very front of the document — the one position no anchor can
   * name (an emptied page 1 has no member to aim at).
   */
  moveToDocumentStart: (ids: string[]) => void;
  removeMany: (ids: string[]) => void;
  duplicateMany: (ids: string[]) => void;

  // --- In-place editing on the page ------------------------------------------
  applyEdit: (target: EditTarget, next: BiText) => void;
  deleteTarget: (target: EditTarget) => void;
  /** Empty a whole swept cell range in one commit, so one undo restores it. */
  clearCells: (blockId: string, cellIds: readonly string[]) => void;
  formatTarget: (target: EditTarget, patch: Partial<TextFormat>) => void;
  /**
   * Format one character range — the per-run path. Separate from `formatTarget`
   * (whole element); each is one commit, one undo entry.
   */
  formatRuns: (
    target: EditTarget,
    side: 'en' | 'zh',
    start: number,
    end: number,
    patch: RunFormatPatch,
  ) => void;
  /**
   * Insert a fill-in blank at the caret. Its own verb, not a `formatRuns` patch — it
   * changes the *text*.
   */
  insertBlank: (target: EditTarget, side: 'en' | 'zh', start: number, end: number) => void;
  /** Bold/italic/underline for a whole element; off also clears the runs' own (k-0479). */
  emphasisWhole: (target: EditTarget, key: 'bold' | 'italic' | 'underline', on: boolean) => void;
  /** Put runs (a stacked fraction) over a range of one side, keeping their marks (k-0479). */
  insertRuns: (target: EditTarget, side: 'en' | 'zh', start: number, end: number, runs: RichText) => void;
  insertTab: (target: EditTarget, side: 'en' | 'zh', start: number, end: number) => void;
  applyTabPreset: (target: EditTarget, preset: TabPreset, width: number) => void;
  resizeBlock: (blockId: string, widthPx: number) => void;
  /**
   * Extend a sizeable layout element — answer lines by count, a spacer by points.
   * One verb: the element's own kind decides which field holds its size.
   */
  resizeLayoutElement: (elementId: string, value: number) => void;
  /** Set a graph answer space's height in whole lines (clamped 6–40), one undo step. */
  resizeAnswerGraph: (owner: SchemeAddress, lines: number) => void;
  /** Remove a leaf's graph answer space. */
  removeAnswerGraph: (owner: SchemeAddress) => void;
  /**
   * Divide answer lines: `keep` rows stay, `overflow` becomes new element(s) after —
   * what a drag past the end of the page means. Chopped into `perPage`-sized pieces
   * (a remainder taller than a sheet would overflow its own page). One commit, one
   * undo entry; only ever called from a gesture, never from re-measurement.
   */
  splitLayoutRows: (
    elementId: string,
    keep: number,
    overflow: number,
    perPage: number,
  ) => void;
  /**
   * Write the paginator's resolved counts into every `fill` answer space. The one
   * deliberate bypass of `commit()` — the counts are derived, so they must not spend
   * undo entries. Marks dirty; returns the same state when nothing differs, which is
   * what stops the measure → resolve → re-measure loop.
   */
  resolveAnswerSpaceFills: (counts: ReadonlyMap<string, number>) => void;
  /**
   * Cut a leaf question's answer space to the lines its sheet can hold. Outside
   * history for the same reason as `resolveAnswerSpaceFills`.
   */
  trimQuestionAnswerSpace: (questionId: string, lines: number) => void;
  /**
   * Take in a change another tab or window saved to this document (`adoptNewerTags`):
   * `recipe` runs over the worksheet and every undo/redo snapshot, so neither an autosave
   * nor a later ⌘Z puts the older state back. Outside history and leaves `dirty` as it is:
   * the change is already saved, and an unsaved edit still saves with it. Inert read-only.
   */
  adoptSavedElsewhere: (recipe: (worksheet: Worksheet) => Worksheet) => void;
  /**
   * Take in another tab's save of this document whole (a ✦ Fill, a tag edit), when this
   * tab has nothing unsaved. History is dropped: an undo back to the older copy would
   * autosave over the newer one. Returns false, changing nothing, when this tab is
   * dirty, read-only, or holds another document; the caller then adopts only the tags.
   */
  adoptSavedDocument: (saved: Worksheet) => boolean;
  /** Replace one block by id — the route a page-opened editor commits through. */
  replaceBlock: (blockId: string, next: ContentBlock) => void;
  /** Insert a new block directly after an existing one — the page's insert route. */
  insertBlockAfter: (afterId: string, block: ContentBlock) => void;
  /**
   * Insert → Table / Picture: `block` at the end of the question or shared stimulus the rail
   * is pointed at, or in a new question placed where the rail says (`insertHostFor`). One undo
   * step either way; the host is selected.
   */
  insertBlockAtAnchor: (block: ContentBlock, afterId?: string) => void;
  /**
   * Move one table column boundary. Its own action so a drag handle need not resolve
   * the block and rebuild it at the call site.
   */
  resizeTableColumn: (
    blockId: string,
    index: number,
    delta: number,
    columnCount: number,
  ) => void;
  /** Move one of a table's outer edges, resizing it as a whole. */
  resizeTableEdge: (blockId: string, side: 'left' | 'right', delta: number) => void;
  /** Set a floor on one row's height, in twips. */
  setTableRowHeight: (blockId: string, index: number, twips: number | undefined) => void;
  /**
   * Structural table edits by position, for the page's affordances. Both surfaces end
   * at the pure functions in `model/table.ts`, so they cannot diverge.
   */
  insertTableRow: (blockId: string, index: number) => void;
  removeTableRow: (blockId: string, index: number) => void;
  insertTableColumn: (blockId: string, index: number) => void;
  removeTableColumn: (blockId: string, index: number) => void;

  // --- Page setup, masthead bands, header/footer ------------------------------
  setPageSetup: (patch: Partial<PageSetup>) => void;
  /**
   * The gap between two MC questions (any type but a long question) in blank lines, on any
   * paper shape; `undefined` returns to the shape's default (§ `Worksheet.examGapLines`):
   * the type's own number on a Paper 1, one line elsewhere.
   */
  setExamGapLines: (lines: number | undefined) => void;
  /**
   * The gap between two long questions in a row, in blank lines; `undefined` returns to the
   * default of one line (§ `Worksheet.longGapLines`). Separate from `setExamGapLines`, so
   * neither moves the other (k-0835).
   */
  setLongGapLines: (lines: number | undefined) => void;
  /** Put a mock-exam cover at the front of the document. One commit, one undo press. */
  applyCover: (options: CoverOptions) => void;
  /** Drop the cover page entirely. */
  removeCover: () => void;
  /** Patch the cover's non-line settings (columns, panel boxes, the diagonal rule). */
  updateCover: (patch: Partial<CoverPage>) => void;
  /** Rewrite one cover line, addressed by id — what an in-place page edit commits. */
  setCoverLineText: (lineId: string, text: BiText) => void;
  formatCoverLine: (lineId: string, patch: Partial<TextFormat>) => void;
  addCoverLine: (region: Exclude<CoverRegion, 'panel'>, afterId?: string) => void;
  removeCoverLine: (lineId: string) => void;
  setBands: (bands: Band[]) => void;
  addBand: (band?: Band) => void;
  /** Remove one masthead row, so a row added on the page can be taken back there. */
  removeBand: (bandId: string) => void;
  addBandField: (bandId: string, zone: ZoneName, field: BandField) => void;
  updateBandField: (fieldId: string, patch: Partial<BandField>) => void;
  /**
   * Write authored text into one side of a masthead field. Distinct from
   * `updateBandField`: the destination depends on the field's kind — see
   * `bandFieldSidePatch`.
   */
  setBandFieldText: (fieldId: string, side: BandFieldSide, text: BiText) => void;
  removeBandField: (fieldId: string) => void;
  moveBandField: (bandId: string, fieldId: string, zone: ZoneName, beforeId?: string) => void;

  setHeaderFooter: (which: 'header' | 'footer', patch: Partial<HeaderFooter>) => void;
  /** Header/footer rows — the same verbs the masthead uses; a header row *is* a `Band`. */
  addHeaderFooterBand: (which: 'header' | 'footer', band?: Band, scope?: BandScope) => void;
  removeHeaderFooterBand: (which: 'header' | 'footer', bandId: string) => void;
  addHeaderFooterField: (
    which: 'header' | 'footer',
    bandId: string,
    zone: ZoneName,
    field: BandField,
  ) => void;
  updateHeaderFooterField: (
    which: 'header' | 'footer',
    fieldId: string,
    patch: Partial<BandField>,
  ) => void;
  /** `setBandFieldText` for a header or footer. */
  setHeaderFooterFieldText: (
    which: 'header' | 'footer',
    fieldId: string,
    side: BandFieldSide,
    text: BiText,
  ) => void;
  removeHeaderFooterField: (which: 'header' | 'footer', fieldId: string) => void;
  moveHeaderFooterField: (
    which: 'header' | 'footer',
    bandId: string,
    fieldId: string,
    zone: ZoneName,
    beforeId?: string,
  ) => void;
  /** Replace a header/footer's rows wholesale — how a preset is applied. */
  setHeaderFooterBands: (which: 'header' | 'footer', bands: Band[], scope?: BandScope) => void;
  /**
   * Choose what page 1 does. One action for all three mutually exclusive states —
   * separate setters could leave a document both blank and carrying first-page rows.
   */
  setFirstPageMode: (which: 'header' | 'footer', mode: FirstPageMode) => void;
  /**
   * New questions (each built by its type's own `create`, then filled), optionally led by
   * one layout element, inserted together at the anchor as one commit — one undo.
   * Refused when read-only or when `worksheetId` is no longer the open document.
   */
  insertQuestionBatch: (
    items: readonly QuestionBuild[],
    opts: {
      worksheetId: string;
      lead?: LayoutElement;
      /** Land after this flow item rather than the insertion anchor. */
      afterId?: string;
      /** Run first, in the same commit (a paste taking its text back, k-0201). */
      prepare?: (draft: Worksheet) => Worksheet;
      /** Run last, in the same commit (the emptied question the paste went into goes). */
      finish?: (draft: Worksheet) => Worksheet;
    },
  ) => QuestionBatchReport;
  /**
   * Copies of questions from the bank (`copyQuestion`: fresh ids, lineage to `fromDocId`),
   * in order after `afterId` (default: the insertion anchor, as `addQuestion`). One commit,
   * one undo; the anchor moves to the last copy. Returns the new ids ([] when read-only).
   * `fromDocId` as a list gives each question its own source (a Fill across documents).
   * `at` (a gap of the resolved flow, as a 題庫 drag drops) places the first copy there
   * instead, and wins over `afterId`. `leads` (the Past paper bank, k-0443) puts a layout
   * element (a shared stimulus, already given fresh ids), or several in order (a topic
   * heading, then the stimulus: Arrange, k-0556), directly before a copy, in the same
   * commit; a lead whose question is left out (unknown type) is left out too.
   */
  insertQuestionCopies: (
    questions: readonly Question[],
    opts?: {
      fromDocId?: string | readonly (string | undefined)[];
      afterId?: string;
      at?: number;
      leads?: readonly (LayoutElement | readonly LayoutElement[] | undefined)[];
      /** Paper-level fields set in the same commit (the bank's `showQuestionSources`), so one ⌘Z takes both. */
      patch?: Partial<Worksheet>;
    },
  ) => string[];
  /**
   * The AI answer writer's fills (`src/answers/`): one commit, one undo; a leaf edited
   * since the plan is skipped, and only empty fields are written. Refused when read-only
   * or when another document is open.
   */
  applyAnswerFills: (writes: readonly AnswerWrite[], opts: { worksheetId: string }) => AnswerApplyReport;
}

/** One question to build: the type id, and what to fill into its fresh `create()`. */
/** `key`: what tells two builds of one outline question apart beyond the outline (an import check fix, k-0494). */
export interface QuestionBuild { typeId: string; fill: (fresh: Question) => Question; key?: string }
export type QuestionBatchReport =
  | { ok: true; questionIds: string[]; leadId?: string; committed: Worksheet }
  | { ok: false; refused: 'readOnly' | 'otherDocument' | 'nothing' };

export type { BandScope, FirstPageMode };

/** What the page shows (§ `documentView`): the question paper, or its answer key. */
export type DocumentView = 'paper' | 'answerKey';

/** Apply a patch to the question with this id. */
function mapQuestion(
  worksheet: Worksheet,
  questionId: string,
  patch: (question: Question) => Question,
): Worksheet {
  return {
    ...worksheet,
    questions: worksheet.questions.map((question) =>
      question.id === questionId ? patch(question) : question,
    ),
  };
}

/**
 * Hold a sizeable layout element to its floor — applied on the way into the document,
 * so both sizing surfaces share one floor.
 */
function clampLayoutElement(element: LayoutElement): LayoutElement {
  if (element.kind === 'answerLines' || element.kind === 'answerSpace') {
    return { ...element, lines: clampAnswerLines(element.lines) };
  }
  if (element.kind === 'spacer') {
    return { ...element, heightPt: clampSpacerPt(element.heightPt) };
  }
  return element;
}

/**
 * Drop an insertion anchor that no longer names anything — a dead anchor silently
 * appends while the rail's label claims a position. Runs in `commit` (the single
 * write path), so undo/redo and future removals are covered without knowing it.
 */
function livingAnchor(anchorId: string | undefined, next: Worksheet): string | undefined {
  if (!anchorId) return undefined;
  return flowOf(next).some((item) => item.id === anchorId) ? anchorId : undefined;
}

/**
 * How `insertIntoFlow` places an item beyond "after `afterId`".
 * - `routed`: `afterId` is only where a batch has reached, not a place the teacher chose,
 *   so a question whose section is made for another type still moves to its own.
 * - `typeId`: the type an unanchored stimulus is placed for (the questions it leads).
 */
interface Placement {
  routed?: boolean;
  typeId?: string;
}

/**
 * Place a new item in the flow, after `afterId` when given. An insert is a move and
 * must write **both** lists — `questions` owns question order, so a question
 * positioned only in `flow` prints last. `applyOrder` is the one rule for splitting
 * an ordered flow back into the two lists. An unanchored question lands via
 * `unanchoredGap`, not at the very end.
 */
function insertIntoFlow(
  worksheet: Worksheet,
  entry: FlowItem,
  afterId: string | undefined,
  patch: Partial<Worksheet>,
  placement: Placement = {},
): Worksheet {
  // The patch carries the new item into `questions` or `layout`; ordering below reads
  // that merged document, so the entry resolves to something that exists.
  const merged = { ...worksheet, ...patch } as Worksheet;
  const flow = flowOf(worksheet);
  const typeId =
    placement.typeId ??
    (entry.type === 'question' ? merged.questions.find((question) => question.id === entry.id)?.type : undefined);
  const at = afterId ? flow.findIndex((item) => item.id === afterId) : -1;
  const gap =
    at < 0
      ? unanchoredGap(merged, flow, entry, typeId)
      : placement.routed
        ? (fittingSectionGap(merged, flow, typeId, at + 1) ?? at + 1)
        : at + 1;
  flow.splice(gap, 0, entry);

  const ordered = applyOrder(merged, flow);
  return { ...merged, questions: ordered.questions, flow: ordered.flow };
}

/**
 * New questions placed in order after `afterId` (default: none, so each takes its type's own
 * section, as an unanchored insert does): the placement `insertQuestionBatch` commits without
 * a lead. Pure. The ✦ Write panel (k-0516) draws its AI drafts with it, so a draft shows
 * exactly where Accept will put it.
 */
export function placeQuestions(worksheet: Worksheet, questions: readonly Question[], afterId: string | undefined): Worksheet {
  let next = worksheet;
  let after = afterId;
  const routed = after === undefined;
  for (const question of questions) {
    next = insertIntoFlow(next, { type: 'question', id: question.id }, after, { questions: [...next.questions, question] }, { routed });
    after = question.id;
  }
  return next;
}

/**
 * The last flow gap a question may be dropped into: ahead of the trailing closing lines
 * on the exam papers (§ Nothing lands after "END OF PAPER"), the end otherwise.
 */
export function lastQuestionGap(worksheet: Worksheet): number {
  return appendIndexFor(worksheet, flowOf(worksheet), { type: 'question', id: '' });
}

/**
 * The section marker an unanchored question (of `typeId`, when known) would land in: the
 * section made for its type, the first section of a sectioned document with no questions
 * yet, else the last. For the destination labels ("in Section B"); undefined, so they say
 * "at the end", when it lands outside every section.
 */
export function unanchoredQuestionSection(worksheet: Worksheet, typeId?: string): string | undefined {
  const flow = flowOf(worksheet);
  const at = unanchoredGap(worksheet, flow, { type: 'question', id: '' }, typeId);
  const span = sectionSpans(worksheet, flow).find((here) => here.start < at && at <= here.end);
  return span ? flow[span.start].id : undefined;
}

/** That section's short name ("Section B", `sectionShortLabel`), or undefined (= the end). */
export function unanchoredQuestionSectionLabel(worksheet: Worksheet, typeId?: string): string | undefined {
  return sectionShortLabel(worksheet, unanchoredQuestionSection(worksheet, typeId));
}

/** Where an *unanchored* item joins the flow (§ Where things land). */
function unanchoredGap(worksheet: Worksheet, flow: FlowItem[], entry: FlowItem, typeId: string | undefined): number {
  const at = firstSectionGap(worksheet, flow, entry) ?? appendIndexFor(worksheet, flow, entry);
  return isQuestionContent(worksheet, entry) ? (fittingSectionGap(worksheet, flow, typeId, at) ?? at) : at;
}

/**
 * A question of `typeId` headed for gap `at` goes instead to the end of the section made
 * for its type, when `at` sits in a section made for another ("Section A: Multiple
 * Choice" for a structured question). The last such section, ahead of its closing line on
 * the exam papers. Undefined, so `at` stands, when `at`'s section fits the type or no type,
 * or no section fits it (`model/sectionFit.ts`).
 */
function fittingSectionGap(
  worksheet: Worksheet,
  flow: FlowItem[],
  typeId: string | undefined,
  at: number,
): number | undefined {
  if (!typeId) return undefined;
  const spans = sectionSpans(worksheet, flow);
  const here = spans.find((span) => span.start < at && at <= span.end);
  if (!here?.fits || here.fits === typeId) return undefined;
  const target = spans.filter((span) => span.fits === typeId).at(-1);
  if (!target) return undefined;
  const closes = closingLineTest(worksheet);
  let gap = target.end;
  while (closes && gap > target.start + 1 && closes(flow[gap - 1])) gap -= 1;
  return gap;
}

/**
 * Questions, and the one layout element that *is* question content: a stimulus
 * introduces the questions that follow it, so it lands where they would. Every other
 * layout element appended with no anchor genuinely means the end.
 */
function isQuestionContent(worksheet: Worksheet, entry: FlowItem): boolean {
  if (entry.type === 'question') return true;
  return (worksheet.layout ?? []).find((element) => element.id === entry.id)?.kind === 'stimulus';
}

/**
 * The exam papers' closing-line test, or undefined on any other shape. Only a *centred*
 * text element is a closing line; ranged-left elements (the lead-in, "Answer any ONE
 * question.") introduce what follows. Derived from shape and format, never a stored flag.
 */
function closingLineTest(worksheet: Worksheet): ((item: FlowItem) => boolean) | undefined {
  const shape = documentShape(worksheet);
  if (shape !== 'paper1' && shape !== 'lqMock') return undefined;
  const layout = new Map((worksheet.layout ?? []).map((element) => [element.id, element]));
  return (item) => {
    if (item.type !== 'layout') return false;
    const element = layout.get(item.id);
    return element?.kind === 'text' && element.format?.align === 'center';
  };
}

/**
 * A sectioned document's first question goes at the end of its **first** section, not
 * under its last heading (a new classroom worksheet's first question used to print below
 * "Section B" with Section A empty). Ahead of that section's closing line on the exam
 * papers ("END OF SECTION A"). Undefined, so the append rule applies, once the document
 * holds a question or when it has no section marker.
 */
function firstSectionGap(worksheet: Worksheet, flow: FlowItem[], entry: FlowItem): number | undefined {
  if (!isQuestionContent(worksheet, entry)) return undefined;
  if (flow.some((item) => item.type === 'question')) return undefined;
  const kinds = new Map((worksheet.layout ?? []).map((element) => [element.id, element.kind]));
  const isSection = (item: FlowItem) => item.type === 'layout' && kinds.get(item.id) === 'section';
  const first = flow.findIndex(isSection);
  if (first < 0) return undefined;
  const next = flow.findIndex((item, index) => index > first && isSection(item));
  let at = next < 0 ? flow.length : next;
  const closes = closingLineTest(worksheet);
  while (closes && at > first + 1 && closes(flow[at - 1])) at -= 1;
  return at;
}

/**
 * Where an unanchored question joins a document that has questions: ahead of the
 * trailing closing lines on the exam papers ("END OF PAPER"), not at the very end. The
 * walk stops at anything else, a section marker included, so a new question stays under
 * the last section.
 */
function appendIndexFor(worksheet: Worksheet, flow: FlowItem[], entry: FlowItem): number {
  if (!isQuestionContent(worksheet, entry)) return flow.length;
  const closes = closingLineTest(worksheet);
  let at = flow.length;
  while (closes && at > 0 && closes(flow[at - 1])) at -= 1;
  return at;
}

/** Apply a band mutator to whichever masthead band holds `fieldId`. */
function patchBandHolding(
  worksheet: Worksheet,
  fieldId: string,
  patch: (band: Band) => Band,
): Worksheet {
  return {
    ...worksheet,
    bands: (worksheet.bands ?? []).map((band) => {
      const zones = band.zones ?? { left: [], center: [], right: [] };
      const holds = (['left', 'center', 'right'] as const).some((zone) =>
        (zones[zone] ?? []).some((field) => field.id === fieldId),
      );
      return holds ? patch(band) : band;
    }),
  };
}

/**
 * The `updateField` patch writing `text` into one side of a field. Where the text
 * lives depends on the field's kind, so it is resolved here via `applyBandFieldSide`.
 * Returns an empty patch for a field that no longer exists (stale commit = no-op).
 */
function bandFieldSidePatch(
  band: Band,
  fieldId: string,
  side: BandFieldSide,
  text: BiText,
): Partial<BandField> {
  const zones = band.zones ?? { left: [], center: [], right: [] };
  for (const zone of ['left', 'center', 'right'] as const) {
    const field = (zones[zone] ?? []).find((entry) => entry.id === fieldId);
    if (!field) continue;
    // Diffed against the field so the patch carries only what changed — `updateField`
    // spreads it, and handing back the whole field would overwrite a concurrent format.
    const next = applyBandFieldSide(field, side, text) as Record<string, unknown>;
    const current = field as unknown as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(next), ...Object.keys(current)])) {
      if (next[key] !== current[key]) patch[key] = next[key];
    }
    return patch as Partial<BandField>;
  }
  return {};
}

/** Apply a band mutator inside a header or footer, addressed by band id. */
function patchHeaderFooterBand(
  worksheet: Worksheet,
  which: 'header' | 'footer',
  match: (band: Band) => boolean,
  patch: (band: Band) => Band,
): Worksheet {
  const current = headerFooterOf(
    worksheet[which],
    which === 'header' ? defaultHeader : defaultFooter,
  );

  // Both band lists are searched — a click on a page-1 row reports only ids, so
  // addressing only `bands` would silently drop first-page edits.
  const bands = current.bands.map((band) => (match(band) ? patch(band) : band));
  const firstBands = current.firstPage?.bands.map((band) => (match(band) ? patch(band) : band));

  return {
    ...worksheet,
    [which]: {
      ...current,
      bands,
      ...(current.firstPage && firstBands
        ? { firstPage: { ...current.firstPage, bands: firstBands } }
        : {}),
    },
  };
}

/** Does this band hold a field with this id? */
function bandHolds(band: Band, fieldId: string): boolean {
  const zones = band.zones ?? { left: [], center: [], right: [] };
  return (['left', 'center', 'right'] as const).some((zone) =>
    (zones[zone] ?? []).some((field) => field.id === fieldId),
  );
}

export const useWorksheetStore = create<WorksheetState>((set, get) => ({
  worksheet: createWorksheet(),
  // A document stores no language: the editor starts in the paper language setting.
  mode: { language: paperLanguage(), version: 'student' },
  printPreview: false,
  documentView: 'paper',
  dirty: false,
  readOnly: false,
  insertMenuRequest: 0,
  past: [],
  future: [],

  // --- History ---------------------------------------------------------------
  // The single write path. A recipe returning the worksheet unchanged commits
  // nothing, so a no-op drag costs no undo entry.
  commit: (recipe, run) =>
    set((state) => {
      const typing = run ?? enclosingRun;
      if (state.readOnly) return state;
      const next = recipe(state.worksheet);
      if (next === state.worksheet) return state;
      const now = Date.now();
      const continues =
        typing !== undefined &&
        typingRun?.key === typing &&
        typingRun.after === state.worksheet &&
        now - typingRun.at < TYPING_PAUSE_MS &&
        state.past.length > 0;
      // A recipe that rebuilt the document whole keeps its origin id (k-0558).
      const kept = next.originId || !state.worksheet.originId ? next : { ...next, originId: state.worksheet.originId };
      const worksheet = { ...kept, updatedAt: new Date(now).toISOString() };
      typingRun = typing === undefined ? undefined : { key: typing, at: now, after: worksheet };
      return {
        worksheet,
        past: continues ? state.past : [...state.past, state.worksheet].slice(-HISTORY_LIMIT),
        // A new edit invalidates the redo branch, the way every editor behaves.
        future: [],
        dirty: true,
        insertAnchorId: livingAnchor(state.insertAnchorId, next),
      };
    }),

  undo: () =>
    set((state) => {
      const previous = state.past.at(-1);
      if (!previous || state.readOnly) return state;
      return {
        worksheet: previous,
        past: state.past.slice(0, -1),
        future: [state.worksheet, ...state.future],
        dirty: true,
        // Undoing an insert removes the item the anchor just advanced onto.
        insertAnchorId: livingAnchor(state.insertAnchorId, previous),
      };
    }),

  redo: () =>
    set((state) => {
      const next = state.future[0];
      if (!next || state.readOnly) return state;
      return {
        worksheet: next,
        past: [...state.past, state.worksheet],
        future: state.future.slice(1),
        dirty: true,
        insertAnchorId: livingAnchor(state.insertAnchorId, next),
      };
    }),

  canUndo: () => get().past.length > 0,
  canRedo: () => get().future.length > 0,

  // One commit (one undo) for the whole batch; an all-stale batch commits nothing.
  applyTranslations: (writes, { worksheetId }) => {
    const state = get();
    if (state.readOnly) return { applied: 0, skipped: [], resized: 0, refused: 'readOnly' };
    if (state.worksheet.id !== worksheetId) return { applied: 0, skipped: [], resized: 0, refused: 'otherDocument' };
    let report: ApplyReport = { applied: 0, skipped: [], resized: 0 };
    state.commit((draft) => {
      const result = applyTranslationBatch(draft, writes);
      report = result.report;
      return result.worksheet;
    });
    return report;
  },

  // --- Document --------------------------------------------------------------
  replaceWorksheet: (worksheet) =>
    set((state) => ({
      worksheet,
      readOnly: isNewerThanBuild(worksheet),
      // Read-only shows the sheets as they print: the page's editing gestures are off.
      // Leaving it (the editable copy) returns to editing.
      printPreview: isNewerThanBuild(worksheet) || (!state.readOnly && state.printPreview),
      // A paper version belongs to the document being replaced; the next opens on A.
      mode: state.mode.variant === undefined ? state.mode : { ...state.mode, variant: undefined },
      past: [],
      future: [],
      dirty: false,
      selectedQuestionId: undefined,
      // Both name ids in the document being replaced, so they mean nothing here.
      selectedTargetKey: undefined,
      selectedFlowIds: undefined,
      insertAnchorId: undefined,
      blockSelectRequest: undefined,
      fieldRevealRequest: undefined,
    })),

  updateWorksheet: (patch) => get().commit((draft) => ({ ...draft, ...patch })),
  updateAnswerKeyLayout: (recipe) =>
    get().commit((draft) => {
      const next = recipe(draft.answerKeyLayout);
      // Unchanged → the same object, so commit records no history step.
      return JSON.stringify(next) === JSON.stringify(draft.answerKeyLayout)
        ? draft
        : withAnswerKeyLayout(draft, next);
    }),

  updateExamResults: (results) =>
    get().commit((draft) => {
      const next = withExamResults(draft, results);
      // Unchanged → the same object, so commit records no history step.
      return JSON.stringify(next.examResults) === JSON.stringify(draft.examResults) ? draft : next;
    }),

  markSaved: () => set({ dirty: false, lastSavedAt: new Date().toISOString() }),

  ensureOrigin: () => {
    const state = get();
    if (state.readOnly) {
      if (isOriginId(state.worksheet.originId)) return state.worksheet;
      if (sessionOrigin?.id !== state.worksheet.id) sessionOrigin = { id: state.worksheet.id, originId: newOriginId() };
      return { ...state.worksheet, originId: sessionOrigin.originId };
    }
    if (isOriginId(state.worksheet.originId)) return state.worksheet;
    const worksheet = get().forSave(state.worksheet);
    set({ dirty: true });
    return worksheet;
  },

  forSave: (worksheet) => {
    const state = get();
    if (state.readOnly || worksheet !== state.worksheet || isOriginId(worksheet.originId)) return worksheet;
    const stamped = withOriginId(worksheet);
    // Outside history: an undo must not take the id away again.
    const carry = (snapshot: Worksheet) => ({ ...snapshot, originId: stamped.originId });
    set({ worksheet: stamped, past: state.past.map(carry), future: state.future.map(carry) });
    return stamped;
  },

  // Explicit "Save now", not waiting for the autosave debounce.
  save: async () => {
    if (get().readOnly) return;
    const worksheet = get().forSave(get().worksheet);
    await worksheetStore.save(worksheet);
    // An edit made during the write is not saved yet: it stays dirty.
    if (get().worksheet !== worksheet) return;
    get().markSaved();
    set({ savedByHandAt: Date.now() });
  },

  // A view change, not an edit: bypasses `commit`, so no history entry and no dirty.
  setMode: (patch) => set((state) => ({ mode: { ...state.mode, ...patch } })),

  setDocumentView: (documentView) => set({ documentView }),

  // Entering print preview clears the question selection (a ring is editor chrome in
  // a view whose point is what prints). Bypasses `commit` like setMode.
  setPrintPreview: (printPreview) =>
    set((state) =>
      printPreview || state.readOnly
        ? { printPreview: true, selectedQuestionId: undefined }
        : { printPreview },
    ),

  // Selecting a question also points the rail at it; clearing the selection clears
  // the anchor so a click on blank paper returns the rail to appending.
  select: (selectedQuestionId) =>
    set({ selectedQuestionId, insertAnchorId: selectedQuestionId }),

  // A mirror of the preview's own selection, so no anchor writes here — the preview
  // already points the rail when a layout element is clicked.
  selectElement: (selectedElementId) => set({ selectedElementId }),

  requestElementSelect: (id) =>
    set((state) => ({ elementSelectRequest: { id, n: (state.elementSelectRequest?.n ?? 0) + 1 } })),

  setSelectedTargetKey: (selectedTargetKey) => set({ selectedTargetKey }),
  setSelectedFlowIds: (ids) => set({ selectedFlowIds: ids && ids.length > 0 ? ids : undefined }),

  setInsertAnchor: (insertAnchorId) => set({ insertAnchorId }),

  requestInsertMenu: (insertAnchorId) =>
    set((state) => ({
      insertAnchorId,
      insertMenuRequest: state.insertMenuRequest + 1,
    })),

  // A plain click collapses any swept range, as it does in Excel — the two are one
  // selection with two extents, so setting either clears the other's leftovers.
  setActiveCell: (activeCell) => set({ activeCell, cellSelection: undefined }),
  /**
   * Committing a sweep also aims `activeCell` at its anchor, so the panel's structural
   * verbs (insert row above, merge) keep a subject and the range needs no second click.
   */
  setCellSelection: (cellSelection) =>
    set({
      cellSelection,
      activeCell: cellSelection
        ? { blockId: cellSelection.blockId, cellId: cellSelection.anchorId }
        : undefined,
    }),
  setDragQuestionId: (dragQuestionId) => set({ dragQuestionId }),
  requestBlockSelection: (blockSelectRequest) => set({ blockSelectRequest }),
  requestFieldReveal: (fieldRevealRequest) => set({ fieldRevealRequest }),

  // --- Questions --------------------------------------------------------------

  /**
   * Add a question of a registered type (unknown ids are ignored). Lands after
   * `afterId`, defaulting to the stored insertion anchor — callers stay right without
   * knowing the anchor exists; an explicit `afterId` wins. The anchor then advances
   * onto what was just added, or consecutive inserts enter backwards.
   */
  addQuestion: (typeId, afterId, build) => {
    const definition = listQuestionTypes().find((type) => type.id === typeId);
    if (!definition) return;
    const question = build ? build() : definition.create();
    const anchor = afterId ?? get().insertAnchorId;
    get().commit((draft) => insertIntoFlow(draft, { type: 'question', id: question.id }, anchor, {
      questions: [...draft.questions, question],
    }));
    set({ selectedQuestionId: question.id, insertAnchorId: question.id });
  },

  updateQuestion: (questionId, patch) =>
    get().commit((draft) =>
      mapQuestion(draft, questionId, (question) => ({ ...question, ...patch } as Question)),
    ),

  removeQuestion: (questionId) =>
    get().commit((draft) => ({
      ...draft,
      questions: draft.questions.filter((question) => question.id !== questionId),
      // Drop the flow entry too, so nothing is left pointing at a question that is gone.
      flow: draft.flow.filter((entry) => entry.id !== questionId),
    })),

  duplicateQuestion: (questionId) =>
    get().commit((draft) => {
      const index = draft.questions.findIndex((question) => question.id === questionId);
      if (index < 0) return draft;
      const clone = freshIds(draft.questions[index]);
      // Placed straight after the original in both lists, so the copy appears where the
      // teacher is looking rather than at the end of the document.
      return insertIntoFlow(draft, { type: 'question', id: clone.id }, questionId, {
        questions: [
          ...draft.questions.slice(0, index + 1),
          clone,
          ...draft.questions.slice(index + 1),
        ],
      });
    }),

  // Through the resolved flow, never `questions` alone: a layout element is filed under
  // the question before it, so reordering only the array carried a page break along
  // with that question — nothing could follow it on its page (GitHub #4).
  moveQuestion: (questionId, delta) =>
    get().commit((draft) => {
      const entries = flowOf(draft);
      const index = entries.findIndex((entry) => entry.id === questionId);
      const to = index + delta;
      if (index < 0 || delta === 0 || to < 0 || to >= entries.length) return draft;
      const [moved] = entries.splice(index, 1);
      entries.splice(to, 0, moved);
      return applyFlowMove(draft, applyOrder(draft, entries));
    }),

  // Drag-reorder one question: rewrites `questions` (the authority on order). A no-op
  // drag returns the draft untouched, so commit records nothing.
  reorderQuestion: (questionId, targetId) =>
    get().commit((draft) => {
      if (questionId === targetId) return draft;
      const from = draft.questions.findIndex((question) => question.id === questionId);
      const to = draft.questions.findIndex((question) => question.id === targetId);
      if (from < 0 || to < 0) return draft;

      const questions = [...draft.questions];
      const [moved] = questions.splice(from, 1);
      // Re-find the target after the removal, so a downward drag lands where it was
      // dropped rather than one place short.
      const at = questions.findIndex((question) => question.id === targetId);
      questions.splice(at < 0 ? questions.length : at, 0, moved);
      return { ...draft, questions };
    }),

  // --- Layout elements and flow ----------------------------------------------
  // Append a layout element: existence in `layout`, position in `flow`. Defaults to
  // the stored anchor, exactly as addQuestion does.
  addLayoutElement: (element, afterId) => {
    const anchor = afterId ?? get().insertAnchorId;
    get().commit((draft) =>
      insertIntoFlow(draft, { type: 'layout', id: element.id }, anchor, {
        layout: [...draft.layout, element],
      }),
    );
    set({ insertAnchorId: element.id });
  },

  updateLayoutElement: (elementId, patch) =>
    get().commit((draft) => ({
      ...draft,
      layout: draft.layout.map((element) =>
        element.id === elementId
          ? clampLayoutElement({ ...element, ...patch } as LayoutElement)
          : element,
      ),
    })),

  removeLayoutElement: (elementId) =>
    get().commit((draft) => ({
      ...draft,
      layout: draft.layout.filter((element) => element.id !== elementId),
      flow: draft.flow.filter((entry) => entry.id !== elementId),
    })),

  nudgeFlowItem: (id, direction) =>
    get().commit((draft) => applyFlowMove(draft, nudgeInFlow(draft, id, direction))),

  // Move an item next to `targetId`. No cross-section case: with one flow, dragging
  // past a section heading *is* moving into that section.
  reorderFlowItem: (id, targetId, position = 'before') =>
    get().commit((draft) => applyFlowMove(draft, moveInFlow(draft, id, targetId, position))),

  // Move a whole page's worth of items; the run lands relative to the edge member the
  // position names.
  movePage: (sourceIds, targetIds, position) =>
    get().commit((draft) => {
      const anchor = position === 'before' ? targetIds[0] : targetIds.at(-1);
      if (!anchor) return draft;
      if (sourceIds.includes(anchor)) return draft;
      return applyFlowMove(draft, moveRunInFlow(draft, sourceIds, anchor, position));
    }),

  // Land a run at the head of the document: "before the first item not itself moving",
  // through the same moveRunInFlow every other reorder uses.
  moveToDocumentStart: (ids) =>
    get().commit((draft) => {
      const moving = new Set(ids);
      if (moving.size === 0) return draft;
      const first = flowOf(draft).find((entry) => !moving.has(entry.id));
      if (!first) return draft;
      return applyFlowMove(draft, moveRunInFlow(draft, ids, first.id, 'before'));
    }),

  removeMany: (ids) =>
    get().commit((draft) => {
      const set_ = new Set(ids);
      return {
        ...draft,
        questions: draft.questions.filter((question) => !set_.has(question.id)),
        layout: draft.layout.filter((element) => !set_.has(element.id)),
        flow: draft.flow.filter((entry) => !set_.has(entry.id)),
      };
    }),

  duplicateMany: (ids) =>
    get().commit((draft) => {
      const set_ = new Set(ids);
      const questions: Question[] = [];
      const flow = flowOf(draft);
      for (const question of draft.questions) {
        questions.push(question);
        if (!set_.has(question.id)) continue;
        const clone = freshIds(question);
        questions.push(clone);
        // Each copy is placed after its own original, so duplicating a selection that
        // spans a section heading keeps every copy on the side of it that it came from.
        const at = flow.findIndex((entry) => entry.id === question.id);
        const entry = { type: 'question' as const, id: clone.id };
        if (at < 0) flow.push(entry);
        else flow.splice(at + 1, 0, entry);
      }
      return questions.length === draft.questions.length
        ? draft
        : { ...draft, questions, flow };
    }),

  // --- In-place editing on the page ------------------------------------------
  applyEdit: (target, next) =>
    get().commit((draft) => applyEditTarget(draft, target, next), JSON.stringify(target)),
  deleteTarget: (target) => get().commit((draft) => applyDeleteTarget(draft, target)),
  clearCells: (blockId, cellIds) =>
    get().commit((draft) => applyClearCells(draft, blockId, cellIds)),
  formatTarget: (target, patch) =>
    get().commit((draft) => applyFormatTarget(draft, target, patch)),
  formatRuns: (target, side, start, end, patch) =>
    get().commit((draft) => applyRunFormatTarget(draft, target, side, start, end, patch)),
  insertBlank: (target, side, start, end) =>
    get().commit((draft) => applyInsertBlank(draft, target, side, start, end)),
  emphasisWhole: (target, key, on) =>
    get().commit((draft) => applyEmphasisWhole(draft, target, key, on)),
  insertRuns: (target, side, start, end, runs) =>
    get().commit((draft) => applyInsertRuns(draft, target, side, start, end, runs)),
  insertTab: (target, side, start, end) =>
    get().commit((draft) => applyInsertTab(draft, target, side, start, end)),
  applyTabPreset: (target, preset, width) =>
    get().commit((draft) => applyTabPreset(draft, target, preset, width)),
  resizeBlock: (blockId, widthPx) =>
    get().commit((draft) => applyResizeBlock(draft, blockId, widthPx)),
  resizeLayoutElement: (elementId, value) =>
    get().commit((draft) => ({
      ...draft,
      layout: draft.layout.map((element) => {
        if (element.id !== elementId) return element;
        if (element.kind === 'answerLines' || element.kind === 'answerSpace') {
          return { ...element, lines: clampAnswerLines(value) };
        }
        if (element.kind === 'spacer') {
          return { ...element, heightPt: clampSpacerPt(value) };
        }
        // An element with no size is returned untouched rather than throwing, so a
        // stale handle firing against a since-deleted element is simply dropped.
        return element;
      }),
    })),
  resizeAnswerGraph: (owner, lines) =>
    get().commit((draft) =>
      applyAnswerGraph(draft, owner, (graph) => {
        const next = clampAnswerGraphLines(lines);
        return next === graph.lines ? graph : { ...graph, lines: next };
      }),
    ),
  removeAnswerGraph: (owner) => get().commit((draft) => applyAnswerGraph(draft, owner, () => undefined)),
  splitLayoutRows: (elementId, keep, overflow, perPage) =>
    get().commit((draft) => {
      const existing = draft.layout.find((element) => element.id === elementId);
      // Only line elements divide. A spacer is one deliberate gap, and two gaps on two
      // pages is not what asking for a taller one means.
      if (!existing || (existing.kind !== 'answerLines' && existing.kind !== 'answerSpace'))
        return draft;

      // The remainder is cut into sheet-sized pieces. One long element would overflow
      // its own page, which is the very thing the cap exists to prevent. Each piece is
      // the same kind as what split — a QAB answer space continues as answer space.
      const piece =
        existing.kind === 'answerSpace' ? createAnswerSpaceElement : createAnswerLinesElement;
      const size = Math.max(1, Math.floor(perPage));
      const created: LayoutElement[] = [];
      let left = clampAnswerLines(overflow);
      while (left > 0) {
        const take = Math.min(size, left);
        created.push(piece(take));
        left -= take;
      }

      // Everything lands in one commit, so however many pieces it took, the split costs
      // the teacher a single undo press — it was one gesture.
      let next: Worksheet = {
        ...draft,
        layout: [
          ...draft.layout.map((element) =>
            element.id === elementId
              ? { ...element, lines: clampAnswerLines(keep) }
              : element,
          ),
          ...created,
        ],
      };
      // Threaded so each piece follows the previous one, keeping document order.
      let after = elementId;
      for (const element of created) {
        next = insertIntoFlow(next, { type: 'layout', id: element.id }, after, {});
        after = element.id;
      }
      return next;
    }),
  adoptSavedElsewhere: (recipe) =>
    set((state) => {
      if (state.readOnly) return state;
      const worksheet = recipe(state.worksheet);
      const past = state.past.map(recipe);
      const future = state.future.map(recipe);
      const same = (a: readonly Worksheet[], b: readonly Worksheet[]) => a.every((item, index) => item === b[index]);
      if (worksheet === state.worksheet && same(past, state.past) && same(future, state.future)) return state;
      return { worksheet, past, future };
    }),
  adoptSavedDocument: (incoming) => {
    const state = get();
    if (state.readOnly || state.dirty || incoming.id !== state.worksheet.id) return false;
    if (isNewerThanBuild(incoming)) return false;
    // A copy saved without the id this tab gave it keeps that id (k-0558).
    const saved =
      isOriginId(incoming.originId) || !state.worksheet.originId
        ? incoming
        : { ...incoming, originId: state.worksheet.originId };
    if (JSON.stringify(saved) === JSON.stringify(state.worksheet)) return true;
    const kept = (id: string | undefined) =>
      id !== undefined && saved.questions.some((question) => question.id === id) ? id : undefined;
    set({
      worksheet: saved,
      past: [],
      future: [],
      // A selection naming a question the newer copy no longer holds would point at nothing.
      selectedQuestionId: kept(state.selectedQuestionId),
    });
    return true;
  },
  resolveAnswerSpaceFills: (counts) =>
    set((state) => {
      let changed = false;
      const layout = state.worksheet.layout.map((element) => {
        if (element.kind !== 'answerSpace' || !element.fill) return element;
        const lines = counts.get(element.id);
        if (lines === undefined || lines === element.lines) return element;
        changed = true;
        return { ...element, lines: clampAnswerLines(lines) };
      });
      if (!changed) return state;
      // History deliberately untouched — see the interface note. `past`/`future` keep
      // pointing at their own snapshots; a later undo simply restores a worksheet whose
      // fill counts the next measurement pass re-resolves.
      return {
        ...state,
        worksheet: { ...state.worksheet, layout },
        // Read-only still lays the page out; it just never becomes something to save.
        dirty: !state.readOnly,
      };
    }),
  trimQuestionAnswerSpace: (questionId, lines) =>
    set((state) => {
      let changed = false;
      const questions = state.worksheet.questions.map((question) => {
        if (question.id !== questionId || question.type !== 'structured') return question;
        const next = clampAnswerLines(lines);
        if (question.answerSpace === undefined || question.answerSpace === next) return question;
        changed = true;
        return { ...question, answerSpace: next };
      });
      if (!changed) return state;
      // History untouched, exactly as `resolveAnswerSpaceFills` leaves it.
      return {
        ...state,
        worksheet: { ...state.worksheet, questions },
        dirty: !state.readOnly,
      };
    }),
  replaceBlock: (blockId, next) =>
    get().commit((draft) => replaceBlockById(draft, blockId, next)),
  insertBlockAfter: (afterId, block) =>
    get().commit((draft) => insertBlockAfter(draft, afterId, block)),
  insertBlockAtAnchor: (block, afterId) => {
    const anchor = afterId ?? get().insertAnchorId;
    const host = insertHostFor(get().worksheet, anchor);
    if (host) {
      get().commit((draft) => appendBlockToHost(draft, host, block));
      if (host.kind === 'question') set({ selectedQuestionId: host.id, insertAnchorId: host.id });
      return;
    }
    const typeId = newHostQuestionType(documentShape(get().worksheet) === 'paper1');
    const definition = listQuestionTypes().find((type) => type.id === typeId);
    if (!definition) return;
    const created = definition.create();
    const question = { ...created, blocks: [...created.blocks, block] } as Question;
    get().commit((draft) =>
      insertIntoFlow(draft, { type: 'question', id: question.id }, anchor, {
        questions: [...draft.questions, question],
      }),
    );
    set({ selectedQuestionId: question.id, insertAnchorId: question.id });
  },
  resizeTableColumn: (blockId, index, delta, columnCount) =>
    get().commit((draft) =>
      mapTableBlock(draft, blockId, (block) => resizeColumn(block, index, delta, columnCount)),
    ),
  resizeTableEdge: (blockId, side, delta) =>
    get().commit((draft) =>
      mapTableBlock(draft, blockId, (block) => resizeTableEdge(block, side, delta)),
    ),
  setTableRowHeight: (blockId, index, twips) =>
    get().commit((draft) =>
      mapTableBlock(draft, blockId, (block) => setRowHeight(block, index, twips)),
    ),
  insertTableRow: (blockId, index) =>
    get().commit((draft) => mapTableBlock(draft, blockId, (block) => insertRow(block, index))),
  removeTableRow: (blockId, index) =>
    get().commit((draft) => mapTableBlock(draft, blockId, (block) => removeRow(block, index))),
  insertTableColumn: (blockId, index) =>
    get().commit((draft) => mapTableBlock(draft, blockId, (block) => insertColumn(block, index))),
  removeTableColumn: (blockId, index) =>
    get().commit((draft) => mapTableBlock(draft, blockId, (block) => removeColumn(block, index))),

  // --- Page setup, masthead bands, header/footer ------------------------------
  setPageSetup: (patch) =>
    get().commit((draft) => ({
      ...draft,
      pageSetup: {
        paper: 'A4',
        orientation: 'portrait',
        margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
        ...draft.pageSetup,
        ...patch,
      },
    })),

  setExamGapLines: (lines) =>
    get().commit((draft) => {
      // "Default" is stored as absence, not as the default's current value — the model
      // drops everything meaning "unchanged", and an untouched paper keeps tracking the
      // type's own number.
      const next = { ...draft };
      if (lines === undefined) delete next.examGapLines;
      else next.examGapLines = Math.max(1, Math.round(lines));
      return next;
    }),

  setLongGapLines: (lines) =>
    get().commit((draft) => {
      // Absent is the one-line default (§ `Worksheet.longGapLines`); the save spells it
      // when it must (`serializeWorksheet`), so memory never stores the default.
      const next = { ...draft };
      if (lines === undefined || Math.round(lines) <= 1) delete next.longGapLines;
      else next.longGapLines = Math.round(lines);
      return next;
    }),

  applyCover: (options) =>
    // One field, so one assignment — the payoff of modelling a cover as a page rather
    // than as a run of layout elements to thread into the flow.
    get().commit((draft) => ({ ...draft, cover: createCoverPage(options) })),
  removeCover: () => get().commit((draft) => ({ ...draft, cover: undefined })),
  updateCover: (patch) =>
    get().commit((draft) =>
      draft.cover ? { ...draft, cover: { ...draft.cover, ...patch } } : draft,
    ),
  setCoverLineText: (lineId, text) =>
    get().commit((draft) =>
      draft.cover ? { ...draft, cover: setCoverLineText(draft.cover, lineId, text) } : draft,
    ),
  formatCoverLine: (lineId, patch) =>
    get().commit((draft) =>
      draft.cover ? { ...draft, cover: setCoverLineFormat(draft.cover, lineId, patch) } : draft,
    ),
  addCoverLine: (region, afterId) =>
    get().commit((draft) =>
      draft.cover ? { ...draft, cover: addCoverLine(draft.cover, region, afterId) } : draft,
    ),
  removeCoverLine: (lineId) =>
    get().commit((draft) =>
      draft.cover ? { ...draft, cover: removeCoverLine(draft.cover, lineId) } : draft,
    ),
  setBands: (bands) => get().commit((draft) => ({ ...draft, bands })),

  addBand: (band) =>
    get().commit((draft) => ({ ...draft, bands: [...(draft.bands ?? []), band ?? createBand()] })),

  removeBand: (bandId) =>
    get().commit((draft) => ({
      ...draft,
      bands: (draft.bands ?? []).filter((band) => band.id !== bandId),
    })),

  addBandField: (bandId, zone, field) =>
    get().commit((draft) => ({
      ...draft,
      bands: (draft.bands ?? []).map((band) =>
        band.id === bandId ? addField(band, zone, field) : band,
      ),
    })),

  // Addressed by field id alone: the caller edits a field it can see, and making it
  // name the band as well would be a second thing to get wrong for no benefit.
  updateBandField: (fieldId, patch) =>
    get().commit((draft) => patchBandHolding(draft, fieldId, (band) =>
      updateField(band, fieldId, patch),
    )),

  setBandFieldText: (fieldId, side, text) =>
    get().commit((draft) =>
      patchBandHolding(draft, fieldId, (band) =>
        updateField(band, fieldId, bandFieldSidePatch(band, fieldId, side, text)),
      ),
    ),

  removeBandField: (fieldId) =>
    get().commit((draft) => patchBandHolding(draft, fieldId, (band) => removeField(band, fieldId))),

  moveBandField: (bandId, fieldId, zone, beforeId) =>
    get().commit((draft) => ({
      ...draft,
      bands: (draft.bands ?? []).map((band) =>
        band.id === bandId ? moveField(band, fieldId, zone, beforeId) : band,
      ),
    })),

  setHeaderFooter: (which, patch) =>
    get().commit((draft) => {
      const current = headerFooterOf(
        draft[which],
        which === 'header' ? defaultHeader : defaultFooter,
      );
      return { ...draft, [which]: { ...current, ...patch } };
    }),

  addHeaderFooterBand: (which, band, scope = 'running') =>
    get().commit((draft) => {
      const current = headerFooterOf(
        draft[which],
        which === 'header' ? defaultHeader : defaultFooter,
      );
      const row = band ?? createBand();

      // A write aimed at page 1 *creates* the separation when there is none — a row
      // aimed at page 1 is itself the request for page 1 to differ.
      if (scope === 'firstPage') {
        const existing = current.firstPage?.bands ?? [];
        return {
          ...draft,
          [which]: {
            ...current,
            enabled: true,
            showOnFirstPage: true,
            firstPage: { ...current.firstPage, bands: [...existing, row] },
          },
        };
      }

      return {
        ...draft,
        // Adding a row to a disabled header is a clear intent to use it.
        [which]: { ...current, enabled: true, bands: [...current.bands, row] },
      };
    }),

  removeHeaderFooterBand: (which, bandId) =>
    get().commit((draft) => {
      const current = headerFooterOf(
        draft[which],
        which === 'header' ? defaultHeader : defaultFooter,
      );

      // Both lists are filtered (the two never share an id), or a page-1 row is
      // undeletable.
      return {
        ...draft,
        [which]: {
          ...current,
          bands: current.bands.filter((band) => band.id !== bandId),
          ...(current.firstPage
            ? {
                firstPage: {
                  ...current.firstPage,
                  bands: current.firstPage.bands.filter((band) => band.id !== bandId),
                },
              }
            : {}),
        },
      };
    }),

  addHeaderFooterField: (which, bandId, zone, field) =>
    get().commit((draft) => {
      // A new centred text line on page 1's own header is a title line (school, paper,
      // subject): bold 14pt unless the caller already formatted it (u-r5p0). Running
      // rows and the footer keep the plain body size; saved headers are untouched.
      const onFirstPage =
        which === 'header' && !!draft.header?.firstPage?.bands.some((band) => band.id === bandId);
      const added =
        onFirstPage && zone === 'center' && field.kind === 'text' && !field.format
          ? { ...field, format: { bold: true, fontSize: HEADER_TITLE_LINE_SIZE } }
          : field;
      return patchHeaderFooterBand(draft, which, (band) => band.id === bandId, (band) =>
        addField(band, zone, added),
      );
    }),

  updateHeaderFooterField: (which, fieldId, patch) =>
    get().commit((draft) =>
      patchHeaderFooterBand(draft, which, (band) => bandHolds(band, fieldId), (band) =>
        updateField(band, fieldId, patch),
      ),
    ),

  /** `setBandFieldText` for a header or footer; see the note there on why it is its own action. */
  setHeaderFooterFieldText: (which, fieldId, side, text) =>
    get().commit((draft) =>
      patchHeaderFooterBand(draft, which, (band) => bandHolds(band, fieldId), (band) =>
        updateField(band, fieldId, bandFieldSidePatch(band, fieldId, side, text)),
      ),
    ),

  removeHeaderFooterField: (which, fieldId) =>
    get().commit((draft) =>
      patchHeaderFooterBand(draft, which, (band) => bandHolds(band, fieldId), (band) =>
        removeField(band, fieldId),
      ),
    ),

  moveHeaderFooterField: (which, bandId, fieldId, zone, beforeId) =>
    get().commit((draft) =>
      patchHeaderFooterBand(draft, which, (band) => band.id === bandId, (band) =>
        moveField(band, fieldId, zone, beforeId),
      ),
    ),

  setHeaderFooterBands: (which, bands, scope = 'running') =>
    get().commit((draft) => {
      const current = headerFooterOf(
        draft[which],
        which === 'header' ? defaultHeader : defaultFooter,
      );

      // A preset aimed at page 1 replaces page 1's rows only, creating the separation
      // when there is none (as addHeaderFooterBand does).
      if (scope === 'firstPage') {
        return {
          ...draft,
          [which]: {
            ...current,
            enabled: true,
            showOnFirstPage: true,
            firstPage: { ...current.firstPage, bands },
          },
        };
      }

      return { ...draft, [which]: { ...current, enabled: true, bands } };
    }),

  setFirstPageMode: (which, mode) =>
    get().commit((draft) => {
      const current = headerFooterOf(
        draft[which],
        which === 'header' ? defaultHeader : defaultFooter,
      );

      if (mode === 'same' || mode === 'blank') {
        // `firstPage` is dropped rather than emptied: an empty-but-present variant would
        // read as "page 1 deliberately prints nothing", which is the *other* state.
        const rest = { ...current };
        delete rest.firstPage;
        return { ...draft, [which]: { ...rest, showOnFirstPage: mode === 'same' } };
      }

      // "Different" starts from a *copy* of the running rows rather than an empty list:
      // a teacher choosing it almost always wants "like the others, but with the school
      // name" — starting blank would make them rebuild the header they already have.
      // Ids are regenerated so the two lists never share a band id, which would make
      // `patchHeaderFooterBand` edit both at once.
      return {
        ...draft,
        [which]: {
          ...current,
          enabled: true,
          showOnFirstPage: true,
          firstPage: current.firstPage ?? { bands: current.bands.map(cloneBand) },
        },
      };
    }),

  // Each item after the last, starting at the anchor (or ahead of "END OF PAPER").
  insertQuestionBatch: (items, { worksheetId, lead, afterId, prepare, finish }) => {
    const state = get();
    if (state.readOnly) return { ok: false, refused: 'readOnly' };
    if (state.worksheet.id !== worksheetId) return { ok: false, refused: 'otherDocument' };
    const types = listQuestionTypes();
    const built = items.flatMap(({ typeId, fill }) => {
      const definition = types.find((type) => type.id === typeId);
      if (!definition) return [];
      const fresh = definition.create();
      return [{ ...fill(fresh), id: fresh.id } as Question];
    });
    if (!built.length) return { ok: false, refused: 'nothing' };
    state.commit((draft) => {
      let next = prepare ? prepare(draft) : draft;
      let after = afterId ?? state.insertAnchorId;
      // Unanchored, the lead goes where its first question would and the questions stay
      // with it. Without a lead, each question may take its type's own section.
      const routed = after === undefined && !lead;
      if (lead) {
        next = insertIntoFlow(next, { type: 'layout', id: lead.id }, after, { layout: [...(next.layout ?? []), lead] }, { typeId: built[0].type });
        after = lead.id;
      }
      if (lead) {
        for (const question of built) {
          next = insertIntoFlow(next, { type: 'question', id: question.id }, after, { questions: [...next.questions, question] }, { routed });
          after = question.id;
        }
      } else next = placeQuestions(next, built, after);
      return finish ? finish(next) : next;
    });
    set({ insertAnchorId: built[built.length - 1].id });
    return { ok: true, questionIds: built.map((q) => q.id), ...(lead ? { leadId: lead.id } : {}), committed: get().worksheet };
  },

  insertQuestionCopies: (questions, { fromDocId, afterId, at, leads, patch } = {}) => {
    const state = get();
    if (state.readOnly) return [];
    const known = new Set(listQuestionTypes().map((type) => type.id));
    const sourceOf = (index: number) => (typeof fromDocId === 'string' || fromDocId === undefined ? fromDocId : fromDocId[index]);
    const leadsOf = (index: number): readonly LayoutElement[] => {
      const lead = leads?.[index];
      return lead === undefined ? [] : Array.isArray(lead) ? lead : [lead as LayoutElement];
    };
    const planned = questions.flatMap((question, index) =>
      known.has(question.type) ? [{ copy: copyQuestion(question, sourceOf(index)), lead: leadsOf(index) }] : [],
    );
    const copies = planned.map((entry) => entry.copy);
    if (!copies.length) return [];
    state.commit((draft) => {
      let next = patch ? { ...draft, ...patch } : draft;
      let after = afterId ?? state.insertAnchorId;
      // Nowhere chosen (no anchor, no drop): each copy may take its type's own section.
      const routed = after === undefined && at === undefined;
      for (const [index, { copy, lead }] of planned.entries()) {
        const hasLead = lead.length > 0;
        if (hasLead && !(index === 0 && at !== undefined)) {
          // The lead takes the place the copy would have taken (its type's section when
          // routed), and the copy follows it directly.
          for (const element of lead) {
            next = insertIntoFlow(next, { type: 'layout', id: element.id }, after, { layout: [...next.layout, element] }, { routed: routed && element === lead[0], typeId: copy.type });
            after = element.id;
          }
        }
        // The same derivation the drag's provisional page used, so the drop lands where it showed.
        next =
          index === 0 && at !== undefined
            ? { ...next, ...insertQuestionAt(next, copy, at) }
            : insertIntoFlow(next, { type: 'question', id: copy.id }, after, { questions: [...next.questions, copy] }, { routed: routed && !hasLead });
        if (index === 0 && at !== undefined && hasLead) {
          // Dropped at a gap: the lead goes straight in front of the copy that landed there.
          const position = (next.flow ?? []).findIndex((item) => item.id === copy.id);
          const flow = [...next.flow];
          flow.splice(position, 0, ...lead.map((element) => ({ type: 'layout' as const, id: element.id })));
          next = { ...next, layout: [...next.layout, ...lead], flow };
        }
        after = copy.id;
      }
      return next;
    });
    set({ insertAnchorId: copies[copies.length - 1].id });
    return copies.map((copy) => copy.id);
  },

  applyAnswerFills: (writes, { worksheetId }) => {
    const state = get();
    if (state.readOnly) return { applied: [], skipped: [], refused: 'readOnly' };
    if (state.worksheet.id !== worksheetId) return { applied: [], skipped: [], refused: 'otherDocument' };
    let report: AnswerApplyReport = { applied: [], skipped: [] };
    state.commit((draft) => {
      const result = applyAnswerWrites(draft, writes);
      report = result.report;
      return result.worksheet;
    });
    return report;
  },
}));

/**
 * Copy a band with fresh ids.
 *
 * The page-1 list must not share a band or field id with the running list: both are
 * searched by id when a field is edited on the page, so a shared id would apply one
 * keystroke to both lists at once.
 */
function cloneBand(band: Band): Band {
  const zones = band.zones ?? { left: [], center: [], right: [] };
  const copyZone = (fields: BandField[] | undefined) =>
    (fields ?? []).map((field) => ({ ...field, id: newId() }));
  return {
    ...band,
    id: newId(),
    zones: {
      left: copyZone(zones.left),
      center: copyZone(zones.center),
      right: copyZone(zones.right),
    },
  };
}

/**
 * Apply a flow move to a section.
 *
 * `moveInFlow` and friends return the reordered flow plus, when the moved item is a
 * question, the reordered `questions` array — because `questions` owns question order
 * and the two must be rewritten together or they disagree about which question is third.
 */
function applyFlowMove(worksheet: Worksheet, move: FlowMove): Worksheet {
  return { ...worksheet, flow: move.flow, questions: move.questions };
}
