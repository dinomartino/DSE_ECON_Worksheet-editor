import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { presetFor } from '@/ai/providers';
import { answersPaper, cannedReply } from '@/answers/testKit';
import { menuGroups } from '@/components/ai/aiMenuModel';
import { bi, plain } from '@/model/text';
import type { McqQuestion } from '@/model/types';
import { NOTES_SETTINGS } from '@/settings/grounding';
import { appSettings } from '@/settings/store';
import { useWorksheetStore } from '@/store/worksheetStore';
import { scriptedClient } from '@/translate/testKit';
import { useAiMenu } from '../menuStore';
import { setPausedForTest } from '../paused';
import { registerVerb, verbById } from '../registry';
import { resetAiRunForTest, useAiRun } from '../runStore';
import type { VerbContext } from '../types';
import { makeRegenerateExplanationVerb } from './regenerateExplanation';
import './index';

/** ✦ Regenerate explanation (k-0801) through the run store and the real document store, the AI scripted. */

const store = () => useWorksheetStore.getState();
const q2 = () => store().worksheet.questions.find((q) => q.id === 'Q2') as McqQuestion;
const ctx = (scope: VerbContext['scope']): VerbContext => ({ worksheet: store().worksheet, mode: store().mode, scope, scopeLabel: 'Question 2' });
const one = (id = 'Q2'): VerbContext['scope'] => ({ kind: 'questions', ids: [id] });

function load(change: (q: McqQuestion) => McqQuestion = (q) => q) {
  const { ws } = answersPaper();
  ws.questions = ws.questions.map((q) => (q.id === 'Q2' ? change({ ...(q as McqQuestion), explanation: bi('Old: lights are shared.', '') }) : q));
  store().replaceWorksheet(ws);
  store().setMode({ language: 'en', version: 'student' });
}

function install() {
  const client = scriptedClient([(req) => cannedReply(req)]);
  registerVerb(makeRegenerateExplanationVerb(async () => ({ ok: true, deps: { client, preset: { ...presetFor('gemini'), concurrency: 1 }, model: 'fake', glossary: null } })));
  return client;
}

async function run() {
  useAiMenu.getState().openMenu({ scope: one(), scopeLabel: 'Question 2' });
  await useAiRun.getState().startVerb('write.explanation');
  const phase = useAiRun.getState().phase;
  if (phase.kind !== 'review' || phase.outcome.kind !== 'findings') throw new Error(JSON.stringify(phase));
  return phase.outcome;
}

