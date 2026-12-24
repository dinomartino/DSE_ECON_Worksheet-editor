import { describe, expect, it } from 'vitest';
import { aiErrorInfo } from '@/ai/errors';
import type { AiClient, CompletionResult } from '@/ai/types';
import type { DraftBrief, TurnRead } from '@/questionStudio/understand';
import { presetFor } from '@/ai/providers';
import { EXAMPLE, okOutcome, studioDraft, usageOf } from '@/questionStudio/fixtures';
import { createParagraphBlock, createPart, createStructuredQuestion } from '@/model/factories';
import type { StructuredQuestion } from '@/model/types';
import { EMPTY_CORPUS } from '@/questionStudio/nearCopy';
import type { StudioEnv } from '@/questionStudio/session';
import type { Refinement, StudioDraft, StudioOutcome, StudioRequest } from '@/questionStudio/types';
import { CHATS_KEY, localChatStorage, readChat } from './chatStorage';
import { createChatStore } from './chatStore';
import { summaryOf, type AiTurn, type Chat, type SavedPlan, type SavedThread } from './chatTypes';
import betaChats from '@/test/corpus/paper-chats-v1.0.0-beta.1.json';
import releaseReads from '@/test/corpus/paper-chats-release-reads.json';
import threadSample from '@/test/corpus/paper-chat-threads-k0876.json';
import planSample from '@/test/corpus/paper-chat-plans-k0876.json';
import type { PickInput, StudioEngine, WriteHooks } from './engine';
import { computerPick } from './engine';
import { localPick } from './localPick';

const preset = presetFor('gemini');

function memory() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
}

interface Calls {
  picks: PickInput[];
  writes: StudioRequest[];
  refines: Array<{ refinement: Refinement; target: StudioDraft }>;
}

function setup(
  over: {
    write?: (request: StudioRequest, hooks: WriteHooks) => Promise<StudioOutcome>;
    references?: StudioEnv['references'];
    /** The engine's pick in place of the computer's (it may call the client). */
    pick?: StudioEngine['pick'];
    client?: AiClient;
  } = {},
) {
  const calls: Calls = { picks: [], writes: [], refines: [] };
  let n = 0;
  const engine: StudioEngine = {
    pick: async (input, deps, signal) => {
      calls.picks.push(input);
      return over.pick ? over.pick(input, deps, signal) : computerPick(input);
    },
    write: async (request, _deps, hooks) => {
      calls.writes.push(request);
      if (over.write) return over.write(request, hooks);
      return okOutcome(Array.from({ length: request.count }, () => studioDraft(`d${++n}`)));
    },
    refine: async (_request, target, refinement) => {
      calls.refines.push({ refinement, target });
      return okOutcome([studioDraft(`r${++n}`)]);
    },
  };
  const env: StudioEnv = {
    resolve: async () => ({ ok: true, deps: { client: over.client ?? ({} as never), preset, glossary: null, corpus: EMPTY_CORPUS }, compared: { past: 10, mine: 0 } }),
    references: over.references ?? (async () => []),
  };
  const store = memory();
  const runs: string[] = [];
  const useChat = createChatStore({ env, engine, storage: localChatStorage(store), language: () => 'en', initialSettings: { count: 3 }, onRun: (info) => runs.push(info.kind) });
  const chat = () => useChat.getState().chats.find((c) => c.id === useChat.getState().activeId) as Chat;
  const lastAi = () => [...chat().turns].reverse().find((t): t is AiTurn => t.role === 'ai') as AiTurn;
  return { useChat, chat, lastAi, calls, store, runs };
}

