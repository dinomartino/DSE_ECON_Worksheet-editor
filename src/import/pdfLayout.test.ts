import { describe, expect, it } from 'vitest';
import { readAnswerSheet } from './answerSheet';
import { ruledGrid } from '@/test/pdfTableFixture';
import type { TableBlock } from '@/model/types';
import { materialise } from './fixtures/score';
import { analyseLines, buildImport } from './index';
import { toSourceLines } from './lines';
import { rowText } from './pageChrome';
import { findFigures, layoutPdf, type PdfItem, type PdfPage } from './pdfLayout';

/** An item whose width is estimated from its text: Latin ~0.5 em, CJK 1 em. */
const at = (str: string, x: number, y: number, extra: Partial<PdfItem> = {}): PdfItem => {
  const size = extra.size ?? 11;
  const w = [...str].reduce((sum, ch) => sum + (/[㐀-鿿＀-￯]/.test(ch) ? size : size * 0.5), 0);
  return { str, x, y, w, size, ...extra };
};
const page = (items: PdfItem[], extra: Partial<PdfPage> = {}): PdfPage => ({ width: 595, height: 842, items, ...extra });
const raws = (pages: PdfPage[]) => layoutPdf(pages).lines.map((l) => l.runs.map((r) => r.text).join(''));
const read = (pages: PdfPage[]) => ({ lines: toSourceLines(layoutPdf(pages).lines), source: 'pdf' as const });

