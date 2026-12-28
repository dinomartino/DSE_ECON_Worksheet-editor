import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDialectCache, createClient, LONG_READ_TOKENS } from './client';
import { CUT_OFF_MESSAGE } from './errors';
import { droppingFetch, fakeFetch, instantDeps, type Reply } from './fakeFetch';
import { supportsStreaming } from './providers';
import { presetFor } from './providers';
import { ITEMS_SCHEMA } from './schema';
import { isAiError, type CompletionRequest, type ProviderConfig } from './types';

const sse = (...events: unknown[]) => events.map((e) => `data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`).join('');
const ok = (body: string): Reply => ({ status: 200, body: body as unknown as object, headers: { 'content-type': 'text/event-stream' } });
const req = (): CompletionRequest => ({ system: 'S', turns: [{ role: 'user', content: 'hi' }], schema: ITEMS_SCHEMA, maxOutputTokens: 100, signal: new AbortController().signal });
const cfg = (provider: ProviderConfig['provider'], model: string, baseUrl: string): ProviderConfig => ({ provider, apiKey: 'sk-test-0123456789abcdefghij', model, baseUrl });

beforeEach(() => clearDialectCache());

describe('which providers stream', () => {
  it('hosted ones do; a custom server or Ollama is asked for the whole reply', () => {
    expect(['gemini', 'anthropic', 'openai', 'openrouter', 'deepseek', 'qwen'].every((id) => supportsStreaming(presetFor(id as 'gemini')))).toBe(true);
    expect(supportsStreaming(presetFor('custom'))).toBe(false);
    expect(supportsStreaming(presetFor('ollama'))).toBe(false);
  });
});

