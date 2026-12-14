import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import '@/registry';
import v1Mcq from '@/test/corpus/v1-mcq.json';
import { createWorksheet } from '@/model/factories';
import { migrate } from '@/model/migrations';
import { documentShape } from '@/model/documentShape';
import { OPTION_LIST_INDENT, PAPER1_LIST_INDENTS } from '@/model/numbering';
import type { Worksheet } from '@/model/types';
import type { PdfPage } from '@/platform';

const printPage = vi.fn<() => Promise<void>>();
const savePdf = vi.fn<(path: string, page: PdfPage) => Promise<void>>();
vi.mock('@/platform', async (actual) => ({
  ...(await actual<typeof import('@/platform')>()),
  printPage: () => printPage(),
  savePdf: (path: string, page: PdfPage) => savePdf(path, page),
}));

const { PrintJobView, printJobPdf } = await import('./printJob');
type PrintJob = import('./printJob').PrintJob;
const { pdfPageBox } = await import('./printPdf');

/**
 * Every PDF is printed from a job's own sheets (k-0892, u-0eo5: a hovered question came out
 * grey in the PDF because the page being edited was what printed). The job is drawn read-only
 * in the page's place, printed, and the page given back.
 */
function harness() {
  const log: string[] = [];
  const handlers = new Map<string, Set<() => void>>();
  const deps = {
    show: vi.fn((job: PrintJob | undefined) => void log.push(job ? `show ${job.kind}` : 'page back')),
    root: { style: { setProperty: (name: string, value: string) => void log.push(`${name}=${value}`) } },
    settled: vi.fn(async () => void log.push('settled')),
    sheetCount: () => 3,
    listen: (type: string, handler: () => void) => {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type)!.add(handler);
      return () => void handlers.get(type)!.delete(handler);
    },
  };
  const fire = (type: string) => [...(handlers.get(type) ?? [])].forEach((handler) => handler());
  const listening = () => [...handlers.values()].reduce((sum, set) => sum + set.size, 0);
  return { log, deps, fire, listening };
}

const paperJob = (worksheet: Worksheet = createWorksheet()): PrintJob => ({
  kind: 'paper',
  worksheet,
  mode: { language: 'en', version: 'student', omitCover: true },
  label: 'Quiz 1',
});
const FILE = '/Users/t/Documents/Econ Worksheets/Quiz 1 (Student) (EN).pdf';

