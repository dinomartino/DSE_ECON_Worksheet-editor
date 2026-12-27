import { aiErrorInfo, mapThrown, retryDelayMs } from './errors';
import { AiError, type HttpDeps, type ProviderId } from './types';

/**
 * The only file in `src/` that calls `fetch` (`src/test/networkCalls.test.ts`): the privacy
 * copy promises nothing is sent anywhere else. The key travels only in a header, never in
 * a URL; `redirect:'error'` stops that header following a redirect to another host.
 */

export const MAX_BODY_BYTES = 2 * 1024 * 1024;
export const MAX_STREAM_BYTES = 8 * 1024 * 1024;
export const COMPLETION_TIMEOUT_MS = 120_000;
/** A streamed request (k-1039): stopped after this long with nothing arriving (a provider's keep-alive counts as something)… */
export const STREAM_SILENCE_MS = 90_000;
/** …and after this long whatever arrives. */
export const STREAM_TIMEOUT_MS = 600_000;
/** Mentor stops a call at about 270 s and asks for ≥ 300 s (CONTRACT v1.3); the editor never abandons a job Mentor still finishes and charges (k-0521 F10). */
export const RELAY_TIMEOUT_MS = 330_000;
export const PROBE_TIMEOUT_MS = 30_000;
const RATE_LIMIT_MAX_WAIT_MS = 20_000;
const RATE_LIMIT_DEFAULT_MS = 3_000;
const SERVER_RETRY_MS = [1_000, 3_000];
const NETWORK_RETRY_MS = 1_000;

export interface HttpRequest {
  provider: ProviderId;
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
  /** The whole request: every try, the waits between them and the reading. */
  timeoutMs: number;
  /** An AI job, charged for what it wrote: once its answer has begun, a dropped line is never asked again here (k-1132). */
  paid?: boolean;
  /** `sendStream` only: also stop after this long with no bytes arriving. */
  silenceMs?: number;
}
/** Parsed JSON when the body is JSON, else the (capped) text. */
export interface HttpResponse { status: number; headers: Headers; body: unknown }

function abortError(): DOMException {
  return new DOMException('Aborted', 'AbortError');
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(abortError());
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** Real fetch, clock and sleep; `fetch` is looked up per call so a stubbed global still works. */
export function defaultHttpDeps(): HttpDeps {
  return { fetch: (input, init) => fetch(input, init), now: () => Date.now(), sleep };
}

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return (await res.text()).slice(0, MAX_BODY_BYTES);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let out = '';
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const room = MAX_BODY_BYTES - bytes;
    bytes += value.byteLength;
    if (value.byteLength >= room) {
      out += decoder.decode(value.subarray(0, room), { stream: true });
      await reader.cancel().catch(() => undefined);
      break;
    }
    out += decoder.decode(value, { stream: true });
  }
  return out + decoder.decode();
}

function parseBody(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * Mentor relay answers a retry can't change (the k-0518 notes (outside the repo) §4–5), and `deadline`
 * (v1.3): a 504 that was charged, so asking again would pay twice for the same job. `decide_off`
 * (v1.7, k-0567): `/ai/decide` is switched off; the caller moves the job to `/ai/generate`.
 * `decide_failed` (v1.8, k-0567): Jev failed on a job whose caller has its own fallback (the studio read).
 */
const RELAY_FINAL = new Set(['monthly_cap', 'hosted_ai_paused', 'hosted_ai_off', 'deadline', 'duplicate_request', 'decide_off', 'decide_failed']);
const relayFinal = (body: unknown) =>
  typeof body === 'object' && body !== null && RELAY_FINAL.has(String((body as { error?: unknown }).error));

const isServerError = (status: number, body: unknown) =>
  status >= 500 || (typeof body === 'object' && JSON.stringify(body ?? '').includes('overloaded_error'));

/** The caller's cancel and the request's two limits on one controller, combined by hand (no `AbortSignal.any` in older WKWebView). */
function limits(req: HttpRequest) {
  const controller = new AbortController();
  let reason: 'user' | 'timeout' | null = null;
  const stop = (why: 'user' | 'timeout') => {
    reason ??= why;
    controller.abort();
  };
  const onAbort = () => stop('user');
  req.signal.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => stop('timeout'), req.timeoutMs);
  let quiet: ReturnType<typeof setTimeout> | undefined;
  return {
    signal: controller.signal,
    reason: () => reason,
    /** Something arrived (or a try began): the silence is counted from now. */
    heard() {
      if (req.silenceMs === undefined) return;
      clearTimeout(quiet);
      quiet = setTimeout(() => stop('timeout'), req.silenceMs);
    },
    fail: (error: unknown) => new AiError(mapThrown(req.provider, error, reason)),
    done() {
      clearTimeout(timer);
      clearTimeout(quiet);
      req.signal.removeEventListener('abort', onAbort);
    },
  };
}
type Limits = ReturnType<typeof limits>;

const fetchOnce = (deps: HttpDeps, req: HttpRequest, signal: AbortSignal) =>
  deps.fetch(req.url, {
    method: req.method,
    headers: req.headers,
    body: req.body,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    redirect: 'error',
    mode: 'cors',
    signal,
  });

/**
 * `once`, with the transport retries: a 429 once (only when the wait asked for is ≤ 20 s), a 5xx
 * or overload twice (1 s, 3 s, jittered), a network TypeError once. Every retry sends the same
 * headers, so a relay's `Idempotency-Key` repeats with it; a timeout, the caller's cancel or a
 * reply that broke off part-way (`cutOff`, k-1132: it may be charged) is never retried. `broke`: a 2xx answer that failed all the same (a stream's error event).
 */
