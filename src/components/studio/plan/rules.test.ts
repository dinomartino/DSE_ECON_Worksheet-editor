import { describe, expect, it } from 'vitest';
import { presetFor } from '@/ai/providers';
import type { AiClient, CompletionResult, DecideResult } from '@/ai/types';
import { BOTTLE_ADDED, BOTTLE_DRAFT, BOTTLE_TURNS, contextOf, ctxOf, LQ_PAPER, PAPER, PLAN_PHRASINGS, WAGE_QUIZ, WAGE_TURNS, WITH_DRAFTS, type PlanPhrasing } from './phrasings';
import jevRecorded from './phrasings.jev.json';
import mainRecorded from './phrasings.main.json';
import { numContext, reader, targetsIn } from './read';
import { optionLettersOf, ordinalsOf, readRules, undictated } from './rules';
import type { Plan, ReadContext, ReadResult } from './types';

/**
 * k-0876 step 3 (u-cf9g): every message is read before anything is spent, in the page's one
 * number space. Rows the rules are sure of show their plan under the box; the rest go through
 * `reader.read` with the recorded reads: Jev first (Mentor credits), then the main model's
 * intent-only read.
 */

const jev = (jevRecorded as unknown as { answers: Record<string, Pick<DecideResult, 'answers' | 'fallback' | 'model'>> }).answers;
const main = (mainRecorded as { replies: Record<string, string> }).replies;
const preset = presetFor('mentor')!;

/** A client that answers with a row's recorded reads, and fails loudly on a row not recorded. */
function recordedClient(id: string): AiClient {
  return {
    decide: async () => {
      const a = jev[id];
      if (!a) throw new Error(`no recorded Jev read for ${id}: evals/intentPlanRecord.eval.ts`);
      return { ...a, ms: 0 } as DecideResult;
    },
    complete: async () => {
      const text = main[id];
      if (text === undefined) throw new Error(`no recorded main read for ${id}: evals/intentPlanRecord.eval.ts`);
      return { text, finish: 'stop', ms: 0, model: 'recorded', usage: { input: 0, output: 0, thinking: 0 } } as unknown as CompletionResult;
    },
  } as unknown as AiClient;
}

const nos = (p: Plan) => targetsIn(p).map((t) => Number(t.number));
// A button for new questions like a question names it ("new:6", u-xw95); other new questions are "new:".
const key = (p: Plan) => `${p.kind}:${p.kind === 'new' ? (p.like?.number ?? '') : nos(p).join(',')}`;

function meets(read: ReadResult, want: PlanPhrasing['want']) {
  if (want.kind === 'askBack') {
    expect(read.route, 'a question back').toBe('ask');
    if (read.route !== 'ask') return;
    expect(read.choices.length, 'a question back always has buttons').toBeGreaterThan(0);
    for (const o of want.offers ?? []) expect(read.choices.map(key)).toContain(o);
    return;
  }
  expect(read.route).toBe('plan');
  if (read.route !== 'plan') return;
  const plan = read.plan;
  expect(plan.kind).toBe(want.kind);
  if (want.targets) expect(nos(plan)).toEqual(want.targets);
  if (plan.kind === 'new') {
    if (want.like !== undefined) expect(plan.like?.number).toBe(String(want.like));
    if (want.count !== undefined) expect(plan.count).toBe(want.count);
    if (want.qkind) expect(plan.qtype).toBe(want.qkind);
  }
  if (want.how) expect('how' in plan && plan.how).toBe(want.how);
  if (want.part) expect('parts' in plan && Array.isArray(plan.parts) ? plan.parts : []).toContain(want.part);
}

