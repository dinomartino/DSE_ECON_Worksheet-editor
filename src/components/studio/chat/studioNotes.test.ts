import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearDialectCache, createClient } from '@/ai/client';
import { fakeFetch, instantDeps } from '@/ai/fakeFetch';
import { MENTOR_MODEL, PRESETS, presetFor } from '@/ai/providers';
import { ITEMS_SCHEMA } from '@/ai/schema';
import type { AiClient, AiFeature, CompletionRequest, ProviderConfig } from '@/ai/types';
import { EXAMPLE, okOutcome, studioDraft } from '@/questionStudio/fixtures';
import { studioGrounding } from '@/questionStudio/grounding';
import { EMPTY_CORPUS } from '@/questionStudio/nearCopy';
import type { StudioEnv } from '@/questionStudio/session';
import type { StudioRequest } from '@/questionStudio/types';
import { NOTES_SETTINGS } from '@/settings/grounding';
import { appSettings } from '@/settings/store';
import { localChatStorage } from './chatStorage';
import { createChatStore } from './chatStore';
import type { AiTurn, Chat } from './chatTypes';
import { computerPick, type StudioEngine } from './engine';

/** k-0819 (u-prf5): "Use my notes" in the ✦ Write tab's studio chat, as in Draft this question (k-0812). */

const allowed: ProviderConfig = { provider: 'mentor', apiKey: 'dsm_token', model: MENTOR_MODEL, baseUrl: PRESETS.mentor.baseUrl, grounding: true };
const answer = (passages: number) => ({
  status: 200,
  body: {
    response: { candidates: [{ content: { parts: [{ text: '{"items":[]}' }] }, finishReason: 'STOP' }] },
    mentor: { requestId: 'r1', model: 'gemini-4-hydrogen', charged: 3, balance: 100, estimated: false, grounding: { status: 'used', passages } },
  },
});
const req = (feature: AiFeature): CompletionRequest => ({
  system: 'S',
  turns: [{ role: 'user', content: 'hi' }],
  schema: ITEMS_SCHEMA,
  maxOutputTokens: 100,
  feature,
  requestKey: `k0819-${feature}`,
  signal: new AbortController().signal,
});

const REQUEST: StudioRequest = {
  keyPoint: 'C.ped',
  points: [],
  examples: [],
  count: 1,
  level: 'same',
  shape: 'any',
  sides: ['en'],
  note: 'use property prices',
};

beforeEach(() => {
  clearDialectCache();
  appSettings.reset(NOTES_SETTINGS);
});
afterEach(() => appSettings.reset(NOTES_SETTINGS));

describe('studioGrounding: what the studio searches the notes with', () => {
  it("the change's words, the brief, the concept and the named key point(s); real key point codes only", () => {
    const ask = studioGrounding({ ...REQUEST, alsoKeyPoints: ['C.pes', 'Z.nope'], concept: { en: 'total revenue test', zh: '總收入' } }, 'make it about rent');
    expect(ask?.query.split('\n')).toEqual(['make it about rent', 'use property prices', 'total revenue test', expect.stringMatching(/^C\.ped · \S/), expect.stringMatching(/^C\.pes · \S/), 'Z.nope']);
    expect(ask?.keyPoints).toEqual(['C.ped', 'C.pes']);
  });

  it("names the key point in the paper's first language", () => {
    const zh = studioGrounding({ ...REQUEST, note: '', sides: ['zh', 'en'] });
    expect(zh?.query).toMatch(/^C\.ped · [^A-Za-z]/);
  });

  it('nothing to search with: null', () => {
    expect(studioGrounding({ ...REQUEST, keyPoint: '', note: ' ' })).toBeNull();
  });
});

describe('the studio chat grounds its drafting only, and only while "Use my notes" is on', () => {
  /** An engine whose write and refine each send one drafting request and one solve, through the client it is given. */
  function setup() {
    const { fetch, calls } = fakeFetch([answer(3), answer(3), answer(2), answer(2)]);
    const client: AiClient = createClient(allowed, instantDeps(fetch).deps);
    const both = async (c: AiClient) => {
      await c.complete(req('studio.write'));
      await c.complete(req('studio.solve'));
    };
    let n = 0;
    const engine: StudioEngine = {
      pick: async (input) => computerPick(input),
      write: async (request, deps) => {
        await both(deps.client);
        return okOutcome(Array.from({ length: request.count }, () => studioDraft(`d${++n}`)));
      },
      refine: async (_request, _target, _refinement, _others, deps) => {
        await both(deps.client);
        return okOutcome([studioDraft(`r${++n}`)]);
      },
    };
    const env: StudioEnv = {
      resolve: async () => ({ ok: true, deps: { client, preset: presetFor('mentor'), glossary: null, corpus: EMPTY_CORPUS }, compared: { past: 10, mine: 0 } }),
      references: async () => [],
    };
    const data = new Map<string, string>();
    const storage = localChatStorage({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) });
    const useChat = createChatStore({ env, engine, storage, language: () => 'en', initialSettings: { count: 1 } });
    const chat = () => useChat.getState().chats.find((c) => c.id === useChat.getState().activeId) as Chat;
    const lastAi = () => [...chat().turns].reverse().find((t): t is AiTurn => t.role === 'ai') as AiTurn;
    return { useChat, chat, lastAi, calls };
  }

  it('on (the default): the write request carries grounding, the solve does not, and the reply says how many passages', async () => {
    const { useChat, lastAi, calls } = setup();
    useChat.getState().addReference(EXAMPLE, 'C.ped');
    await useChat.getState().send('');
    expect(calls[0].json).toMatchObject({ feature: 'studio.write', grounding: { keyPoints: ['C.ped'] } });
    expect((calls[0].json?.grounding as { query: string }).query).toMatch(/^C\.ped · /);
    expect(calls[1].json).toMatchObject({ feature: 'studio.solve' });
    expect(calls[1].json).not.toHaveProperty('grounding');
    expect(lastAi().grounded).toBe(3);
  });

  it("a change in words searches with the teacher's words too", async () => {
    const { useChat, chat, lastAi, calls } = setup();
    useChat.getState().addReference(EXAMPLE, 'C.ped');
    await useChat.getState().send('');
    await useChat.getState().send('use property prices', chat().drafts[0].id);
    expect(calls[2].json).toMatchObject({ feature: 'studio.write' });
    expect((calls[2].json?.grounding as { query: string }).query).toMatch(/^use property prices C\.ped · /);
    expect(calls[3].json).not.toHaveProperty('grounding');
    expect(lastAi().grounded).toBe(2);
  });

  it('off: no request carries grounding and the reply says nothing about notes', async () => {
    appSettings.write(NOTES_SETTINGS, { useMyNotes: false });
    const { useChat, lastAi, calls } = setup();
    useChat.getState().addReference(EXAMPLE, 'C.ped');
    await useChat.getState().send('');
    expect(calls).toHaveLength(2);
    for (const call of calls) expect(call.json).not.toHaveProperty('grounding');
    expect(lastAi().grounded).toBeUndefined();
  });
});
