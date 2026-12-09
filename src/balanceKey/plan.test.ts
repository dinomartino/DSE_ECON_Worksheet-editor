import { describe, expect, it } from 'vitest';
import '@/registry';
import { createMcqQuestion, createWorksheet } from '@/model/factories';
import { bi, plain } from '@/model/text';
import type { McqQuestion, Worksheet } from '@/model/types';
import { withFlow } from '@/test/fixtures';
import { applyBalance, keyTally, longestRun, MAX_RUN, numbersInOrder, planBalance } from './plan';

/**
 * Balance answer key (k-0802): the plan for a paper and what applying it writes.
 */

const WORDS = ['price rises', 'price falls', 'supply rises', 'demand falls', 'output rises'];

function mcq(key: number, options: string[] = WORDS.slice(0, 4), extra: Partial<McqQuestion> = {}): McqQuestion {
  const question = createMcqQuestion();
  return {
    ...question,
    blocks: [{ ...question.blocks[0], kind: 'paragraph', text: bi('Which of the following is correct?', '下列哪項正確？') } as McqQuestion['blocks'][0]],
    options: options.map((text, i) => ({ id: `${question.id}-o${i}`, text: bi(text, text) })),
    answerIndex: key,
    ...extra,
  };
}

function paper(questions: McqQuestion[]): Worksheet {
  return withFlow(createWorksheet(), questions);
}

const keysOf = (worksheet: Worksheet) =>
  worksheet.questions.filter((q): q is McqQuestion => q.type === 'mcq').map((q) => q.answerIndex);

/** A 40-question paper keyed A 12 · B 5 · C 8 · D 15, in a fixed order. */
function lopsided(): Worksheet {
  const keys = [
    ...Array(12).fill(0),
    ...Array(5).fill(1),
    ...Array(8).fill(2),
    ...Array(15).fill(3),
  ];
  // Interleave deterministically so the paper is not one long run per letter.
  const order = keys.map((key, i) => ({ key, at: (i * 17) % 40 })).sort((a, b) => a.at - b.at);
  return paper(order.map(({ key }) => mcq(key)));
}

describe('planBalance', () => {
  it('spreads 40 keys to 10 · 10 · 10 · 10 with the fewest moves and no run over 3', () => {
    const plan = planBalance(lopsided());
    expect(plan.before).toEqual([12, 5, 8, 15]);
    expect(plan.after).toEqual([10, 10, 10, 10]);
    // At least 2 + 5 surplus keys must move; runs may cost a few more, never many.
    expect(plan.moves.length).toBeGreaterThanOrEqual(7);
    expect(plan.moves.length).toBeLessThanOrEqual(10);
    expect(plan.longestRunAfter).toBeLessThanOrEqual(MAX_RUN);
  });

  it('is as even as the count allows: 10 keys over four letters is 3 · 3 · 2 · 2 in some order', () => {
    const plan = planBalance(paper(Array.from({ length: 10 }, (_, i) => mcq(i % 2 === 0 ? 0 : 3))));
    expect([...plan.after].sort()).toEqual([2, 2, 3, 3]);
  });

  it('moves nothing on a paper already even with short runs', () => {
    const plan = planBalance(paper([0, 1, 2, 3, 1, 0, 3, 2].map((key) => mcq(key))));
    expect(plan.moves).toEqual([]);
  });

  it('breaks a run of four even when the counts are already even', () => {
    const plan = planBalance(paper([0, 0, 0, 0, 1, 2, 3, 1, 2, 3, 1, 2, 3, 0, 1, 2, 3].map((key) => mcq(key))));
    expect(plan.longestRunBefore).toBe(4);
    expect(plan.longestRunAfter).toBeLessThanOrEqual(MAX_RUN);
  });

  it('is the same plan for the same seed, and another seed may pick other questions', () => {
    const worksheet = lopsided();
    expect(planBalance(worksheet, 7)).toEqual(planBalance(worksheet, 7));
    const seen = new Set(Array.from({ length: 8 }, (_, seed) => JSON.stringify(planBalance(worksheet, seed + 1).moves)));
    expect(seen.size).toBeGreaterThan(1);
    // Every seed is just as good.
    for (let seed = 1; seed <= 8; seed++) {
      const plan = planBalance(worksheet, seed);
      expect(plan.after).toEqual([10, 10, 10, 10]);
      expect(plan.moves.length).toBe(planBalance(worksheet, 1).moves.length);
    }
  });

  it('handles an empty paper and a paper of one question', () => {
    expect(planBalance(createWorksheet()).moves).toEqual([]);
    expect(planBalance(paper([mcq(2)])).moves).toEqual([]);
  });
});

