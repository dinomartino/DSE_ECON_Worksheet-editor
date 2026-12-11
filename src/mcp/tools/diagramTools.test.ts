import { beforeEach, describe, expect, it } from 'vitest';
import type { Step } from '@/diagramAnswer/types';
import { systemPrompt as answerSystem } from '@/diagramAnswer/prompt';
import { systemPrompt as recreateSystem } from '@/diagramRecreate/prompt';
import { emptySpec } from '@/diagramGen/schema';
import type { DiagramSpec } from '@/diagramGen/types';
import { answerBlocksOf } from '@/model/answerBlocks';
import { hasAnswerLayer } from '@/model/diagramAnswers';
import { findDiagramBlock, findFigureBlock } from '@/model/edits';
import { createImageBlock, createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import type { BiText, ContentBlock, ImageBlock, QuestionPart, StructuredQuestion, Worksheet } from '@/model/types';
import { useWorksheetStore } from '@/store/worksheetStore';
import { handleMcpMessage } from '../server';
import { openInStore } from '../testKit';
import type { McpChange, ToolContext, ToolResult } from '../types';
import { addDiagrams, diagramInputs, PICTURE_BUDGET } from './diagrams';

/**
 * ✦ Make diagrams through the teacher's own AI app (k-0764 step 4): the jobs and each engine's
 * request word for word, the pictures attached, the AI's replies through the same engines and
 * checks, a failing reply refused with its reasons, the rest written in one ⌘Z with the notice.
 */

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';
const bi = (en: string): BiText => ({ en: en ? [{ text: en }] : [], zh: [] });
const para = (en: string) => createParagraphBlock(bi(en));
const picture = (): ImageBlock => ({ ...createImageBlock(PNG, 320, 240), pictureWords: ['Price', 'S', 'D', 'Quantity'] });
const part = (text: string, answer: string): QuestionPart => ({ ...createPart(), blocks: [para(text)], answer: bi(answer) });

function paper(stem: ContentBlock[], parts: QuestionPart[]): { worksheet: Worksheet; question: StructuredQuestion } {
  const question: StructuredQuestion = { ...createStructuredQuestion(), blocks: stem, parts };
  const ws = createWorksheet();
  return { worksheet: { ...ws, questions: [question], flow: [...ws.flow, { type: 'question', id: question.id }] }, question };
}

function startingMarket(): DiagramSpec {
  const spec = emptySpec('curves');
  spec.placement = 'question';
  spec.xAxis = { en: 'Quantity', zh: '數量' };
  spec.yAxis = { en: 'Price', zh: '價格' };
  spec.curves = [
    { id: 'd', role: 'demand', slope: 'normal', place: 'mid', label: 'D', through: [] },
    { id: 's', role: 'supply', slope: 'normal', place: 'mid', label: 'S', through: [] },
  ] as never;
  spec.points = [{ a: 'd', b: 's', name: 'E_0', xTick: 'Q_0', yTick: 'P_0' }] as never;
  return spec;
}

const copyReply = () => ({ ...startingMarket(), seen: ['Price', 'Quantity', 'S', 'D'], drawable: 'yes', arrows: [], what: { en: 'a market', zh: '市場' } });
const shiftS: Step = { op: 'shift', curve: 'S', dir: 'left', size: 'medium', label: 'S_1', from: ['a1'] };
const wrongWay: Step = { ...shiftS, dir: 'right' };
const meetS1: Step = { op: 'meet', a: 'S_1', b: 'D', label: 'E_1', xTick: 'Q_1', yTick: 'P_1', from: ['a1'] };
const SUPPLY_FALL = 'Supply decreases, so the supply curve shifts to the left from S to S1. The new equilibrium is E1: price rises to P1 and quantity falls to Q1.';

interface Req {
  format: string;
  request: unknown;
  pictures?: number[];
}
/** The replies' shape, as far as these tests read it. */
interface Reply {
  jobs: Array<{ id: string; kind: string; requests: Req[] }>;
  formats: string[];
  written: Array<{ job: string; blockId: string }>;
  refused: Array<{ job: string; why: string[]; needs?: string; notes: string[]; requests?: Req[] }>;
  next: Array<{ job: string; needs: string; requests: Req[] }>;
  note: string;
}
const out = (r: ToolResult) => r.structuredContent as unknown as Reply;
const store = () => useWorksheetStore.getState();

let changes: McpChange[];
function open(worksheet: Worksheet): ToolContext {
  changes = [];
  const ctx = openInStore(worksheet);
  store().setMode({ language: 'en' });
  return { ...ctx, onChange: (change) => changes.push(change) };
}

/** A question with a pictured market and a part that draws on it. */
function pictured() {
  const fig = picture();
  const built = paper([para('The figure shows the market for rice.'), fig], [part('With the aid of the figure, explain the effect of a fall in supply.', SUPPLY_FALL)]);
  return { ...built, fig };
}

describe('diagram_inputs', () => {
  beforeEach(() => {
    changes = [];
  });

  it('lists the jobs with the request Recreate would send, the picture attached, and the drawing on the copy for later', async () => {
    const { worksheet, fig } = pictured();
    const ctx = open(worksheet);
    const result = await diagramInputs.run({ number: 1 }, ctx);
    expect(result.isError).toBeUndefined();
    const { jobs, formats } = out(result);
    expect(jobs.map((j) => j.kind)).toEqual(['recreate', 'answer']);
    expect(jobs[0]).toMatchObject({ id: `recreate:${fig.id}`, picture: fig.id, requests: [{ format: 'recreate', pictures: [1] }] });
    // The engine's own payload, as it would send it: the picture's words among it.
    expect(JSON.stringify(jobs[0].requests[0].request)).toContain('Quantity');
    expect(jobs[1]).toMatchObject({ requests: [], after: `recreate:${fig.id}` });
    expect(formats).toEqual(['recreate']);
    expect(result.images).toEqual([{ label: 'Picture 1', image: { type: 'image', mimeType: 'image/png', data: PNG.slice('data:image/png;base64,'.length) } }]);
    // Reading changes nothing.
    expect(store().worksheet).toBe(useWorksheetStore.getState().worksheet);
    expect(findFigureBlock(store().worksheet, fig.id)?.kind).toBe('image');
    expect(changes).toEqual([]);
  });

  it('gives a format\'s instructions word for word', async () => {
    const ctx = open(pictured().worksheet);
    const text = async (format: string) => (await diagramInputs.run({ format }, ctx)).content[0].text;
    expect(await text('recreate')).toContain(recreateSystem());
    expect(await text('steps')).toContain(answerSystem());
    // Each format's reply stays under an app's tool-reply limit (Claude Code: 25,000 tokens; ~3 characters a token at worst).
    for (const format of ['recreate', 'diagram', 'steps']) expect((await text(format)).length).toBeLessThan(75_000);
    expect((await diagramInputs.run({ format: 'svg' }, ctx)).isError).toBe(true);
  });

  it('says why when there is nothing to draw', async () => {
    const { worksheet } = paper([para('Rice is a staple food.')], [part('Explain why the demand for rice is price inelastic.', 'Few substitutes.')]);
    const result = await diagramInputs.run({ number: 1 }, open(worksheet));
    expect(out(result)).toMatchObject({ jobs: [], note: 'Nothing to draw for this question.' });
    expect((await diagramInputs.run({ number: 9 }, open(worksheet))).isError).toBe(true);
  });

  it('leaves out a picture over the reply\'s budget, and says which', async () => {
    const huge = { ...picture(), src: `data:image/png;base64,${'A'.repeat(PICTURE_BUDGET + 4)}` };
    const { worksheet } = paper([para('The figure shows the market for rice.'), huge], [part('With the aid of the figure, explain the effect of a fall in supply.', SUPPLY_FALL)]);
    const result = await diagramInputs.run({ number: 1 }, open(worksheet));
    expect(result.images).toBeUndefined();
    expect(result.content.at(-1)?.text).toBe('Picture 1 could not be attached (too large, or not an image).');
  });

  it('sends its pictures as MCP image content after the text', async () => {
    const ctx = open(pictured().worksheet);
    const line = await handleMcpMessage(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'diagram_inputs', arguments: { number: 1 } } }), ctx);
    const content = JSON.parse(line!).result.content;
    expect(content.map((c: { type: string; text?: string }) => c.text === 'Picture 1' ? 'label' : c.type)).toEqual(['text', 'label', 'image']);
    expect(JSON.parse(line!).result.images).toBeUndefined();
  });
});

