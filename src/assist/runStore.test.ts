import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiError, type AiErrorInfo } from '@/ai/types';
import { createMcqQuestion, createParagraphBlock, createStructuredQuestion, createWorksheet } from '@/model/factories';
import { markTones } from '@/components/ai/pageMarks';
import { useWorksheetStore } from '@/store/worksheetStore';
import { withFlow } from '@/test/fixtures';
import { openAi, useAiMenu } from './menuStore';
import { registerVerb, resetVerbsForTest } from './registry';
import { resetAiRunForTest, settleAiRun, useAiRun } from './runStore';
import type { AiVerb, VerbContext, VerbIO, VerbOutcome } from './types';

const item = (id: string) => ({ id, tone: 'inserted' as const, where: id, notes: [] });

function fakeVerb(id: string, run: (ctx: VerbContext, io: VerbIO, input?: string) => Promise<VerbOutcome>): AiVerb {
  return { id, group: 'translate', order: 0, needsKey: false, label: () => `Run ${id}`, available: () => ({}), run };
}

/** Resolves once the verb has been entered, and lets the test finish it. */
function gate() {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  return { release, released };
}

const errorInfo: AiErrorInfo = { kind: 'quota', provider: 'gemini', message: 'Out of quota', fatal: true, actions: [] };

describe('useAiRun', () => {
  beforeEach(() => {
    resetVerbsForTest();
    resetAiRunForTest();
    useAiMenu.getState().close();
    useWorksheetStore.getState().replaceWorksheet(withFlow(createWorksheet(), [createStructuredQuestion()]));
    useWorksheetStore.getState().setMode({ language: 'en', version: 'student' });
  });
  afterEach(() => resetAiRunForTest());

  it('runs to review, closes the menu, passes the menu scope and applies showSide/showTeacher', async () => {
    const undo = { run: vi.fn(), live: () => true };
    let seen: VerbContext | undefined;
    registerVerb(
      fakeVerb('t.fill', async (ctx, io) => {
        seen = ctx;
        io.progress(1, 2);
        expect(useAiRun.getState().phase).toMatchObject({ kind: 'running', done: 1, total: 2 });
        return { kind: 'inserted', summary: 'Filled 2', items: [item('a'), item('b')], undo, showSide: 'zh', showTeacher: true };
      }),
    );
    openAi({ scope: { kind: 'paper' }, scopeLabel: 'Whole paper' });
    await useAiRun.getState().startVerb('t.fill');
    expect(useAiMenu.getState().open).toBeNull();
    expect(seen?.scopeLabel).toBe('Whole paper');
    expect(useAiRun.getState().phase).toMatchObject({ kind: 'review', verbId: 't.fill', index: 0 });
    expect(useWorksheetStore.getState().mode).toMatchObject({ language: 'zh', version: 'teacher' });

    useAiRun.getState().next();
    expect(useAiRun.getState().phase).toMatchObject({ index: 1 });
    useAiRun.getState().next();
    expect(useAiRun.getState().phase).toMatchObject({ index: 0 });
    useAiRun.getState().prev();
    expect(useAiRun.getState().phase).toMatchObject({ index: 1 });

    useAiRun.getState().undoAll();
    expect(undo.run).toHaveBeenCalledTimes(1);
    expect(useAiRun.getState().phase).toEqual({ kind: 'idle' });
  });

  it("act runs a card's action once, marks it resolved and re-reads a findings bar", async () => {
    const fix = vi.fn(() => true);
    const stale = vi.fn(() => false);
    let left = 2;
    const findings = (): VerbOutcome => ({
      kind: 'findings',
      summary: '2 to fix',
      items: [{ ...item('a'), tone: 'finding', action: { label: 'Fix', run: fix } }, { ...item('b'), tone: 'finding', action: { label: 'Fix', run: stale } }],
      applyAll: { label: 'Replace 2', run: () => {} },
      refresh: () => ((left -= 1), left > 0 ? { summary: `${left} to fix`, applyAll: { label: `Replace ${left}`, run: () => {} } } : { summary: 'All fixed' }),
    });
    registerVerb(fakeVerb('t.find', async () => findings()));
    await useAiRun.getState().startVerb('t.find');
    const first = useAiRun.getState().phase;
    useAiRun.getState().act(1);
    expect(useAiRun.getState().phase).toBe(first);
    useAiRun.getState().act(0);
    useAiRun.getState().act(0);
    expect(fix).toHaveBeenCalledTimes(1);
    const phase = useAiRun.getState().phase;
    expect(phase).toMatchObject({ kind: 'review', outcome: { summary: '1 to fix', applyAll: { label: 'Replace 1' }, items: [{ resolved: true }, { id: 'b' }] } });
    expect(phase.kind === 'review' && phase.runId).toBe(first.kind === 'review' && first.runId);
  });

  it('stop aborts the signal; the verb returns what finished', async () => {
    const { release, released } = gate();
    let aborted = false;
    registerVerb(
      fakeVerb('t.slow', async (_ctx, io) => {
        release();
        await new Promise<void>((resolve) => io.signal.addEventListener('abort', () => resolve()));
        aborted = io.signal.aborted;
        return { kind: 'inserted', summary: 'Filled 1 of 3', items: [item('a')], undo: null };
      }),
    );
    const done = useAiRun.getState().startVerb('t.slow');
    await released;
    expect(useAiRun.getState().phase.kind).toBe('running');
    useAiRun.getState().stop();
    await done;
    expect(aborted).toBe(true);
    expect(useAiRun.getState().phase).toMatchObject({ kind: 'review', outcome: { summary: 'Filled 1 of 3' } });
  });

  it('allows one run at a time', async () => {
    const { release, released } = gate();
    const second = vi.fn(async (): Promise<VerbOutcome> => ({ kind: 'nothing', summary: '' }));
    registerVerb(
      fakeVerb('t.a', async (_ctx, io) => {
        release();
        await new Promise<void>((resolve) => io.signal.addEventListener('abort', () => resolve()));
        return { kind: 'nothing', summary: 'stopped' };
      }),
    );
    registerVerb(fakeVerb('t.b', second));
    const first = useAiRun.getState().startVerb('t.a');
    await released;
    await useAiRun.getState().startVerb('t.b');
    expect(second).not.toHaveBeenCalled();
    useAiRun.getState().stop();
    await first;
  });

  it('maps a thrown AiError, and any other throw, to the error phase', async () => {
    registerVerb(fakeVerb('t.err', async () => { throw new AiError(errorInfo); }));
    await useAiRun.getState().startVerb('t.err');
    expect(useAiRun.getState().phase).toEqual({ kind: 'error', verbId: 't.err', error: errorInfo });

    useAiRun.getState().dismiss();
    registerVerb(fakeVerb('t.bug', async () => { throw new Error('boom'); }));
    await useAiRun.getState().startVerb('t.bug');
    const phase = useAiRun.getState().phase;
    expect(phase.kind).toBe('error');
    expect(phase.kind === 'error' && phase.error).toMatchObject({ fatal: false, detail: 'boom' });
  });

  it('adds up what the run was charged (io.spent, k-0907) on the review; nothing charged, no spent', async () => {
    registerVerb(
      fakeVerb('t.paid', async (_ctx, io) => {
        io.spent?.(1.25);
        io.spent?.(2);
        return { kind: 'findings', summary: 'Two', items: [item('a')] };
      }),
    );
    await useAiRun.getState().startVerb('t.paid');
    expect(useAiRun.getState().phase).toMatchObject({ kind: 'review', spent: 3.25 });
    // A card's action keeps it.
    useAiRun.getState().goTo(0);
    expect(useAiRun.getState().phase).toMatchObject({ spent: 3.25 });

    useAiRun.getState().dismiss();
    registerVerb(fakeVerb('t.free', async () => ({ kind: 'nothing', summary: 'Same' })));
    await useAiRun.getState().startVerb('t.free');
    expect(useAiRun.getState().phase).toMatchObject({ kind: 'review' });
    expect(useAiRun.getState().phase).not.toHaveProperty('spent');
  });

  it('maps a returned error outcome to the error phase', async () => {
    registerVerb(fakeVerb('t.ret', async () => ({ kind: 'error', error: errorInfo })));
    await useAiRun.getState().startVerb('t.ret');
    expect(useAiRun.getState().phase).toMatchObject({ kind: 'error', error: errorInfo });
  });

  it('refuses a read-only document and an unknown verb', async () => {
    const run = vi.fn(async (): Promise<VerbOutcome> => ({ kind: 'nothing', summary: '' }));
    registerVerb(fakeVerb('t.ro', run));
    useWorksheetStore.setState({ readOnly: true });
    await useAiRun.getState().startVerb('t.ro');
    await useAiRun.getState().startVerb('missing');
    expect(run).not.toHaveBeenCalled();
    expect(useAiRun.getState().phase).toEqual({ kind: 'idle' });
    useWorksheetStore.setState({ readOnly: false });
  });

  it('retry reruns the last verb over its own scope, whatever is selected now', async () => {
    const scopes: VerbContext['scope'][] = [];
    registerVerb(fakeVerb('t.retry', async (ctx) => {
      scopes.push(ctx.scope);
      return { kind: 'error', error: errorInfo };
    }));
    const q = useWorksheetStore.getState().worksheet.questions[0].id;
    openAi({ scope: { kind: 'questions', ids: [q] }, scopeLabel: 'Question 1' });
    await useAiRun.getState().startVerb('t.retry');
    useWorksheetStore.getState().select(undefined);
    useAiRun.getState().retry();
    await vi.waitFor(() => expect(scopes).toHaveLength(2));
    expect(scopes[1]).toEqual({ kind: 'questions', ids: [q] });
  });

  it('goTo jumps to an item in review, and ignores one out of range', async () => {
    registerVerb(fakeVerb('t.go', async () => ({ kind: 'findings', summary: '', items: [item('a'), item('b'), item('c')] })));
    await useAiRun.getState().startVerb('t.go');
    useAiRun.getState().goTo(2);
    expect(useAiRun.getState().phase).toMatchObject({ index: 2 });
    useAiRun.getState().goTo(3);
    expect(useAiRun.getState().phase).toMatchObject({ index: 2 });
  });

  it('undoAll skips a stale undo', async () => {
    const undo = { run: vi.fn(), live: () => false };
    registerVerb(fakeVerb('t.stale', async () => ({ kind: 'inserted', summary: '', items: [], undo })));
    await useAiRun.getState().startVerb('t.stale');
    useAiRun.getState().undoAll();
    expect(undo.run).not.toHaveBeenCalled();
    expect(useAiRun.getState().phase).toEqual({ kind: 'idle' });
  });
});

