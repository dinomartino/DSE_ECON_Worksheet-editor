'use client';

import { useMemo, useState } from 'react';
import { create } from 'zustand';
import { CoverageReportSheets, reportPageBox } from '@/components/ai/CoverageReportSheets';
import type { ReportLanguage } from '@/coverage/language';
import type { CoverageResult } from '@/coverage/result';
import { Preview, type PageComposition } from '@/components/preview/Preview';
import { AnswerKeyPreview } from '@/components/preview/AnswerKeyPreview';
import { PaperSheetsProbe } from '@/components/preview/PageCountProbe';
import { SetKeyPreview } from '@/components/preview/SetKeyPreview';
import { useMessages } from '@/i18n/language';
import { pageSetupOf } from '@/model/page';
import { docxWatermarkPlan } from '@/model/watermark';
import type { LanguageMode, OutputMode, PageSetup, Worksheet } from '@/model/types';
import { printPage, savePdf, type PdfPage, type PdfStamp } from '@/platform';
import { exportOrigin, pdfStamp } from '@/export/origin';
import { pdfPageBox, pdfPrintMode, sheetsSettled, type PdfOutcome, type PrintDeps } from './printPdf';
import { PRINT_JOB_MESSAGES } from './printJob.messages';

/**
 * Every PDF the editor makes (k-0299 step C, Export → Whole set → PDF; the open paper and its
 * marking scheme too since k-0892, `printWorksheetPdf`).
 *
 * A PDF is the engine's print of `#print-root` (§ PDF export uses print CSS), and the page
 * holds one document. So for the length of one print the editor's page shows the job
 * instead, read-only and inert as Preview shows it (`PrintJobView`, in place of the editor's
 * own sheets), and gives the page back after it. The editor's own sheets are never printed:
 * their hover, selection, caret and editing lines (u-0eo5) cannot reach a PDF. Nothing is
 * edited, saved or added to the undo history.
 */
export type PrintJob =
  | { kind: 'paper'; worksheet: Worksheet; mode: OutputMode; label: string }
  /** One paper's marking scheme, as the Marking scheme view shows it. */
  | { kind: 'key'; worksheet: Worksheet; language: LanguageMode; label: string }
  | { kind: 'setKey'; worksheets: Worksheet[]; language: LanguageMode; label: string }
  /** The syllabus coverage report (k-0489): its own sheets, portrait, the paper's page size;
   *  `text` is the language of its own words (k-0503), the paper's when absent. */
  | {
      kind: 'coverage';
      coverage: CoverageResult;
      label: string;
      text?: ReportLanguage;
      /** The checked paper's origin id (k-0558), for the PDF's metadata; absent = none. */
      originId?: string;
    };

export const usePrintJob = create<{ job?: PrintJob; setJob: (job?: PrintJob) => void }>((set) => ({
  setJob: (job) => set({ job }),
}));

/** The page the job prints at: its first document's, or the report's own (portrait). */
function jobPage(job: PrintJob): { setup: Pick<PageSetup, 'paper' | 'orientation'>; box: (pages: number) => PdfPage } {
  if (job.kind === 'coverage') {
    return { setup: { paper: job.coverage.pageSize, orientation: 'portrait' }, box: (pages) => reportPageBox(job.coverage.pageSize, pages) };
  }
  const worksheet = job.kind === 'setKey' ? job.worksheets[0] : job.worksheet;
  return { setup: pageSetupOf(worksheet), box: (pages) => pdfPageBox(worksheet, pages) };
}

/** The job's PDF metadata (k-0558): its first document's origin and title; a report's paper's id. */
export function jobStamp(job: PrintJob): PdfStamp {
  if (job.kind === 'coverage') {
    return { origin: exportOrigin({ originId: job.originId }), ...(job.coverage.title ? { title: job.coverage.title } : {}) };
  }
  if (job.kind === 'paper') return pdfStamp(job.worksheet, job.mode.language);
  if (job.kind === 'key') return pdfStamp(job.worksheet, job.language);
  return pdfStamp(job.worksheets[0], job.language);
}

/**
 * What the page shows while a job prints. The sheets sit in an inert box that takes Preview's
 * rules (`[data-print-job]` in `globals.css`, beside `.print-preview`): nothing on them can be
 * hovered, focused, selected or typed in, even with the pointer resting where a question is.
 */
