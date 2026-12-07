import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiErrorInfo } from '@/ai/errors';
import { PRESETS } from '@/ai/providers';
import { AiError } from '@/ai/types';
import { emptySpec } from '@/diagramGen/schema';
import type { DiagramSpec } from '@/diagramGen/types';
import { hasAnswerLayer } from '@/model/diagramAnswers';
import { findDiagramBlock, findFigureBlock } from '@/model/edits';
import { createImageBlock, createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import type { BiText, StructuredQuestion, Worksheet } from '@/model/types';
import { scriptedClient } from '@/translate/testKit';
import { MAKE_MESSAGES } from './messages';

vi.mock('@/store/worksheetStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/store/worksheetStore')>();
  const store = real.useWorksheetStore;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useWorksheetStore: Object.assign(live, store) };
});
vi.mock('@/components/diagramMake/makeStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('./makeStore')>();
  const store = real.useMakeDiagrams;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useMakeDiagrams: Object.assign(live, store) };
});
vi.mock('@/questionStudio/trial', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/questionStudio/trial')>();
  return { ...real, useStudioTrial: () => real.studioTrialOn() };
});

const { useWorksheetStore } = await import('@/store/worksheetStore');
const { setStudioTrial } = await import('@/questionStudio/trial');
const { MakeDialog } = await import('./MakeDialog');
const { setMakeEnv, useMakeDiagrams } = await import('./makeStore');
const { buildCommands } = await import('@/components/editor/commands');
const { makeDiagramsVerb } = await import('@/assist/verbs/makeDiagrams');

/**
 * ✦ Make diagrams for this question (k-0764): its doors and dialog on an invented question with
 * stubbed AI replies. Hidden outside develop builds and with the studio switch off; proposals
 * before anything changes; a drawing on a copy accepted with its copy in one undo step; Accept
 * all without problems; Continue after running out of credits.
 */

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';
const bi = (en: string): BiText => ({ en: [{ text: en }], zh: [] });

function spec(): DiagramSpec {
  const s = emptySpec('curves');
  s.xAxis = { en: 'Quantity', zh: '' };
  s.yAxis = { en: 'Price', zh: '' };
  s.curves = [
    { id: 'd', role: 'demand', slope: 'normal', place: 'mid', label: 'D', through: [] },
    { id: 's', role: 'supply', slope: 'normal', place: 'mid', label: 'S', through: [] },
  ];
  return s;
}
const COPY = JSON.stringify({ ...spec(), seen: ['Price', 'Quantity', 'D', 'S'], drawable: 'yes', arrows: [], what: { en: 'supply and demand', zh: '供求圖' } });
const STEPS = JSON.stringify({
  steps: [
    { op: 'shift', curve: 'S', dir: 'left', size: 'medium', label: 'S_1', from: ['a1'] },
    { op: 'meet', a: 'S_1', b: 'D', label: 'E_1', xTick: 'Q_1', yTick: 'P_1', from: ['a1'] },
  ],
  skipped: [],
});

function paper(): { ws: Worksheet; q: StructuredQuestion; pictureId: string } {
  const picture = { ...createImageBlock(PNG, 320, 240), pictureWords: ['Price', 'D', 'S', 'Quantity'] };
  const q: StructuredQuestion = {
    ...createStructuredQuestion(),
    blocks: [createParagraphBlock(bi('The figure shows the market for rice.')), picture],
    parts: [{ ...createPart(), blocks: [createParagraphBlock(bi('With the aid of the figure, explain the effect of a fall in supply.'))], answer: bi('Supply decreases and the supply curve shifts to the left to S1. Price rises to P1.') }],
  };
  return { ws: { ...createWorksheet(), questions: [q] }, q, pictureId: picture.id };
}

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const proposals = () => {
  const s = useMakeDiagrams.getState().state;
  return s.phase === 'run' ? s.proposals : [];
};

beforeEach(() => {
  setStudioTrial(true);
});
afterEach(() => {
  setMakeEnv(null);
  useMakeDiagrams.getState().close();
});

