import { beforeEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeDocx, para } from '@/import/fixtures/docx';
import { bufferOf, makePdf, type PdfText } from '@/import/fixtures/pdfWriter';
import { twoPaperAnswersPdf, twoPaperPages, twoPaperPdf } from '@/import/fixtures/twoPapers';
import { analyseLines } from '@/import';
import { paperSetOf } from '@/model/paperSet';
import { addToOneBank, nextBankName } from '@/library/bankDocs';
import { createWorksheet } from '@/model/factories';
import type { McqQuestion, Question, StructuredQuestion, Worksheet } from '@/model/types';
import type { WorksheetStore } from '@/storage';
import { useWorksheetStore } from '@/store/worksheetStore';
import { resolveMessages } from '@/i18n/catalogue';
import { UiLanguageOverride } from '@/i18n/language';
import { createImportedDocuments, readPaperFile } from './fileImport';
import {
  NO_ANSWERS,
  NO_LINKS,
  OWN_ANSWERS,
  answerChoices,
  answerFilesOf,
  answerSource,
  answerSummary,
  bundleSetName,
  bundleSets,
  examineFile,
  inBatch,
  linkedAnswers,
  needsLinking,
  paperRead,
  paperReview,
  paperState,
  papersOf,
  sheetPinKey,
  type BatchFile,
  type Links,
} from './importBatch';
import { LinkStep } from './LinkStep';
import { IMPORT_MESSAGES } from './messages';
import { materialize, previewBase, previewItems } from './previewDoc';
import { ReviewLines } from './ReviewLines';
import { ReviewStep, answerRowText, undoFix } from './ReviewStep';
import { SaveAsStep } from './SaveAsStep';
import { SaveManyStep } from './SaveManyStep';
import '@/test/pdfReady';

// Invented papers and answer files only: the repo is public.

const en = resolveMessages(IMPORT_MESSAGES, 'en');
const zh = resolveMessages(IMPORT_MESSAGES, 'zh-HK');
const docx = (lines: string[]) => makeDocx({ body: lines.map((l) => para(l)).join('') });
const text = (runs: ReadonlyArray<{ text: string }> | undefined) => (runs ?? []).map((r) => r.text).join('');

/** S5 Test 1: Part A three MC (Q1 starred B in the paper), Part B two written. */
const TEST1 = [
  'Part A',
  '1.\tWhich of the following is a free good?',
  'A.\tAir in the countryside',
  '*B.\tBottled water',
  'C.\tA school textbook',
  'D.\tA cinema ticket',
  '2.\tWhich of the following is a stock concept?',
  'A.\tSavings in a bank account',
  'B.\tMonthly income',
  'C.\tDaily output',
  'D.\tAnnual exports',
  '3.\tA rise in the price of tea will',
  'A.\traise the demand for coffee.',
  'B.\tlower the supply of tea.',
  'C.\traise the demand for tea.',
  'D.\tlower the demand for coffee.',
  'Part B',
  '1.\tExplain what is meant by opportunity cost.\t(2 marks)',
  '2.\tMs Wong runs a bakery in Sha Tin.',
  '(a)\tExplain why the price of bread may rise.\t(2 marks)',
  '(b)\tState what happens to the fixed cost if the rent rises.\t(1 mark)',
];

/** Its answers: Q1 A (the paper says B), Q3 E (out of range), Part B Q2(b) left out. */
const TEST1_ANS = [
  'Marking Scheme',
  'Part A',
  '1. A\t2. D\t3. E',
  'Part B',
  '1.\tOpportunity cost is the highest-valued option forgone (1)',
  '\tIt is the cost of making a choice. (1)',
  '2(a)\tDemand for bread rises (1) so its price rises (1)',
];

