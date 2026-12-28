'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Preview, type PageComposition } from '@/components/preview/Preview';
import { AnswerKeyPreview } from '@/components/preview/AnswerKeyPreview';
import { PaperSheetsProbe } from '@/components/preview/PageCountProbe';
import { docxWatermarkPlan } from '@/model/watermark';
import { dropRunAnchor } from '@/components/preview/pagination';
import { AddRail } from '@/components/editor/AddRail';
import { PageRail } from '@/components/editor/PageRail';
import { hasCoverSheet, showsPageRail } from '@/components/editor/sheets';
import { editorColumns, PAGE_RAIL_WIDTH, SIDE_PANEL_WIDTH, STRIP_WIDTH } from '@/components/editor/columns';
import { useWindowWidth } from '@/components/editor/useWindowWidth';
import { Sidebar } from '@/components/editor/Sidebar';
import { DocumentSettings } from '@/components/editor/DocumentSettings';
import { Toolbar } from '@/components/editor/Toolbar';
import { NewerVersionNotice } from '@/components/editor/NewerVersionNotice';
import { PaperSetStrip } from '@/components/editor/PaperSetStrip';
import { KeyScopeSwitch, useWholeSetKey } from '@/components/editor/KeyScopeSwitch';
import { PrintJobView, usePrintJob } from '@/components/editor/printJob';
import { sheetsSettled } from '@/components/editor/printPdf';
import { SetKeyPreview } from '@/components/preview/SetKeyPreview';
import { AiHost } from '@/components/ai/AiHost';
import { BalanceKeyHost } from '@/components/balanceKey/BalanceKeyDialog';
import { ChevronRightIcon } from '@/components/ui/icons';
import { createTextField, type ZoneName } from '@/model/bands';
import { DiagramCanvas } from '@/components/editor/DiagramCanvas';
import { FlowCanvas } from '@/components/editor/FlowCanvas';
import { ForumCanvas } from '@/components/editor/ForumCanvas';
import { findDiagramBlock, formatOfTarget, targetQuestionId, textOfTarget } from '@/model/edits';
import { toRunPatch } from '@/model/text';
import type { BandFieldSide, BiText, OutputMode, TextFormat, Worksheet } from '@/model/types';
import type { EditTarget } from '@/render/ir';
import { commitInRun, useWorksheetStore, type BandScope } from '@/store/worksheetStore';
import { onDocumentSavedElsewhere, worksheetStore } from '@/storage';
import { SAVED_ELSEWHERE_NOTICE, takeSavedElsewhere } from '@/components/editor/savedElsewhere';
import { attachSaveOnLeave } from '@/components/editor/saveOnLeave';
import { isDesktop } from '@/platform';
import { dismiss as dismissNotice } from '@/store/notices';
import { holdBankDocument } from '@/library/useBank';
import { BankReviewBar } from '@/components/bank/BankReviewBar';
import { useBankSession } from '@/components/bank/bankSession';
import { BankDragLayer, isBankDragActive, useBankDrag } from '@/components/bank/bankDrag';
import { holdsTextUndo, isSaveChord, isUndoRedoKey, undoChord } from '@/components/ui/undoChord';
import { provisionalWorksheet } from '@/components/bank/dropSlot';
import { uiLanguage, useMessages } from '@/i18n/language';
import { PAGE_RAIL_MESSAGES, SIDE_PANEL_MESSAGES } from '@/components/editor/shell.messages';
import { EditHint } from './EditHint';
import { PasteOfferBar } from '@/components/editor/PasteOfferBar';
import { CommandPalette } from '@/components/editor/CommandPalette';
import { createSamplePaper } from '@/model/samplePaper';
import { sideOf } from '@/i18n/catalogue';
import { useEditorRequests, type SetupTab } from '@/components/editor/editorRequests';
import { devReportAvailable } from '@/devReport/available';
import { installDevLog } from '@/devReport/install';
import { isPanelOnlyDiagram } from '@/model/diagram';
import { usePageDrafts } from '@/components/studio/panel/PageDrafts';
import { DrawAnswerDialog } from '@/components/diagramAnswer/DrawAnswerDialog';
import { RecreateDialog } from '@/components/diagramRecreate/RecreateDialog';
import { useRecreate } from '@/components/diagramRecreate/recreateStore';
import { useDrawAnswer } from '@/components/diagramAnswer/drawAnswerStore';
import { MakeDialog } from '@/components/diagramMake/MakeDialog';
import { makeOn, useMakeDiagrams } from '@/components/diagramMake/makeStore';

/** How soon a failed autosave is tried again. */
const SAVE_RETRY_MS = 10_000;

/** The empty page's "From 題庫…": stable, so the memoised page never re-renders for it. */
const openBank = () => useBankSession.getState().openBank();

