import { describe, expect, it } from 'vitest';
import { aiErrorInfo } from '@/ai/errors';
import { PRESETS } from '@/ai/providers';
import { AiError } from '@/ai/types';
import type { Step } from '@/diagramAnswer/types';
import { emptyScene, emptySpec } from '@/diagramGen/schema';
import type { DiagramSpec } from '@/diagramGen/types';
import { answerBlocksOf } from '@/model/answerBlocks';
import { hasAnswerLayer } from '@/model/diagramAnswers';
import { findDiagramBlock, findFigureBlock } from '@/model/edits';
import { createDiagramBlock, createImageBlock, createMcqQuestion, createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import type { BiText, ContentBlock, ImageBlock, QuestionPart, StructuredQuestion, Worksheet } from '@/model/types';
import { scriptedClient } from '@/translate/testKit';
import { answerDescribesDrawing, asksForDiagram, asksToDrawWhole, figureMention } from './cues';
import { triageEstimate, type Warm } from './estimate';
import { MODEL_NOTE, runJobs } from './run';
import { triageQuestion } from './triage';
import type { Proposal } from './types';
import { writeProposal } from './write';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';
const bi = (en: string, zh = ''): BiText => ({ en: en ? [{ text: en }] : [], zh: zh ? [{ text: zh }] : [] });
const para = (en: string, zh = '') => createParagraphBlock(bi(en, zh));
const scheme = (points: string[]) => ({ routes: [{ id: 'r', groups: [{ id: 'g', points: points.map((text, i) => ({ id: `p${i}`, text: bi(text), marks: 1 })) }] }] });
const picture = (over: Partial<ImageBlock> = {}): ImageBlock => ({ ...createImageBlock(PNG, 320, 240), pictureWords: ['Price', 'S', 'D', 'Quantity'], ...over });

function part(text: string, answer = '', points: string[] = [], extra: Partial<QuestionPart> = {}): QuestionPart {
  return { ...createPart(), blocks: [para(text)], ...(answer ? { answer: bi(answer) } : {}), ...(points.length ? { scheme: scheme(points) } : {}), ...extra };
}

function paper(stem: ContentBlock[], parts: QuestionPart[]): { worksheet: Worksheet; question: StructuredQuestion } {
  const question: StructuredQuestion = { ...createStructuredQuestion(), blocks: stem, parts };
  return { worksheet: { ...createWorksheet(), questions: [question] }, question };
}

const gemini = PRESETS.gemini;

/** An invented market at its starting position: D, S and E0 with its ticks. */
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

/** A per-unit tax drawn as a figure the student completes: D and S given, the rest the answer layer. */
function taxScene(): DiagramSpec {
  return { ...emptySpec('scene'), placement: 'question', scene: { ...emptyScene(), type: 'unitTax', given: ['D', 'S0'] } };
}

const recreateReply = (spec: DiagramSpec) => JSON.stringify({ ...spec, seen: ['Price', 'Quantity', 'S', 'D'], drawable: 'yes', arrows: [], what: { en: 'a market', zh: '市場' } });
const photoReply = JSON.stringify({ ...emptySpec('none'), seen: [], drawable: 'photo', arrows: [], what: { en: 'a photograph', zh: '照片' } });

const shiftS: Step = { op: 'shift', curve: 'S', dir: 'left', size: 'medium', label: 'S_1', from: ['a1'] };
const meetS1: Step = { op: 'meet', a: 'S_1', b: 'D', label: 'E_1', xTick: 'Q_1', yTick: 'P_1', from: ['a1'] };
const stepsReply = (steps: Step[]) => JSON.stringify({ steps, skipped: [] });

const SUPPLY_FALL = 'Supply decreases, so the supply curve shifts to the left from S to S1. The new equilibrium is E1: price rises to P1 and quantity falls to Q1.';

describe('the cue words (no AI)', () => {
  it('reads an ask to draw, in English and 中文, and not an ask to illustrate with an example', () => {
    expect(asksForDiagram('With the aid of a diagram, explain the effect of a per-unit tax.')).toBe(true);
    expect(asksForDiagram('In Figure 1, indicate the new equilibrium price and quantity.')).toBe(true);
    expect(asksForDiagram('試以圖解釋政府徵收從量稅對市場的影響。')).toBe(true);
    expect(asksForDiagram('Illustrate your answer with an example.')).toBe(false);
    expect(asksForDiagram('Explain why the price of rice rose.')).toBe(false);
    expect(asksToDrawWhole('With the aid of a diagram, explain…')).toBe(true);
    expect(asksToDrawWhole('With the aid of Figure 2, explain…')).toBe(false);
  });

  it('reads an answer that describes a drawing, and finds the figure a stem points at', () => {
    expect(answerDescribesDrawing(SUPPLY_FALL)).toBe(true);
    expect(answerDescribesDrawing('供應曲線向左移，新均衡點為 E1。')).toBe(true);
    expect(answerDescribesDrawing('Rice is a necessity, so its demand is price inelastic.')).toBe(false);
    expect(figureMention('Figure 1 shows the market for eggs.')).toEqual({ label: 'Figure 1', words: 'Figure 1' });
    expect(figureMention('下圖顯示雞蛋市場。')?.words).toBe('下圖');
    expect(figureMention('圖二顯示雞蛋市場。')?.label).toBe('Figure 2');
    expect(figureMention('With the aid of a diagram, explain…')).toBeNull();
  });
});

describe('triage: which diagrams a question needs (no AI, no credits)', () => {
  it('a pictured figure the part draws on: the copy first, then the answer on the copy (a pair)', () => {
    const fig = picture();
    const { worksheet, question } = paper([para('The figure shows the market for rice.'), fig], [part('With the aid of the figure, explain the effect of a fall in supply.', SUPPLY_FALL)]);
    const t = triageQuestion(worksheet, question.id, ['en'])!;
    expect(t.jobs.map((j) => j.kind)).toEqual(['recreate', 'answer']);
    expect(t.jobs[1]).toMatchObject({ on: { kind: 'job', jobId: `recreate:${fig.id}` }, mode: 'inPlace', part: '(a)' });
  });

  it('"with the aid of a diagram" and no figure: a model answer diagram in the answer (choice 1)', () => {
    const { worksheet, question } = paper([para('The government imposes a per-unit tax on cigarettes.')], [part('With the aid of a diagram, explain the effect on the price.', 'The supply curve shifts upward by the tax.')]);
    expect(triageQuestion(worksheet, question.id, ['en'])!.jobs.map((j) => j.kind)).toEqual(['model']);
  });

  it('the same in 中文', () => {
    const { worksheet, question } = paper([para('', '政府向香煙徵收從量稅。')], [{ ...createPart(), blocks: [para('', '試以圖解釋此稅對價格的影響。')], answer: bi('', '供應曲線向上移。') }]);
    expect(triageQuestion(worksheet, question.id, ['zh'])!.jobs.map((j) => j.kind)).toEqual(['model']);
  });

  it('nothing calls for a diagram: no jobs and no estimate', () => {
    const { worksheet, question } = paper([para('Rice is a staple food.')], [part('Explain why the demand for rice is price inelastic.', 'Rice is a necessity with few substitutes.')]);
    const t = triageQuestion(worksheet, question.id, ['en'])!;
    expect(t.jobs).toEqual([]);
    expect(triageEstimate(worksheet, t, ['en'])).toBeNull();
  });

  it('prices a run as one: an engine that already ran pays less for its long instructions (cached)', () => {
    const { worksheet, question } = paper([para('The government imposes a per-unit tax on cigarettes.')], [part('With the aid of a diagram, explain the effect on the price.', 'The supply curve shifts upward by the tax.')]);
    const t = triageQuestion(worksheet, question.id, ['en'])!;
    const warm: Warm = new Set();
    const first = triageEstimate(worksheet, t, ['en'], warm)!;
    const second = triageEstimate(worksheet, t, ['en'], warm)!;
    expect(warm.has('studio.diagram')).toBe(true);
    expect(second.inputTokens).toBeLessThan(first.inputTokens);
    expect(second.outputTokens).toBe(first.outputTokens);
    // A question priced on its own is always priced cold.
    expect(triageEstimate(worksheet, t, ['en'])).toEqual(first);
  });

  it('a diagram in the paper with a words-only answer and no ask: nothing to draw', () => {
    const { worksheet, question } = paper([para('The figure shows the market for rice.'), createDiagramBlock('supply-demand')], [part('Explain why rice is a necessity.', 'Few substitutes.')]);
    expect(triageQuestion(worksheet, question.id, ['en'])!.jobs).toEqual([]);
  });

  it('two parts drawing on one figure: each on a copy in its own answer (k-0654 rule 4a)', () => {
    const diagram = createDiagramBlock('supply-demand');
    const { worksheet, question } = paper(
      [para('The figure shows the market for rice.'), diagram],
      [part('In the figure, indicate the effect of a fall in supply.', SUPPLY_FALL), part('In the figure, indicate the effect of a rise in demand.', 'Demand increases and the demand curve shifts to the right to D1.')],
    );
    const t = triageQuestion(worksheet, question.id, ['en'])!;
    expect(t.jobs.map((j) => [j.kind, j.kind === 'answer' && j.mode])).toEqual([
      ['answer', 'copy'],
      ['answer', 'copy'],
    ]);
  });

  it('a part with its own model diagram is left alone and said so (rule 3a)', () => {
    const { worksheet, question } = paper([para('A per-unit tax.')], [part('With the aid of a diagram, explain.', 'Supply shifts up.', [], { answerBlocks: [createDiagramBlock('supply-demand')] })]);
    const t = triageQuestion(worksheet, question.id, ['en'])!;
    expect(t.jobs).toEqual([]);
    expect(t.skips).toEqual([{ questionId: question.id, part: '(a)', reason: 'hasModel' }]);
  });

  it('a figure the words name but the paper lacks: the blank figure under those words, and the answer on it', () => {
    const named = para('Figure 1 shows the market for eggs.');
    const { worksheet, question } = paper([named], [part('In Figure 1, indicate the new equilibrium after a fall in supply.', SUPPLY_FALL)]);
    const t = triageQuestion(worksheet, question.id, ['en'])!;
    expect(t.jobs.map((j) => j.kind)).toEqual(['figure', 'answer']);
    expect(t.jobs[0]).toMatchObject({ afterBlockId: named.id, label: 'Figure 1' });
    expect(t.jobs[1]).toMatchObject({ on: { kind: 'job', jobId: t.jobs[0].id } });
  });

  it('a picture that is plainly not a diagram: no call, said on its own row', () => {
    const tiny = picture({ pictureSizePt: { w: 12, h: 10 }, pictureWords: [] });
    const { worksheet, question } = paper([para('Go on.'), tiny], [part('Explain.', 'Words.')]);
    const t = triageQuestion(worksheet, question.id, ['en'])!;
    expect(t.jobs).toEqual([]);
    expect(t.skips).toEqual([{ questionId: question.id, part: '', reason: 'notDiagram', pictureId: tiny.id }]);
  });

  it('a figure with no answer layer (Lorenz): the model diagram drawn whole, beside it (choice 6)', () => {
    // As the diagram maker draws one (k-0584): no axes, so no answer layer.
    const block = createDiagramBlock('lorenz');
    const lorenz = { ...block, diagram: { ...block.diagram, axes: 'none' as const } };
    const { worksheet, question } = paper([para('The figure shows the Lorenz curve of Country A.'), lorenz], [part('In the figure, indicate the Lorenz curve after the tax.', 'The Lorenz curve moves towards the line of equality, from L0 to L1.')]);
    const t = triageQuestion(worksheet, question.id, ['en'])!;
    expect(t.jobs).toEqual([expect.objectContaining({ kind: 'model', referenceId: lorenz.id })]);
  });

  it('a stem chart and a part asking for a diagram of its own: the model diagram, not the chart', () => {
    const { worksheet, question } = paper([para('Figure 1 shows the CPI.'), createDiagramBlock('blank')], [part('With the aid of a demand and supply diagram, explain the rise in the price of rice.', 'Demand increases.')]);
    expect(triageQuestion(worksheet, question.id, ['en'])!.jobs.map((j) => j.kind)).toEqual(['model']);
  });

  it('an MC question: only its pictures (no answer drawings)', () => {
    const mc = { ...createMcqQuestion(), blocks: [para('Refer to the diagram below.'), picture()] };
    const worksheet = { ...createWorksheet(), questions: [mc] };
    expect(triageQuestion(worksheet, mc.id, ['en'])!.jobs.map((j) => j.kind)).toEqual(['recreate']);
  });
});

describe('the run: one call at a time, proposals only', () => {
  it('a picture and the answer on its copy; Accept writes both, the picture kept under the copy', async () => {
    const fig = picture();
    const { worksheet, question } = paper([para('The figure shows the market for rice.'), fig], [part('With the aid of the figure, explain the effect of a fall in supply.', SUPPLY_FALL)]);
    const t = triageQuestion(worksheet, question.id, ['en'])!;
    const client = scriptedClient([{ text: recreateReply(startingMarket()), finish: 'stop', dialect: 'gemini-schema', model: 'f', ms: 1, charged: 30 } as never, { text: stepsReply([shiftS, meetS1]), finish: 'stop', dialect: 'gemini-schema', model: 'f', ms: 1, charged: 8 } as never]);
    const seen: Proposal[] = [];
    const { proposals, fatal } = await runJobs(worksheet, t, ['en'], { client, preset: gemini }, new AbortController().signal, (p) => seen.push(p));
    expect(fatal).toBeUndefined();
    expect(client.requests.map((r) => r.feature)).toEqual(['diagram.recreate', 'diagram.answer']);
    const [copy, drawn] = proposals;
    expect(copy).toMatchObject({ state: 'ready', charged: 30, write: { kind: 'replacePicture', pictureId: fig.id } });
    expect(drawn).toMatchObject({ state: 'ready', dependsOn: copy.job.id, charged: 8, write: { kind: 'answerOnJob', mode: 'inPlace' } });
    expect(hasAnswerLayer(drawn.block!.diagram)).toBe(true);
    // Nothing touched the paper.
    expect(findFigureBlock(worksheet, fig.id)?.kind).toBe('image');
    // Accept: the base first, then the drawing on it.
    const one = writeProposal(worksheet, copy, 'en');
    expect('worksheet' in one).toBe(true);
    if (!('worksheet' in one)) return;
    const two = writeProposal(one.worksheet, drawn, 'en', copy);
    expect('worksheet' in two).toBe(true);
    if (!('worksheet' in two)) return;
    const written = findDiagramBlock(two.worksheet, copy.block!.id)!;
    expect(hasAnswerLayer(written.diagram)).toBe(true);
    expect(written.fromPicture?.id).toBe(fig.id);
    // The drawing alone, before its base is in the paper, is refused.
    expect(writeProposal(worksheet, drawn, 'en', copy)).toEqual({ stale: true });
    expect(seen.map((p) => `${p.job.kind}:${p.state}`)).toEqual(['recreate:running', 'recreate:ready', 'answer:running', 'answer:ready']);
  });

  it('a model answer from a typed scene: the starting position and the red answer layer in one call', async () => {
    const { worksheet, question } = paper([para('The government imposes a per-unit tax on cigarettes.')], [part('With the aid of a diagram, explain the effect of the tax on the price.', 'The supply curve shifts upward by the amount of the tax. Price rises and quantity falls.')]);
    const t = triageQuestion(worksheet, question.id, ['en'])!;
    const client = scriptedClient([JSON.stringify(taxScene())]);
    const { proposals } = await runJobs(worksheet, t, ['en'], { client, preset: gemini }, new AbortController().signal);
    expect(client.requests).toHaveLength(1);
    expect(JSON.parse(client.requests[0].turns[0].content).figure).toBe(MODEL_NOTE);
    const [model] = proposals;
    expect(model.state).toBe('ready');
    expect(hasAnswerLayer(model.block!.diagram)).toBe(true);
    const done = writeProposal(worksheet, model, 'en');
    if (!('worksheet' in done)) throw new Error('stale');
    const leaf = done.worksheet.questions[0] as StructuredQuestion;
    expect(answerBlocksOf(leaf.parts[0]).map((b) => b.kind)).toEqual(['diagram']);
  });

  it('a model answer from plain curves: the starting position, then the answer drawn on it by steps', async () => {
    const { worksheet, question } = paper([para('Bad weather hits the rice harvest.')], [part('With the aid of a diagram, explain the effect on the price of rice.', SUPPLY_FALL)]);
    const t = triageQuestion(worksheet, question.id, ['en'])!;
    const client = scriptedClient([JSON.stringify(startingMarket()), stepsReply([shiftS, meetS1])]);
    const { proposals } = await runJobs(worksheet, t, ['en'], { client, preset: gemini }, new AbortController().signal);
    expect(client.requests.map((r) => r.feature)).toEqual(['studio.diagram', 'diagram.answer']);
    expect(proposals[0].state).toBe('ready');
    expect(hasAnswerLayer(proposals[0].block!.diagram)).toBe(true);
  });

  it('a picture that is not a diagram: its answer drawing is not attempted (no call), and said why', async () => {
    const { worksheet, question } = paper([para('The figure shows the market for rice.'), picture()], [part('With the aid of the figure, explain the effect of a fall in supply.', SUPPLY_FALL)]);
    const t = triageQuestion(worksheet, question.id, ['en'])!;
    const client = scriptedClient([photoReply]);
    const { proposals } = await runJobs(worksheet, t, ['en'], { client, preset: gemini }, new AbortController().signal);
    expect(client.requests).toHaveLength(1);
    expect(proposals.map((p) => [p.state, p.why?.kind])).toEqual([
      ['notDrawn', 'picture'],
      ['notDrawn', 'baseNotDrawn'],
    ]);
  });

  it('no credits: the run stops, the rest are not run, nothing is written', async () => {
    const { worksheet, question } = paper([para('The figure shows the market for rice.'), picture()], [part('With the aid of the figure, explain the effect of a fall in supply.', SUPPLY_FALL)]);
    const t = triageQuestion(worksheet, question.id, ['en'])!;
    const client = scriptedClient([new AiError(aiErrorInfo('noCredits', 'mentor'))]);
    const { proposals, fatal } = await runJobs(worksheet, t, ['en'], { client, preset: gemini }, new AbortController().signal);
    expect(fatal?.kind).toBe('noCredits');
    expect(proposals.map((p) => p.state)).toEqual(['error', 'notRun']);
  });

  it('a missing figure goes under the words that name it; refused when those words changed', async () => {
    const named = para('Figure 1 shows the market for eggs.');
    const { worksheet, question } = paper([named], [part('Explain why the price of eggs is stable.', 'Supply is elastic.')]);
    const t = triageQuestion(worksheet, question.id, ['en'])!;
    expect(t.jobs.map((j) => j.kind)).toEqual(['figure']);
    const client = scriptedClient([JSON.stringify(startingMarket())]);
    const { proposals } = await runJobs(worksheet, t, ['en'], { client, preset: gemini }, new AbortController().signal);
    const [figure] = proposals;
    expect(figure.state).toBe('ready');
    const done = writeProposal(worksheet, figure, 'en');
    if (!('worksheet' in done)) throw new Error('stale');
    expect(done.worksheet.questions[0].blocks.map((b) => b.kind)).toEqual(['paragraph', 'diagram']);
    const changed: Worksheet = { ...worksheet, questions: [{ ...question, blocks: [{ ...named, text: bi('Figure 1 shows the market for milk.') }] }] };
    expect(writeProposal(changed, figure, 'en')).toEqual({ stale: true });
  });

  it('a stop between calls: the rest are not run', async () => {
    const { worksheet, question } = paper([para('The figure shows the market for rice.'), picture()], [part('With the aid of the figure, explain the effect of a fall in supply.', SUPPLY_FALL)]);
    const t = triageQuestion(worksheet, question.id, ['en'])!;
    const controller = new AbortController();
    const client = scriptedClient([
      () => {
        controller.abort();
        return recreateReply(startingMarket());
      },
    ]);
    const { proposals } = await runJobs(worksheet, t, ['en'], { client, preset: gemini }, controller.signal);
    expect(proposals[1].state).toBe('notRun');
    expect(client.requests).toHaveLength(1);
  });
});
