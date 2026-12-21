import { describe, expect, it } from 'vitest';
import { presetFor } from '@/ai/providers';
import type { CompletionRequest } from '@/ai/types';
import { EMPTY_CORPUS } from '@/questionStudio/nearCopy';
import { EXAMPLE, INVENTED, solver, writeReply, type Invented } from '@/questionStudio/fixtures';
import type { SourceQuestion, StudioDeps, StudioDraft } from '@/questionStudio/types';
import { scriptedClient } from '@/translate/testKit';
import { inTurn, twinFindings, twinRequest, twinSetJob, twinVerdict, writeTwin } from './run';
import type { ConceptCard, TwinOptions, TwinOriginal } from './types';

// Invented questions only (plan § 6).
const LABEL = 'HKDSE 2018 Paper 1 Q4';
const original = (over: Partial<SourceQuestion> = {}): TwinOriginal => ({ id: 'own:d/q4', source: { ...EXAMPLE, id: 'own:d/q4', label: LABEL, ...over }, keyPoint: 'C.ped' });
const CARD: ConceptCard = {
  keyPoint: 'C.ped',
  concept: { en: 'price elasticity from the % changes in price and quantity', zh: '由價格和數量的百分比變動計算需求價格彈性' },
  traps: [{ option: 0, slip: { en: 'divides the wrong way up', zh: '分子分母倒轉' } }],
  note: 'I stressed that we use % changes, not changes.',
  by: 'ai',
};
const OPTIONS: TwinOptions = { sides: ['en'], diagrams: false, traps: true };
const seeded = () => {
  let n = 5;
  return () => {
    n = (n * 9301 + 49297) % 233280;
    return n / 233280;
  };
};
const depsOf = (replies: Parameters<typeof scriptedClient>[0]) => {
  const client = scriptedClient(replies);
  const deps: StudioDeps = { client, preset: presetFor('gemini'), glossary: null, corpus: EMPTY_CORPUS, random: seeded() };
  return { client, deps };
};
const hooks = () => ({ signal: new AbortController().signal });
const userOf = (req: CompletionRequest) => JSON.parse(req.turns.at(-1)!.content) as Record<string, unknown> & { make: Record<string, unknown>; syllabus: Record<string, unknown> };
const [A, B] = INVENTED;
const copyOfOriginal: Invented = { ...A, stem: EXAMPLE.stem, options: EXAMPLE.options, statements: [], answer: 1 };

describe('twinRequest', () => {
  it('one twin in the Twin set mode: the card\'s key point, concept, traps and note; the original as its one example', () => {
    const r = twinRequest(original(), CARD, OPTIONS)!;
    expect(r).toMatchObject({ keyPoint: 'C.ped', count: 1, level: 'same', shape: 'plain', sides: ['en'], note: CARD.note, concept: CARD.concept, twin: { traps: CARD.traps } });
    expect(r.examples).toHaveLength(1);
    expect(r.examples[0].auto).toBe(false);
    expect(twinRequest(original(), CARD, { ...OPTIONS, traps: false })!.twin).toEqual({ traps: [] });
    expect(twinRequest(original(), { ...CARD, concept: { en: ' ', zh: '' } }, OPTIONS)).not.toHaveProperty('concept');
    const combination = original({ statements: [{ en: 'one', zh: '' }, { en: 'two', zh: '' }] });
    expect(twinRequest(combination, CARD, OPTIONS)!.shape).toBe('combination');
    expect(twinRequest(original(), { ...CARD, keyPoint: '' }, OPTIONS)).toBeUndefined();
  });
});

