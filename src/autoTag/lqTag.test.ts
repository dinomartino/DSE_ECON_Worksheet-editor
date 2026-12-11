import { describe, expect, it } from 'vitest';
import { presetFor } from '@/ai/providers';
import type { CompletionRequest } from '@/ai/types';
import { choiceQuestion, docWith, partedQuestion } from '@/library/testKit';
import { LQ_VIEW_SECTIONS } from '@/model/mcqView';
import { LQ_SCHEME } from '@/model/topicSchemes';
import { scriptedClient } from '@/translate/testKit';
import { lqHintOf } from './grounding';
import { topicCriteria, topicsOf } from './jev';
import { buildRequest, cleanSuggestion, knownCode, systemTag, topicList, type RawTag } from './prompt';
import { tagQuestionOf } from './questions';
import { chunkQuestions, runTagging } from './run';
import type { TagQuestion } from './types';

const preset = { ...presetFor('deepseek'), concurrency: 1 };
const signal = new AbortController().signal;

const lq = (n: number): TagQuestion => ({
  key: `q${n}`,
  rootId: `root-${n}`,
  format: 'structured question',
  entries: [{ role: 'stem', text: `Long question ${n} about a sales tax.` }],
  scheme: 'lq',
});
const mc = (n: number): TagQuestion => ({ key: `q${n}`, rootId: `root-${n}`, format: 'multiple-choice question', entries: [{ role: 'stem', text: `MC ${n}` }] });
const raw = (over: Partial<RawTag> = {}): RawTag => ({ key: 'q1', main: 'tax', also: '', pattern: '', conf: 'high', why: 'w', ...over });

describe('AI tagging of long questions over the LQ topics (k-0841)', () => {
  it('marks a long question for the LQ list, and leaves an MC question as before', () => {
    const q = partedQuestion([{}, {}]);
    const m = choiceQuestion('What is PED?');
    const doc = docWith([q, m]);
    expect(tagQuestionOf(doc, q.id, 'r1', 'q1')?.scheme).toBe('lq');
    expect(tagQuestionOf(doc, m.id, 'r2', 'q2')).not.toHaveProperty('scheme');
  });

  it('lists every LQ topic once under its section, the electives as one topic each', () => {
    const list = topicList('lq');
    for (const section of LQ_VIEW_SECTIONS) expect(list).toContain(`# ${section.code} ${section.en}`);
    const codes = list.split('\n').filter((line) => !line.startsWith('#')).map((line) => line.split('  ')[0]);
    expect(codes.sort()).toEqual(LQ_SCHEME.topics.map((t) => t.key).sort());
    expect(list).toMatch(/^government-intervention {2}Government Intervention: price ceilings/m);
    expect(list).toMatch(/^elective-1 {2}Elective 1: Monopoly pricing/m);
    // No MCQ-only key is offered.
    expect(list).not.toMatch(/^per-unit-tax {2}/m);
    expect(topicList()).toMatch(/^per-unit-tax {2}/m);
  });

  it('asks long questions in their own request, over the LQ list; an MC request is as before', () => {
    expect(chunkQuestions([mc(1), lq(2), mc(3), lq(4)]).map((chunk) => chunk.map((q) => q.key))).toEqual([['q1', 'q3'], ['q2', 'q4']]);
    const lqReq = buildRequest([lq(1)], 'en', preset, signal);
    expect(lqReq.system).toBe(systemTag('en', 'lq'));
    expect(lqReq.system).toContain('LONG questions');
    expect(lqReq.system).toContain(topicList('lq'));
    expect(buildRequest([mc(1)], 'en', preset, signal).system).toBe(systemTag('en'));
    expect(systemTag('en')).not.toContain('LONG questions');
  });

  it('reads LQ keys, an MCQ key from habit as the LQ topic that takes it in, and EDB codes', () => {
    expect(knownCode('tax', 'lq')).toBe('@lq:tax');
    expect(knownCode('@lq:Balance-Sheet', 'lq')).toBe('@lq:balance-sheet');
    expect(knownCode('per-unit-tax', 'lq')).toBe('@lq:government-intervention');
    expect(knownCode('C.intervention', 'lq')).toBe('@lq:government-intervention');
    // A code shared by two LQ topics reads as itself, still to pick (as in the MCQ list).
    expect(knownCode('I.fiscal', 'lq')).toBe('I.fiscal');
    expect(knownCode('scarcity', 'lq')).toBeUndefined();
    // The MCQ reading is unchanged.
    expect(knownCode('per-unit-tax')).toBe('@mcq:per-unit-tax');
  });

  it('keeps a main topic and at most one more', () => {
    expect(cleanSuggestion(raw({ also: 'elasticity, money' }), lq(1))!.topics).toEqual(['@lq:tax', '@lq:elasticity']);
    expect(cleanSuggestion(raw({ main: 'elasticity', also: 'tax, money' }), mc(1) as TagQuestion)!.topics).toEqual(['@mcq:elasticity', '@mcq:tax']);
  });

  it('runs a mixed set and files each in its own list', async () => {
    const reply = (req: CompletionRequest) => {
      const isLq = req.system.includes('LONG questions');
      const keys = (JSON.parse(req.turns[0].content) as { questions: Array<{ key: string }> }).questions.map((q) => q.key);
      return JSON.stringify({ items: keys.map((key) => ({ key, main: isLq ? 'tax' : 'elasticity', also: '', pattern: '', conf: 'high', why: 'w' })) });
    };
    const client = scriptedClient([reply]);
    const out = await runTagging([mc(1), lq(2)], { client, preset }, { whyLanguage: 'en', signal });
    expect(out.suggestions.map((s) => [s.rootId, s.topics])).toEqual([
      ['root-1', ['@mcq:elasticity']],
      ['root-2', ['@lq:tax']],
    ]);
  });

  it('on Jev, offers the LQ list and reads its answer as LQ topics', () => {
    expect(Object.keys(topicCriteria('lq')).sort()).toEqual(LQ_SCHEME.topics.map((t) => t.key).sort());
    const answer = { type: 'choice' as const, choice: 'tax', confidence: null, probabilities: { tax: 0.6, 'fiscal-monetary-policies': 0.3, money: 0.2 } };
    expect(topicsOf(answer, 'lq')).toEqual({ topics: ['@lq:tax', '@lq:fiscal-monetary-policies'], conf: 'medium' });
  });

  it('turns notes hints (MCQ topics) into LQ topics, dropping those with none', () => {
    expect(lqHintOf({ topics: ['per-unit-tax', 'scarcity', 'elasticity'], keyPoints: ['C.intervention'], mentor: '@mcq:per-unit-tax' })).toEqual({
      topics: ['government-intervention', 'elasticity'],
      keyPoints: ['C.intervention'],
      mentor: '@lq:government-intervention',
    });
    expect(lqHintOf({ topics: ['scarcity'], keyPoints: [], mentor: '@mcq:scarcity' })).toBeNull();
  });
});