describe('read first (k-0876): ~50 phrasings on a paper, in one number space', () => {
  it('has English, Chinese and mixed rows, the export\'s among them', () => {
    expect(PLAN_PHRASINGS.length).toBeGreaterThanOrEqual(45);
    expect(PLAN_PHRASINGS.filter((p) => p.id.startsWith('x-'))).toHaveLength(4);
    expect(PLAN_PHRASINGS.some((p) => /[一-鿿]/.test(p.text))).toBe(true);
  });

  it.each(PLAN_PHRASINGS.map((p) => [p.id, p.text, p] as const))('%s %s', async (_id, _text, p) => {
    const ctx = ctxOf(p);
    const rules = reader.rules(ctx);
    // Sure rows cost nothing to read and show under the box; every other row is read.
    expect(rules.sure, 'sure by the rules').toBe(Boolean(p.sure));
    // Sure but for which part (k-0964 D): a card on Send, read by nobody.
    expect(Boolean(rules.confirm), 'asked on a card, nothing read').toBe(Boolean(p.confirm));
    const read = await reader.read(ctx, { client: recordedClient(p.id), preset, jev: true }, new AbortController().signal);
    meets(read, p.want);
    // A read by Jev or the main model never runs without Go: it comes back as a plan card or a question back.
    if (!p.sure && !p.confirm) expect(read.by).not.toBe('rules');
  });

  it('no default: with no drafts and nothing attached, words that name no action are never sure', () => {
    for (const text of ['price elasticity of supply', 'elasticity', 'unit tax with a diagram', '最低工資']) {
      expect(reader.rules(contextOf(text, PAPER)).sure, text).toBe(false);
    }
    expect(reader.rules(contextOf('', [])).sure).toBe(false);
  });

  it('an edit is never turned into new questions: an unclear change asks which', () => {
    for (const p of PLAN_PHRASINGS.filter((x) => x.want.kind === 'change' || x.want.kind === 'rewrite')) {
      expect(reader.rules(ctxOf(p)).plan?.kind, p.id).not.toBe('new');
    }
  });

  it('a question back never comes with no buttons when the page has something in view (the export\'s dead end)', () => {
    const r = reader.rules(contextOf('rewrite explanation', PAPER));
    expect(r.plan).toBeUndefined();
    expect(r.others.length).toBeGreaterThan(0);
    expect(r.others.every((o) => targetsIn(o).length > 0)).toBe(true);
  });

  it('an added draft is reachable under its page number', () => {
    expect(reader.rules(contextOf('rewrite explaination of Q2', PAPER)).plan).toMatchObject({ kind: 'change', target: { kind: 'question', number: '2' }, parts: ['explanation'] });
  });

  it('a draft on the page is a draft target under the number it would print as', () => {
    expect(reader.rules(contextOf('make Q7 harder', WITH_DRAFTS)).plan).toMatchObject({ kind: 'change', target: { kind: 'draft', draftId: 'd7', number: '7' }, how: 'harder' });
  });

  it('a page selection is a hint, not an attachment: never sure on its own', () => {
    expect(reader.rules(contextOf('make it harder', PAPER, { hint: 3 })).sure).toBe(false);
    expect(reader.rules(contextOf('make it harder', PAPER, { attached: [3] })).sure).toBe(true);
  });

  it('a new explanation is for MC questions only', () => {
    const items = PAPER.map((i) => (i.target.number === '5' ? { ...i, empty: false, text: 'Explain…' } : i));
    expect(reader.rules(contextOf('regenerate the explanation of Q5', items)).sure).toBe(false);
  });

  it('a number printed twice (numbering restarts by section) is asked about, one button per question', () => {
    const items = [...PAPER, { ...PAPER[0], target: { kind: 'question' as const, questionId: 'b1', number: '1' } }];
    const r = reader.rules(contextOf('make Q1 harder', items));
    expect(r.sure).toBe(false);
    expect(r.plan).toBeUndefined();
    expect(r.others.filter((o) => o.kind === 'change').map((o) => targetsIn(o)[0])).toEqual([items[0].target, items[5].target]);
  });

  it('Simplified Chinese reads like Traditional', () => {
    // 第二题太易 typed in Simplified characters (escapes: no Simplified text in the source).
    expect(reader.rules(contextOf('\u7b2c\u4e8c\u9898\u592a\u6613', PAPER)).plan).toMatchObject({ kind: 'change', target: { number: '2' }, how: 'harder' });
  });

  it('several questions changed one way: one rewrite plan with how and parts', () => {
    expect(reader.rules(contextOf('make them all easier', WITH_DRAFTS, { focus: [6, 7, 8] })).plan).toMatchObject({ kind: 'rewrite', how: 'easier', parts: [] });
    expect(reader.rules(contextOf('reword Q1, Q3 and Q4', PAPER)).plan).toMatchObject({ kind: 'rewrite', how: 'reword' });
    expect(reader.rules(contextOf('change the focus of Q3', PAPER)).plan).toMatchObject({ kind: 'change', how: 'focus' });
  });
});

