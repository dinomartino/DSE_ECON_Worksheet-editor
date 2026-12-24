import { describe, expect, it } from 'vitest';
import { bufferOf, makePdf, type PdfPageSpec } from './fixtures/pdfWriter';
import { MC, P1_COVER, STEMS, WRITTEN, mcPages, textPage as page, twoPaperPages } from './fixtures/twoPapers';
import { analyseLines, isPdfReadError, readPaste, readPdf, splitBundle, type ReadPaste } from './index';
import '@/test/pdfReady';

/**
 * One file holding Paper 1 and Paper 2 (u-wcy1). The layouts copy the school mock papers
 * that hold both (k-0655's corpus, kept off the repo); every word here is invented.
 */

async function pdf(pages: PdfPageSpec[]): Promise<ReadPaste> {
  const read = await readPdf(bufferOf(makePdf(pages)));
  if (isPdfReadError(read)) throw new Error(read.kind);
  return read;
}

describe('splitBundle: one file holding Paper 1 and Paper 2', () => {
  it('cuts at Paper 2’s cover: Paper 1 is untitled MC under a running header (DBS-style)', async () => {
    const read = await pdf(twoPaperPages());
    const bundle = splitBundle(read);
    expect(bundle?.map((p) => p.paper)).toEqual([1, 2]);
    const [p1, p2] = bundle!;
    const q1 = analyseLines(p1.questions).outline.questions;
    expect(q1.map((q) => [q.number, q.kind, q.options.length])).toEqual([1, 2, 3, 4, 5, 6].map((n) => [n, 'mc', 4]));
    // The cut goes to the top of Paper 2's cover page: its title lines leave Paper 1.
    expect(p1.questions.lines.some((l) => /PAPER 2|Question-Answer|MOCK-2026/.test(l.raw))).toBe(false);
    expect(p2.questions.lines[0].raw).toBe('MOCK-2026');
    const q2 = analyseLines(p2.questions).outline.questions;
    expect(q2.map((q) => [q.number, q.kind])).toEqual([1, 2, 3, 4].map((n) => [n, 'written']));
    expect(q2[1].parts).toHaveLength(2);
    expect([p1.pages, p2.pages]).toEqual([5, 3]);
    expect(p1.answers).toBeUndefined();
    expect(p2.answers).toBeUndefined();
    // Lines are renumbered from 0 in each paper.
    expect(p2.questions.lines.map((l) => l.i)).toEqual(p2.questions.lines.map((_, k) => k));
  });

  it('gives each paper the answers titled for it, wherever they are in the file (MST-style)', async () => {
    const read = await pdf([
      page(['2025-26 S6 Economics Mock Examination', 'ECONOMICS PAPER 1', 'There are 6 questions in this paper.']),
      ...mcPages(1, 6, (p) => `2025-26 S6 Economics Mock Exam Paper 1 ${p}`),
      page(['END OF PAPER']),
      page(['ECONOMICS PAPER 2', 'Question-Answer Book', 'This paper must be answered in English']),
      page(['Section A (44 marks)', ...WRITTEN[0], '', ...WRITTEN[1], '', ...WRITTEN[2]]),
      page(['END OF SECTION A']),
      page([
        '2025-26 S6 Economics Mock Examination ANSWER',
        'Paper 1: 30% Paper 2: 70%',
        'Paper 2 (Suggested Answers)',
        'Section A (44 marks)',
        '1. Commission raises the incentive to sell more (1)',
        '   It lowers the cost of watching effort (1)',
        '2(a) Limited liability (1)',
        '(b) To spread risk (1) by selling more kinds of goods (1)',
        '3. Its revenue falls less in a downturn (2)',
      ]),
      page(['2025-26 S6 Economics Mock Examination', 'Paper 1 (MC) (Suggested Answers)', '1. A  2. B  3. C', '4. D  5. A  6. B']),
    ]);
    const bundle = splitBundle(read);
    expect(bundle?.map((p) => p.paper)).toEqual([1, 2]);
    const [p1, p2] = bundle!;
    expect(analyseLines(p1.questions).outline.questions).toHaveLength(6);
    expect(analyseLines(p2.questions).outline.questions).toHaveLength(3);
    expect(p1.answers?.lines[0].raw).toBe('2025-26 S6 Economics Mock Examination');
    expect(p1.answers?.lines.some((l) => l.raw.startsWith('1. A'))).toBe(true);
    expect(p2.answers?.lines.map((l) => l.raw)).toContain('Paper 2 (Suggested Answers)');
    expect(p2.answers?.lines.some((l) => l.raw.startsWith('Paper 1 (MC)'))).toBe(false);
    // Paper 1's questions end at its last page; the answers are not read as more questions.
    expect(p1.questions.lines.some((l) => /Suggested Answers|PAPER 2/.test(l.raw))).toBe(false);
    expect([p1.pages, p2.pages]).toEqual([6, 4]);
  });

  it('cuts a scan read as text, page breaks for pages, when each cover names its paper', () => {
    const p1 = ['PAPER 1', 'ECONOMICS PAPER 1', ...[1, 2, 3, 4].flatMap((n) => MC(n, STEMS[n - 1]))];
    const p2 = ['PAPER 2', 'ECONOMICS PAPER 2', ...WRITTEN.flat()];
    const bundle = splitBundle(readPaste({ plain: [...p1, '\f' + p2[0], ...p2.slice(1)].join('\n') }));
    expect(bundle?.map((p) => [p.paper, analyseLines(p.questions).outline.questions.length, p.pages])).toEqual([
      [1, 4, 1],
      [2, 4, 1],
    ]);
  });

  it('puts Paper 2 first when the file does', async () => {
    const read = await pdf([
      page(['ECONOMICS PAPER 2', 'Question-Answer Book']),
      page(['Section A', ...WRITTEN[0], '', ...WRITTEN[1], '', ...WRITTEN[2]]),
      page(['ECONOMICS PAPER 1', 'Multiple-choice questions']),
      ...mcPages(1, 4, () => ''),
    ]);
    expect(splitBundle(read)?.map((p) => p.paper)).toEqual([2, 1]);
  });

  it('leaves one test with Section A MC and Section B written as one paper', async () => {
    const read = await pdf([
      page(['S4 First Term Examination', 'Section A: Multiple Choice Questions (25 marks)', ...MC(1, STEMS[0]), ...MC(2, STEMS[1])]),
      page([...MC(3, STEMS[2]), ...MC(4, STEMS[3]), 'End of Section A']),
      page(['Section B: Short questions (50 marks)', ...WRITTEN.flat(), 'End of Paper']),
    ]);
    expect(splitBundle(read)).toBeUndefined();
  });

  it('reads a marks table naming both papers as a table, not two titles', async () => {
    // "Paper 2" over "Paper 1  Total" (a cover's marks box, HTYC-style): two papers named
    // a line apart on one page are a table's rows, wherever the table sits.
    const read = await pdf([
      page(['Section A (50 marks)', ...WRITTEN[0], '', ...WRITTEN[1], '', ...WRITTEN[2]]),
      page(['Paper 2', 'Paper 1          Total', 'Section A   Section B', '', '', ...WRITTEN[3], '', '5. Explain what is meant by a free good. (2 marks)', '', '6. Explain ONE function of money. (2 marks)']),
    ]);
    expect(splitBundle(read)).toBeUndefined();
  });

  it('leaves Paper 1 whole when a page about Paper 1 follows it, or the weighting names both papers', async () => {
    const analysis = await pdf([P1_COVER, ...mcPages(1, 6, (p) => `Mock Paper 1 ${p}`), page(['-End of paper -']), page(['S6 Mock examinations (2025-2026) Paper 1 questions analysis', 'Q1  76%'])]);
    expect(splitBundle(analysis)).toBeUndefined();
    const weighting = await pdf([...mcPages(1, 6, () => ''), page(['Paper 1: 30% Paper 2: 70%', 'Marks of the mock exam'])]);
    expect(splitBundle(weighting)).toBeUndefined();
  });

  it('needs three numbered questions in each paper', async () => {
    const read = await pdf([...mcPages(1, 6, () => ''), page(['ECONOMICS PAPER 2', ...WRITTEN[0], '', ...WRITTEN[1]])]);
    expect(splitBundle(read)).toBeUndefined();
  });
});
