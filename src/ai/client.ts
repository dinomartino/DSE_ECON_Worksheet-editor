import { trimBase, type Adapter } from './adapters/adapter';
import { anthropicAdapter } from './adapters/anthropic';
import { geminiAdapter } from './adapters/gemini';
import { mentorAdapter } from './adapters/mentor';
import { openaiCompatAdapter } from './adapters/openaiCompat';
import { aiErrorInfo, describeHttpError, isSchemaRejection, keyLikeModel, mapThrown, relayErrorOf } from './errors';
import { COMPLETION_TIMEOUT_MS, PROBE_TIMEOUT_MS, RELAY_TIMEOUT_MS, STREAM_SILENCE_MS, STREAM_TIMEOUT_MS, defaultHttpDeps, send, sendStream, type HttpResponse, type Unwatched } from './http';
import { groundBody, readGround } from './grounding';
import { lightRefused, modelForJob, reportLightFallback } from './lightJobs';
import { presetFor, supportsImages, thinkingRoom } from './providers';
import { reportRelayOutcome, type RelayOutcome } from './relayOutcome';
import { ITEMS_SCHEMA, parseItemsPayload } from './schema';
import { newJobId, recordUsage } from './usage';
import {
  AiError,
  isAiError,
  type AiClient,
  type AiErrorInfo,
  type ApiFamily,
  type CompletionRequest,
  type CompletionResult,
  type ConnectionTest,
  type DecideAnswer,
  type DecideRequest,
  type DecideResult,
  type GroundLabels,
  type GroundRequest,
  type HttpDeps,
  type OutputDialect,
  type ProviderConfig,
} from './types';

/**
 * The one client every provider goes through: the structured-output ladder, transport
 * retries and error mapping. Throws `AiError` only; `console` sees `{kind, status}` only.
 */

const ADAPTERS: Record<ApiFamily, Adapter> = {
  gemini: geminiAdapter,
  openai: openaiCompatAdapter,
  anthropic: anthropicAdapter,
};

/** Also keeps the Gemini path segment safe. */
const MODEL_ID = /^[A-Za-z0-9._:/@-]{1,128}$/;

/** The rung that last worked, per `provider|model|baseUrl`, for this session. */
const workingRung = new Map<string, OutputDialect>();

/** For tests: forget every cached rung. */
export function clearDialectCache(): void {
  workingRung.clear();
}

/** https anywhere; http only on this computer; never credentials in the URL. */
function safeBaseUrl(url: string): URL | null {
  try {
    const u = new URL(url);
    // An unfilled `{WorkspaceId}` template parses as a host; it is not one.
    if (u.username || u.password || /[{}]/.test(url)) return null;
    if (u.protocol === 'https:') return u;
    return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) ? u : null;
  } catch {
    return null;
  }
}