describe('new questions: MC or LQ, how many (k-0876 contract)', () => {
  const newPlan = (text: string, row: Parameters<typeof contextOf>[2] = {}, extra: Partial<ReturnType<typeof contextOf>> = {}) => {
    const p = reader.rules({ ...contextOf(text, PAPER, row), ...extra }).plan;
    expect(p?.kind).toBe('new');
    return p as Extract<Plan, { kind: 'new' }>;
  };

  it('count from the words, 1 when they don\'t say', () => {
    expect(newPlan('write 3 MC on price ceilings').count).toBe(3);
    expect(newPlan('write an MC on price ceilings').count).toBe(1);
  });

  it('MC or LQ: the words, else ⚙\'s pin, else the cursor\'s section; Paper 1 is always MC', () => {
    expect(newPlan('write 2 LQs on tariffs').qtype).toBe('lq');
    expect(newPlan('write 2 on tariffs', {}, { kind: 'lq' }).qtype).toBe('lq');
    expect(newPlan('write 2 on tariffs', {}, { cursorLq: true }).qtype).toBe('lq');
    expect(newPlan('write 2 on tariffs', {}, { cursorLq: true, kind: 'mc' }).qtype).toBe('mc');
    expect(newPlan('write 2 on tariffs').qtype).toBe('mc');
    expect(newPlan('write 2 LQs on tariffs', { paper1: true }).qtype).toBe('mc');
    expect(newPlan('an 8-mark LQ on externalities', {}, {}).marks).toBe(8);
  });

  it('one more like a question: that question, its type', () => {
    const p = newPlan('one more like Q3');
    expect(p.like).toEqual(PAPER[2].target);
    expect(p.qtype).toBe('mc');
  });

  it('an empty box with a reference: New waiting for Go, never sure; with nothing, no plan', () => {
    const ctx = { ...contextOf('', PAPER), refs: 1 };
    expect(reader.rules(ctx)).toMatchObject({ plan: { kind: 'new', count: 1 }, sure: false });
    expect(reader.rules(contextOf('', PAPER))).toEqual({ sure: false, others: [] });
  });
});

describe('the 18 Dec export: changes to a question are never read as new questions or answers (k-0964)', () => {
  const on16 = { attached: [16], paper1: true };
  const parts = (text: string, items = BOTTLE_ADDED, row: Parameters<typeof contextOf>[2] = on16) => {
    const p = reader.rules(contextOf(text, items, row)).plan;
    return p && 'parts' in p ? p.parts : undefined;
  };

  it('"another" of a part (distractor, option, wrong answer) is a change; another question is still new', () => {
    expect(reader.rules(contextOf(BOTTLE_TURNS.optionsAD, BOTTLE_ADDED, on16)).plan).toMatchObject({ kind: 'change', target: { number: '16' } });
    expect(reader.rules(contextOf('add another option to Q3', PAPER)).plan).toMatchObject({ kind: 'change', target: { number: '3' } });
    expect(reader.rules(contextOf('change option B into a different distractor', PAPER, { attached: [2] })).plan).toMatchObject({ kind: 'change', target: { number: '2' } });
    expect(reader.rules(contextOf('write another MC on tariffs', PAPER, { paper1: true })).plan).toMatchObject({ kind: 'new' });
    expect(reader.rules(contextOf('another one like Q3', PAPER)).plan).toMatchObject({ kind: 'new', like: { number: '3' } });
    expect(reader.rules(contextOf('give me another question', PAPER, { attached: [2] })).plan?.kind).toBe('new');
  });

  it('a change named on a question is a change on Paper 1 too (its MC pin says nothing about the words)', () => {
    for (const paper1 of [false, true]) {
      expect(reader.rules(contextOf('add a new distractor to Q3', PAPER, { paper1 })).plan?.kind, `paper1 ${paper1}`).toBe('change');
    }
  });

  it('quoted words are what the question should say, not instructions ("make them into" is no "all of them")', () => {
    expect(reader.rules(contextOf('change option A to "make them all into new questions"', PAPER, { attached: [1] })).plan).toMatchObject({ kind: 'change', target: { number: '1' } });
    expect(reader.rules(contextOf('把 A 改成「全部都是新題」', PAPER, { attached: [1] })).plan).toMatchObject({ kind: 'change', target: { number: '1' } });
  });

  it('modify / revise / rethink are edits, and an "explain" inside the request does not make it a question', () => {
    expect(reader.rules(contextOf(BOTTLE_TURNS.optionD, BOTTLE_ADDED, on16)).plan).toMatchObject({ kind: 'change', parts: ['options'] });
    expect(reader.rules(contextOf('revise the stem of Q2', PAPER)).plan).toMatchObject({ kind: 'change', parts: ['stem'] });
    // Questions stay questions.
    expect(reader.rules(contextOf('explain why B is wrong in Q1', PAPER)).plan?.kind).toBe('answer');
    expect(reader.rules(contextOf('is option B correct?', PAPER, { attached: [1] })).plan?.kind).toBe('answer');
  });

  it('the parts are the question\'s: the teacher\'s own reasoning to check and a "wrong answer" distractor name no explanation or key', () => {
    expect(parts(BOTTLE_TURNS.recycle, BOTTLE_DRAFT)).toEqual([]);
    expect(parts(BOTTLE_TURNS.optionsAD)).toEqual(['options']);
    expect(parts('rewrite the explanation', PAPER, { attached: [1] })).toEqual(['explanation']);
    expect(parts('change the answer to C', PAPER, { attached: [1] })).toEqual(['answer']);
  });
});