describe('questions whose order means something are held', () => {
  const ladder = () =>
    mcq(0, ['(1) and (2) only', '(1) and (3) only', '(2) and (3) only', '(1), (2) and (3)'], {
      statements: [bi('one', '一'), bi('two', '二'), bi('three', '三')],
    });
  const numbers = () => mcq(0, ['$5', '$10', '$15', '$20']);
  const allAbove = () => mcq(0, ['price rises', 'price falls', 'supply rises', 'All of the above']);
  const bothAB = () => mcq(0, ['price rises', 'price falls', 'Both A and B', 'none']);
  const pinnedKey = () => {
    const q = mcq(0);
    return { ...q, options: q.options.map((o, i) => (i === 0 ? { ...o, pinned: true } : o)) };
  };
  const inPicture = () => mcq(0, ['', '', '', '']);
  const stemNames = () => {
    const q = mcq(0);
    return { ...q, blocks: [{ ...q.blocks[0], text: bi('Why is option A wrong?', '為何選項A錯誤？') } as McqQuestion['blocks'][0]] };
  };
  const noKey = () => mcq(9);
  const fiveOptions = () => mcq(0, WORDS);

  it.each([
    ['statements', ladder],
    ['ordered', numbers],
    ['positional', allAbove],
    ['positional', bothAB],
    ['pinned', pinnedKey],
    ['emptyOptions', inPicture],
    ['namesLetters', stemNames],
    ['noKey', noKey],
    ['optionCount', fiveOptions],
  ] as const)('%s', (reason, make) => {
    const held = make();
    // Eleven A keys around it: the plan wants to move A keys, and must not move this one.
    const worksheet = paper([...Array.from({ length: 6 }, () => mcq(0)), held, ...Array.from({ length: 6 }, () => mcq(0))]);
    const plan = planBalance(worksheet);
    expect(plan.held).toContainEqual({ questionId: held.id, number: 7, reason });
    expect(plan.moves.map((m) => m.questionId)).not.toContain(held.id);
    const after = applyBalance(worksheet, plan);
    expect(after.questions[6]).toBe(held);
  });

  it('balances the rest around a held key: held keys count toward the spread', () => {
    // Four held D keys + four free A keys: D is already full, the A keys spread over A, B, C.
    const heldD = () => mcq(3, ['$5', '$10', '$15', '$20']);
    const worksheet = paper([mcq(0), heldD(), mcq(0), heldD(), mcq(0), heldD(), mcq(0), heldD()]);
    const plan = planBalance(worksheet);
    expect(plan.after).toEqual([2, 1, 1, 4]);
    expect(plan.held).toHaveLength(4);
  });

  it('keeps a pinned option at its letter and moves the key past it', () => {
    const q = mcq(0, ['price rises', 'price falls', 'supply rises', 'None of these']);
    // "None of these" is positional; pin a different option on a plain question instead.
    const plainPinned = { ...mcq(0), options: mcq(0).options.map((o, i) => (i === 1 ? { ...o, pinned: true } : o)) };
    void q;
    const worksheet = paper([plainPinned, mcq(0), mcq(0), mcq(0)]);
    const plan = planBalance(worksheet);
    const move = plan.moves.find((m) => m.questionId === plainPinned.id);
    if (move) expect(move.to).not.toBe(1);
  });

  it('reads numbers in order, either way, and not out of order', () => {
    expect(numbersInOrder(mcq(0, ['$20', '$15', '$10', '$5']))).toBe(true);
    expect(numbersInOrder(mcq(0, ['$2 000', '$3 000', '$4 500', '$10 000']))).toBe(true);
    expect(numbersInOrder(mcq(0, ['10%', '5%', '20%', '15%']))).toBe(false);
    expect(numbersInOrder(mcq(0, ['rises', 'falls', 'unchanged', 'uncertain']))).toBe(false);
  });
});