/** A fresh `Idempotency-Key` (k-0521 F10): random, never derived from the request. */
export function newRequestKey(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  const bytes = new Uint8Array(16);
  c.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The key for the `n`th body one logical request sends (a step down the rungs is a different request). */
const keyFor = (base: string, n: number) => (n === 0 ? base : `${base}-${n}`);

/** A key Mentor accepts (CONTRACT v1.3). */
const DECIDE_KEY = /^[A-Za-z0-9._:-]{8,100}$/;
/** Jev answers in well under a second; the server's Gemini fallback can take ~45 s. */
const DECIDE_TIMEOUT_MS = 60_000;
/** `/ai/ground`: one embedding per item, 40 at most. */
const GROUND_TIMEOUT_MS = 30_000;

/** `/ai/decide`'s 200 body (CONTRACT v1.7 §3a), checked; null when it isn't one. */
export function readDecide(body: unknown): Omit<DecideResult, 'ms'> | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as { answers?: unknown; mentor?: unknown };
  if (typeof b.answers !== 'object' || b.answers === null || Array.isArray(b.answers)) return null;
  const answers: Record<string, DecideAnswer> = {};
  for (const [name, a] of Object.entries(b.answers as Record<string, unknown>)) {
    if (typeof a !== 'object' || a === null) continue;
    const x = a as Record<string, unknown>;
    if (x.type === 'noul' && typeof x.noul === 'number' && x.noul >= 0 && x.noul <= 1) answers[name] = { type: 'noul', noul: x.noul };
    else if (x.type === 'choice' && typeof x.choice === 'string') {
      const probabilities: Record<string, number> = {};
      if (typeof x.probabilities === 'object' && x.probabilities !== null) {
        for (const [o, p] of Object.entries(x.probabilities as Record<string, unknown>)) if (typeof p === 'number' && p >= 0 && p <= 1) probabilities[o] = p;
      }
      answers[name] = { type: 'choice', choice: x.choice, confidence: typeof x.confidence === 'number' ? x.confidence : null, probabilities };
    }
  }
  const m = (typeof b.mentor === 'object' && b.mentor !== null ? b.mentor : {}) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  const u = (typeof m.usage === 'object' && m.usage !== null ? m.usage : {}) as Record<string, unknown>;
  const usage = { input: n(u.inputTokens), output: n(u.outputTokens), thinking: n(u.thinkingTokens), cached: n(u.cachedTokens) };
  return {
    answers,
    model: typeof m.model === 'string' ? m.model : 'unknown',
    fallback: m.fallback === true,
    ...(Object.values(usage).some((v) => v !== undefined) ? { usage } : {}),
    ...(n(m.charged) !== undefined ? { charged: n(m.charged) } : {}),
    ...(n(m.balance) !== undefined ? { balance: n(m.balance) } : {}),
  };
}

function log(info: AiErrorInfo): void {
  if (info.kind !== 'cancelled') console.warn('AI request failed', { kind: info.kind, status: info.status });
}

/** What a stream's events add up to. */
interface Streamed {
  text: string;
  finish?: CompletionResult['finish'];
  usage?: CompletionResult['usage'];
  /** The error event's words; `failedCharged`: what Mentor charged for it. */
  failed?: string;
  failedCharged?: number;
  charged?: number;
  grounding?: CompletionResult['grounding'];
  settled?: boolean;
  schemaFailed?: boolean;
}

/** A finished stream as `Adapter.extract` gives a whole reply. */
const wholeOf = ({ text, finish = 'stop', usage, schemaFailed }: Streamed): ReturnType<Adapter['extract']> => ({ text, finish, ...(usage ? { usage } : {}), ...(schemaFailed ? { schemaFailed } : {}) });

/**
 * A Claude request that may write more than this is read as a stream behind the scenes (k-1039).
 * Under it are the short jobs (picking a topic, reading a message, Test: up to ~10,600 with the
 * room for thinking), which stay one plain request.
 */
export const LONG_READ_TOKENS = 11_000;

