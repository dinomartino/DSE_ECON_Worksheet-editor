import { describe, expect, it } from 'vitest';
import { presetFor } from '@/ai/providers';
import type { AiClient, CompletionResult } from '@/ai/types';
import { resolveMessages } from '@/i18n/catalogue';
import { PLAN_MESSAGES } from './plan.messages';
import { ctxOf, PAPER } from './phrasings';
import { itemsOf, reader } from './read';
import { levelOf, readRules } from './rules';
import type { Plan, ReadResult, Target } from './types';
import { planWords } from './words';

/**
 * k-0908 (k-0876 leftover 7a): "something for my weaker students, like Q2" was planned at the
 * same level. Words about the level, or about who it is for, set a New plan's level: the plan
 * says it and Go writes at it (⚙'s level only when the words don't say).
 */

const EN = resolveMessages(PLAN_MESSAGES, 'en');
const ZH = resolveMessages(PLAN_MESSAGES, 'zh-HK');
const items = itemsOf(PAPER);
const q = (n: string): Target => ({ kind: 'question', questionId: `q${n}`, number: n });

/** A main read that answers with this JSON (own key: no Jev). */
const mainSays = (json: object): AiClient =>
  ({
    complete: async () => ({ text: JSON.stringify(json), finish: 'stop', ms: 0, model: 'scripted', usage: { input: 0, output: 0, thinking: 0 } }) as unknown as CompletionResult,
  }) as unknown as AiClient;

const read = (text: string, client: AiClient): Promise<ReadResult> =>
  reader.read(ctxOf({ id: 't', text, page: 'paper', want: { kind: 'new' } }), { client, preset: presetFor('gemini')!, jev: false }, new AbortController().signal);

const newPlans = (r: ReadResult): Array<Extract<Plan, { kind: 'new' }>> =>
  (r.route === 'plan' ? [r.plan, ...r.others] : r.choices).filter((p): p is Extract<Plan, { kind: 'new' }> => p.kind === 'new');

describe('the level a message asks for (k-0908)', () => {
  it('reads easier and harder, and who the questions are for, in English and 中文', () => {
    const easier = [
      'something for my weaker students, like Q2',
      'an easier one like Q2',
      'write 2 MC on elasticity for weak students',
      'one more like Q3 for my less able class',
      'something for the lower-ability group',
      'a simpler version for struggling students',
      '出一題似第 2 題但淺一點',
      '幫能力較弱嘅學生出一題似 Q2',
      '幫能力稍遜的同學擬兩條 MC',
      '帮能力较弱的学生出一题', // Simplified reads as Traditional.
      '再出一題，易少少',
      '給程度較弱的班出一題',
    ];
    const harder = [
      'something for my stronger students, like Q2',
      'a harder one like Q3',
      'write 2 more challenging MC on tariffs',
      'one more like Q2 for my top class',
      'for the more able students: 2 MC on PED',
      '幫能力較高嘅學生出一題',
      '出兩題深啲嘅 MC',
      '給尖子班出一題',
      '再出一題，難少少',
    ];
    for (const t of easier) expect(levelOf(t), t).toBe('easier');
    for (const t of harder) expect(levelOf(t), t).toBe('harder');
  });

  it('says nothing about the level when the words don\'t, or say both ways; harder or easier said outright wins', () => {
    for (const t of ['one more like Q2', 'write 3 MC on elasticity', 'Q2', 'is Q2 at DSE level?', '出一題似第 2 題', 'is Q2 harder or easier than Q3?', 'one for my weaker class and one for my top class', 'students find Q2 hard', 'keep the best ones']) {
      expect(levelOf(t), t).toBeUndefined();
    }
    // Harder or easier said outright wins over who it is for.
    expect(levelOf('make Q2 harder for my weaker students')).toBe('harder');
  });

  it('a New plan the rules make carries it; one that doesn\'t say leaves it to ⚙', () => {
    const sure = readRules('出一題似第 2 題但淺一點', { items });
    expect(sure.sure).toBe(true);
    expect(sure.plan).toMatchObject({ kind: 'new', like: 2, level: 'easier' });
    expect(readRules('write 2 harder MC on tariffs', { items }).plan).toMatchObject({ kind: 'new', count: 2, level: 'harder' });
    expect(readRules('one more like Q2', { items }).plan?.level).toBeUndefined();
    // Unsure: the New reading among the others has it too.
    const unsure = readRules('something for my weaker students, like Q2', { items });
    expect(unsure.sure).toBe(false);
    expect(unsure.others.find((o) => o.kind === 'new')).toMatchObject({ like: 2, level: 'easier' });
  });

  it('"an easier one like Q2" is a new question like Q2, not Q2 changed', () => {
    const r = readRules('an easier one like Q2', { items });
    expect(r.plan).toMatchObject({ kind: 'new', like: 2, level: 'easier' });
    expect(r.others.map((o) => o.kind)).toContain('change');
    // Changing a question stays a change: the easier words are its how.
    expect(readRules('make Q2 easier for weaker students', { items }).plan).toMatchObject({ kind: 'change', targets: [2], how: 'easier' });
    expect(readRules('make Q2 suitable for my weaker students', { items }).plan).toMatchObject({ kind: 'change', targets: [2], how: 'easier' });
    // A yes/no question about a question is still answered.
    expect(readRules('is Q2 OK for weaker students?', { items }).plan).toMatchObject({ kind: 'answer', targets: [2] });
  });

  it('a New plan read by the main model keeps the level the words said (the k-0876 live run)', async () => {
    const r = await read('something for my weaker students, like Q2', mainSays({ kind: 'new', targets: [], like: 2, count: 0, qkind: 'auto', how: 'change', parts: [], others: [{ kind: 'change', targets: [2], like: 0 }] }));
    expect(r.route).toBe('plan');
    expect(r.route === 'plan' && r.plan).toMatchObject({ kind: 'new', qtype: 'mc', count: 1, level: 'easier', like: { number: '2' } });
    const plain = await read('something like Q2', mainSays({ kind: 'new', targets: [], like: 2, count: 0, qkind: 'auto', how: 'change', parts: [], others: [] }));
    for (const p of newPlans(plain)) expect(p.level).toBeUndefined();
  });

  it('the plan says the level for MC; an LQ takes it from the words it is sent with', () => {
    const cases: Array<[Plan, string, string]> = [
      [{ kind: 'new', qtype: 'mc', count: 1, like: q('2'), level: 'easier' }, 'Write 1 easier MC like Q2', '仿照第 2 題擬寫 1 條較易的新 MC'],
      [{ kind: 'new', qtype: 'mc', count: 2, level: 'harder' }, 'Write 2 harder MC', '擬寫 2 條較難的新 MC'],
      [{ kind: 'new', qtype: 'mc', count: 1, level: 'same' }, 'Write 1 new MC', '擬寫 1 條新 MC'],
      [{ kind: 'new', qtype: 'lq', count: 1, level: 'easier' }, 'Write a new LQ', '擬寫 1 條新 LQ'],
    ];
    for (const [plan, en, zh] of cases) {
      expect(planWords(plan, EN), en).toBe(en);
      expect(planWords(plan, ZH), zh).toBe(zh);
    }
  });
});
