import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDialectCache, createClient } from './client';
import { fakeFetch, instantDeps, type Reply } from './fakeFetch';
import { groundAll, groundBody, groundedClient, groundingField, groundingTally, passagesOf, readGround, readGroundingReceipt } from './grounding';
import { readAccount } from './mentor';
import { MENTOR_MODEL, PRESETS } from './providers';
import { ITEMS_SCHEMA } from './schema';
import type { AiClient, CompletionRequest, GroundRequest, ProviderConfig } from './types';

/** k-0806: notes grounding on the hosted relay (CONTRACT v1.10 §3b). Never note text; off = exactly as before. */

const BASE = PRESETS.mentor.baseUrl.replace(/\/+$/, '');
const mentor: ProviderConfig = { provider: 'mentor', apiKey: 'dsm_token', model: MENTOR_MODEL, baseUrl: PRESETS.mentor.baseUrl };
const allowed: ProviderConfig = { ...mentor, grounding: true };
const gemini: ProviderConfig = { provider: 'gemini', apiKey: 'AIzaTestKey0123456789', model: 'gemini-2.5-flash', baseUrl: '', grounding: true };
const req = (over: Partial<CompletionRequest> = {}): CompletionRequest => ({
  system: 'S',
  turns: [{ role: 'user', content: 'hi' }],
  schema: ITEMS_SCHEMA,
  maxOutputTokens: 100,
  feature: 'rewrite',
  requestKey: 'k0806-test-key',
  signal: new AbortController().signal,
  ...over,
});
const ASK = { query: 'Write an MC on price elasticity', keyPoints: ['C.ped'] };
const answer = (mentorExtra: Record<string, unknown> = {}) => ({
  status: 200,
  body: {
    response: { candidates: [{ content: { parts: [{ text: '{"items":[]}' }] }, finishReason: 'STOP' }] },
    mentor: { requestId: 'r1', model: 'gemini-4-hydrogen', charged: 3, balance: 100, estimated: false, ...mentorExtra },
  },
});
const sse = (...events: unknown[]) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');
const streamed = (body: string): Reply => ({ status: 200, body: body as unknown as object, headers: { 'content-type': 'text/event-stream' } });
const groundReq = (items: GroundRequest['items']): GroundRequest => ({ items, feature: 'coverage', signal: new AbortController().signal });

beforeEach(() => clearDialectCache());

describe('the gate: grounding reaches Mentor only for an account /ai/credits offered it to', () => {
  it('not offered: the body is byte for byte the body without grounding, and there is no ground()', async () => {
    const plain = fakeFetch([answer()]);
    await createClient(mentor, instantDeps(plain.fetch).deps).complete(req());
    const asked = fakeFetch([answer()]);
    await createClient(mentor, instantDeps(asked.fetch).deps).complete(req({ grounding: ASK }));
    expect(asked.calls[0].init.body).toBe(plain.calls[0].init.body);
    expect(asked.calls[0].json).not.toHaveProperty('grounding');
    expect(createClient(mentor).ground).toBeUndefined();
  });

  it('offered: { query, keyPoints } beside the request; ground() exists', async () => {
    const { fetch, calls } = fakeFetch([answer()]);
    await createClient(allowed, instantDeps(fetch).deps).complete(req({ grounding: ASK }));
    expect(calls[0].url).toBe(`${BASE}/generate`);
    expect(calls[0].json).toMatchObject({ feature: 'rewrite', grounding: { query: ASK.query, keyPoints: ['C.ped'] } });
    expect(createClient(allowed).ground).toBeTypeOf('function');
  });

  it('offered, but a request without grounding is exactly as before', async () => {
    const plain = fakeFetch([answer()]);
    await createClient(mentor, instantDeps(plain.fetch).deps).complete(req());
    const on = fakeFetch([answer()]);
    await createClient(allowed, instantDeps(on.fetch).deps).complete(req());
    expect(on.calls[0].init.body).toBe(plain.calls[0].init.body);
  });

  it('an own key never sends it and never has ground(), even with the flag set', async () => {
    const plain = fakeFetch([{ status: 200, body: { candidates: [{ content: { parts: [{ text: '{"items":[]}' }] }, finishReason: 'STOP' }] } }]);
    await createClient({ ...gemini, grounding: undefined }, instantDeps(plain.fetch).deps).complete(req());
    const asked = fakeFetch([{ status: 200, body: { candidates: [{ content: { parts: [{ text: '{"items":[]}' }] }, finishReason: 'STOP' }] } }]);
    await createClient(gemini, instantDeps(asked.fetch).deps).complete(req({ grounding: ASK }));
    expect(asked.calls[0].init.body).toBe(plain.calls[0].init.body);
    expect(createClient(gemini).ground).toBeUndefined();
  });

  it('the stream path drops it too when not offered, and sends it when offered', async () => {
    const receipt = { requestId: 'r1', model: 'gemini-4-hydrogen', charged: 3, balance: 100 };
    const chunk = { candidates: [{ content: { parts: [{ text: '{"items":[]}' }] }, finishReason: 'STOP' }] };
    const off = fakeFetch([streamed(sse(chunk, receipt))]);
    await createClient(mentor, instantDeps(off.fetch).deps).stream!(req({ grounding: ASK }), () => undefined);
    expect(off.calls[0].json).not.toHaveProperty('grounding');
    const on = fakeFetch([streamed(sse(chunk, { ...receipt, grounding: { status: 'used', passages: 3, topics: ['C'], keyPoints: ['C.ped'] } }))]);
    const res = await createClient(allowed, instantDeps(on.fetch).deps).stream!(req({ grounding: ASK }), () => undefined);
    expect(on.calls[0].json).toMatchObject({ stream: true, grounding: { query: ASK.query } });
    expect(res.grounding).toEqual({ status: 'used', passages: 3 });
  });
});

