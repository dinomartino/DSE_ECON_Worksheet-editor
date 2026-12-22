'use client';
import { OWN_KEY_AI_ENABLED } from '@/platform/ownKeyAi';

import { useCallback, useEffect, useState } from 'react';
import type { LanguageMode, OutputMode, VersionMode } from '@/model/types';
import { useWorksheetStore, type DocumentView } from '@/store/worksheetStore';
import { downloadWorksheetFile, worksheetTitle } from '@/storage';
import { isDesktop, revealFile, revealLabel } from '@/platform';
import { Button, IconButton, Segmented } from '@/components/ui';
import { WatermarkButton } from '@/components/watermark/WatermarkButton';
import { ChevronRightIcon, DownloadIcon, PageSetupIcon, RedoIcon, SearchIcon, SettingsIcon, UndoIcon } from '@/components/ui/icons';
import { Menu } from '@/components/ui/Menu';
import { Dialog } from '@/components/ui/Dialog';
import { AppMark } from '@/components/ui/AppMark';
import { DocumentName } from './DocumentName';
import { ExportDialog } from './ExportDialog';
import { withOpenOrigin } from './exportOrigin';
import { printWorksheetPdf } from './printPdf';
import { browserJobDeps, browserPrintDeps, printJobPdf, usePrintJob, type PrintJob } from './printJob';
import { EXPORT_MESSAGES } from './ExportDialog.messages';
import { isWholeSet, useSetMembers, useSetPapers } from './setMembers';
import type { FolderTarget } from '@/platform';
import { useUpdateStore } from '@/desktop/updateStore';
import { ExportPaperCheck } from './ExportPaperCheck';
import { PaperSummaryBar } from './PaperSummaryBar';
import { SaveStatus } from './SaveStatus';
import { offerToSaveSettings } from '@/components/savedSettings/offer';
import { hasCoverSheet } from './sheets';
import { FeedbackDialog } from '@/components/feedback/FeedbackDialog';
import { WhatsNewDialog } from '@/components/whatsNew/WhatsNewDialog';
import { DevReportDialog, useDevReportAvailable } from '@/devReport/DevReportDialog';
import { DEV_REPORT_MESSAGES } from '@/devReport/devReport.messages';
import { describeDocument } from '@/feedback/feedback';
import { useAppDialogs } from '@/store/appDialogs';
import { useSyncFolderChosen } from '@/sync/syncView';
import { holdHistoryNotices, type NoticeAction, type NoticeTone } from '@/store/notices';
import { useNotices } from '@/components/ui/NoticeLayer';
import { useSettingsSections } from '@/settings/sections';
import { McpChip } from '@/components/mcp/McpChip';
import { fillVerbFor, toolbarSettingsEntries } from '@/components/translate/translateMenu';
import { openAi } from '@/assist/menuStore';
import { collectTexts } from '@/model/textWalk';
import { AiButton } from '@/components/ai/AiButton';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage, useMessages } from '@/i18n/language';
import { TOOLBAR_MESSAGES } from './Toolbar.messages';
import { useShortcutLabel } from '@/components/ui/useShortcutLabel';
import { requestSetup, useEditorRequests } from './editorRequests';
import { openCommandPalette } from './CommandPalette';
import { COMMAND_PALETTE_MESSAGES } from './CommandPalette.messages';
import type { ExportFormat, ExportWhat } from './exportSession';

/**
 * `[mark] Econ Studio › name`: one button home to the start screen, the editor's only route
 * there. Below 1680px the word and chevron fold away, the mark keeps the label: the room
 * goes to the document's name, which a teacher does need (k-0762).
 */
export function HomeCrumb({ onOpenFiles }: { onOpenFiles: () => void }) {
  // Not a hook: tests call this as a plain function. The Toolbar that renders it subscribes.
  const m = resolveMessages(TOOLBAR_MESSAGES, uiLanguage());
  return (
    <nav aria-label={m.breadcrumb} className="flex min-w-0 items-center gap-1">
      <button
        type="button"
        aria-label={m.home}
        title={m.home}
        onClick={onOpenFiles}
        className="flex shrink-0 cursor-pointer items-center gap-2 rounded-md p-1 text-[13px] font-medium text-ink-muted transition-[background-color,color,scale] duration-150 ease-out-soft hover:bg-surface-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.97] min-[1680px]:pr-2"
      >
        {/* The app's own face, shared with the browser tab (`src/app/icon.svg`). */}
        <span className="flex text-ink">
          <AppMark size={22} />
        </span>
        {/* i18n-ignore: brand */}
        <span className="hidden min-[1680px]:inline">Econ Studio</span>
      </button>
      <ChevronRightIcon size={13} className="hidden shrink-0 text-ink-subtle min-[1680px]:block" />
      <DocumentName />
    </nav>
  );
}

