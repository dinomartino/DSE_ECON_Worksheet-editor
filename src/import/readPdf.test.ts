import { describe, expect, it, vi } from 'vitest';
import { bufferOf, makePdf, type PdfPageSpec, type PdfText } from './fixtures/pdfWriter';
import { materialise } from './fixtures/score';
import { analyseLines, buildImport, isPdfReadError, readPdf, renderPdfPages, type PdfRead } from './index';
import { pdfjsLib } from './pdfjs';
import { cropScale } from './readPdf';
import type { OutBlock } from './types';
import '@/test/pdfReady';

const text = (runs: ReadonlyArray<{ text: string }>) => runs.map((r) => r.text).join('');
const stemText = (blocks: readonly OutBlock[]) => blocks.map((b) => (b.kind === 'paragraph' ? text(b.runs) : `[${b.kind}]`)).join(' / ');

async function read(pages: PdfPageSpec[], options: { title?: string } = {}): Promise<PdfRead> {
  const result = await readPdf(bufferOf(makePdf(pages, options)));
  if (isPdfReadError(result)) throw new Error(`unexpected ${result.kind}`);
  return result;
}

/** One question: a hanging number, a wrapped stem, and options whose letters are drawn first. */
function mcQuestion(n: number, top: number, stem: string[], options: string[]): PdfText[] {
  const out: PdfText[] = [];
  options.forEach((_, k) => out.push({ text: `${String.fromCharCode(65 + k)}.`, x: 92, y: top - 24 - stem.length * 12 - k * 12 }));
  out.push({ text: `${n}.`, x: 42, y: top });
  stem.forEach((line, k) => out.push({ text: line, x: 66, y: top - k * 12 }));
  options.forEach((option, k) => out.push({ text: option, x: 116, y: top - 24 - stem.length * 12 - k * 12 }));
  return out;
}

const LONG = 'The government of a small economy has decided to raise the tax on imported cars, and the';