describe('the receipt: counts only', () => {
  it('reads mentor.grounding from a JSON answer; topics and key points are not kept', async () => {
    const { fetch } = fakeFetch([answer({ grounding: { status: 'used', passages: 4, topics: ['Topic C'], keyPoints: ['C.ped'] } })]);
    const res = await createClient(allowed, instantDeps(fetch).deps).complete(req({ grounding: ASK }));
    expect(res.grounding).toEqual({ status: 'used', passages: 4 });
  });

  it('every status Mentor names; anything else is no receipt', () => {
    for (const status of ['used', 'none', 'off', 'desktop_only', 'rate_limited', 'unavailable']) expect(readGroundingReceipt({ status, passages: 2 })?.status).toBe(status);
    expect(readGroundingReceipt({ status: 'maybe', passages: 2 })).toBeUndefined();
    expect(readGroundingReceipt('used')).toBeUndefined();
    expect(readGroundingReceipt({ status: 'used', passages: -1 })).toEqual({ status: 'used', passages: 0 });
  });

  it('only `used` counts as grounded', () => {
    expect(passagesOf({ status: 'used', passages: 3 })).toBe(3);
    expect(passagesOf({ status: 'off', passages: 3 })).toBe(0);
    expect(passagesOf(undefined)).toBe(0);
  });
});

describe('the field as Mentor takes it', () => {
  it('query squashed and cut to 4,000 characters; at most 4 unique key points; nothing to search = no field', () => {
    const f = groundingField({ query: `  a\n\n${'b'.repeat(5000)}`, keyPoints: ['C.ped', 'C.ped', 'C.pes', 'D.x', 'E.y', 'F.z'] })!;
    expect(f.query.length).toBe(4000);
    expect(f.query.startsWith('a b')).toBe(true);
    expect(f.keyPoints).toEqual(['C.ped', 'C.pes', 'D.x', 'E.y']);
    expect(groundingField({ query: '   ' })).toBeNull();
    expect(groundingField({ query: 'x', keyPoints: [] })).toEqual({ query: 'x' });
    expect(groundingField(undefined)).toBeNull();
  });
});

describe('client.ground (labels only)', () => {
  const OK = {
    items: [
      { key: 'q1', keyPoints: [{ code: 'C.ped', score: 0.77, notRequired: ['point elasticity'] }], mcqTopics: [{ topic: 'Price elasticity of demand', votes: 6, score: 0.83 }], notes: { covered: true, topic: 'Topic C', score: 0.81 } },
      { key: 'stranger', keyPoints: [], mcqTopics: [] },
    ],
    mentor: { requestId: 'r2', charged: 0.01, balance: 99.99, estimated: true },
  };

  it('posts { items } to {base}/ground with the token; reads the labels of keys it sent', async () => {
    const { fetch, calls } = fakeFetch([{ status: 200, body: OK }]);
    const labels = await createClient(allowed, instantDeps(fetch).deps).ground!(groundReq([{ key: 'q1', text: 'Demand is elastic when…' }]));
    expect(calls[0].url).toBe(`${BASE}/ground`);
    expect(calls[0].headers.authorization).toBe('Bearer dsm_token');
    expect(calls[0].json).toEqual({ items: [{ key: 'q1', text: 'Demand is elastic when…' }] });
    expect(labels).toEqual([
      { key: 'q1', keyPoints: [{ code: 'C.ped', score: 0.77, notRequired: ['point elasticity'] }], mcqTopics: [{ topic: 'Price elasticity of demand', votes: 6, score: 0.83 }], notes: { covered: true, topic: 'Topic C', score: 0.81 } },
    ]);
  });

  it('any refusal or failure is null, never an error: 404, 403 desktop_only, 429, 502, the network, junk', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const reply of [
      { status: 404, body: { error: 'not_found' } },
      { status: 403, body: { error: 'desktop_only' } },
      { status: 429, body: { error: 'rate_limited' }, headers: { 'retry-after': '120' } },
      ...[1, 2, 3, 4, 5].map(() => ({ status: 502, body: { error: 'upstream_error' } })),
      { status: 200, body: 'not json' },
    ] satisfies Reply[]) {
      const { fetch } = fakeFetch(Array.from({ length: 6 }, () => reply));
      expect(await createClient(allowed, instantDeps(fetch).deps).ground!(groundReq([{ key: 'q1', text: 'x' }]))).toBeNull();
    }
    const { fetch } = fakeFetch(Array.from({ length: 6 }, () => new TypeError('Failed to fetch')));
    expect(await createClient(allowed, instantDeps(fetch).deps).ground!(groundReq([{ key: 'q1', text: 'x' }]))).toBeNull();
    // Logged as a status or a kind only: no text that was sent.
    for (const call of warn.mock.calls) expect(JSON.stringify(call)).not.toContain('Demand');
    warn.mockRestore();
  });

  it('nothing to send: no request at all', async () => {
    const { fetch, calls } = fakeFetch([]);
    expect(await createClient(allowed, instantDeps(fetch).deps).ground!(groundReq([{ key: 'q1', text: '   ' }, { key: 'bad key!', text: 'x' }]))).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('the body: unique valid keys, at most 40 items, texts cut so 40 Chinese texts stay under 256 KB', () => {
    const many = Array.from({ length: 45 }, (_, i) => ({ key: `q${i}`, text: '需求'.repeat(3000) }));
    const body = groundBody([{ key: 'q0', text: 'first' }, ...many])!;
    expect(body.items).toHaveLength(40);
    expect(body.items[0]).toEqual({ key: 'q0', text: 'first' });
    expect(new TextEncoder().encode(JSON.stringify(body)).length).toBeLessThan(256 * 1024);
    expect(groundBody([{ key: 'a', text: 'b'.repeat(9000) }])!.items[0].text.length).toBe(4000);
  });

  it('labels: unknown keys, repeats and wrong shapes are dropped', () => {
    expect(readGround({ items: [{ key: 'q1', keyPoints: [{ code: 1 }, { code: 'C.ped' }], mcqTopics: [{ votes: 3 }] }, { key: 'q1' }] }, new Set(['q1']))).toEqual([
      { key: 'q1', keyPoints: [{ code: 'C.ped', score: 0, notRequired: [] }], mcqTopics: [] },
    ]);
    expect(readGround({ nope: [] }, new Set())).toBeNull();
  });
});

