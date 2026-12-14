import '@/registry';
import { describe, expect, it } from 'vitest';
import { PRESETS } from '@/ai/providers';
import type { Diagram } from '@/model/diagram';
import { findDiagramBlock } from '@/model/edits';
import { createDiagramBlock, createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import { plain } from '@/model/text';
import type { BiText, DiagramBlock, StructuredQuestion, Worksheet } from '@/model/types';
import { scriptedClient } from '@/translate/testKit';
import { applyModify, modifyOnce, readChatQuestion, type ChatAsk, type ModifyProposal } from '.';

/**
 * Modify this question changes a figure (k-0887): its words as ordinary changes, its geometry
 * (curves, points, axis scales, pie slices, chart series) as ops written with the diagram
 * model's own verbs, checked before the teacher sees them and written only while the figure is
 * as it was read. Template figures, scripted replies.
 */

const bi = (en: string): BiText => ({ en: [{ text: en }], zh: [] });
const ask = (message: string): ChatAsk => ({ message, history: [] });
const signal = new AbortController().signal;
const deps = (replies: string[]) => {
  const client = scriptedClient(replies);
  return { client, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } };
};

function setup(template = 'supply-demand') {
  const figure = createDiagramBlock(template);
  const base = createStructuredQuestion();
  const q: StructuredQuestion = {
    ...base,
    blocks: [createParagraphBlock(bi('The diagram shows the market for rice.'))],
    parts: [{ ...createPart(), blocks: [createParagraphBlock(bi('Explain the effect of a fall in income.')), figure], marks: 4 }],
  };
  const ws: Worksheet = { ...createWorksheet(), questions: [q] };
  return { q, ws, figure, cq: readChatQuestion(ws, q.id, 'en')!.rewrite! };
}
const op = (o: Partial<Record<string, unknown>>) => ({ op: 'moveCurve', id: '', x: 0, y: 0, value: 0, values: [], points: [], label: { en: '', zh: '' }, ...o });
const reply = (extra: object) => JSON.stringify({ fields: [], answer: '', marks: [], tables: [], diagrams: [], summary: { en: 'Done.', zh: '' }, ...extra });
const g = (...ops: object[]) => ({ diagrams: [{ id: 'G1', ops }] });
const run = (cq: ReturnType<typeof setup>['cq'], replies: string[]) => modifyOnce(cq, ask('change the diagram'), deps(replies).deps, signal);
const proposalOf = async (cq: ReturnType<typeof setup>['cq'], extra: object) => ((await run(cq, [reply(extra)])) as { proposal: ModifyProposal }).proposal;
const diagramOf = (ws: Worksheet, block: DiagramBlock): Diagram => findDiagramBlock(ws, block.id)!.diagram;
const curve = (d: Diagram, label: string) => d.curves.find((c) => plain(c.label?.en) === label)!;