/** S5 Test 2, a one-page PDF with two MC. */
function test2Pdf(): ArrayBuffer {
  const texts: PdfText[] = [];
  const q = (n: number, top: number, stem: string, options: string[]) => {
    texts.push({ text: `${n}.`, x: 42, y: top }, { text: stem, x: 66, y: top });
    options.forEach((o, k) => texts.push({ text: `${String.fromCharCode(65 + k)}.`, x: 66, y: top - 18 - k * 14 }, { text: o, x: 90, y: top - 18 - k * 14 }));
  };
  q(1, 760, 'Which of the following is a free good?', ['air', 'bread', 'tea', 'rice']);
  q(2, 640, 'Which of the following raises the supply of rice?', ['a lower wage', 'a higher tax', 'a flood', 'a drought']);
  return bufferOf(makePdf([{ texts }]));
}

const scanPdf = () => {
  const page = { images: [{ x: 20, y: 20, w: 555, h: 800 }] };
  return bufferOf(makePdf([page, page]));
};

async function readAll(files: Array<[string, ArrayBuffer | Promise<ArrayBuffer>]>): Promise<BatchFile[]> {
  const out: BatchFile[] = [];
  for (const [k, [name, bytes]] of files.entries()) out.push(examineFile(`f${k}`, name, await readPaperFile(name, await bytes)));
  return out;
}

const byName = (files: BatchFile[], name: string) => files.find((f) => f.name === name)!;

