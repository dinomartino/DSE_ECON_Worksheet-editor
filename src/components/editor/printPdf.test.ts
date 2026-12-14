import { describe, expect, it, vi } from 'vitest';
import { createWorksheet } from '@/model/factories';
import type { OutputMode } from '@/model/types';
import { pdfPageBox, pdfPrintMode, printWorksheetPdf } from './printPdf';
import type { PrintJob } from './printJob';

/**
 * k-0892 (u-0eo5): the open paper's PDF is no longer the page being edited, put into print
 * state and printed. It is a print job: the paper (or its key) drawn read-only, as Preview
 * shows it, in the page's place for one print (`printJob.tsx`; its own tests pin the print's
 * steps). Here: what the editor does around it, and which job it hands over.
 */
function harness() {
  const log: string[] = [];
  const deps = {
    setMode: vi.fn((patch: Partial<OutputMode>) => void log.push(`mode ${JSON.stringify(patch)}`)),
    deselect: vi.fn(() => void log.push('deselect')),
    print: vi.fn(async (job: PrintJob, file?: string) => {
      log.push(`print ${job.kind}${file ? ` ${file}` : ''}`);
      return file ? { saved: file } : { printed: true as const };
    }),
  };
  return { log, deps };
}

const EN_STUDENT: OutputMode = { language: 'en', version: 'student' };
const FILE = '/Users/t/Documents/Econ Worksheets/Paper (Student) (EN).pdf';

describe('printWorksheetPdf', () => {
  it('deselects, sets the view, then hands the paper over as a print job', async () => {
    const { log, deps } = harness();
    const worksheet = createWorksheet();
    const outcome = await printWorksheetPdf(worksheet, { language: 'zh', version: 'teacher' }, deps, undefined, { label: 'Quiz 1' });
    expect(outcome).toEqual({ printed: true });
    expect(log).toEqual([
      'deselect',
      `mode ${JSON.stringify({ language: 'zh', version: 'teacher', omitCover: undefined, omitAnswerSpace: undefined })}`,
      'print paper',
    ]);
    expect(deps.print).toHaveBeenCalledTimes(1);
    expect(deps.print.mock.calls[0][0]).toEqual({
      kind: 'paper',
      worksheet,
      mode: pdfPrintMode({ language: 'zh', version: 'teacher' }),
      label: 'Quiz 1',
    });
  });

  it('clears a flag left by an earlier print rather than inheriting it', () => {
    const mode = pdfPrintMode(EN_STUDENT);
    expect('omitCover' in mode && mode.omitCover).toBe(undefined);
    expect('omitAnswerSpace' in mode && mode.omitAnswerSpace).toBe(undefined);
  });

  it('the "Include" flags go to the print\'s sheets, never to the editor\'s view', async () => {
    const { deps } = harness();
    await printWorksheetPdf(createWorksheet(), { ...EN_STUDENT, omitCover: true, omitAnswerSpace: true, variant: 'B' }, deps);
    // The view keeps the language, version and paper version the print used.
    expect(deps.setMode).toHaveBeenCalledTimes(1);
    expect(deps.setMode).toHaveBeenCalledWith({
      language: 'en',
      version: 'student',
      variant: 'B',
      omitCover: undefined,
      omitAnswerSpace: undefined,
    });
    const job = deps.print.mock.calls[0][0];
    expect(job.kind === 'paper' && job.mode).toEqual({
      language: 'en',
      version: 'student',
      variant: 'B',
      omitCover: true,
      omitAnswerSpace: true,
    });
  });

  it('the Marking scheme view prints the paper\'s key in the print\'s language', async () => {
    const { deps } = harness();
    const worksheet = createWorksheet();
    await printWorksheetPdf(worksheet, { language: 'zh', version: 'teacher' }, deps, undefined, { view: 'answerKey', label: 'Quiz 1' });
    expect(deps.print.mock.calls[0][0]).toEqual({ kind: 'key', worksheet, language: 'zh', label: 'Quiz 1' });
  });

  it('desktop: the chosen file goes to the job, and its outcome comes back', async () => {
    const { log, deps } = harness();
    expect(await printWorksheetPdf(createWorksheet(), EN_STUDENT, deps, FILE)).toEqual({ saved: FILE });
    expect(log.at(-1)).toBe(`print paper ${FILE}`);
  });

  it('a failed print rejects with its cause', async () => {
    const { deps } = harness();
    deps.print.mockRejectedValueOnce('webview.print not allowed');
    await expect(printWorksheetPdf(createWorksheet(), EN_STUDENT, deps)).rejects.toBe('webview.print not allowed');
  });
});

describe('pdfPageBox', () => {
  it('is the paper in portrait points, with the turn separate', () => {
    const a4 = pdfPageBox(createWorksheet(), 5);
    expect(a4.widthPt).toBeCloseTo(595.3, 1);
    expect(a4.heightPt).toBeCloseTo(841.9, 1);
    expect(a4.landscape).toBe(false);
    expect(a4.pages).toBe(5);
    const letter = pdfPageBox(
      {
        ...createWorksheet(),
        pageSetup: { paper: 'Letter', orientation: 'landscape', margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
      },
      2,
    );
    expect(letter).toEqual({ widthPt: 612, heightPt: 792, landscape: true, pages: 2 });
  });
});