describe('applyBalance', () => {
  it('lands exactly the preview: the plan’s keys, nothing else moved', () => {
    const worksheet = lopsided();
    const plan = planBalance(worksheet);
    const after = applyBalance(worksheet, plan);
    expect(keyTally(after).counts).toEqual(plan.after);
    expect(longestRun(keysOf(after))).toBe(plan.longestRunAfter);
    const moved = new Set(plan.moves.map((m) => m.questionId));
    worksheet.questions.forEach((question, i) => {
      if (!moved.has(question.id)) expect(after.questions[i]).toBe(question);
    });
    // Planning again on the result moves nothing.
    expect(planBalance(after).moves).toEqual([]);
  });

  it('swaps only the key and the option at its new letter, rationales riding along', () => {
    const q = mcq(0);
    const withWhy: McqQuestion = {
      ...q,
      options: q.options.map((o, i) => ({ ...o, rationale: bi(`why ${i}`, `原因 ${i}`) })),
      explanation: bi('A is correct: the price rises. At point C the firm shuts down.', '答案是A：價格上升。'),
    };
    const worksheet = paper([withWhy, mcq(0), mcq(0), mcq(0)]);
    const plan = planBalance(worksheet);
    const move = plan.moves.find((m) => m.questionId === withWhy.id);
    if (!move) return; // another A key was chosen; the next test pins a forced move
    const after = applyBalance(worksheet, plan).questions[0] as McqQuestion;
    expect(after.options[move.to]).toEqual(withWhy.options[0]);
    expect(after.options[0]).toEqual(withWhy.options[move.to]);
    expect(after.answerIndex).toBe(move.to);
  });

  it('remaps the explanation EN and 中文, and reports an unsure label of a moved letter', () => {
    // Two A keys: one must move. Make both carry the same explanation so either way we can read it.
    const explained = (): McqQuestion => ({
      ...mcq(0),
      explanation: bi('Hence the answer is A. At point B the price is higher.', '故答案是A。'),
    });
    const worksheet = paper([explained(), explained()]);
    const plan = planBalance(worksheet);
    expect(plan.moves).toHaveLength(1);
    const move = plan.moves[0];
    const after = applyBalance(worksheet, plan).questions.find((q) => q.id === move.questionId) as McqQuestion;
    const letter = 'ABCD'[move.to];
    expect(plain(after.explanation!.en)).toBe(`Hence the answer is ${letter}. At point B the price is higher.`);
    expect(plain(after.explanation!.zh)).toBe(`故答案是${letter}。`);
    expect(move.remapped).toBe(2);
    // "point B" is unsure only when B is the letter A swapped with.
    expect(move.unsure).toEqual(move.to === 1 ? ['point B'] : []);
  });

  it('skips a move whose question changed since the plan (stale)', () => {
    const worksheet = paper([mcq(0), mcq(0)]);
    const plan = planBalance(worksheet);
    const changed = { ...worksheet, questions: worksheet.questions.map((q) => ({ ...q, answerIndex: 3 }) as McqQuestion) };
    expect(applyBalance(changed, plan)).toBe(changed);
  });

  it('is the same object when the plan has no moves', () => {
    const worksheet = paper([mcq(0), mcq(1), mcq(2), mcq(3)]);
    expect(applyBalance(worksheet, planBalance(worksheet))).toBe(worksheet);
  });
});