describe('add_diagrams', () => {
  it('writes a copy that passes in one undo step, then returns the request for the drawing on it', async () => {
    const { worksheet, fig } = pictured();
    const ctx = open(worksheet);
    const before = store().worksheet;
    const result = await addDiagrams.run({ number: 1, items: [{ job: `recreate:${fig.id}`, recreate: copyReply() }] }, ctx);
    expect(result.isError).toBeUndefined();
    const r = out(result);
    expect(r.written.map((w) => w.job)).toEqual([`recreate:${fig.id}`]);
    expect(r.refused).toEqual([]);
    expect(r.next).toEqual([expect.objectContaining({ job: expect.stringMatching(/^answer:/), needs: 'steps', requests: [expect.objectContaining({ format: 'steps' })] })]);
    const copy = findDiagramBlock(store().worksheet, r.written[0].blockId)!;
    expect(copy.fromPicture?.id).toBe(fig.id);
    expect(hasAnswerLayer(copy.diagram)).toBe(false);
    expect(changes).toEqual([{ kind: 'diagrams', number: 1, count: 1 }]);
    store().undo();
    expect(store().worksheet).toEqual(before);
  });

  it('draws the answer in red on the copy from the AI\'s steps', async () => {
    const { worksheet, fig } = pictured();
    const ctx = open(worksheet);
    const first = out(await addDiagrams.run({ number: 1, items: [{ job: `recreate:${fig.id}`, recreate: copyReply() }] }, ctx));
    const answerJob = first.next[0].job;
    // Now on the diagram in the paper: the same job id, read again.
    const inputs = out(await diagramInputs.run({ number: 1 }, ctx));
    expect(inputs.jobs.map((j) => j.id)).toEqual([answerJob]);
    expect(inputs.jobs[0].requests[0].request).toEqual(first.next[0].requests[0].request);
    const second = out(await addDiagrams.run({ number: 1, items: [{ job: answerJob, steps: JSON.stringify({ steps: [shiftS, meetS1], skipped: [] }) }] }, ctx));
    expect(second.written).toHaveLength(1);
    const drawn = findDiagramBlock(store().worksheet, first.written[0].blockId)!;
    expect(hasAnswerLayer(drawn.diagram)).toBe(true);
    expect(changes.map((c) => c.kind)).toEqual(['diagrams', 'diagrams']);
  });

  it('refuses a drawing that fails a check, with the reasons, and writes nothing', async () => {
    const { worksheet, fig } = pictured();
    const ctx = open(worksheet);
    await addDiagrams.run({ number: 1, items: [{ job: `recreate:${fig.id}`, recreate: copyReply() }] }, ctx);
    const job = out(await diagramInputs.run({ number: 1 }, ctx)).jobs[0].id;
    const before = store().worksheet;
    const result = await addDiagrams.run({ number: 1, items: [{ job, steps: { steps: [wrongWay, { ...meetS1 }], skipped: [] } }] }, ctx);
    expect(result.isError).toBe(true);
    const r = out(result);
    expect(r.written).toEqual([]);
    expect(r.refused).toEqual([expect.objectContaining({ job, why: expect.arrayContaining([expect.stringMatching(/The answer says otherwise/)]) })]);
    // The labels the drawing lacks are named once, by the steps engine, not again by the drawn-answer check.
    expect(r.refused[0].notes.filter((n) => n.includes('S1'))).toHaveLength(1);
    expect(store().worksheet).toBe(before);
    expect(changes.map((c) => c.kind)).toEqual(['diagrams']);
  });

  it('a model answer on plain curves: asks for the steps with their request, then writes it into the answer', async () => {
    const { worksheet } = paper([para('Bad weather hits the rice harvest.')], [part('With the aid of a diagram, explain the effect on the price of rice.', SUPPLY_FALL)]);
    const ctx = open(worksheet);
    const inputs = out(await diagramInputs.run({ number: 1 }, ctx));
    expect(inputs.jobs).toEqual([expect.objectContaining({ kind: 'model', requests: [expect.objectContaining({ format: 'diagram' })] })]);
    const job = inputs.jobs[0].id;
    const asked = out(await addDiagrams.run({ number: 1, items: [{ job, diagram: startingMarket() }] }, ctx));
    expect(asked.written).toEqual([]);
    expect(asked.refused).toEqual([expect.objectContaining({ job, needs: 'steps', requests: [expect.objectContaining({ format: 'steps' })] })]);
    expect(changes).toEqual([]);
    const done = out(await addDiagrams.run({ number: 1, items: [{ job, diagram: startingMarket(), steps: { steps: [shiftS, meetS1], skipped: [] } }] }, ctx));
    expect(done.written).toHaveLength(1);
    const q = store().worksheet.questions[0] as StructuredQuestion;
    const [model] = answerBlocksOf(q.parts[0]);
    expect(model?.kind).toBe('diagram');
    expect(model && model.kind === 'diagram' && hasAnswerLayer(model.diagram)).toBe(true);
  });

  it('refuses an unknown job, and anything on a read-only paper', async () => {
    const { worksheet } = pictured();
    const ctx = open(worksheet);
    expect((await addDiagrams.run({ number: 1, items: [{ job: 'recreate:nope', recreate: copyReply() }] }, ctx)).isError).toBe(true);
    useWorksheetStore.setState({ readOnly: true });
    const refused = await addDiagrams.run({ number: 1, items: [{ job: 'x' }] }, ctx);
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toContain('read-only');
    useWorksheetStore.setState({ readOnly: false });
  });
});