describe('one question in view: messages change it unless they say "new" (k-0964 A, D, F)', () => {
  const on16 = { attached: [16], paper1: true };
  const read = (text: string, row: Parameters<typeof contextOf>[2] = on16) => reader.rules(contextOf(text, BOTTLE_ADDED, row));

  it('new questions said in so many words are still new', () => {
    for (const text of ['write 2 new questions on tariffs', 'give me another question', 'two more on tariffs', 'write three MCs on elasticity', '再出一題關於關稅', '出兩題關於最低工資']) {
      expect(read(text).plan?.kind, text).toBe('new');
    }
  });

  it('a topic alone with the question in view is no longer sure to be new: Send reads it, change first', () => {
    const r = read('more on tariffs');
    expect(r.sure).toBe(false);
    expect(r.others[0]).toMatchObject({ kind: 'change', target: { number: '16' } });
    expect(r.others.map((o) => o.kind)).toContain('new');
    // With nothing in view it stays a new request.
    expect(reader.rules(contextOf('more on tariffs', PAPER, {})).plan?.kind).toBe('new');
  });

  it('dictated letters: "option dot / dee" is D, "option bee" B, "option see" C, never "see the"', () => {
    expect(undictated('change option dot')).toBe('change option D');
    expect(undictated('options dee and bee')).toBe('options D and bee');
    expect(undictated('option bee is too easy')).toBe('option B is too easy');
    expect(undictated('option see')).toBe('option C');
    expect(undictated('option see the diagram')).toBe('option see the diagram');
    expect(undictated('I see the point')).toBe('I see the point');
  });

  it('the options the words name, by letter, in English and Chinese', () => {
    expect(optionLettersOf('swap option C and option D')).toEqual([2, 3]);
    expect(optionLettersOf('options A, B and D')).toEqual([0, 1, 3]);
    expect(optionLettersOf('改選項 A 同 C')).toEqual([0, 2]);
    expect(optionLettersOf('D 項太易')).toEqual([3]);
    expect(optionLettersOf('make it harder')).toEqual([]);
    // The export's turns: the quoted "option dot" is the teacher's pointer, kept.
    expect(read(BOTTLE_TURNS.optionsAD).plan).toMatchObject({ kind: 'change', parts: ['options'], options: [0, 3] });
    expect(read(BOTTLE_TURNS.swap).plan).toMatchObject({ kind: 'change', parts: ['options'], options: [2, 3] });
    expect(read('option bee is too easy').plan).toMatchObject({ kind: 'change', options: [1] });
  });

  it('"the explanation of option D": the option\'s words or the explanation? a card to check, nothing read; the plain words stay sure', () => {
    const r = read(BOTTLE_TURNS.rethinkDot);
    expect(r).toMatchObject({ sure: false, confirm: true, plan: { kind: 'change', parts: ['options'], options: [3] } });
    expect(r.others[0]).toMatchObject({ kind: 'change', parts: ['explanation'] });
    expect(r.others[0]).not.toHaveProperty('options');
    expect(read(BOTTLE_TURNS.rethinkD)).toMatchObject({ sure: true, plan: { kind: 'change', parts: ['options'], options: [3] } });
    expect(read('rewrite the explanation')).toMatchObject({ sure: true, plan: { kind: 'change', parts: ['explanation'] } });
  });

  it('a garbled "distractor" is still an option', () => {
    expect(read(BOTTLE_TURNS.optionD).plan).toMatchObject({ kind: 'change', parts: ['options'] });
    expect(read('change it to a better discrtor').plan).toMatchObject({ kind: 'change', parts: ['options'] });
  });
});