describe('readPdf on generated files', () => {
  it('re-attaches option letters drawn apart from their texts and joins wrapped stems', async () => {
    const r = await read([
      {
        texts: [
          ...mcQuestion(1, 760, [LONG, 'price of cars rises. Which of the following is correct?'], ['Demand falls.', 'Supply rises.', 'Both fall.', 'Neither changes.']),
          ...mcQuestion(2, 600, ['Which of the following is a free good?'], ['Air in a city', 'Sea water', 'Sand in a desert', 'All of the above']),
        ],
      },
    ]);
    expect(r.source).toBe('pdf');
    expect(r.pages).toBe(1);
    const a = analyseLines(r);
    expect(a.kind).toBe('ok');
    expect(a.profile.lineMode).toBe('paragraph');
    expect(a.outline.questions).toHaveLength(2);
    const [q1, q2] = a.outline.questions;
    expect(stemText(q1.stem)).toBe(`${LONG} price of cars rises. Which of the following is correct?`);
    expect(q1.options.map((o) => text(o.runs))).toEqual(['Demand falls.', 'Supply rises.', 'Both fall.', 'Neither changes.']);
    expect(q2.options.map((o) => text(o.runs))).toEqual(['Air in a city', 'Sea water', 'Sand in a desert', 'All of the above']);
    expect(a.flags.filter((f) => f.kind !== 'noAnswer')).toEqual([]);
    expect(r.lines.find((l) => l.text.startsWith('Demand'))).toMatchObject({ page: 1, x: 92, label: 'A.' });
  });

  it('reads an option letter set 1 pt before its text as a label (k-0655)', async () => {
    // "A." in Helvetica 11 is 10.4 pt wide: the text starts 1 pt after it, under a word space.
    // Bold letters stay items of their own (pdf.js joins same-font items into "A.A lighthouse",
    // which the labels read too).
    const tight = (letter: string, body: string, y: number, bold = y > 700): PdfText[] => [
      { text: `${letter}.`, x: 66, y, bold },
      { text: body, x: 66 + (bold ? 11.6 : 10.4) + 1, y },
    ];
    const r = await read([
      {
        texts: [
          { text: '1.', x: 42, y: 760 },
          { text: 'Which of the following is a public good?', x: 66, y: 760 },
          ...tight('A', 'A lighthouse', 736),
          ...tight('B', 'A bus ride', 724),
          ...tight('C', '(1) and (2) only', 712),
          ...tight('D', 'A haircut', 700),
          { text: '2.', x: 42, y: 670 },
          { text: 'Which of the following raises the price of rice?', x: 66, y: 670 },
          ...tight('A', 'A good harvest', 646),
          ...tight('B', 'A fall in income', 634),
          ...tight('C', 'A subsidy', 622),
          ...tight('D', 'A drought', 610),
        ],
      },
    ]);
    const a = analyseLines(r);
    expect(a.outline.questions.map((q) => q.options.map((o) => text(o.runs)))).toEqual([
      ['A lighthouse', 'A bus ride', '(1) and (2) only', 'A haircut'],
      ['A good harvest', 'A fall in income', 'A subsidy', 'A drought'],
    ]);
  });

  it('reads a two-column page column by column', async () => {
    const col = (n: number, x: number, top: number): PdfText[] => [
      { text: `${n}.`, x, y: top },
      { text: 'Explain why a firm in a perfectly competitive', x: x + 18, y: top },
      { text: 'market is a price taker in the short run.', x: x + 18, y: top - 12 },
      { text: 'A.', x: x + 18, y: top - 36 },
      { text: 'Many sellers sell the same good', x: x + 36, y: top - 36 },
      { text: 'B.', x: x + 18, y: top - 48 },
      { text: 'Few buyers in the market', x: x + 36, y: top - 48 },
      { text: 'C.', x: x + 18, y: top - 60 },
      { text: 'High barriers to entry for firms', x: x + 36, y: top - 60 },
      { text: 'D.', x: x + 18, y: top - 72 },
      { text: 'The firm is very large in size', x: x + 36, y: top - 72 },
    ];
    const r = await read([{ texts: [...col(1, 40, 760), ...col(3, 310, 760), ...col(2, 40, 640), ...col(4, 310, 640)] }]);
    const a = analyseLines(r);
    expect(a.outline.questions.map((q) => q.number)).toEqual([1, 2, 3, 4]);
    for (const q of a.outline.questions) {
      expect(stemText(q.stem)).toBe('Explain why a firm in a perfectly competitive market is a price taker in the short run.');
      expect(q.options).toHaveLength(4);
    }
  });

  it('keeps a left column’s last option in its column above a centred "End of Paper" (k-0655)', async () => {
    const col = (n: number, x: number, top: number, last: number): PdfText[] => [
      { text: `${n}.`, x, y: top },
      { text: 'Explain why a firm in a perfectly competitive', x: x + 18, y: top },
      { text: 'market is a price taker in the short run.', x: x + 18, y: top - 12 },
      { text: 'A.', x: x + 18, y: top - 36 },
      { text: 'Many sellers sell the same good', x: x + 36, y: top - 36 },
      { text: 'B.', x: x + 18, y: top - 48 },
      { text: 'Few buyers in the market', x: x + 36, y: top - 48 },
      { text: 'C.', x: x + 18, y: top - 60 },
      { text: 'High barriers to entry for firms', x: x + 36, y: top - 60 },
      { text: 'D.', x: x + 18, y: last },
      { text: 'Only (2) and (3)', x: x + 36, y: last },
    ];
    // The left column's D sits 11 pt below the right column's last line.
    const r = await read([{ texts: [...col(1, 40, 760, 677), ...col(2, 310, 760, 688), { text: 'End of Paper', x: 262, y: 640, bold: true }] }]);
    const a = analyseLines(r);
    expect(a.outline.questions.map((q) => [q.number, q.options.map((o) => text(o.runs)).at(-1)])).toEqual([
      [1, 'Only (2) and (3)'],
      [2, 'Only (2) and (3)'],
    ]);
  });

  it('attaches right-aligned marks to the line they end', async () => {
    const r = await read([
      {
        texts: [
          { text: '1.', x: 42, y: 760 },
          { text: 'Hong Kong has a high rate of home ownership among middle-income families.', x: 66, y: 760 },
          { text: '(a)', x: 66, y: 736 },
          { text: 'Explain ONE reason why housing is a private good, using an example from the', x: 92, y: 736 },
          { text: 'passage above.', x: 92, y: 724 },
          { text: '(3 marks)', x: 510, y: 724 },
          { text: '(b)', x: 66, y: 700 },
          { text: 'Explain the change in the price of flats.', x: 92, y: 700 },
          { text: '(4 marks)', x: 510, y: 688 },
        ],
      },
    ]);
    const [q] = analyseLines(r).outline.questions;
    expect(q.parts.map((p) => [p.label, p.marks])).toEqual([
      ['(a)', 3],
      ['(b)', 4],
    ]);
    expect(stemText(q.parts[0].blocks)).toBe('Explain ONE reason why housing is a private good, using an example from the passage above.');
  });

  it('drops a running header, footer and page numbers repeated on every page', async () => {
    const page = (n: number): PdfPageSpec => ({
      texts: [
        { text: 'S4 Economics Uniform Test 2026', x: 42, y: 800, size: 10 },
        { text: `Page ${n}`, x: 280, y: 40, size: 9 },
        { text: '(c) Sample School', x: 42, y: 40, size: 9 },
        { text: `${n}.`, x: 42, y: 740 },
        { text: `Define opportunity cost, question ${n}.`, x: 66, y: 740 },
      ],
    });
    const r = await read([page(1), page(2), page(3)]);
    expect(r.lines.map((l) => l.raw)).toEqual(['1. Define opportunity cost, question 1.', '2. Define opportunity cost, question 2.', '3. Define opportunity cost, question 3.']);
    expect(r.lines.map((l) => [l.page, !!l.pageBreak])).toEqual([
      [1, false],
      [2, true],
      [3, true],
    ]);
  });

  it('turns rows aligned in columns into table cells, an empty corner kept', async () => {
    const r = await read([
      {
        texts: [
          { text: '1.', x: 42, y: 760 },
          { text: 'Study the table below.', x: 66, y: 760 },
          { text: 'Firm X', x: 300, y: 736 },
          { text: 'Firm Y', x: 400, y: 736 },
          { text: 'Number of owners', x: 76, y: 718 },
          { text: '3', x: 312, y: 718 },
          { text: '40', x: 410, y: 718 },
          { text: 'Legal status', x: 76, y: 700 },
          { text: 'Legal entity', x: 296, y: 700 },
          { text: 'Not a legal entity', x: 388, y: 700 },
          { text: 'Which firm is a partnership?', x: 66, y: 676 },
        ],
      },
    ]);
    const a = analyseLines(r);
    const table = a.outline.questions[0].stem.find((b) => b.kind === 'table');
    expect(table?.kind === 'table' && table.rows.map((row) => row.map(text))).toEqual([
      ['', 'Firm X', 'Firm Y'],
      ['Number of owners', '3', '40'],
      ['Legal status', 'Legal entity', 'Not a legal entity'],
    ]);
  });

  it('reads bold from the font name, and a bold option as the answer', async () => {
    const r = await read([
      {
        texts: [
          { text: '1.', x: 42, y: 760 },
          { text: 'Which is NOT a factor of production?', x: 66, y: 760 },
          { text: 'A.', x: 92, y: 736 },
          { text: 'Land', x: 116, y: 736 },
          { text: 'B.', x: 92, y: 724, bold: true },
          { text: 'Money', x: 116, y: 724, bold: true },
          { text: 'C.', x: 92, y: 712 },
          { text: 'Labour', x: 116, y: 712 },
          { text: 'D.', x: 92, y: 700 },
          { text: 'Capital', x: 116, y: 700 },
        ],
      },
    ]);
    const [q] = analyseLines(r).outline.questions;
    expect(q.answer).toMatchObject({ index: 1, from: 'format' });
  });

  it('marks a drawn graph as a picture slot and keeps its axis labels out of the text', async () => {
    const r = await read([
      {
        texts: [
          { text: '1.', x: 42, y: 760 },
          { text: 'Refer to the diagram below.', x: 66, y: 760 },
          { text: 'Price', x: 100, y: 720, size: 9 },
          { text: 'Quantity', x: 250, y: 600, size: 9 },
          { text: 'Which curve shifted?', x: 66, y: 570 },
        ],
        // Axes, and a demand curve drawn as a slanted line.
        paths: '1 w 100 610 m 100 730 l S 100 610 m 300 610 l S 120 720 m 280 620 l S',
      },
    ]);
    const a = analyseLines(r);
    expect(r.lines.map((l) => (l.image ? '<figure>' : l.raw))).toEqual(['1. Refer to the diagram below.', '<figure>', 'Which curve shifted?']);
    expect(r.lines[1]).toMatchObject({ page: 1, image: { src: '' } });
    expect(a.flags.map((f) => f.kind)).toContain('imageLost');
  });

  it('keeps the lines drawn inside a figure with its picture: strokes, curves, dashes, an arrow drawn as a fill (k-0670b)', async () => {
    const r = await read([
      {
        texts: [
          { text: '1.', x: 42, y: 760 },
          { text: 'Refer to the diagram below.', x: 66, y: 760 },
          { text: 'Which curve shifted?', x: 66, y: 540 },
        ],
        paths: [
          // The y-axis as Word draws an arrow: a long, narrow filled outline.
          '0 g 98 590 m 102 590 l 102 720 l 104 720 l 100 730 l 96 720 l 98 720 l h f',
          // The x-axis stroked; a curve; a dashed guide; a white line (paper, not a line).
          '1 w 100 590 m 320 590 l S',
          '100 600 m 150 700 220 715 300 720 c S',
          '[3 2] 0 d 100 660 m 180 660 l S [] 0 d',
          '1 1 1 RG 120 600 m 280 700 l S',
        ].join(' '),
      },
    ]);
    const figure = r.lines.find((l) => l.image)!;
    const lines = figure.image!.lines!;
    // The axis's middle, the x-axis, the curve (flattened), the guide; the white line is paper.
    expect(lines).toHaveLength(4);
    expect(lines.filter((l) => l.dashed)).toHaveLength(1);
    expect(Math.max(...lines.map((l) => l.d.length))).toBeGreaterThanOrEqual(18);
    // On the picture's own grid: the longer side 0–1000, y down from its top.
    const values = lines.flatMap((l) => l.d);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(-1);
    expect(Math.max(...values)).toBeLessThanOrEqual(1001);
    // Built into a question, the picture block carries them.
    r.lines.forEach((l) => l.image && (l.image = { ...l.image, src: 'data:image/png;base64,AAAA' }));
    const [question] = materialise(buildImport(analyseLines(r)));
    expect(question.blocks.find((b) => b.kind === 'image')).toMatchObject({ pictureLines: lines });
  });

  it('crops a small figure finer, up to 4×; a large one at 2× (k-0670c)', () => {
    expect(cropScale({ x: 0, y: 0, w: 400, h: 300 })).toBe(2);
    expect(cropScale({ x: 0, y: 0, w: 250, h: 160 })).toBeCloseTo(768 / 258, 5);
    expect(cropScale({ x: 0, y: 0, w: 60, h: 40 })).toBe(4);
  });

  describe('white boxes and watermarks (k-0669)', () => {
    const options = ['Prices rise.', 'Prices fall.', 'Output rises.', 'Output falls.'];
    const shape = (r: PdfRead) =>
      analyseLines(r).outline.questions.map((q) => ({
        kind: q.kind,
        options: q.options.map((o) => text(o.runs)),
        stem: stemText(q.stem),
      }));

    it('reads text on white boxes as text: an empty white box is paper, not a picture', async () => {
      // A layout program puts every paragraph on a white box; the number column's boxes are empty.
      const cells = [760, 712, 700, 688, 676].map((y) => `64 ${y - 3} 420 12 re f`).join(' ');
      const r = await read([
        {
          texts: [...mcQuestion(1, 760, ['Which of the following happens when a harvest fails?'], options), ...mcQuestion(2, 600, ['Which of the following is a stock?'], ['Savings', 'Income', 'Wages', 'Spending'])],
          paths: `1 g 40 640 24 110 re f ${cells} 40 520 24 70 re f`,
        },
      ]);
      expect(r.lines.some((l) => l.image)).toBe(false);
      expect(shape(r)).toEqual([
        { kind: 'mc', options, stem: 'Which of the following happens when a harvest fails?' },
        { kind: 'mc', options: ['Savings', 'Income', 'Wages', 'Spending'], stem: 'Which of the following is a stock?' },
      ]);
    });

    it('looks through a see-through watermark: the text under it reads, a real picture is kept', async () => {
      // Swirls across most of the page, drawn as a group laid on at 15% (opaque inside the group).
      const swirls = [0, 1, 2, 3, 4, 5].map((k) => `${60 + k * 80} ${220 + k * 90} m ${140 + k * 80} ${420 + k * 60} ${200 + k * 50} ${160 + k * 70} ${300 + k * 40} ${380 + k * 60} c f`).join(' ');
      const watermark = {
        gstates: { GS1: '/ca 0.15 /CA 0.15', GS2: '/ca 1 /CA 1' },
        forms: { WM: { bbox: [0, 0, 595, 842] as [number, number, number, number], content: `/GS2 gs 0 g ${swirls}`, group: true } },
      };
      const page = (n: number): PdfPageSpec => ({
        texts: [
          { text: `${n}.`, x: 42, y: 760 },
          { text: 'Refer to the picture below.', x: 66, y: 760 },
          ...mcQuestion(n + 1, 520, ['Which of the following describes the change shown?'], options),
        ],
        images: [{ x: 100, y: 560, w: 200, h: 140 }],
        paths: 'q /GS1 gs /WM Do Q',
        ...watermark,
      });
      const r = await read([page(1), page(3)]);
      expect(r.lines.filter((l) => l.image).map((l) => l.page)).toEqual([1, 2]);
      const [q1, q2] = shape(r);
      expect(q1.stem).toBe('Refer to the picture below. / [image]');
      expect(q2).toEqual({ kind: 'mc', options, stem: 'Which of the following describes the change shown?' });
    });

    it('treats a mark painted at low opacity outside a group the same way', async () => {
      const r = await read([
        {
          texts: mcQuestion(1, 760, ['Which of the following happens when a harvest fails?'], options),
          paths: 'q /GS1 gs 0 g 40 640 m 300 900 400 500 560 700 c f Q',
          gstates: { GS1: '/ca 0.2' },
        },
      ]);
      expect(r.lines.some((l) => l.image)).toBe(false);
      expect(shape(r)[0].options).toEqual(options);
    });

    it('finds a pie chart whose slices are gradient fills, white lines between them', async () => {
      // Each slice: clipped to its wedge, filled with a gradient, then outlined in white.
      const wedge = (pts: string) => `q ${pts} h W n /Sh1 sh Q q 1 G 2 w ${pts} h S Q`;
      const r = await read([
        {
          texts: [
            { text: '1.', x: 42, y: 760 },
            { text: 'Study the chart below.', x: 66, y: 760 },
            { text: 'Rice 40%', x: 230, y: 650, size: 9 },
            { text: 'Wheat 35%', x: 160, y: 620, size: 9 },
            { text: 'Which crop has the largest share?', x: 66, y: 560 },
          ],
          paths: [wedge('200 640 m 200 720 l 280 640 l'), wedge('200 640 m 280 640 l 200 580 l'), wedge('200 640 m 200 580 l 140 660 l 200 720 l')].join(' '),
          shadings: { Sh1: '/ShadingType 2 /ColorSpace /DeviceGray /Coords [120 580 280 720] /Function << /FunctionType 2 /Domain [0 1] /C0 [0.3] /C1 [0.8] /N 1 >>' },
        },
      ]);
      expect(r.lines.map((l) => (l.image ? '<figure>' : l.raw))).toEqual(['1. Study the chart below.', '<figure>', 'Which crop has the largest share?']);
    });

    it('still finds a drawing outlined in black on a white fill', async () => {
      const r = await read([
        {
          texts: [{ text: '1.', x: 42, y: 760 }, { text: 'Refer to the box below.', x: 66, y: 760 }, { text: 'Which side is longer?', x: 66, y: 580 }],
          paths: '1 g 0 G 1 w 120 620 120 100 re B',
        },
      ]);
      expect(r.lines.map((l) => (l.image ? '<figure>' : l.raw))).toEqual(['1. Refer to the box below.', '<figure>', 'Which side is longer?']);
    });
  });

  it('reads an image-only file as a scan, with its page count', async () => {
    const scan = { images: [{ x: 0, y: 0, w: 595, h: 842 }] };
    const r = await read([scan, scan, scan]);
    expect(r.pages).toBe(3);
    expect(r.lines).toHaveLength(3);
    const a = analyseLines(r);
    expect(a.kind).toBe('scan');
  });

  it('takes the title from the metadata, else the first large line', async () => {
    const page = {
      texts: [
        { text: 'Mock Examination 2026', x: 200, y: 800, size: 16 },
        { text: '1. Define scarcity and explain why it exists in every economy.', x: 42, y: 760 },
        { text: '2. Explain the difference between a free good and an economic good.', x: 42, y: 736 },
      ],
    };
    expect((await read([page], { title: 'Microsoft Word - S5 Mock Paper 1.docx' })).title).toBe('S5 Mock Paper 1');
    expect((await read([page])).title).toBe('Mock Examination 2026');
  });

  it('drops rotated margin text', async () => {
    const r = await read([
      {
        texts: [
          { text: 'Answers written in the margins will not be marked', x: 20, y: 300, rotated: true },
          { text: '1. Define scarcity.', x: 42, y: 760 },
        ],
      },
    ]);
    expect(r.lines.map((l) => l.raw)).toEqual(['1. Define scarcity.']);
  });

  it('answers errors with a kind the dialog can word', async () => {
    expect(await readPdf(bufferOf(new TextEncoder().encode('PK\u0003\u0004 not a pdf at all')))).toEqual({ kind: 'notPdf' });
    expect(await readPdf(bufferOf(new TextEncoder().encode('%PDF-1.4\nthis is not really a pdf\n')))).toEqual({ kind: 'unreadable' });
    expect(await readPdf(bufferOf(makePdf([{ texts: [{ text: '1. Secret', x: 42, y: 760 }] }], { encrypted: true })))).toEqual({ kind: 'encrypted' });
  });

  it('leaves the caller’s buffer usable', async () => {
    const bytes = bufferOf(makePdf([{ texts: [{ text: '1. Define scarcity.', x: 42, y: 760 }] }]));
    await readPdf(bytes);
    expect(bytes.byteLength).toBeGreaterThan(0);
    expect(isPdfReadError(await readPdf(bytes))).toBe(false);
  });
});