describe('the chat studio store (k-0516)', () => {
  it('a reference alone: reads it, the pick comes from its tag, writes on it, no topic asked', async () => {
    const { useChat, chat, lastAi, calls, runs } = setup();
    expect(useChat.getState().addReference(EXAMPLE, 'C.ped')).toBe(true);
    await useChat.getState().send('');
    expect(calls.picks[0].examples[0].id).toBe(EXAMPLE.id);
    expect(calls.writes[0].keyPoint).toBe('C.ped');
    expect(calls.writes[0].examples).toHaveLength(1);
    expect(calls.writes[0].strict).toBe(true);
    const steps = lastAi().steps.map((s) => `${s.kind}:${s.state}`);
    expect(steps).toEqual(['read:done', 'pick:done', 'write:done', 'check:done']);
    expect(chat().drafts.map((d) => d.no)).toEqual([1, 2, 3]);
    expect(lastAi().notes[0]).toMatchObject({ kind: 'written', ok: 3 });
    expect(lastAi().draftIds).toHaveLength(3);
    expect(runs).toEqual(['write']);
    expect(useChat.getState().run).toBeUndefined();
  });

  it('a reference and "change the number": that question with new figures; "one more like this", or another key point, as before (u-e05m)', async () => {
    const asked = async (text: string) => {
      const { useChat, calls } = setup();
      useChat.getState().addReference(EXAMPLE, 'C.ped');
      await useChat.getState().send(text);
      return calls.writes[0];
    };
    expect(await asked('New question. Yeah, but change the number.')).toMatchObject({ keyPoint: 'C.ped', strict: true, newFigures: true });
    expect(await asked('同一題，換過啲數字')).toMatchObject({ keyPoint: 'C.ped', newFigures: true });
    expect(await asked('one more like this')).not.toHaveProperty('newFigures');
    const moved = await asked('a question on opportunity cost, change the numbers');
    expect(moved.keyPoint).toBe('A.scarcity');
    expect(moved).not.toHaveProperty('newFigures');
  });

  it('mixed references (u-hojd): an LQ reference goes with MC questions as "longReferences" (its parts, marks and scheme; no label), read by the pick too, counted in the three', async () => {
    const { useChat, chat, lastAi, calls } = setup();
    const lq: StructuredQuestion = {
      ...createStructuredQuestion(),
      blocks: [createParagraphBlock({ en: [{ text: 'Country A imposes a tariff on rice.' }], zh: [] })],
      parts: [{ ...createPart(), blocks: [createParagraphBlock({ en: [{ text: 'Explain the effect on imports.' }], zh: [] })], answer: { en: [{ text: 'Imports fall.' }], zh: [] }, marks: 3 }],
    };
    useChat.setState((st) => ({ chats: st.chats.map((c) => (c.id === st.activeId ? { ...c, longRefs: [{ example: { id: 'mine:p/q2', from: 'mine', label: 'My mock · Q2', question: lq, marks: 3 }, who: 'you', keyPoint: 'J.trade' }] } : c)) }));
    expect(useChat.getState().addReference(EXAMPLE)).toBe(true);
    expect(useChat.getState().addReference({ ...EXAMPLE, id: 'e2', label: 'E2' })).toBe(true);
    // Three in all, of both kinds.
    expect(useChat.getState().addReference({ ...EXAMPLE, id: 'e3', label: 'E3' })).toBe(false);
    await useChat.getState().send('');
    expect(calls.picks[0].longReferences).toHaveLength(1);
    expect(calls.picks[0].longReferences![0].text.en).toContain('(a) Explain the effect on imports. (3 marks)');
    expect(calls.picks[0].longReferences![0].text.en).toContain('Answer: Imports fall.');
    expect(calls.writes[0].examples.map((e) => e.id)).toEqual([EXAMPLE.id, 'e2']);
    expect(calls.writes[0].longReferences).toEqual([expect.objectContaining({ keyPoint: 'J.trade', text: expect.objectContaining({ en: expect.stringContaining('Country A imposes a tariff on rice.') }) })]);
    expect(chat().turns[0]).toMatchObject({ role: 'user', refs: [EXAMPLE.label, 'E2', 'My mock · Q2'] });
    expect(lastAi().steps.find((s) => s.kind === 'read')).toMatchObject({ labels: [EXAMPLE.label, 'E2', 'My mock · Q2'] });
  });

  it('MC questions from an LQ reference alone, empty box: sent, the computer\'s pick from its key point', async () => {
    const { useChat, calls } = setup();
    const lq: StructuredQuestion = { ...createStructuredQuestion(), blocks: [createParagraphBlock({ en: [{ text: 'A price ceiling on rents.' }], zh: [] })], parts: [] };
    useChat.setState((st) => ({ chats: st.chats.map((c) => (c.id === st.activeId ? { ...c, longRefs: [{ example: { id: 'b1', from: 'bank', label: 'DSE2015/P2/Q3', question: lq, marks: 8 }, who: 'you', keyPoint: 'C.ped' }] } : c)) }));
    await useChat.getState().send('');
    expect(calls.writes).toHaveLength(1);
    expect(calls.writes[0].keyPoint).toBe('C.ped');
    expect(calls.writes[0].examples).toEqual([]);
    expect(calls.writes[0].longReferences).toHaveLength(1);
  });

  it('a typed request: the key point is picked from the words, and real questions are found to write like', async () => {
    const { useChat, chat, lastAi, calls } = setup({ references: async () => [{ ...EXAMPLE, id: 'auto1', label: 'DSE2019/P1/Q15', auto: true }] });
    await useChat.getState().send('3 MC on price elasticity of demand with numbers');
    expect(calls.writes[0].keyPoint).toBe('C.ped');
    const pick = lastAi().steps.find((s) => s.kind === 'pick');
    expect(pick).toMatchObject({ state: 'done', by: 'computer' });
    expect(lastAi().steps.find((s) => s.kind === 'refs')).toMatchObject({ labels: ['DSE2019/P1/Q15'] });
    expect(chat().refs).toEqual([expect.objectContaining({ who: 'ai' })]);
    expect(calls.writes[0].note).toContain('price elasticity');
  });

  it('streams: partial drafts land in the run while it writes', async () => {
    let seen = 0;
    const { useChat } = setup({
      write: async (request, hooks) => {
        hooks.onEvent?.({ type: 'text', index: 0, attempt: 1, draft: { index: 0, stem: { en: 'The price of', zh: '' }, statements: [], options: [], explanation: { en: '', zh: '' }, angle: '', complete: false } });
        seen = useChat.getState().run?.live.drafts.length ?? 0;
        return okOutcome([studioDraft('s1')]);
      },
    });
    useChat.getState().addReference(EXAMPLE, 'C.ped');
    await useChat.getState().send('');
    expect(seen).toBe(1);
  });

  it('"make draft 2 harder" changes that draft; v1 is kept and can come back', async () => {
    const { useChat, chat, calls, lastAi } = setup();
    useChat.getState().addReference(EXAMPLE, 'C.ped');
    await useChat.getState().send('');
    const before = chat().drafts[1].entry.draft.id;
    await useChat.getState().send('Make draft 2 harder');
    expect(calls.refines[0].refinement).toEqual({ kind: 'harder' });
    const d2 = chat().drafts[1];
    expect(d2.no).toBe(2);
    expect(d2.older.map((d) => d.id)).toEqual([before]);
    expect(lastAi().notes).toContainEqual({ kind: 'changed', draftNo: 2, version: 2 });
    // A change stays on the draft's own key point, and nothing is left spinning.
    expect(lastAi().steps.find((s) => s.kind === 'pick')).toMatchObject({ by: 'draft', picks: [{ code: 'C.ped' }] });
    expect(lastAi().steps.every((s) => s.state === 'done')).toBe(true);
    expect(lastAi().steps.some((s) => s.kind === 'write')).toBe(false);
    useChat.getState().restoreVersion(d2.id, 0);
    expect(chat().drafts[1].entry.draft.id).toBe(before);
  });

  it('a message about a draft (Ask about this) is a change in words; Another adds a draft after it', async () => {
    const { useChat, chat, calls } = setup();
    useChat.getState().addReference(EXAMPLE, 'C.ped');
    await useChat.getState().send('');
    const d1 = chat().drafts[0];
    await useChat.getState().send('use property prices', d1.id);
    expect(calls.refines[0].refinement).toMatchObject({ kind: 'change', text: 'use property prices' });
    await useChat.getState().change(d1.id, 'another');
    expect(chat().drafts.map((d) => d.no)).toEqual([1, 4, 2, 3]);
  });

  it('changing the pick asks before rewriting; Rewrite replaces the open drafts, Keep keeps them', async () => {
    const { useChat, chat, lastAi, calls } = setup();
    useChat.getState().addReference(EXAMPLE, 'C.ped');
    await useChat.getState().send('');
    useChat.getState().setDraftState(chat().drafts[0].id, 'accepted');
    useChat.getState().changePick('C.pes');
    const ask = lastAi();
    expect(ask.ask).toEqual({ kind: 'rewrite', code: 'C.pes' });
    await useChat.getState().answerRewrite(ask.id, 'rewrite');
    expect(calls.writes[1].keyPoint).toBe('C.pes');
    // The accepted draft stays; the two open ones gave way to three new ones.
    expect(chat().drafts.filter((d) => d.state === 'accepted')).toHaveLength(1);
    expect(chat().drafts).toHaveLength(4);
    useChat.getState().changePick('C.ped');
    await useChat.getState().answerRewrite(lastAi().id, 'keep');
    expect(calls.writes).toHaveLength(2);
  });

  it('accept, reject, added: what the tray reads', async () => {
    const { useChat, chat } = setup();
    useChat.getState().addReference(EXAMPLE, 'C.ped');
    await useChat.getState().send('');
    const [a, b] = chat().drafts;
    useChat.getState().setDraftState(a.id, 'accepted');
    useChat.getState().setDraftState(b.id, 'rejected');
    useChat.getState().delivered([a.id]);
    expect(chat().drafts.map((d) => d.state)).toEqual(['added', 'rejected', 'open']);
    // An added draft cannot be ticked again.
    useChat.getState().setDraftState(a.id, 'open');
    expect(chat().drafts[0].state).toBe('added');
  });

  it('an error lands on the reply, and Try again runs the request again', async () => {
    let fail = true;
    const { useChat, lastAi, calls } = setup({
      write: async () => (fail ? { ok: false, error: aiErrorInfo('timeout', 'gemini'), usage: usageOf() } : okOutcome([studioDraft('ok1')])),
    });
    useChat.getState().addReference(EXAMPLE, 'C.ped');
    await useChat.getState().send('');
    expect(lastAi().error?.kind).toBe('timeout');
    fail = false;
    await useChat.getState().retry(lastAi().id);
    expect(calls.writes).toHaveLength(2);
    expect(lastAi().error).toBeUndefined();
    expect(useChat.getState().chats[0].turns.filter((t) => t.role === 'user')).toHaveLength(1);
  });

  it('a timeout after the drafts were written keeps them, with the error and Try again under them (k-1039)', async () => {
    const late = aiErrorInfo('timeout', 'anthropic');
    const { useChat, lastAi, calls } = setup({ write: async () => ({ ...okOutcome([studioDraft('ok1')]), timedOut: late }) });
    useChat.getState().addReference(EXAMPLE, 'C.ped');
    await useChat.getState().send('');
    expect(calls.writes).toHaveLength(1);
    expect(useChat.getState().chats[0].drafts).toHaveLength(1);
    expect(lastAi().error).toEqual(late);
    expect(lastAi().steps.find((s) => s.kind === 'check')?.state).toBe('fail');
  });

  it('Stop keeps nothing from the request and says so', async () => {
    const { useChat, lastAi } = setup({
      write: (_request, hooks) =>
        new Promise((resolve) => hooks.signal.addEventListener('abort', () => resolve({ ok: false, error: aiErrorInfo('cancelled', 'gemini'), usage: usageOf() }))),
    });
    useChat.getState().addReference(EXAMPLE, 'C.ped');
    const done = useChat.getState().send('');
    await new Promise((r) => setTimeout(r, 0));
    useChat.getState().stop();
    await done;
    expect(lastAi().notes).toContainEqual({ kind: 'stopped' });
    expect(useChat.getState().chats[0].drafts).toHaveLength(0);
  });

  it('chats are kept on this computer: saved, read back, a damaged one skipped, pictures never saved', async () => {
    const { useChat, store } = setup();
    useChat.getState().addReference({ ...EXAMPLE, figures: [{ dataUrl: 'data:image/png;base64,AAAA' }] } as never, 'C.ped');
    await useChat.getState().send('');
    const raw = JSON.parse(store.data.get(CHATS_KEY) as string) as unknown[];
    expect(raw).toHaveLength(1);
    expect(JSON.stringify(raw)).not.toContain('data:image');
    store.setItem(CHATS_KEY, JSON.stringify([{ broken: true }, ...raw]));
    const loaded = localChatStorage(store).load();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].drafts).toHaveLength(3);
    expect(readChat({ ...(raw[0] as object), drafts: [{ id: 'x' }] })?.drafts).toEqual([]);
  });

  it('a chat saved before k-0531 with a left-out (failed) draft opens with it as a normal card, its failed check kept (k-0531)', async () => {
    const { useChat, store } = setup();
    useChat.getState().addReference(EXAMPLE, 'C.ped');
    await useChat.getState().send('');
    const raw = JSON.parse(store.data.get(CHATS_KEY) as string) as Array<{ drafts: Array<{ entry: { draft: StudioDraft } }> }>;
    const old = raw[0].drafts[1].entry.draft;
    old.status = 'failed';
    old.checks = old.checks.map((c) => (c.id === 'copy' ? { ...c, state: 'fail', findings: [{ id: 'copy.close', params: { percent: 52, with: 'bank', verbatim: 0 } }] } : c));
    store.setItem(CHATS_KEY, JSON.stringify(raw));
    const loaded = localChatStorage(store).load()[0];
    expect(loaded.drafts).toHaveLength(3);
    expect(loaded.drafts[1].entry.draft.status).toBe('look');
    expect(loaded.drafts[1].entry.draft.checks.find((c) => c.id === 'copy')?.state).toBe('fail');
  });

  it('the reply counts a warned draft as ready, with a warning (k-0531)', async () => {
    const copyFail = { id: 'copy' as const, state: 'fail' as const, findings: [{ id: 'copy.close', params: { percent: 52, with: 'bank', verbatim: 0 } }], value: 52 };
    const { useChat } = setup({ write: async () => okOutcome([studioDraft('a'), studioDraft('b', { rows: [copyFail] }), studioDraft('c')]) });
    useChat.getState().addReference(EXAMPLE, 'C.ped');
    await useChat.getState().send('');
    const chat = useChat.getState().chats[0];
    expect(chat.drafts).toHaveLength(3);
    const ai = chat.turns.find((t): t is AiTurn => t.role === 'ai')!;
    expect(ai.notes).toContainEqual({ kind: 'written', ok: 2, look: 0, failed: 1 });
  });

  it('New chat reuses an empty one, and opening a saved chat brings back its drafts', async () => {
    const { useChat, chat } = setup();
    useChat.getState().newChat();
    expect(useChat.getState().chats).toHaveLength(1);
    useChat.getState().addReference(EXAMPLE, 'C.ped');
    await useChat.getState().send('');
    const first = chat().id;
    useChat.getState().newChat();
    expect(chat().id).not.toBe(first);
    useChat.getState().openChat(first);
    expect(chat().drafts).toHaveLength(3);
  });
});