describe('a request for a new question is never a question number (u-9cx5, u-n9ez: the 18 Dec 09:42 export)', () => {
  const at = (id: string) => WAGE_QUIZ.find((i) => i.target.kind === 'question' && i.target.questionId === id)!.target;
  const ctx = (text: string, open: string[] = [], lqPin = false): ReadContext => ({ text, items: WAGE_QUIZ, attached: open.map(at), focus: [], refs: 0, ...(lqPin ? { kind: 'lq' as const } : {}), paper: 'other', cursorLq: false });
  /** A client that fails the test if anything is read: these must never need the AI. */
  const noRead = { decide: async () => expect.fail('Jev was asked'), complete: async () => expect.fail('the main read was asked') } as unknown as AiClient;

  it('the exact words: a new LQ, sure, no model, no "which question?", whatever is open, Auto or ⚙ LQ', async () => {
    for (const [name, text] of Object.entries(WAGE_TURNS))
      for (const open of [[], ['b2'], ['a2'], ['a1'], ['b3']])
        for (const lqPin of [false, true]) {
          const label = `${name} open ${open.join() || 'nothing'} ${lqPin ? 'LQ' : 'Auto'}`;
          const r = reader.rules(ctx(text, open, lqPin));
          expect(r.sure, label).toBe(true);
          expect(r.plan, label).toEqual({ kind: 'new', qtype: 'lq', count: 1 });
          const read = await reader.read(ctx(text, open, lqPin), { client: noRead, preset, jev: true }, new AbortController().signal);
          expect(read, label).toMatchObject({ route: 'plan', plan: { kind: 'new', qtype: 'lq' }, by: 'rules' });
          expect(read.route === 'plan' && read.plan.kind === 'new' ? read.plan.like : 'x', label).toBeUndefined();
        }
  });

  it('a bare ordinal never names a question, among the page, the drafts or the chips (u-n9ez, u-ay7u); one with a question word does', () => {
    expect(ordinalsOf('comparing time rate only with the second one is paying time rate plus equity')).toEqual([]);
    expect(ordinalsOf('the second question, the third draft')).toEqual([2, 3]);
    expect(ordinalsOf('first of all, the first time')).toEqual([]);
    const sureOn = (text: string, ctx: ReadContext) => {
      const r = reader.rules(ctx);
      return [...(r.sure && r.plan ? [r.plan] : [])].some((p) => targetsIn(p).length > 0) ? text : '';
    };
    // On the page, among drafts just written, among several chips: never sure of a target.
    for (const [text, ctx] of [
      ['make the second one harder', contextOf('make the second one harder', PAPER)],
      ['the second one is too wordy', contextOf('the second one is too wordy', WITH_DRAFTS, { focus: [6, 7, 8] })],
      ['polish the English of the second one', contextOf('polish the English of the second one', WITH_DRAFTS, { focus: [6, 7, 8] })],
      ['make the first one harder', contextOf('make the first one harder', PAPER, { attached: [2, 5] })],
      ['第二個太長', contextOf('第二個太長', WITH_DRAFTS, { focus: [6, 7, 8] })],
    ] as const) expect(sureOn(text, ctx), text).toBe('');
    // …and an edit stays an edit: which one is asked (or read), never a new question.
    const wordy = reader.rules(contextOf('the second one is too wordy', WITH_DRAFTS, { focus: [6, 7, 8] }));
    expect(wordy.plan?.kind).not.toBe('new');
    expect(wordy.others.map((p) => targetsIn(p).map((t) => t.number).join())).toEqual(['6', '7', '8']);
    expect(reader.rules(contextOf('give me two more like the first one', WITH_DRAFTS, { focus: [6, 7, 8] })).sure).toBe(false);
    // With a question word it names one.
    expect(reader.rules(contextOf('make the second question harder', PAPER)).plan).toMatchObject({ kind: 'change', target: { number: '2' } });
    expect(reader.rules(contextOf('把第二題改難一點', PAPER)).plan).toMatchObject({ kind: 'change', target: { number: '2' } });
    expect(reader.rules(contextOf('the second draft is too wordy', WITH_DRAFTS, { focus: [6, 7, 8] })).others.concat(reader.rules(contextOf('the second draft is too wordy', WITH_DRAFTS, { focus: [6, 7, 8] })).plan ?? []).some((p) => 'target' in p && p.target.number === '7')).toBe(true);
  });

  it('an explicit request for new questions wins: no number guess, no draft into the empty question in view, a model only when named', () => {
    expect(reader.rules(contextOf('Draft a new long question about tariffs; Q2 already tests price ceilings', PAPER)).plan).toMatchObject({ kind: 'new' });
    expect(reader.rules(contextOf('Draft a new long question about tariffs', PAPER, { attached: [5] })).plan).toEqual({ kind: 'new', qtype: 'lq', count: 1 });
    expect(reader.rules(contextOf('draft Q5 on tariffs', PAPER)).plan).toMatchObject({ kind: 'change', target: { number: '5' } });
    expect(reader.rules(contextOf('出一條新嘅長題目，關於工資支付方法', PAPER, { attached: [2] })).plan).toMatchObject({ kind: 'new' });
    expect(reader.rules(contextOf('出一條新嘅長題目，關於工資支付方法', PAPER, { attached: [2] })).plan).not.toHaveProperty('like');
    expect(reader.rules(contextOf('write a new LQ like this one', PAPER, { attached: [2] })).plan).toMatchObject({ kind: 'new', like: { number: '2' } });
    expect(reader.rules(contextOf('write two more like Q3', PAPER)).plan).toMatchObject({ kind: 'new', like: { number: '3' } });
  });
});