/** Two-pane shell (§5.1): structural editor on the left, live preview on the right. */
export function EditorApp({
  onOpenFiles,
  onBackToBank,
  onClearAll,
  onOpenDocument,
}: {
  onOpenFiles: () => void;
  /** Set when the document was opened from a bank question: the way back to it. */
  onBackToBank?: () => void;
  /** Delete every saved document and leave for the start screen, without saving this one. */
  onClearAll: () => Promise<void>;
  /** Open another document in the editor (the read-only notice's editable copy). */
  onOpenDocument: (worksheet: Worksheet) => void;
}) {
  const rail = useMessages(PAGE_RAIL_MESSAGES);
  const sidePanelText = useMessages(SIDE_PANEL_MESSAGES);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const readOnly = useWorksheetStore((s) => s.readOnly);
  const mode = useWorksheetStore((s) => s.mode);
  const printPreview = useWorksheetStore((s) => s.printPreview);
  // The Marking scheme view: the page shows the answer key (`AnswerKeyPreview`).
  const keyView = useWorksheetStore((s) => s.documentView === 'answerKey');
  // The Marking scheme view's Whole set (k-0299 step C), and a document printed for
  // Every PDF's sheets, shown in the page's place for one print (`printJob.tsx`).
  const wholeSetKey = useWholeSetKey();
  const printJob = usePrintJob((s) => s.job);
  const setPrintPreview = useWorksheetStore((s) => s.setPrintPreview);
  // The 題庫 review bar floats over the page's foot; room below the last sheet lets its
  // last lines scroll clear of it.
  const bankReviewing = useBankSession((s) => s.review !== null);
  const dirty = useWorksheetStore((s) => s.dirty);
  const selectedQuestionId = useWorksheetStore((s) => s.selectedQuestionId);
  const select = useWorksheetStore((s) => s.select);
  const selectElement = useWorksheetStore((s) => s.selectElement);
  const undo = useWorksheetStore((s) => s.undo);
  const redo = useWorksheetStore((s) => s.redo);
  const markSaved = useWorksheetStore((s) => s.markSaved);
  const save = useWorksheetStore((s) => s.save);
  const applyEdit = useWorksheetStore((s) => s.applyEdit);
  const deleteTarget = useWorksheetStore((s) => s.deleteTarget);
  const clearCells = useWorksheetStore((s) => s.clearCells);
  const replaceBlock = useWorksheetStore((s) => s.replaceBlock);
  const formatTarget = useWorksheetStore((s) => s.formatTarget);
  const formatRuns = useWorksheetStore((s) => s.formatRuns);
  const insertBlank = useWorksheetStore((s) => s.insertBlank);
  const insertRuns = useWorksheetStore((s) => s.insertRuns);
  const emphasisWhole = useWorksheetStore((s) => s.emphasisWhole);
  const insertTab = useWorksheetStore((s) => s.insertTab);
  const applyTabPreset = useWorksheetStore((s) => s.applyTabPreset);
  const resizeBlock = useWorksheetStore((s) => s.resizeBlock);
  const resizeLayoutElement = useWorksheetStore((s) => s.resizeLayoutElement);
  const resizeAnswerGraph = useWorksheetStore((s) => s.resizeAnswerGraph);
  const removeAnswerGraph = useWorksheetStore((s) => s.removeAnswerGraph);
  const resizeTableColumn = useWorksheetStore((s) => s.resizeTableColumn);
  const resizeTableEdge = useWorksheetStore((s) => s.resizeTableEdge);
  const setTableRowHeight = useWorksheetStore((s) => s.setTableRowHeight);
  const insertTableRow = useWorksheetStore((s) => s.insertTableRow);
  const removeTableRow = useWorksheetStore((s) => s.removeTableRow);
  const insertTableColumn = useWorksheetStore((s) => s.insertTableColumn);
  const removeTableColumn = useWorksheetStore((s) => s.removeTableColumn);
  const addCoverLine = useWorksheetStore((s) => s.addCoverLine);
  const removeCoverLine = useWorksheetStore((s) => s.removeCoverLine);
  const splitLayoutRows = useWorksheetStore((s) => s.splitLayoutRows);
  const trimQuestionAnswerSpace = useWorksheetStore((s) => s.trimQuestionAnswerSpace);
  const resolveAnswerSpaceFills = useWorksheetStore((s) => s.resolveAnswerSpaceFills);
  const reorderFlowItem = useWorksheetStore((s) => s.reorderFlowItem);
  const moveBandField = useWorksheetStore((s) => s.moveBandField);
  const setBandFieldText = useWorksheetStore((s) => s.setBandFieldText);
  const removeBandField = useWorksheetStore((s) => s.removeBandField);
  const addBandField = useWorksheetStore((s) => s.addBandField);
  const addBand = useWorksheetStore((s) => s.addBand);
  const removeBand = useWorksheetStore((s) => s.removeBand);
  const moveHeaderFooterField = useWorksheetStore((s) => s.moveHeaderFooterField);
  const setHeaderFooterFieldText = useWorksheetStore((s) => s.setHeaderFooterFieldText);
  const removeHeaderFooterField = useWorksheetStore((s) => s.removeHeaderFooterField);
  const addHeaderFooterField = useWorksheetStore((s) => s.addHeaderFooterField);
  const addHeaderFooterBand = useWorksheetStore((s) => s.addHeaderFooterBand);
  const removeHeaderFooterBand = useWorksheetStore((s) => s.removeHeaderFooterBand);
  const addQuestion = useWorksheetStore((s) => s.addQuestion);
  const removeQuestion = useWorksheetStore((s) => s.removeQuestion);
  const removeLayoutElement = useWorksheetStore((s) => s.removeLayoutElement);
  const removeMany = useWorksheetStore((s) => s.removeMany);
  const movePage = useWorksheetStore((s) => s.movePage);
  const moveToDocumentStart = useWorksheetStore((s) => s.moveToDocumentStart);
  const duplicateMany = useWorksheetStore((s) => s.duplicateMany);

  const scrollerRef = useRef<HTMLElement>(null);
  // A print shows its own sheets in the page's place; the page comes back scrolled where it was.
  // Read as the job is set, before its sheets replace the page's (which would clamp the scroll).
  useEffect(() => {
    let top: number | undefined;
    return usePrintJob.subscribe((state, prev) => {
      const scroller = scrollerRef.current;
      if (!scroller) return;
      if (state.job && !prev.job) top = scroller.scrollTop;
      else if (!state.job && prev.job && top !== undefined) {
        const back = top;
        top = undefined;
        void sheetsSettled().then(() => {
          scroller.scrollTop = back;
        });
      }
    });
  }, []);
  // Not in print preview: it teaches an interaction that mode removes. Gives way to the
  // 題庫 review bar, which takes the foot of the page.
  const hint = useEditHint(printPreview || bankReviewing);

  // How the flow landed on sheets, as reported by the paginator. Pages exist nowhere
  // in the model — they are measured — so the rail can only be told, never derive it.
  const [pages, setPages] = useState<PageComposition[]>([]);
  // The marking scheme's watermark reads the paper's sheets (student copy, the key's
  // language) only when the paper's pages differ (§ `keySheetWatermarks`).
  const keyPaperProbe = keyView && docxWatermarkPlan(worksheet) === 'some';
  const keyPaperMode = useMemo<OutputMode>(() => ({ language: mode.language, version: 'student' }), [mode.language]);
  const [keyPaperSheets, setKeyPaperSheets] = useState<PageComposition[] | undefined>();
  // The cover is a sheet of its own, outside `pages` — the rail counts it all the same.
  const coverSheet = hasCoverSheet(worksheet, mode);
  /** Whether the page rail (left-side page thumbnails) is expanded where it fits as a column. */
  const [pageRailOpen, setPageRailOpen] = useState(true);
  /** The side panel (Content, Edit, 題庫, ✦ Write) where it fits as a column: open by default. */
  const [sidePanelOpen, setSidePanelOpen] = useState(true);
  /**
   * Where the window is too narrow for a panel to be a column (iPad Split View, iPhone), it
   * floats over the page instead, closed until the teacher opens it (u-tctp, `columns.ts`).
   */
  const [pageRailPeek, setPageRailPeek] = useState(false);
  const [sidePanelPeek, setSidePanelPeek] = useState(false);
  const windowWidth = useWindowWidth();
  const pageRailShown = !keyView && showsPageRail(pages.length, coverSheet);
  const columns = editorColumns({
    window: windowWidth,
    addRail: !readOnly && !keyView,
    pageRail: pageRailShown,
    pageRailOpen,
    pageRailPeek,
    sidePanel: !readOnly,
    sidePanelOpen,
    sidePanelPeek,
  });
  const showPageRail = () => (columns.pageRailFloats ? setPageRailPeek(true) : setPageRailOpen(true));
  // Two functions that never change, not one made per render: the rail is memoised (`PageRail`).
  const closePageRailPeek = useCallback(() => setPageRailPeek(false), [setPageRailPeek]);
  const collapsePageRail = useCallback(() => setPageRailOpen(false), [setPageRailOpen]);
  const hidePageRail = columns.pageRailFloats ? closePageRailPeek : collapsePageRail;
  const showSidePanel = () => (columns.sidePanelFloats ? setSidePanelPeek(true) : setSidePanelOpen(true));
  const hideSidePanel = () => (columns.sidePanelFloats ? setSidePanelPeek(false) : setSidePanelOpen(false));
  // A floating page rail is a quick jump, not a place to stay: a press anywhere else closes it.
  const pageRailRef = useRef<HTMLDivElement>(null);
  const pageRailFloating = columns.pageRail === 'floating';
  useEffect(() => {
    if (!pageRailFloating) return;
    const onDown = (event: PointerEvent) => {
      if (pageRailRef.current?.contains(event.target as Node)) return;
      setPageRailPeek(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [pageRailFloating]);
  /**
   * The diagram opened by double-clicking it on the page, held by **id**.
   *
   * An id rather than the block itself, so the canvas always renders the current
   * geometry: holding the object would freeze it at the moment it was opened, and every
   * edit would then be applied on top of a stale base.
   */
  const [drawingBlockId, setDrawingBlockId] = useState<string | undefined>();
  // ✦ Draw the answer (k-0654): its dialog owns the keys while open; "Accept and edit" opens the drawn diagram.
  const drawAnswerOpen = useDrawAnswer((st) => st.state.phase !== 'idle');
  useEffect(
    () =>
      useDrawAnswer.subscribe((st, prev) => {
        if (!st.openCanvas || st.openCanvas === prev.openCanvas) return;
        // After every listener: a canvas already showing that diagram takes the request itself.
        queueMicrotask(() => {
          const request = useDrawAnswer.getState().openCanvas;
          if (request) setDrawingBlockId(request.blockId);
        });
      }),
    [],
  );
  // ✦ Make diagrams (k-0764): "Accept and edit" opens the written diagram; the dialog waits behind it.
  const makeOpen = useMakeDiagrams((st) => st.view !== null);
  useEffect(
    () =>
      useMakeDiagrams.subscribe((st, prev) => {
        if (!st.openCanvas || st.openCanvas === prev.openCanvas) return;
        const request = st.openCanvas;
        queueMicrotask(() => {
          setDrawingBlockId(request.blockId);
          useMakeDiagrams.getState().canvasOpened();
        });
      }),
    [],
  );
  // ✦ Recreate as diagram (k-0670): "Replace and edit" opens the new diagram.
  const recreateOpen = useRecreate((st) => st.state.phase !== 'idle');
  useEffect(
    () =>
      useRecreate.subscribe((st, prev) => {
        if (!st.openCanvas || st.openCanvas === prev.openCanvas) return;
        const request = st.openCanvas;
        queueMicrotask(() => {
          setDrawingBlockId(request.blockId);
          useRecreate.getState().canvasOpened();
        });
      }),
    [],
  );
  const foundDrawingBlock = drawingBlockId
    ? findDiagramBlock(worksheet, drawingBlockId)
    : undefined;
  // A pie chart or stakeholder diagram never opens a canvas: its data is edited in the
  // sidebar panel. A flow chart opens its own editor (`FlowCanvas`) rather than the axes
  // one, whose whole gesture vocabulary is about curves — and a forum figure opens
  // its own too (`ForumCanvas`), where bubble widths are dragged.
  const drawingBlock = foundDrawingBlock && isPanelOnlyDiagram(foundDrawingBlock.diagram) ? undefined : foundDrawingBlock;
  const [activePage, setActivePage] = useState(0);
  /**
   * Whether the document-settings dialog is open.
   *
   * Held here rather than in the toolbar or the sidebar because both open it — the
   * toolbar for "set up this document", the sidebar's Settings button for "change what
   * this worksheet is called" — and a dialog owned by either would be unreachable from
   * the other.
   */
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The empty page's "Open a sample paper" (k-0201): stable, like `openBank`, so the memoised
  // page does not re-render for it; the latest `onOpenDocument` is read when it is clicked.
  const openDocumentRef = useRef(onOpenDocument);
  // The dev action log for Export for troubleshooting (u-tu9w): develop builds only, started
  // once and kept for the rest of the session (closing a document does not end it).
  useEffect(() => {
    if (devReportAvailable()) installDevLog();
  }, []);
  useEffect(() => {
    openDocumentRef.current = onOpenDocument;
  }, [onOpenDocument]);
  const openSample = useCallback(
    () => openDocumentRef.current(createSamplePaper(sideOf(uiLanguage()))),
    [],
  );
  // ⌘K's Setup entries open it at a tab and a setting (`requestSetup`).
  const [settingsAt, setSettingsAt] = useState<{ tab: SetupTab; field?: string } | undefined>();
  useEffect(
    () =>
      useEditorRequests.subscribe((state, previous) => {
        if (!state.setup || state.setup === previous.setup) return;
        setSettingsAt({ tab: state.setup.tab, field: state.setup.field });
        setSettingsOpen(true);
      }),
    [],
  );
  // The items being dragged on the page, mirrored here so the rail can receive them.
  // A run, because a drag begun inside a multi-selection carries all of it.
  const [draggingItemIds, setDraggingItemIds] = useState<string[] | undefined>();

  /*
   * Which sheet the reader is looking at, for the rail's highlight.
   *
   * Chosen as the page covering the *upper third* of the viewport rather than the one
   * with the most pixels visible: at a zoom where two sheets fit on screen, a "most
   * visible" rule flickers between them on the smallest scroll, while the top of the
   * viewport is unambiguously where reading happens.
   *
   * A scroll listener rather than an IntersectionObserver, because the answer depends
   * on ordering the candidates by position — which the observer reports piecemeal, one
   * threshold crossing at a time.
   */
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    let queued = false;
    const measure = () => {
      queued = false;
      const line = scroller.getBoundingClientRect().top + scroller.clientHeight / 3;
      const sheets = scroller.querySelectorAll<HTMLElement>(
        '#print-root [data-page-index]',
      );
      let current = 0;
      for (const sheet of sheets) {
        const rect = sheet.getBoundingClientRect();
        if (rect.top <= line) current = Number(sheet.dataset.pageIndex ?? 0);
        else break;
      }
      setActivePage(current);
    };

    const onScroll = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(measure);
    };

    measure();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, [pages.length, coverSheet]);

  // Derived from the reactive worksheet, so pressing Bold re-renders the toolbar with
  // the button now active rather than leaving it showing the previous state.
  const formatOf = useCallback(
    (target: EditTarget) => formatOfTarget(worksheet, target),
    [worksheet],
  );

  /*
   * Add an instruction to the cover.
   *
   * The region is bound here rather than passed through the preview: the instruction
   * list is the only cover region whose length is the teacher's to decide
   * (§ `EditContext.coverLines`), so a region parameter would have exactly one legal
   * value. `useCallback` over a store action, like every other handler the preview
   * takes — `ItemBody` memoises on handler identity, so a fresh closure per render
   * would defeat the memo boundary for the whole sheet.
   */
  const addCoverInstruction = useCallback(
    (afterId?: string) => addCoverLine('instructions', afterId),
    [addCoverLine],
  );

  // The target's current text, so the toolbar can report what a selected *range*
  // carries rather than what the whole element does.
  const textOf = useCallback(
    (target: EditTarget) => textOfTarget(worksheet, target),
    [worksheet],
  );

  /*
   * Format the selected characters rather than the whole element.
   *
   * The toolbar speaks `TextFormat` (what an element overrides); a run carries a
   * `RunFormat`. `toRunPatch` drops the paragraph-only fields — alignment and spacing
   * cannot belong to three words inside a paragraph — and maps the bar's "clear this"
   * (`undefined`) onto the run patch's explicit `null`, which is the only way to say
   * "remove this attribute" in a patch that is spread over an existing run.
   */
  const handleFormatRuns = useCallback(
    (
      target: EditTarget,
      side: 'en' | 'zh',
      start: number,
      end: number,
      // `vertAlign` is run-only and has no place on `TextFormat` (§per-run formatting):
      // an element cannot sensibly be wholly subscript, so it rides as an extra field
      // rather than being added to the element type.
      patch: TextFormat & { vertAlign?: 'superscript' | 'subscript' },
    ) => {
      formatRuns(target, side, start, end, toRunPatch(patch));
    },
    [formatRuns],
  );

  // Masthead editing, bundled so it threads through one prop. A new field starts as
  // empty text, which the teacher then types into on the page.
  // The same four verbs for the page header and footer. They address different band
  // lists, so they are separate handler sets rather than one shared closure — but the
  // shape is identical, which is what lets one `BandEditor` serve all three surfaces.
  // One factory for both edges: they differ only in which band list they name, so two
  // hand-written copies would only be somewhere for the six verbs to drift apart.
  const edgeEditing = useCallback(
    (which: 'header' | 'footer') => ({
      onMove: (bandId: string, fieldId: string, zone: ZoneName, beforeId?: string) =>
        moveHeaderFooterField(which, bandId, fieldId, zone, beforeId),
      onEditField: (fieldId: string, text: BiText, side: BandFieldSide) =>
        setHeaderFooterFieldText(which, fieldId, side, text),
      onRemoveField: (fieldId: string) => removeHeaderFooterField(which, fieldId),
      onAddField: (bandId: string, zone: ZoneName) =>
        addHeaderFooterField(which, bandId, zone, createTextField()),
      // The scope comes from the sheet the click landed on, so a row added while looking
      // at page 1 of a document whose page 1 differs joins page 1's own list.
      onAddRow: (scope: BandScope) => addHeaderFooterBand(which, undefined, scope),
      onRemoveRow: (bandId: string) => removeHeaderFooterBand(which, bandId),
    }),
    [
      moveHeaderFooterField,
      setHeaderFooterFieldText,
      removeHeaderFooterField,
      addHeaderFooterField,
      addHeaderFooterBand,
      removeHeaderFooterBand,
    ],
  );

  const headerEditing = useMemo(() => edgeEditing('header'), [edgeEditing]);
  const footerEditing = useMemo(() => edgeEditing('footer'), [edgeEditing]);

  const bandEditing = useMemo(
    () => ({
      onMove: moveBandField,
      onEditField: (fieldId: string, text: BiText, side: BandFieldSide) =>
        setBandFieldText(fieldId, side, text),
      onRemoveField: removeBandField,
      onAddField: (bandId: string, zone: ZoneName) =>
        addBandField(bandId, zone, createTextField()),
      // The masthead has one list, so its scope is fixed — the argument is accepted and
      // ignored rather than the handler having a different shape from the other two.
      onAddRow: () => addBand(),
      onRemoveRow: removeBand,
    }),
    [moveBandField, setBandFieldText, removeBandField, addBandField, addBand, removeBand],
  );

  /*
   * Dragging on the page.
   *
   * One call for every case, and now a direct pass-through: with a single document
   * flow there is no home section to resolve and nothing to move "across", so this no
   * longer has to look anything up before delegating.
   */
  const handleReorder = reorderFlowItem;

  /*
   * Move a whole marquee selection in one drag.
   *
   * `movePage` is already exactly this verb — it orders a run of ids relative to an
   * anchor, in one commit, preserving document order among the members. It was written
   * for the page rail, where the run happens to be "a page", but nothing about it is
   * page-specific: a page was only ever a run of ids. So a bulk drag on the page reuses
   * it rather than adding a second way to reorder several things at once.
   *
   * The anchor is wrapped in a one-element array because the rail hands over a whole
   * page and picks an edge from it; with a single target both edges are that target.
   */
  const handleReorderMany = useCallback(
    (ids: string[], targetId: string, position: 'before' | 'after') => {
      movePage(ids, [targetId], position);
    },
    [movePage],
  );

  /*
   * Drop a question onto a page card — the way to reach a page that is off screen.
   * The run (never one id) lands at the end of the target page via `movePage`: one
   * commit, order preserved. A run already ending the page is a no-op, not a commit.
   */
  const handleDropItemsOnPage = useCallback(
    (itemIds: string[], target: PageComposition) => {
      const anchor = dropRunAnchor(itemIds, target);
      if (anchor) movePage(itemIds, [anchor], 'after');
      // A page that has no anchor at all — every id on it is moving, or it is the empty
      // first sheet, which can carry no break because nothing precedes it — is reached
      // by landing the run at the very front of the document instead.
      else if (itemIds.length > 0 && target.index === 0) moveToDocumentStart(itemIds);
    },
    [movePage, moveToDocumentStart],
  );

  // Editing text on the page also selects the question it belongs to, so the sidebar
  // follows along and shows the rest of that question's fields.
  const handleEdit = useCallback(
    (target: EditTarget, next: BiText) => {
      applyEdit(target, next);
      const owner = targetQuestionId(useWorksheetStore.getState().worksheet, target);
      if (owner) select(owner);
    },
    [applyEdit, select],
  );

  // Adding from the empty page: it appends, which is what an empty document wants.
  const handleAddFirstQuestion = useCallback(
    (typeId: string) => addQuestion(typeId),
    [addQuestion],
  );

  // Deleting a layout element from the page. A click knows only the element's own id,
  // which is now all removal needs — this used to have to find the owning section first.
  const handleDeleteLayout = removeLayoutElement;

  // Debounced autosave (§6).
  const [failedSaves, setFailedSaves] = useState(0);
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => {
      // Cleaned since it was armed (Clear saved documents): nothing to write back.
      if (!useWorksheetStore.getState().dirty) return;
      // Clean only if nothing changed during the write: an edit made meanwhile stays
      // unsaved (and sync keeps holding the document) until its own save lands.
      // The first save gives the document its origin id (k-0558); the editor then holds that value.
      const written = useWorksheetStore.getState().forSave(worksheet);
      worksheetStore.save(written).then(
        () => {
          if (useWorksheetStore.getState().worksheet === written) markSaved();
        },
        // A disk that was busy or full for a moment: tried again without waiting for another edit.
        () => {
          if (!stopped) retry = setTimeout(() => setFailedSaves((n) => n + 1), SAVE_RETRY_MS);
        },
      );
    }, 1200);
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(retry);
    };
  }, [worksheet, dirty, markSaved, failedSaves]);

  // Hidden or closed: unsaved edits are written at once; the web warns only if that write failed (k-0831).
  useEffect(() => attachSaveOnLeave(window, document, { prompt: !isDesktop() }), []);

  // The bank indexes this paper's autosaves late (the editor never shows its own rows):
  // let go on leaving or switching papers, so the start screen and 題庫 see the last save.
  const openId = worksheet.id;
  // ✦ Make diagrams (k-0764): the proposals this paper's runs left undecided come back (7 days, this computer).
  useEffect(() => {
    if (makeOn()) useMakeDiagrams.getState().load(openId);
  }, [openId]);
  useEffect(() => {
    holdBankDocument(openId);
    return () => holdBankDocument(undefined);
  }, [openId]);

  // Another tab saved this paper (its 題庫 screen: tags, a ✦ Fill): take the newer copy
  // in whole when nothing here is unsaved, else its tags plus a Reload warning
  // (`takeSavedElsewhere`), so this tab's next autosave cannot quietly put the older back.
  useEffect(() => {
    const stop = onDocumentSavedElsewhere((saved) => {
      takeSavedElsewhere(saved, (id) => worksheetStore.load(id));
    });
    return () => {
      stop();
      dismissNotice(SAVED_ELSEWHERE_NOTICE);
    };
  }, []);

  /*
   * Print preview is a class on `<body>`, not a prop threaded through the preview.
   *
   * The rules that strip the page down are the *print* rules, written once for both
   * `@media print` and `body.print-preview` (see `globals.css`). Driving it from one
   * class is what guarantees the preview shows what printing produces rather than a
   * second, separately-maintained impression of it — and it means a control added
   * later needs `data-print-hide` exactly once to be correct in both.
   */
  useEffect(() => {
    document.body.classList.toggle('print-preview', printPreview);
    return () => document.body.classList.remove('print-preview');
  }, [printPreview]);

  // Escape leaves the preview — the way out of any full-surface mode.
  useEffect(() => {
    if (!printPreview) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setPrintPreview(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [printPreview, setPrintPreview]);

  /*
   * ⌘S / Ctrl+S is Save now, as in Word: the save status says "Saved". Never the browser's
   * "Save page as…", read-only or not. Capture phase, because an open field on the page
   * stops its keys from bubbling; the field commits every keystroke, so what is in it is
   * already in the store.
   */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || !isSaveChord(event)) return;
      event.preventDefault();
      if (event.repeat) return;
      // A failed write leaves the paper dirty, and the status says "Not saved yet".
      save().catch(() => {});
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [save]);

  // Undo/redo shortcuts (§11.13).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = undoChord(event);
      if (!action) return;
      // A 題庫 drag shows a document the store does not hold; its layer swallows the key.
      if (isBankDragActive()) return;
      // While typing, ⌘Z belongs to the text field — it should take back a character,
      // not roll the whole document to its previous commit. Document-level undo
      // applies only when focus is outside a text field (a field on the page aside — below);
      // a focused checkbox or radio has no text to take back, so the document's undo runs.
      if (holdsTextUndo(document.activeElement)) return;
      event.preventDefault();
      if (action === 'redo') redo();
      else undo();
    };
    /*
     * A field open on the page is the exception: there ⌘Z is the document's undo too.
     *
     * The field commits every keystroke and repaints from the store, so the browser's
     * own text undo had nothing reliable to take back (in the desktop shell it often did
     * nothing at all), and a teacher had to click away before ⌘Z would work. Typing is
     * grouped into one step per run (`TYPING_PAUSE_MS` in the store), so this takes back
     * what was typed, and the field stays open. Capture phase, because the open field
     * stops its keys from bubbling to the page.
     */
    const onFieldKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || !isUndoRedoKey(event)) return;
      const active = document.activeElement;
      if (!(active instanceof HTMLElement && active.isContentEditable)) return;
      if (!active.closest('#print-root')) return;
      if (isBankDragActive()) return;
      event.preventDefault();
      event.stopPropagation();
      if (undoChord(event) === 'undo') undo();
      else redo();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keydown', onFieldKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keydown', onFieldKeyDown, true);
    };
  }, [undo, redo]);

  return (
    <div
      className="flex h-full flex-col bg-surface"
      // What the side panel takes from the window's right, for the fixed chrome that keeps
      // clear of it (zoom, selection bar, AI bar): 400 as a column, a 28 px strip when it is
      // closed or floats over the page (u-tctp).
      style={{ '--side-panel-w': `${columns.rightInset}px` } as React.CSSProperties}
    >
      <Toolbar
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenFiles={onOpenFiles}
        onBackToBank={onBackToBank}
        onClearAll={onClearAll}
        bodySheets={pages.length}
      />
      <PaperSetStrip onOpenDocument={onOpenDocument} />
      {readOnly && <NewerVersionNotice onOpenDocument={onOpenDocument} />}
      {/* Three columns: the add rail (how content gets on the page), the page itself
          (where it is edited), and the sidebar (structure and off-page fields). The
          rail sits on the left because that is where every creative tool puts its
          insert affordance, and because it must never be what gets pushed off-screen
          when the window narrows. */}
      <div className="flex min-h-0 flex-1">
        {/* Read-only has nothing to add; the page stays in print preview. The Marking
            scheme view shows the key, where nothing is added or moved: both rails are
            the paper's. */}
        {!readOnly && !keyView && <AddRail />}
        {/* The page rail sits beside the add rail rather than under it: both are
            full-height columns, and stacking them would give each half a screen —
            enough for neither a long insert menu nor a long document. */}
        {pageRailShown && (
          <div
            ref={pageRailRef}
            data-page-rail-place={columns.pageRail}
            // The width snaps; only the contents fade. Animating `width` resized the
            // page's scroller every frame, and the preview's ResizeObservers on it
            // re-measured each time — the rail stuttered and the sheet crawled sideways.
            // Where the window is too narrow for it (u-tctp) it stays a strip and opens
            // over the page, so opening it never squeezes the sheet.
            className={`zone-dark relative flex shrink-0 border-r border-line bg-surface ${
              columns.pageRail === 'floating' ? 'z-40' : 'overflow-hidden'
            }`}
            style={{ width: columns.pageRail === 'column' ? PAGE_RAIL_WIDTH : STRIP_WIDTH }}
          >
            <div
              className={`flex shrink-0 transition-opacity duration-200 ease-out-soft ${
                columns.pageRail === 'floating'
                  ? 'absolute inset-y-0 left-0 border-r border-line bg-surface shadow-xl'
                  : ''
              }`}
              style={{
                width: PAGE_RAIL_WIDTH,
                minWidth: PAGE_RAIL_WIDTH,
                opacity: columns.pageRail === 'strip' ? 0 : 1,
                pointerEvents: columns.pageRail === 'strip' ? 'none' : 'auto',
              }}
            >
              <PageRail
                pages={pages}
                cover={coverSheet}
                activeIndex={activePage}
                draggingItemIds={draggingItemIds}
                onDropItemsOnPage={handleDropItemsOnPage}
                onToggle={hidePageRail}
              />
            </div>
            <div
              className="absolute inset-0 flex items-start justify-center pt-3 transition-opacity duration-200 ease-out-soft"
              style={{
                opacity: columns.pageRail === 'strip' ? 1 : 0,
                pointerEvents: columns.pageRail === 'strip' ? 'auto' : 'none',
              }}
            >
              <button
                type="button"
                aria-label={rail.showRail}
                title={rail.showRail}
                onClick={showPageRail}
                className="flex cursor-pointer items-center justify-center rounded-lg p-1 text-ink-muted transition-[background-color,color,transform,scale] duration-150 ease-out-soft hover:bg-surface-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.97] pointer-coarse:min-h-11"
              >
                <ChevronRightIcon size={14} />
              </button>
            </div>
          </div>
        )}
        {/* `pt-14` rather than `pt-6`: the format toolbar docks inside the top of this
            scroller, and the reserved band is what keeps it off the paper instead of
            floating over the first lines of the document. The space is constant rather
            than appearing with the selection, because growing the padding on click
            would scroll the page under the pointer mid-edit. */}
        <div className="relative flex min-w-0 flex-1 flex-col">
          <main
            ref={scrollerRef}
            className="zone-dark scroll-slim min-h-0 flex-1 overflow-auto bg-desk px-6 pt-14"
            style={{ paddingBottom: bankReviewing ? 144 : 64 }}
          >
            {printJob ? (
              <PrintJobView job={printJob} />
            ) : keyView && wholeSetKey ? (
              <>
                <KeyScopeSwitch />
                <SetKeyPreview worksheets={wholeSetKey.papers} language={mode.language} />
              </>
            ) : keyView ? (
              <>
              <KeyScopeSwitch />
              {/* The key's watermark follows the paper's pages when they differ (k-0242). */}
              {keyPaperProbe && (
                <PaperSheetsProbe
                  worksheet={worksheet}
                  mode={keyPaperMode}
                  onSheets={setKeyPaperSheets}
                />
              )}
              <AnswerKeyPreview
                worksheet={worksheet}
                language={mode.language}
                paperSheets={keyPaperProbe ? keyPaperSheets : undefined}
                selectedQuestionId={selectedQuestionId}
                onSelectQuestion={select}
                onEdit={readOnly || printPreview ? undefined : handleEdit}
                // The paper's own tools (k-0638): an answer is edited here as on the paper.
                tools={{
                  onFormat: formatTarget,
                  onFormatRuns: handleFormatRuns,
                  onInsertBlank: insertBlank,
                  onInsertRuns: insertRuns,
                  onEmphasisWhole: emphasisWhole,
                  onInsertTab: insertTab,
                  onTabPreset: applyTabPreset,
                  formatOf,
                  textOf,
                  onDelete: deleteTarget,
                  onOpenBlock: setDrawingBlockId,
                  onResizeBlock: resizeBlock,
                  onResizeTableColumn: resizeTableColumn,
                  onResizeTableEdge: resizeTableEdge,
                  onResizeTableRow: setTableRowHeight,
                  onInsertTableRow: insertTableRow,
                  onRemoveTableRow: removeTableRow,
                  onInsertTableColumn: insertTableColumn,
                  onRemoveTableColumn: removeTableColumn,
                }}
              />
              </>
            ) : (
              <PreviewWithBankDrop
                worksheet={worksheet}
                mode={mode}
                selectedQuestionId={selectedQuestionId}
                onSelectQuestion={select}
                onEdit={handleEdit}
                onDelete={deleteTarget}
                onClearCells={clearCells}
                onDeleteQuestion={removeQuestion}
                onDeleteLayout={handleDeleteLayout}
                onLayoutSelectionChange={selectElement}
                onBulkDelete={removeMany}
                onBulkDuplicate={duplicateMany}
                onFormat={formatTarget}
                onFormatRuns={handleFormatRuns}
                onInsertBlank={insertBlank}
                onInsertRuns={insertRuns}
                onEmphasisWhole={emphasisWhole}
                onInsertTab={insertTab}
                onTabPreset={applyTabPreset}
                formatOf={formatOf}
                textOf={textOf}
                onResizeBlock={resizeBlock}
                onResizeRows={resizeLayoutElement}
                onResizeAnswerGraph={resizeAnswerGraph}
                onRemoveAnswerGraph={removeAnswerGraph}
                onResizeTableColumn={resizeTableColumn}
                onResizeTableEdge={resizeTableEdge}
                onResizeTableRow={setTableRowHeight}
                onInsertTableRow={insertTableRow}
                onRemoveTableRow={removeTableRow}
                onInsertTableColumn={insertTableColumn}
                onRemoveTableColumn={removeTableColumn}
                onAddCoverInstruction={addCoverInstruction}
                onRemoveCoverLine={removeCoverLine}
                onSplitRows={splitLayoutRows}
                onTrimQuestionAnswerSpace={trimQuestionAnswerSpace}
                onResolveFills={resolveAnswerSpaceFills}
                onOpenBlock={setDrawingBlockId}
                onReorder={handleReorder}
                onReorderMany={handleReorderMany}
                bandEditing={bandEditing}
                headerEditing={headerEditing}
                footerEditing={footerEditing}
                onAddQuestion={handleAddFirstQuestion}
                onOpenBank={openBank}
                onOpenSample={openSample}
                // `setPages` is referentially stable, which the preview's publish effect
                // depends on — a fresh closure each render would re-notify forever.
                onPagesChange={setPages}
                onDragItemChange={setDraggingItemIds}
              />
            )}
          </main>
          {hint.shown && <EditHint onDismiss={hint.dismiss} />}
          {!readOnly && <PasteOfferBar />}
        </div>
        {/* The sidebar is an inspector for editing; read-only has nothing to inspect with. */}
        {/* A column where the window has room (u-tctp, `columns.ts`); else a strip whose
            Show button opens it over the page. Always mounted, so its tab and the requests
            that open it (題庫, ✦ Write) live on while it is closed. */}
        {!readOnly && (
          <div
            data-side-panel-place={columns.sidePanel}
            className="relative flex shrink-0"
            style={{ width: columns.sidePanel === 'column' ? SIDE_PANEL_WIDTH : STRIP_WIDTH }}
          >
            {columns.sidePanel !== 'column' && (
              <div className="zone-dark flex w-full items-start justify-center border-l border-line bg-surface pt-3">
                <button
                  type="button"
                  aria-label={sidePanelText.show}
                  title={sidePanelText.show}
                  aria-expanded={columns.sidePanel === 'floating'}
                  onClick={columns.sidePanel === 'floating' ? hideSidePanel : showSidePanel}
                  className="flex cursor-pointer items-center justify-center rounded-lg p-1 text-ink-muted transition-[background-color,color,transform,scale] duration-150 ease-out-soft hover:bg-surface-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.97] pointer-coarse:min-h-11"
                >
                  <ChevronRightIcon size={14} className="rotate-180" />
                </button>
              </div>
            )}
            <div
              className={
                columns.sidePanel === 'column'
                  ? 'flex h-full w-full'
                  : columns.sidePanel === 'floating'
                    ? 'absolute inset-y-0 right-0 z-40 flex shadow-xl'
                    : 'hidden'
              }
              // Floating: the panel's own width, or the window less the add rail's edge on a phone.
              style={columns.sidePanel === 'floating' ? { width: `min(${SIDE_PANEL_WIDTH}px, 100vw - 24px)` } : undefined}
            >
              <Sidebar
                pages={pages}
                onOpenSettings={() => setSettingsOpen(true)}
                onOpenDocument={onOpenDocument}
                onHide={hideSidePanel}
                onReveal={showSidePanel}
                onStepAside={() => columns.sidePanelFloats && setSidePanelPeek(false)}
              />
            </div>
          </div>
        )}
      </div>

      {/* ⌘K, and the top bar's 🔍: find any command by name (k-0201). */}
      <CommandPalette />

      {settingsOpen && (
        <DocumentSettings
          // Keyed, so a second ⌘K request for another tab opens there.
          key={settingsAt ? `${settingsAt.tab}:${settingsAt.field ?? ''}` : 'setup'}
          initialTab={settingsAt?.tab}
          focusField={settingsAt?.field}
          onClose={() => {
            setSettingsOpen(false);
            setSettingsAt(undefined);
          }}
        />
      )}

      {/* Balance answer key (k-0802): Setup → Worksheet and ⌘K. */}
      <BalanceKeyHost />

      {/* The AI door: menu, run bar and ⌘J / Ctrl+J. */}
      <AiHost />
      <BankReviewBar />
      <BankDragLayer />

      {/* The drawing canvas, opened by double-clicking a diagram on the page.
          Rendered here rather than inside the sidebar's DiagramEditor because that panel
          only exists while its question is open — a diagram reached from the page has no
          panel mounted to host it. Edits commit through `replaceBlock`, which addresses
          the block by id and so needs no knowledge of which question owns it.
          `drawingBlock` is looked up fresh each render, so closing and reopening never
          resurrects stale geometry, and a block deleted while open simply unmounts. */}
      {drawingBlock &&
        (drawingBlock.diagram.flow ? (
          <FlowCanvas
            block={drawingBlock}
            onChange={(next, run) => commitInRun(run, () => replaceBlock(next.id, next))}
            onClose={() => setDrawingBlockId(undefined)}
          />
        ) : drawingBlock.diagram.forum ? (
          <ForumCanvas
            block={drawingBlock}
            onChange={(next, run) => commitInRun(run, () => replaceBlock(next.id, next))}
            onClose={() => setDrawingBlockId(undefined)}
          />
        ) : (
          <DiagramCanvas
            block={drawingBlock}
            onChange={(next, run) => commitInRun(run, () => replaceBlock(next.id, next))}
            onClose={() => setDrawingBlockId(undefined)}
            keysSuspended={drawAnswerOpen || recreateOpen || (makeOpen && drawingBlockId === undefined)}
          />
        ))}
      {/* ✦ Draw the answer's proposal (k-0654), over the canvas when it was opened from there. */}
      <DrawAnswerDialog />
      <RecreateDialog />
      {/* Hidden, not closed, while "Accept and edit" has the diagram editor open: its other proposals wait. */}
      <MakeDialog hidden={drawingBlockId !== undefined} />
    </div>
  );
}