describe('several files: read, classify, pair', () => {
  it('reads each file, guesses its role with reasons, and suggests the answers for each paper', async () => {
    const files = await readAll([
      ['S5 Test 1.docx', docx(TEST1)],
      ['S5 Test 2.pdf', test2Pdf()],
      ['S5 Test 1 ans.docx', docx(TEST1_ANS)],
      ['S5 Test 2 ans.pdf', scanPdf()],
    ]);
    expect(files.map((f) => [f.name, f.outcome.kind, f.guess.role])).toEqual([
      ['S5 Test 1.docx', 'ok', 'questions'],
      ['S5 Test 2.pdf', 'ok', 'questions'],
      ['S5 Test 1 ans.docx', 'ok', 'answers'],
      ['S5 Test 2 ans.pdf', 'problem', 'answers'],
    ]);
    expect(byName(files, 'S5 Test 1 ans.docx').guess.reasons).toEqual(expect.arrayContaining(['nameSaysAnswers', 'keyEntries']));
    expect(needsLinking(files)).toBe(true);
    // The scanned answers file links nothing: it is no choice for any paper.
    expect(answerFilesOf(files, NO_LINKS).map((f) => f.name)).toEqual(['S5 Test 1 ans.docx']);
    expect(papersOf(files, NO_LINKS).map((f) => f.name)).toEqual(['S5 Test 1.docx', 'S5 Test 2.pdf']);
    expect(linkedAnswers(files, NO_LINKS)).toEqual({ f0: 'f2', f1: NO_ANSWERS });

    const html = renderToStaticMarkup(
      <LinkStep text={en} files={files} links={NO_LINKS} answers={linkedAnswers(files, NO_LINKS)} counts={{ f0: 5, f1: 2 }} onRole={() => {}} onAnswers={() => {}} onRemove={() => {}} />,
    );
    expect(html).toContain('name says answers · has an answer key');
    expect(html).toContain('The desktop app reads answers from a scan; here it links to no paper.');
    expect(html).toContain('2 pages');
    expect(html).toMatch(/aria-label="Answers from: S5 Test 1\.docx"[^>]*>.*?<option value="f2" selected="">S5 Test 1 ans\.docx<\/option>/);
    expect(html).toContain('aria-label="Leave S5 Test 2 ans.pdf out of the import"');
    const zhHtml = renderToStaticMarkup(
      <UiLanguageOverride.Provider value="zh-HK">
        <LinkStep text={zh} files={files} links={NO_LINKS} answers={linkedAnswers(files, NO_LINKS)} counts={{}} onRole={() => {}} onAnswers={() => {}} onRemove={() => {}} />
      </UiLanguageOverride.Provider>,
    );
    expect(zhHtml).toContain('答案來自');
    expect(zhHtml).toContain('桌面應用程式可從掃描檔讀取答案');
  });

  it('follows a relink, a role changed and a file removed', async () => {
    const files = await readAll([
      ['S5 Test 1.docx', docx(TEST1)],
      ['S5 Test 2.pdf', test2Pdf()],
      ['S5 Test 1 ans.docx', docx(TEST1_ANS)],
    ]);
    let links: Links = { ...NO_LINKS, answers: { f1: 'f2', f0: NO_ANSWERS } };
    expect(linkedAnswers(files, links)).toEqual({ f0: NO_ANSWERS, f1: 'f2' });
    // The answers file called a paper: three papers, no answers to pick.
    links = { ...NO_LINKS, roles: { f2: 'questions' } };
    expect(papersOf(files, links)).toHaveLength(3);
    expect(answerChoices(files[0], files, links)).toEqual([NO_ANSWERS]);
    // A paper said to hold its own answers may take them.
    links = { ...NO_LINKS, roles: { f1: 'both' } };
    expect(answerChoices(files[1], files, links)).toEqual([NO_ANSWERS, OWN_ANSWERS, 'f2']);
    links = { ...NO_LINKS, removed: ['f2'] };
    expect(linkedAnswers(files, links)).toEqual({ f0: NO_ANSWERS, f1: NO_ANSWERS });
  });

  it('lets one answers file serve two papers', async () => {
    const p1 = ['1.\tWhich of the following is a free good?', 'A.\tair', 'B.\tbread', 'C.\ttea', 'D.\trice'];
    const p2 = ['1.\tExplain what is meant by opportunity cost.\t(2 marks)'];
    const files = await readAll([
      ['2025-26 S5 mock paper I.docx', docx(p1)],
      ['2025-26 S5 mock paper II.docx', docx(p2)],
      ['2025-2026 S5 Mock marking scheme.docx', docx(['Paper 1', '1. C', 'Paper 2', '1.\tThe highest-valued option forgone (1)', '\tThe cost of a choice (1)'])],
    ]);
    const links = linkedAnswers(files, NO_LINKS);
    expect(links).toEqual({ f0: 'f2', f1: 'f2' });
    for (const paper of papersOf(files, NO_LINKS)) {
      const source = answerSource(paper, links[paper.id], files)!;
      const result = paperReview(paperRead(paper), paperState('auto'), source.sheet);
      const built = result.batch.builds.map(materialize) as Question[];
      if (paper.id === 'f0') expect((built[0] as McqQuestion).answerIndex).toBe(2);
      else expect((built[0] as StructuredQuestion).scheme?.routes[0].groups[0].points.map((p) => text(p.text.en))).toEqual(['The highest-valued option forgone', 'The cost of a choice']);
    }
  });

  it('splits a paper with its own answers after it, and applies them in the single-file flow', async () => {
    const files = await readAll([
      ['Quiz 3.docx', docx([...TEST1.slice(16), '-- End of Paper --', 'Answers:', '1.\tThe value of the best option given up (1)', '\tIt is a cost. (1)', '2(a)\tDemand rises (1) so price rises (1)', '(b)\tIt rises. (1)'])],
    ]);
    expect(files[0].guess.role).toBe('both');
    expect(needsLinking(files)).toBe(false);
    expect(linkedAnswers(files, NO_LINKS)).toEqual({ f0: OWN_ANSWERS });
    const source = answerSource(files[0], OWN_ANSWERS, files)!;
    const result = paperReview(paperRead(files[0]), paperState('auto'), source.sheet);
    expect(result.analysis.outline.questions).toHaveLength(2);
    expect(answerSummary(result, source.sheet)).toMatchObject({ mc: 0, schemes: 3, rows: [] });
  });
});

