import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { AiError } from '@/ai/types';
import { aiErrorInfo } from '@/ai/errors';
import { plainOf } from '@/diagramGen/text';
import type { Diagram } from '@/model/diagram';
import { answerLayer, hasAnswerLayer } from '@/model/diagramAnswers';
import { answerBlocksOf } from '@/model/answerBlocks';
import { findDiagramBlock } from '@/model/edits';
import { buildFromTemplate } from '@/model/diagramTemplates';
import { createDiagramBlock, createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import { serializeWorksheet } from '@/model/migrations';
import type { BiText, DiagramBlock, StructuredQuestion, Worksheet } from '@/model/types';
import { holds } from '@/test/property';
import { diagramImages } from '@/components/start/thumbnail';
import { ANSWER_INK } from '@/render/diagram';
import { scriptedClient } from '@/translate/testKit';
import { applySteps, studentCopy } from './apply';
import { drawAndCheck } from './check';
import { buildPayload, buildRequest, DRAW_ANSWER_SCHEMA, parseReply, systemPrompt } from './prompt';
import { drawAnswer } from './run';
import { caseInput, EVAL_CASES, judgeCase } from './evalCases';
import LIVE from './liveReplies.json';
import { acceptProposal, leavesForBlock, planForBlock, planForLeaf, stampOf } from './target';
import type { AnswerPiece, Step } from './types';
import { allowedDirs, answerPieces, claimsIn } from './words';

/** Deterministic ids, so outcomes compare. */
const counter = () => {
  let n = 0;
  return () => `n${(n += 1)}`;
};
const bi = (en: string, zh = ''): BiText => ({ en: en ? [{ text: en }] : [], zh: zh ? [{ text: zh }] : [] });
const piece = (id: string, text: string): AnswerPiece => ({ id, kind: 'answer', text });

const shiftD: Step = { op: 'shift', curve: 'D', dir: 'right', size: 'medium', label: 'D_1', from: ['a1'] };
const meetD1: Step = { op: 'meet', a: 'D_1', b: 'S', label: 'E_1', xTick: 'Q_1', yTick: 'P_1', from: ['a1'] };
const demandRise = [piece('a1', 'Demand increases, so D shifts to the right to D1. The new equilibrium is E1, price rises to P1 and quantity rises to Q1.')];

const draw = (diagram: Diagram, steps: Step[], pieces: AnswerPiece[] = demandRise, enabled?: Set<number>) =>
  drawAndCheck({ diagram, steps, pieces, sides: ['en'], mint: counter(), widthPx: 360, enabled });

describe('steps → elements', () => {
  it('draws a demand rise with the hand tools: D₁ derived from D, its arrow, E₁ with drops and ticks, all as answer', () => {
    const before = buildFromTemplate('supply-demand');
    const result = draw(before, [shiftD, meetD1]);
    expect(result.outcomes.map((o) => o.status)).toEqual(['ok', 'ok']);
    const d1 = result.diagram.curves.find((c) => plainOf(c.label) === 'D1')!;
    const d = before.curves.find((c) => plainOf(c.label) === 'D')!;
    expect(d1.derive).toEqual({ kind: 'shift', of: d.id, by: { x: 0.13, y: 0 } });
    expect(d1.answer).toBe(true);
    expect(result.diagram.arrows.at(-1)).toMatchObject({ follows: d1.id, answer: true });
    const e1 = result.diagram.points.at(-1)!;
    expect(e1).toMatchObject({ label: { en: [{ text: 'E' }, { text: '1', vertAlign: 'subscript' }] }, dropTo: ['x', 'y'], dot: true, answer: true });
    expect(e1.anchor).toEqual({ cross: [d1.id, before.curves.find((c) => plainOf(c.label) === 'S')!.id] });
    // The question's own elements are the very objects that were there.
    before.curves.forEach((c, i) => expect(result.diagram.curves[i]).toBe(c));
    before.points.forEach((p, i) => expect(result.diagram.points[i]).toBe(p));
    expect(studentCopy(result.diagram)).toEqual(studentCopy(before));
    expect(result.studentKept).toBe(true);
  });

  it('adds only what is missing: the same steps again on the result draw nothing (pick 2a)', () => {
    const once = draw(buildFromTemplate('supply-demand'), [shiftD, meetD1]).diagram;
    const twice = draw(once, [shiftD, meetD1]);
    expect(twice.outcomes.map((o) => o.status)).toEqual(['already', 'already']);
    expect(twice.diagram).toBe(once);
  });

  it('a step naming nothing on the diagram fails and draws nothing; a later step on its curve fails too', () => {
    const before = buildFromTemplate('supply-demand');
    const result = draw(before, [{ ...shiftD, curve: 'AD' }, meetD1]);
    expect(result.outcomes.map((o) => [o.status, o.notes[0]?.code])).toEqual([['failed', 'unknownName'], ['failed', 'unknownName']]);
    expect(result.diagram).toBe(before);
  });

  it('draws a price ceiling: the line below E, both readings, the shortage bracket and the DWL preset', () => {
    const before = buildFromTemplate('supply-demand');
    const steps: Step[] = [
      { op: 'line', kind: 'level', side: 'below', of: 'P_0', size: 'medium', label: 'P_c', from: ['a1'] },
      { op: 'meet', a: 'D', b: 'P_c', label: '', xTick: 'Q_d', yTick: '', from: ['a1'] },
      { op: 'meet', a: 'S', b: 'P_c', label: '', xTick: 'Q_s', yTick: '', from: ['a1'] },
      { op: 'bracket', a: 'Q_s', b: 'Q_d', label: 'shortage', labelZh: '短缺', from: ['a1'] },
      { op: 'shade', preset: 'controlDwl', roles: {}, label: 'DWL', labelZh: '', from: ['a1'] },
    ];
    const result = draw(before, steps, [piece('a1', 'A price ceiling Pc below the equilibrium price causes a shortage QsQd and a deadweight loss.')]);
    expect(result.outcomes.map((o) => o.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
    const pc = result.diagram.curves.at(-1)!;
    expect(pc.derive).toMatchObject({ kind: 'level', from: 0, to: 0.9 });
    expect(pc.points[0].y).toBeLessThan(before.points[0].at.y);
    const readings = result.diagram.points.slice(-2);
    expect(readings.every((p) => p.dot === false && p.dropTo?.join() === 'x')).toBe(true);
    const bracket = result.diagram.spans!.at(-1)!;
    expect(bracket).toMatchObject({ style: 'bracket', label: { en: [{ text: 'shortage' }], zh: [{ text: '短缺' }] }, answer: true });
    expect(result.diagram.areas!.at(-1)).toMatchObject({ label: { en: [{ text: 'DWL' }] }, answer: true });
    expect(studentCopy(result.diagram)).toEqual(studentCopy(before));
  });

  it('draws a per-unit tax: S shifted up, the new equilibrium, tax revenue and DWL read from S₁ = shift of S', () => {
    const before = buildFromTemplate('supply-demand');
    const steps: Step[] = [
      { op: 'shift', curve: 'S', dir: 'up', size: 'medium', label: 'S+t', from: ['a1'] },
      { op: 'meet', a: 'S+t', b: 'D', label: '', xTick: 'Q_1', yTick: 'P_1', from: ['a1'] },
      { op: 'shade', preset: 'taxRevenue', roles: {}, label: '', labelZh: '', from: ['a1'] },
      { op: 'shade', preset: 'deadweightLoss', roles: {}, label: '', labelZh: '', from: ['a1'] },
    ];
    const result = draw(before, steps, [piece('a1', 'A per-unit tax decreases supply: S shifts upward to S+t; price rises to P1, quantity falls to Q1.')]);
    expect(result.outcomes.map((o) => o.status)).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(result.diagram.areas).toHaveLength(2);
  });

  it('refuses a shade it cannot read one way, unless the roles are named', () => {
    // Two rising curves that both meet D and are not a shift of one another: which is S₁?
    const before = buildFromTemplate('supply-demand');
    const s = before.curves.find((c) => plainOf(c.label) === 'S')!;
    const s2 = { ...s, id: 's2', label: bi('S2', 'S2'), points: s.points.map((p) => ({ x: p.x - 0.1, y: p.y })) };
    const two = { ...before, curves: [...before.curves, s2] };
    const vague: Step = { op: 'shade', preset: 'buyersBurden', roles: {}, label: '', labelZh: '', from: [] };
    expect(draw(two, [vague]).outcomes[0].notes[0].code).toBe('presetAmbiguous');
    const named = draw(two, [{ ...vague, roles: { demand: 'D', supply: 'S', shifted: 'S2' } }]);
    expect(named.outcomes[0].status).toBe('ok');
  });

  it('an unticked step is not drawn, and a step that needs it says its name is missing', () => {
    const result = draw(buildFromTemplate('supply-demand'), [shiftD, meetD1], demandRise, new Set([1]));
    expect(result.outcomes).toHaveLength(1);
    expect(result.outcomes[0]).toMatchObject({ index: 1, status: 'failed', notes: [{ code: 'unknownName', vars: { name: 'D_1' } }] });
  });
});

describe('checks against the words', () => {
  it('a shift against its sentence fails before it is drawn ("demand decreases" but right)', () => {
    const before = buildFromTemplate('supply-demand');
    const result = draw(before, [shiftD, meetD1], [piece('a1', 'Demand decreases as incomes fall.')]);
    expect(result.outcomes[0]).toMatchObject({ status: 'failed', notes: [{ code: 'direction' }] });
    expect(result.diagram).toBe(before);
  });

  it('reads directions in both languages, for both slopes, and keeps quiet on movements along a curve', () => {
    // A falling line moved right is the same line moved up.
    expect([...allowedDirs('An increase in demand shifts D to the right.', 'falling', 'D')!].sort()).toEqual(['right', 'up']);
    expect([...allowedDirs('Supply decreases.', 'rising', 'S')!].sort()).toEqual(['left', 'up']);
    expect([...allowedDirs('供應增加，供應曲線右移。', 'rising', 'S')!].sort()).toEqual(['down', 'right']);
    expect(allowedDirs('The quantity demanded rises.', 'falling', 'D')).toBeNull();
    expect(allowedDirs('Price rises.', 'falling', 'D')).toBeNull();
    expect([...allowedDirs('Demand rises while supply falls.', 'rising', 'S')!].sort()).toEqual(['left', 'up']);
  });

  it('reads AS, AD, MC only as written in capitals (or as the curve\'s own label): "As output is lower…" says nothing about supply', () => {
    // k-0764 live set: a marking scheme's "As aggregate output (Yo) is lower than…" read as AS falling.
    expect(allowedDirs('As aggregate output (Yo) is lower than the full employment output level (Yf), a deflationary gap exists.', 'rising', 'SRASo')).toBeNull();
    expect([...allowedDirs('AS decreases.', 'rising', 'SRAS')!].sort()).toEqual(['left', 'up']);
    expect([...allowedDirs('SRASo shifts to the right.', 'rising', 'SRASo')!].sort()).toEqual(['down', 'right']);
    expect([...allowedDirs('ad falls.', 'falling', 'AD') ?? []]).toEqual([]);
  });

  it('marks the new equilibrium "look" when the words say the price moves the other way', () => {
    const result = draw(buildFromTemplate('supply-demand'), [shiftD, meetD1], [piece('a1', 'Demand increases. The price falls to P1.')]);
    expect(result.outcomes[1]).toMatchObject({ status: 'look', notes: [{ code: 'priceClaim', vars: { said: 'down' } }] });
    expect(claimsIn(['價格上升，交易量下降。'])).toEqual({ price: 'up', quantity: 'down' });
    expect(claimsIn(['The price paid by consumers rises; the price received by producers falls.']).price).toBeNull();
  });

  it('notes a label the answer names that nothing draws', () => {
    const result = draw(buildFromTemplate('supply-demand'), [shiftD, meetD1], [piece('a1', 'Demand increases from D0 to D1; the new equilibrium E1 is at P1, Q1, then E2.')]);
    expect(result.notes).toEqual([expect.objectContaining({ level: 'look', code: 'labelMissing', vars: { names: 'D0, E2' } })]);
  });
});

describe('the student copy never changes, whatever the steps (property)', () => {
  const templates = ['supply-demand', 'price-ceiling', 'tariff', 'demand-shift', 'per-unit-tax', 'ad-as', 'monopoly', 'minimum-wage'];
  const names = ['D', 'S', 'D_1', 'S_1', 'P_0', 'Q_0', 'E_1', 'P_c', 'Q_s', 'Q_d', 'Pw', 'AD', 'SRAS', 'MR', 'MC', 'Pe', 'x'];
  const name = fc.constantFrom(...names);
  const dir = fc.constantFrom('right', 'left', 'up', 'down' as const);
  const size = fc.constantFrom('small', 'medium', 'large' as const);
  const step: fc.Arbitrary<Step> = fc.oneof(
    fc.record({ op: fc.constant('shift' as const), curve: name, dir, size, label: name, from: fc.constant<string[]>([]) }),
    fc.record({ op: fc.constant('meet' as const), a: name, b: name, label: name, xTick: name, yTick: fc.constant<string>(''), from: fc.constant<string[]>([]) }),
    fc.record({ op: fc.constant('line' as const), kind: fc.constantFrom('level', 'vertical' as const), side: fc.constantFrom('through', 'above', 'below', 'left', 'right' as const), of: name, size, label: name, from: fc.constant<string[]>([]) }),
    fc.record({ op: fc.constant('shade' as const), preset: fc.constantFrom('consumerSurplus', 'deadweightLoss', 'taxRevenue', 'controlDwl', 'tariffRevenue' as const), roles: fc.constant({}), label: fc.constant(''), labelZh: fc.constant(''), from: fc.constant<string[]>([]) }),
    fc.record({ op: fc.constant('bracket' as const), a: name, b: name, label: fc.constant('gap'), labelZh: fc.constant(''), from: fc.constant<string[]>([]) }),
    fc.record({ op: fc.constant('change' as const), a: name, b: name, axes: fc.constant(['x', 'y'] as Array<'x' | 'y'>), from: fc.constant<string[]>([]) }),
    fc.record({ op: fc.constant('label' as const), of: name, label: fc.constant('note'), labelZh: fc.constant(''), from: fc.constant<string[]>([]) }),
  );
  const built = new Map(templates.map((id) => [id, buildFromTemplate(id)]));

  it('questionLayer(after) = questionLayer(before); every new element is an answer; old ones untouched', () => {
    holds(
      fc.property(fc.constantFrom(...templates), fc.array(step, { maxLength: 6 }), (id, steps) => {
        const before = built.get(id)!;
        const { diagram: after, studentKept } = applySteps(before, steps, { mint: counter() });
        expect(studentKept).toBe(true);
        expect(studentCopy(after)).toEqual(studentCopy(before));
        const old = new Set([...before.curves, ...before.points, ...before.labels, ...before.arrows, ...(before.areas ?? []), ...(before.spans ?? [])].map((e) => e.id));
        for (const e of [...after.curves, ...after.points, ...after.labels, ...after.arrows, ...(after.areas ?? []), ...(after.spans ?? [])]) {
          if (!old.has(e.id)) expect(e.answer).toBe(true);
        }
        before.curves.forEach((c, i) => expect(after.curves[i]).toBe(c));
      }),
      60,
    );
  });
});

describe('the reply', () => {
  it('reads a fenced reply, drops unreadable steps, refuses what is not the JSON asked for', () => {
    const raw = '```json\n' + JSON.stringify({ steps: [{ op: 'shift', curve: 'D', dir: 'right', size: 'huge', label: 'D_1', from: 'a1' }, { op: 'teleport' }, { op: 'meet', a: 'D_1', b: '' }], skipped: [{ from: 'a2', why: 'words only' }] }) + '\n```';
    expect(parseReply(raw)).toEqual({ steps: [{ op: 'shift', curve: 'D', dir: 'right', size: 'medium', label: 'D_1', from: ['a1'] }], skipped: [{ from: 'a2', why: 'words only' }], dropped: 2 });
    expect(parseReply('I cannot draw that.')).toBeNull();
    expect(parseReply('{"answer": 1}')).toBeNull();
  });

  it('keeps the system prompt free of per-call content and sends the feature tag', () => {
    const payload = buildPayload(buildFromTemplate('supply-demand'), '(a) Draw the effect.', demandRise, 'en');
    const req = buildRequest(payload, PRESETS.mentor, new AbortController().signal);
    expect(req.feature).toBe('diagram.answer');
    expect(req.system).toBe(systemPrompt());
    expect(req.system).not.toContain('Demand increases');
    expect(payload.diagram.names).toEqual({ curves: ['D: falling', 'S: rising'], points: ['Q0 / P0'] });
    expect(DRAW_ANSWER_SCHEMA).toMatchObject({ required: ['steps', 'skipped'] });
  });
});

describe('one request', () => {
  const input = () => ({ diagram: buildFromTemplate('supply-demand'), question: 'Explain', pieces: demandRise, sides: ['en'] as const, language: 'en' as const, widthPx: 360, mint: counter() });
  const reply = (steps: Step[]) => JSON.stringify({ steps, skipped: [] });

  it('one call when every step draws', async () => {
    const client = scriptedClient([reply([shiftD, meetD1])]);
    const out = await drawAnswer({ ...input(), sides: ['en'] }, { client, preset: PRESETS.mentor }, new AbortController().signal);
    expect(out).toMatchObject({ kind: 'ok', calls: 1, repaired: false });
    expect(client.requests.map((r) => r.feature)).toEqual(['diagram.answer']);
  });

  it('one repair turn on a failed step; the repair wins only when it fails less', async () => {
    const client = scriptedClient([reply([{ ...shiftD, curve: 'Demand' }, meetD1]), reply([shiftD, meetD1])]);
    const out = await drawAnswer({ ...input(), sides: ['en'] }, { client, preset: PRESETS.mentor }, new AbortController().signal);
    expect(out).toMatchObject({ kind: 'ok', calls: 2, repaired: true });
    expect(client.requests[1].turns.at(-1)!.content).toContain('"Demand" is not a name on the diagram');
    const worse = scriptedClient([reply([{ ...shiftD, curve: 'Demand' }, meetD1]), 'nonsense']);
    const kept = await drawAnswer({ ...input(), sides: ['en'] }, { client: worse, preset: PRESETS.mentor }, new AbortController().signal);
    expect(kept).toMatchObject({ kind: 'ok', calls: 2, repaired: false });
  });

  it('passes on the relay error (no credits) as itself', async () => {
    const client = scriptedClient([new AiError(aiErrorInfo('noCredits', 'mentor'))]);
    const out = await drawAnswer({ ...input(), sides: ['en'] }, { client, preset: PRESETS.mentor }, new AbortController().signal);
    expect(out).toMatchObject({ kind: 'error', error: { kind: 'noCredits' } });
  });
});

// ── Where it goes, and Accept ─────────────────────────────────────────────────

function paper(): { ws: Worksheet; q: StructuredQuestion; figure: DiagramBlock } {
  const figure = createDiagramBlock('supply-demand');
  const q = createStructuredQuestion();
  const a = { ...createPart(), answer: bi('Demand increases: D shifts right to D1; new equilibrium E1.') };
  const b = { ...createPart(), answer: bi('Supply decreases: S shifts left to S1.') };
  const ws = { ...createWorksheet(), questions: [{ ...q, blocks: [createParagraphBlock(bi('Study the figure.')), figure], parts: [a, b] }] };
  return { ws, q: ws.questions[0] as StructuredQuestion, figure };
}

describe('which diagram, and Accept', () => {
  it("draws on the question's figure in place, and Accept is that block's diagram replaced", () => {
    const { ws, q, figure } = paper();
    const ref = { questionId: q.id, partId: q.parts[0].id };
    const plan = planForLeaf(ws, ref, 'en');
    expect(plan).toMatchObject({ kind: 'ready', mode: 'inPlace', hasLayer: false, block: { id: figure.id } });
    if (plan.kind !== 'ready') return;
    const after = draw(plan.base, [shiftD, meetD1]).diagram;
    const done = acceptProposal(ws, plan, stampOf(ws, ref, figure.id)!, after);
    expect('worksheet' in done && findDiagramBlock(done.worksheet, figure.id)!.diagram).toBe(after);
  });

  it('a second part on a figure another part answered gets a copy in its own answer (4a), in the old answer shape', () => {
    const { ws, q, figure } = paper();
    const first = planForLeaf(ws, { questionId: q.id, partId: q.parts[0].id }, 'en');
    if (first.kind !== 'ready') throw new Error('ready');
    const one = acceptProposal(ws, first, stampOf(ws, first.leaf.ref, figure.id)!, draw(first.base, [shiftD, meetD1]).diagram);
    if (!('worksheet' in one)) throw new Error('accepted');
    const refB = { questionId: q.id, partId: q.parts[1].id };
    const second = planForLeaf(one.worksheet, refB, 'en');
    expect(second).toMatchObject({ kind: 'ready', mode: 'copy' });
    if (second.kind !== 'ready') return;
    expect(hasAnswerLayer(second.base)).toBe(false);
    const after = draw(second.base, [{ op: 'shift', curve: 'S', dir: 'left', size: 'medium', label: 'S_1', from: [] }], [piece('a1', 'Supply decreases.')]).diagram;
    const two = acceptProposal(one.worksheet, second, stampOf(one.worksheet, refB, figure.id)!, after);
    if (!('worksheet' in two)) throw new Error('accepted');
    const partB = (two.worksheet.questions[0] as StructuredQuestion).parts[1];
    expect(partB.answerDiagram?.diagram).toBe(after);
    expect(partB.answerBlocks).toBeUndefined();
    // The shared figure keeps (a)'s drawing only.
    expect(findDiagramBlock(two.worksheet, figure.id)!.diagram).toBe(findDiagramBlock(one.worksheet, figure.id)!.diagram);
    // And part (a) running again adds to its own drawing in place (its words name D₁).
    expect(planForLeaf(two.worksheet, first.leaf.ref, 'en')).toMatchObject({ kind: 'ready', mode: 'inPlace', hasLayer: true });
  });

  it('refuses a part with its own answer diagram (3a), a part with no words, and a figure that holds no answer layer', () => {
    const { ws, q } = paper();
    const withDiagram = { ...ws, questions: [{ ...q, parts: [{ ...q.parts[0], answerDiagram: createDiagramBlock('supply-demand') }, q.parts[1]] }] };
    expect(planForLeaf(withDiagram, { questionId: q.id, partId: q.parts[0].id }, 'en')).toEqual({ kind: 'refuse', reason: 'hasAnswerDiagram' });
    const silent = { ...ws, questions: [{ ...q, parts: [{ ...q.parts[0], answer: undefined }, q.parts[1]] }] };
    expect(planForLeaf(silent, { questionId: q.id, partId: q.parts[0].id }, 'en')).toEqual({ kind: 'refuse', reason: 'noAnswer' });
    const pie = { ...ws, questions: [{ ...q, blocks: [createDiagramBlock('pie')] }] };
    expect(planForLeaf(pie, { questionId: q.id, partId: q.parts[0].id }, 'en')).toEqual({ kind: 'refuse', reason: 'unsupportedKind' });
  });

  it('asks which diagram when there are two at the nearest level, and draws the one picked', () => {
    const { ws, q } = paper();
    const extra = createDiagramBlock('price-ceiling');
    const two = { ...ws, questions: [{ ...q, blocks: [...q.blocks, extra] }] };
    const ref = { questionId: q.id, partId: q.parts[0].id };
    expect(planForLeaf(two, ref, 'en')).toMatchObject({ kind: 'pick' });
    expect(planForLeaf(two, ref, 'en', extra.id)).toMatchObject({ kind: 'ready', block: { id: extra.id } });
  });

  it("the diagram editor's entry: the parts under the figure with words, and refused inside an answer", () => {
    const { ws, q, figure } = paper();
    const found = leavesForBlock(ws, figure.id);
    expect('leaves' in found && found.leaves.map((l) => l.label)).toEqual(['(a)', '(b)']);
    expect(planForBlock(ws, figure.id, { questionId: q.id, partId: q.parts[1].id }, 'en')).toMatchObject({ kind: 'ready', mode: 'inPlace' });
    const answerFigure = createDiagramBlock('supply-demand');
    const inAnswer = { ...ws, questions: [{ ...q, parts: [{ ...q.parts[0], answerDiagram: answerFigure }, q.parts[1]] }] };
    expect(leavesForBlock(inAnswer, answerFigure.id)).toEqual({ refuse: 'inAnswer' });
  });

  it('Accept is refused when the diagram or the answer changed while the AI worked', () => {
    const { ws, q, figure } = paper();
    const ref = { questionId: q.id, partId: q.parts[0].id };
    const plan = planForLeaf(ws, ref, 'en');
    if (plan.kind !== 'ready') throw new Error('ready');
    const stamp = stampOf(ws, ref, figure.id)!;
    const edited = { ...ws, questions: [{ ...q, parts: [{ ...q.parts[0], answer: bi('Demand falls.') }, q.parts[1]] }] };
    expect(acceptProposal(edited, plan, stamp, draw(plan.base, [shiftD]).diagram)).toEqual({ stale: true });
  });

  it('writes no new stored key: an accepted drawing saves at the answer layer version (2), as Draw answer does', () => {
    const { ws, q, figure } = paper();
    const ref = { questionId: q.id, partId: q.parts[0].id };
    const plan = planForLeaf(ws, ref, 'en');
    if (plan.kind !== 'ready') throw new Error('ready');
    const steps: Step[] = [shiftD, meetD1, { op: 'change', a: 'P_0', b: 'P_1', axes: ['y'], from: [] }, { op: 'shade', preset: 'consumerSurplus', roles: {}, label: '', labelZh: '', from: [] }, { op: 'label', of: 'E_1', label: 'new', labelZh: '新', from: [] }];
    const after = draw(plan.base, steps).diagram;
    const done = acceptProposal(ws, plan, stampOf(ws, ref, figure.id)!, after);
    if (!('worksheet' in done)) throw new Error('accepted');
    expect(serializeWorksheet({ ...done.worksheet, schemaVersion: 1 }).schemaVersion).toBe(2);
    const keysOf = (d: Diagram) => new Set([...d.curves, ...d.points, ...d.labels, ...d.arrows, ...(d.areas ?? []), ...(d.spans ?? [])].flatMap((e) => Object.keys(e)));
    // Every key the drawing stores, a hand-made template of the same kinds already stores (plus the flag itself).
    const handMade = new Set([...keysOf(buildFromTemplate('demand-shift')), ...keysOf(buildFromTemplate('price-ceiling')), ...keysOf(buildFromTemplate('tariff-welfare')), ...keysOf(buildFromTemplate('simultaneous-shifts')), 'answer', 'labelSide', 'follows']);
    expect([...keysOf(after)].filter((k) => !handMade.has(k))).toEqual([]);
    expect(answerLayer(after)!.curves.size).toBe(1);
    expect(answerBlocksOf(q.parts[0])).toEqual([]);
  });
});

describe('the answer in pieces', () => {
  it('sentences then marking points, with request-local ids, in the side asked', () => {
    const scheme = { routes: [{ id: 'r', groups: [{ id: 'g', heading: bi('Indicate in the figure:'), points: [{ id: 'p', text: bi('D shifts to D1', 'D 移至 D1'), marks: 1 }] }] }] };
    expect(answerPieces(bi('Demand rises. Price rises!'), scheme, 'en')).toEqual([
      { id: 'a1', kind: 'answer', text: 'Demand rises.' },
      { id: 'a2', kind: 'answer', text: 'Price rises!' },
      { id: 'm1', kind: 'point', text: 'Indicate in the figure: D shifts to D1' },
    ]);
    expect(answerPieces(undefined, scheme, 'zh')).toEqual([{ id: 'm1', kind: 'point', text: 'D 移至 D1' }]);
  });
});

describe('offline evals: the HKDSE-style set with good replies (evals/diagramAnswer.eval.ts runs it live)', () => {
  for (const c of EVAL_CASES) {
    it(`${c.id}: drawn right, through the whole request`, async () => {
      const input = caseInput(c, counter());
      const client = scriptedClient([JSON.stringify(c.good)]);
      const out = await drawAnswer(input, { client, preset: PRESETS.mentor }, new AbortController().signal);
      if (out.kind !== 'ok') throw new Error(out.error.message);
      expect(out.calls).toBe(1);
      expect(judgeCase(c, input.diagram, out.result)).toEqual([]);
      // The model is sent the pieces the reply links to.
      const ids = JSON.parse(client.requests[0].turns[0].content).pieces.map((p: { id: string }) => p.id);
      for (const step of c.good.steps) for (const id of step.from) expect(ids).toContain(id);
    });
  }

  it('a reply against the words (supply "down" for a tax) is caught, and the one repair fixes it', async () => {
    const c = EVAL_CASES.find((e) => e.id === 'unit-tax')!;
    const wrong = { ...c.good, steps: c.good.steps.map((s) => (s.op === 'shift' ? { ...s, dir: 'down' as const } : s)) };
    const client = scriptedClient([JSON.stringify(wrong), JSON.stringify(c.good)]);
    const input = caseInput(c, counter());
    const out = await drawAnswer(input, { client, preset: PRESETS.mentor }, new AbortController().signal);
    expect(out).toMatchObject({ kind: 'ok', calls: 2, repaired: true });
    expect(client.requests[1].turns.at(-1)!.content).toContain('The shift of "S" goes down');
  });
});

describe('recorded live replies (dev Mentor, 2026-12-01; evals/diagramAnswer.eval.ts)', () => {
  for (const c of EVAL_CASES) {
    it(`${c.id}: the model's own first reply draws right in one call`, async () => {
      const recorded = (LIVE as Record<string, { reply: unknown }>)[c.id];
      const input = caseInput(c, counter());
      const out = await drawAnswer(input, { client: scriptedClient([JSON.stringify(recorded.reply)]), preset: PRESETS.mentor }, new AbortController().signal);
      if (out.kind !== 'ok') throw new Error(out.error.message);
      expect(out.calls).toBe(1);
      expect(judgeCase(c, input.diagram, out.result)).toEqual([]);
    });
  }
});

describe('exports after Accept', () => {
  it("the Student pictures (Word, PDF) leave the accepted drawing out; the Teacher's draw it in red", () => {
    const { ws, q, figure } = paper();
    const ref = { questionId: q.id, partId: q.parts[0].id };
    const plan = planForLeaf(ws, ref, 'en');
    if (plan.kind !== 'ready') throw new Error('ready');
    const done = acceptProposal(ws, plan, stampOf(ws, ref, figure.id)!, draw(plan.base, [shiftD, meetD1]).diagram);
    if (!('worksheet' in done)) throw new Error('accepted');
    const [student] = [...diagramImages(done.worksheet, { language: 'en', version: 'student' }).values()];
    const [teacher] = [...diagramImages(done.worksheet, { language: 'en', version: 'teacher' }).values()];
    expect(decodeURIComponent(student)).not.toContain(ANSWER_INK);
    expect(decodeURIComponent(teacher)).toContain(ANSWER_INK);
    // The same marks and words as before Accept. (Tick words may move a pixel: the renderer
    // places them clear of the answer's ticks in both versions, as for a hand-drawn answer.)
    const marks = (svg: string) => decodeURIComponent(svg).replace(/="[-\d.]+"/g, '=""');
    expect(marks(student)).toBe(marks([...diagramImages(ws, { language: 'en', version: 'student' }).values()][0]));
  });
});