describe('layoutPdf', () => {
  it('re-attaches a hanging number and option letters set well apart from their text', () => {
    expect(raws([page([at('Explain the term.', 90, 700), at('1.', 42, 700), at('Scarcity', 120, 676), at('A.', 90, 676)])])).toEqual([
      '1. Explain the term.',
      'A. Scarcity',
    ]);
  });

  it('splits four options set on one row, each keeping the row’s indent', () => {
    const lines = layoutPdf([
      page([
        at('1.', 42, 700),
        at('Which of the above are correct?', 66, 700),
        ...['A.', 'B.', 'C.', 'D.'].flatMap((l, k) => [at(l, 62 + k * 120, 676), at(`(${k + 1}) only`, 86 + k * 120, 676)]),
      ]),
    ]).lines;
    expect(lines.map((l) => l.runs.map((r) => r.text).join(''))).toEqual(['1. Which of the above are correct?', 'A. (1) only', 'B. (2) only', 'C. (3) only', 'D. (4) only']);
    expect(new Set(lines.slice(1).map((l) => l.marginDepth)).size).toBe(1);
  });

  it('splits an option row whose B lost its dot, and reads the bare letter as option B', () => {
    const row = (texts: string[]) => texts.map((t, k) => at(t, 62 + k * 130, 676));
    const stem = [at('42.', 42, 700), at('Which of the above are correct?', 66, 700)];
    const result = analyseLines(read([page([...stem, ...row(['A. (1) and (3) only', 'B (1) and (4) only', 'C. (2) and (3) only', 'D. (2) and (4) only'])])]));
    expect(result.outline.questions[0]).toMatchObject({ kind: 'mc' });
    expect(result.outline.questions[0].options.map((o) => o.runs.map((r) => r.text).join(''))).toEqual(['(1) and (3) only', '(1) and (4) only', '(2) and (3) only', '(2) and (4) only']);
    // A bare letter out of its place, or a row of prose, stays one line.
    expect(raws([page(row(['A. (1) only', 'C (2) only', 'D. (3) only']))])).toEqual(['A. (1) only C (2) only D. (3) only']);
    expect(raws([page(row(['A. rises', 'B falls']))])).toEqual(['A. rises B falls']);
  });

  it('splits options C and D set only a word space apart on a row that starts at A', () => {
    const items = [
      at('11.', 42, 700),
      at('A public good is a good', 66, 700),
      at('A.', 80, 676),
      at('(1) and (2) only', 98, 676),
      at('B. (2)', 200, 676),
      at('and (3) only', 236, 676),
      at('C. (1) and (3) only', 320, 676),
      at('D. (1), (2) and (3)', 427, 676),
    ];
    const [q] = analyseLines(read([page(items)])).outline.questions;
    expect(q.options.map((o) => o.runs.map((r) => r.text).join(''))).toEqual(['(1) and (2) only', '(2) and (3) only', '(1) and (3) only', '(1), (2) and (3)']);
  });

  it('joins wrapped lines into paragraphs, a hyphenated break closed up', () => {
    const wide = 'The government of a small open economy has decided to raise the tax on environ-';
    expect(
      raws([
        page([
          at('1.', 42, 700),
          at(wide, 66, 700, { w: 470 }),
          at('mental damage. Explain.', 66, 688),
          at('A short line.', 66, 664),
          at('Another paragraph.', 66, 652),
        ]),
      ]),
    ).toEqual(['1. The government of a small open economy has decided to raise the tax on environmental damage. Explain.', 'A short line.', 'Another paragraph.']);
  });

  it('gives marks on a row of their own to the line above', () => {
    const lines = read([page([at('(a)', 66, 700), at('Explain ONE reason.', 92, 700), at('(3 marks)', 510, 688)])]).lines;
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ label: '(a)', text: 'Explain ONE reason.', trailingMarks: 3 });
  });

  it('writes a drawn answer blank into the gap it fills', () => {
    const items = [at('Most probably the old system is', 66, 450), at('and the new one is', 250, 450), at('.', 380, 450)];
    const rules = [
      { kind: 'rule' as const, box: { x: 220, y: 448, w: 26, h: 0.5 } },
      { kind: 'rule' as const, box: { x: 345, y: 448, w: 30, h: 0.5 } },
    ];
    expect(raws([page(items, { graphics: rules })])).toEqual(['Most probably the old system is ______ and the new one is ______ .']);
  });

  it('reads a Chinese paper: tight joins, full-width labels and marks', () => {
    const a = analyseLines(
      read([
        page([
          at('1.', 42, 700),
          at('香港政府決定向進口汽車徵收更高的稅項，令汽車價格上升。下列哪項有關汽車市場的', 66, 700, { w: 470 }),
          at('描述是正確的？', 66, 688),
          at('A.', 92, 664),
          at('需求下降', 116, 664),
          at('B.', 92, 652),
          at('供應上升', 116, 652),
          at('C.', 92, 640),
          at('兩者皆下降', 116, 640),
          at('D.', 92, 628),
          at('兩者皆不變', 116, 628),
          at('2.', 42, 600),
          at('解釋機會成本的意思。', 66, 600),
          at('（3分）', 520, 600),
        ]),
      ]),
    );
    expect(a.outline.questions).toHaveLength(2);
    const [q1, q2] = a.outline.questions;
    expect(q1.stem[0].kind === 'paragraph' && q1.stem[0].runs.map((r) => r.text).join('')).toBe(
      '香港政府決定向進口汽車徵收更高的稅項，令汽車價格上升。下列哪項有關汽車市場的描述是正確的？',
    );
    expect(q1.options.map((o) => o.runs.map((r) => r.text).join(''))).toEqual(['需求下降', '供應上升', '兩者皆下降', '兩者皆不變']);
    expect(q1.side).toBe('zh');
    expect(q2.marks).toBe(3);
  });

  it('does not take a table for two columns, but reads real columns in order', () => {
    const table = page([
      at('Study the table.', 66, 760),
      ...[700, 682, 664, 646, 628, 610].flatMap((y, k) => [at(`Row ${k + 1}`, 80, y), at(`${k * 10}`, 330, y), at(`${k * 20}`, 430, y)]),
      at('Which row is largest?', 66, 590),
    ]);
    expect(raws([table])[1]).toBe('Row 1\t0\t0');

    const prose = (x: number, top: number, n: number) =>
      Array.from({ length: n }, (_, k) => at(`column ${x < 300 ? 'left' : 'right'} line ${k + 1} with some words`, x, top - k * 12, { w: 230 }));
    const lines = raws([page([...prose(40, 760, 6), ...prose(310, 760, 6)])]);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^column left line 1 .* column left line 6/);
    expect(lines[1]).toMatch(/^column right line 1 .* column right line 6/);
  });

  it('splits a narrow gap when the rows around it start a column at the same x', () => {
    const rows = [
      ['First option:', 'to study at HKU', 652],
      ['Second option:', 'to study at CUHK', 640], // the label ends 14 pt before the column
      ['Third option:', 'to study abroad', 628],
    ] as const;
    const items = rows.flatMap(([a, b, y]) => [at(a, 82, y, { w: a.length * 4.8 }), at(b, 163, y)]);
    expect(layoutPdf([page(items)]).lines.map((l) => l.cells?.map((c) => c.map((r) => r.text).join('')))).toEqual([
      ['First option:', 'to study at HKU'],
      ['Second option:', 'to study at CUHK'],
      ['Third option:', 'to study abroad'],
    ]);
  });

  it('drops headers repeated in place across pages and lone page numbers', () => {
    const p = (n: number) => page([at('Economics Test', 42, 800), at(`${n}`, 295, 40), at(`${n}.`, 42, 700), at(`Question ${n} text.`, 66, 700)]);
    expect(raws([p(1), p(2)])).toEqual(['1. Question 1 text.', '2. Question 2 text.']);
    // One page: nothing repeats, so only the page number goes; the title is the masthead now.
    expect(raws([p(1)])).toEqual(['1. Question 1 text.']);
    expect(layoutPdf([p(1)]).chrome?.masthead?.map(rowText)).toEqual(['Economics Test']);
  });

  it('keeps a superscript on its line', () => {
    expect(raws([page([at('The price rises by 10', 66, 700), at('2', 177, 704, { size: 7 }), at('percent.', 182, 700)])])).toEqual([
      'The price rises by 102 percent.',
    ]);
  });

  it('makes every page of a text-less file one picture (a scan)', () => {
    const scan = page([], { graphics: [{ kind: 'image', box: { x: 0, y: 0, w: 595, h: 842 } }] });
    const layout = layoutPdf([scan, scan]);
    expect(layout.lines.map((l) => [l.page, l.image?.src, !!l.figure])).toEqual([
      [1, '', true],
      [2, '', true],
    ]);
    expect(analyseLines(read([scan, scan])).kind).toBe('scan');
  });
});