describe('the computer\'s own key-point pick (until the AI pick lands)', () => {
  it('reads typed words, abbreviations and 中文, and a reference\'s tag', () => {
    expect(localPick({ text: 'questions on unit tax with a diagram', examples: [] })[0].code).toBe('C.intervention');
    expect(localPick({ text: 'PED with numbers', examples: [] })[0].code).toBe('C.ped');
    expect(localPick({ text: '需求價格彈性', examples: [] })[0].code).toBe('C.ped');
    expect(localPick({ text: '', examples: [EXAMPLE], tagged: { [EXAMPLE.id]: 'C.pes' } })).toEqual([{ code: 'C.pes', reason: '', basis: { kind: 'tag', label: EXAMPLE.label } }]);
    expect(localPick({ text: 'hello', examples: [] })).toEqual([]);
  });
});

describe('paper chats: the editor ✦ Write panel (k-0516 B)', () => {
  it('openPaper starts a chat for the paper, keeps it, and comes back to it after another paper', async () => {
    const { useChat, chat, store } = setup();
    useChat.getState().openPaper('paper-1');
    expect(chat().paper).toBe('paper-1');
    await useChat.getState().send('Write 3 MC questions on price elasticity of demand');
    const first = chat().id;
    useChat.getState().openPaper('paper-2');
    expect(chat().paper).toBe('paper-2');
    expect(chat().id).not.toBe(first);
    useChat.getState().openPaper('paper-1');
    expect(chat().id).toBe(first);
    // A new chat from the panel stays the paper's; the paper survives a reload.
    useChat.getState().newChat();
    expect(chat().paper).toBe('paper-1');
    const saved = JSON.parse(store.data.get(CHATS_KEY) ?? '[]') as unknown[];
    expect(saved.map(readChat).find((c) => c?.id === first)?.paper).toBe('paper-1');
  });

  it('undelivered brings an added draft back to open', async () => {
    const { useChat, chat } = setup();
    useChat.getState().openPaper('paper-1');
    await useChat.getState().send('Write 3 MC questions on price elasticity of demand');
    const [a, b] = chat().drafts;
    useChat.getState().delivered([a.id, b.id]);
    expect(chat().drafts.map((d) => d.state)).toEqual(['added', 'added', 'open']);
    useChat.getState().undelivered([a.id]);
    expect(chat().drafts.map((d) => d.state)).toEqual(['open', 'added', 'open']);
  });

  it('a second storage key keeps the panel’s chats apart from the studio’s', () => {
    const store = memory();
    localChatStorage(store, 'econgen.paperChats.v1').save([{ ...readChat({ v: 1, id: 'x', createdAt: 'a', updatedAt: 'a', refs: [], turns: [{ id: 't', role: 'user', text: 'hi', refs: [] }], drafts: [], settings: {} })!, paper: 'p' }]);
    expect(store.data.has('econgen.paperChats.v1')).toBe(true);
    expect(store.data.has(CHATS_KEY)).toBe(false);
    expect(localChatStorage(store, 'econgen.paperChats.v1').load()[0].paper).toBe('p');
  });
});