describe('a long question\'s layout is an edit of it, never a new question (k-0970 follow-up)', () => {
  const LAYOUT = [
    'merge (b) and (c)',
    'combine parts b and c',
    'split (b) into (i) and (ii)',
    'divide (a) into two parts',
    'move (c) before (a)',
    'put (b) first',
    'swap (a) and (b)',
    'reorder the parts: (c), (a), (b)',
    'remove (c)',
    'no (i)(ii)',
    'only (a) and (b)',
    'give me only (a) and (b)',
    '合併 (b) 同 (c)',
    '分拆 (b) 做兩個分題',
    '對調 (a) 同 (b)',
    '搬 (c) 去最前',
    '刪除 (c)',
    '只要 (a) 同 (b)',
  ];
  const noRead = { decide: async () => expect.fail('Jev was asked'), complete: async () => expect.fail('the main read was asked') } as unknown as AiClient;
  const changeOf = (r: ReturnType<typeof reader.rules>) => (r.sure && r.plan?.kind === 'change' ? r.plan.target.number : undefined);

  it('named, attached, in focus, or selected on the page: a sure change of that question, read by no AI', async () => {
    for (const text of LAYOUT) {
      expect(changeOf(reader.rules(contextOf(`Q4: ${text}`, LQ_PAPER))), `Q4: ${text}`).toBe('4');
      expect(changeOf(reader.rules(contextOf(text, LQ_PAPER, { attached: [4] }))), `${text} (attached)`).toBe('4');
      expect(changeOf(reader.rules(contextOf(text, LQ_PAPER, { focus: [3] }))), `${text} (focus)`).toBe('3');
      expect(changeOf(reader.rules(contextOf(text, LQ_PAPER, { hint: 4 }))), `${text} (selected)`).toBe('4');
      expect(changeOf(reader.rules(contextOf(text, LQ_PAPER, { focus: [5] }))), `${text} (LQ draft)`).toBe('5');
      const read = await reader.read(contextOf(text, LQ_PAPER, { hint: 4 }), { client: noRead, preset, jev: true }, new AbortController().signal);
      expect(read, text).toMatchObject({ route: 'plan', plan: { kind: 'change' }, by: 'rules' });
    }
  });

  it('bare part labels: an MC in focus gives way to the long question selected; with none in view, which long question is asked', () => {
    for (const text of LAYOUT) {
      expect(changeOf(reader.rules(contextOf(text, LQ_PAPER, { focus: [1], hint: 3 }))), `${text} (MC focus, Q3 selected)`).toBe('3');
      const none = reader.rules(contextOf(text, LQ_PAPER));
      expect(none.sure, text).toBe(false);
      expect(none.plan?.kind, text).not.toBe('new');
      expect(none.others.flatMap((p) => (p.kind === 'change' ? [p.target.number] : [])), text).toEqual(['3', '4', '5']);
    }
  });

  it('a new question with that layout stays new; layout words with no part named are as before', () => {
    expect(reader.rules(contextOf('write a new LQ with only (a) and (b)', LQ_PAPER, { focus: [4] })).plan).toMatchObject({ kind: 'new', qtype: 'lq' });
    expect(reader.rules(contextOf('出一條新嘅長題目，只要 (a) 同 (b)', LQ_PAPER, { focus: [4] })).plan).toMatchObject({ kind: 'new' });
    expect(reader.rules(contextOf('write a question that combines elasticity and tax', LQ_PAPER)).plan?.kind).toBe('new');
    expect(reader.rules(contextOf('put 3 MCs on tariffs on the paper', LQ_PAPER)).plan?.kind).toBe('new');
  });
});