describe('findFigures', () => {
  it('finds a graph and leaves table borders, shaded cells and a page frame alone', () => {
    const items = [at('Firm X', 300, 700), at('Price', 100, 520, { size: 9 }), at('Quantity', 220, 396, { size: 9 })];
    const { figures } = findFigures(
      page(items, {
        graphics: [
          { kind: 'rule', box: { x: 60, y: 690, w: 450, h: 0.5 } },
          { kind: 'shape', box: { x: 290, y: 694, w: 60, h: 18 } }, // shaded cell behind "Firm X"
          { kind: 'shape', box: { x: 20, y: 20, w: 555, h: 802 } }, // page frame
          { kind: 'rule', box: { x: 100, y: 410, w: 0, h: 120 } }, // y-axis
          { kind: 'rule', box: { x: 100, y: 410, w: 200, h: 0 } }, // x-axis
          { kind: 'shape', box: { x: 120, y: 420, w: 160, h: 100 }, curved: true },
        ],
      }),
    );
    expect(figures).toHaveLength(1);
    expect(figures[0].x).toBe(100);
    expect(figures[0].y).toBeLessThan(400); // grown down to the "Quantity" label
  });

  it('ignores a bordered table: rules and the dots where they meet', () => {
    const graphics = [0, 18, 36].flatMap((y) => [
      { kind: 'rule' as const, box: { x: 64, y: 660 + y, w: 450, h: 0.5 } },
      { kind: 'rule' as const, box: { x: 64, y: 660 + y, w: 0.5, h: 0.5 } },
      { kind: 'rule' as const, box: { x: 312, y: 660 + y, w: 0.5, h: 0.5 } },
    ]);
    expect(findFigures(page([at('Number of owners', 76, 680), at('3', 320, 680)], { graphics })).figures).toEqual([]);
  });

  it('ignores a page-sized image under a text layer (an OCR’d scan)', () => {
    const { figures } = findFigures(page([at('1. Text', 42, 700)], { graphics: [{ kind: 'image', box: { x: 0, y: 0, w: 595, h: 842 } }] }));
    expect(figures).toEqual([]);
  });

  it('leaves faint marks out: an empty white box is no picture, a watermark joins nothing (k-0669)', () => {
    const items = [at('1. Which of the following is a stock?', 42, 760), at('A. Savings', 66, 300), at('B. Income', 66, 280)];
    const box = { x: 100, y: 500, w: 200, h: 150 };
    const graphics = [
      { kind: 'shape' as const, box: { x: 40, y: 270, w: 24, h: 60 }, faint: true }, // white box beside the options
      { kind: 'shape' as const, box: { x: 20, y: 200, w: 540, h: 600 }, curved: true, faint: true }, // watermark across the page
      { kind: 'image' as const, box },
    ];
    expect(findFigures(page(items, { graphics })).figures).toEqual([box]);
    // Not faint, the watermark swallows the picture into a page-sized region that is dropped.
    expect(findFigures(page(items, { graphics: graphics.map(({ faint, ...g }) => (void faint, g)) })).figures).not.toContainEqual(box);
  });

  it('keeps the words printed inside a figure with its picture, a subscript joined to its letter (k-0670)', () => {
    const box = { x: 100, y: 400, w: 260, h: 200 };
    const items = [
      at('1. Refer to the diagram.', 42, 640),
      at('Price ($)', 104, 590, { size: 9 }),
      at('S', 300, 570, { size: 10 }),
      at('1', 305.5, 567, { size: 7 }),
      at('D', 320, 430, { size: 10 }),
      at('Q', 200, 404, { size: 10 }),
      at('0', 205.5, 401, { size: 7 }),
      at('Q', 240, 404, { size: 10 }),
      at('1', 245.5, 401, { size: 7 }),
      at('Quantity', 300, 404, { size: 9 }),
    ];
    const lines = layoutPdf([page(items, { graphics: [{ kind: 'image', box }] })]).lines;
    const figure = lines.find((l) => l.figure)!;
    expect(figure.image?.words).toEqual(['Price ($)', 'S1', 'D', 'Q0', 'Q1', 'Quantity']);
    // The words stay part of the picture: none is read as text.
    expect(lines.filter((l) => !l.figure).map((l) => l.runs.map((r) => r.text).join(''))).toEqual(['1. Refer to the diagram.']);
    // Built into a question, the picture block carries them.
    const slot = read([page(items, { graphics: [{ kind: 'image', box }] })]);
    slot.lines.forEach((l) => l.image && (l.image = { ...l.image, src: 'data:image/png;base64,AAAA' }));
    const [question] = materialise(buildImport(analyseLines(slot)));
    expect(question.blocks.find((b) => b.kind === 'image')).toMatchObject({ pictureWords: ['Price ($)', 'S1', 'D', 'Q0', 'Q1', 'Quantity'] });
  });

  it('keeps a subscript with its label even where its small size reaches no line of the drawing (k-0670e: “SRAS” kept, its “0” lost)', () => {
    const items = [at('1. Refer to the figure.', 42, 640), at('SRAS', 255, 540, { size: 10 }), at('0', 275, 538, { size: 6.5 })];
    const graphics = [
      { kind: 'rule' as const, box: { x: 100, y: 400, w: 200, h: 0.5 } },
      { kind: 'rule' as const, box: { x: 100, y: 400, w: 0.5, h: 200 } },
      { kind: 'shape' as const, box: { x: 100.5, y: 400.5, w: 150, h: 150 }, curved: true },
    ];
    const figure = layoutPdf([page(items, { graphics })]).lines.find((l) => l.figure)!;
    expect(figure.image?.words).toEqual(['SRAS0']);
  });

  it('keeps two labels set one above the other apart when a subscript sits between their lines (k-0670e: “Md0” and “Md1” read as “MdMd0”)', () => {
    const items = [
      at('1. Refer to the figure.', 42, 640),
      at('Md', 255, 520, { size: 10 }),
      at('0', 265.5, 517.5, { size: 6.5 }),
      at('Md', 256, 512, { size: 10 }),
      at('1', 266.5, 509.5, { size: 6.5 }),
    ];
    const graphics = [
      { kind: 'rule' as const, box: { x: 100, y: 400, w: 200, h: 0.5 } },
      { kind: 'rule' as const, box: { x: 100, y: 400, w: 0.5, h: 200 } },
      { kind: 'shape' as const, box: { x: 100.5, y: 400.5, w: 150, h: 150 }, curved: true },
    ];
    const figure = layoutPdf([page(items, { graphics })]).lines.find((l) => l.figure)!;
    expect(figure.image?.words).toEqual(['Md0', 'Md1']);
  });

  it('never grows a picture whose region is already measured (a scan’s drawing)', () => {
    const box = { x: 100, y: 400, w: 200, h: 150 };
    const label = [at('Quantity', 170, 556)];
    expect(findFigures(page(label, { graphics: [{ kind: 'image', box }] })).figures[0].h).toBeGreaterThan(150);
    expect(findFigures(page(label, { graphics: [{ kind: 'image', box, placed: true }] })).figures).toEqual([box]);
  });

  it('leaves a caption, a sentence and a marked line beside a picture out of its crop', () => {
    const box = { x: 100, y: 400, w: 200, h: 150 };
    const graphics = [{ kind: 'image' as const, box }];
    for (const text of [[at('Figure 1', 170, 556)], [at('Study the graph.', 150, 556)], [at('(2 marks)', 200, 392)]]) {
      expect(findFigures(page(text, { graphics })).figures).toEqual([box]);
    }
    // A sentence split into pdf.js pieces is judged whole.
    expect(findFigures(page([at('Study the graph ', 120, 556), at('below.', 210, 556)], { graphics })).figures).toEqual([box]);
    // Axis names still join it.
    expect(findFigures(page([at('Price ($)', 60, 540), at('0', 92, 392)], { graphics })).figures[0].x).toBeLessThan(100);
  });

  it('keeps that text in the page’s text, not lost to the picture', () => {
    const box = { x: 100, y: 400, w: 200, h: 150 };
    const lines = raws([page([at('1. Study the graph below.', 42, 700), at('Figure 1', 170, 556), at('Explain the shift.', 42, 380)], { graphics: [{ kind: 'image', box }] })]);
    expect(lines).toContain('Figure 1');
  });

  // A question laid out in a ruled table: "29." in the left column, the graph in the cell beside
  // it, the options in rows below (k-0670 audit item 6: the crop took the whole table).
  const optionsTable = (graphBottom: number) => {
    const rows = [530, 510, 490, 470];
    const items = [
      at('29.', 46, 740),
      ...rows.flatMap((y, k) => [at(`${'ABCD'[k]}.`, 46, y), at(['would lead to a larger post-tax Gini coefficient.', 'is a progressive tax.', 'is a regressive tax.', 'would not affect the Gini coefficient.'][k], 80, y)]),
    ];
    const rules = [
      ...[760, graphBottom, 520, 500, 480, 460].map((y) => ({ kind: 'rule' as const, box: { x: 40, y, w: 520, h: 0.5 } })),
      ...[40, 70, 560].map((x) => ({ kind: 'rule' as const, box: { x, y: 460, w: 0.5, h: 300 } })),
    ];
    return { items, rules };
  };

  it('cuts a picture in a ruled question table back to the picture, its options left as text', () => {
    const { items, rules } = optionsTable(550);
    const box = { x: 71, y: 551, w: 320, h: 208 };
    const p = page(items, { graphics: [...rules, { kind: 'image', box }] });
    expect(findFigures(p).figures).toEqual([box]);
    const lines = raws([p]);
    expect(lines.some((l) => l.includes('is a regressive tax.'))).toBe(true);
  });

  it('keeps a drawn graph’s own axes when it is cut out of the table', () => {
    const { items, rules } = optionsTable(580);
    const graphics = [
      ...rules,
      { kind: 'rule' as const, box: { x: 100, y: 582, w: 240, h: 0.5 } }, // x-axis, touching the cell's bottom border
      { kind: 'rule' as const, box: { x: 100, y: 582, w: 0.5, h: 150 } }, // y-axis
      { kind: 'shape' as const, box: { x: 101, y: 583, w: 200, h: 120 }, curved: true }, // the curves, from the axes
    ];
    expect(findFigures(page(items, { graphics })).figures).toEqual([{ x: 100, y: 582, w: 240, h: 150 }]);
  });

  it('never cuts a graph whose long axes hold only a caption: no table framed it', () => {
    const graphics = [
      { kind: 'rule' as const, box: { x: 60, y: 400, w: 300, h: 0.5 } }, // x-axis, far longer than the line drawn
      { kind: 'rule' as const, box: { x: 60, y: 400, w: 0.5, h: 220 } }, // y-axis
      { kind: 'shape' as const, box: { x: 60.5, y: 400.5, w: 80, h: 80 }, curved: true }, // a short PPF from the axes
    ];
    const items = [at('Figure 5', 200, 600)];
    expect(findFigures(page(items, { graphics })).figures).toEqual([{ x: 60, y: 400, w: 300, h: 220 }]);
  });
});

