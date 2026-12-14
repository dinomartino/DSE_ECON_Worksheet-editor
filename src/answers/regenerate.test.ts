import { describe, expect, it } from 'vitest';
import { presetFor } from '@/ai/providers';
import { bi, plain } from '@/model/text';
import type { McqQuestion, Worksheet } from '@/model/types';
import { scriptedClient } from '@/translate/testKit';
import { buildRequest } from './prompt';
import { applyExplanations, changeIsOpen, explanationChanges, readRegenerate, readRegenerateMany, type RegeneratePlan } from './regenerate';
import { runAnswers } from './run';
import { answersPaper, cannedReply, payloadOf } from './testKit';
import type { ReplyItem } from './validate';

/** Regenerate explanation (k-0801): the Write answers engine rewriting an MC question's explanation. */

const EN = { language: 'en' } as const;

/** Q2 keyed B, option A explained by the teacher; `explanation` set on the question. */
function paper(change: (q: McqQuestion) => McqQuestion = (q) => q): { ws: Worksheet; mcq: () => McqQuestion } {
  const { ws } = answersPaper();
  ws.questions = ws.questions.map((q) => (q.type === 'mcq' ? change({ ...q, explanation: bi('Old: lights are shared.', '') }) : q));
  return { ws, mcq: () => ws.questions.find((q) => q.id === 'Q2') as McqQuestion };
}

const planOf = (ws: Worksheet, mode: { language: 'en' | 'zh' | 'bilingual' } = EN): RegeneratePlan => {
  const read = readRegenerate(ws, 'Q2', mode);
  if (!read.ok) throw new Error(read.reason);
  return read.plan;
};

async function runOn(plan: RegeneratePlan, tweak?: (item: ReplyItem) => ReplyItem) {
  const client = scriptedClient([(req) => cannedReply(req, tweak)]);
  const outcome = await runAnswers(plan.answers, { client, preset: { ...presetFor('gemini'), concurrency: 1 }, model: 'fake', glossary: null }, new AbortController().signal);
  return { outcome, client };
}

describe('readRegenerate', () => {
  it('reads the explanation and every explained option, and says why when there is nothing', () => {
    const { ws } = paper();
    const plan = planOf(ws);
    expect(plan.texts.map((t) => [t.kind, t.letter, plain(t.before.en)])).toEqual([
      ['explanation', 'B', 'Old: lights are shared.'],
      ['rationale', 'A', 'Teacher: rival.'],
    ]);
    expect(plan.where).toBe('Question 2');
    expect(readRegenerate(ws, 'Q1', EN)).toEqual({ ok: false, reason: 'notChoice' });
    expect(readRegenerate(ws, 'nope', EN)).toEqual({ ok: false, reason: 'notChoice' });
    expect(readRegenerate(paper((q) => ({ ...q, answerIndex: -1 })).ws, 'Q2', EN)).toEqual({ ok: false, reason: 'noKey' });
    const bare = paper((q) => ({ ...q, explanation: undefined, options: q.options.map((o) => ({ ...o, rationale: undefined })) })).ws;
    expect(readRegenerate(bare, 'Q2', EN)).toEqual({ ok: false, reason: 'none' });
  });

  it('asks the unchanged answers prompt for the key and each explained letter, from the question as it is now', () => {
    const { ws } = paper((q) => ({ ...q, blocks: q.blocks, options: q.options.map((o, i) => (i === 1 ? { ...o, text: bi('Street lighting (edited)', '') } : o)) }));
    const plan = planOf(ws);
    const request = buildRequest(plan.answers, plan.answers.chunks[0], null, presetFor('gemini'), new AbortController().signal);
    expect(request.feature).toBe('answers');
    const payload = payloadOf(request);
    expect(payload.questions).toHaveLength(1);
    expect(payload.questions[0].items).toEqual([{ key: 'a1', type: 'choice', options: ['A', 'B', 'C', 'D'], correct: 'B', write: ['A', 'B'] }]);
    const sent = JSON.stringify(payload.questions[0].text);
    expect(sent).toContain('Street lighting (edited)');
    // The old explanation is not sent: the new one is written from the question, not reworded.
    expect(sent).not.toContain('Old: lights are shared.');
    expect(sent).not.toContain('Teacher: rival.');
  });

  it('writes the paper’s languages and any language the old explanation has', () => {
    expect(planOf(paper().ws).answers.sides).toEqual(['en']);
    expect(planOf(paper().ws, { language: 'bilingual' }).answers.sides).toEqual(['en', 'zh']);
    const translated = paper((q) => ({ ...q, explanation: bi('Old: lights are shared.', '舊：路燈共用。') })).ws;
    expect(planOf(translated).answers.sides).toEqual(['en', 'zh']);
  });
});

