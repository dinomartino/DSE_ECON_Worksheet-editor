import '@/registry';
import { describe, expect, it } from 'vitest';
import { presetFor } from '@/ai/providers';
import type { CompletionRequest } from '@/ai/types';
import { createStructuredQuestion } from '@/model/factories';
import { schemeMax } from '@/model/markScheme';
import { bi, plain } from '@/model/text';
import type { McqQuestion, StructuredQuestion, Worksheet } from '@/model/types';
import { scriptedClient } from '@/translate/testKit';
import { applyAnswerWrites } from './apply';
import { ANSWER_CHAT_SCHEMA, SYSTEM_ANSWER_CHAT, type AnswerChatPayload } from './chatPrompt';
import { SYSTEM_ANSWERS } from './promptText';
import { answerWritesFit, previousOf, proposeAnswers, questionAnswerJob, questionLacksAnswer, readQuestionAnswer } from './propose';
import { answersPaper, cannedItems, payloadOf } from './testKit';

/**
 * Write the answer (k-0971, u-sz5w): what one question lacks, proposed and never written over an
 * answer the teacher has. Write answers' engine and checks, the chat's request around it.
 */

const EN = { language: 'en' } as const;
const BI = { language: 'bilingual' } as const;
const preset = { ...presetFor('mentor')!, concurrency: 1 };
const signal = new AbortController().signal;
const chatPayload = (req: CompletionRequest) => payloadOf(req) as AnswerChatPayload;

function withExplanation(ws: Worksheet, explanation?: string, rationale?: string): Worksheet {
  return {
    ...ws,
    questions: ws.questions.map((q) => {
      if (q.id !== 'Q2') return q;
      const mc = q as McqQuestion;
      return {
        ...mc,
        options: mc.options.map((o) => ({ ...o, rationale: o.id === 'O0' && rationale ? bi(rationale, '') : undefined })),
        ...(explanation ? { explanation: bi(explanation, '') } : {}),
      };
    }),
  };
}

/** Write answers' canned reply, with the chat's `keyCheck`. */
const reply = (req: CompletionRequest, keyCheck = '') =>
  JSON.stringify({ items: cannedItems(payloadOf(req)).map((item) => ({ ...item, keyCheck: item.rationales.length ? keyCheck : '' })) });

describe('what a question lacks', () => {
  it('a long question: each part with no answer, a part with marks and no scheme; a part with both is kept', () => {
    const { ws, structured } = answersPaper();
    structured.parts[0].answer = bi('Mine.', '');
    structured.parts[0].scheme = { routes: [{ id: 'r', groups: [{ id: 'g', points: [{ id: 'p', text: bi('Mine', ''), marks: 4 }] }] }] };
    const read = readQuestionAnswer(ws, 'Q1', EN)!;
    expect([...read.plan.targets.values()].map((t) => [t.where, t.needs])).toEqual([
      ['Question 1 (b)(i)', { shape: 'written', answer: true, scheme: true }],
      // The teacher's answer stays; only its marking points are written, to match it.
      ['Question 1 (b)(ii)', { shape: 'written', answer: false, scheme: true }],
    ]);
    expect(read.kept).toEqual(['(a)']);
  });

  it('an MC: its Explanation when neither it nor any option is explained; never the key', () => {
    const { ws } = answersPaper();
    const bare = withExplanation(ws);
    const read = readQuestionAnswer(bare, 'Q2', EN)!;
    expect([...read.plan.targets.values()].map((t) => t.needs)).toEqual([{ shape: 'choice', options: ['O1'] }]);
    expect(questionLacksAnswer(withExplanation(ws, 'Street lighting is non-rival.'), 'Q2', EN)).toBe(false);
    // An option explained by the teacher (Write answers' per-option reasons) is an answer too.
    expect(questionLacksAnswer(withExplanation(ws, undefined, 'Rival.'), 'Q2', EN)).toBe(false);
  });

  it('a question with every answer, a blank part or no words lacks nothing', () => {
    const empty: StructuredQuestion = { ...createStructuredQuestion(), id: 'Q9' };
    const { ws } = answersPaper();
    const paper = { ...ws, questions: [...ws.questions, empty] };
    expect(questionLacksAnswer(paper, 'Q9', EN)).toBe(false);
    expect(questionAnswerJob(paper, 'Q9', EN, true)).toBeNull();
    expect(questionAnswerJob(paper, 'Q1', EN, true)!.feature).toBe('answers');
  });
});

describe('the request', () => {
  it("is Write answers' words with the chat's rules: request, examples, previous, keyCheck", async () => {
    const { ws } = answersPaper();
    const client = scriptedClient([(req) => reply(req)]);
    const plan = readQuestionAnswer(ws, 'Q1', EN)!.plan;
    await proposeAnswers(plan, { client, preset, glossary: null }, { request: 'Mention the tax burden.', examples: [] }, signal);
    const req = client.requests[0];
    // The mock provider's marker (the first line) and every rule of Write answers stay.
    expect(req.system.startsWith(SYSTEM_ANSWERS)).toBe(true);
    expect(req.system).toBe(SYSTEM_ANSWER_CHAT);
    expect(req.feature).toBe('answers');
    expect(req.schema).toBe(ANSWER_CHAT_SCHEMA);
    expect(JSON.stringify(ANSWER_CHAT_SCHEMA)).toContain('"keyCheck"');
    const payload = chatPayload(req);
    expect(payload.request).toBe('Mention the tax burden.');
    expect(payload.examples).toBeUndefined();
    expect(payload.questions[0].items.map((i) => i.key)).toEqual(['a1', 'a2', 'a3']);
  });
});