export function createClient(config: ProviderConfig, deps?: Partial<HttpDeps>): AiClient {
  const preset = presetFor(config.provider);
  // Mentor's relay wraps Gemini's request (k-0519); the family stays 'gemini' for every budget.
  const adapter = preset.relay === 'mentor' ? mentorAdapter : ADAPTERS[preset.family];
  // Field by field: a caller passing `{ sleep: undefined }` still gets the real sleep.
  const d = defaultHttpDeps();
  const http: HttpDeps = { fetch: deps?.fetch ?? d.fetch, now: deps?.now ?? d.now, sleep: deps?.sleep ?? d.sleep };
  // An empty base URL or model means the preset's default.
  const cfg: ProviderConfig = {
    ...config,
    baseUrl: config.baseUrl || preset.baseUrl,
    model: config.model || preset.models[0]?.id || '',
  };
  const { provider, apiKey: key, model } = cfg;
  const base = safeBaseUrl(cfg.baseUrl);
  const cacheKeyOf = (m: string) => `${provider}|${m}|${cfg.baseUrl}`;
  // Own Gemini key with the light jobs on (u-zso2, `lightJobs.ts`): those jobs go to the light
  // model, every other job to the chosen one. No other provider, and never the hosted relay.
  const light =
    preset.id === 'gemini' && !preset.relay && cfg.lightModel && cfg.lightModel !== model && MODEL_ID.test(cfg.lightModel) ? cfg.lightModel : undefined;
  /** The model this request is sent to first: the light one for a light job, unless Google refused it this session. */
  const firstModel = (req: CompletionRequest): string => {
    const m = modelForJob(model, light, req.feature);
    return m !== model && lightRefused(m, key) ? model : m;
  };
  /**
   * Runs a request on its first model; when that was the light model and Google refused it (not
   * on the key's project: 404, or 403 on the model), once more on the chosen model, and says so.
   */
  const onModel = async <T,>(req: CompletionRequest, run: (m: string) => Promise<T>): Promise<T> => {
    const m = firstModel(req);
    if (m === model) return run(model);
    try {
      return await run(m);
    } catch (error) {
      if (!isAiError(error) || error.info.kind !== 'model' || req.signal.aborted) throw error;
      reportLightFallback(m, key);
      return run(model);
    }
  };
  // One client per run (`createRunDeps`), so its calls make one job in the usage log (k-0537).
  const job = newJobId();
  const logUsage = (req: CompletionRequest, res: CompletionResult) =>
    recordUsage({ job, feature: req.feature ?? 'other', provider, family: preset.family, relay: Boolean(preset.relay), model: res.model, usage: res.usage, charged: res.charged, ms: res.ms, at: Date.now() });
  const timeoutFor = (req: { timeoutMs?: number }) => req.timeoutMs ?? (preset.relay ? RELAY_TIMEOUT_MS : COMPLETION_TIMEOUT_MS);
  /** A streamed request's limits (k-1039). Mentor's keep one long timer: it finishes and charges a job the editor gave up on (k-0521 F10). */
  const streamLimits = (req: { timeoutMs?: number }): { timeoutMs: number; silenceMs?: number } =>
    req.timeoutMs !== undefined || preset.relay ? { timeoutMs: timeoutFor(req) } : { timeoutMs: STREAM_TIMEOUT_MS, silenceMs: STREAM_SILENCE_MS };
  /** Read as a stream though nobody watches it (k-1039): a Claude key's request that may need longer than one 120 s wait. */
  const longRead = (req: CompletionRequest) => preset.family === 'anthropic' && !preset.relay && req.timeoutMs === undefined && req.maxOutputTokens > LONG_READ_TOKENS;
  // Notes grounding (k-0806): only on the relay, only for an account `/ai/credits` offered it to.
  const grounds = preset.relay === 'mentor' && cfg.grounding === true;
  /** The request as sent: without `grounding` unless this account may ground (then exactly as before). */
  const asSent = (req: CompletionRequest): CompletionRequest => {
    if (req.grounding === undefined || grounds) return req;
    const { grounding: _dropped, ...rest } = req;
    void _dropped;
    return rest;
  };

  /** Why nothing can be sent, or null. */
  const blocked = (needsModel: boolean): AiErrorInfo | null => {
    if ((preset.keyRequired && !key) || !base) return aiErrorInfo('notConfigured', provider);
    if (needsModel && (!MODEL_ID.test(model) || keyLikeModel(model, key))) return aiErrorInfo('model', provider, { model, key });
    return null;
  };

  /** A network failure names the host it couldn't reach. */
  const namingHost = async (sending: Promise<HttpResponse>): Promise<HttpResponse> => {
    try {
      return await sending;
    } catch (error) {
      const info = mapThrown(provider, error, null);
      if (info.kind !== 'network') throw error;
      throw new AiError(aiErrorInfo('network', provider, { host: base?.host, detail: info.detail, key }));
    }
  };
  type Wire = { url: string; headers: Record<string, string>; body?: string };
  const request = (wire: Wire, signal: AbortSignal, timeoutMs: number) =>
    namingHost(send(http, { provider, url: wire.url, method: wire.body === undefined ? 'GET' : 'POST', headers: wire.headers, body: wire.body, signal, timeoutMs, paid: wire.body !== undefined }));
  /** One streamed request, its events gathered; `onText` gets the reply so far. Without `onText` it is unwatched: `send`'s retries, until some of the reply has arrived (k-1132). */
  const requestStream = async (wire: Wire, req: CompletionRequest, note: RelayOutcome, onText?: (reply: string) => void) => {
    let got: Streamed = { text: '' };
    const onData = (data: string) => {
      if (data === '[DONE]' || data === '') return;
      let event: unknown;
      try {
        event = JSON.parse(data);
      } catch {
        return;
      }
      const piece = adapter.streamPiece(event);
      if (!piece) return;
      if (piece.error) {
        got.failed = piece.error;
        got.failedCharged = piece.errorCharged;
      }
      if (piece.settled) got.settled = true;
      if (piece.schemaFailed) got.schemaFailed = true;
      if (piece.charged !== undefined) got.charged = piece.charged;
      if (piece.grounding) got.grounding = piece.grounding;
      if (piece.balance !== undefined) note.balance = piece.balance;
      if (piece.text) {
        got.text += piece.text;
        onText?.(got.text);
      }
      if (piece.finish) got.finish = piece.finish;
      if (piece.usage) got.usage = { ...got.usage, ...Object.fromEntries(Object.entries(piece.usage).filter(([, v]) => v !== undefined)) };
    };
    const unwatched: Unwatched | undefined = onText ? undefined : { begin: () => (got = { text: '' }), broke: () => got.text === '' && (got.failed !== undefined || got.finish === undefined) };
    const res = await namingHost(sendStream(http, { provider, url: wire.url, method: 'POST', headers: wire.headers, body: wire.body, signal: req.signal, ...streamLimits(req) }, onData, unwatched, () => got.text !== ''));
    return { res, got };
  };

  const httpFailure = (res: HttpResponse, m: string): AiError => {
    const info = describeHttpError(provider, res.status, res.body, res.headers, { key, model: m });
    if (info.kind === 'quota' && m === preset.quotaFallbackModel) {
      info.actions = info.actions.filter((a) => a !== 'useFallbackModel');
    }
    return new AiError(info);
  };

  /** The relay's balance from an error body (402 `insufficient_credits`, 504 `deadline`). */
  const noteFailure = (note: RelayOutcome, res: HttpResponse) => {
    const balance = preset.relay ? relayErrorOf(res.body)?.balance : undefined;
    if (balance !== undefined) note.balance = balance;
  };
  /** Every relay request, however it ended, tells the credits display (k-0524). */
  const report = (note: RelayOutcome) => {
    if (preset.relay) reportRelayOutcome(note.balance === undefined ? {} : { balance: note.balance });
  };

  async function complete(given: Parameters<AiClient['complete']>[0], note: RelayOutcome, m: string) {
    const asked = asSent(given);
    // A provider that cannot read pictures is never sent one (the caller asks `supportsImages` to word its prompt).
    const req = asked.images?.length && !supportsImages(preset) ? { ...asked, images: undefined } : asked;
    const problem = blocked(true);
    if (problem) throw new AiError(problem);
    const started = http.now();
    const rungs = adapter.rungs(preset);
    const on: ProviderConfig = m === model ? cfg : { ...cfg, model: m };
    const cacheKey = cacheKeyOf(m);
    let i = Math.max(0, rungs.indexOf(workingRung.get(cacheKey) ?? rungs[0]));
    let steppedForOutput = false;
    let resent = false;
    const baseKey = req.requestKey ?? newRequestKey();
    for (let n = 0; ; n++) {
      const dialect = rungs[i];
      const sent = { ...req, requestKey: keyFor(baseKey, n) };
      const long = longRead(req) ? await requestStream(adapter.buildStream(preset, on, sent, dialect), req, note) : undefined;
      const res = long?.res ?? (await request(adapter.build(preset, on, sent, dialect), req.signal, timeoutFor(req)));
      if (res.status < 200 || res.status >= 300) {
        if (isSchemaRejection(provider, res.status, res.body) && i < rungs.length - 1) {
          i++;
          continue;
        }
        noteFailure(note, res);
        throw httpFailure(res, m);
      }
      if (long && (long.got.failed !== undefined || long.got.finish === undefined)) throw new AiError(aiErrorInfo('server', provider, { status: res.status, detail: long.got.failed ?? 'stream ended early', cutOff: long.got.text !== '' }));
      const out = long ? wholeOf(long.got) : adapter.extract(res.body);
      if (out?.balance !== undefined) note.balance = out.balance;
      if (!out) throw new AiError(aiErrorInfo('badOutput', provider, { status: res.status }));
      // The reply never matched the schema: discard it and ask once more, which can succeed.
      if (out.schemaFailed) {
        if (resent) throw new AiError(aiErrorInfo('badOutput', provider, { status: res.status }));
        resent = true;
        continue;
      }
      // An unreadable reply steps down once, uncached (DeepSeek sometimes returns empty content).
      const unreadable = req.schema === ITEMS_SCHEMA && out.finish === 'stop' && parseItemsPayload(out.text) === null;
      if (unreadable && !steppedForOutput && i < rungs.length - 1) {
        steppedForOutput = true;
        i++;
        continue;
      }
      if (!unreadable && !steppedForOutput) workingRung.set(cacheKey, dialect);
      return { ...out, dialect, model: m, ms: http.now() - started };
    }
  }

  /** `complete`, read as a stream: same rungs, same errors; `onText` gets the reply so far. */
  async function stream(given: Parameters<AiClient['complete']>[0], onText: (reply: string) => void, note: RelayOutcome, m: string) {
    const problem = blocked(true);
    if (problem) throw new AiError(problem);
    const asked = asSent(given);
    const req = asked.images?.length && !supportsImages(preset) ? { ...asked, images: undefined } : asked;
    const started = http.now();
    const rungs = adapter.rungs(preset);
    const on: ProviderConfig = m === model ? cfg : { ...cfg, model: m };
    const cacheKey = cacheKeyOf(m);
    let i = Math.max(0, rungs.indexOf(workingRung.get(cacheKey) ?? rungs[0]));
    const baseKey = req.requestKey ?? newRequestKey();
    for (let n = 0; ; n++) {
      const dialect = rungs[i];
      const wire = adapter.buildStream(preset, on, { ...req, requestKey: keyFor(baseKey, n) }, dialect);
      const { res, got } = await requestStream(wire, req, note, onText);
      const { text, finish, usage, failed, failedCharged, charged, grounding, settled, schemaFailed } = got;
      if (res.status < 200 || res.status >= 300) {
        if (isSchemaRejection(provider, res.status, res.body) && i < rungs.length - 1) {
          i++;
          continue;
        }
        noteFailure(note, res);
        throw httpFailure(res, m);
      }
      // Mentor stopped a long call at its limit: charged, the text so far incomplete (CONTRACT v1.3).
      if (failed === 'deadline' && preset.relay) throw new AiError(aiErrorInfo('timeout', provider, { status: res.status, relay: { code: failed, charged: failedCharged } }));
      // Mentor's own error event says the credits went back; another provider's leaves the part that arrived charged.
      if (failed !== undefined) throw new AiError(aiErrorInfo('server', provider, { status: res.status, detail: failed, cutOff: text !== '' && !preset.relay }));
      // Not resent: `onText` has already shown part of this reply.
      if (schemaFailed) throw new AiError(aiErrorInfo('badOutput', provider, { status: res.status }));
      // A relay stream closed without its receipt was cut off: nothing it said can be trusted as whole.
      // So was any other that began and gave no reason for ending (k-1132).
      if (adapter.mustSettle ? !settled : text !== '' && finish === undefined) throw new AiError(aiErrorInfo('server', provider, { status: res.status, detail: 'stream ended early', cutOff: text !== '' }));
      workingRung.set(cacheKey, dialect);
      return { text, finish: finish ?? 'stop', dialect, model: m, ms: http.now() - started, ...(usage ? { usage } : {}), ...(charged !== undefined ? { charged } : {}), ...(grounding ? { grounding } : {}) } satisfies CompletionResult;
    }
  }

  /**
   * Mentor's `/ai/decide` (k-0567, CONTRACT v1.7 §3a): typed questions answered by Jev. Null
   * when this Mentor doesn't offer it (404 from an older one, `decide_off`, a feature it
   * doesn't take): the caller sends the job through `complete`. One try: the server already
   * falls back to Gemini itself when Jev fails.
   */
  async function decide(req: DecideRequest): Promise<DecideResult | null> {
    const note: RelayOutcome = {};
    try {
      const problem = blocked(false);
      if (problem) throw new AiError(problem);
      const started = http.now();
      const headers: Record<string, string> = { 'content-type': 'application/json', authorization: `Bearer ${key ?? ''}` };
      const requestKey = req.requestKey ?? newRequestKey();
      if (DECIDE_KEY.test(requestKey)) headers['idempotency-key'] = requestKey;
      const res = await request(
        { url: `${trimBase(cfg.baseUrl)}/decide`, headers, body: JSON.stringify({ feature: req.feature, state: req.state, questions: req.questions }) },
        req.signal,
        req.timeoutMs ?? DECIDE_TIMEOUT_MS,
      );
      const relay = relayErrorOf(res.body);
      const field = typeof res.body === 'object' && res.body !== null ? (res.body as { field?: unknown }).field : undefined;
      if (res.status === 404 || res.status === 405 || (res.status === 503 && relay?.code === 'decide_off') || (res.status === 400 && field === 'feature')) return null;
      if (res.status < 200 || res.status >= 300) {
        noteFailure(note, res);
        throw httpFailure(res, model);
      }
      const out = readDecide(res.body);
      if (!out) throw new AiError(aiErrorInfo('badOutput', provider, { status: res.status }));
      if (out.balance !== undefined) note.balance = out.balance;
      const result: DecideResult = { ...out, ms: http.now() - started };
      recordUsage({ job, feature: req.feature, provider, family: preset.family, relay: true, model: result.model, usage: result.usage, charged: result.charged, ms: result.ms, at: Date.now() });
      return result;
    } catch (error) {
      const info = mapThrown(provider, error, null);
      log(info);
      throw isAiError(error) ? error : new AiError(info);
    } finally {
      report(note);
    }
  }

  /**
   * Mentor's `/ai/ground` (k-0806, CONTRACT v1.10 §3b): labels only. Never throws: any refusal
   * (404 not for this account or off, 403 `desktop_only`, 429) or failure is null, logged as
   * `{status}` only, and the caller goes on as without it. Nothing it sends or gets is logged.
   */
  async function ground(req: GroundRequest): Promise<GroundLabels[] | null> {
    const body = groundBody(req.items);
    if (!body || req.signal.aborted || blocked(false)) return null;
    const note: RelayOutcome = {};
    try {
      const started = http.now();
      const res = await request(
        { url: `${trimBase(cfg.baseUrl)}/ground`, headers: { 'content-type': 'application/json', authorization: `Bearer ${key ?? ''}` }, body: JSON.stringify(body) },
        req.signal,
        GROUND_TIMEOUT_MS,
      );
      if (res.status < 200 || res.status >= 300) {
        noteFailure(note, res);
        if (res.status !== 404) console.warn('Notes labels not available', { status: res.status });
        return null;
      }
      const labels = readGround(res.body, new Set(body.items.map((i) => i.key)));
      if (!labels) return null;
      const m = typeof res.body === 'object' && res.body !== null ? (res.body as { mentor?: unknown }).mentor : undefined;
      const receipt = (typeof m === 'object' && m !== null ? m : {}) as Record<string, unknown>;
      const fin = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
      if (fin(receipt.balance) !== undefined) note.balance = fin(receipt.balance);
      recordUsage({ job, feature: req.feature, provider, family: preset.family, relay: true, model: typeof receipt.model === 'string' ? receipt.model : 'embedding', charged: fin(receipt.charged), ms: http.now() - started, at: Date.now() });
      return labels;
    } catch (error) {
      const info = mapThrown(provider, error, null);
      if (info.kind !== 'cancelled') console.warn('Notes labels not available', { kind: info.kind, status: info.status });
      return null;
    } finally {
      report(note);
    }
  }

  return {
    async stream(req, onText) {
      const note: RelayOutcome = {};
      try {
        const res = await onModel(req, (m) => stream(req, onText, note, m));
        logUsage(req, res);
        return res;
      } catch (error) {
        const info = mapThrown(provider, error, null);
        log(info);
        throw isAiError(error) ? error : new AiError(info);
      } finally {
        report(note);
      }
    },

    async complete(req) {
      const note: RelayOutcome = {};
      try {
        const res = await onModel(req, (m) => complete(req, note, m));
        logUsage(req, res);
        return res;
      } catch (error) {
        const info = mapThrown(provider, error, null);
        log(info);
        throw isAiError(error) ? error : new AiError(info);
      } finally {
        report(note);
      }
    },

    ...(preset.relay === 'mentor' ? { decide: (req: DecideRequest) => decide(req) } : {}),
    ...(grounds ? { ground: (req: GroundRequest) => ground(req) } : {}),

    async listModels(signal) {
      if (blocked(false) || preset.relay) return [];
      try {
        const res = await request(adapter.models(preset, cfg), signal, PROBE_TIMEOUT_MS);
        return res.status >= 200 && res.status < 300 ? adapter.parseModels(res.body) : [];
      } catch {
        return [];
      }
    },
  };
}