describe('rendering pages', () => {
  // A `display` render waits for animation frames between steps, and a hidden or minimised
  // desktop window gets none: reading a scan stalled on page 1 until the window came back.
  it('renders with the print intent, which never waits for a frame', async () => {
    const pdf = { images: [{ x: 0, y: 0, w: 595, h: 842 }] };
    const bytes = bufferOf(makePdf([pdf, pdf]));
    const task = pdfjsLib().getDocument({ data: new Uint8Array(bytes.slice(0)) });
    const proto = Object.getPrototypeOf(await (await task.promise).getPage(1)) as { render: (params: { intent?: string }) => unknown };
    await task.destroy();
    const intents: Array<string | undefined> = [];
    const render = vi.spyOn(proto, 'render').mockImplementation((params) => {
      intents.push(params.intent);
      return { promise: Promise.resolve() };
    });
    const canvas = { width: 0, height: 0, getContext: () => ({ fillRect() {} }), toBlob: (done: (b: Blob) => void) => done(new Blob([new Uint8Array([1])])) };
    vi.stubGlobal('document', { createElement: () => canvas });
    try {
      const pages: number[] = [];
      for await (const page of renderPdfPages(bytes)) pages.push(page.page);
      expect(pages).toEqual([1, 2]);
      expect(intents).toEqual(['print', 'print']);
    } finally {
      render.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});
