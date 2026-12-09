import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMcqQuestion, createParagraphBlock, createWorksheet } from '@/model/factories';
import { bi, plain } from '@/model/text';
import type { McqQuestion, Worksheet } from '@/model/types';
import { withFlow } from '@/test/fixtures';

// A server render reads zustand's initial state; read the live ones so setState shows.
vi.mock('@/store/worksheetStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/store/worksheetStore')>();
  const store = real.useWorksheetStore;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useWorksheetStore: Object.assign(live, store) };
});
vi.mock('@/components/balanceKey/balanceStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('./balanceStore')>();
  const store = real.useBalanceKey;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useBalanceKey: Object.assign(live, store) };
});

const { useWorksheetStore } = await import('@/store/worksheetStore');
const { applyPlan, stillApplied, useBalanceKey } = await import('./balanceStore');
const { BalanceKeyHost } = await import('./BalanceKeyDialog');
const { BalanceKeyField } = await import('./BalanceKeyField');
const { buildCommands } = await import('@/components/editor/commands');
const { planBalance } = await import('@/balanceKey/plan');

/**
 * Balance answer key's doors, preview and commit (k-0802): the Setup line and ⌘K entry, the
 * preview's counts, moves and held reasons, Apply as one commit that one ⌘Z undoes, and a
 * preview of an older paper never written over a newer one.
 */

function mc(key: number, options = ['price rises', 'price falls', 'supply rises', 'demand falls'], explanation?: string): McqQuestion {
  const base = createMcqQuestion();
  return {
    ...base,
    blocks: [{ ...createParagraphBlock(), text: bi('Which of the following is correct?', '') }],
    options: options.map((text, i) => ({ ...base.options[i], text: bi(text, '') })),
    answerIndex: key,
    ...(explanation ? { explanation: bi(explanation, '') } : {}),
  };
}

/** Six A keys (one explained with a label), one ladder held, one D. */
function paper(): Worksheet {
  return withFlow(createWorksheet(), [
    mc(0, undefined, 'A is correct. At point B the price is higher.'),
    mc(0),
    mc(0),
    mc(0),
    mc(0),
    mc(0),
    { ...mc(0, ['(1) only', '(2) only', '(1) and (2) only', '(1), (2) and (3)']), statements: [bi('one', ''), bi('two', ''), bi('three', '')] },
    mc(3),
  ]);
}

function open(worksheet: Worksheet, readOnly = false) {
  useWorksheetStore.setState({ worksheet, past: [], future: [], dirty: false, readOnly, mode: { language: 'en', version: 'student' } });
}

const keys = () => useWorksheetStore.getState().worksheet.questions.map((q) => (q as McqQuestion).answerIndex);

beforeEach(() => {
  open(paper());
  useBalanceKey.setState({ open: false });
});

describe('doors', () => {
  it('Setup shows the spread now and the button', () => {
    const html = renderToStaticMarkup(<BalanceKeyField />);
    expect(html).toContain('Now: A 7 · B 0 · C 0 · D 1');
    expect(html).toContain('Balance answer key…');
  });

  it('Setup shows nothing on a paper with no MC', () => {
    open(createWorksheet());
    expect(renderToStaticMarkup(<BalanceKeyField />)).toBe('');
  });

  it('⌘K finds it by its name and by 平均答案分佈, and it opens the dialog', () => {
    const ws = useWorksheetStore.getState().worksheet;
    const command = buildCommands({ worksheet: ws, readOnly: false, labelFor: () => undefined }).find((c) => c.id === 'setup:balanceKey');
    expect(command?.label).toEqual({ en: 'Balance answer key', zh: '平均答案分佈' });
    command!.run();
    expect(useBalanceKey.getState().open).toBe(true);
  });
});