describe('kept question and rewrite threads (k-0876 step 1)', () => {
  const question = (id: string, text: string): SavedThread => ({ kind: 'question', questionId: id, worksheetId: 'paper-1', opened: 'modify', turns: [{ id: `${id}t`, who: 'teacher', text }] });
  const rewrite: SavedThread = { kind: 'rewrite', paper: 'paper-1', ids: ['q1', 'q2'], request: { mode: 'reword', focus: '' } };

  it('keepThread puts a thread after that many turns, after threads already kept there, and saves it', async () => {
    const { useChat, chat, store } = setup();
    useChat.getState().openPaper('paper-1');
    await useChat.getState().send('Write 3 MC questions on price elasticity of demand');
    const id = chat().id;
    useChat.getState().keepThread(id, 0, question('a', 'first'), 'Question 1: changed');
    useChat.getState().keepThread(id, 0, rewrite, 'Rewrote 2 questions: 0 accepted');
    useChat.getState().keepThread(id, undefined, question('b', 'last'), 'Question 2: nothing changed');
    const turns = chat().turns;
    expect(turns.map((t) => (t.role === 'ai' && t.thread ? t.thread.kind : t.role))).toEqual(['question', 'rewrite', 'user', 'ai', 'question']);
    expect((turns[4] as AiTurn).notes).toEqual([{ kind: 'reply', text: 'Question 2: nothing changed', draftNo: 0 }]);
    // A thread for a chat that is gone is dropped.
    useChat.getState().keepThread('nope', 0, rewrite, '');
    expect(useChat.getState().chats.some((c) => c.turns.length > 5)).toBe(false);
    const saved = (JSON.parse(store.data.get(CHATS_KEY) ?? '[]') as unknown[]).map(readChat).find((c) => c?.id === id)!;
    expect(saved.turns).toEqual(turns);
  });

  it('readChat drops only the turn of a damaged thread, never the chat', () => {
    const base = { v: 1, id: 'x', createdAt: 'a', updatedAt: 'a', refs: [], drafts: [], settings: {} };
    const ai = (thread: unknown, id: string) => ({ id, role: 'ai', steps: [], notes: [], draftIds: [], thread });
    const chat = readChat({
      ...base,
      turns: [
        { id: 'u', role: 'user', text: 'hi', refs: [] },
        ai(question('a', 'ok'), 'good'),
        ai({ kind: 'question', questionId: 'a' }, 'no-turns'),
        ai({ kind: 'rewrite', paper: 'p', ids: [3], request: { mode: 'reword' } }, 'bad-ids'),
        ai({ kind: 'later', anything: true }, 'unknown-kind'),
        ai(rewrite, 'good-rewrite'),
      ],
    })!;
    expect(chat.turns.map((t) => t.id)).toEqual(['u', 'good', 'good-rewrite']);
  });
});

