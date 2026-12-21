import { describe, expect, it } from 'vitest';
import { aiErrorInfo } from '@/ai/errors';
import { presetFor } from '@/ai/providers';
import type { AiClient, CompletionRequest, CompletionResult } from '@/ai/types';
import type { LanguageMode } from '@/model/types';
import { EMPTY_CORPUS } from '@/questionStudio/nearCopy';
import { EXAMPLE, INVENTED, solver, writeReply } from '@/questionStudio/fixtures';
import type { StudioEnv } from '@/questionStudio/session';
import type { SourceQuestion } from '@/questionStudio/types';
import { CARD_TASK_MARKER } from '@/twins/card';
import { twinPaperName } from '@/twins/build';
import { createTwinStore, MAX_SET } from './twinStore';

// Invented questions only (plan § 6): the bank's labels are made up and never leave the computer.
const source = (n: number): SourceQuestion => ({ ...EXAMPLE, id: `own:doc/q${n}`, label: `Mock ${n}` });
const cardReply = (req: CompletionRequest) => {
  const asked = (JSON.parse(req.turns.at(-1)!.content) as { questions: Array<{ n: number }> }).questions;
  return JSON.stringify({ cards: asked.map((q) => ({ n: q.n, code: 'C.ped', concept: { en: 'elasticity from the % changes', zh: '由百分比變動計算彈性' }, traps: [] })) });
};

/** A relay that answers each kind of request by what it is, charging 3 credits a call. */
function relay({ cards = true }: { cards?: boolean } = {}) {
  const requests: CompletionRequest[] = [];
  let written = 0;
  const solve = solver();
  const reply = (text: string): CompletionResult => ({ text, finish: 'stop', dialect: 'openai-jsonSchema', model: 'fake', ms: 1, charged: 3 });
  const client: AiClient = {
    async complete(req) {
      requests.push(req);
      if (req.system.startsWith(CARD_TASK_MARKER)) return reply(cards ? cardReply(req) : 'nonsense');
      if (req.feature === 'studio.solve') return reply(solve(req));
      written += 1;
      return reply(writeReply([INVENTED[(written - 1) % INVENTED.length]]));
    },
    listModels: async () => [],
  };
  return { client, requests };
}

const envOf = (client: AiClient): StudioEnv['resolve'] => async () => ({
  ok: true,
  deps: { client, preset: presetFor('gemini'), glossary: null, corpus: EMPTY_CORPUS },
  compared: { past: 0, mine: 0 },
});
const storeOf = (client: AiClient, language: () => LanguageMode = () => 'en') => createTwinStore({ resolve: envOf(client) }, language);
const kinds = (requests: CompletionRequest[]) => requests.map((r) => (r.system.startsWith(CARD_TASK_MARKER) ? 'cards' : r.feature));