describe('hidden outside develop builds and with the studio off', () => {
  it('with the switch off: no ✦ AI verb, no ⌘K entry, no dialog', () => {
    const { ws, q } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    useWorksheetStore.setState({ selectedQuestionId: q.id });
    const ctx = { worksheet: ws, mode: { language: 'en', version: 'teacher' }, scope: { kind: 'questions', ids: [q.id] }, scopeLabel: '' } as never;
    const commands = () => buildCommands({ worksheet: ws, readOnly: false, labelFor: () => undefined }).map((c) => c.id);
    expect(makeDiagramsVerb.available(ctx)).toEqual({ count: 2, unit: MAKE_MESSAGES.verbUnit.en });
    expect(commands()).toContain('more:makeDiagrams');
    setStudioTrial(false);
    expect(makeDiagramsVerb.available(ctx)).toBeNull();
    expect(commands()).not.toContain('more:makeDiagrams');
    useMakeDiagrams.getState().start(q.id);
    expect(renderToStaticMarkup(<MakeDialog />)).toBe('');
  });

  it('the whole paper asks for a question first; a question with nothing to draw is greyed with the reason', () => {
    const { ws, q } = paper();
    const plain: StructuredQuestion = { ...q, blocks: [createParagraphBlock(bi('Rice is a staple.'))], parts: [{ ...createPart(), answer: bi('Few substitutes.') }] };
    const ctx = (scope: unknown, worksheet = ws) => ({ worksheet, mode: { language: 'en', version: 'teacher' }, scope, scopeLabel: '' }) as never;
    expect(makeDiagramsVerb.available(ctx({ kind: 'paper' }))).toEqual({ disabledReason: MAKE_MESSAGES.verbPickFirst.en });
    expect(makeDiagramsVerb.available(ctx({ kind: 'questions', ids: [plain.id] }, { ...ws, questions: [plain] }))).toEqual({ disabledReason: MAKE_MESSAGES.verbNothing.en });
  });
});

describe('a run from the question', () => {
  it('proposes before anything changes; the drawing on the copy is accepted with its copy as one undo step', async () => {
    const { ws, q, pictureId } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    const client = scriptedClient([COPY, STEPS]);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client, preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().start(q.id);
    await settle();
    expect(proposals().map((p) => [p.job.kind, p.state])).toEqual([
      ['recreate', 'ready'],
      ['answer', 'ready'],
    ]);
    expect(findFigureBlock(useWorksheetStore.getState().worksheet, pictureId)?.kind).toBe('image');
    const html = renderToStaticMarkup(<MakeDialog />);
    expect(html).toContain(MAKE_MESSAGES.heading.en(1));
    expect(html).toContain(MAKE_MESSAGES.kindRecreate.en);
    expect(html).toContain(MAKE_MESSAGES.drawnOn.en);

    const history = useWorksheetStore.getState().past.length;
    const drawing = proposals()[1];
    useMakeDiagrams.getState().accept(drawing.job.id);
    const after = useWorksheetStore.getState();
    expect(after.past.length).toBe(history + 1);
    expect(proposals().map((p) => p.state)).toEqual(['accepted', 'accepted']);
    const copy = findDiagramBlock(after.worksheet, proposals()[0].block!.id)!;
    expect(hasAnswerLayer(copy.diagram)).toBe(true);
    expect(copy.fromPicture?.id).toBe(pictureId);
    after.undo();
    expect(useWorksheetStore.getState().worksheet).toBe(ws);
  });

  it('discarding the copy discards the drawing on it', async () => {
    const { ws, q } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client: scriptedClient([COPY, STEPS]), preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().start(q.id);
    await settle();
    useMakeDiagrams.getState().discard(proposals()[0].job.id);
    expect(proposals().map((p) => p.state)).toEqual(['discarded', 'discarded']);
    expect(useWorksheetStore.getState().worksheet).toBe(ws);
  });

  it('no credits: stops, says so, and Continue makes only what is left', async () => {
    const { ws, q } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    const broke = scriptedClient([COPY, new AiError(aiErrorInfo('noCredits', 'mentor'))]);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client: broke, preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().start(q.id);
    await settle();
    expect(proposals().map((p) => p.state)).toEqual(['ready', 'error']);
    const state = useMakeDiagrams.getState().state;
    expect(state.phase === 'run' && state.fatal?.kind).toBe('noCredits');
    expect(renderToStaticMarkup(<MakeDialog />)).toContain(MAKE_MESSAGES.continueRun.en);
    const topped = scriptedClient([STEPS]);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client: topped, preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().continueRun();
    await settle();
    expect(topped.requests.map((r) => r.feature)).toEqual(['diagram.answer']);
    expect(proposals().map((p) => p.state)).toEqual(['ready', 'ready']);
  });

  it('nothing calls for a diagram: says so, and nothing is sent', async () => {
    const { ws, q } = paper();
    const plain = { ...q, blocks: [createParagraphBlock(bi('Rice is a staple.'))], parts: [{ ...createPart(), answer: bi('Few substitutes.') }] };
    useWorksheetStore.getState().replaceWorksheet({ ...ws, questions: [plain] });
    const client = scriptedClient([COPY]);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client, preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().start(plain.id);
    await settle();
    expect(client.requests).toHaveLength(0);
    expect(renderToStaticMarkup(<MakeDialog />)).toContain(MAKE_MESSAGES.nothingToMake.en);
  });
});