describe('a data-response question is a plan of its own kind (k-1029)', () => {
  const plan = (text: string, over: Parameters<typeof contextOf>[2] = {}) => reader.rules(contextOf(text, LQ_PAPER, over));

  it('asked for by any of its names, it is a new DRQ, sure, read by no AI', () => {
    for (const text of [
      'Draft a DRQ on the minimum wage',
      'draft DRQ on the minimum wage',
      'DRQ about ferry fares',
      'Please write me a whole DRQ on tourism, with a forum',
      'write a new data-response question on tariffs',
      'make a data based question about housing',
      'plan another DRQ on inflation',
      '出一條資料回應題，關於最低工資',
      '擬一題 DRQ 關於渡輪加價',
      '幫我寫個資料回應題，有關旅遊業',
      '设计一条资料回应题，关于通胀',
    ])
      expect(plan(text), text).toMatchObject({ sure: true, plan: { kind: 'new', qtype: 'lq', drq: true } });
  });

  it('described without its name it is never a sure LQ: the AI reads it (k-1037); what is no DRQ stays sure', () => {
    for (const text of [
      'write a question with four sources on tourism, then an essay on two policies',
      'Create a new long question using Source A to D on housing',
      'write one question based on a news article about ferry fares',
      'write a question on housing where students weigh two policies',
      '用四項資料出一條題，關於旅遊業',
      '出一條新題，根據以下資料，最後比較兩項策略',
    ]) {
      expect(plan(text), text).toMatchObject({ sure: false, plan: { kind: 'new' } });
      expect(plan(text).confirm, text).toBeUndefined();
    }
    for (const text of ['write a new LQ on the sources of monopoly power', 'write a new LQ on two policies', 'write 3 MCs with two sources of data', '出一條新嘅長題目，關於關稅']) expect(plan(text).sure, text).toBe(true);
    // On Paper 1, and in a build without DRQs, as before.
    const said = 'write a question with four sources on tourism';
    const { items } = numContext(contextOf('x', LQ_PAPER));
    expect(readRules(said, { items }).sure).toBe(true);
    expect(readRules(said, { items, drq: true, paper1: true }).sure).toBe(true);
    expect(readRules(said, { items, drq: true }).sure).toBe(false);
  });

  it('its total is taken from the words, a part’s marks are not; an LQ stays an LQ', () => {
    expect(plan('write a 28-mark DRQ on trade').plan).toMatchObject({ drq: true, marks: 28 });
    expect(plan('write a DRQ on trade with a 6-mark part').plan).not.toHaveProperty('marks');
    expect(plan('write a new LQ on trade').plan).toEqual({ kind: 'new', qtype: 'lq', count: 1 });
  });

  it('a change to one is a change; with another question named the card is shown first', () => {
    expect(plan('make the DRQ easier', { focus: [5] })).toMatchObject({ sure: true, plan: { kind: 'change', target: { number: '5' } } });
    expect(plan('write a DRQ on the topic of Q3')).toMatchObject({ sure: false, confirm: true, plan: { kind: 'new', drq: true } });
  });

  it('one more like a DRQ of the paper is a DRQ, unless the words say otherwise', () => {
    const ctx = (text: string) => {
      const c = contextOf(text, LQ_PAPER);
      return { ...c, items: c.items.map((i) => (i.target.number === '4' ? { ...i, drq: true as const } : i)) };
    };
    expect(reader.rules(ctx('one more like Q4')).plan).toMatchObject({ kind: 'new', drq: true, like: { number: '4' } });
    expect(reader.rules(ctx('one more like Q3')).plan).not.toHaveProperty('drq');
    expect(reader.rules(ctx('write an MC like Q4')).plan).not.toHaveProperty('drq');
  });

  it('an empty box with only whole DRQs attached plans one, waiting for Go (k-1092)', () => {
    const empty = (over: Partial<ReadContext> = {}) => reader.rules({ ...contextOf('', LQ_PAPER), refs: 1, kind: 'lq', refsDrq: true, ...over });
    expect(empty()).toEqual({ sure: false, others: [], plan: { kind: 'new', qtype: 'lq', drq: true, count: 1 } });
    // `kind: 'lq'` is also ⚙ on LQ, which has no DRQ of its own: a DRQ then too, one tap from LQ on the card.
    // An ordinary long question attached, ⚙ on MC, and Paper 1 stay as they were.
    expect(empty({ refsDrq: undefined }).plan).toEqual({ kind: 'new', qtype: 'lq', count: 1 });
    expect(empty({ kind: 'mc' }).plan).toEqual({ kind: 'new', qtype: 'mc', count: 1 });
    expect(empty({ paper: 'paper1' }).plan).toEqual({ kind: 'new', qtype: 'mc', count: 1 });
  });

  it('in a build without DRQs the rules read the words as they always did', () => {
    const items = numContext(contextOf('x', LQ_PAPER)).items;
    for (const text of ['Draft a DRQ on the minimum wage', '出一條資料回應題，關於最低工資', 'make the DRQ easier']) {
      const off = readRules(text, { items });
      expect([off.plan, ...off.others].some((p) => p && 'drq' in p), text).toBe(false);
    }
  });
});