describe('chats saved by a published build (k-0876 step 1)', () => {
  it('every chat v1.0.0-beta.1 saved opens: its drafts, its long question, its question back', () => {
    // Written by v1.0.0-beta.1's own code (scripts/paper-chats-release.test.ts); frozen.
    const chats = (betaChats as unknown[]).map(readChat);
    expect(chats.every((c) => c !== undefined)).toBe(true);
    const mc = chats.find((c) => c?.paper === 'release-paper-mc')!;
    const lq = chats.find((c) => c?.paper === 'release-paper-lq')!;
    expect(mc.turns).toHaveLength(8);
    expect(mc.drafts.map((d) => [d.state, d.older.length])).toEqual([['added', 0], ['open', 0], ['open', 2]]);
    expect(mc.turns.some((t) => t.role === 'ai' && t.ask?.kind === 'which')).toBe(true);
    expect(lq.longDrafts).toHaveLength(1);
    expect(summaryOf(mc)).toMatchObject({ title: 'Write 3 MC questions on price elasticity of demand', drafts: 3, added: 1, changed: 0 });
    // Nothing of an old chat is a kept thread.
    expect(chats.flatMap((c) => c!.turns).some((t) => t.role === 'ai' && t.thread)).toBe(false);
  });

  it('v1.0.0-beta.1 opens a chat with kept threads, keeps each thread untouched for its next save, and shows their words', () => {
    expect(releaseReads.releases.map((r) => r.tag)).toEqual(['v1.0.0-beta.1']);
    const sample = (threadSample as unknown[]).map(readChat)[0]!;
    for (const release of releaseReads.releases) {
      expect(release, release.tag).toMatchObject({ opens: true, turns: sample.turns.map((t) => t.id), threadsKept: [true, true] });
      expect(release.shows, release.tag).toEqual(['Two on elasticity', 'Question 3: changed', 'Rewrote 2 questions: 1 accepted']);
    }
  });

  it('this build reads the kept threads as saved', () => {
    const raw = (threadSample as Array<{ turns: unknown[] }>)[0];
    const chat = readChat(raw)!;
    expect(chat.turns).toEqual(raw.turns);
    expect(chat.turns.map((t) => (t.role === 'ai' ? t.thread?.kind : 'user'))).toEqual(['user', 'question', 'rewrite']);
    expect(summaryOf(chat)).toMatchObject({ title: 'Two on elasticity', changed: 2 });
  });
});

