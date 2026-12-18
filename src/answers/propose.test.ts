import '@/registry';
import { describe, expect, it } from 'vitest';
import { presetFor } from '@/ai/providers';
import type { CompletionRequest } from '@/ai/types';
import { createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import { schemeMax } from '@/model/markScheme';
import { bi, plain } from '@/model/text';
import type { McqQuestion, StructuredQuestion, Worksheet } from '@/model/types';
import { withFlow } from '@/test/fixtures';
import { scriptedClient } from '@/translate/testKit';
import { applyAnswerWrites } from './apply';
import { ANSWER_CHAT_SCHEMA, SYSTEM_ANSWER_CHAT, type AnswerChatPayload } from './chatPrompt';
import { SYSTEM_ANSWERS } from './promptText';
import { answerWritesFit, previousOf, proposeAnswers, questionAnswerJob, questionLacksAnswer, readQuestionAnswer } from './propose';
import { answersPaper, cannedChatItems, chatPayloadOf, type ChatReplyItem } from './testKit';

/**
 * Write the answer (k-0971, u-sz5w): what one question lacks, proposed and never written over an
 * answer the teacher has. Write answers' engine and checks, the chat's request around it.
 */

const EN = { language: 'en' } as const;
const BI = { language: 'bilingual' } as const;
const preset = { ...presetFor('mentor')!, concurrency: 1 };
const signal = new AbortController().signal;
const chatPayload = (req: CompletionRequest): AnswerChatPayload => chatPayloadOf(req);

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

/** The chat's canned reply (`testKit.ts`), with `keyCheck` on an MC. */
const reply = (req: CompletionRequest, keyCheck = '', tweak: (item: ChatReplyItem) => ChatReplyItem = (i) => i) =>
  JSON.stringify({ items: cannedChatItems(chatPayload(req), (item) => tweak({ ...item, keyCheck: item.rationales.length ? keyCheck : '' })) });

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
  it("is Write answers' task (its first line, the mock's marker) with the chat's rules: request, mode, examples, previous, keyCheck, the scheme's layout", async () => {
    const { ws } = answersPaper();
    const client = scriptedClient([(req) => reply(req)]);
    const plan = readQuestionAnswer(ws, 'Q1', EN)!.plan;
    await proposeAnswers(plan, { client, preset, glossary: null }, { request: 'Mention the tax burden.', examples: [] }, signal);
    const req = client.requests[0];
    // The mock provider's marker (the first line) stays.
    expect(req.system.split('\n')[0]).toBe(SYSTEM_ANSWERS.split('\n')[0]);
    expect(req.system).toBe(SYSTEM_ANSWER_CHAT);
    expect(req.feature).toBe('answers');
    expect(req.schema).toBe(ANSWER_CHAT_SCHEMA);
    for (const field of ['"keyCheck"', '"change"', '"scheme"', '"routes"', '"take"', '"max"', '"each"', '"firstOnly"', '"alternatives"', '"heading"']) {
      expect(JSON.stringify(ANSWER_CHAT_SCHEMA)).toContain(field);
    }
    const payload = chatPayload(req);
    expect(payload.request).toBe('Mention the tax burden.');
    expect(payload.mode).toBe('write');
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
    // One point short, asked to fix it and still short.
    const short = (req: CompletionRequest) =>
      reply(req, '', (i) => ({ ...i, scheme: { routes: i.scheme.routes.map((r) => ({ groups: r.groups.map((g) => ({ ...g, points: g.points.slice(1) })) })) } }));
    const client = scriptedClient([short, short]);
    const plan = readQuestionAnswer(ws, 'Q1', EN)!.plan;
    const run = await proposeAnswers(plan, { client, preset, glossary: null }, { request: '', examples: [] }, signal);
    expect(client.requests).toHaveLength(2);
    expect(run.answers[0].notes).toEqual(["The marking scheme didn't add up (the marking scheme awards 3 marks, the part carries 4). Not offered"]);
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
    const items = chatPayload(client.requests[1]).questions[0].items as Array<{ key: string; previous?: { answerEn: string; scheme: unknown } }>;
    expect(items[0].previous).toMatchObject({
      answerEn: 'Answer (a)',
      scheme: { routes: [{ groups: [{ points: [{ en: 'Point 1', marks: 1 }, { en: 'Point 2', marks: 1 }, { en: 'Point 3', marks: 1 }, { en: 'Point 4', marks: 1 }] }] }] },
    });
    expect(chatPayload(client.requests[1]).request).toBe('Shorter, please.');
  });
});