describe('explanationChanges and applyExplanations', () => {
  it('offers each new text against its old one and writes only the explanation and rationales', async () => {
    const { ws, mcq } = paper();
    const before = mcq();
    const plan = planOf(ws);
    const { outcome } = await runOn(plan);
    const changes = explanationChanges(plan, outcome);
    expect(changes.map((c) => [c.text.kind, plain(c.text.before.en), plain(c.after.en)])).toEqual([
      ['explanation', 'Old: lights are shared.', 'Why B.'],
      ['rationale', 'Teacher: rival.', 'Why A.'],
    ]);

    const { worksheet, applied } = applyExplanations(ws, plan, changes);
    expect(applied).toBe(2);
    const after = worksheet.questions.find((q) => q.id === 'Q2') as McqQuestion;
    expect(plain(after.explanation!.en)).toBe('Why B.');
    expect(plain(after.options[0].rationale!.en)).toBe('Why A.');
    // The key's own rationale was empty: it stays empty (the explanation took "why B").
    expect(after.options[1].rationale).toBeUndefined();
    // Never the stem, the options' words or the key.
    expect(after.blocks).toBe(before.blocks);
    expect(after.answerIndex).toBe(before.answerIndex);
    expect(after.options.map((o) => o.text)).toEqual(before.options.map((o) => o.text));
    expect(worksheet.questions.find((q) => q.id === 'Q1')).toBe(ws.questions.find((q) => q.id === 'Q1'));
  });

  it('writes one text alone and leaves the other', async () => {
    const { ws } = paper();
    const plan = planOf(ws);
    const changes = explanationChanges(plan, (await runOn(plan)).outcome);
    const { worksheet } = applyExplanations(ws, plan, [changes[0]]);
    const after = worksheet.questions.find((q) => q.id === 'Q2') as McqQuestion;
    expect(plain(after.explanation!.en)).toBe('Why B.');
    expect(plain(after.options[0].rationale!.en)).toBe('Teacher: rival.');
    // The other card can still be accepted after the first.
    expect(changeIsOpen(worksheet, plan, changes[1])).toBe(true);
  });

  it('does not offer a text the AI wrote the same, or one it left out', async () => {
    const { ws } = paper((q) => ({ ...q, explanation: bi('Why B.', '') }));
    const plan = planOf(ws);
    expect(explanationChanges(plan, (await runOn(plan)).outcome).map((c) => c.text.kind)).toEqual(['rationale']);
    const missing = await runOn(plan, (item) => ({ ...item, rationales: item.rationales.filter((r) => r.option !== 'A') }));
    expect(explanationChanges(plan, missing.outcome)).toEqual([]);
  });

  it('puts a note naming an option on that option’s card', async () => {
    const plan = planOf(paper().ws, { language: 'bilingual' });
    const { outcome } = await runOn(plan, (item) => ({ ...item, rationales: item.rationales.map((r) => (r.option === 'A' ? { ...r, zh: '' } : r)) }));
    expect(explanationChanges(plan, outcome).map((c) => [c.text.kind, c.notes])).toEqual([
      ['explanation', []],
      ['rationale', ['Option A: no 中文']],
    ]);
  });

  it('refuses once the question or the old text changed since the AI read it', async () => {
    const { ws } = paper();
    const plan = planOf(ws);
    const changes = explanationChanges(plan, (await runOn(plan)).outcome);
    const edit = (fn: (q: McqQuestion) => McqQuestion): Worksheet => ({
      ...ws,
      questions: ws.questions.map((q) => (q.id === 'Q2' ? fn(q as McqQuestion) : q)),
    });
    const rekeyed = edit((q) => ({ ...q, answerIndex: 2 }));
    expect(applyExplanations(rekeyed, plan, changes)).toEqual({ worksheet: rekeyed, applied: 0 });
    const reworded = edit((q) => ({ ...q, options: q.options.map((o, i) => (i === 3 ? { ...o, text: bi('Diesel', '') } : o)) }));
    expect(applyExplanations(reworded, plan, changes).applied).toBe(0);
    const retyped = edit((q) => ({ ...q, explanation: bi('Teacher typed a new one.', '') }));
    const result = applyExplanations(retyped, plan, changes);
    // The explanation the teacher retyped is kept; option A's rationale still goes in.
    expect(result.applied).toBe(1);
    expect(plain((result.worksheet.questions[1] as McqQuestion).explanation!.en)).toBe('Teacher typed a new one.');
  });
});