describe('plan turns: read first (k-0876 step 3)', () => {
  const plan: SavedPlan = { text: 'pie chart', attached: [], others: [], by: 'rules', state: 'reading' };

  it('addPlan puts the words and a plan turn in the open chat; setPlan moves it on, with words for an older build and the read\'s error', () => {
    const { useChat, chat, store } = setup();
    useChat.getState().openPaper('paper-1');
    const id = useChat.getState().addPlan('pie chart', plan, 'Reading your message…')!;
    expect(chat().turns.map((t) => t.role)).toEqual(['user', 'ai']);
    expect(chat().turns[0]).toMatchObject({ role: 'user', text: 'pie chart' });
    expect(chat().turns[1]).toMatchObject({ id, plan, notes: [{ kind: 'reply', text: 'Reading your message…', draftNo: 0 }] });
    useChat.getState().setPlan(id, { state: 'waiting', plan: { kind: 'new', qtype: 'mc', count: 1 } }, { said: 'Write 1 new MC' });
    expect((chat().turns[1] as AiTurn).plan).toMatchObject({ state: 'waiting', plan: { kind: 'new' }, text: 'pie chart' });
    expect((chat().turns[1] as AiTurn).notes).toEqual([{ kind: 'reply', text: 'Write 1 new MC', draftNo: 0 }]);
    const error = aiErrorInfo('network', 'mentor');
    useChat.getState().setPlan(id, { state: 'dropped' }, { error });
    expect((chat().turns[1] as AiTurn).error).toEqual(error);
    useChat.getState().setPlan(id, { state: 'reading' }, { error: null });
    expect((chat().turns[1] as AiTurn).error).toBeUndefined();
    // A turn that is no plan is never touched.
    useChat.getState().setPlan(chat().turns[0].id, { state: 'went' });
    expect(chat().turns[0]).toMatchObject({ role: 'user', text: 'pie chart' });
    const saved = (JSON.parse(store.data.get(CHATS_KEY) ?? '[]') as unknown[]).map(readChat).find((c) => c?.id === chat().id)!;
    expect(saved.turns).toEqual(chat().turns);
  });

  it('runPlanned: new questions or a draft changed as read, the words not repeated when quiet', async () => {
    const { useChat, chat, calls } = setup();
    useChat.getState().openPaper('paper-1');
    useChat.getState().addPlan('Write MC on elasticity', plan, '');
    await useChat.getState().runPlanned({ kind: 'new' }, 'Write MC on elasticity', { quiet: true });
    expect(calls.writes).toHaveLength(1);
    expect(chat().turns.filter((t) => t.role === 'user')).toHaveLength(1);
    expect(chat().drafts).toHaveLength(3);
    const draft = chat().drafts[0];
    await useChat.getState().runPlanned({ kind: 'change', draftIds: [draft.id], how: 'harder', parts: [] }, 'harder', { quiet: true });
    expect(calls.refines.at(-1)?.refinement).toEqual({ kind: 'harder' });
    expect(chat().turns.filter((t) => t.role === 'user')).toHaveLength(1);
    // A typed change with its parts; not quiet: the words are the teacher's bubble.
    await useChat.getState().runPlanned({ kind: 'change', draftIds: [draft.id], how: 'change', parts: ['options'] }, 'make the options about rice instead of wheat', {});
    expect(calls.refines.at(-1)?.refinement).toEqual({ kind: 'change', text: 'make the options about rice instead of wheat', parts: ['options'] });
    expect(chat().turns.filter((t) => t.role === 'user')).toHaveLength(2);
    // Quiet is for one run only: a plain send after it shows its words.
    await useChat.getState().send('Write 1 MC on supply', undefined, { asNew: true });
    expect(chat().turns.filter((t) => t.role === 'user').at(-1)).toMatchObject({ text: 'Write 1 MC on supply' });
  });

  it('readChat drops only the turn of a damaged plan, never the chat', () => {
    const base = { v: 1, id: 'x', createdAt: 'a', updatedAt: 'a', refs: [], drafts: [], settings: {} };
    const ai = (p: unknown, id: string) => ({ id, role: 'ai', steps: [], notes: [], draftIds: [], plan: p });
    const chat = readChat({
      ...base,
      turns: [
        { id: 'u', role: 'user', text: 'hi', refs: [] },
        ai(plan, 'good'),
        ai({ ...plan, state: 'later' }, 'bad-state'),
        ai({ ...plan, attached: [{ kind: 'question' }] }, 'bad-target'),
        ai({ ...plan, plan: { kind: 'someday' } }, 'bad-kind'),
        ai({ ...plan, others: 'x' }, 'bad-others'),
      ],
    })!;
    expect(chat.turns.map((t) => t.id)).toEqual(['u', 'good']);
  });

  it('v1.0.0-beta.1 opens a chat with plan turns, keeps each plan untouched for its next save, and shows their words', () => {
    const sample = (planSample as unknown[]).map(readChat)[0]!;
    for (const release of releaseReads.releases) {
      expect(release.plans, release.tag).toEqual({
        opens: true,
        turns: sample.turns.map((t) => t.id),
        plansKept: [true, true, true],
        shows: ['Done: Make Q2 harder', 'What would you like me to do with Q3?', 'Not done: Write 1 new MC like Q1'],
      });
    }
  });

  it('this build reads the plan turns as saved; a step 3 new explanation (one `target`) reads as a list of one (step 4)', () => {
    const raw = (planSample as Array<{ turns: unknown[] }>)[0];
    const chat = readChat(raw)!;
    // Since step 4 an explanation plan names `targets` (several MCs at once): the only change.
    const asList = (p: Record<string, unknown>) => (p.kind === 'explanation' && 'target' in p ? (({ target, ...rest }) => ({ ...rest, targets: [target] }))(p) : p);
    const upgraded = JSON.parse(JSON.stringify(raw.turns), (key, value) => (value && typeof value === 'object' && !Array.isArray(value) && value.kind === 'explanation' ? asList(value) : value));
    expect(JSON.stringify(raw.turns)).toContain('"kind":"explanation","target"');
    expect(chat.turns).toEqual(upgraded);
    expect(chat.turns.map((t) => (t.role === 'ai' ? t.plan?.state : 'user'))).toEqual(['user', 'went', 'user', 'waiting', 'user', 'dropped']);
  });
});

