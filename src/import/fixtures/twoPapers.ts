import { bufferOf, makePdf, type PdfPageSpec, type PdfText } from './pdfWriter';

/**
 * Invented pages laid out as the school mock papers that print Paper 1 and Paper 2 in one
 * PDF (u-wcy1; k-0655's corpus, kept off the repo). Every word is made up.
 */

/** A page: lines from the top, indented by their leading spaces; a running header at the foot. */
export function textPage(lines: string[], foot?: string): PdfPageSpec {
  const texts: PdfText[] = lines.map((line, k) => ({ text: line.trimStart(), x: 50 + 6 * (line.length - line.trimStart().length), y: 780 - 20 * k }));
  if (foot) texts.push({ text: foot, x: 200, y: 34, size: 9 });
  return { texts };
}

export const MC = (n: number, stem: string) => [`${n}. ${stem}`, '    A. it rises', '    B. it falls', '    C. it stays the same', '    D. it cannot be told'];
export const STEMS = [
  'What happens to the price of tea when its demand rises?',
  'What happens to output when a firm adds workers to a fixed plant?',
  'What happens to imports when the Hong Kong dollar rises?',
  'What happens to saving when the interest rate rises?',
  'What happens to the money supply when banks hold more reserves?',
  'What happens to employment when a minimum wage is set below the market wage?',
];
/** MC `from`–`to`, two a page, pages numbered from 2 in the running header. */
export const mcPages = (from: number, to: number, foot: (page: number) => string) => {
  const out: PdfPageSpec[] = [];
  for (let n = from, p = 2; n <= to; n += 2, p++) out.push(textPage([...MC(n, STEMS[(n - 1) % 6]), '', ...(n + 1 <= to ? MC(n + 1, STEMS[n % 6]) : [])], foot(p)));
  return out;
};
export const WRITTEN = [
  ['1. Explain why a bakery in Sha Tin may pay its staff by commission. (3 marks)'],
  ['2. A shop is a private limited company.', '(a) State TWO features of this form of ownership. (2 marks)', '(b) Explain ONE motive for its expansion. (2 marks)'],
  ['3. Explain how a sales tax may stabilise government revenue. (4 marks)'],
  ['4. Distinguish between a stock and a flow, with an example of each. (4 marks)'],
];

/** Paper 1's cover: a numbered instruction list, as the corpus covers have. */
export const P1_COVER = textPage([
  'Name: ______  Class: S.6 ( )',
  'INSTRUCTIONS',
  '1. Read the instructions on the Answer Sheet carefully.',
  '2. When told to open this book, check that all the questions are there.',
  '3. All questions carry equal marks.',
  '4. Mark only ONE answer for each question.',
]);

/** Paper 2's cover, the corpus's Question-Answer Book: its title lines and instructions. */
export const P2_COVER = textPage([
  'MOCK-2026',
  'ECON',
  'PAPER 2   Name:',
  'Riverside College',
  'S.6 Mock Examination 2026',
  'PAPER 2',
  'Question-Answer Book',
  'Time allowed: 2 hours 30 minutes',
  'INSTRUCTIONS',
  '(1) Write your answers in the spaces provided in this',
  'Question-Answer Book. Do not write in the margins.',
  '(2) Supplementary answer sheets will be supplied on request.',
]);

/**
 * DBS-style: Paper 1 (six MC under a running header naming Paper 1, no title of its own),
 * then Paper 2's cover and four written questions. 8 pages.
 */
export const twoPaperPages = (): PdfPageSpec[] => [
  P1_COVER,
  ...mcPages(1, 6, (p) => `2026 ECON MOCK EXAM PAPER 1 ${p}`),
  textPage(['END OF PAPER'], '2026 ECON MOCK EXAM PAPER 1 5'),
  P2_COVER,
  textPage(['Section A (44 marks)', ...WRITTEN[0], '', ...WRITTEN[1]]),
  textPage([...WRITTEN[2], '', ...WRITTEN[3], 'END OF PAPER']),
];

export const twoPaperPdf = (): ArrayBuffer => bufferOf(makePdf(twoPaperPages()));

/** Both papers' answers in one file: Paper 1's key with no title, then "Paper 2" and its scheme. */
export const twoPaperAnswersPdf = (): ArrayBuffer =>
  bufferOf(
    makePdf([
      textPage([
        '1  B    2  A    3  C',
        '4  D    5  B    6  A',
        'Paper 2  70% of the whole paper',
        'Section A (44 marks)',
        '1. Commission raises the incentive to sell more (1)',
        '   It lowers the cost of watching effort (1)',
        '   Staff share the risk of slow sales (1)',
        '2(a) Limited liability (1)',
        '     Shares cannot be sold to the public freely (1)',
        '(b) To spread risk (1) by selling more kinds of goods (1)',
        '3. Its revenue falls less in a downturn (2)',
        '   as spending falls less than income (2)',
      ]),
    ]),
  );