/**
 * Output controls, export actions and persistence (§5.4, §6, §7).
 *
 * Grouped by what the control is *for* — what the document says (language/version),
 * then what to do with it (export). Previously nine buttons of identical weight sat
 * in two rows, so "Export .docx" was as easy to miss as "Open .json"; export is the
 * point of the app and is now the only filled button on screen.
 */
export function Toolbar({
  onOpenSettings,
  onOpenFiles,
  onBackToBank,
  onClearAll,
  bodySheets,
}: {
  onOpenSettings: () => void;
  /** Sheets the preview paginated the body into, cover excluded; 0 = not yet measured. */
  bodySheets?: number;
  /** Show the start screen: the saved-worksheet list, and the new-document form. */
  onOpenFiles: () => void;
  /** Present when the document was opened from a bank question: back to that place in the bank. */
  onBackToBank?: () => void;
  /** Delete every saved document, this one included, and show the (empty) start screen. */
  onClearAll: () => Promise<void>;
}) {
  const m = useMessages(TOOLBAR_MESSAGES);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const mode = useWorksheetStore((s) => s.mode);
  const setMode = useWorksheetStore((s) => s.setMode);
  const documentView = useWorksheetStore((s) => s.documentView);
  const setDocumentView = useWorksheetStore((s) => s.setDocumentView);
  const undo = useWorksheetStore((s) => s.undo);
  const redo = useWorksheetStore((s) => s.redo);
  const past = useWorksheetStore((s) => s.past);
  const future = useWorksheetStore((s) => s.future);
  const save = useWorksheetStore((s) => s.save);
  const saveKey = useShortcutLabel('S');
  const paletteKey = useShortcutLabel('K');
  const pm = useMessages(COMMAND_PALETTE_MESSAGES);
  const select = useWorksheetStore((s) => s.select);
  const printPreview = useWorksheetStore((s) => s.printPreview);
  const setPrintPreview = useWorksheetStore((s) => s.setPrintPreview);
  const readOnly = useWorksheetStore((s) => s.readOnly);
  // The open paper's set, for Export → Whole set (k-0299 step C).
  const setPapers = useSetPapers();
  const em = useMessages(EXPORT_MESSAGES);

  const notices = useNotices();
  const [confirmingClear, setConfirmingClear] = useState(false);
  // Clear detaches a storage folder (`clearSavedLibrary`); the confirm says so.
  const syncFolder = useSyncFolderChosen();
  const [exporting, setExporting] = useState(false);
  // Where ⌘K's Export entries open the dialog (`requestExport`); the toolbar's own button
  // opens on .docx.
  const [exportAt, setExportAt] = useState<{ format: ExportFormat; what?: ExportWhat } | undefined>();
  // Stable, so the dialog does not re-focus its panel on every store update.
  const closeExport = useCallback(() => {
    setExporting(false);
    setExportAt(undefined);
  }, []);
  const [feedback, setFeedback] = useState(false);
  const closeFeedback = useCallback(() => setFeedback(false), []);
  const [whatsNew, setWhatsNew] = useState(false);
  const closeWhatsNew = useCallback(() => setWhatsNew(false), []);
  // Export for troubleshooting (u-tu9w): develop builds only.
  const devReportShown = useDevReportAvailable();
  const devReportWords = useMessages(DEV_REPORT_MESSAGES);
  const [devReport, setDevReport] = useState(false);
  const closeDevReport = useCallback(() => setDevReport(false), []);
  // ⌘K asks for these dialogs (`editorRequests`); subscribed, so a request is an event.
  useEffect(
    () =>
      useEditorRequests.subscribe((state, previous) => {
        if (state.export && state.export !== previous.export) {
          setExportAt({ format: state.export.format, what: state.export.what });
          setExporting(true);
        }
        if (state.whatsNew !== previous.whatsNew) setWhatsNew(true);
        if (state.feedback !== previous.feedback) setFeedback(true);
        if (state.devReport !== previous.devReport) setDevReport(true);
      }),
    [],
  );

  /** A result, in the app's notice stack; one with a reveal (a convenience) fades later. */
  const flash = (message: string, action?: NoticeAction, tone: NoticeTone = 'success') =>
    notices.notify({ id: 'toolbar-result', tone, body: message, actions: action ? [action] : undefined, autoHide: true });
  // Failures stay until closed or until the next attempt clears them.
  const setError = (message: string | undefined) => {
    if (message === undefined) notices.dismiss('toolbar-error');
    else notices.notify({ id: 'toolbar-error', tone: 'error', body: message });
  };

  const appVersion = useUpdateStore((s) => s.current);

  // An action tied to one commit (Undo) goes as soon as history moves past it, and with
  // the editor: on Home it would undo a document no longer on screen, which never saves.
  useEffect(
    () =>
      holdHistoryNotices((onMove) =>
        useWorksheetStore.subscribe((state, prev) => {
          if (state.worksheet !== prev.worksheet) onMove();
        }),
      ),
    [],
  );
  /** Export is a component-owned dialog: it closes before the AI menu opens. */
  const aiFromExport = (finding: 'untranslated' | 'terminology') => {
    setExporting(false);
    const preselect = finding === 'terminology' ? 'check.terms' : fillVerbFor(collectTexts(worksheet), mode.language);
    openAi({ scope: { kind: 'paper' }, preselect });
  };
  const desktop = isDesktop();
  const hasSettings = useSettingsSections({ desktop }).length > 0;
  const settingsItems = toolbarSettingsEntries({
    hasSettings,
    settingsHint: desktop ? (/Mac/.test(navigator.platform) ? '⌘,' : 'Ctrl+,') : undefined,
  }).map((entry) => ({
    ...entry,
    icon: <SettingsIcon size={15} />,
    onSelect: () => useAppDialogs.getState().openSettings(),
  }));

  /** A ready update surfaces in the banner; every other outcome is said here. */
  const handleCheckUpdates = async () => {
    const status = await useUpdateStore.getState().check();
    const found = useUpdateStore.getState().available;
    if (status === 'current') flash(m.latest(appVersion ?? ''), undefined, 'info');
    else if (status === 'failed') flash(m.checkFailed, undefined, 'warning');
    else if (status === 'downloading') flash(m.downloading(String(found)), undefined, 'info');
  };

  /** Desktop only: a saved file's path becomes a one-click reveal. */
  const revealAction = (path: string | undefined): NoticeAction | undefined =>
    path === undefined
      ? undefined
      : { label: revealLabel(), run: () => void revealFile(path).catch(() => undefined) };

  const handleDownloadJson = async (message?: string) => {
    try {
      const saved = await downloadWorksheetFile(worksheet);
      // A cancelled save sheet or picker wrote nothing, so there is nothing to report.
      if (!saved) return;
      if (message) flash(message, revealAction(saved.path));
      else if (saved.path !== undefined) flash(m.savedCopy, revealAction(saved.path));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : m.downloadFailed);
    }
  };

  /**
   * After an export that worked: offer to save the settings of the paper that was exported
   * (k-0998), so the next worksheet starts from them. Quiet, and mostly nothing (`offer.ts`).
   */
  const offerSettings = () => {
    if (!readOnly) offerToSaveSettings(worksheet, mode.language, notices.notify);
  };

  /** The Export dialog wrote its files; it reports here so the status line and reveal match. */
  const handleExported = (message: string, path?: string) => {
    setError(undefined);
    flash(message, revealAction(path));
    offerSettings();
  };

  /**
   * PDF, from the Export dialog once it has closed.
   *
   * There is no server to render on, so this drives the engine's own print — whose
   * "Save as PDF" destination every desktop platform provides — over real paginated
   * sheets: the paper (or its key) drawn as Preview shows it, read-only, for the length of
   * the print (`printWorksheetPdf`, k-0892). Never the page being edited: a hovered or
   * selected question, a caret or a ✦ Write draft is not on those sheets (u-0eo5).
   *
   * Desktop hands over the `file` its save sheet chose: the page is printed straight
   * to it and reported like a `.docx`, with the reveal. Should that fail, the print
   * sheet opens instead and the status line says why.
   */
  const handlePrint = (printMode: OutputMode, file?: string, view: DocumentView = 'paper') => {
    setError(undefined);
    // The page then shows what was printed: the paper, or its key. It stays, like the
    // language and version a print switches to.
    setDocumentView(view);
    // The key asked for is this paper's, not the Whole set's (k-0299 step C).
    if (view === 'answerKey') useSetMembers.getState().setKeyScope('paper');
    const deps = browserPrintDeps(setMode, () => select(undefined));
    // The PDF carries the document's origin id in its hidden metadata (k-0558).
    printWorksheetPdf(withOpenOrigin(worksheet), printMode, deps, file, { view, label: worksheetTitle(worksheet) })
      .then((outcome) => {
        if ('saved' in outcome) flash(m.exportedPdf, revealAction(outcome.saved));
        else if (outcome.fallback !== undefined) {
          // Kept (not flashed): the sheet is modal and would outlast a transient line.
          setError(m.pdfFallback(outcome.fallback));
          return;
        }
        offerSettings();
      })
      .catch((cause: unknown) =>
        setError(m.printFailed(cause instanceof Error ? cause.message : String(cause))),
      );
  };

  /**
   * Export → Whole set as PDF, desktop (k-0299 step C): each paper, then the set's marking
   * scheme, printed straight into the folder the dialog asked for, one after another. The
   * page shows each in turn and is given back at the end; a failure stops the run and says
   * how far it got.
   */
  const handlePrintSet = (jobs: Array<{ job: PrintJob; fileName: string }>, folder: FolderTarget) => {
    setError(undefined);
    select(undefined);
    void (async () => {
      let done = 0;
      let last: string | undefined;
      try {
        for (const { job, fileName } of jobs) {
          const path = await folder.pathFor!(fileName);
          const outcome = await printJobPdf(job, browserJobDeps(), path);
          if (!('saved' in outcome)) throw new Error(outcome.fallback ?? m.printFailed(''));
          last = outcome.saved;
          done += 1;
        }
        flash(em.savedSetPdfs(done), last ? revealAction(last) : undefined);
        offerSettings();
      } catch (cause) {
        usePrintJob.getState().setJob(undefined);
        setError(em.setPdfStopped(done, jobs.length, cause instanceof Error ? cause.message : String(cause)));
      }
    })();
  };

  /**
   * Forget every saved document and start over.
   *
   * A worksheet lives in `localStorage`, not in the build — which is what makes one
   * survive a dev-server restart. That is the intended behaviour and also the only way
   * to get genuinely clean state when a stored document is the thing being debugged.
   *
   * Irreversible, and there is no server-side copy, so it is confirmed rather than
   * offered as a plain menu item, and the dialog points at "Download .json" as the way
   * to keep a copy first.
   *
   * It ends on the **start screen**, not on a fresh blank document: having just emptied
   * the list, dropping the teacher into an untitled worksheet would put them straight
   * back into a document they did not ask to start, with no sign the clear had done
   * anything. The empty list is the honest result. Not through `onOpenFiles`: that
   * leave saves unsaved edits, which would put the open document straight back.
   */
  const handleClearAll = async () => {
    setConfirmingClear(false);
    setError(undefined);
    try {
      await onClearAll();
    } catch {
      setError(m.clearFailed);
    }
  };

  return (
    <div className="zone-dark relative border-b border-line bg-surface px-4 py-2.5">
      {/* One row from `lg` up: nothing wraps, so the document name is the one thing that
          gives — it shortens in the middle (full name in its tooltip, and in the field a
          click or tap opens). Below `lg` the row may wrap. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 whitespace-nowrap lg:flex-nowrap min-[1680px]:gap-x-3">
        {/* The mark carries the app and the way home; the name beside it is the
            *document's* — what the `.docx` downloads as. */}
        <HomeCrumb onOpenFiles={onOpenFiles} />
        {onBackToBank && (
          <button
            type="button"
            data-print-hide
            data-back-to-bank
            title={m.backToBankTitle}
            aria-label={m.backToBank}
            onClick={onBackToBank}
            className="shrink-0 cursor-pointer rounded-md border border-line-strong px-2 py-1 text-[12.5px] text-ink-muted transition-colors duration-150 ease-out-soft hover:bg-surface-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            ← <span className="min-[1680px]:hidden">{m.bankShort}</span><span className="hidden min-[1680px]:inline">{m.backToBank}</span>
          </button>
        )}

        <span className="h-6 w-px shrink-0 bg-line" />

        <Segmented
          label={m.language}
          value={mode.language}
          onChange={(language) => setMode({ language: language as LanguageMode })}
          options={[
            { value: 'en', label: 'EN', title: m.langEn },
            { value: 'zh', label: '中文', title: m.langZh },
            { value: 'bilingual', label: 'EN+中', title: m.langBoth },
          ]}
        />

        <span className="h-5 w-px shrink-0 bg-line" />

        {/* Three views of one document. The Marking scheme is the answer key on its own
            sheets; choosing it keeps `mode.version`, so Student/Teacher comes back as it was. */}
        <Segmented
          label={m.version}
          value={documentView === 'answerKey' ? 'answerKey' : mode.version}
          onChange={(next) => {
            if (next === 'answerKey') {
              setDocumentView('answerKey');
              return;
            }
            setDocumentView('paper');
            setMode({ version: next as VersionMode });
          }}
          options={[
            { value: 'student', label: m.student, title: m.studentTitle },
            { value: 'teacher', label: m.teacher, title: m.teacherTitle },
            { value: 'answerKey', label: m.markingScheme, title: m.markingSchemeTitle },
          ]}
        />

        {/*
          Edit or look. A switch rather than a button because the two states are equal
          and permanent: a button has to label the *other* state ("Preview" while
          editing, "Editing" while previewing), which reads as an instruction and leaves
          the current mode unnamed. A segmented control names both and shows which one
          you are in — the same reason Language and Version use it, and why this sits
          with them among the view controls rather than beside the export actions.
        */}
        <span className="h-5 w-px shrink-0 bg-line" />

        <Segmented
          label={m.pageMode}
          value={printPreview ? 'preview' : 'edit'}
          onChange={(next) => setPrintPreview(next === 'preview')}
          options={[
            {
              value: 'edit',
              label: m.edit,
              title: readOnly ? m.editReadOnly : m.editTitle,
              disabled: readOnly,
            },
            {
              value: 'preview',
              label: m.preview,
              title: m.previewTitle,
            },
          ]}
        />

        <span className="h-6 w-px shrink-0 bg-line" />

        <span className="flex shrink-0 items-center gap-0.5">
          <IconButton label={m.undo} size="md" onClick={undo} disabled={past.length === 0}>
            <UndoIcon />
          </IconButton>
          <IconButton label={m.redo} size="md" onClick={redo} disabled={future.length === 0}>
            <RedoIcon />
          </IconButton>
        </span>

        {/* Page setup, title, header and footer. On the bar rather than in the sidebar
            because they are decisions about the document as a whole, made once — the
            sidebar is for the content being worked on now. Icon-only below 1680px, where
            the document's name needs the room more (k-0762). */}
        <Button
          variant="subtle"
          onClick={onOpenSettings}
          disabled={readOnly}
          aria-label={m.setup}
          title={m.setupTitle}
        >
          <PageSetupIcon size={15} />
          <span className="hidden min-[1680px]:inline">{m.setup}</span>
        </Button>

        {/* The watermark: one click on or off, the arrow picks another saved one (k-0242). */}
        <WatermarkButton disabled={readOnly} />

        {/* Status sits with the document, not with the actions. */}
        <span className="ml-auto flex shrink-0 items-center gap-2 text-[11px] text-ink-muted">
          {/* Status, not selection: the summary is facts about the document, so it
              stays in the grey family — the accent is reserved for interaction. */}
          <PaperSummaryBar
            worksheet={worksheet}
            language={mode.language}
            pages={bodySheets ? bodySheets + (hasCoverSheet(worksheet, mode) ? 1 : 0) : undefined}
            // The target lives on Setup's Paper plan tab (k-0760).
            onOpen={readOnly ? undefined : () => requestSetup('plan')}
          />
          <SaveStatus />
          <McpChip />
        </span>

        {/* Every AI tool behind one door (⌘J); the untranslated count rides on it. */}
        {/* ⌘K's command search, for a touch screen with no keyboard (k-0201). */}
        <IconButton label={`${pm.open} (${paletteKey})`} size="md" onClick={openCommandPalette}>
          <SearchIcon size={16} />
        </IconButton>

        <AiButton />

        {/* One Export action, the bar's only filled button: .docx to keep editing, PDF to
            print or send, .json to keep the worksheet itself. The format is chosen
            inside, beside what it applies to, rather than as look-alike buttons here. */}
        <Button variant="primary" onClick={() => setExporting(true)} title={m.exportTitle}>
          <DownloadIcon size={15} />
          {m.exportButton}
        </Button>

        <Menu
          label={m.menu}
          items={[
            ...(readOnly ? [] : [{ label: m.saveNow, hint: saveKey, onSelect: () => void save().catch(() => {}) }]),
            ...(isDesktop()
              ? [
                  {
                    label: m.checkUpdates,
                    hint: appVersion ? `v${appVersion}` : undefined,
                    onSelect: () => void handleCheckUpdates(),
                  },
                ]
              : []),
            ...settingsItems,
            { label: m.whatsNew, onSelect: () => setWhatsNew(true) },
            { label: m.sendFeedback, onSelect: () => setFeedback(true) },
            ...(devReportShown ? [{ label: devReportWords.menuItem, onSelect: () => setDevReport(true) }] : []),
            {
              label: m.clearSaved,
              onSelect: () => setConfirmingClear(true),
              danger: true,
              separated: true,
            },
          ]}
        />

      </div>

      {exporting && (
        <ExportDialog
          worksheet={worksheet}
          mode={mode}
          initialFormat={exportAt?.format}
          // Export follows the view: from the Marking scheme it opens on the answer key.
          initialWhat={exportAt?.what ?? (documentView === 'answerKey' ? 'answerKey' : 'paper')}
          onClose={closeExport}
          onExported={handleExported}
          onPrint={handlePrint}
          wholeSet={isWholeSet(setPapers) ? setPapers : undefined}
          onPrintSet={handlePrintSet}
          checks={(choice) => (
            <ExportPaperCheck
              worksheet={worksheet}
              shown={mode}
              bodySheets={bodySheets}
              choice={choice}
              // No ✦ AI in this build (a release or main build): no link to a menu that will not open.
              onOpenAi={readOnly || !OWN_KEY_AI_ENABLED ? undefined : aiFromExport}
            />
          )}
        />
      )}

      {whatsNew && <WhatsNewDialog onClose={closeWhatsNew} />}
      {devReport && <DevReportDialog onClose={closeDevReport} />}
      {feedback && (
        <FeedbackDialog
          onClose={closeFeedback}
          language={mode.language}
          document={describeDocument(worksheet)}
          worksheet={worksheet}
        />
      )}

      {/* Confirmed rather than immediate: this is the one action in the app that
          destroys work with no undo and no copy anywhere else. The dialog says how many
          documents are at stake and offers the download first, because "save a copy"
          is the thing a teacher wants the moment they read the warning. */}
      {confirmingClear && (
        <Dialog
          title={m.clearTitle}
          description={m.clearDescription(isDesktop())}
          width={460}
          onClose={() => setConfirmingClear(false)}
          footer={
            <div className="flex items-center justify-end gap-2">
              <Button
                variant="subtle"
                onClick={() => void handleDownloadJson(m.downloadedCopy)}
              >
                {m.downloadFirst}
              </Button>
              <Button variant="subtle" onClick={() => setConfirmingClear(false)}>
                {m.cancel}
              </Button>
              {/* Filled, not the `danger` variant. That one is deliberately quiet — it
                  recedes until hovered, which is right for a row's ✕ but wrong here:
                  this is the confirming action of a destructive dialog and has to read
                  as destructive *at rest*, or it looks like the same weight as Cancel. */}
              <button
                type="button"
                onClick={() => void handleClearAll()}
                className="inline-flex h-[34px] cursor-pointer items-center justify-center rounded-lg border border-transparent bg-danger px-3 text-[13px] font-medium text-on-danger shadow-sm transition-[background-color,border-color,color,opacity,transform,scale,filter] duration-150 ease-out-soft hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger focus-visible:ring-offset-2 focus-visible:ring-offset-surface active:scale-[0.97]"
              >
                {m.clearEverything}
              </button>
            </div>
          }
        >
          <p className="text-[13px] leading-relaxed text-ink-subtle">
            {m.clearBody(isDesktop())}
          </p>
          {syncFolder && (
            <p className="mt-2 text-[13px] leading-relaxed text-ink-subtle">
              {m.clearDetaches}
            </p>
          )}
          <p className="mt-2 text-[13px] leading-relaxed text-ink-subtle">
            {m.clearKept}
          </p>
        </Dialog>
      )}
    </div>
  );
}