describe('client.stream', () => {
  it('gemini: text grows chunk by chunk, finish and usage from the last event, SSE url', async () => {
    const { fetch, calls } = fakeFetch([
      ok(sse({ candidates: [{ content: { parts: [{ text: '{"a":' }] } }] }, { candidates: [{ content: { parts: [{ text: '1}' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 3 } })),
    ]);
    const seen: string[] = [];
    const res = await createClient(cfg('gemini', 'gemini-3.5-flash-lite', 'https://generativelanguage.googleapis.com/v1beta'), instantDeps(fetch).deps).stream!(req(), (t) => seen.push(t));
    expect(seen).toEqual(['{"a":', '{"a":1}']);
    expect(res).toMatchObject({ text: '{"a":1}', finish: 'stop', usage: { input: 5, output: 3 } });
    expect(calls[0].url).toContain(':streamGenerateContent?alt=sse');
    expect(calls[0].headers['x-goog-api-key']).toBeTruthy();
  });
  it('openai-style: delta content, finish_reason, final usage chunk; stream flags in the body', async () => {
    const { fetch, calls } = fakeFetch([
      ok(sse({ choices: [{ delta: { content: 'He' } }] }, { choices: [{ delta: { content: 'llo' }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 7, completion_tokens: 2 } }, '[DONE]')),
    ]);
    const res = await createClient(cfg('openai', 'gpt-x', 'https://api.openai.com/v1'), instantDeps(fetch).deps).stream!(req(), () => undefined);
    expect(res).toMatchObject({ text: 'Hello', finish: 'stop', usage: { input: 7, output: 2 } });
    expect(calls[0].json).toMatchObject({ stream: true, stream_options: { include_usage: true } });
  });
  it('anthropic: text deltas, stop reason and counts', async () => {
    const { fetch, calls } = fakeFetch([
      ok(
        'event: message_start\n' + sse({ type: 'message_start', message: { usage: { input_tokens: 9 } } }) +
          sse({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hi' } }, { type: 'content_block_delta', delta: { type: 'text_delta', text: '!' } }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 4 } }),
      ),
    ]);
    const res = await createClient(cfg('anthropic', 'claude-haiku-5-5', 'https://api.anthropic.com/v1'), instantDeps(fetch).deps).stream!(req(), () => undefined);
    expect(res).toMatchObject({ text: 'Hi!', finish: 'stop', usage: { input: 9, output: 4 } });
    expect(calls[0].json).toMatchObject({ stream: true });
  });
  it('anthropic: a stream that never matched the schema is an error and is not sent again (k-0992)', async () => {
    const { fetch, calls } = fakeFetch([ok(sse({ type: 'content_block_delta', delta: { type: 'text_delta', text: '{"items":[]}' } }, { type: 'message_delta', delta: { stop_reason: 'schema_enforcement_failed' }, usage: { output_tokens: 4 } }))]);
    const run = createClient(cfg('anthropic', 'claude-opus-5-6', 'https://api.anthropic.com/v1'), instantDeps(fetch).deps).stream!(req(), () => undefined);
    await expect(run).rejects.toMatchObject({ info: { kind: 'badOutput' } });
    expect(calls).toHaveLength(1);
  });
  it('a refusing status is the ordinary error; an error event mid-stream throws; a cut-off length is reported', async () => {
    const bad = fakeFetch([{ status: 401, body: { error: { message: 'bad key' } } }]);
    await expect(createClient(cfg('gemini', 'gemini-3.5-flash-lite', 'https://generativelanguage.googleapis.com/v1beta'), instantDeps(bad.fetch).deps).stream!(req(), () => undefined)).rejects.toSatisfy(isAiError);
    const mid = fakeFetch([ok(sse({ choices: [{ delta: { content: 'x' } }] }, { error: { message: 'overloaded' } }))]);
    await expect(createClient(cfg('openai', 'gpt-x', 'https://api.openai.com/v1'), instantDeps(mid.fetch).deps).stream!(req(), () => undefined)).rejects.toSatisfy(isAiError);
    const cut = fakeFetch([ok(sse({ candidates: [{ content: { parts: [{ text: 'abc' }] }, finishReason: 'MAX_TOKENS' }] }))]);
    const res = await createClient(cfg('gemini', 'gemini-3.5-flash-lite', 'https://generativelanguage.googleapis.com/v1beta'), instantDeps(cut.fetch).deps).stream!(req(), () => undefined);
    expect(res.finish).toBe('length');
  });
  it('a watched stream that breaks off, or just ends, after some text is a reply cut off; before any text it is not (k-1132)', async () => {
    const gemini = cfg('gemini', 'gemini-3.5-flash-lite', 'https://generativelanguage.googleapis.com/v1beta');
    const piece = sse({ candidates: [{ content: { parts: [{ text: 'abc' }] } }] });
    const infoOf = async (fetch: typeof globalThis.fetch) => {
      const error: unknown = await createClient(gemini, instantDeps(fetch).deps).stream!(req(), () => undefined).then(() => null, (e: unknown) => e);
      return isAiError(error) ? error.info : null;
    };
    expect(await infoOf(droppingFetch(piece).fetch)).toMatchObject({ kind: 'server', cutOff: true });
    expect(await infoOf(fakeFetch([ok(piece)]).fetch)).toMatchObject({ kind: 'server', cutOff: true });
    const early = await infoOf(droppingFetch(': hello\n\n').fetch);
    expect(early).toMatchObject({ kind: 'network' });
    expect(early?.cutOff).toBeUndefined();
  });
  it('a schema rejection steps down a rung, as complete does', async () => {
    const { fetch, calls } = fakeFetch([{ status: 400, body: { error: { message: 'Invalid JSON payload received. Unknown name "responseJsonSchema"' } } }, ok(sse({ candidates: [{ content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' }] }))]);
    const res = await createClient(cfg('gemini', 'gemini-3.5-flash-lite', 'https://generativelanguage.googleapis.com/v1beta'), instantDeps(fetch).deps).stream!(req(), () => undefined);
    expect(res.text).toBe('ok');
    expect(calls).toHaveLength(2);
  });
});

describe('a long Claude request nobody watches is read as a stream (k-1039)', () => {
  const claude = cfg('anthropic', 'claude-opus-5-6', 'https://api.anthropic.com/v1');
  const long = (over: Partial<CompletionRequest> = {}): CompletionRequest => ({ ...req(), maxOutputTokens: LONG_READ_TOKENS + 1, ...over });
  const ITEMS = '{"items":[{"key":"t1","text":"x"}]}';
  const start = { type: 'message_start', message: { usage: { input_tokens: 9 } } };
  const says = (text: string) => ({ type: 'content_block_delta', delta: { type: 'text_delta', text } });
  const stop = (stop_reason = 'end_turn') => ({ type: 'message_delta', delta: { stop_reason }, usage: { output_tokens: 4 } });
  const whole = (text: string): Reply => ({ status: 200, body: { content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 9, output_tokens: 4 } } });

  it('gives the same answer as the plain request would, from the same body with stream on', async () => {
    const streamed = fakeFetch([ok(sse(start, says(ITEMS.slice(0, 9)), { type: 'ping' }, says(ITEMS.slice(9)), stop()))]);
    const plain = fakeFetch([whole(ITEMS)]);
    const a = await createClient(claude, instantDeps(streamed.fetch).deps).complete(long());
    const b = await createClient(claude, instantDeps(plain.fetch).deps).complete(long({ maxOutputTokens: LONG_READ_TOKENS }));
    expect(a).toMatchObject({ text: ITEMS, finish: 'stop', usage: { input: 9, output: 4 } });
    expect({ ...a, ms: 0 }).toEqual({ ...b, ms: 0 });
    expect(streamed.calls[0].json).toEqual({ ...plain.calls[0].json, max_tokens: LONG_READ_TOKENS + 1, stream: true });
    expect(plain.calls[0].json).not.toHaveProperty('stream');
  });
  it('a request with its own time limit, and any other provider\'s, stay one plain request', async () => {
    const timed = fakeFetch([whole(ITEMS)]);
    await createClient(claude, instantDeps(timed.fetch).deps).complete(long({ timeoutMs: 30_000 }));
    expect(timed.calls[0].json).not.toHaveProperty('stream');
    const gemini = fakeFetch([{ status: 200, body: { candidates: [{ content: { parts: [{ text: ITEMS }] }, finishReason: 'STOP' }] } }]);
    await createClient(cfg('gemini', 'gemini-3.5-flash-lite', 'https://generativelanguage.googleapis.com/v1beta'), instantDeps(gemini.fetch).deps).complete(long());
    expect(gemini.calls[0].url).not.toContain('stream');
    const openai = fakeFetch([{ status: 200, body: { choices: [{ message: { content: ITEMS }, finish_reason: 'stop' }] } }]);
    await createClient(cfg('openai', 'gpt-x', 'https://api.openai.com/v1'), instantDeps(openai.fetch).deps).complete(long());
    expect(openai.calls[0].json).not.toHaveProperty('stream');
  });
  it('is retried as a plain one is while none of the reply has arrived: an overload, or a stream that ended with nothing (k-1132)', async () => {
    const overloaded = { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } };
    const { fetch, calls } = fakeFetch([ok(sse(start, overloaded)), ok(sse(start)), ok(sse(start, says(ITEMS), stop()))]);
    const { deps, sleeps } = instantDeps(fetch);
    expect(await createClient(claude, deps).complete(long())).toMatchObject({ text: ITEMS, finish: 'stop' });
    expect(calls).toHaveLength(3);
    expect(sleeps).toHaveLength(2);
    const refused = fakeFetch([{ status: 529, body: { error: { type: 'overloaded_error' } } }, ok(sse(start, says(ITEMS), stop()))]);
    expect((await createClient(claude, instantDeps(refused.fetch).deps).complete(long())).text).toBe(ITEMS);
    const never = fakeFetch([1, 2, 3].map(() => ok(sse(start))));
    await expect(createClient(claude, instantDeps(never.fetch).deps).complete(long())).rejects.toMatchObject({ info: { kind: 'server' } });
  });
  it('a reply cut off part-way is never asked for again by itself, and says it may be charged (k-1132)', async () => {
    const overloaded = { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } };
    for (const events of [[start, says('{"it')], [start, says('{"it'), overloaded]]) {
      const { fetch, calls } = fakeFetch([ok(sse(...events))]);
      await expect(createClient(claude, instantDeps(fetch).deps).complete(long())).rejects.toMatchObject({ info: { kind: 'server', cutOff: true, fatal: false, actions: ['retry'], message: CUT_OFF_MESSAGE } });
      expect(calls).toHaveLength(1);
    }
    const dropped = droppingFetch(sse(start, says('{"it')));
    await expect(createClient(claude, instantDeps(dropped.fetch).deps).complete(long())).rejects.toMatchObject({ info: { cutOff: true } });
    expect(dropped.asked()).toBe(1);
  });
  it('a refused key is asked once', async () => {
    const { fetch, calls } = fakeFetch([{ status: 401, body: { error: { type: 'authentication_error', message: 'invalid x-api-key' } } }]);
    await expect(createClient(claude, instantDeps(fetch).deps).complete(long())).rejects.toMatchObject({ info: { kind: 'badKey' } });
    expect(calls).toHaveLength(1);
  });
  it('a reply that never matched the schema is asked for once more, as a plain one is (k-0992)', async () => {
    const { fetch, calls } = fakeFetch([ok(sse(start, says('{"items":[]}'), stop('schema_enforcement_failed'))), ok(sse(start, says(ITEMS), stop()))]);
    expect((await createClient(claude, instantDeps(fetch).deps).complete(long())).text).toBe(ITEMS);
    expect(calls).toHaveLength(2);
  });
});

describe('how long a request may take (k-1039)', () => {
  const kindAfter = async (run: Promise<unknown>, ms: number): Promise<string | undefined> => {
    let kind: string | undefined;
    void run.catch((error: unknown) => (kind = isAiError(error) ? error.info.kind : 'other'));
    await vi.advanceTimersByTimeAsync(ms);
    return kind;
  };
  const client = (config: ProviderConfig) => createClient(config, instantDeps(fakeFetch(['hang']).fetch).deps);
  const claude = cfg('anthropic', 'claude-opus-5-6', 'https://api.anthropic.com/v1');
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('90 s of silence for a stream and for a long Claude request; 120 s for a short one', async () => {
    for (const start of [() => client(claude).stream!(req(), () => undefined), () => client(claude).complete({ ...req(), maxOutputTokens: LONG_READ_TOKENS + 1 })]) {
      const run = start();
      expect(await kindAfter(run, 89_999)).toBeUndefined();
      expect(await kindAfter(run, 1)).toBe('timeout');
    }
    const short = client(claude).complete(req());
    expect(await kindAfter(short, 119_999)).toBeUndefined();
    expect(await kindAfter(short, 1)).toBe('timeout');
  });
  it('DSEcon Mentor keeps its one long wait: it finishes, and charges, a job given up on', async () => {
    const run = client(cfg('mentor', '', '')).stream!(req(), () => undefined);
    expect(await kindAfter(run, 329_999)).toBeUndefined();
    expect(await kindAfter(run, 1)).toBe('timeout');
  });
});