describe('a question picked as the reference is what "this" means (u-e05m)', () => {
  /** With `refs` picked in the box; the chat's last draft (Q8) in focus unless told otherwise. */
  const read = (text: string, row: Parameters<typeof contextOf>[2] = { focus: [8] }, refs = 1) => reader.rules({ ...contextOf(text, WITH_DRAFTS, row), refs });

  it('"one more like this", "another one", 「仿照呢題」: a new question like the reference, not like the last draft', () => {
    for (const text of ['New long question like this', 'one more like this', 'give me another one', '仿照呢題再出一題', 'New long question. Yeah, but change the number.', '出一條新長題目，不過改數字']) {
      const got = read(text);
      expect(got, text).toMatchObject({ plan: { kind: 'new' }, sure: true });
      expect(got.plan, text).not.toHaveProperty('like');
      // The draft stays one tap away.
      expect(got.others.map(key), text).toContain('new:8');
    }
  });

  it('the same question with other numbers and no word for "new": never a change to the draft unasked', () => {
    for (const text of ['I just want to recreate this exact same question with the number changes', 'change the numbers', '同一題，換過啲數字']) {
      expect(read(text, {}, 1), text).toMatchObject({ plan: { kind: 'new' } });
      const got = read(text);
      expect(got, text).toMatchObject({ plan: { kind: 'new' }, sure: false, confirm: true });
      expect(got.others.map(key), text).toContain('change:8');
    }
  });

  it('a question or draft named or attached still wins, and so does a change with nothing about the reference', () => {
    expect(read('one more like Q3').plan).toMatchObject({ kind: 'new', like: { number: '3' } });
    expect(read('change the numbers in Q3').plan).toMatchObject({ kind: 'change', target: { number: '3' } });
    expect(read('change the numbers in this draft').plan).toMatchObject({ kind: 'change' });
    expect(read('change the numbers', { attached: [2] }).plan).toMatchObject({ kind: 'change', target: { number: '2' } });
    expect(read('make it harder').plan).toMatchObject({ kind: 'change' });
  });

  it('with no reference picked, "this" is the draft in view, as before', () => {
    expect(read('one more like this', { focus: [8] }, 0).plan).toMatchObject({ kind: 'new', like: { number: '8' } });
    expect(read('change the numbers', { focus: [8] }, 0).plan).toMatchObject({ kind: 'change' });
  });
});
