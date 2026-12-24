import { describe, expect, it } from 'vitest';
import { presetFor } from '@/ai/providers';
import { LQ_TOPIC_ROWS } from '@/model/lqTopics';
import { scriptedClient } from '@/translate/testKit';
import {
  buildTopicPickRequest,
  LQ_TOPIC_KEYS,
  parseTopicPicks,
  pickLqTopic,
  TOPIC_PICK_TASK_MARKER,
  topicKeyPoints,
  topicName,
  topicOfBankId,
  topicOfCode,
  topicOfTags,
  sureTopicOfTags,
  topicsOfKeyPoints,
  topicTags,
} from './topic';

/** Our own LQ topics in Draft an LQ (k-0840, u-xzly): the pick, its list, and what a draft keeps of it. */

const signal = new AbortController().signal;
const reply = (picks: unknown) => JSON.stringify({ picks });

describe('LQ topic pick (k-0840)', () => {
  it('the request carries our whole LQ topic list, nothing else to pick from, as studio.pick', () => {
    const req = buildTopicPickRequest({ text: 'A question on unit tax on cigarettes' }, presetFor('gemini'), signal);
    expect(req.system.startsWith(TOPIC_PICK_TASK_MARKER)).toBe(true);
    expect(req.feature).toBe('studio.pick');
    const payload = JSON.parse(req.turns[0].content);
    expect(payload.request).toBe('A question on unit tax on cigarettes');
    expect(payload.topics.map((t: { topic: string }) => t.topic)).toEqual(LQ_TOPIC_ROWS.map((row) => row.key));
    expect(payload.topics.find((t: { topic: string }) => t.topic === 'elasticity')).toEqual({
      topic: 'elasticity',
      en: 'Elasticity',
      zh: '彈性',
      syllabus: ['C.ped Price elasticity of demand', 'C.pes Price elasticity of supply'],
    });
    // A whole syllabus topic is named too ('G' for ADAS), never left as a bare letter.
    expect(payload.topics.find((t: { topic: string }) => t.topic === 'adas').syllabus[0]).toMatch(/^G \S/);
    expect(req.system).toContain('If the request names one of the topics (in English or Chinese), pick that one.');
    expect(payload).not.toHaveProperty('likelyTopics');
    expect(req.system).not.toContain('likelyTopics');
  });

  it('hints are our topics only, at most three, with their rule', () => {
    const req = buildTopicPickRequest({ text: 'x', hints: ['@lq:tax', '@lq:made-up', 'C.ped', '@lq:money', '@lq:equity', '@lq:efficiency'] }, presetFor('openai'), signal);
    expect(JSON.parse(req.turns[0].content).likelyTopics).toEqual(['tax', 'money', 'equity']);
    expect(req.system).toContain('"likelyTopics", when given');
  });

  it('the teacher\'s references go with their words, their topic when it is certain, and the rule that their topic stands (u-e05m)', async () => {
    const references = [{ topic: '@lq:law-of-diminishing-marginal-returns', text: { en: 'A table of the average output of labour. State the law.' } }, { text: { zh: '沒有課題的題目' } }, { text: {} }];
    const req = buildTopicPickRequest({ text: 'New long question. Yeah, but change the number.', references }, presetFor('gemini'), signal);
    const payload = JSON.parse(req.turns[0].content);
    expect(payload.request).toBe('New long question. Yeah, but change the number.');
    expect(payload.references).toEqual([{ topic: 'law-of-diminishing-marginal-returns', en: 'A table of the average output of labour. State the law.' }, { zh: '沒有課題的題目' }]);
    expect(req.system).toContain('unless "request" clearly names another economic idea');
    expect((req.schema as { required: string[] }).required).toEqual(['picks', 'sameQuestion']);
    // None: the request is what it always was.
    const plain = buildTopicPickRequest({ text: 'x', references: [] }, presetFor('gemini'), signal);
    expect(JSON.parse(plain.turns[0].content)).not.toHaveProperty('references');
    expect(plain.system).not.toContain('sameQuestion');
    expect((plain.schema as { required: string[] }).required).toEqual(['picks']);
    // The reply's answer comes through only when it was asked for.
    const said = JSON.stringify({ picks: [{ topic: 'tax', reason: '', reasonZh: '' }], sameQuestion: true });
    expect(await pickLqTopic({ text: 'x', references }, { client: scriptedClient([said]), preset: presetFor('gemini') }, signal)).toMatchObject({ ok: true, sameQuestion: true });
    expect(await pickLqTopic({ text: 'x' }, { client: scriptedClient([said]), preset: presetFor('gemini') }, signal)).not.toHaveProperty('sameQuestion');
  });

  it('a reply keeps only topics of our list (a key or its tag), first-come, no repeats, at most two', () => {
    expect(
      parseTopicPicks(
        reply([
          { topic: 'made-up-topic', reason: 'no', reasonZh: '' },
          { topic: 'C.ped', reason: 'an EDB code is not one of ours', reasonZh: '' },
          { topic: ' elasticity ', reason: 'Price changes.', reasonZh: '價格變動。' },
          { topic: '@lq:elasticity', reason: 'again', reasonZh: '' },
          { topic: '@lq:tax', reason: 'Tax.', reasonZh: '稅。' },
          { topic: 'money', reason: 'third', reasonZh: '' },
        ]),
      ),
    ).toEqual([
      { code: '@lq:elasticity', reason: 'Price changes.', reasonZh: '價格變動。' },
      { code: '@lq:tax', reason: 'Tax.', reasonZh: '稅。' },
    ]);
    expect(parseTopicPicks('not json')).toBeUndefined();
    expect(parseTopicPicks(JSON.stringify({ topics: [] }))).toBeUndefined();
  });

  it('only made-up topics: asked once more, then a bad output, never a topic outside the list', async () => {
    const client = scriptedClient([reply([{ topic: 'gdp', reason: '', reasonZh: '' }]), reply([{ topic: 'C.ped', reason: '', reasonZh: '' }])]);
    const out = await pickLqTopic({ text: 'GDP' }, { client, preset: presetFor('gemini') }, signal);
    expect(out).toMatchObject({ ok: false, error: { kind: 'badOutput' } });
    expect(client.requests).toHaveLength(2);
    const good = await pickLqTopic({ text: 'GDP' }, { client: scriptedClient([reply([{ topic: 'gdp-gnp-gni', reason: 'r', reasonZh: 'z' }])]), preset: presetFor('gemini') }, signal);
    expect(good).toEqual({ ok: true, picks: [{ code: '@lq:gdp-gnp-gni', reason: 'r', reasonZh: 'z' }] });
  });
});

