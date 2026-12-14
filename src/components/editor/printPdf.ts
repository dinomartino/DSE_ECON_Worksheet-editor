import { PAPER_SIZES, pageSetupOf, twipsToPt } from '@/model/page';
import type { OutputMode, Worksheet } from '@/model/types';
import type { PdfPage } from '@/platform';
import type { DocumentView } from '@/store/worksheetStore';
import type { PrintJob } from './printJob';

/**
 * PDF export: the engine's print of read-only sheets (§ PDF export uses print CSS). The open
 * paper is not printed from the page being edited: for the length of one print the page shows
 * the paper as Preview does, freshly drawn and inert (`printJob.tsx`, `PrintJobView`), and that
 * is what the engine prints (k-0892). Whatever the editor was doing (a hovered or selected
 * question, a caret, a field's lines only drawn while it is typed in, a ✦ Write draft) is not on
 * those sheets, so it cannot reach the PDF.
 *
 * Language, version and paper version become the editor's view and stay — the page shows what
 * was printed, as the toolbar's own switches would. The "Include" flags belong to the print
 * alone: the print's sheets carry them, the editor's view never does.
 *
 * Desktop passes a `file`: the sheets are printed straight to it (`savePdf`), no print sheet.
 * If the engine cannot, the sheet opens instead.
 */
export interface PrintDeps {
  setMode: (patch: Partial<OutputMode>) => void;
  /** Clear the selection, so the paper is not left selected under the print. */
  deselect: () => void;
  /** Show the job's own sheets, print them, give the page back (`printJobPdf`). */
  print: (job: PrintJob, file?: string) => Promise<PdfOutcome>;
}

/** The mode a PDF prints with: every key set, so a flag from the last print cannot linger. */
export function pdfPrintMode(mode: OutputMode): OutputMode {
  return {
    language: mode.language,
    version: mode.version,
    variant: mode.variant,
    omitCover: mode.omitCover || undefined,
    omitAnswerSpace: mode.omitAnswerSpace || undefined,
  };
}

/** The paper as the native print takes it: portrait points, the turn, the sheet count. */
export function pdfPageBox(worksheet: Worksheet, pages: number): PdfPage {
  const setup = pageSetupOf(worksheet);
  const { width, height } = PAPER_SIZES[setup.paper] ?? PAPER_SIZES.A4;
  return {
    widthPt: twipsToPt(width),
    heightPt: twipsToPt(height),
    landscape: setup.orientation === 'landscape',
    pages,
  };
}

/**
 * What happened: the file was written, or the print sheet opened — with, when a file
 * was asked for, why it could not be written directly.
 */
export type PdfOutcome = { saved: string } | { printed: true; fallback?: string };

/** What one Export → PDF of the open paper prints: its paper, or its marking scheme. */
export function paperPrintJob(worksheet: Worksheet, mode: OutputMode, view: DocumentView, label: string): PrintJob {
  return view === 'answerKey'
    ? { kind: 'key', worksheet, language: mode.language, label }
    : { kind: 'paper', worksheet, mode: pdfPrintMode(mode), label };
}

export async function printWorksheetPdf(
  worksheet: Worksheet,
  mode: OutputMode,
  deps: PrintDeps,
  file?: string,
  { view = 'paper', label = '' }: { view?: DocumentView; label?: string } = {},
): Promise<PdfOutcome> {
  deps.deselect();
  // The view follows the print; the "Include" flags stay with the print's own sheets.
  deps.setMode({
    language: mode.language,
    version: mode.version,
    variant: mode.variant,
    omitCover: undefined,
    omitAnswerSpace: undefined,
  });
  return deps.print(paperPrintJob(worksheet, mode, view, label), file);
}

/**
 * Resolve once `#print-root` has stopped changing: the same sheet count and text for a
 * few frames running. A language switch re-measures and re-packs over several frames;
 * printing mid-way would capture a transient packing. Capped, so it cannot hang.
 */
export function sheetsSettled(doc: Document = document, maxFrames = 90): Promise<void> {
  return new Promise((resolve) => {
    let last = '';
    let stable = 0;
    let frames = 0;
    const tick = () => {
      const root = doc.getElementById('print-root');
      const signature = root
        ? `${root.querySelectorAll('[data-page-index]').length}:${root.textContent?.length ?? 0}:${root.scrollHeight}`
        : '';
      stable = signature === last ? stable + 1 : 0;
      last = signature;
      frames += 1;
      if (stable >= 3 || frames >= maxFrames) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