/** Q2 as above, and Q3: a second MC keyed C, its explanation only (k-0907). */
function twoMcs(zh3 = false): Worksheet {
  const { ws } = paper();
  const q2 = ws.questions.find((q) => q.id === 'Q2') as McqQuestion;
  const q3: McqQuestion = {
    ...q2,
    id: 'Q3',
    options: q2.options.map((o, i) => ({ id: `P${i}`, text: bi(`Choice ${i}`, '') })),
    answerIndex: 2,
    explanation: bi('Old: three.', zh3 ? '舊：三。' : ''),
  };
  return { ...ws, questions: [...ws.questions, q3], flow: [...ws.flow, { type: 'question', id: 'Q3' }] };
}

describe('readRegenerateMany (k-0907: New explanation for several paper questions)', () => {
  const many = (ws: Worksheet, ids: string[], mode: { language: 'en' | 'zh' | 'bilingual' } = EN) => {
    const read = readRegenerateMany(ws, ids, mode);
    if (!read.ok) throw new Error(read.reason);
    return read;
  };

  it('reads every question as its own target, all in one request', () => {
    const ws = twoMcs();
    const { plans, answers } = many(ws, ['Q2', 'Q3']);
    expect(plans.map((p) => [p.questionId, p.key, p.texts.map((t) => t.kind)])).toEqual([
      ['Q2', 'a1', ['explanation', 'rationale']],
      ['Q3', 'a2', ['explanation']],
    ]);
    expect(answers.chunks).toEqual([{ id: 'c1', targetKeys: ['a1', 'a2'] }]);
    const payload = payloadOf(buildRequest(answers, answers.chunks[0], null, presetFor('gemini'), new AbortController().signal));
    expect(payload.questions.map((q) => q.items.map((i) => i.key))).toEqual([['a1'], ['a2']]);
  });

  it('one question is the same read as before', () => {
    const { ws } = paper();
    const { plans, answers } = many(ws, ['Q2']);
    expect(plans).toEqual([planOf(ws)]);
    expect(answers).toEqual(planOf(ws).answers);
  });

  it('says which question cannot be read, and why', () => {
    const ws = twoMcs();
    const unkeyed = { ...ws, questions: ws.questions.map((q) => (q.id === 'Q3' ? { ...(q as McqQuestion), answerIndex: -1 } : q)) };
    expect(readRegenerateMany(unkeyed, ['Q2', 'Q3'], EN)).toEqual({ ok: false, questionId: 'Q3', reason: 'noKey' });
    expect(readRegenerateMany(ws, ['Q1', 'Q2'], EN)).toEqual({ ok: false, questionId: 'Q1', reason: 'notChoice' });
    expect(readRegenerateMany(ws, [], EN)).toEqual({ ok: false, questionId: '', reason: 'notChoice' });
  });

  it('one run, one request; each question gets its own cards and is written alone', async () => {
    const ws = twoMcs();
    const { plans, answers } = many(ws, ['Q2', 'Q3']);
    const client = scriptedClient([(req) => cannedReply(req)]);
    const outcome = await runAnswers(answers, { client, preset: { ...presetFor('gemini'), concurrency: 4 }, model: 'fake', glossary: null }, new AbortController().signal);
    expect(client.requests).toHaveLength(1);
    const [two, three] = plans.map((p) => explanationChanges(p, outcome));
    expect(two.map((c) => plain(c.after.en))).toEqual(['Why B.', 'Why A.']);
    expect(three.map((c) => [c.text.kind, plain(c.after.en)])).toEqual([['explanation', 'Why C.']]);
    const { worksheet, applied } = applyExplanations(ws, plans[1], three);
    expect(applied).toBe(1);
    expect(plain((worksheet.questions.find((q) => q.id === 'Q3') as McqQuestion).explanation!.en)).toBe('Why C.');
    expect(worksheet.questions.find((q) => q.id === 'Q2')).toBe(ws.questions.find((q) => q.id === 'Q2'));
  });

  it('asks for a language one question has, but only that question gets it', async () => {
    const ws = twoMcs(true);
    const { plans, answers } = many(ws, ['Q2', 'Q3']);
    expect(answers.sides).toEqual(['en', 'zh']);
    expect(plans.map((p) => p.answers.sides)).toEqual([['en'], ['en', 'zh']]);
    const client = scriptedClient([(req) => cannedReply(req)]);
    const outcome = await runAnswers(answers, { client, preset: presetFor('gemini'), model: 'fake', glossary: null }, new AbortController().signal);
    const [two, three] = plans.map((p) => explanationChanges(p, outcome));
    // Q2 is English only: its new texts stay English only, as a run on Q2 alone writes them.
    expect(two.map((c) => plain(c.after.zh))).toEqual(['', '']);
    expect(plain(three[0].after.zh)).toBe('C的原因。');
  });
});
