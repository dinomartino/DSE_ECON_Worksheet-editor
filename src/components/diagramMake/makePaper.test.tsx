import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiErrorInfo } from '@/ai/errors';
import { PRESETS } from '@/ai/providers';
import type { CompletionRequest } from '@/ai/types';
import { AiError } from '@/ai/types';
import { createMemoryPictureStore } from '@/components/studio/chat/chatPictures';
import { emptySpec } from '@/diagramGen/schema';
import type { DiagramSpec } from '@/diagramGen/types';
import { runOrder } from '@/diagramMake/run';
import type { Proposal, Triage } from '@/diagramMake/types';
import { hasAnswerLayer } from '@/model/diagramAnswers';
import { findDiagramBlock } from '@/model/edits';
import { createImageBlock, createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import type { BiText, StructuredQuestion, Worksheet } from '@/model/types';
import { scriptedClient } from '@/translate/testKit';
import { createKeptStore, keepable, KEEP_DAYS, readKept, type QuestionRun } from './keptProposals';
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
const { MakeReviewMark } = await import('./MakeReviewMark');
const { setKeptStore, setMakeEnv, useMakeDiagrams } = await import('./makeStore');
const { buildCommands } = await import('@/components/editor/commands');
const { makeDiagramsVerb, makePaperDiagramsVerb } = await import('@/assist/verbs/makeDiagrams');

/**
 * ✦ Make diagrams for the whole paper (k-0764 step 2), on invented questions with stubbed AI
 * replies: the confirm list sends nothing; the run groups every picture before every answer
 * drawing; Stop and Continue never repeat a paid call; Accept all writes the whole paper in one
 * undo step; what is undecided is kept outside the file for 7 days and comes back with the paper;
 * the mark on the page counts what is left to review.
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
/** Answers by feature, so the order of calls is the test's to read, not the fake's to fix. */
const byFeature = (req: CompletionRequest) => (req.feature === 'diagram.recreate' ? COPY : STEPS);

/** A question with a picture of a market and a part drawing on it: one recreate, one answer drawing. */
function marketQuestion(): StructuredQuestion {
  const picture = { ...createImageBlock(PNG, 320, 240), pictureWords: ['Price', 'D', 'S', 'Quantity'] };
  return {
    ...createStructuredQuestion(),
    blocks: [createParagraphBlock(bi('The figure shows the market for rice.')), picture],
    parts: [{ ...createPart(), blocks: [createParagraphBlock(bi('With the aid of the figure, explain the effect of a fall in supply.'))], answer: bi('Supply decreases and the supply curve shifts to the left to S1. Price rises to P1.') }],
  };
}
const plainQuestion = (): StructuredQuestion => ({ ...createStructuredQuestion(), blocks: [createParagraphBlock(bi('Rice is a staple.'))], parts: [{ ...createPart(), answer: bi('Few substitutes.') }] });

function paper(): { ws: Worksheet; q1: StructuredQuestion; q2: StructuredQuestion; q3: StructuredQuestion } {
  const q1 = marketQuestion();
  const q2 = plainQuestion();
  const q3 = marketQuestion();
  return { ws: { ...createWorksheet(), questions: [q1, q2, q3] }, q1, q2, q3 };
}

const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const runOf = (id: string) => useMakeDiagrams.getState().runs[id];
const statesOf = (id: string) => (runOf(id)?.proposals ?? []).map((p) => [p.job.kind, p.state]);
const ctxOf = (ws: Worksheet, scope: unknown) => ({ worksheet: ws, mode: { language: 'en', version: 'teacher' }, scope, scopeLabel: '' }) as never;

let kept = createKeptStore(createMemoryPictureStore());

beforeEach(() => {
  setStudioTrial(true);
  kept = createKeptStore(createMemoryPictureStore());
  setKeptStore(kept);
});
afterEach(() => {
  useMakeDiagrams.getState().close();
  setMakeEnv(null);
  setKeptStore(null);
});

describe('the run order', () => {
  it('one question keeps its own order; several are grouped: every picture, then figures, then every answer drawing', () => {
    const job = (id: string, kind: 'recreate' | 'figure' | 'answer' | 'model', questionId: string) => ({ id, kind, questionId }) as unknown as Triage['jobs'][number];
    const a: Triage = { questionId: 'a', questionNo: 1, skips: [], jobs: [job('a1', 'recreate', 'a'), job('a2', 'answer', 'a'), job('a3', 'model', 'a')] };
    const b: Triage = { questionId: 'b', questionNo: 2, skips: [], jobs: [job('b1', 'recreate', 'b'), job('b2', 'figure', 'b'), job('b3', 'answer', 'b')] };
    expect(runOrder([a]).map((j) => j.id)).toEqual(['a1', 'a2', 'a3']);
    expect(runOrder([a, b]).map((j) => j.id)).toEqual(['a1', 'b1', 'a3', 'b2', 'a2', 'b3']);
  });
});

describe('the whole paper', () => {
  it('the paper’s ✦ AI menu and ⌘K offer it with the count; the question’s verb still asks for a question; hidden with the switch off', () => {
    const { ws } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    expect(makePaperDiagramsVerb.available(ctxOf(ws, { kind: 'paper' }))).toEqual({ count: 4, unit: MAKE_MESSAGES.verbUnit.en });
    expect(makePaperDiagramsVerb.available(ctxOf(ws, { kind: 'questions', ids: [ws.questions[0].id] }))).toBeNull();
    expect(makeDiagramsVerb.available(ctxOf(ws, { kind: 'paper' }))).toEqual({ disabledReason: MAKE_MESSAGES.verbPickFirst.en });
    const commands = () => buildCommands({ worksheet: ws, readOnly: false, labelFor: () => undefined }).map((c) => c.id);
    expect(commands()).toContain('more:makeDiagramsPaper');
    const empty = { ...ws, questions: [plainQuestion()] };
    expect(makePaperDiagramsVerb.available(ctxOf(empty, { kind: 'paper' }))).toEqual({ disabledReason: MAKE_MESSAGES.paperVerbNothing.en });
    setStudioTrial(false);
    expect(makePaperDiagramsVerb.available(ctxOf(ws, { kind: 'paper' }))).toBeNull();
    expect(commands()).not.toContain('more:makeDiagramsPaper');
  });

  it('the confirm list sends nothing; an unticked question is left out; the run groups pictures before answer drawings', async () => {
    const { ws, q1, q2, q3 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    const client = scriptedClient([byFeature]);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client, preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().startPaper();
    await settle();
    const confirm = useMakeDiagrams.getState().confirm!;
    expect(confirm.rows.map((r) => [r.questionNo, r.counts, r.ticked])).toEqual([
      [1, { pictures: 1, figures: 0, answers: 1 }, true],
      [3, { pictures: 1, figures: 0, answers: 1 }, true],
    ]);
    expect(confirm.total).toBe(3);
    expect(client.requests).toHaveLength(0);
    const html = renderToStaticMarkup(<MakeDialog />);
    expect(html).toContain(MAKE_MESSAGES.paperSummary.en(2, 3));
    expect(html).toContain(MAKE_MESSAGES.makeIn.en(2));

    // Both ticked: every picture first, then every answer drawing.
    useMakeDiagrams.getState().runPaper();
    await settle();
    expect(client.requests.map((r) => r.feature)).toEqual(['diagram.recreate', 'diagram.recreate', 'diagram.answer', 'diagram.answer']);
    expect(statesOf(q1.id)).toEqual([
      ['recreate', 'ready'],
      ['answer', 'ready'],
    ]);
    expect(statesOf(q3.id)).toEqual(statesOf(q1.id));
    expect(runOf(q2.id)).toBeUndefined();
    expect(useWorksheetStore.getState().worksheet).toBe(ws);
    const summary = renderToStaticMarkup(<MakeDialog />);
    expect(summary).toContain(MAKE_MESSAGES.rowToReview.en(2));
    expect(summary).toContain(MAKE_MESSAGES.acceptAll.en(4));

    // A fresh list, one question unticked: only the other is sent.
    useMakeDiagrams.getState().discardRest();
    const again = scriptedClient([byFeature]);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client: again, preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().startPaper();
    useMakeDiagrams.getState().tick(q1.id, false);
    useMakeDiagrams.getState().runPaper();
    await settle();
    expect(again.requests.map((r) => r.feature)).toEqual(['diagram.recreate', 'diagram.answer']);
    expect(statesOf(q1.id).map(([, s]) => s)).toEqual(['discarded', 'discarded']);
  });

  it('Accept all writes every clean proposal of the paper in one undo step', async () => {
    const { ws, q1, q3 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client: scriptedClient([byFeature]), preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().startPaper();
    useMakeDiagrams.getState().runPaper();
    await settle();
    const history = useWorksheetStore.getState().past.length;
    useMakeDiagrams.getState().acceptAll();
    const after = useWorksheetStore.getState();
    expect(after.past.length).toBe(history + 1);
    for (const q of [q1, q3]) {
      expect(statesOf(q.id).map(([, s]) => s)).toEqual(['accepted', 'accepted']);
      const copy = findDiagramBlock(after.worksheet, runOf(q.id).proposals[0].block!.id)!;
      expect(hasAnswerLayer(copy.diagram)).toBe(true);
    }
    after.undo();
    expect(useWorksheetStore.getState().worksheet).toBe(ws);
  });

  it('Stop cuts the call in progress and runs nothing after it; Continue makes only what is not made, never a finished call again', async () => {
    const { ws, q1, q3 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    const first = scriptedClient([
      (req) => {
        useMakeDiagrams.getState().stop();
        return byFeature(req);
      },
    ]);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client: first, preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().startPaper();
    useMakeDiagrams.getState().runPaper();
    await settle();
    expect(first.requests).toHaveLength(1);
    expect(useMakeDiagrams.getState().batch?.running).toBe(false);
    // The cut call is not made yet (not a failure), and nothing ran after it.
    expect(statesOf(q1.id).map(([, s]) => s)).toEqual(['notRun', 'notRun']);
    expect(statesOf(q3.id).map(([, s]) => s)).toEqual(['notRun', 'notRun']);
    expect(runOf(q1.id).proposals[0].error).toBeUndefined();
    expect(renderToStaticMarkup(<MakeDialog />)).toContain(MAKE_MESSAGES.continueRun.en);

    // Continue: what a first Continue finishes is never sent again by a second.
    const some = scriptedClient([
      (req) => {
        if (some.requests.length === 2) useMakeDiagrams.getState().stop();
        return byFeature(req);
      },
    ]);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client: some, preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().continueRun();
    await settle();
    expect(some.requests.map((r) => r.feature)).toEqual(['diagram.recreate', 'diagram.recreate']);
    expect([...statesOf(q1.id), ...statesOf(q3.id)].map(([, s]) => s)).toEqual(['ready', 'notRun', 'notRun', 'notRun']);
    const rest = scriptedClient([byFeature]);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client: rest, preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().continueRun();
    await settle();
    expect(rest.requests.map((r) => r.feature)).toEqual(['diagram.recreate', 'diagram.answer', 'diagram.answer']);
    expect([...statesOf(q1.id), ...statesOf(q3.id)].map(([, s]) => s)).toEqual(['ready', 'ready', 'ready', 'ready']);
  });

  it('closing while it runs keeps what finished; the rest are not made yet and Continue makes them', async () => {
    const { ws, q1, q3 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    const first = scriptedClient([
      (req) => {
        if (first.requests.length === 2) useMakeDiagrams.getState().close();
        return byFeature(req);
      },
    ]);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client: first, preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().startPaper();
    useMakeDiagrams.getState().runPaper();
    await settle();
    expect(first.requests).toHaveLength(2);
    expect(useMakeDiagrams.getState().view).toBeNull();
    expect(statesOf(q1.id).map(([, s]) => s)).toEqual(['ready', 'notRun']);
    expect(statesOf(q3.id).map(([, s]) => s)).toEqual(['notRun', 'notRun']);
    const rest = scriptedClient([byFeature]);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client: rest, preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().openQuestion(q3.id);
    useMakeDiagrams.getState().continueRun();
    await settle();
    expect(rest.requests.map((r) => r.feature)).toEqual(['diagram.recreate', 'diagram.answer']);
    expect(statesOf(q3.id).map(([, s]) => s)).toEqual(['ready', 'ready']);
  });

  it('no credits midway: the rest are not made, the paper view says so, and Continue picks up there', async () => {
    const { ws, q3 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    let n = 0;
    const broke = scriptedClient([
      (req) => {
        n += 1;
        if (n === 2) throw new AiError(aiErrorInfo('noCredits', 'mentor'));
        return byFeature(req);
      },
    ]);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client: broke, preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().startPaper();
    useMakeDiagrams.getState().runPaper();
    await settle();
    expect(broke.requests).toHaveLength(2);
    expect(useMakeDiagrams.getState().batch?.fatal?.kind).toBe('noCredits');
    expect(statesOf(q3.id).map(([, s]) => s)).toEqual(['error', 'notRun']);
    const topped = scriptedClient([byFeature]);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client: topped, preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().continueRun();
    await settle();
    expect(topped.requests.map((r) => r.feature)).toEqual(['diagram.recreate', 'diagram.answer', 'diagram.answer']);
  });
});

describe('kept on this computer for 7 days, outside the file', () => {
  const run = (over: Partial<QuestionRun> & { proposals: Proposal[] }): QuestionRun => ({ questionId: 'q', questionNo: 1, skips: [], stale: [], madeAt: Date.now(), ...over });
  const proposal = (id: string, state: Proposal['state']): Proposal => ({ job: { id, kind: 'answer', questionId: 'q' } as never, state, findings: [] });

  it('keeps only questions with something undecided; a call in flight is kept as not made yet', () => {
    const kept = keepable({
      q: run({ proposals: [proposal('a', 'ready'), proposal('b', 'running')] }),
      done: run({ questionId: 'done', proposals: [proposal('c', 'accepted'), proposal('d', 'discarded')] }),
    });
    expect(Object.keys(kept)).toEqual(['q']);
    expect(kept.q.proposals.map((p) => p.state)).toEqual(['ready', 'notRun']);
  });

  it('a question older than 7 days, or an unreadable one, is dropped on its own; the others come back', () => {
    const now = Date.now();
    const old = run({ questionId: 'old', madeAt: now - KEEP_DAYS * 86_400_000 - 1, proposals: [proposal('x', 'ready')] });
    const fresh = run({ questionId: 'fresh', madeAt: now - 86_400_000, proposals: [proposal('y', 'ready')] });
    const text = JSON.stringify({ v: 1, questions: { old, fresh, broken: { questionId: 'broken', proposals: 'no' } } });
    expect(Object.keys(readKept(text, now))).toEqual(['fresh']);
    expect(readKept('not json', now)).toEqual({});
    expect(readKept(JSON.stringify({ v: 2, questions: { fresh } }), now)).toEqual({});
  });

  it('closing and reopening the paper brings the proposals back, with their marks; Accept still writes them', async () => {
    const { ws, q1, q3 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client: scriptedClient([byFeature]), preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().startPaper();
    useMakeDiagrams.getState().runPaper();
    await settle();
    useMakeDiagrams.getState().close();
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(renderToStaticMarkup(<MakeReviewMark questionId={q1.id} />)).toContain(MAKE_MESSAGES.mark.en(2));

    // Another paper, then this one again: what was kept comes back.
    useMakeDiagrams.getState().load('another-paper');
    expect(useMakeDiagrams.getState().runs).toEqual({});
    useMakeDiagrams.getState().load(ws.id);
    await settle();
    expect(statesOf(q1.id).map(([, s]) => s)).toEqual(['ready', 'ready']);
    expect(renderToStaticMarkup(<MakeReviewMark questionId={q3.id} />)).toContain(MAKE_MESSAGES.mark.en(2));

    // The mark opens the question's cards; Accept writes from the kept proposal.
    useMakeDiagrams.getState().openQuestion(q1.id);
    expect(renderToStaticMarkup(<MakeReviewMark questionId={q1.id} />)).toBe('');
    expect(renderToStaticMarkup(<MakeDialog />)).toContain(MAKE_MESSAGES.heading.en(1));
    const picture = (runOf(q1.id).proposals[0].job as { pictureId: string }).pictureId;
    useMakeDiagrams.getState().accept(runOf(q1.id).proposals[1].job.id);
    const copy = findDiagramBlock(useWorksheetStore.getState().worksheet, runOf(q1.id).proposals[0].block!.id);
    expect(copy?.fromPicture?.id).toBe(picture);
    expect(hasAnswerLayer(copy!.diagram)).toBe(true);
    expect(statesOf(q1.id).map(([, s]) => s)).toEqual(['accepted', 'accepted']);
  });

  it('a kept proposal whose question changed since is refused, never forced in', async () => {
    const { ws, q1 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client: scriptedClient([byFeature]), preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().startPaper();
    useMakeDiagrams.getState().runPaper();
    await settle();
    // The teacher rewrote part (a)'s answer meanwhile.
    useWorksheetStore.getState().commit((draft) => ({
      ...draft,
      questions: draft.questions.map((q) => (q.id === q1.id && q.type === 'structured' ? { ...q, parts: [{ ...q.parts[0], answer: bi('Demand rises instead.') }] } : q)),
    }));
    const changed = useWorksheetStore.getState().worksheet;
    useMakeDiagrams.getState().accept(runOf(q1.id).proposals[1].job.id);
    expect(useWorksheetStore.getState().worksheet).toBe(changed);
    expect(runOf(q1.id).stale).toEqual([runOf(q1.id).proposals[1].job.id]);
  });

  it('the paper’s next confirm list leaves a question with kept proposals unticked, so nothing is paid twice', async () => {
    const { ws, q1, q3 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    setMakeEnv({ resolve: async () => ({ ok: true, deps: { client: scriptedClient([byFeature]), preset: PRESETS.mentor } }) });
    useMakeDiagrams.getState().start(q1.id);
    await settle();
    useMakeDiagrams.getState().close();
    useMakeDiagrams.getState().startPaper();
    const rows = useMakeDiagrams.getState().confirm!.rows;
    expect(rows.map((r) => [r.questionId, r.ticked, r.kept])).toEqual([
      [q1.id, false, 2],
      [q3.id, true, 0],
    ]);
    expect(renderToStaticMarkup(<MakeDialog />)).toContain(MAKE_MESSAGES.keptRow.en(2));
  });
});