/**
 * The page, with a 題庫 drag's provisional question drawn in its slot. Subscribes here,
 * not in `EditorApp`, so a slot change re-renders the page alone. The derived document
 * never leaves this component: autosave, undo and export read the store.
 */
function PreviewWithBankDrop(props: React.ComponentProps<typeof Preview>) {
  const ghost = useBankDrag((s) => s.ghost);
  const slot = useBankDrag((s) => s.slot);
  const { worksheet } = props;
  const dragging = Boolean(ghost && slot !== null);
  // The ✦ Write panel's AI drafts, where Accept would put them (k-0516 B). Not while a 題庫
  // drag shows its own (its slot is a gap of the paper without them), nor in print preview.
  const printPreview = useWorksheetStore((s) => s.printPreview);
  const readOnly = useWorksheetStore((s) => s.readOnly);
  const drafts = usePageDrafts(worksheet, dragging || printPreview || readOnly || Boolean(props.measureOnly));
  const shown = useMemo(
    () => (ghost && slot !== null ? provisionalWorksheet(worksheet, ghost, slot) : worksheet),
    [worksheet, ghost, slot],
  );
  if (drafts.layer) return <Preview {...props} worksheet={drafts.shown} ghosts={drafts.layer} />;
  return <Preview {...props} worksheet={shown} provisionalId={shown !== worksheet ? ghost?.id : undefined} />;
}

/**
 * The how-to-edit hint. It retires itself after a few seconds (or on dismiss): a
 * permanent instruction is a sign the interface failed to be obvious.
 *
 * It floats over the foot of the preview and takes no layout, so showing or dismissing
 * it never moves the page. Only the pill takes clicks; the page around it stays live.
 */
function useEditHint(hidden: boolean) {
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDismissed(true), 9000);
    return () => clearTimeout(timer);
  }, []);

  return { shown: !dismissed && !hidden, dismiss: () => setDismissed(true) };
}