const image = (x: number, y: number, w = 200, h = 140) => ({ kind: 'image' as const, box: { x, y, w, h } });

describe('layoutPdf: pictures as options', () => {
  const stem = [at('36.', 42, 760), at('Which of the following diagrams can best describe the change?', 66, 760)];
  const optionPictures = (pages: PdfPage[]) => {
    const q = analyseLines(read(pages)).outline.questions[0];
    return { kind: q.kind, texts: q.options.map((o) => o.runs.map((r) => r.text).join('')), pictures: q.options.map((o) => (o.blocks ?? []).filter((b) => b.kind === 'image').length) };
  };

  it('pairs a 2 × 2 grid by place: each letter at its picture’s top-left corner', () => {
    // "A.      B." over the top pair, "C.      D." over the bottom pair, pictures listed out of order.
    const pages = [
      page([...stem, at('A.', 54, 708), at('B.', 294, 708), at('C.', 54, 518), at('D.', 294, 518)], {
        graphics: [image(306, 560), image(66, 560), image(306, 370), image(66, 370)],
      }),
    ];
    const lines = layoutPdf(pages).lines;
    expect(lines.map((l) => (l.figure ? `pic@${l.figure.x},${l.figure.y}` : l.runs.map((r) => r.text).join('')))).toEqual([
      '36. Which of the following diagrams can best describe the change?',
      'A.',
      'pic@66,560',
      'B.',
      'pic@306,560',
      'C.',
      'pic@66,370',
      'D.',
      'pic@306,370',
    ]);
    expect(optionPictures(pages)).toEqual({ kind: 'mc', texts: ['', '', '', ''], pictures: [1, 1, 1, 1] });
  });

  it('pairs a 1 × 4 row with its letters centred under the pictures', () => {
    const pages = [page([...stem, ...[0, 1, 2, 3].map((k) => at(`${'ABCD'[k]}.`, 110 + k * 130, 590))], { graphics: [0, 1, 2, 3].map((k) => image(60 + k * 130, 600, 110, 120)) })];
    expect(optionPictures(pages)).toEqual({ kind: 'mc', texts: ['', '', '', ''], pictures: [1, 1, 1, 1] });
  });

  it('pairs letters printed over their pictures', () => {
    const pages = [
      page([...stem, at('A.', 160, 712), at('B.', 400, 712), at('C.', 160, 522), at('D.', 400, 522)], {
        graphics: [image(66, 560), image(306, 560), image(66, 370), image(306, 370)],
      }),
    ];
    expect(optionPictures(pages)).toEqual({ kind: 'mc', texts: ['', '', '', ''], pictures: [1, 1, 1, 1] });
  });

  it('leaves pictures that are not options, and option letters far from any picture, as they were', () => {
    const captions = [page([at('Study the figures below.', 66, 760), at('(1) Before', 140, 530), at('(2) After', 380, 530)], { graphics: [image(66, 560), image(306, 560)] })];
    expect(raws(captions)).toEqual(['Study the figures below.', '', '', '(1) Before', '(2) After']);
    const far = [page([...stem, at('A.', 54, 300), at('B.', 294, 300)], { graphics: [image(66, 560), image(306, 560)] })];
    expect(raws(far)).toEqual([stem.map((it) => it.str).join(' '), '', '', 'A. B.']);
  });
  it('makes an MC with empty options of a question whose letters are inside its one picture (t-npkh)', () => {
    const opts = (top: number) => ['up', 'down', 'flat', 'both'].flatMap((t, k) => [at(`${'ABCD'[k]}.`, 66, top - k * 16), at(t, 86, top - k * 16)]);
    // Four small graphs drawn as one picture, their letters A–D printed inside it.
    const inside = ['A', 'B', 'C', 'D'].map((l, k) => at(l, 80 + (k % 2) * 220, 660 - Math.floor(k / 2) * 140));
    const pages = [
      page(
        [
          at('35.', 42, 800),
          at('Which way does the price move?', 66, 800),
          ...opts(782),
          at('36.', 42, 700),
          at('Which of the following diagrams best shows the change?', 66, 700),
          ...inside,
          at('37.', 42, 340),
          at('Which way does the output move?', 66, 340),
          ...opts(322),
        ],
        { graphics: [image(66, 380, 440, 300)] },
      ),
    ];
    const qs = analyseLines(read(pages)).outline.questions;
    expect(qs.map((q) => [q.number, q.kind, q.options.map((o) => o.runs.map((r) => r.text).join('')).join('|')])).toEqual([
      [35, 'mc', 'up|down|flat|both'],
      [36, 'mc', '|||'],
      [37, 'mc', 'up|down|flat|both'],
    ]);
    expect(qs[1].stem.map((b) => b.kind)).toEqual(['paragraph', 'image']);
  });
});

