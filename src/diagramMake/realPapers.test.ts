import { describe, expect, it } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { emptyScene, emptySpec } from '@/diagramGen/schema';
import type { DiagramSpec } from '@/diagramGen/types';
import { createDiagramBlock, createImageBlock, createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import type { BiText, ContentBlock, StructuredQuestion } from '@/model/types';
import { scriptedClient } from '@/translate/testKit';
import { checkDrawnAnswer, labelsTwice, missingConcepts, offLras } from './checks';
import { asksForDiagram, figureMention, refusesDiagram } from './cues';
import { isPartialFigure, runJobs } from './run';
import { blankAxes, triageQuestion } from './triage';
import { writeProposal } from './write';

/**
 * What the k-0764 live set (real school mock Paper 2s through the app's own import) taught the
 * free reading, before any call was paid for. Wording invented here, in the papers' patterns.
 */

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';
const bi = (en: string, zh = ''): BiText => ({ en: [{ text: en }], zh: zh ? [{ text: zh }] : [] });

describe('"without using a diagram": no drawing is made', () => {
  it('reads the refusal in English and 中文, and not in an ordinary ask', () => {
    for (const text of [
      'Explain your answer without using a diagram.',
      'Without using any diagram, explain how the policy would affect property prices.',
      'WITHOUT using a diagram, explain the change.',
      'No diagram is required.',
      'Do not draw a diagram.',
    ]) {
      expect(refusesDiagram(text), text).toBe(true);
    }
    for (const text of ['毋須繪圖，解釋政策對樓價的影響。', '試解釋你的答案（不用畫圖）。', '無須使用圖表，解釋其變化。']) {
      expect(refusesDiagram(text), text).toBe(true);
    }
    for (const text of ['With the aid of a diagram, explain the change.', 'Explain with a diagram.', '試以圖解釋價格的變化。', 'Indicate the gap in Figure 2.']) {
      expect(refusesDiagram(text), text).toBe(false);
      expect(asksForDiagram(text), text).toBe(true);
    }
  });

  it('a part that says not to draw gets no job even when its answer talks of shifts, and the figure is still copied', () => {
    const picture = { ...createImageBlock(PNG, 320, 240), pictureWords: ['Rental index', '2018', '2019', '2020'] };
    const q: StructuredQuestion = {
      ...createStructuredQuestion(),
      blocks: [createParagraphBlock(bi('The chart below shows the rental index for private housing.')), picture],
      parts: [
        { ...createPart(), blocks: [createParagraphBlock(bi('Without using a diagram, explain how the trend in rents may change the waiting time.'))], answer: bi('Rents rose, so the demand for public housing shifted to the right and the waiting time rose.') },
        { ...createPart(), blocks: [createParagraphBlock(bi('Can we conclude that demand was inelastic? Explain your answer without using a diagram.'))], answer: bi('No. The demand curve shifted to the left, as the diagram would show.') },
      ],
    };
    const ws = { ...createWorksheet(), questions: [q] };
    const t = triageQuestion(ws, q.id, ['en'])!;
    expect(t.jobs.map((j) => j.kind)).toEqual(['recreate']);
    expect(t.skips).toEqual([]);
  });
});

describe('the 中文 ask "以一幅圖2輔助說明你的答案" (an app-translated paper)', () => {
  it('reads the 中文 asks that name a figure, and not "the figure below"', () => {
    for (const text of ['以一幅圖2輔助說明你的答案。', '借助圖1，解釋價格的變化。', '利用圖2解釋你的答案。', '試輔以圖3說明。']) expect(asksForDiagram(text), text).toBe(true);
    for (const text of ['以下圖顯示人民幣匯率的變動。', '以上圖表顯示失業率。']) expect(asksForDiagram(text), text).toBe(false);
  });
});

describe(`"Illustrate in a diagram … in the diagram": the student's own diagram, not a missing figure`, () => {
  it(`a bare "the diagram" after the ask brings one in is the student's; a pointed one still points`, () => {
    expect(figureMention('Illustrate the situation in a diagram. Indicate the changes in domestic production in the diagram.')).toBeNull();
    expect(figureMention('With the aid of a diagram, explain the change. Label the new equilibrium on the diagram.')).toBeNull();
    expect(figureMention('Draw the new equilibrium on the diagram.')).toEqual({ label: '', words: 'the diagram' });
    expect(figureMention('Illustrate the change in a diagram, using the diagram below as a start.')).toEqual({ label: '', words: 'the diagram below' });
    expect(figureMention('Draw a diagram. Then shade the loss in Figure 2.')?.label).toBe('Figure 2');
  });

  it('the question gets one model answer diagram, not a missing figure with a drawing on it', () => {
    const q: StructuredQuestion = {
      ...createStructuredQuestion(),
      blocks: [createParagraphBlock(bi('A small open economy increases the unit tariff imposed on Good X.'))],
      parts: [
        {
          ...createPart(),
          blocks: [createParagraphBlock(bi('Illustrate the situation in a diagram. Indicate the changes in domestic production and consumption in the diagram.'))],
          answer: bi('The world price plus tariff rises from Pw+T1 to Pw+T2. Domestic production rises from Q1 to Q2 and consumption falls from Q3 to Q4.'),
        },
      ],
    };
    const ws = { ...createWorksheet(), questions: [q] };
    expect(triageQuestion(ws, q.id, ['en'])!.jobs.map((j) => j.kind)).toEqual(['model']);
  });
});

describe('a part that names "Figure 2" printed in a sibling part', () => {
  const figure = () => ({ ...createImageBlock(PNG, 320, 240), pictureWords: ['Price level', 'AD', 'SRAS', 'LRAS', 'Yf', 'Real output'] });
  const part = (text: string, answer: string, blocks: ContentBlock[] = []) => ({ ...createPart(), blocks: [createParagraphBlock(bi(text)), ...blocks], answer: bi(answer) });

  it('reads the question\'s one figure: both parts draw on it, each on a copy in its own answer', () => {
    const picture = figure();
    const q: StructuredQuestion = {
      ...createStructuredQuestion(),
      blocks: [createParagraphBlock(bi('There exists a deflationary (output) gap in Country A.'))],
      parts: [
        part('Indicate the deflationary (output) gap in Figure 2.', 'Equilibrium output Y1 < full-employment output Yf on LRAS.'),
        part('Country B imposed a tariff on Country A’s exports. Explain the effect on the gap with the aid of Figure 2.', 'Exports fall, so AD shifts to the left to AD1 and the gap widens.', [picture]),
      ],
    };
    const ws = { ...createWorksheet(), questions: [q] };
    const t = triageQuestion(ws, q.id, ['en'])!;
    expect(t.jobs.map((j) => [j.kind, j.part, j.kind === 'answer' ? [j.on, j.mode] : null])).toEqual([
      ['recreate', '(b)', null],
      ['answer', '(a)', [{ kind: 'job', jobId: `recreate:${picture.id}` }, 'copy']],
      ['answer', '(b)', [{ kind: 'job', jobId: `recreate:${picture.id}` }, 'copy']],
    ]);
  });

  it('with two figures in other parts, a named one is not guessed', () => {
    const q: StructuredQuestion = {
      ...createStructuredQuestion(),
      blocks: [createParagraphBlock(bi('An economy.'))],
      parts: [
        part('Indicate the gap in Figure 2.', 'Y1 < Yf.'),
        part('Explain with the aid of Figure 3.', 'AD shifts to the left to AD1.', [figure()]),
        part('Explain with the aid of Figure 4.', 'SRAS shifts to the left to SRAS1.', [figure()]),
      ],
    };
    const ws = { ...createWorksheet(), questions: [q] };
    const t = triageQuestion(ws, q.id, ['en'])!;
    expect(t.skips.map((s) => [s.part, s.reason])).toEqual([['(a)', 'severalFigures']]);
  });
});

describe('a figure the paper prints only partly drawn: the answer is drawn whole on it (k-0764 live set)', () => {
  const gemini = PRESETS.gemini;
  const reply = (text: string, charged = 10) => ({ text, finish: 'stop', dialect: 'gemini-schema', model: 'f', ms: 1, charged }) as never;
  const axes = (curves: DiagramSpec['curves']): DiagramSpec => {
    const spec = emptySpec('curves');
    spec.placement = 'question';
    spec.xAxis = { en: 'Real output', zh: '實質產出' };
    spec.yAxis = { en: 'Price level', zh: '物價水平' };
    spec.curves = curves;
    return spec;
  };
  const recreated = (spec: DiagramSpec) => JSON.stringify({ ...spec, seen: ['Price level', 'Real output'], drawable: 'yes', arrows: [], what: { en: 'axes', zh: '座標軸' } });
  const adas = (): DiagramSpec =>
    axes([
      { id: 'ad', role: 'demand', slope: 'normal', place: 'mid', label: 'AD', through: [] },
      { id: 'sras', role: 'supply', slope: 'normal', place: 'mid', label: 'SRAS', through: [] },
    ] as never);
  const question = (answer: string) => {
    const fig = { ...createImageBlock(PNG, 320, 240), pictureWords: ['Price level', 'Real output'] };
    const q: StructuredQuestion = {
      ...createStructuredQuestion(),
      blocks: [createParagraphBlock(bi('The government levies a general sales tax.'))],
      parts: [{ ...createPart(), blocks: [createParagraphBlock(bi('With the aid of Figure 1, explain the effect on the price level.')), fig], answer: bi(answer) }],
    };
    return { ws: { ...createWorksheet(), questions: [q] }, q, fig };
  };

  it('reads empty axes and a lone curve as partly drawn; a market or a chart is not', () => {
    expect(isPartialFigure(createDiagramBlock().diagram)).toBe(createDiagramBlock().diagram.curves.length < 2);
    const blank = { ...createDiagramBlock().diagram, curves: [] };
    expect(isPartialFigure(blank)).toBe(true);
    expect(isPartialFigure({ ...blank, curves: [curve('d', 'D', [{ x: 1, y: 9 }, { x: 9, y: 1 }])] })).toBe(true);
    expect(isPartialFigure({ ...blank, curves: [curve('d', 'D', [{ x: 1, y: 9 }, { x: 9, y: 1 }]), curve('s', 'S', [{ x: 1, y: 1 }, { x: 9, y: 9 }])] })).toBe(false);
    expect(isPartialFigure({ ...blank, axes: 'none' })).toBe(false);
  });

  it('empty axes: the diagram maker draws the whole answer on axes with their titles, into the answer, standing alone', async () => {
    const { ws, q, fig } = question('The sales tax lowers SRAS: SRAS shifts to the left, the price level rises and output falls.');
    const t = triageQuestion(ws, q.id, ['en'])!;
    expect(t.jobs.map((j) => j.kind)).toEqual(['recreate', 'answer']);
    const client = scriptedClient([reply(recreated(axes([])), 14), reply(recreated(axes([])), 14), reply(JSON.stringify(adas()), 30), reply(JSON.stringify({ steps: [], skipped: [] }), 8)]);
    const { proposals } = await runJobs(ws, t, ['en'], { client, preset: gemini }, new AbortController().signal);
    // Bare axes fail one of Recreate's own checks here (its repair turn returns them again).
    expect(client.requests.map((r) => r.feature)).toEqual(['diagram.recreate', 'diagram.recreate', 'studio.diagram']);
    const note = JSON.parse(client.requests[2].turns[0].content).figure as string;
    expect(note).toContain('EMPTY AXES');
    expect(note).toContain('y-axis "Price level", x-axis "Real output"');
    const [copy, answer] = proposals;
    expect(copy.write).toMatchObject({ kind: 'replacePicture', pictureId: fig.id });
    expect(answer).toMatchObject({ state: 'ready', write: { kind: 'model' } });
    expect(answer.dependsOn).toBeUndefined();
    expect(answer.findings.some((f) => f.from === 'make' && f.code === 'completed')).toBe(true);
    // Written without the copy: the teacher may keep the printed picture and still take the answer.
    const done = writeProposal(ws, answer, 'en');
    expect('worksheet' in done).toBe(true);
  });

  it('a lone curve: the note names what is printed and asks for a figure the student completes', async () => {
    const { ws, q } = question('The supply curve shifts upward by the tax; price rises and quantity falls.');
    const t = triageQuestion(ws, q.id, ['en'])!;
    const lone = axes([{ id: 'd', role: 'demand', slope: 'normal', place: 'mid', label: 'D', through: [] }] as never);
    const scene: DiagramSpec = { ...emptySpec('scene'), placement: 'question', scene: { ...emptyScene(), type: 'unitTax', given: ['D'] } };
    const client = scriptedClient([reply(recreated(lone)), reply(JSON.stringify(scene))]);
    const { proposals } = await runJobs(ws, t, ['en'], { client, preset: gemini }, new AbortController().signal);
    expect(client.requests.map((r) => r.feature)).toEqual(['diagram.recreate', 'studio.diagram']);
    const note = JSON.parse(client.requests[1].turns[0].content).figure as string;
    expect(note).toContain('showing only D');
    expect(note).toContain('scene.given = exactly the printed parts');
    expect(proposals[1]).toMatchObject({ state: 'ready', write: { kind: 'model' } });
  });
});

describe('the checks on what was drawn: areas, gaps and full employment the answer asks for', () => {
  const blank = () => ({ ...createDiagramBlock().diagram, curves: [], points: [], labels: [], areas: [] });
  const pieces = (...texts: string[]) => texts.map((text) => ({ id: text, kind: 'point' as const, text }));

  it('an area a marking point asks to show, missing from the drawing, is named (both languages); a passing mention is not', () => {
    const d = { ...blank(), labels: [{ id: 'l', at: { x: 5, y: 5 }, text: bi('Increase in DWL'), answer: true as const }] };
    expect(missingConcepts(d, pieces('Correct indication of gain in total social surplus', 'Correct indication of increase in deadweight loss'))).toEqual(['total social surplus']);
    expect(missingConcepts(d, pieces('Total social surplus increases.'))).toEqual([]);
    expect(missingConcepts(d, pieces('正確標示社會盈餘的增加'))).toEqual(['社會盈餘']);
    expect(missingConcepts(d, pieces('Diagram: Decrease in AD and larger deflationary output gap'))).toEqual(['output gap']);
    expect(missingConcepts({ ...d, labels: [{ id: 'g', at: { x: 5, y: 5 }, text: bi('deflationary gap') }] }, pieces('Diagram: larger deflationary output gap'))).toEqual([]);
    expect(missingConcepts(d, pieces('Diagram: a larger deflationary (output) gap'))).toEqual(['deflationary (output) gap']);
    // The EDB 2025 term (差距) and the older one (缺口).
    expect(missingConcepts(d, pieces('→ 圖表：總需求減少及通縮差距擴大'))).toEqual(['通縮差距']);
    expect(missingConcepts(d, pieces('圖表：通縮（產出）缺口擴大'))).toEqual(['通縮（產出）缺口']);
    expect(missingConcepts({ ...d, labels: [{ id: 'g', at: { x: 5, y: 5 }, text: bi('', '通縮差距') }] }, pieces('→ 圖表：通縮差距擴大'))).toEqual([]);
  });

  it('"restore full employment" with the new equilibrium off LRAS is flagged; on it, or with no such claim, it is not', () => {
    const lras = curve('lras', 'LRAS', [{ x: 6, y: 0 }, { x: 6, y: 10 }]);
    const ad = curve('ad', 'AD', [{ x: 1, y: 9 }, { x: 9, y: 1 }]);
    const at = (x: number) => ({ ...blank(), curves: [lras, ad], points: [{ id: 'e1', at: { x, y: 4 }, label: bi('E_1'), answer: true as const }] });
    const restore = pieces('Wages fall, SRAS shifts to the right until output returns to the full employment level Yf.');
    expect(offLras(at(5), restore)).toBe(true);
    expect(offLras(at(6.1), restore)).toBe(false);
    expect(offLras(at(5), pieces('AD shifts to the left and output falls.'))).toBe(false);
    expect(checkDrawnAnswer(at(5), restore).map((f) => (f.from === 'make' ? f.code : f.from))).toContain('offLras');
  });
});

function curve(id: string, label: string, points: Array<{ x: number; y: number }>) {
  return { id, points, shape: 'straight' as const, label: bi(label) };
}

describe('empty, untitled axes printed for the student: not copied (k-0764 live set)', () => {
  const axesPicture = (words: string[], lines = 2) => ({
    ...createImageBlock(PNG, 320, 240),
    pictureWords: words,
    pictureLines: Array.from({ length: lines }, (_, i) => ({ d: i ? [0, 0, 10, 0] : [0, 0, 0, 10] })),
  });

  it('reads blank axes from their two lines and lone "0"; titled axes, a curve or a scan are not blank', () => {
    expect(blankAxes(axesPicture(['0']))).toBe(true);
    expect(blankAxes(axesPicture([]))).toBe(true);
    expect(blankAxes(axesPicture(['Price level ($)', 'Real Output']))).toBe(false);
    expect(blankAxes(axesPicture(['0'], 3))).toBe(false);
    expect(blankAxes({ ...createImageBlock(PNG, 320, 240), pictureWords: ['0'] })).toBe(false);
  });

  it('no copy is made, said on its row, and the ask is answered by a model diagram', () => {
    const blank = axesPicture(['0']);
    const q: StructuredQuestion = {
      ...createStructuredQuestion(),
      blocks: [createParagraphBlock(bi('Russia reduces its exports of wheat to Syria. The price of bread is regulated.'))],
      parts: [{ ...createPart(), blocks: [createParagraphBlock(bi('Explain how the measure would make the shortage worse, with the aid of a diagram.')), blank], answer: bi('Supply decreases, so the supply curve shifts to the left. At the ceiling price the shortage increases.') }],
    };
    const ws = { ...createWorksheet(), questions: [q] };
    const t = triageQuestion(ws, q.id, ['en'])!;
    expect(t.jobs.map((j) => j.kind)).toEqual(['model']);
    expect(t.skips).toEqual([{ questionId: q.id, part: '(a)', reason: 'blankAxes', pictureId: blank.id }]);
  });
});

describe('a label printed twice (k-0764 live set: "P₂" as a tick and again as a label)', () => {
  it('is named; distinct labels and empty ones are not', () => {
    const base = { ...createDiagramBlock().diagram, curves: [curve('d', 'D', [{ x: 1, y: 9 }, { x: 9, y: 1 }])], labels: [], areas: [] };
    const pt = (id: string, y: string) => ({ id, at: { x: 5, y: 5 }, yTickLabel: bi(y) });
    expect(labelsTwice({ ...base, points: [pt('a', 'P_1'), pt('b', 'P_2')], labels: [{ id: 'l', at: { x: 1, y: 6 }, text: bi('P_2'), answer: true as const }] })).toEqual(['P_2']);
    expect(labelsTwice({ ...base, points: [pt('a', 'P_1'), pt('b', 'P_2')] })).toEqual([]);
    expect(labelsTwice({ ...base, points: [pt('a', ''), pt('b', '')] })).toEqual([]);
  });
});