/** Q5 of the review export (k-0971 follow-up, u-ud5k), as Write the answer left it: flat schemes. */
function exportPaper(display?: 'paragraph'): Worksheet {
  const flat = (id: string, points: Array<[string, number]>) => ({
    ...(display ? { display } : {}),
    routes: [{ id: `r${id}`, groups: [{ id: `g${id}`, points: points.map(([text, marks], i) => ({ id: `${id}${i}`, text: bi(text, ''), marks })) }] }],
  });
  const q5: StructuredQuestion = {
    ...createStructuredQuestion(),
    id: 'Q5',
    blocks: [createParagraphBlock(bi('Mr. Lee and his business partner jointly operate a specialty coffee shop in Hong Kong in the form of a private limited company.', ''))],
    parts: [
      { ...createPart(), id: 'PA', blocks: [createParagraphBlock(bi("Define 'legal entity'.", ''))], marks: 2, answer: bi('A legal entity has a legal status separate from its owners.', ''), scheme: flat('a', [['Separate legal status', 1], ['Can sue and be sued', 1]]) },
      {
        ...createPart(), id: 'PB', marks: 4,
        blocks: [createParagraphBlock(bi('Give ONE advantage and ONE disadvantage of setting up a private limited company instead of a partnership.', ''))],
        answer: bi('Advantage: limited liability. Disadvantage: setup procedures are more complicated.', ''),
        scheme: flat('b', [['Advantage: limited liability', 2], ['Disadvantage: setup procedures are more complicated', 2]]),
      },
    ],
  };
  const ws = withFlow(createWorksheet(), [q5]);
  ws.id = 'WS';
  return ws;
}

const EXPORT_REQUEST =
  'Modify the answer of Part B. The explanation for limited liability should be the loss of the owner is confined to the amount of their initial investment in the company. And make the answer to be given a pawn. Yeah, with several different options, maximum at 2 marks for each. Yeah, so you should also give more possible answer to that.';

const pt = (en: string, marks: number) => ({ en, zh: '', marks, alternatives: [] });
const ADVANTAGE_PROSE = 'One advantage is limited liability: the owners\u2019 loss is confined to the amount they invested in the company.\nOne disadvantage is that setting up a private limited company involves more complicated procedures and higher costs.';
/** What the user asked for: Advantage (any ONE, max 2) of three, Disadvantage (any ONE, max 2) of two; the answer in prose. */
const grouped = (item: ChatReplyItem): ChatReplyItem =>
  item.key !== 'a2'
    ? { ...item, change: false, answerEn: '', scheme: { routes: [] } }
    : {
        ...item,
        answerEn: ADVANTAGE_PROSE,
        scheme: {
          routes: [{
            groups: [
              { heading: { en: 'Advantage:', zh: '' }, each: 0, take: 1, firstOnly: false, max: 2, points: [pt("Limited liability: the owners' loss is confined to their investment", 2), pt('Easier to raise capital from more shareholders', 2), pt('Continuity of existence', 2)] },
              { heading: { en: 'Disadvantage:', zh: '' }, each: 0, take: 1, firstOnly: false, max: 2, points: [pt('More complicated and costly to set up', 2), pt('Accounts must be audited and published', 2)] },
            ],
          }],
        },
      };