describe('one file holding Paper 1 and Paper 2 (u-wcy1)', () => {
  const NAME = 'Riverside 2026 Mock P1 & P2.pdf';

  it('offers it as two papers on the link screen, or as one when kept whole', async () => {
    const files = await readAll([[NAME, twoPaperPdf()]]);
    expect(files[0].parts?.map((p) => [p.id, p.name, p.bundle?.paper, p.outcome.pages])).toEqual([
      ['f0-p1', 'Riverside 2026 Mock P1 & P2 · Paper 1', 1, 5],
      ['f0-p2', 'Riverside 2026 Mock P1 & P2 · Paper 2', 2, 3],
    ]);
    // A single file that holds both papers still stops on the link screen, to offer them.
    expect(needsLinking(files)).toBe(true);
    const split = papersOf(inBatch(files, NO_LINKS), NO_LINKS);
    expect(split.map((f) => [f.id, analyseLines(paperRead(f)).outline.questions.map((q) => q.kind)])).toEqual([
      ['f0-p1', ['mc', 'mc', 'mc', 'mc', 'mc', 'mc']],
      ['f0-p2', ['written', 'written', 'written', 'written']],
    ]);
    expect(linkedAnswers(inBatch(files, NO_LINKS), NO_LINKS)).toEqual({ 'f0-p1': NO_ANSWERS, 'f0-p2': NO_ANSWERS });

    const whole: Links = { ...NO_LINKS, whole: ['f0'] };
    expect(papersOf(inBatch(files, whole), whole).map((f) => f.id)).toEqual(['f0']);
    // Called answers, it is one answers file; left out, neither paper comes in.
    const answers: Links = { ...NO_LINKS, roles: { f0: 'answers' } };
    expect(inBatch(files, answers).map((f) => f.id)).toEqual(['f0']);
    expect(papersOf(inBatch(files, answers), answers)).toEqual([]);
    const removed: Links = { ...NO_LINKS, removed: ['f0'] };
    expect(papersOf(inBatch(files, removed), removed)).toEqual([]);

    const link = (links: Links, text = en) =>
      renderToStaticMarkup(
        <LinkStep
          text={text}
          files={files}
          links={links}
          answers={linkedAnswers(inBatch(files, links), links)}
          counts={{ f0: 10, 'f0-p1': 6, 'f0-p2': 4 }}
          onRole={() => {}}
          onAnswers={() => {}}
          onRemove={() => {}}
          onWhole={() => {}}
        />,
      );
    const html = link(NO_LINKS);
    // One row under Files, saying so, with the way back; a row per paper under the answers.
    expect(html.match(/data-file=/g)).toHaveLength(1);
    expect(html).toContain(en.bundleSplit);
    expect(html).toContain(`>${en.bundleKeepWhole}</button>`);
    expect(html).toContain('10 questions');
    // Two question papers: the role is set once it is kept whole.
    expect(html).not.toContain('role="radiogroup"');
    expect(html.match(/data-paper=/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Answers from: Riverside 2026 Mock P1 &amp; P2 · Paper 2"');
    const kept = link(whole);
    expect(kept).toContain(en.bundleWhole);
    expect(kept).toContain(`>${en.bundleSplitAgain}</button>`);
    expect(kept).toContain('role="radiogroup"');
    expect(kept.match(/data-paper=/g)).toHaveLength(1);
    expect(link(NO_LINKS, zh)).toContain(zh.bundleSplit);
  });

  it('links one answers file for both papers to each, and each paper takes its own part', async () => {
    const files = await readAll([
      ['Riverside 2026 Mock Paper 1 _ Paper 2.pdf', twoPaperPdf()],
      ['Riverside 2026 Mock Paper 1 _ Paper 2 Ans.pdf', twoPaperAnswersPdf()],
    ]);
    expect(files[1].guess.role).toBe('answers');
    expect(files[1].parts).toBeUndefined();
    const all = inBatch(files, NO_LINKS);
    const links = linkedAnswers(all, NO_LINKS);
    expect(links).toEqual({ 'f0-p1': 'f1', 'f0-p2': 'f1' });
    const [p1, p2] = papersOf(all, NO_LINKS).map((paper) => {
      const source = answerSource(paper, links[paper.id], all)!;
      return paperReview(paperRead(paper), paperState('auto'), source.sheet).batch.builds.map(materialize) as Question[];
    });
    expect(p1.map((q) => (q as McqQuestion).answerIndex)).toEqual([1, 0, 2, 3, 1, 0]);
    // Paper 2's scheme is not read as explanations of Paper 1's MC.
    expect(p1.map((q) => [q.type, (q as McqQuestion).explanation])).toEqual(p1.map(() => ['mcq', undefined]));
    const q1 = p2[0] as StructuredQuestion;
    expect(q1.scheme?.routes[0].groups[0].points.map((p) => text(p.text.en))).toEqual([
      'Commission raises the incentive to sell more',
      'It lowers the cost of watching effort',
      'Staff share the risk of slow sales',
    ]);
  });

  it('keeps answers printed after each paper with that paper', async () => {
    const answered = makePdf([
      ...twoPaperPages(),
      {
        texts: ['Paper 2 (Suggested Answers)', '1. Commission raises the incentive to sell more (1)', '   It lowers the cost of watching effort (1)', '2(a) Limited liability (1)', '(b) To spread risk (1)', '3. Its revenue falls less in a downturn (2)'].map(
          (t, k) => ({ text: t.trimStart(), x: t.startsWith(' ') ? 68 : 50, y: 780 - 20 * k }),
        ),
      },
    ]);
    const files = await readAll([['Riverside 2026 Mock.pdf', bufferOf(answered)]]);
    const [p1, p2] = papersOf(inBatch(files, NO_LINKS), NO_LINKS);
    expect([p1.split?.answers, p2.guess.role]).toEqual([undefined, 'both']);
    expect(answerChoices(p2, inBatch(files, NO_LINKS), NO_LINKS)).toEqual([NO_ANSWERS, OWN_ANSWERS]);
    expect(linkedAnswers(inBatch(files, NO_LINKS), NO_LINKS)).toEqual({ 'f0-p1': NO_ANSWERS, 'f0-p2': OWN_ANSWERS });
    expect(analyseLines(paperRead(p2)).outline.questions).toHaveLength(4);
    const source = answerSource(p2, OWN_ANSWERS, inBatch(files, NO_LINKS))!;
    const result = paperReview(paperRead(p2), paperState('auto'), source.sheet);
    expect((result.batch.builds.map(materialize)[0] as StructuredQuestion).scheme?.routes[0].groups[0].points).toHaveLength(2);
  });
});

describe('one paper reviewed with its answers file', () => {
  async function test1() {
    const files = await readAll([
      ['S5 Test 1.docx', docx(TEST1)],
      ['S5 Test 1 ans.docx', docx(TEST1_ANS)],
    ]);
    const paper = files[0];
    const source = answerSource(paper, linkedAnswers(files, NO_LINKS)[paper.id], files)!;
    return { files, paper, source };
  }

  it('sets the answers and schemes first, and says what to check in words', async () => {
    const { paper, source } = await test1();
    const result = paperReview(paperRead(paper), paperState('auto'), source.sheet);
    const built = result.batch.builds.map(materialize) as Question[];
    expect((built[0] as McqQuestion).answerIndex).toBe(0); // the file's A wins over the paper's starred B
    expect((built[1] as McqQuestion).answerIndex).toBe(3);
    const q4 = built[3] as StructuredQuestion;
    expect(q4.scheme?.routes[0].groups[0].points.map((p) => [text(p.text.en), p.marks])).toEqual([
      ['Opportunity cost is the highest-valued option forgone', 1],
      ['It is the cost of making a choice.', 1],
    ]);
    const summary = answerSummary(result, source.sheet);
    expect(summary).toMatchObject({ mc: 3, mcSet: 2, schemes: 2 });
    expect(summary.rows.map((r) => answerRowText(en, r))).toEqual([
      'Q1 (Part A): the paper marks B, the answers file says A. Using A.',
      'Q3 (Part A): answer E, but the question has 4 options',
      'Q2(b) (Part B): no answer in the answers file',
    ]);
    expect(summary.rows.map((r) => answerRowText(zh, r))).toEqual([
      '第 1 題（A 部）：試卷標示 B，答案檔寫 A，現採用 A。',
      '第 3 題（A 部）：答案是 E，但題目只有 4 個選項',
      '第 2(b) 題（B 部）：答案檔沒有這題的答案',
    ]);
  });

  it('lets a teacher’s click win over the answers file, and settles that row', async () => {
    const { paper, source } = await test1();
    const first = paperReview(paperRead(paper), paperState('auto'), source.sheet).analysis.outline.questions[0];
    const state = { ...paperState('auto' as const), pins: [{ kind: 'answer' as const, line: first.start, index: 2 }], undo: ['pin' as const] };
    const result = paperReview(paperRead(paper), state, source.sheet);
    expect(result.analysis.outline.questions[0].answer).toEqual({ index: 2, from: 'pin' });
    expect(answerSummary(result, source.sheet).rows.map((r) => r.kind)).toEqual(['outOfRange', 'missingPart']);
  });

  it('shows each scheme as a badge on its question that leaves it out, and ⌘Z brings it back', async () => {
    const { paper, source } = await test1();
    const result = paperReview(paperRead(paper), paperState('auto'), source.sheet);
    const scheme = result.sheetPins.find((p) => p.kind === 'scheme' && p.part === 0)!;
    expect(scheme).toBeDefined();
    const html = renderToStaticMarkup(
      <ReviewStep text={en} result={result} state={paperState('auto')} update={() => {}} answers={{ name: 'S5 Test 1 ans.docx', summary: answerSummary(result, source.sheet) }} base={previewBase()} cache={new Map()} notify={() => {}} />,
    );
    expect(html).toContain('2 of 3 MC answers set from S5 Test 1 ans.docx · 2 marking schemes');
    expect(html).toContain('3 to check');
    expect(html).toContain('Scheme (a) ×');
    expect(html).toContain('aria-label="Scheme (a) from the answers file: leave it out"');
    // The scheme prints under its part, framed as teacher-only; no "Answer: A" line.
    expect(html).toContain('Teacher copy only');
    expect(html).toContain('Demand for bread rises');
    expect(html).not.toContain('Answer: A');

    const dropped = { ...paperState('auto'), dropped: [sheetPinKey(scheme)], undo: ['drop' as const] };
    const without = paperReview(paperRead(paper), dropped, source.sheet);
    expect(without.analysis.outline.questions[4].parts[0].scheme).toBeUndefined();
    expect(paperReview(paperRead(paper), undoFix(dropped), source.sheet).analysis.outline.questions[4].parts[0].scheme).toBeDefined();
  });

  it('keeps the preview and the line badges in the teacher’s language', async () => {
    const { paper, source } = await test1();
    const result = paperReview(paperRead(paper), paperState('auto'), source.sheet);
    const items = previewItems(previewBase(), result.analysis, result.preview, new Map());
    expect(items.flatMap((i) => i.nodes).some((n) => 'teacherOnly' in n && n.teacherOnly)).toBe(true);
    const html = renderToStaticMarkup(
      <ReviewLines
        rows={result.analysis.lines.map((line, i) => ({
          line,
          role: result.analysis.roles[i].role,
          pinned: false,
          pins: result.sheetPins.filter((p) => p.kind === 'scheme' && p.line === i),
          ...(result.sheetPins.some((p) => p.kind === 'scheme' && p.line === i) ? { pinLabels: [zh.schemeBadge] } : {}),
          flags: '',
        }))}
        scrollRef={{ current: null }}
        text={zh}
        onSelectLine={() => {}}
        onChip={() => {}}
        onRemovePin={() => {}}
      />,
    );
    expect(html).toContain('評卷參考 ×');
  });
});

describe('Save as for several papers', () => {
  beforeEach(() => useWorksheetStore.getState().replaceWorksheet(createWorksheet()));

  it('makes each paper with its answers, writes them one at a time, and opens the first', async () => {
    const files = await readAll([
      ['S5 Test 1.docx', docx(TEST1)],
      ['S5 Test 2.pdf', test2Pdf()],
      ['S5 Test 1 ans.docx', docx(TEST1_ANS)],
    ]);
    const links = linkedAnswers(files, NO_LINKS);
    const papers = papersOf(files, NO_LINKS).map((paper) => {
      const source = answerSource(paper, links[paper.id], files);
      return { batch: paperReview(paperRead(paper), paperState('auto'), source?.sheet).batch, documentType: 'classroom' as const, name: paper.name };
    });
    const opened: Worksheet[] = [];
    const saved: Worksheet[] = [];
    let writing = 0;
    const made = await createImportedDocuments(
      papers,
      (worksheet) => {
        opened.push(worksheet);
        useWorksheetStore.getState().replaceWorksheet(worksheet);
      },
      async (w) => {
        expect(writing).toBe(0);
        writing++;
        await new Promise((r) => setTimeout(r, 1));
        saved.push(w);
        writing--;
      },
    );
    expect(made.map((d) => [d.worksheet.name, d.questions])).toEqual([
      ['S5 Test 1.docx', 5],
      ['S5 Test 2.pdf', 2],
    ]);
    expect(opened.map((w) => w.name)).toEqual(['S5 Test 1.docx']);
    expect(saved.map((w) => w.name)).toEqual(['S5 Test 2.pdf', 'S5 Test 1.docx']);
    expect(useWorksheetStore.getState().worksheet.id).toBe(made[0].worksheet.id);
    const test1 = saved[1];
    expect((test1.questions[0] as McqQuestion).answerIndex).toBe(0);
    expect((test1.questions.find((q) => q.type === 'structured') as StructuredQuestion).scheme?.routes[0].groups[0].points).toHaveLength(2);
  });

  it('saves the two papers of one file as a Paper 1 and a Paper 2 in one set (u-wcy1)', async () => {
    const files = await readAll([['Riverside 2026 Mock Paper 1 _ Paper 2.pdf', twoPaperPdf()]]);
    const [p1, p2] = papersOf(inBatch(files, NO_LINKS), NO_LINKS);
    let n = 0;
    const mint = () => `set-${++n}`;
    expect(
      bundleSets(
        [
          { file: p1, type: 'paper1', name: 'Riverside 2026 Mock Paper 1' },
          { file: p2, type: 'lqMock', name: 'Riverside 2026 Mock Paper 2' },
        ],
        mint,
      ),
    ).toEqual([
      { id: 'set-1', name: 'Riverside 2026 Mock' },
      { id: 'set-1', name: 'Riverside 2026 Mock' },
    ]);
    // Named from the first paper's name, the paper numbers and what joined them taken out.
    expect(
      ['Riverside 2026 Mock P1 and P2 · Paper 1', 'EC Econ Paper 1 _ Paper 2 · Paper 2', 'S6_2026_Mock · Paper 1', '2026 Mock 卷一及卷二 · Paper 1', 'Paper 1'].map(bundleSetName),
    ).toEqual(['Riverside 2026 Mock', 'EC Econ', 'S6_2026_Mock', '2026 Mock', 'Paper 1']);
    // Saved otherwise (two classroom worksheets, or one paper alone), they are in no set.
    expect(bundleSets([{ file: p1, type: 'classroom', name: 'a' }, { file: p2, type: 'lqMock', name: 'b' }], mint)).toEqual([undefined, undefined]);
    expect(bundleSets([{ file: p2, type: 'lqMock', name: 'b' }], mint)).toEqual([undefined]);
    expect(bundleSets([{ file: files[0], type: 'paper1', name: 'a' }], mint)).toEqual([undefined]);

    const set = { id: 'set-9', name: 'Riverside 2026 Mock' };
    const papers = [p1, p2].map((paper, k) => ({
      batch: paperReview(paperRead(paper), paperState('auto')).batch,
      documentType: k === 0 ? ('paper1' as const) : ('lqMock' as const),
      name: paper.name,
      paperSet: set,
    }));
    const made = await createImportedDocuments(papers, (w) => useWorksheetStore.getState().replaceWorksheet(w), async () => {});
    expect(made.map((d) => [d.questions, paperSetOf(d.worksheet)])).toEqual([
      [6, set],
      [4, set],
    ]);
  });

  it('puts every paper’s questions into one bank for 題庫 only', async () => {
    const files = await readAll([
      ['S5 Test 1.docx', docx(TEST1)],
      ['S5 Test 2.pdf', test2Pdf()],
    ]);
    const map = new Map<string, Worksheet>();
    const store = {
      list: async () => [...map.values()].map((w) => ({ id: w.id, kind: w.kind, title: w.name ?? '', updatedAt: w.updatedAt })),
      load: async (id: string) => map.get(id),
      save: async (w: Worksheet) => void map.set(w.id, structuredClone(w)),
    } as unknown as WorksheetStore;
    const [first, second] = papersOf(files, NO_LINKS).map((p) => paperReview(paperRead(p), paperState('auto')).batch.builds.map(materialize) as Question[]);
    // No bank yet: one is made quietly, as the dialog does.
    const { bank, copied } = await addToOneBank([...first, ...second], { store, openDocId: '' });
    expect(copied).toBe(7);
    expect(map.get(bank.id)!.questions).toHaveLength(7);
    expect(map.get(bank.id)!.name).toBe(nextBankName([]));
    // Then that bank, never a second.
    const again = await addToOneBank(first, { store, openDocId: '' });
    expect(again.bank.id).toBe(bank.id);
    expect(map.size).toBe(1);
  });

  it('shows a row per paper with its suggested type, or the bank choice', () => {
    const papers = [
      { id: 'f0', fileName: 'S5 Test 1.docx', name: 'S5 Test 1', type: 'classroom' as const, suggested: 'classroom' as const, questions: 5, answered: 4 },
      { id: 'f1', fileName: 'Mock P1.pdf', name: 'Mock P1', type: 'classroom' as const, suggested: 'paper1' as const, questions: 2, answered: 0, misfit: undefined },
    ];
    const html = renderToStaticMarkup(
      <SaveManyStep text={en} papers={papers} bankOnly={false} onBankOnly={() => {}} onName={() => {}} onType={() => {}} onSubmit={() => {}} />,
    );
    expect(html).toContain('2 new papers');
    expect(html).toContain('5 questions · 4 with answers');
    expect(html).toContain('Paper 1 mock · MCQ (suggested)');
    expect(html).toContain('Nothing is saved until you press Save.');
    const bank = renderToStaticMarkup(
      <SaveManyStep text={en} papers={papers} bankOnly onBankOnly={() => {}} onName={() => {}} onType={() => {}} onSubmit={() => {}} />,
    );
    expect(bank).toContain('7 questions');
  });

  it('never asks which bank or for a bank name: 題庫 only goes to the one bank', () => {
    const papers = [{ id: 'f0', fileName: 'S5 Test 1.docx', name: 'S5 Test 1', type: 'classroom' as const, suggested: 'classroom' as const, questions: 5, answered: 4 }];
    const many = renderToStaticMarkup(<SaveManyStep text={en} papers={papers} bankOnly onBankOnly={() => {}} onName={() => {}} onType={() => {}} onSubmit={() => {}} />);
    const one = renderToStaticMarkup(
      <SaveAsStep text={en} destination="bank" suggested="classroom" onDestination={() => {}} name="S5 Test 1" onName={() => {}} questions={5} mc={3} language="en" onSubmit={() => {}} />,
    );
    for (const html of [many, one]) {
      expect(html).not.toContain('<select');
      expect(html).not.toMatch(/New bank|Which question bank/);
      // 題庫 takes no name: the empty slot does not fall through to the Name field.
      expect(html).not.toContain('aria-label="Name"');
    }
  });
});