/**
 * k-0809 (u-z9sw): a card accepted in the bar's review left its blue "changed" mark on the page
 * with only a Discard button to end it, and the mark stayed on text that an Undo or another AI
 * tool had since taken away. A run whose cards write real edits, as Improve wording does.
 */
describe('useAiRun: accepted cards never leave a stuck mark (k-0809)', () => {
  const textOf = (id: string) => {
    const q = useWorksheetStore.getState().worksheet.questions.find((x) => x.id === id);
    const block = q?.blocks[0];
    return block?.kind === 'paragraph' ? block.text.en.map((r) => r.text).join('') : '';
  };
  const setText = (id: string, text: string) =>
    useWorksheetStore.getState().updateQuestion(id, { blocks: [createParagraphBlock({ en: [{ text }], zh: [] })] });

  /** Two suggestions, each rewording one question's stem; a card's Accept is one commit. */
  function wordingVerb(): AiVerb {
    const changes = [
      { id: 'a', questionId: 'q1', before: 'Which one', after: 'Which' },
      { id: 'b', questionId: 'q2', before: "can't", after: 'cannot' },
    ];
    const open = () => changes.filter((c) => textOf(c.questionId) === c.before);
    const bar = () => {
      const left = open().length;
      return {
        summary: left ? `${left} left` : 'All dealt with',
        ...(left === changes.length ? { dismissLabel: 'Discard' } : left ? { dismissLabel: 'Discard the rest' } : {}),
      };
    };
    return fakeVerb('t.wording', async () => ({
      kind: 'findings',
      ...bar(),
      items: changes.map((c) => ({
        id: c.id,
        tone: 'finding' as const,
        where: c.questionId,
        notes: [],
        targetKey: `stem:${c.questionId}`,
        questionId: c.questionId,
        action: { label: 'Accept', run: () => (textOf(c.questionId) === c.before ? (setText(c.questionId, c.after), true) : false) },
      })),
      refresh: bar,
    }));
  }

  beforeEach(() => {
    const q1 = { ...createMcqQuestion(), id: 'q1' };
    const q2 = { ...createMcqQuestion(), id: 'q2' };
    useWorksheetStore.getState().replaceWorksheet(withFlow(createWorksheet(), [q1, q2]));
    setText('q1', 'Which one');
    setText('q2', "can't");
    registerVerb(wordingVerb());
  });

  const outcome = () => {
    const phase = useAiRun.getState().phase;
    if (phase.kind !== 'review' || phase.outcome.kind !== 'findings') throw new Error(`not in review: ${phase.kind}`);
    return phase.outcome;
  };

  it('once every card is accepted the bar ends on Done, not Discard', async () => {
    await useAiRun.getState().startVerb('t.wording');
    expect(outcome().dismissLabel).toBe('Discard');
    useAiRun.getState().act(0);
    expect(outcome().dismissLabel).toBe('Discard the rest');
    useAiRun.getState().act(1);
    expect(outcome().summary).toBe('All dealt with');
    expect(outcome().dismissLabel).toBeUndefined();
  });

  it('Undo of an accepted card puts its suggestion back (no mark on the old text); Redo accepts it again', async () => {
    await useAiRun.getState().startVerb('t.wording');
    useAiRun.getState().act(0);
    expect(markTones(outcome().items).get('stem:q1')).toBe('inserted');
    useWorksheetStore.getState().undo();
    expect(textOf('q1')).toBe('Which one');
    expect(outcome().items[0].resolved).toBeUndefined();
    expect(markTones(outcome().items).get('stem:q1')).toBe('finding');
    expect(outcome().summary).toBe('2 left');
    expect(outcome().dismissLabel).toBe('Discard');
    useWorksheetStore.getState().redo();
    expect(outcome().items[0].resolved).toBe(true);
    expect(outcome().summary).toBe('1 left');
    // Accept works again after an Undo, and is still one commit.
    useWorksheetStore.getState().undo();
    useAiRun.getState().act(0);
    expect(textOf('q1')).toBe('Which');
    expect(outcome().items[0].resolved).toBe(true);
  });

  it('Undo after the first save (which stamps every snapshot outside history) still puts the suggestion back', async () => {
    await useAiRun.getState().startVerb('t.wording');
    useAiRun.getState().act(0);
    const store = useWorksheetStore.getState();
    expect(store.worksheet.originId).toBeUndefined();
    store.forSave(store.worksheet);
    expect(useWorksheetStore.getState().worksheet.originId).toBeDefined();
    useWorksheetStore.getState().undo();
    expect(textOf('q1')).toBe('Which one');
    expect(outcome().items[0].resolved).toBeUndefined();
    useWorksheetStore.getState().redo();
    expect(outcome().items[0].resolved).toBe(true);
    expect(outcome().items[0].faded).toBeUndefined();
  });

  it('another change to that question (a second AI tool, typing) takes the accepted mark off; other questions keep theirs', async () => {
    await useAiRun.getState().startVerb('t.wording');
    useAiRun.getState().act(0);
    useAiRun.getState().act(1);
    setText('q1', 'Which of the following will increase the demand for rice?');
    const items = outcome().items;
    expect(items[0]).toMatchObject({ resolved: true, faded: true });
    expect(items[1].faded).toBeUndefined();
    expect([...markTones(items)]).toEqual([['stem:q2', 'inserted']]);
    // Undo of that other change brings the accepted text, and its mark, back.
    useWorksheetStore.getState().undo();
    expect(outcome().items[0].faded).toBeUndefined();
    expect(markTones(outcome().items).get('stem:q1')).toBe('inserted');
  });

  it('Done ends the review: no item, so no mark, is left', async () => {
    await useAiRun.getState().startVerb('t.wording');
    useAiRun.getState().act(0);
    useAiRun.getState().dismiss();
    expect(useAiRun.getState().phase).toEqual({ kind: 'idle' });
    // A later Undo of what was accepted does nothing to a finished review.
    useWorksheetStore.getState().undo();
    expect(useAiRun.getState().phase).toEqual({ kind: 'idle' });
  });
});