async function withRetries(deps: HttpDeps, req: HttpRequest, on: Limits, once: () => Promise<HttpResponse>, broke: () => boolean = () => false): Promise<HttpResponse> {
  const pause = async (ms: number) => {
    try {
      await deps.sleep(ms, on.signal);
    } catch (error) {
      throw on.fail(error);
    }
    if (on.signal.aborted) throw on.fail(abortError());
  };
  let serverRetries = 0;
  let rateRetried = false;
  let networkRetried = false;
  for (;;) {
    let res: HttpResponse;
    try {
      res = await once();
    } catch (error) {
      if (!on.reason() && error instanceof TypeError && !networkRetried) {
        networkRetried = true;
        await pause(NETWORK_RETRY_MS);
        continue;
      }
      throw on.fail(error);
    }
    const { status, headers, body } = res;
    // Mentor's month limit, daily pause and switch-off don't lift in seconds (k-0519); a deadline was charged (k-0521).
    if (req.provider === 'mentor' && relayFinal(body)) return res;
    if (status === 429 && !rateRetried) {
      const wait = retryDelayMs(body, headers) ?? RATE_LIMIT_DEFAULT_MS;
      if (wait <= RATE_LIMIT_MAX_WAIT_MS) {
        rateRetried = true;
        await pause(wait);
        continue;
      }
    }
    if ((isServerError(status, body) || (status >= 200 && status < 300 && broke())) && serverRetries < SERVER_RETRY_MS.length) {
      await pause(SERVER_RETRY_MS[serverRetries++] + Math.floor(Math.random() * 250));
      continue;
    }
    return res;
  }
}

/**
 * Reads an answer that has begun. The line dropping now is a reply cut off part-way (k-1132):
 * the provider may charge for it, so it is an `AiError` no retry touches. A cancel or a timeout
 * keeps its own meaning.
 */
async function readBegun<T>(req: HttpRequest, on: Limits, begun: () => boolean, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (on.reason() || !begun()) throw error;
    throw new AiError(aiErrorInfo('server', req.provider, { cutOff: true, detail: error instanceof Error ? error.message : undefined }));
  }
}

/**
 * One request with the transport retries (`withRetries`). Returns the final response whatever
 * its status; throws `AiError` only for a thrown failure. One timer covers all of it.
 */
export async function send(deps: HttpDeps, req: HttpRequest): Promise<HttpResponse> {
  if (req.signal.aborted) throw new AiError(mapThrown(req.provider, null, 'user'));
  const on = limits(req);
  try {
    return await withRetries(deps, req, on, async () => {
      const res = await fetchOnce(deps, req, on.signal);
      const text = await readBegun(req, on, () => req.paid === true && res.ok, () => readCapped(res));
      return { status: res.status, headers: res.headers, body: parseBody(text) };
    });
  } finally {
    on.done();
  }
}

/** A streamed reply nobody watches (k-1039): asked for again as `send` does, while nothing of it has arrived. */
export interface Unwatched {
  /** A try begins: forget what the last one brought. */
  begin(): void;
  /** The stream ended in an error or cut short, before any of the reply arrived. */
  broke(): boolean;
}

/**
 * One streamed request (k-0514). A non-2xx answer comes back as a normal response (its body read
 * and parsed); a 2xx one is read as server-sent events, each `data:` payload goes to `onData`,
 * and the body comes back null. The caller's cancel and `timeoutMs` as in `send`, plus
 * `silenceMs`. No retries (a stream that restarts would repeat text the caller already showed),
 * unless the reply is `unwatched`: then `send`'s. `begun`: part of the reply has arrived, so a
 * dropped line is a reply cut off (`readBegun`).
 */
export async function sendStream(deps: HttpDeps, req: HttpRequest, onData: (data: string) => void, unwatched?: Unwatched, begun: () => boolean = () => false): Promise<HttpResponse> {
  if (req.signal.aborted) throw new AiError(mapThrown(req.provider, null, 'user'));
  const on = limits(req);
  const once = async (): Promise<HttpResponse> => {
    unwatched?.begin();
    on.heard();
    const res = await fetchOnce(deps, req, on.signal);
    on.heard();
    if (res.status < 200 || res.status >= 300) return { status: res.status, headers: res.headers, body: parseBody(await readCapped(res)) };
    await readBegun(req, on, begun, () => readEvents(res, onData, on.heard));
    return { status: res.status, headers: res.headers, body: null };
  };
  try {
    return unwatched ? await withRetries(deps, req, on, once, unwatched.broke) : await once();
  } catch (error) {
    throw on.fail(error);
  } finally {
    on.done();
  }
}

/** A 2xx stream's `data:` payloads, in order; `heard` on every piece of it, keep-alives too. */
async function readEvents(res: Response, onData: (data: string) => void, heard: () => void): Promise<void> {
  if (!res.body) {
    for (const line of (await readCapped(res)).split('\n')) if (line.startsWith('data:')) onData(line.slice(5).trim());
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    heard();
    bytes += value.byteLength;
    if (bytes > MAX_STREAM_BYTES) {
      await reader.cancel().catch(() => undefined);
      break;
    }
    pending += decoder.decode(value, { stream: true });
    let at: number;
    while ((at = pending.indexOf('\n')) !== -1) {
      const line = pending.slice(0, at).replace(/\r$/, '');
      pending = pending.slice(at + 1);
      if (line.startsWith('data:')) onData(line.slice(5).trim());
    }
  }
  pending += decoder.decode();
  if (pending.startsWith('data:')) onData(pending.slice(5).trim());
}
