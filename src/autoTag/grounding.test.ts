import { describe, expect, it } from 'vitest';
import { presetFor } from '@/ai/providers';
import type { CompletionRequest, GroundRequest } from '@/ai/types';
import { scriptedClient } from '@/translate/testKit';
import { tagHintOf, withTagHints } from './grounding';
import { buildDecide, JEV_HINT } from './jev';
import { buildRequest, systemTag, TAG_HINT_RULE } from './prompt';
import { runTagging } from './run';
import type { TagQuestion } from './types';

/** k-0806: Mentor's `/ai/ground` labels as hints for ✦ Tag topics, and Mentor's pick beside the AI's. */

const preset = { ...presetFor('deepseek'), concurrency: 1 };
const question = (n: number): TagQuestion => ({ key: `q${n}`, rootId: `root-${n}`, format: 'multiple-choice question', entries: [{ role: 'stem', text: `Question ${n} about price elasticity.` }] });
const payloadOf = (req: CompletionRequest) => JSON.parse(req.turns[req.turns.length - 1].content) as { questions: Array<{ key: string; hints?: unknown }> };
const labels = (key: string, votes = 6) => ({
  key,
  keyPoints: [{ code: 'C.ped', score: 0.8, notRequired: [] }, { code: 'X.nothing', score: 0.4, notRequired: [] }],
  mcqTopics: [{ topic: 'Unknown topic', votes: 7, score: 0.9 }, { topic: 'Elasticity', votes, score: 0.8 }, { topic: '配額', votes: 1, score: 0.5 }],
});

describe('tagHintOf', () => {
  it("names topics as LIST does (English or Chinese name), by votes; real key points only; Mentor's pick when enough past papers agree", () => {
    expect(tagHintOf(labels('q1'))).toEqual({ topics: ['elasticity', 'quota'], keyPoints: ['C.ped'], mentor: '@mcq:elasticity' });
    expect(tagHintOf(labels('q1', 1))?.mentor).toBeUndefined();
    expect(tagHintOf({ key: 'q1', keyPoints: [], mcqTopics: [{ topic: 'nope', votes: 8, score: 1 }] })).toBeNull();
  });
});

describe('the requests', () => {
  it('without a hint: the prompt and the Jev questions exactly as before', () => {
    const signal = new AbortController().signal;
    const req = buildRequest([question(1)], 'en', preset, signal);
    expect(req.system).toBe(systemTag('en'));
    expect(payloadOf(req).questions[0]).not.toHaveProperty('hints');
    const decide = buildDecide([question(1)], signal);
    expect(JSON.stringify(decide)).not.toContain('hint');
  });

  it('with a hint: it rides on its question, and one rule explains it', () => {
    const signal = new AbortController().signal;
    const hinted = { ...question(1), hint: { topics: ['elasticity'], keyPoints: ['C.ped'], mentor: '@mcq:elasticity' } };
    const req = buildRequest([hinted, question(2)], 'en', preset, signal);
    expect(req.system).toBe(`${systemTag('en')}\n\n${TAG_HINT_RULE}`);
    expect(payloadOf(req).questions.map((q) => q.hints)).toEqual([{ likelyTopics: ['elasticity'], keyPoints: ['C.ped'] }, undefined]);
    const decide = buildDecide([hinted, question(2)], signal);
    expect((decide.state as { questions: Record<string, { hints?: unknown }> }).questions.q1.hints).toEqual({ likelyTopics: ['elasticity'], keyPoints: ['C.ped'] });
    expect((decide.questions.q1.instructions as { hint?: string }).hint).toBe(JEV_HINT);
    expect(decide.questions.q2.instructions).not.toHaveProperty('hint');
  });
});

describe('runTagging with ground()', () => {
  const answerAll = (req: CompletionRequest) => JSON.stringify({ items: payloadOf(req).questions.map((q) => ({ key: q.key, main: 'quota', also: '', pattern: '', conf: 'high', why: 'x' })) });

  it("asks Mentor per chunk (ten at most), sends the hints, and keeps Mentor's pick beside the AI's", async () => {
    const client = scriptedClient([answerAll]);
    const asked: number[] = [];
    Object.assign(client, {
      ground: async (r: GroundRequest) => {
        asked.push(r.items.length);
        return r.items.map((i) => labels(i.key));
      },
    });
    const questions = Array.from({ length: 12 }, (_, i) => question(i + 1));
    const outcome = await runTagging(questions, { client, preset }, { whyLanguage: 'en', signal: new AbortController().signal });
    expect(asked).toEqual([10, 2]);
    expect(payloadOf(client.requests[0]).questions[0].hints).toEqual({ likelyTopics: ['elasticity', 'quota'], keyPoints: ['C.ped'] });
    expect(outcome.suggestions).toHaveLength(12);
    expect(outcome.suggestions[0]).toMatchObject({ topics: ['@mcq:quota'], mentor: '@mcq:elasticity' });
  });

  it('refused (null) or no ground(): the requests and suggestions exactly as before', async () => {
    const plain = scriptedClient([answerAll]);
    const before = await runTagging([question(1)], { client: plain, preset }, { whyLanguage: 'en', signal: new AbortController().signal });
    const refused = scriptedClient([answerAll]);
    Object.assign(refused, { ground: async () => null });
    const after = await runTagging([question(1)], { client: refused, preset }, { whyLanguage: 'en', signal: new AbortController().signal });
    // Each run has its own AbortSignal; everything else in the two requests is the same.
    expect(refused.requests[0]).toEqual({ ...plain.requests[0], signal: expect.any(AbortSignal) });
    expect(after.suggestions).toEqual(before.suggestions);
    expect(after.suggestions[0]).not.toHaveProperty('mentor');
  });

  it('withTagHints leaves the chunk itself when there is nothing to add', async () => {
    const chunk = [question(1)];
    expect(await withTagHints({}, chunk, new AbortController().signal)).toBe(chunk);
    expect(await withTagHints({ ground: async () => [] }, chunk, new AbortController().signal)).toBe(chunk);
  });
});