describe('useAiMenu', () => {
  beforeEach(() => {
    useAiMenu.getState().close();
    const q = createStructuredQuestion();
    useWorksheetStore.getState().replaceWorksheet(withFlow(createWorksheet(), [q]));
  });

  it('opens on the editor selection when no scope is given', () => {
    openAi();
    expect(useAiMenu.getState().open).toEqual({ scope: { kind: 'paper' }, scopeLabel: 'Whole paper' });
    const id = useWorksheetStore.getState().worksheet.questions[0].id;
    useWorksheetStore.getState().select(id);
    openAi({ anchor: { x: 4, y: 5 }, preselect: 'check.terms' });
    expect(useAiMenu.getState().open).toEqual({
      scope: { kind: 'questions', ids: [id] },
      scopeLabel: 'Question 1',
      anchor: { x: 4, y: 5 },
      preselect: 'check.terms',
    });
  });

  it('keeps a given scope and label, and closes', () => {
    openAi({ scope: { kind: 'paper' }, scopeLabel: 'Everything' });
    expect(useAiMenu.getState().open?.scopeLabel).toBe('Everything');
    useAiMenu.getState().close();
    expect(useAiMenu.getState().open).toBeNull();
  });
});

describe('settleAiRun', () => {
  beforeEach(() => {
    resetVerbsForTest();
    resetAiRunForTest();
    useWorksheetStore.getState().replaceWorksheet(createWorksheet());
  });
  afterEach(() => resetAiRunForTest());

  it('stops the run and waits for what it had finished to land, so leaving saves it', async () => {
    registerVerb(
      fakeVerb('t.fill', async (_ctx, io) => {
        await new Promise<void>((resolve) => io.signal.addEventListener('abort', () => setTimeout(resolve, 5)));
        useWorksheetStore.getState().updateWorksheet({ name: 'Filled' });
        return { kind: 'nothing', summary: 'Stopped' };
      }),
    );
    void useAiRun.getState().startVerb('t.fill');
    expect(useAiRun.getState().phase.kind).toBe('running');
    await settleAiRun();
    expect(useWorksheetStore.getState().worksheet.name).toBe('Filled');
    expect(useAiRun.getState().phase.kind).toBe('idle');
  });

  it('does not keep the teacher waiting for a run that never answers', async () => {
    registerVerb(fakeVerb('t.stuck', () => new Promise(() => undefined)));
    void useAiRun.getState().startVerb('t.stuck');
    await settleAiRun(10);
    expect(useAiRun.getState().phase.kind).toBe('running');
  });
});