describe('what a draft keeps of its LQ topic (k-0840)', () => {
  it('its EDB key points underneath (none for a whole syllabus topic), in the list\'s order', () => {
    expect(topicKeyPoints('@lq:elasticity')).toEqual(['C.ped', 'C.pes']);
    expect(topicKeyPoints('@lq:opportunity-cost')).toEqual(['A.scarcity']);
    expect(topicKeyPoints('@lq:adas')).toEqual([]);
    expect(topicKeyPoints('C.ped')).toEqual([]);
    expect(topicKeyPoints('@lq:made-up')).toEqual([]);
  });

  it('its tags: the EDB codes, plus the topic where they do not say it (k-0841\'s shape)', () => {
    expect(topicTags('@lq:elasticity')).toEqual(['C.ped', 'C.pes']);
    expect(topicTags('@lq:tax')).toEqual(['I.fiscal', '@lq:tax']);
    expect(topicTags('@lq:in-trade')).toEqual(['J.trade', '@lq:in-trade']);
    expect(topicTags('@lq:made-up')).toEqual([]);
    // Read back, the tags say the same topic.
    for (const key of LQ_TOPIC_KEYS) expect(topicOfTags(topicTags(`@lq:${key}`))).toBe(`@lq:${key}`);
  });

  it('an older draft\'s or reference\'s EDB key point stands for a topic; one two topics share, the list\'s first', () => {
    expect(topicOfTags(['C.ped'])).toBe('@lq:elasticity');
    expect(topicOfTags(['J.trade'])).toBe('@lq:in-trade');
    expect(topicOfTags(['@mcq:quota'])).toBe('@lq:government-intervention');
    expect(topicOfTags([])).toBeUndefined();
    expect(topicOfTags(undefined)).toBeUndefined();
    expect(topicOfTags(['not-a-code'])).toBeUndefined();
  });

  it('certain only when the tags leave one topic: a key point several topics share says none (u-e05m)', () => {
    expect(sureTopicOfTags(['C.ped'])).toBe('@lq:elasticity');
    expect(sureTopicOfTags(['B.costs'])).toBeUndefined();
    expect(sureTopicOfTags(['B.costs', '@lq:law-of-diminishing-marginal-returns'])).toBe('@lq:law-of-diminishing-marginal-returns');
    expect(sureTopicOfTags(['J.trade'])).toBeUndefined();
    expect(sureTopicOfTags(['not-a-code'])).toBeUndefined();
    expect(sureTopicOfTags(undefined)).toBeUndefined();
  });

  it('a bank topic file id is our topic, in memory (`lq:`) or as the list writes it', () => {
    expect(topicOfBankId('lq:opportunity-cost')).toBe('@lq:opportunity-cost');
    expect(topicOfBankId('opportunity-cost')).toBe('@lq:opportunity-cost');
    expect(topicOfBankId('lq:in-trade-calculation')).toBeUndefined();
    expect(topicOfBankId('')).toBeUndefined();
  });

  it('Mentor\'s closest key points become the topics that hold them, at most three', () => {
    expect(topicsOfKeyPoints(['J.trade', 'nonsense'])).toEqual(['@lq:in-trade', '@lq:trade-barriers']);
    expect(topicsOfKeyPoints(['G.ad'])).toEqual(['@lq:adas']);
    expect(topicsOfKeyPoints(['A.scarcity', 'C.ped'], 3)).toEqual(['@lq:economic-free-goods', '@lq:opportunity-cost', '@lq:elasticity']);
  });

  it('its name in the paper\'s language(s)', () => {
    expect(topicName('@lq:elasticity', ['en'])).toBe('Elasticity');
    expect(topicName('@lq:elasticity', ['zh'])).toBe('彈性');
    expect(topicName('@lq:elasticity', ['en', 'zh'])).toBe('Elasticity 彈性');
    expect(topicOfCode('@lq:elasticity')?.section).toBe('C');
    expect(topicOfCode('C.ped')).toBeUndefined();
  });
});