describe('write.explanation', () => {
  beforeEach(() => {
    resetAiRunForTest();
    useAiMenu.getState().close();
    load();
  });
  afterEach(() => {
    resetAiRunForTest();
    setPausedForTest(null);
    registerVerb(makeRegenerateExplanationVerb());
  });

  it('is offered on one MC question with an explanation, greyed with the reason otherwise; off the ✦ AI menu since k-0827 step 5 (the ✦ Write chat\'s New explanation and ⌘K run it)', () => {
    install();
    const verb = verbById('write.explanation')!;
    expect(verb.available(ctx(one()))).toEqual({});
    expect(verb.label(ctx(one()))).toBe('Regenerate explanation');
    expect(verb.sendsLine?.(ctx(one()), 'Google Gemini')).toBe('Sends this question to Google Gemini with your key. Nothing changes until you accept.');
    expect(verb.estimate?.(ctx(one()))).toMatchObject({ feature: 'answers' });
    expect(verb.menu).toBe(false);
    expect(menuGroups(ctx(one())).flatMap((g) => g.rows.map((r) => r.verb.id))).not.toContain('write.explanation');

    // Not on the whole paper's menu, nor on a long question.
    expect(verb.available(ctx({ kind: 'paper' }))).toBeNull();
    expect(verb.available(ctx(one('Q1')))).toBeNull();
    expect(verb.available(ctx({ kind: 'questions', ids: ['Q1', 'Q2'] }))).toEqual({ disabledReason: 'Select one MC question' });

    load((q) => ({ ...q, explanation: undefined, options: q.options.map((o) => ({ ...o, rationale: undefined })) }));
    // Write answers is paused for teachers, so the row points at Modify this question.
    expect(verb.available(ctx(one()))).toEqual({ disabledReason: 'No explanation yet: use Modify this question to write one' });
    setPausedForTest([]);
    expect(verb.available(ctx(one()))).toEqual({ disabledReason: 'No explanation yet: use Write answers & mark scheme' });

    load((q) => ({ ...q, answerIndex: -1 }));
    expect(verb.available(ctx(one()))).toEqual({ disabledReason: 'Set the answer first' });
  });

  it('shows each new text against the old one in the teacher version, writing nothing until Accept', async () => {
    const client = install();
    const before = store().worksheet;
    const outcome = await run();
    expect(client.requests).toHaveLength(1);
    expect(store().worksheet).toBe(before);
    expect(store().mode.version).toBe('teacher');
    expect(outcome.summary).toBe('2 new explanations: compare each with the old one, then Accept');
    expect(outcome.items.map((i) => [i.where, i.kicker, i.diff, i.targetKey !== undefined])).toEqual([
      ['Question 2 · Explanation', 'New explanation', [{ side: 'en', before: 'Old: lights are shared.', after: 'Why B.' }], true],
      ['Question 2 · Option A', 'New explanation', [{ side: 'en', before: 'Teacher: rival.', after: 'Why A.' }], true],
    ]);
    expect(outcome.applyAll?.label).toBe('Accept all (2)');
    expect(outcome.dismissLabel).toBe('Discard');
  });

  it('Accept writes that one text in one commit, and one undo puts the old one back', async () => {
    install();
    await run();
    const before = store().worksheet;
    const history = store().past.length;
    useAiRun.getState().act(0);
    expect(store().past.length).toBe(history + 1);
    expect(plain(q2().explanation!.en)).toBe('Why B.');
    expect(plain(q2().options[0].rationale!.en)).toBe('Teacher: rival.');
    const phase = useAiRun.getState().phase;
    if (phase.kind !== 'review' || phase.outcome.kind !== 'findings') throw new Error('not findings');
    expect(phase.outcome.items[0].resolved).toBe(true);
    expect(phase.outcome.summary).toBe('1 suggestion left');
    // One text left: its own card's Accept, no bar button repeating it.
    expect(phase.outcome.applyAll).toBeUndefined();

    store().undo();
    expect(store().worksheet).toBe(before);
  });

  it('Accept all writes every text in one commit; one undo reverts them together', async () => {
    install();
    const outcome = await run();
    const before = store().worksheet;
    const history = store().past.length;
    outcome.applyAll!.run();
    expect(store().past.length).toBe(history + 1);
    expect(plain(q2().explanation!.en)).toBe('Why B.');
    expect(plain(q2().options[0].rationale!.en)).toBe('Why A.');
    expect(q2().blocks).toBe(before.questions[1].blocks);
    expect(q2().answerIndex).toBe(1);
    store().undo();
    expect(store().worksheet).toBe(before);
  });

  it('a single explanation is one card with no Accept all, and a stale one is not written', async () => {
    load((q) => ({ ...q, options: q.options.map((o) => ({ ...o, rationale: undefined })) }));
    install();
    const outcome = await run();
    expect(outcome.items).toHaveLength(1);
    expect(outcome.summary).toBe('New explanation: compare it with the old one, then Accept');
    expect(outcome.applyAll).toBeUndefined();

    // The teacher changes the key before accepting: the card is left as it is.
    store().commit((ws) => ({ ...ws, questions: ws.questions.map((q) => (q.id === 'Q2' ? { ...(q as McqQuestion), answerIndex: 2 } : q)) }));
    const history = store().past.length;
    useAiRun.getState().act(0);
    expect(store().past.length).toBe(history);
    expect(plain(q2().explanation!.en)).toBe('Old: lights are shared.');
  });
});

describe('write.explanation: notes grounding (k-0806)', () => {
  beforeEach(() => {
    resetAiRunForTest();
    useAiMenu.getState().close();
    load((q) => ({ ...q, tags: ['C.ped'] }));
  });
  afterEach(() => {
    resetAiRunForTest();
    registerVerb(makeRegenerateExplanationVerb());
  });

  function installWith(receipt?: { status: 'used' | 'none'; passages: number }) {
    const client = scriptedClient([(req) => ({ text: cannedReply(req) as string, finish: 'stop' as const, dialect: 'openai-jsonSchema' as const, model: 'fake', ms: 1, ...(receipt ? { grounding: receipt } : {}) })]);
    registerVerb(makeRegenerateExplanationVerb(async () => ({ ok: true, deps: { client, preset: { ...presetFor('gemini'), concurrency: 1 }, model: 'fake', glossary: null } })));
    return client;
  }

  it('searches with the stem, the options and the key, and the key points its tags name', async () => {
    const client = installWith({ status: 'used', passages: 2 });
    const outcome = await run();
    const ask = client.requests[0].grounding!;
    expect(ask.keyPoints).toEqual(['C.ped']);
    expect(ask.query).toMatch(/Answer: [A-D]/);
    expect(outcome.summary).toBe('2 new explanations: compare each with the old one, then Accept · grounded in your notes (2)');
  });

  it('"Use my notes" off (k-0812): no grounding on the request, and the bar says what it said before', async () => {
    appSettings.write(NOTES_SETTINGS, { useMyNotes: false });
    try {
      const client = installWith({ status: 'used', passages: 2 });
      const outcome = await run();
      expect(client.requests.length).toBeGreaterThan(0);
      for (const r of client.requests) expect(r).not.toHaveProperty('grounding');
      expect(outcome.summary).toBe('2 new explanations: compare each with the old one, then Accept');
    } finally {
      appSettings.reset(NOTES_SETTINGS);
    }
  });

  it('a receipt without passages, or none: the bar says exactly what it said before', async () => {
    for (const receipt of [undefined, { status: 'none' as const, passages: 0 }]) {
      resetAiRunForTest();
      installWith(receipt);
      const outcome = await run();
      expect(outcome.summary).toBe('2 new explanations: compare each with the old one, then Accept');
    }
  });
});