describe('layoutPdf: a marking scheme of stacked two-column tables', () => {
  const twoColumns = (top: number, left: string[], right: string[]) =>
    left.flatMap((t, k) => [at(t, 60, top - k * 12), ...(right[k] ? [at(right[k], 320, top - k * 12)] : [])]);
  const q4 = twoColumns(
    760,
    ['4a. production cost in country A is lower than B (1)', 'so country A will export watches to B (1)', 'as her cost is lower than the terms of trade', 'b. terms of trade of one umbrella is 0.5 W', 'gain from trade is six watches here (2)'],
    ['4a. wrong production cost or no data → 0', 'correct data and country A exports → 2', 'students should explain the comparison', '4b. one mark for the gain per unit only', 'wrong unit or no unit → max. 1 mark'],
  );
  const q6 = twoColumns(
    360,
    ['6a. nominal interest rate equals real rate (1)', 'plus the expected inflation rate here', 'b. no (1). the real income would increase (2)', 'if the fall in prices is larger than wages', 'the purchasing power of wages then rises'],
    ['6a. missing words underlined → 0 overall', 'actual inflation above expected → 1 only', 'b. percentage fall in deflation → -1', 'yes → 0 overall, no standpoint → 0', 'uncertain answers are given no mark at all'],
  );
  const notes = ['Tariff revenue (1)', 'S2 (1) EA (1), M (1) P1 (1)', 'Without S2, only 1 mark for EA'].map((t, k) => at(t, 400, 560 - k * 14));

  it('keeps a question number over a figure, and the notes beside the figure, with that question', () => {
    const pages = [page([...q4, at('5.', 60, 680), ...notes, ...q6], { graphics: [image(60, 420, 300, 240)] })];
    const lines = raws(pages);
    const five = lines.indexOf('5.');
    expect(lines.slice(five, five + 4)).toEqual(['5.', '', 'Tariff revenue (1)', 'S2 (1) EA (1), M (1) P1 (1) Without S2, only 1 mark for EA']);
    expect(lines.findIndex((l) => l.startsWith('4b.'))).toBeLessThan(five);
    expect(lines.findIndex((l) => l.startsWith('6a.'))).toBeGreaterThan(five);
    const sheet = readAnswerSheet(read(pages));
    const text = (q: number, part?: string) =>
      sheet.entries.filter((e) => e.question === q && e.part === part).flatMap((e) => (e.points ?? []).map((p) => p.runs.map((r) => r.text).join(''))).join(' | ');
    expect(text(5)).toContain('Tariff revenue');
    expect(text(4, 'b')).not.toContain('Tariff');
    expect(text(6, 'b')).not.toContain('Tariff');
  });
});