const TEST_SYSTEM = [
  'Translate the text of each item from English into Traditional Chinese as used in Hong Kong secondary-school Economics.',
  'Use this glossary term exactly: price level → 物價水平',
  'Return every item with the same key.',
].join('\n');
const TEST_PAYLOAD = JSON.stringify({ items: [{ key: 't1', text: 'Price level' }] });
const TEST_TERM = '物價水平';

/**
 * One real item through the same client (key, region, CORS, model and output dialect in one
 * call; the working rung is cached). Any reply counts as connected; `followedGlossary` says
 * whether it used the pinned term.
 */
export async function testConnection(
  config: ProviderConfig,
  signal: AbortSignal,
  deps?: Partial<HttpDeps>,
): Promise<ConnectionTest> {
  const preset = presetFor(config.provider);
  const thinks = preset.models.some((m) => m.id === config.model && m.extra?.thinkingLevel && m.extra.thinkingLevel !== 'minimal');
  try {
    const res = await createClient(config, deps).complete({
      system: TEST_SYSTEM,
      turns: [{ role: 'user', content: TEST_PAYLOAD }],
      schema: ITEMS_SCHEMA,
      maxOutputTokens: Math.min(preset.outputCap, 2048 + thinkingRoom(preset, thinks ? 4096 : 0)),
      feature: 'test',
      signal,
      timeoutMs: PROBE_TIMEOUT_MS,
    });
    const sample = (parseItemsPayload(res.text)?.[0]?.text ?? res.text).trim().slice(0, 120);
    return { ok: true, ms: res.ms, model: res.model, sample, followedGlossary: sample.includes(TEST_TERM) };
  } catch (error) {
    return { ok: false, error: mapThrown(config.provider, error, null) };
  }
}