describe('the Twin set store (k-0983)', () => {
  it('keeps the picked questions in the teacher\'s order: add once, move, remove, at most MAX_SET', () => {
    const store = storeOf(relay().client);
    const s = store.getState();
    expect(s.add(source(1), 'C.ped')).toBe('added');
    expect(s.add(source(1), 'C.ped')).toBe('already');
    s.add(source(2));
    s.add(source(3));
    s.move('own:doc/q3', -1);
    expect(store.getState().entries.map((e) => e.original.id)).toEqual(['own:doc/q1', 'own:doc/q3', 'own:doc/q2']);
    s.move('own:doc/q1', -1);
    expect(store.getState().entries[0].original.id).toBe('own:doc/q1');
    s.remove('own:doc/q3');
    expect(s.has('own:doc/q3')).toBe(false);
    for (let n = 10; store.getState().entries.length < MAX_SET; n++) s.add(source(n));
    expect(s.add(source(999))).toBe('full');
    s.clear();
    expect(store.getState()).toMatchObject({ step: 'pick', entries: [], spent: 0 });
  });

  it('a new set starts in the paper language Settings has when its first question is added', () => {
    let paper: LanguageMode = 'en';
    const store = storeOf(relay().client, () => paper);
    paper = 'zh';
    store.getState().add(source(1));
    expect(store.getState().options.language).toBe('zh');
    paper = 'bilingual';
    store.getState().add(source(2));
    expect(store.getState().options.language).toBe('zh');
  });

  it('Set up reads every card in one request and stops there to show them (u-khma), writing nothing', async () => {
    const { client, requests } = relay();
    const store = storeOf(client);
    store.getState().add(source(1));
    store.getState().add(source(2), 'C.ped');
    await store.getState().setUp();
    const s = store.getState();
    expect(s.step).toBe('setup');
    expect(s.busy).toBeUndefined();
    expect(kinds(requests)).toEqual(['cards']);
    expect(s.entries.map((e) => [e.cardState, e.card.keyPoint])).toEqual([
      ['read', 'C.ped'],
      ['read', 'C.ped'],
    ]);
    expect(s.spent).toBe(3);
    expect(JSON.stringify(requests)).not.toContain('Mock 1');
  });

  it('Write writes one twin per question, counts what Mentor charged, and Build takes only the accepted ones in order', async () => {
    const { client, requests } = relay();
    const store = storeOf(client);
    for (const n of [1, 2, 3]) store.getState().add(source(n), 'C.ped');
    await store.getState().setUp();
    await store.getState().write();
    const s = store.getState();
    expect(s.step).toBe('review');
    expect(s.busy).toBeUndefined();
    expect(kinds(requests).filter((k) => k === 'studio.write')).toHaveLength(3);
    expect(s.entries.every((e) => e.twin.state === 'done' && e.twin.draft && e.twin.verdict)).toBe(true);
    expect(s.spent).toBe(3 * requests.length);
    expect(s.accepted()).toEqual([]);
    s.decide('own:doc/q3', 'accepted');
    s.decide('own:doc/q1', 'accepted');
    s.decide('own:doc/q2', 'rejected');
    expect(store.getState().accepted().map((a) => a.draft.id)).toEqual([store.getState().entries[0].twin.draft!.id, store.getState().entries[2].twin.draft!.id]);
    // Every twin went out in the Twin set mode, its original as the one example.
    for (const r of requests.filter((x) => x.feature === 'studio.write')) expect(r.system).toContain('twin');
  });

  it('"Write straight away next time" goes from Set up to the twins without stopping', async () => {
    const { client, requests } = relay();
    const store = storeOf(client);
    store.getState().setOptions({ writeAtOnce: true });
    try {
      // A saved choice: the next set starts with it too.
      expect(storeOf(client).getState().options.writeAtOnce).toBe(true);
      store.getState().add(source(1), 'C.ped');
      await store.getState().setUp();
      expect(store.getState().step).toBe('review');
      expect(kinds(requests)[0]).toBe('cards');
      expect(kinds(requests)).toContain('studio.write');
    } finally {
      store.getState().setOptions({ writeAtOnce: false });
    }
  });

  it('a card the AI could not read falls back to the question\'s own key point; with none, its twin fails and says why', async () => {
    const { client, requests } = relay({ cards: false });
    const store = storeOf(client);
    store.getState().add(source(1), 'C.ped');
    store.getState().add(source(2));
    await store.getState().setUp();
    const [filed, unfiled] = store.getState().entries;
    expect(filed).toMatchObject({ cardState: 'computer', card: { keyPoint: 'C.ped' } });
    expect(unfiled).toMatchObject({ cardState: 'computer', card: { keyPoint: '' } });
    await store.getState().write();
    const [one, two] = store.getState().entries;
    expect(one.twin.state).toBe('done');
    expect(two.twin).toMatchObject({ state: 'failed', error: 'noKeyPoint' });
    expect(kinds(requests).filter((k) => k === 'studio.write')).toHaveLength(1);
  });

  it('a teacher\'s change to a card is theirs, and goes with the twin\'s request', async () => {
    const { client, requests } = relay();
    const store = storeOf(client);
    store.getState().add(source(1), 'C.ped');
    await store.getState().setUp();
    store.getState().editCard('own:doc/q1', { note: 'We drew the arc in class.' });
    await store.getState().write();
    expect(store.getState().entries[0].twin.request?.note).toBe('We drew the arc in class.');
    expect(requests.find((r) => r.feature === 'studio.write')!.turns.at(-1)!.content).toContain('We drew the arc in class.');
  });

  it('Another writes a new twin of one question, told to differ from the one before', async () => {
    const { client, requests } = relay();
    const store = storeOf(client);
    store.getState().add(source(1), 'C.ped');
    await store.getState().setUp();
    await store.getState().write();
    const first = store.getState().entries[0].twin.draft!;
    await store.getState().another('own:doc/q1');
    const twin = store.getState().entries[0].twin;
    expect(twin.earlier.map((d) => d.id)).toEqual([first.id]);
    expect(twin.draft!.id).not.toBe(first.id);
    expect(twin.decision).toBe('open');
    expect(kinds(requests).filter((k) => k === 'studio.write')).toHaveLength(2);
  });

  it('a provider that cannot be set up shows on the set, writes nothing and leaves nothing stuck', async () => {
    const store = createTwinStore({ resolve: async () => ({ ok: false, error: aiErrorInfo('notConfigured', 'gemini') }) });
    store.getState().add(source(1), 'C.ped');
    await store.getState().setUp();
    await store.getState().write();
    const s = store.getState();
    expect(s.error?.kind).toBe('notConfigured');
    expect(s.busy).toBeUndefined();
    expect(s.entries[0].twin.state).toBe('idle');
  });
});

describe('twinPaperName', () => {
  it('names the new worksheet in the paper\'s language (it prints)', () => {
    expect(twinPaperName('en')).toBe('Twin set');
    expect(twinPaperName('zh')).toBe('變式題');
    expect(twinPaperName('bilingual')).toBe('Twin set 變式題');
  });
});