describe('the preview', () => {
  it('shows counts before → after, the questions that move and the ones held, with why', () => {
    useBalanceKey.setState({ open: true });
    const html = renderToStaticMarkup(<BalanceKeyHost />);
    const plan = planBalance(useWorksheetStore.getState().worksheet);
    expect(plan.after).toEqual([2, 2, 2, 2]);
    expect(html).toContain('data-step="preview"');
    expect(html).toContain('Now: A 7 · B 0 · C 0 · D 1');
    expect(html).toContain('After: A 2 · B 2 · C 2 · D 2');
    expect(html).toContain(`${plan.moves.length} questions move`);
    expect(html.match(/data-testid="balance-move"/g)).toHaveLength(plan.moves.length);
    expect(html).toContain('1 question stays as it is');
    expect(html).toContain('Q7: statement options');
    expect(html).toContain(`Move ${plan.moves.length} questions`);
  });
});

describe('Apply', () => {
  it('writes the preview as one commit, and one ⌘Z undoes all of it', () => {
    const before = useWorksheetStore.getState().worksheet;
    const plan = planBalance(before);
    const result = applyPlan(plan, before);
    expect(result.ok).toBe(true);
    const after = useWorksheetStore.getState().worksheet;
    expect(planBalance(after).before).toEqual(plan.after);
    expect(useWorksheetStore.getState().past).toHaveLength(1);
    useWorksheetStore.getState().undo();
    expect(useWorksheetStore.getState().worksheet).toBe(before);
    expect(keys()).toEqual([0, 0, 0, 0, 0, 0, 0, 3]);
  });

  it('stays applied when the first save stamps the paper, and not after ⌘Z', () => {
    const before = useWorksheetStore.getState().worksheet;
    const result = applyPlan(planBalance(before), before);
    if (!result.ok) throw new Error('nothing applied');
    // The first save stamps an origin id outside history: a new worksheet object, no edit.
    useWorksheetStore.getState().forSave(useWorksheetStore.getState().worksheet);
    const stamped = useWorksheetStore.getState().worksheet;
    expect(stamped).not.toBe(result.committed);
    expect(stillApplied(result.committed, stamped)).toBe(true);
    useWorksheetStore.getState().undo();
    expect(stillApplied(result.committed, useWorksheetStore.getState().worksheet)).toBe(false);
  });

  it('remaps the explanation of a moved question in the same commit', () => {
    const before = useWorksheetStore.getState().worksheet;
    // Seeds until the explained question is among the moves.
    let seed = 1;
    while (!planBalance(before, seed).moves.some((m) => m.questionId === before.questions[0].id)) seed += 1;
    const plan = planBalance(before, seed);
    applyPlan(plan, before);
    const q = useWorksheetStore.getState().worksheet.questions[0] as McqQuestion;
    expect(plain(q.explanation!.en)).toBe(`${'ABCD'[q.answerIndex]} is correct. At point B the price is higher.`);
  });

  it('refuses a preview of a paper that has changed since, and a read-only paper', () => {
    const before = useWorksheetStore.getState().worksheet;
    const plan = planBalance(before);
    // A title is not what the plan reads; a question is.
    useWorksheetStore.getState().commit((ws) => ({ ...ws, title: bi('Changed', '') }));
    const retitled = useWorksheetStore.getState().worksheet;
    useWorksheetStore.getState().commit((ws) => ({ ...ws, questions: ws.questions.map((q, i) => (i === 7 ? { ...q, answerIndex: 1 } : q)) as Worksheet['questions'] }));
    expect(applyPlan(plan, before)).toEqual({ ok: false, reason: 'stale' });
    useWorksheetStore.getState().undo();
    expect(useWorksheetStore.getState().worksheet).toBe(retitled);
    expect(applyPlan(plan, before).ok).toBe(true);
    open(paper(), true);
    const ro = useWorksheetStore.getState().worksheet;
    expect(applyPlan(planBalance(ro), ro)).toEqual({ ok: false, reason: 'readOnly' });
    expect(useWorksheetStore.getState().worksheet).toBe(ro);
  });
});