export function PrintJobView({ job }: { job: PrintJob }) {
  const m = useMessages(PRINT_JOB_MESSAGES);
  return (
    <div data-print-job>
      <p
        data-print-hide
        role="status"
        className="mx-auto mb-4 w-fit rounded-lg bg-surface px-3 py-1.5 text-[12.5px] font-medium text-ink shadow-sm ring-1 ring-line"
      >
        {m.printing(job.label)}
      </p>
      <div inert>
        {job.kind === 'paper' ? (
          <Preview worksheet={job.worksheet} mode={pdfPrintMode(job.mode)} />
        ) : job.kind === 'key' ? (
          <KeyJobSheets worksheet={job.worksheet} language={job.language} />
        ) : job.kind === 'coverage' ? (
          <CoverageReportSheets coverage={job.coverage} text={job.text} />
        ) : (
          <SetKeyPreview worksheets={job.worksheets} language={job.language} zoomControl={false} />
        )}
      </div>
    </div>
  );
}

/**
 * A paper's marking scheme as the Marking scheme view draws it (`EditorApp`): where the
 * watermark is on some of the paper's sheets only, the key's follow them (k-0242), so the
 * paper is measured first and the key drawn once its sheets are known (the print waits for it).
 */
function KeyJobSheets({ worksheet, language }: { worksheet: Worksheet; language: LanguageMode }) {
  const probe = docxWatermarkPlan(worksheet) === 'some';
  const paperMode = useMemo<OutputMode>(() => ({ language, version: 'student' }), [language]);
  const [paperSheets, setPaperSheets] = useState<PageComposition[] | undefined>();
  return (
    <>
      {probe && <PaperSheetsProbe worksheet={worksheet} mode={paperMode} onSheets={setPaperSheets} />}
      {(!probe || paperSheets) && (
        <AnswerKeyPreview worksheet={worksheet} language={language} paperSheets={probe ? paperSheets : undefined} />
      )}
    </>
  );
}

/** What `printJobPdf` needs from the page. */
export interface JobDeps {
  show: (job: PrintJob | undefined) => void;
  /** Where `--print-size` / `--print-orientation` are written (`@page` reads them). */
  root: { style: { setProperty: (name: string, value: string) => void } };
  /** Resolves once the job's sheets are drawn and have stopped changing. */
  settled: () => Promise<void>;
  /** How many sheets the job's `#print-root` holds once settled: the PDF's page count. */
  sheetCount: () => number;
  /** Subscribe to a window event; returns the unsubscribe. */
  listen: (type: string, handler: () => void) => () => void;
}

/**
 * Print one job: shown, settled, then written to `file` (desktop, no print sheet) or handed
 * to the print sheet. The page is given back once the file is written, or once the sheet is
 * done (`afterprint`; else the first input after it: the sheet is modal, so the first input
 * after the call is the print finished).
 */
export async function printJobPdf(job: PrintJob, deps: JobDeps, file?: string): Promise<PdfOutcome> {
  const { setup, box } = jobPage(job);
  deps.root.style.setProperty('--print-size', setup.paper);
  deps.root.style.setProperty('--print-orientation', setup.orientation);
  deps.show(job);
  await deps.settled();
  const offs: Array<() => void> = [];
  const restore = () => {
    offs.splice(0).forEach((off) => off());
    deps.show(undefined);
  };
  let fallback: string | undefined;
  if (file !== undefined) {
    try {
      await savePdf(file, box(deps.sheetCount()), jobStamp(job));
      restore();
      return { saved: file };
    } catch (cause) {
      fallback = cause instanceof Error ? cause.message : String(cause);
    }
  }
  offs.push(deps.listen('afterprint', restore));
  try {
    await printPage();
  } catch (cause) {
    restore();
    throw cause;
  }
  if (offs.length > 0) offs.push(deps.listen('pointerdown', restore), deps.listen('keydown', restore));
  return fallback === undefined ? { printed: true } : { printed: true, fallback };
}

/** The page's side of a job: the job store, `#print-root`, and the window's events. */
export function browserJobDeps(): JobDeps {
  return {
    show: (job) => usePrintJob.getState().setJob(job),
    root: document.documentElement,
    // The job's own sheets first (not the editor's, still on the page for a frame), then
    // its fonts, then quiet: a paper mounted from cold paginates over many frames.
    settled: async () => {
      for (let frame = 0; frame < 300 && !document.querySelector('[data-print-job] #print-root'); frame += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      await document.fonts?.ready;
      await sheetsSettled(document, 300);
    },
    sheetCount: () => document.querySelectorAll('[data-print-job] #print-root [data-page-index] > .paper').length,
    listen: (type, handler) => {
      window.addEventListener(type, handler, { capture: true });
      return () => window.removeEventListener(type, handler, { capture: true });
    },
  };
}

/** The open paper's Export → PDF (`printWorksheetPdf`), printed as a job on this page. */
export function browserPrintDeps(setMode: PrintDeps['setMode'], deselect: PrintDeps['deselect']): PrintDeps {
  return { setMode, deselect, print: (job, file) => printJobPdf(job, browserJobDeps(), file) };
}