describe('tables in a PDF (k-0661)', () => {
  const options = (top: number, texts: string[]) => texts.flatMap((t, k) => [at(`${'ABCD'[k]}.`, 60, top - k * 16), at(t, 80, top - k * 16)]);
  const next = (top: number) => [at('4.', 42, top), at('Which of the following is a free good?', 60, top), ...options(top - 18, ['air', 'tea', 'rice', 'salt'])];
  const plainCells = (t: TableBlock) => t.rows.map((r) => r.cells.map((c) => (c.covered ? '~' : c.text.en.map((x) => x.text).join(''))));

  it('reads a ruled table by its rules: a head wrapped onto two lines is one row, the question around it kept', () => {
    const items = [
      at('3.', 42, 760),
      at('The table below shows the tea a café sells.', 60, 760),
      at('Cups of green tea', 210, 728),
      at('sold (units)', 210, 716),
      at('Cups of black tea', 340, 728),
      at('sold (units)', 340, 716),
      at('Monday', 65, 700),
      at('40', 250, 700),
      at('25', 380, 700),
      at('Tuesday', 65, 682),
      at('35', 250, 682),
      at('30', 380, 682),
      at('Which of the following is correct?', 60, 655),
      ...options(637, ['Sales rose.', 'Sales fell.', 'Sales of green tea fell.', 'Sales were the same.']),
      ...next(560),
    ];
    const graphics = ruledGrid([60, 200, 330, 460], [742, 712, 694, 676]).map((box) => ({ kind: 'rule' as const, box }));
    const a = analyseLines(read([page(items, { graphics })]));
    const [q3, q4] = a.outline.questions;
    expect(q3.stem.map((b) => b.kind)).toEqual(['paragraph', 'table', 'paragraph']);
    expect(q3.options).toHaveLength(4);
    expect(q4?.number).toBe(4);
    const table = materialise(buildImport(a))[0].blocks.find((b): b is TableBlock => b.kind === 'table')!;
    expect(plainCells(table)).toEqual([
      ['', 'Cups of green tea sold (units)', 'Cups of black tea sold (units)'],
      ['Monday', '40', '25'],
      ['Tuesday', '35', '30'],
    ]);
  });

  it('keeps a merged head as an editor table’s merge', () => {
    const items = [
      at('5.', 42, 760),
      at('Refer to the data below.', 60, 760),
      at('Growth rate (%)', 250, 728),
      at('Year 1', 220, 710),
      at('Year 2', 350, 710),
      at('Wages', 65, 692),
      at('3', 250, 692),
      at('5', 380, 692),
      ...options(650, ['one', 'two', 'three', 'four']),
    ];
    const graphics = ruledGrid([60, 200, 330, 460], [742, 718, 700, 682], (kind, r, c) => kind === 'v' && r === 0 && c === 2).map((box) => ({ kind: 'rule' as const, box }));
    const table = materialise(buildImport(analyseLines(read([page(items, { graphics })]))))[0].blocks.find((b): b is TableBlock => b.kind === 'table')!;
    expect(table.rows[0].cells[1].colSpan).toBe(2);
    expect(plainCells(table)[0]).toEqual(['', 'Growth rate (%)', '~']);
  });

  it('keeps the lines of a balance sheet’s side as lines in its cell', () => {
    const items = [
      at('6.', 42, 760),
      at('The balance sheet of a bank is shown below.', 60, 760),
      at('Assets ($)', 100, 728),
      at('Liabilities ($)', 260, 728),
      at('Reserves', 65, 708),
      at('1,000', 180, 708),
      at('Deposits', 225, 708),
      at('3,000', 340, 708),
      at('Loans', 65, 694),
      at('2,000', 180, 694),
      ...options(650, ['one', 'two', 'three', 'four']),
    ];
    const graphics = ruledGrid([60, 220, 380], [742, 722, 686]).map((box) => ({ kind: 'rule' as const, box }));
    const table = materialise(buildImport(analyseLines(read([page(items, { graphics })]))))[0].blocks.find((b): b is TableBlock => b.kind === 'table')!;
    expect(plainCells(table)).toEqual([
      ['Assets ($)', 'Liabilities ($)'],
      ['Reserves 1,000\nLoans 2,000', 'Deposits 3,000'],
    ]);
  });

  it('reads an option table: column heads over A–D rows of figures, each option keeping its row', () => {
    const rows = [['', 'X', 'Y'], ['A.', '127', '129'], ['B.', '127', '131'], ['C.', '129', '129'], ['D.', '129', '131']];
    const cell = (r: string[], k: number) => r.flatMap((t, j) => (t ? [at(t, [65, 170, 290][j], 728 - k * 18)] : []));
    const items = [at('9.', 42, 760), at('Which combination of X and Y is NOT possible?', 60, 760), ...rows.flatMap(cell)];
    const graphics = ruledGrid([60, 120, 240, 360], [742, 724, 706, 688, 670, 652]).map((box) => ({ kind: 'rule' as const, box }));
    const [q] = analyseLines(read([page([...items, ...next(600)], { graphics })])).outline.questions;
    expect(q.kind).toBe('mc');
    expect(q.options.map((o) => o.runs.map((r) => r.text).join(''))).toEqual(['127\t129', '127\t131', '129\t129', '129\t131']);
    expect(q.stem.filter((b) => b.kind === 'table')).toHaveLength(1);
  });

  it('reads a symbol-font bullet as a bullet, never as a table cell', () => {
    const items = [
      at('7.', 42, 760),
      at('Refer to the scheme below.', 60, 760),
      at('\uF0B7', 70, 740),
      at('Residents aged 65 or above pay $2 a trip.', 90, 740),
      at('\uF0B7', 70, 724),
      at('Children under 12 travel free.', 90, 724),
      ...options(690, ['one', 'two', 'three', 'four']),
    ];
    const [q] = analyseLines(read([page(items)])).outline.questions;
    expect(q.stem.some((b) => b.kind === 'table')).toBe(false);
    expect(JSON.stringify(q.stem)).toContain('•');
  });

  it('keeps "Issue 2:   words" lines as text, not a two-cell table', () => {
    const items = [
      at('8.', 42, 760),
      at('A railway company is considering three issues:', 60, 760),
      at('Issue 1:', 60, 742),
      at('whether to build a new line', 130, 742),
      at('Issue 2:', 60, 726),
      at('the fare level of the new line', 130, 726),
      ...options(690, ['one', 'two', 'three', 'four']),
    ];
    const [q] = analyseLines(read([page(items)])).outline.questions;
    expect(q.stem.some((b) => b.kind === 'table')).toBe(false);
  });

  it('joins a borderless table’s head, stacked on two lines, and a cell’s "(units)" line to the table', () => {
    const items = [
      at('10.', 42, 760),
      at('The table shows the output of a firm.', 60, 760),
      at('Labour', 80, 740),
      at('Average product', 300, 740),
      at('(units)', 80, 727),
      at('(units)', 300, 727),
      ...[2, 3, 4].flatMap((n, k) => [at(String(n), 90, 710 - k * 15), at(String(60 - k * 5), 320, 710 - k * 15)]),
      at('Quantity of', 60, 650),
      ...options(620, ['one', 'two', 'three', 'four']),
    ];
    const [q] = analyseLines(read([page(items)])).outline.questions;
    const tables = q.stem.filter((b) => b.kind === 'table');
    expect(tables).toHaveLength(1);
    const rows = (tables[0] as Extract<(typeof q.stem)[number], { kind: 'table' }>).rows.map((r) => r.map((c) => c.map((x) => x.text).join('')));
    expect(rows).toEqual([
      ['Labour (units)', 'Average product (units)'],
      ['2', '60'],
      ['3', '55'],
      ['4', '50'],
    ]);
  });

  it('never calls a page with a ruled table a scan, whatever boilerplate repeats on it', () => {
    const sheet = (n: number, table: boolean) =>
      page(
        [
          at(`${n}.`, 42, 760),
          at('Study the data and answer the questions below.', 60, 760),
          ...['(a) Explain one reason for the change. (2 marks)', '(b) Explain one effect on firms. (2 marks)', '(c) Explain one effect on workers. (2 marks)', '(d) Suggest one policy. (2 marks)'].map((t, k) => at(t, 60, 740 - k * 160)),
          ...(table ? [at('Year', 70, 708), at('Output', 220, 708), at('2020', 70, 690), at('40', 220, 690)] : []),
          // Set where the page's text ends, so it is no running footer.
          at('Answers written in the margins will not be marked.', 160, 600 - n * 40),
        ],
        table ? { graphics: ruledGrid([60, 200, 330], [722, 702, 684]).map((box) => ({ kind: 'rule' as const, box })) } : {},
      );
    expect(analyseLines(read([1, 2, 3, 4].map((n) => sheet(n, n === 2)))).kind).toBe('ok');
  });

  it('reads a scan’s head row that came as one box across the columns', () => {
    const ocr = { ocr: true as const };
    const items = [
      at('11.', 42, 760, ocr),
      at('The table shows the output of a firm.', 60, 760, ocr),
      { ...at('Labour (units)        Output (units)', 70, 740, ocr) },
      ...[2, 3, 4].flatMap((n, k) => [at(String(n), 90, 722 - k * 15, ocr), at(String(60 - k * 5), 210, 722 - k * 15, ocr)]),
      ...options(660, ['one', 'two', 'three', 'four']).map((it) => ({ ...it, ocr: true as const })),
    ];
    const [q] = analyseLines(read([page(items)])).outline.questions;
    const table = q.stem.find((b) => b.kind === 'table') as Extract<(typeof q.stem)[number], { kind: 'table' }>;
    expect(table.rows[0].map((c) => c.map((x) => x.text).join(''))).toEqual(['Labour (units)', 'Output (units)']);
    expect(table.rows).toHaveLength(4);
  });
});