describe('printJobPdf', () => {
  beforeEach(() => {
    printPage.mockReset();
    savePdf.mockReset();
  });

  it('sets the @page box, shows the job, waits for its sheets, writes the file, gives the page back', async () => {
    const { log, deps, listening } = harness();
    savePdf.mockImplementation(async (path) => void log.push(`save ${path}`));
    expect(await printJobPdf(paperJob(), deps, FILE)).toEqual({ saved: FILE });
    expect(log).toEqual([
      '--print-size=A4',
      '--print-orientation=portrait',
      'show paper',
      'settled',
      `save ${FILE}`,
      'page back',
    ]);
    expect(savePdf.mock.calls[0][1]).toEqual(pdfPageBox(createWorksheet(), 3));
    expect(printPage).not.toHaveBeenCalled();
    expect(listening()).toBe(0);
  });

  it('keeps the job up until the file is written', async () => {
    const { deps } = harness();
    let finish: () => void = () => undefined;
    savePdf.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
    const pending = printJobPdf(paperJob(), deps, FILE);
    await vi.waitFor(() => expect(savePdf).toHaveBeenCalled());
    expect(deps.show).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'paper' }));
    finish();
    await pending;
    expect(deps.show).toHaveBeenLastCalledWith(undefined);
  });

  it('falls back to the print sheet when the engine cannot write the file, and says why', async () => {
    const { deps, fire, listening } = harness();
    savePdf.mockRejectedValue(new Error('ICoreWebView2_7 not supported'));
    printPage.mockImplementation(async () => fire('afterprint'));
    const outcome = await printJobPdf(paperJob(), deps, FILE);
    expect(outcome).toEqual({ printed: true, fallback: 'ICoreWebView2_7 not supported' });
    expect(printPage).toHaveBeenCalledTimes(1);
    expect(deps.show).toHaveBeenLastCalledWith(undefined);
    expect(listening()).toBe(0);
  });

  it('the print sheet: the page comes back on afterprint', async () => {
    const { deps, fire, listening } = harness();
    printPage.mockImplementation(async () => fire('afterprint')); // a blocking window.print
    expect(await printJobPdf(paperJob(), deps)).toEqual({ printed: true });
    expect(deps.show).toHaveBeenLastCalledWith(undefined);
    expect(listening()).toBe(0);
  });

  it('…or on the first input when no afterprint ever comes, after the print call returns', async () => {
    const { deps, fire, listening } = harness();
    printPage.mockResolvedValue(undefined);
    await printJobPdf(paperJob(), deps);
    expect(deps.show).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'paper' })); // still printing
    fire('pointerdown');
    expect(deps.show).toHaveBeenLastCalledWith(undefined);
    fire('keydown');
    expect(deps.show).toHaveBeenCalledTimes(2);
    expect(listening()).toBe(0);
  });

  it('a refused print (missing desktop permission) gives the page back and rejects', async () => {
    const { deps, listening } = harness();
    printPage.mockRejectedValue('webview.print not allowed');
    await expect(printJobPdf(paperJob(), deps)).rejects.toBe('webview.print not allowed');
    expect(deps.show).toHaveBeenLastCalledWith(undefined);
    expect(listening()).toBe(0);
  });

  it("an answer key prints at its paper's page box", async () => {
    const { deps } = harness();
    savePdf.mockResolvedValue(undefined);
    const worksheet: Worksheet = {
      ...createWorksheet(),
      pageSetup: { paper: 'Letter', orientation: 'landscape', margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
    };
    await printJobPdf({ kind: 'key', worksheet, language: 'zh', label: 'Quiz 1' }, deps, FILE);
    expect(savePdf.mock.calls[0][1]).toEqual(pdfPageBox(worksheet, 3));
  });
});

describe('PrintJobView', () => {
  const paper1 = () => migrate(structuredClone(v1Mcq)) as Worksheet;
  const sheetsOf = (markup: string) => markup.slice(markup.indexOf('id="print-root"'));
  const optionMarker = (left: number, hanging: number) => `left:${(left - hanging) / 20}pt`;

  it('draws the sheets inside an inert box: nothing on them can be hovered, focused or typed in', () => {
    const markup = renderToStaticMarkup(<PrintJobView job={paperJob(paper1())} />);
    const inert = markup.indexOf('inert=""');
    expect(inert).toBeGreaterThan(-1);
    expect(markup.indexOf('id="print-root"')).toBeGreaterThan(inert);
    // Read-only: no field on the sheets takes typing.
    expect(sheetsOf(markup)).not.toContain('contenteditable="true"');
  });

  it("lays an exam paper's lists out at the paper's own indents, as the editor's page does", () => {
    // Read-only sheets drew every paper at the default indents, so a Paper 1 printed its
    // options 12pt left of where the page being edited (and the .docx) put them.
    const worksheet = paper1();
    expect(documentShape(worksheet)).toBe('paper1');
    const sheets = sheetsOf(renderToStaticMarkup(<PrintJobView job={paperJob(worksheet)} />));
    expect(sheets).toContain(optionMarker(PAPER1_LIST_INDENTS.option.left, PAPER1_LIST_INDENTS.option.hanging));
    expect(sheets).not.toContain(optionMarker(OPTION_LIST_INDENT.left, OPTION_LIST_INDENT.hanging));
  });

  it("a key job draws the paper's answer key", () => {
    const markup = renderToStaticMarkup(
      <PrintJobView job={{ kind: 'key', worksheet: paper1(), language: 'en', label: 'Quiz 1' }} />,
    );
    expect(markup).toContain('data-answer-key');
    expect(markup.indexOf('id="print-root"')).toBeGreaterThan(markup.indexOf('inert=""'));
  });
});
