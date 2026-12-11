import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { findDiagramBlock } from '@/model/edits';
import { createDiagramBlock, createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import { hasAnswerLayer } from '@/model/diagramAnswers';
import type { BiText, StructuredQuestion, Worksheet } from '@/model/types';
import { scriptedClient } from '@/translate/testKit';
import { DRAW_ANSWER_MESSAGES } from './messages';

// A server render reads zustand's initial state and the settings' defaults; read the live ones so setState shows.
vi.mock('@/store/worksheetStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/store/worksheetStore')>();
  const store = real.useWorksheetStore;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useWorksheetStore: Object.assign(live, store) };
});
vi.mock('@/components/diagramAnswer/drawAnswerStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('./drawAnswerStore')>();
  const store = real.useDrawAnswer;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useDrawAnswer: Object.assign(live, store) };
});
vi.mock('@/questionStudio/trial', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/questionStudio/trial')>();
  return { ...real, useStudioTrial: () => real.studioTrialOn() };
});

const { useWorksheetStore } = await import('@/store/worksheetStore');
const { setStudioTrial, studioDefaultOn } = await import('@/questionStudio/trial');
const { DrawFromAnswerButton, DrawOnDiagramButton } = await import('./DrawAnswerButtons');
const { DrawAnswerDialog } = await import('./DrawAnswerDialog');
const { setDrawAnswerEnv, useDrawAnswer } = await import('./drawAnswerStore');

const bi = (en: string): BiText => ({ en: [{ text: en }], zh: [] });

function paper(): { ws: Worksheet; q: StructuredQuestion; figureId: string } {
  const figure = createDiagramBlock('supply-demand');
  const q = createStructuredQuestion();
  const a = { ...createPart(), answer: bi('Demand increases, so D shifts to the right to D1. The new equilibrium E1 has a higher price P1 and quantity Q1.') };
  const ws = { ...createWorksheet(), questions: [{ ...q, blocks: [createParagraphBlock(bi('Study the figure.')), figure], parts: [a] }] };
  return { ws, q: ws.questions[0] as StructuredQuestion, figureId: figure.id };
}

const REPLY = JSON.stringify({
  steps: [
    { op: 'shift', curve: 'D', dir: 'right', size: 'medium', label: 'D_1', from: ['a1'] },
    { op: 'meet', a: 'D_1', b: 'S', label: 'E_1', xTick: 'Q_1', yTick: 'P_1', from: ['a2'] },
  ],
  skipped: [],
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  setStudioTrial(true);
});
afterEach(() => {
  setDrawAnswerEnv(null);
  useDrawAnswer.getState().discard();
});

describe('hidden before launch (u-myrs)', () => {
  it('a release build defaults the switch off; with it off no door and no dialog is drawn', () => {
    expect(studioDefaultOn(true)).toBe(false);
    const { ws, q, figureId } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    const doors = () =>
      renderToStaticMarkup(
        <>
          <DrawFromAnswerButton blockId={figureId} className="" />
          <DrawOnDiagramButton target={{ kind: 'partAnswer', questionId: q.id, partId: q.parts[0].id }} />
          <DrawAnswerDialog />
        </>,
      );
    expect(doors()).toContain(DRAW_ANSWER_MESSAGES.drawFromAnswer.en);
    expect(doors()).toContain(DRAW_ANSWER_MESSAGES.drawOnDiagram.en);
    setStudioTrial(false);
    expect(doors()).toBe('');
  });

  it('no door on a diagram outside the paper or a part with nothing to draw on', () => {
    const { ws, q } = paper();
    useWorksheetStore.getState().replaceWorksheet({ ...ws, questions: [{ ...q, blocks: [createParagraphBlock(bi('No figure.'))] }] });
    expect(renderToStaticMarkup(<DrawFromAnswerButton blockId="elsewhere" className="" />)).toBe('');
    expect(renderToStaticMarkup(<DrawOnDiagramButton target={{ kind: 'partAnswer', questionId: q.id, partId: q.parts[0].id }} />)).toBe('');
  });
});

describe('a run, from the right panel', () => {
  it('proposes, lets a step be unticked, and Accept is one undo step that writes the red layer', async () => {
    const { ws, q, figureId } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    const client = scriptedClient([REPLY]);
    setDrawAnswerEnv({ resolve: async () => ({ ok: true, deps: { client, preset: PRESETS.mentor } }) });
    useDrawAnswer.getState().startFromLeaf({ questionId: q.id, partId: q.parts[0].id });
    expect(useDrawAnswer.getState().state.phase).toBe('running');
    await settle();
    const state = useDrawAnswer.getState().state;
    expect(state.phase).toBe('proposal');
    if (state.phase !== 'proposal') return;
    expect(state.result.outcomes.map((o) => o.status)).toEqual(['ok', 'ok']);
    expect(client.requests[0].feature).toBe('diagram.answer');
    // Nothing written yet.
    expect(hasAnswerLayer(findDiagramBlock(useWorksheetStore.getState().worksheet, figureId)!.diagram)).toBe(false);
    expect(renderToStaticMarkup(<DrawAnswerDialog />)).toContain(DRAW_ANSWER_MESSAGES.accept.en);

    useDrawAnswer.getState().toggle(1);
    const ticked = useDrawAnswer.getState().state;
    expect(ticked.phase === 'proposal' && ticked.result.outcomes.map((o) => o.index)).toEqual([0]);
    useDrawAnswer.getState().toggle(1);

    const history = useWorksheetStore.getState().past.length;
    useDrawAnswer.getState().accept();
    const after = useWorksheetStore.getState();
    expect(after.past.length).toBe(history + 1);
    const drawn = findDiagramBlock(after.worksheet, figureId)!.diagram;
    expect(drawn.curves.filter((c) => c.answer)).toHaveLength(1);
    expect(drawn.points.filter((p) => p.answer)).toHaveLength(1);
    expect(useDrawAnswer.getState().state.phase).toBe('idle');
    after.undo();
    expect(useWorksheetStore.getState().worksheet).toBe(ws);
  });

  it('drops the proposal when the answer changed while the AI worked', async () => {
    const { ws, q } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const client = scriptedClient([REPLY]);
    setDrawAnswerEnv({ resolve: async () => (await gate, { ok: true, deps: { client, preset: PRESETS.mentor } }) });
    useDrawAnswer.getState().startFromLeaf({ questionId: q.id, partId: q.parts[0].id });
    useWorksheetStore.getState().updateQuestion(q.id, { parts: [{ ...q.parts[0], answer: bi('Supply falls.') }] } as Partial<StructuredQuestion>);
    release();
    await settle();
    expect(useDrawAnswer.getState().state.phase).toBe('stale');
    expect(renderToStaticMarkup(<DrawAnswerDialog />)).toContain(DRAW_ANSWER_MESSAGES.staleDropped.en);
  });

  it('says so, and draws nothing, for a part with its own answer diagram (3a)', () => {
    const { ws, q } = paper();
    useWorksheetStore.getState().replaceWorksheet({ ...ws, questions: [{ ...q, parts: [{ ...q.parts[0], answerDiagram: createDiagramBlock('supply-demand') }] }] });
    useDrawAnswer.getState().startFromLeaf({ questionId: q.id, partId: q.parts[0].id });
    expect(useDrawAnswer.getState().state).toEqual({ phase: 'refused', reason: 'hasAnswerDiagram' });
    expect(renderToStaticMarkup(<DrawAnswerDialog />)).toContain(DRAW_ANSWER_MESSAGES.hasAnswerDiagram.en);
  });
});