describe('a figure in Modify', () => {
  it('reads its words as fields and the figure with short ids', () => {
    const { cq } = setup();
    expect(cq.fields.filter((f) => f.kind === 'diagram').map((f) => plain(f.text.en))).toEqual(expect.arrayContaining(['D', 'S']));
    const view = cq.diagrams![0];
    expect(view).toMatchObject({ key: 'G1', kind: 'axes' });
    expect(Object.keys(view.names)).toEqual(expect.arrayContaining(['c1', 'c2', 'p1']));
  });

  it('sends the curves and points with their places', async () => {
    const { cq } = setup();
    const { client, deps: d } = deps([reply({})]);
    await modifyOnce(cq, ask('x'), d, signal);
    const sent = JSON.parse(client.requests[0].turns[0].content).question;
    expect(sent.diagrams[0].curves[0]).toMatchObject({ id: 'c1', label: 'D' });
    expect(sent.diagrams[0].points[0]).toMatchObject({ id: 'p1', followsCurves: true });
    expect(client.requests[0].system).toContain('"moveCurve"');
  });

  it('renames a curve like any text, and moves it, in one accept; the equilibrium follows', async () => {
    const { ws, figure, cq } = setup();
    const label = cq.fields.find((f) => f.kind === 'diagram' && plain(f.text.en) === 'D')!;
    const before = diagramOf(ws, figure);
    const p = await proposalOf(cq, { fields: [{ id: label.key, en: 'D<sub>2</sub>', zh: '' }], ...g(op({ op: 'moveCurve', id: 'c1', x: -0.05 })) });
    expect(p.diagrams?.[0].lines[0].en).toBe('Move D left 5%');
    const out = applyModify(ws, p);
    expect(out.applied).toBe(true);
    const after = diagramOf(out.worksheet, figure);
    expect(after.curves[0].points.at(-1)!.x).toBeCloseTo(before.curves[0].points.at(-1)!.x - 0.05);
    expect(after.points[0].at.x).toBeLessThan(before.points[0].at.x);
    expect(after.curves[1]).toEqual(before.curves[1]);
    expect(after.curves[0].label?.en.map((r) => r.text)).toEqual(['D', '2']);
    // The paper handed in is untouched.
    expect(diagramOf(ws, figure)).toEqual(before);
  });

  it('a move past the edge trims the curve like a shift does, keeping its slope', async () => {
    const { ws, figure, cq } = setup();
    const before = diagramOf(ws, figure);
    const p = await proposalOf(cq, g(op({ op: 'moveCurve', id: 'c1', x: -0.2 })));
    const d = diagramOf(applyModify(ws, p).worksheet, figure).curves[0];
    const [a, b] = [before.curves[0].points[0], before.curves[0].points.at(-1)!];
    expect(d.points[0].x).toBeGreaterThanOrEqual(0);
    expect((d.points.at(-1)!.y - d.points[0].y) / (d.points.at(-1)!.x - d.points[0].x)).toBeCloseTo((b.y - a.y) / (b.x - a.x));
  });

  it('shifts a curve the textbook way: a new curve, its arrow and the new equilibrium', async () => {
    const { ws, figure, cq } = setup();
    const before = diagramOf(ws, figure);
    const p = await proposalOf(cq, g(op({ op: 'shiftCurve', id: 'c1', x: -0.15 })));
    const after = diagramOf(applyModify(ws, p).worksheet, figure);
    expect(after.curves).toHaveLength(before.curves.length + 1);
    expect(after.curves.at(-1)?.derive).toMatchObject({ kind: 'shift', of: before.curves[0].id });
    expect(after.arrows.length).toBeGreaterThan(before.arrows.length);
  });

  it('a figure that speaks both languages needs a new curve named in both', async () => {
    const { cq } = setup();
    expect(cq.sides).toEqual(['en', 'zh']);
    expect(cq.diagrams![0].diagram.curves[0].label?.zh.length).toBeGreaterThan(0);
    const ops = [op({ op: 'addCurve', points: [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }], label: { en: 'Pw', zh: '' } })];
    expect(await run(cq, [reply(g(...ops))])).toEqual({ kind: 'failed' });
  });

  it('names the curve a shift draws when the op gives a name', async () => {
    const { ws, figure, cq } = setup();
    const p = await proposalOf(cq, g(op({ op: 'shiftCurve', id: 'c1', x: -0.15, label: { en: 'D2', zh: 'D2' } })));
    const after = diagramOf(applyModify(ws, p).worksheet, figure);
    expect(plain(after.curves.at(-1)!.label?.en)).toBe('D2');
    const plainShift = await proposalOf(cq, g(op({ op: 'shiftCurve', id: 'c1', x: -0.15 })));
    expect(plain(diagramOf(applyModify(ws, plainShift).worksheet, figure).curves.at(-1)!.label?.en)).toBe('D1');
  });

  it('redraws a curve, adds one, moves a free point and sets an axis scale', async () => {
    const { ws, figure, cq } = setup();
    const p = await proposalOf(
      cq,
      g(
        op({ op: 'setCurve', id: 'c2', points: [{ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.6 }] }),
        op({ op: 'addCurve', points: [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }], label: { en: 'Pw', zh: 'Pw' } }),
        op({ op: 'axisMax', id: 'y', value: 100 }),
      ),
    );
    const after = diagramOf(applyModify(ws, p).worksheet, figure);
    expect(curve(after, 'S').points).toEqual([{ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.6 }]);
    expect(after.curves).toHaveLength(3);
    expect(after.y.max).toBe(100);
  });

  it('removes a curve and leaves nothing pointing at it', async () => {
    const { ws, figure, cq } = setup();
    const p = await proposalOf(cq, g(op({ op: 'remove', id: 'c2' })));
    const after = diagramOf(applyModify(ws, p).worksheet, figure);
    expect(after.curves.map((c) => plain(c.label?.en))).toEqual(['D']);
    for (const mark of after.points) expect(mark.anchor).toBeUndefined();
  });

  it('sets a pie slice and a bar chart series', async () => {
    const pie = setup('pie');
    const slice = pie.cq.diagrams![0].diagram.pie!.slices[0];
    const p = await proposalOf(pie.cq, g(op({ op: 'setSlice', id: 's1', value: slice.value + 10 })));
    expect(diagramOf(applyModify(pie.ws, p).worksheet, pie.figure).pie!.slices[0].value).toBe(slice.value + 10);

    const bar = setup('bar-chart');
    const count = bar.cq.diagrams![0].diagram.chart!.categories.length;
    const values = Array.from({ length: count }, (_, i) => (i + 1) * 5);
    const q = await proposalOf(bar.cq, g(op({ op: 'setSeries', id: 'r1', values })));
    expect(diagramOf(applyModify(bar.ws, q).worksheet, bar.figure).chart!.series[0].values).toEqual(values);
  });

  const broken: Array<[string, object[]]> = [
    ['a curve that is not there', [op({ op: 'moveCurve', id: 'c9', x: 0.1 })]],
    ['a move of nothing', [op({ op: 'moveCurve', id: 'c1' })]],
    ['a move that takes the whole curve off the plot', [op({ op: 'moveCurve', id: 'c1', x: -1 })]],
    ['a curve with one point', [op({ op: 'setCurve', id: 'c2', points: [{ x: 0.1, y: 0.1 }] })]],
    ['a point off the plot', [op({ op: 'setCurve', id: 'c2', points: [{ x: 0.1, y: 0.1 }, { x: 1.4, y: 0.5 }] })]],
    ['a curve with no name', [op({ op: 'addCurve', points: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.5 }] })]],
    ['a point that follows its curves', [op({ op: 'movePoint', id: 'p1', x: 0.3, y: 0.3 })]],
    ['a scale of zero', [op({ op: 'axisMax', id: 'x', value: 0 })]],
    ['a pie op on a figure with axes', [op({ op: 'setSlice', id: 's1', value: 3 })]],
    ['a curve removed twice', [op({ op: 'remove', id: 'c2' }), op({ op: 'remove', id: 'c2' })]],
  ];
  it.each(broken)('rejects %s: no proposal, asked again once, then failed', async (_name, ops) => {
    const { cq } = setup();
    const { client, deps: d } = deps([reply(g(...ops))]);
    expect(await modifyOnce(cq, ask('x'), d, signal)).toEqual({ kind: 'failed' });
    expect(client.requests).toHaveLength(2);
  });

  it('rejects a series of the wrong length and a pie left empty', async () => {
    const bar = setup('bar-chart');
    expect(await run(bar.cq, [reply(g(op({ op: 'setSeries', id: 'r1', values: [1, 2] })))])).toEqual({ kind: 'failed' });
    const pie = setup('pie');
    const slices = pie.cq.diagrams![0].diagram.pie!.slices.length;
    const zero = Array.from({ length: slices }, (_, i) => op({ op: 'setSlice', id: `s${i + 1}`, value: 0 }));
    expect(await run(pie.cq, [reply(g(...zero))])).toEqual({ kind: 'failed' });
  });

  it('writes nothing when the figure changed since the proposal', async () => {
    const { ws, q, figure, cq } = setup();
    const p = await proposalOf(cq, g(op({ op: 'moveCurve', id: 'c1', x: -0.1 })));
    const edited: Worksheet = { ...ws, questions: [{ ...q, parts: [{ ...q.parts[0], blocks: [q.parts[0].blocks[0], { ...figure, diagram: { ...figure.diagram, title: bi('Rice') } }] }] }] };
    expect(applyModify(edited, p)).toEqual({ worksheet: edited, applied: false });
    expect(applyModify(ws, p).applied).toBe(true);
  });

  it('a follow-up carries the waiting figure ops as the draft', async () => {
    const { cq } = setup();
    const first = await proposalOf(cq, g(op({ op: 'moveCurve', id: 'c1', x: -0.1 })));
    const { client, deps: d } = deps([reply({})]);
    await modifyOnce(cq, ask('a bit more'), d, signal, first);
    expect(JSON.parse(client.requests[0].turns[0].content).draft.diagrams[0]).toMatchObject({ id: 'G1', ops: [{ op: 'moveCurve', id: 'c1', x: -0.1 }] });
  });
});