describe('the proposal', () => {
  it('a long question: model answers and marking points that add up to each part\'s marks; nothing written by the run', async () => {
    const { ws } = answersPaper(true);
    const client = scriptedClient([(req) => reply(req)]);
    const plan = readQuestionAnswer(ws, 'Q1', BI)!.plan;
    const run = await proposeAnswers(plan, { client, preset, glossary: null }, { request: '', examples: [] }, signal);
    expect(run.answers.map((a) => [a.label, a.status, a.marks])).toEqual([
      ['(a)', 'ok', 4],
      ['(b)(i)', 'ok', 2],
      ['(b)(ii)', 'ok', 3],
    ]);
    const first = run.answers[0].fill!;
    expect(first.shape === 'written' && plain(first.answer!.zh)).toBe('答案(a)');
    expect(first.shape === 'written' && schemeMax(first.scheme!)).toBe(4);
    // (b)(ii) has the teacher's answer: only its scheme comes back.
    const third = run.answers[2].fill!;
    expect(third.shape === 'written' && third.answer).toBeUndefined();
    expect(run.writes).toHaveLength(3);
    expect(answerWritesFit(ws, 'WS', run.writes)).toBe(true);
  });

  it('a scheme that does not add up is not offered, and says why', async () => {
    const { ws } = answersPaper();
    const client = scriptedClient([(req) => JSON.stringify({ items: cannedItems(payloadOf(req), (i) => ({ ...i, points: i.points.slice(1) })).map((i) => ({ ...i, keyCheck: '' })) })]);
    const plan = readQuestionAnswer(ws, 'Q1', EN)!.plan;
    const run = await proposeAnswers(plan, { client, preset, glossary: null }, { request: '', examples: [] }, signal);
    expect(run.answers[0].notes).toEqual(["Mark scheme didn't add up to 4 marks. Not inserted"]);
    expect(run.answers[0].fill?.shape === 'written' && run.answers[0].fill.scheme).toBeUndefined();
  });

  it("an MC: the key's reason is its Explanation, the options' own reasons untouched; another key read is flagged, never moved", async () => {
    const { ws } = answersPaper();
    const bare = withExplanation(ws);
    const client = scriptedClient([(req) => reply(req, 'C')]);
    const plan = readQuestionAnswer(bare, 'Q2', EN)!.plan;
    const run = await proposeAnswers(plan, { client, preset, glossary: null }, { request: '', examples: [] }, signal);
    expect(run.answers[0].fill).toEqual({ shape: 'choice', rationales: {}, explanation: { en: [{ text: 'Why B.' }], zh: [] } });
    expect(run.keyCheck).toEqual({ key: 'B', ai: 'C' });
    const { worksheet } = applyAnswerWrites(bare, run.writes);
    const mc = worksheet.questions.find((q) => q.id === 'Q2') as McqQuestion;
    expect(plain(mc.explanation!.en)).toBe('Why B.');
    expect(mc.answerIndex).toBe(1);
    expect(mc.options.every((o) => !o.rationale)).toBe(true);
  });

  it('the AI agreeing with the key flags nothing', async () => {
    const { ws } = answersPaper();
    const client = scriptedClient([(req) => reply(req, 'B')]);
    const run = await proposeAnswers(readQuestionAnswer(withExplanation(ws), 'Q2', EN)!.plan, { client, preset, glossary: null }, { request: '', examples: [] }, signal);
    expect(run.keyCheck).toBeUndefined();
  });
});

describe('never over an answer the teacher has', () => {
  it('a part answered after the proposal: the proposal no longer fits, and its write leaves the teacher\'s words', async () => {
    const { ws } = answersPaper();
    const client = scriptedClient([(req) => reply(req)]);
    const run = await proposeAnswers(readQuestionAnswer(ws, 'Q1', EN)!.plan, { client, preset, glossary: null }, { request: '', examples: [] }, signal);
    const edited: Worksheet = {
      ...ws,
      questions: ws.questions.map((q) => (q.id === 'Q1' ? { ...(q as StructuredQuestion), parts: (q as StructuredQuestion).parts.map((p, i) => (i === 0 ? { ...p, answer: bi('Typed by the teacher.', '') } : p)) } : q)),
    };
    expect(answerWritesFit(edited, 'WS', run.writes)).toBe(false);
    const { worksheet, report } = applyAnswerWrites(edited, run.writes);
    expect(report.skipped.map((s) => s.reason)).toEqual(['changed']);
    expect(plain((worksheet.questions[0] as StructuredQuestion).parts[0].answer!.en)).toBe('Typed by the teacher.');
    // Another paper open: nothing fits.
    expect(answerWritesFit({ ...ws, id: 'OTHER' }, 'WS', run.writes)).toBe(false);
  });
});

describe('a follow-up', () => {
  it('sends what the card said as "previous" with the new words', async () => {
    const { ws } = answersPaper();
    const client = scriptedClient([(req) => reply(req), (req) => reply(req)]);
    const plan = readQuestionAnswer(ws, 'Q1', EN)!.plan;
    const deps = { client, preset, glossary: null };
    const first = await proposeAnswers(plan, deps, { request: '', examples: [] }, signal);
    const previous = previousOf(plan, first.answers);
    await proposeAnswers(plan, deps, { request: 'Shorter, please.', examples: [], previous }, signal);
    const items = chatPayload(client.requests[1]).questions[0].items as Array<{ key: string; previous?: { answerEn: string; points: unknown[] } }>;
    expect(items[0].previous).toMatchObject({ answerEn: 'Answer (a)', points: [{ en: 'Point 1', marks: 1 }, { en: 'Point 2', marks: 1 }, { en: 'Point 3', marks: 1 }, { en: 'Point 4', marks: 1 }] });
    expect(chatPayload(client.requests[1]).request).toBe('Shorter, please.');
  });
});