describe('changing an answer and its scheme\'s layout (u-ud5k)', () => {
  it('the review export\'s Q5 (b): Advantage and Disadvantage groups, any ONE, max 2 each; the answer in prose; (a) left as it is', async () => {
    const ws = exportPaper();
    const read = readQuestionAnswer(ws, 'Q5', EN, 'change')!;
    expect([...read.plan.targets.values()].map((t) => [t.leaf.label, t.needs])).toEqual([
      ['(a)', { shape: 'written', answer: true, scheme: true }],
      ['(b)', { shape: 'written', answer: true, scheme: true }],
    ]);
    const client = scriptedClient([(req) => reply(req, '', grouped)]);
    const run = await proposeAnswers(read.plan, { client, preset, glossary: null }, { request: EXPORT_REQUEST, mode: 'change', examples: [] }, signal);
    // What each part has now goes with the request.
    const payload = chatPayload(client.requests[0]);
    expect(payload.mode).toBe('change');
    const items = payload.questions[0].items as Array<{ key: string; current?: { answerEn: string; scheme: { routes: Array<{ groups: unknown[] }> } } }>;
    expect(items[1].current).toMatchObject({ answerEn: 'Advantage: limited liability. Disadvantage: setup procedures are more complicated.', scheme: { routes: [{ groups: [{ points: [{ en: 'Advantage: limited liability', marks: 2 }, { en: 'Disadvantage: setup procedures are more complicated', marks: 2 }] }] }] } });
    expect(client.requests).toHaveLength(1);

    // Only (b) changed; the card has its before and after.
    expect(run.answers.map((a) => [a.label, a.status])).toEqual([['(b)', 'ok']]);
    const [b] = run.answers;
    const fill = b.fill!;
    expect(fill.shape === 'written' && fill.replace).toBe(true);
    const scheme = fill.shape === 'written' ? fill.scheme! : undefined!;
    expect(scheme.routes[0].groups.map((g) => [plain(g.heading!.en), g.take, g.max, g.points.length])).toEqual([
      ['Advantage:', 1, 2, 3],
      ['Disadvantage:', 1, 2, 2],
    ]);
    expect(schemeMax(scheme)).toBe(4);
    expect(plain(b.before!.answer!.en)).toBe('Advantage: limited liability. Disadvantage: setup procedures are more complicated.');
    expect(b.before!.scheme!.routes[0].groups[0].points).toHaveLength(2);

    // Accept replaces (b) only; one Undo is the store's (the worksheet before stays as it was).
    expect(answerWritesFit(ws, 'WS', run.writes)).toBe(true);
    const { worksheet } = applyAnswerWrites(ws, run.writes);
    const [pa, pb] = (worksheet.questions[0] as StructuredQuestion).parts;
    expect(pa).toBe((ws.questions[0] as StructuredQuestion).parts[0]);
    expect(plain(pb.answer!.en)).toBe(ADVANTAGE_PROSE);
    expect(pb.scheme!.routes[0].groups).toHaveLength(2);
    expect(plain((ws.questions[0] as StructuredQuestion).parts[1].answer!.en)).toContain('Advantage: limited liability.');
  });

  it('a part edited after the card: the change no longer fits and the teacher\'s words stay', async () => {
    const ws = exportPaper();
    const client = scriptedClient([(req) => reply(req, '', grouped)]);
    const run = await proposeAnswers(readQuestionAnswer(ws, 'Q5', EN, 'change')!.plan, { client, preset, glossary: null }, { request: EXPORT_REQUEST, mode: 'change', examples: [] }, signal);
    const edited: Worksheet = { ...ws, questions: ws.questions.map((q) => ({ ...(q as StructuredQuestion), parts: (q as StructuredQuestion).parts.map((p) => (p.id === 'PB' ? { ...p, answer: bi('Typed by the teacher.', '') } : p)) })) };
    expect(answerWritesFit(edited, 'WS', run.writes)).toBe(false);
    expect(plain((applyAnswerWrites(edited, run.writes).worksheet.questions[0] as StructuredQuestion).parts[1].answer!.en)).toBe('Typed by the teacher.');
  });

  it('a scheme printed as a paragraph keeps printing so', async () => {
    const ws = exportPaper('paragraph');
    const client = scriptedClient([(req) => reply(req, '', grouped)]);
    const run = await proposeAnswers(readQuestionAnswer(ws, 'Q5', EN, 'change')!.plan, { client, preset, glossary: null }, { request: EXPORT_REQUEST, mode: 'change', examples: [] }, signal);
    const part = (applyAnswerWrites(ws, run.writes).worksheet.questions[0] as StructuredQuestion).parts[1];
    expect(part.scheme!.display).toBe('paragraph');
    expect(part.scheme!.routes[0].groups).toHaveLength(2);
  });

  it('what does not add up goes back once with what is wrong; fixed, it is offered', async () => {
    const ws = exportPaper();
    // First: max 3 on Advantage (its best point earns 2) and the options listed in the answer.
    const wrong = (item: ChatReplyItem): ChatReplyItem => {
      const good = grouped(item);
      if (item.key !== 'a2') return good;
      const [adv, dis] = good.scheme.routes[0].groups;
      return { ...good, answerEn: 'Advantage (any ONE, max. 2 marks):\n- Limited liability\n- Continuity', scheme: { routes: [{ groups: [{ ...adv, max: 3 }, dis] }] } };
    };
    const client = scriptedClient([(req) => reply(req, '', wrong), (req) => reply(req, '', grouped)]);
    const run = await proposeAnswers(readQuestionAnswer(ws, 'Q5', EN, 'change')!.plan, { client, preset, glossary: null }, { request: EXPORT_REQUEST, mode: 'change', examples: [] }, signal);
    expect(client.requests).toHaveLength(2);
    const fix = client.requests[1].turns;
    expect(fix.map((t) => t.role)).toEqual(['user', 'assistant', 'user']);
    expect(fix[1].content).toContain('"max":3');
    expect(fix[2].content).toContain('Question 1 (b) group 1: max 3 is more than its points can earn (2)');
    expect(fix[2].content).toContain('Question 1 (b): the model answer has marking notation in it');
    expect(run.answers.map((a) => [a.label, a.status, a.notes])).toEqual([['(b)', 'ok', []]]);
  });

  it('still wrong after the fix: a change is not offered; an answer still in notation is flagged', async () => {
    const ws = exportPaper();
    const overMax = (item: ChatReplyItem): ChatReplyItem => {
      const good = grouped(item);
      return item.key !== 'a2' ? good : { ...good, scheme: { routes: [{ groups: good.scheme.routes[0].groups.map((g) => ({ ...g, max: 3 })) }] } };
    };
    const first = scriptedClient([(req) => reply(req, '', overMax), (req) => reply(req, '', overMax)]);
    const plan = readQuestionAnswer(ws, 'Q5', EN, 'change')!.plan;
    const run = await proposeAnswers(plan, { client: first, preset, glossary: null }, { request: EXPORT_REQUEST, mode: 'change', examples: [] }, signal);
    expect(run.answers.map((a) => a.status)).toEqual(['failed']);
    expect(run.answers[0].notes[0]).toMatch(/^The marking scheme didn't add up \(.*max 3 is more than its points can earn \(2\).*\)\. Not offered$/);
    expect(run.writes).toEqual([]);

    const listed = (item: ChatReplyItem): ChatReplyItem => (item.key !== 'a2' ? grouped(item) : { ...grouped(item), answerEn: 'Any ONE advantage: limited liability.' });
    const second = scriptedClient([(req) => reply(req, '', listed), (req) => reply(req, '', listed)]);
    const flagged = await proposeAnswers(plan, { client: second, preset, glossary: null }, { request: EXPORT_REQUEST, mode: 'change', examples: [] }, signal);
    expect(flagged.answers.map((a) => [a.status, a.notes])).toEqual([['look', ['The model answer has marking notation in it: check it']]]);
  });

  it('nothing to change: the reply says so and nothing is offered', async () => {
    const ws = exportPaper();
    const client = scriptedClient([(req) => reply(req, '', (i) => ({ ...i, change: false }))]);
    const run = await proposeAnswers(readQuestionAnswer(ws, 'Q5', EN, 'change')!.plan, { client, preset, glossary: null }, { request: 'Is (a) fine?', mode: 'change', examples: [] }, signal);
    expect(run).toMatchObject({ answers: [], writes: [], unchanged: true });
  });

  it('a change that returns the same words is no change', async () => {
    const ws = exportPaper();
    const same = (item: ChatReplyItem): ChatReplyItem => {
      return item.key === 'a1'
        ? { ...item, answerEn: 'A legal entity has a legal status separate from its owners.', scheme: { routes: [{ groups: [{ heading: { en: '', zh: '' }, each: 0, take: 0, firstOnly: false, max: 0, points: [pt('Separate legal status', 1), pt('Can sue and be sued', 1)] }] }] } }
        : { ...item, change: false };
    };
    const client = scriptedClient([(req) => reply(req, '', same)]);
    const run = await proposeAnswers(readQuestionAnswer(ws, 'Q5', EN, 'change')!.plan, { client, preset, glossary: null }, { request: 'Check (a).', mode: 'change', examples: [] }, signal);
    expect(run).toMatchObject({ answers: [], unchanged: true });
  });

  it('a part whose scheme has levels, EC or a point\'s figures is never sent to change', () => {
    const ws = exportPaper();
    const q = ws.questions[0] as StructuredQuestion;
    q.parts[1].scheme = { ...q.parts[1].scheme!, levels: [{ id: 'L1', min: 1, max: 2, descriptor: bi('Some', '') }] };
    const read = readQuestionAnswer(ws, 'Q5', EN, 'change')!;
    expect([...read.plan.targets.values()].map((t) => t.leaf.label)).toEqual(['(a)']);
    expect(read.locked).toEqual(['(b)']);
    expect(read.kept).toEqual(['(b)']);
    expect(read.answered).toBe(2);
  });

  it('Write the answer\'s scheme can be grouped too, and must add up the same', async () => {
    const { ws } = answersPaper();
    const groupedA = (item: ChatReplyItem): ChatReplyItem =>
      item.key !== 'a1'
        ? item
        : { ...item, scheme: { routes: [{ groups: [{ heading: { en: 'Possible reasons:', zh: '' }, each: 2, take: 2, firstOnly: true, max: 0, points: [pt('Cost-push', 0), pt('Demand-pull', 0), pt('Imported inflation', 0)] }] }] } };
    const client = scriptedClient([(req) => reply(req, '', groupedA)]);
    const run = await proposeAnswers(readQuestionAnswer(ws, 'Q1', EN)!.plan, { client, preset, glossary: null }, { request: '', examples: [] }, signal);
    const fill = run.answers[0].fill!;
    expect(fill.shape === 'written' && fill.replace).toBeUndefined();
    expect(fill.shape === 'written' && fill.scheme!.routes[0].groups[0]).toMatchObject({ each: 2, take: 2, firstOnly: true });
    expect(fill.shape === 'written' && schemeMax(fill.scheme!)).toBe(4);
    expect(run.answers[0].before).toBeUndefined();
  });
});