describe('writeTwin', () => {
  it('asks for a diagram only when the original has one, even with the Keep diagram switch on', async () => {
    const { client, deps } = depsOf([writeReply([A]), solver()]);
    const out = await writeTwin(original({ hasFigure: false }), CARD, { ...OPTIONS, diagrams: true }, { ...deps, diagrams: true }, {}, hooks());
    expect(out.ok).toBe(true);
    expect(client.requests.map((r) => r.feature)).toEqual(['studio.write', 'studio.solve']);
  });

  it('writes, checks and solves one twin; the request is the Twin set\'s, and the label never leaves the computer', async () => {
    const { client, deps } = depsOf([writeReply([A]), solver()]);
    const out = await writeTwin(original(), CARD, OPTIONS, deps, {}, hooks());
    if (!out.ok) throw new Error('not ok');
    expect(out.draft.draft.stem.en).toBe(A.stem.en);
    expect(out.findings).toEqual([]);
    expect(['checked', 'look']).toContain(out.verdict);
    const sent = userOf(client.requests[0]);
    expect(sent.make.reference).toBe('twin');
    expect(sent.twinTraps).toEqual([{ option: 'A', slip: { en: 'divides the wrong way up' } }]);
    expect(sent.teacherNote).toBe(CARD.note);
    expect(sent.syllabus.concept).toEqual(CARD.concept);
    for (const req of client.requests) {
      const all = JSON.stringify(req);
      for (const word of [LABEL, '2018', 'own:d/q4']) expect(all).not.toContain(word);
    }
  });

  it('a twin that copies its original is written again once; copied twice it is kept as failed, never as fine', async () => {
    const again = depsOf([writeReply([copyOfOriginal]), writeReply([B]), solver()]);
    const fixed = await writeTwin(original(), CARD, OPTIONS, again.deps, {}, hooks());
    if (!fixed.ok) throw new Error('not ok');
    expect(fixed.draft.attempt).toBe(2);
    expect(fixed.draft.draft.stem.en).toBe(B.stem.en);
    const twice = depsOf([writeReply([copyOfOriginal]), writeReply([copyOfOriginal]), solver()]);
    const failed = await writeTwin(original(), CARD, OPTIONS, twice.deps, {}, hooks());
    if (!failed.ok) throw new Error('not ok');
    expect(failed.verdict).toBe('failed');
  });

  it('Another differs from the twins already written; no key point means no request', async () => {
    const first = depsOf([writeReply([A]), solver()]);
    const one = await writeTwin(original(), CARD, OPTIONS, first.deps, {}, hooks());
    if (!one.ok) throw new Error('not ok');
    const second = depsOf([writeReply([B]), solver()]);
    await writeTwin(original(), CARD, OPTIONS, second.deps, {}, hooks(), [one.draft]);
    expect((userOf(second.client.requests[0]).avoid as unknown[]).length).toBe(1);
    const none = depsOf([writeReply([A])]);
    const out = await writeTwin(original(), { ...CARD, keyPoint: '' }, OPTIONS, none.deps, {}, hooks());
    expect(out).toMatchObject({ ok: false, reason: 'noKeyPoint' });
    expect(none.client.requests).toHaveLength(0);
  });

  it('an AI error comes back as one, with the request it was for', async () => {
    const { deps } = depsOf([new Error('down')]);
    const out = await writeTwin(original(), CARD, OPTIONS, deps, {}, hooks());
    expect(out).toMatchObject({ ok: false, reason: 'ai' });
  });
});

describe('the twin\'s own findings and verdict', () => {
  const draftOf = (over: Partial<StudioDraft> = {}): StudioDraft => ({
    id: 'd1',
    draft: { kind: 'mcq', stem: A.stem, statements: [], options: A.options, answerIndex: A.answer, explanation: A.explanation },
    angle: '',
    status: 'ok',
    checks: [],
    attempt: 1,
    ...over,
  });

  it('a lost diagram and a changed format are findings; a draft with a hard failure is failed', () => {
    const pictured = original({ hasFigure: true });
    expect(twinFindings(pictured, draftOf(), { diagrams: true })).toEqual([{ id: 'twin.noDiagram' }]);
    expect(twinFindings(pictured, draftOf(), { diagrams: false })).toEqual([]);
    const combination = original({ statements: [{ en: 'one', zh: '' }, { en: 'two', zh: '' }] });
    expect(twinFindings(combination, draftOf(), { diagrams: false })).toEqual([{ id: 'twin.format' }]);
    expect(twinVerdict(draftOf(), [])).toBe('checked');
    expect(twinVerdict(draftOf(), [{ id: 'twin.format' }])).toBe('look');
    expect(twinVerdict(draftOf({ status: 'look' }), [])).toBe('look');
    expect(twinVerdict(draftOf({ checks: [{ id: 'copy', state: 'fail', findings: [{ id: 'copy.close' }] }] }), [])).toBe('failed');
  });
});

describe('inTurn', () => {
  it('runs every item, never more than the limit at once, and starts no more once stopped', async () => {
    let active = 0;
    let most = 0;
    const done: number[] = [];
    await inTurn([1, 2, 3, 4, 5], 2, new AbortController().signal, async (n) => {
      active += 1;
      most = Math.max(most, active);
      await new Promise((r) => setTimeout(r, 1));
      done.push(n);
      active -= 1;
    });
    expect(done.sort()).toEqual([1, 2, 3, 4, 5]);
    expect(most).toBe(2);
    const stop = new AbortController();
    const started: number[] = [];
    await inTurn([1, 2, 3, 4], 1, stop.signal, async (n) => {
      started.push(n);
      if (n === 2) stop.abort();
    });
    expect(started).toEqual([1, 2]);
  });
});

describe('the estimate', () => {
  it('nothing for no questions; a diagram, a second language and the card read each add to it', () => {
    expect(twinSetJob([], OPTIONS)).toBeNull();
    const plain = twinSetJob([original()], OPTIONS)!;
    const drawn = twinSetJob([original({ hasFigure: true })], { ...OPTIONS, diagrams: true })!;
    const both = twinSetJob([original()], { ...OPTIONS, sides: ['en', 'zh'] })!;
    const withCards = twinSetJob([original()], OPTIONS, 1)!;
    const total = (j: { inputTokens: number; outputTokens: number }) => j.inputTokens + j.outputTokens;
    expect(total(drawn)).toBeGreaterThan(total(plain));
    expect(total(both)).toBeGreaterThan(total(plain));
    expect(total(withCards)).toBeGreaterThan(total(plain));
  });
});