describe('the rest of the plans (k-0876 step 4)', () => {
  const brief = (no: number): DraftBrief => ({ no, stem: `Stem ${no}`, statements: [], options: ['A', 'B', 'C', 'D'], answer: 'B', table: false, diagram: false, state: 'added', explanation: 'Because…' });
  const answered = (reply: string): StudioEngine['pick'] => async () => ({ ok: true, picks: [], usage: usageOf(), model: 'm', turn: { intent: 'ask', drafts: [3], how: 'change', parts: [], reply } });

  it('an answer about the paper\'s questions: the answer read (no key point, no syllabus), its reply in the chat, nothing written', async () => {
    const { useChat, chat, lastAi, calls } = setup({ pick: answered('B is right: demand falls as the price rises.') });
    useChat.getState().openPaper('paper-1');
    useChat.getState().addPlan('why B?', { text: 'why B?', attached: [], others: [], by: 'rules', state: 'went' }, '');
    await useChat.getState().runPlanned({ kind: 'answer', about: [brief(3), brief(4)], target: 3, none: 'No answer.' }, 'why B?', { quiet: true });
    expect(calls.picks).toHaveLength(1);
    expect(calls.picks[0]).toMatchObject({ text: 'why B?', examples: [], drafts: [brief(3), brief(4)], recent: [], target: 3, picks: false });
    expect(calls.writes).toHaveLength(0);
    // The words were above the plan card already: one user turn in all.
    expect(chat().turns.filter((t) => t.role === 'user')).toHaveLength(1);
    expect(lastAi().notes).toEqual([{ kind: 'reply', text: 'B is right: demand falls as the price rises.', draftNo: 3 }]);
    expect(lastAi().steps).toEqual([]);
    expect(chat().drafts).toHaveLength(0);
    expect(useChat.getState().run).toBeUndefined();
  });

  it('an answer that comes back as no answer says so in the words it was given', async () => {
    const { useChat, lastAi } = setup({ pick: answered('') });
    useChat.getState().openPaper('paper-1');
    await useChat.getState().runPlanned({ kind: 'answer', about: [brief(3)], target: 3, none: 'No answer came back.' }, 'why B?');
    expect(lastAi().notes).toEqual([{ kind: 'reply', text: 'No answer came back.', draftNo: 3 }]);
  });

  it('an answer read that says the words want a change (k-0964): the change\'s plan card waits for Go in the reply\'s place', async () => {
    // The 18 Dec export: "Help me to modify the option D text too…", planned as an answer about Q16.
    const edit: StudioEngine['pick'] = async () => ({ ok: true, picks: [], usage: usageOf(), model: 'm', turn: { intent: 'edit', drafts: [16], how: 'change', parts: ['options'], reply: '' } });
    const { useChat, lastAi, calls } = setup({ pick: edit });
    useChat.getState().openPaper('paper-1');
    const target = { kind: 'question' as const, questionId: 'q16', number: '16' };
    const seen: TurnRead[] = [];
    const instead = (read: TurnRead) => {
      seen.push(read);
      const plan: SavedPlan = { text: 'modify D', attached: [target], plan: { kind: 'change', target, how: read.how, parts: read.parts }, others: [{ kind: 'answer', targets: [target] }], by: 'main', state: 'waiting' };
      return { plan, said: 'Change Q16 (options)' };
    };
    await useChat.getState().runPlanned({ kind: 'answer', about: [brief(16)], target: 16, none: 'No answer came back.', instead }, 'modify D');
    expect(seen).toEqual([{ intent: 'edit', drafts: [16], how: 'change', parts: ['options'], reply: '' }]);
    expect(lastAi().plan).toMatchObject({ state: 'waiting', plan: { kind: 'change', target, parts: ['options'] } });
    expect(lastAi().notes).toEqual([{ kind: 'reply', text: 'Change Q16 (options)', draftNo: 0 }]);
    // Nothing changed unasked: the change runs only on Go.
    expect(calls.writes).toHaveLength(0);
    expect(calls.refines).toHaveLength(0);
    // An answer still answers; with no plan to offer, "no answer" as before.
    const again = setup({ pick: answered('Because D is a consumer good.') });
    again.useChat.getState().openPaper('paper-2');
    await again.useChat.getState().runPlanned({ kind: 'answer', about: [brief(3)], target: 3, none: 'No answer came back.', instead }, 'why D?');
    expect(again.lastAi().notes).toEqual([{ kind: 'reply', text: 'Because D is a consumer good.', draftNo: 3 }]);
    expect(again.lastAi().plan).toBeUndefined();
    const none = setup({ pick: edit });
    none.useChat.getState().openPaper('paper-3');
    await none.useChat.getState().runPlanned({ kind: 'answer', about: [brief(3)], target: 3, none: 'No answer came back.', instead: () => undefined }, 'modify D');
    expect(none.lastAi().notes).toEqual([{ kind: 'reply', text: 'No answer came back.', draftNo: 3 }]);
  });

  it('what a reply actually cost: each call\'s charge from Mentor\'s receipt, summed on the turn and saved; none on an own key', async () => {
    const charges = [1.25, 3.5];
    const client = { complete: async () => ({ text: '', finish: 'stop', dialect: 'gemini-jsonSchema', model: 'm', ms: 1, charged: charges.shift() }) as CompletionResult } as unknown as AiClient;
    const pick: StudioEngine['pick'] = async (input, deps) => {
      await deps.client.complete({} as never);
      await deps.client.complete({} as never);
      return answered('Yes.')(input, deps, new AbortController().signal);
    };
    const { useChat, chat, lastAi, store } = setup({ pick, client });
    useChat.getState().openPaper('paper-1');
    await useChat.getState().runPlanned({ kind: 'answer', about: [brief(3)], target: 3, none: '' }, 'is Q3 fine?');
    expect(lastAi().spent).toBe(4.75);
    const saved = (JSON.parse(store.data.get(CHATS_KEY) ?? '[]') as unknown[]).map(readChat).find((c) => c?.id === chat().id)!;
    expect((saved.turns.at(-1) as AiTurn).spent).toBe(4.75);
    // An own key: no receipts, nothing on the turn.
    const own = { complete: async () => ({ text: '', finish: 'stop', dialect: 'gemini-jsonSchema', model: 'm', ms: 1 }) as CompletionResult } as unknown as AiClient;
    const second = setup({ pick, client: own });
    second.useChat.getState().openPaper('paper-2');
    await second.useChat.getState().runPlanned({ kind: 'answer', about: [brief(3)], target: 3, none: '' }, 'is Q3 fine?');
    expect(second.lastAi().spent).toBeUndefined();
  });

  it('new questions run as the plan read them: MC whatever ⚙ is pinned to (the card can flip it)', async () => {
    const { useChat, calls } = setup();
    useChat.getState().openPaper('paper-1');
    useChat.getState().setSettings({ kind: 'lq' });
    await useChat.getState().runPlanned({ kind: 'new', qtype: 'mc', count: 3 }, 'Write MC on elasticity');
    expect(calls.writes).toHaveLength(1);
  });

  it('a New plan\'s level (k-0908: "for my weaker students") writes that request at it; ⚙ stays as set, and Try again keeps it', async () => {
    let fail = true;
    const { useChat, chat, calls } = setup({
      write: async () => {
        if (fail) {
          fail = false;
          return { ok: false, error: aiErrorInfo('network', 'gemini'), usage: usageOf() };
        }
        return okOutcome([studioDraft('lv1')]);
      },
    });
    useChat.getState().openPaper('paper-1');
    useChat.getState().setSettings({ level: 'harder' });
    await useChat.getState().runPlanned({ kind: 'new', qtype: 'mc', count: 1, level: 'easier' }, 'Write 1 MC on elasticity for weaker students');
    expect(calls.writes.at(-1)?.level).toBe('easier');
    expect(chat().settings.level).toBe('harder');
    const failed = [...chat().turns].reverse().find((t): t is AiTurn => t.role === 'ai')!;
    expect(failed.error).toBeDefined();
    await useChat.getState().retry(failed.id);
    expect(calls.writes.at(-1)?.level).toBe('easier');
    // No level in the plan: ⚙'s.
    await useChat.getState().runPlanned({ kind: 'new', qtype: 'mc', count: 1 }, 'Write 1 MC on supply');
    expect(calls.writes.at(-1)?.level).toBe('harder');
  });

  it('a planned New run keeps the references it was sent with (k-0908): the "like Q2" chip can leave the box at Go, and Try again sends it again', async () => {
    let fail = true;
    const { useChat, chat, calls } = setup({
      write: async () => {
        if (fail) {
          fail = false;
          return { ok: false, error: aiErrorInfo('network', 'gemini'), usage: usageOf() };
        }
        return okOutcome([studioDraft('lk1')]);
      },
    });
    useChat.getState().openPaper('paper-1');
    expect(useChat.getState().addReference(EXAMPLE, 'C.ped')).toBe(true);
    const ran = useChat.getState().runPlanned({ kind: 'new', qtype: 'mc', count: 1 }, 'one more like Q2');
    // Go takes the plan's reference out of the box straight after it sent the run.
    useChat.getState().removeReference(EXAMPLE.id);
    await ran;
    expect(chat().refs).toEqual([]);
    expect(calls.picks.at(-1)?.examples.map((e) => e.id)).toEqual([EXAMPLE.id]);
    expect(calls.writes.at(-1)?.examples.map((e) => e.id)).toEqual([EXAMPLE.id]);
    const failed = [...chat().turns].reverse().find((t): t is AiTurn => t.role === 'ai')!;
    expect(failed.error).toBeDefined();
    expect(chat().turns.find((t) => t.role === 'user')).toMatchObject({ refs: [EXAMPLE.label] });
    await useChat.getState().retry(failed.id);
    expect(calls.writes.at(-1)?.examples.map((e) => e.id)).toEqual([EXAMPLE.id]);
    expect(chat().drafts).toHaveLength(1);
  });

  it('Go takes every chip out of the box (k-0901: a past-paper reference stayed): the MC run still writes like both kinds, Try again too', async () => {
    let fail = true;
    const { useChat, chat, calls } = setup({
      write: async () => {
        if (fail) {
          fail = false;
          return { ok: false, error: aiErrorInfo('network', 'gemini'), usage: usageOf() };
        }
        return okOutcome([studioDraft('cl1')]);
      },
    });
    useChat.getState().openPaper('paper-1');
    const past = { ...EXAMPLE, id: 'DSE2018/P1/Q18', label: 'HKDSE 2018 Paper 1 Q18' };
    expect(useChat.getState().addReference(past, 'C.ped')).toBe(true);
    // An LQ reference in the box too (only ⚙'s LQ chats add them; set here directly).
    const lq = { example: { id: 'mine:p/q9', from: 'mine' as const, label: 'My mock · Q9', question: createStructuredQuestion(), marks: 8 }, who: 'you' as const };
    useChat.setState({ chats: useChat.getState().chats.map((c) => (c.id === chat().id ? { ...c, longRefs: [lq] } : c)) });
    const ran = useChat.getState().runPlanned({ kind: 'new', qtype: 'mc', count: 1 }, 'a price ceiling question with a table');
    useChat.getState().clearReferences();
    expect(chat().refs).toEqual([]);
    expect(chat().longRefs).toBeUndefined();
    await ran;
    expect(chat().turns.find((t) => t.role === 'user')).toMatchObject({ refs: [past.label, lq.example.label] });
    expect(calls.picks.at(-1)?.examples.map((e) => e.id)).toEqual([past.id]);
    expect(calls.picks.at(-1)?.longReferences?.map((r) => r.label)).toEqual([lq.example.label]);
    expect(calls.writes.at(-1)?.longReferences?.map((r) => r.label)).toEqual([lq.example.label]);
    const failed = [...chat().turns].reverse().find((t): t is AiTurn => t.role === 'ai')!;
    expect(failed.error).toBeDefined();
    await useChat.getState().retry(failed.id);
    expect(calls.writes.at(-1)?.examples.map((e) => e.id)).toEqual([past.id]);
    expect(calls.writes.at(-1)?.longReferences?.map((r) => r.label)).toEqual([lq.example.label]);
    expect(chat().drafts).toHaveLength(1);
    expect(chat().refs).toEqual([]);
  });

  it('one more like a draft at the plan\'s level (k-0908) asks the engine for Another at it', async () => {
    const { useChat, chat, calls } = setup();
    useChat.getState().openPaper('paper-1');
    await useChat.getState().runPlanned({ kind: 'new', qtype: 'mc', count: 1 }, 'Write MC on elasticity');
    const draft = chat().drafts[0];
    await useChat.getState().runPlanned({ kind: 'change', draftIds: [draft.id], how: 'another', parts: [], level: 'easier' }, 'an easier one like Q3 (draft)');
    expect(calls.refines.at(-1)?.refinement).toEqual({ kind: 'another', level: 'easier' });
    await useChat.getState().runPlanned({ kind: 'change', draftIds: [draft.id], how: 'another', parts: [] }, 'one more like Q3 (draft)');
    expect(calls.refines.at(-1)?.refinement).toEqual({ kind: 'another' });
  });

  it('⚙ New questions: Auto is no pin; MC and LQ pins are kept when saved', () => {
    const { useChat, chat } = setup();
    useChat.getState().openPaper('paper-1');
    const read = () => readChat(JSON.parse(JSON.stringify(chat())))!;
    expect(chat().settings.kind).toBeUndefined();
    useChat.getState().setSettings({ kind: 'mc' });
    expect(read().settings.kind).toBe('mc');
    useChat.getState().setSettings({ kind: 'lq' });
    expect(read().settings.kind).toBe('lq');
    useChat.getState().setSettings({ kind: undefined });
    expect(read().settings.kind).toBeUndefined();
  });

  it('a damaged plan (no questions to run it on) drops only its own turn', () => {
    const { useChat, chat } = setup();
    useChat.getState().openPaper('paper-1');
    useChat.getState().addPlan('x', { text: 'x', attached: [], others: [], by: 'jev', state: 'waiting', plan: { kind: 'wording', targets: [] } }, '');
    const raw = JSON.parse(JSON.stringify(chat()));
    raw.turns[1].plan.plan = { kind: 'explanation' };
    const back = readChat(raw)!;
    expect(back.turns.map((t) => t.role)).toEqual(['user']);
  });
});

describe('engine k-0520 in the chat', () => {
  it('a follow-up sends the chat’s key point to the pick', async () => {
    const { useChat, calls } = setup();
    await useChat.getState().send('Write 3 MC questions on price elasticity of demand');
    expect(calls.picks[0].current).toBeUndefined();
    await useChat.getState().send('the same in Chinese');
    expect(calls.picks[1].current?.[0]).toBe(calls.writes[0].keyPoint);
  });
});