describe('groundAll: batches, one at a time', () => {
  const echo = (): AiClient['ground'] & { calls: number[] } => {
    const calls: number[] = [];
    const fn = (async (r: GroundRequest) => {
      calls.push(r.items.length);
      return r.items.map((i) => ({ key: i.key, keyPoints: [], mcqTopics: [] }));
    }) as AiClient['ground'] & { calls: number[] };
    fn.calls = calls;
    return fn;
  };
  const items = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `q${i}`, text: 't' }));

  it('40 a call by default, 10 when asked', async () => {
    const ground = echo();
    const out = await groundAll({ ground }, items(85), 'coverage', new AbortController().signal);
    expect(ground.calls).toEqual([40, 40, 5]);
    expect(out.size).toBe(85);
    const ten = echo();
    await groundAll({ ground: ten }, items(25), 'tag', new AbortController().signal, 10);
    expect(ten.calls).toEqual([10, 10, 5]);
  });

  it('no ground() or a refused first call: empty, and no more calls', async () => {
    expect((await groundAll({}, items(3), 'coverage', new AbortController().signal)).size).toBe(0);
    let n = 0;
    const refused: AiClient['ground'] = async () => {
      n += 1;
      return null;
    };
    expect((await groundAll({ ground: refused }, items(85), 'coverage', new AbortController().signal)).size).toBe(0);
    expect(n).toBe(1);
  });
});

describe('groundedClient', () => {
  const fake = (receipt?: { status: 'used'; passages: number }) => {
    const sent: CompletionRequest[] = [];
    const client: AiClient = {
      complete: async (r) => {
        sent.push(r);
        return { text: '', finish: 'stop', dialect: 'gemini-jsonSchema', model: 'm', ms: 1, ...(receipt ? { grounding: receipt } : {}) };
      },
      listModels: async () => [],
    };
    return { client, sent };
  };

  it('adds the ask to every request and hands on each receipt', async () => {
    const { client, sent } = fake({ status: 'used', passages: 3 });
    const tally = groundingTally();
    await groundedClient(client, ASK, tally.seen).complete(req());
    expect(sent[0].grounding).toEqual(ASK);
    expect(tally.passages()).toBe(3);
  });

  it('nothing to search with: the very same client', () => {
    const { client } = fake();
    expect(groundedClient(client, null, () => undefined)).toBe(client);
    expect(groundedClient(client, { query: ' ' }, () => undefined)).toBe(client);
  });
});

describe('/ai/credits → grounding', () => {
  const body = (extra: Record<string, unknown>) => ({ status: 'on', balance: 0, ...extra });
  it('on and desktop_only are read; anything else is absent', () => {
    expect(readAccount(body({ grounding: { status: 'on' } }), BASE)?.grounding).toBe('on');
    expect(readAccount(body({ grounding: { status: 'desktop_only' } }), BASE)?.grounding).toBe('desktop_only');
    expect(readAccount(body({ grounding: { status: 'yes' } }), BASE)?.grounding).toBeUndefined();
    expect(readAccount(body({ grounding: true }), BASE)?.grounding).toBeUndefined();
    expect(readAccount(body({}), BASE)).not.toHaveProperty('grounding');
  });
});
