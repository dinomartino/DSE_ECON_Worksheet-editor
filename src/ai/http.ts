import { mapThrown, retryDelayMs } from './errors';
import { AiError, type HttpDeps, type ProviderId } from './types';

/**
 * The only file in `src/` that calls `fetch` (`src/test/networkCalls.test.ts`): the privacy
 * copy promises nothing is sent anywhere else. The key travels only in a header, never in
 * a URL; `redirect:'error'` stops that header following a redirect to another host.
 */

export const MAX_BODY_BYTES = 2 * 1024 * 1024;
export const MAX_STREAM_BYTES = 8 * 1024 * 1024;
export const COMPLETION_TIMEOUT_MS = 120_000;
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
  timeoutMs: number;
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

/**
 * One request with the transport retries: a 429 once (only when the wait asked for is
 * ≤ 20 s), a 5xx or overload twice (1 s, 3 s, jittered), a network TypeError once. Every
 * retry sends the same headers, so a relay's `Idempotency-Key` repeats with it; a timeout or
 * the caller's cancel is never retried. Returns
 * the final response whatever its status; throws `AiError` only for a thrown failure. The
 * caller's signal and the timer are combined by hand (no `AbortSignal.any` in older WKWebView).
 */
export async function send(deps: HttpDeps, req: HttpRequest): Promise<HttpResponse> {
  const { provider } = req;
  if (req.signal.aborted) throw new AiError(mapThrown(provider, null, 'user'));
  const controller = new AbortController();
  let reason: 'user' | 'timeout' | null = null;
  const onAbort = () => {
    reason ??= 'user';
    controller.abort();
  };
  req.signal.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => {
    reason ??= 'timeout';
    controller.abort();
  }, req.timeoutMs);
  const fail = (error: unknown) => new AiError(mapThrown(provider, error, reason));
  const pause = async (ms: number) => {
    try {
      await deps.sleep(ms, controller.signal);
    } catch (error) {
      throw fail(error);
    }
    if (controller.signal.aborted) throw fail(abortError());
  };

  try {
    let serverRetries = 0;
    let rateRetried = false;
    let networkRetried = false;
    for (;;) {
      let status: number;
      let headers: Headers;
      let body: unknown;
      try {
        const res = await deps.fetch(req.url, {
          method: req.method,
          headers: req.headers,
          body: req.body,
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          cache: 'no-store',
          redirect: 'error',
          mode: 'cors',
          signal: controller.signal,
        });
        status = res.status;
        headers = res.headers;
        body = parseBody(await readCapped(res));
      } catch (error) {
        if (!reason && error instanceof TypeError && !networkRetried) {
          networkRetried = true;
          await pause(NETWORK_RETRY_MS);
          continue;
        }
        throw fail(error);
      }
      // Mentor's month limit, daily pause and switch-off don't lift in seconds (k-0519); a deadline was charged (k-0521).
      if (req.provider === 'mentor' && relayFinal(body)) return { status, headers, body };
      if (status === 429 && !rateRetried) {
        const wait = retryDelayMs(body, headers) ?? RATE_LIMIT_DEFAULT_MS;
        if (wait <= RATE_LIMIT_MAX_WAIT_MS) {
          rateRetried = true;
          await pause(wait);
          continue;
        }
      }
      if (isServerError(status, body) && serverRetries < SERVER_RETRY_MS.length) {
        await pause(SERVER_RETRY_MS[serverRetries++] + Math.floor(Math.random() * 250));
        continue;
      }
      return { status, headers, body };
    }
  } finally {
    clearTimeout(timer);
    req.signal.removeEventListener('abort', onAbort);
  }
}

/**
 * One streamed request (k-0514): no retries (a stream that restarts would repeat text the
 * caller already showed). A non-2xx answer comes back as a normal response (its body read and
 * parsed); a 2xx one is read as server-sent events and each `data:` payload goes to `onData`.
 * Same caller-signal + timer rules as `send`; the timer covers the whole stream.
 */
export async function sendStream(deps: HttpDeps, req: HttpRequest, onData: (data: string) => void): Promise<HttpResponse | { status: number; headers: Headers; body: null }> {
  const { provider } = req;
  if (req.signal.aborted) throw new AiError(mapThrown(provider, null, 'user'));
  const controller = new AbortController();
  let reason: 'user' | 'timeout' | null = null;
  const onAbort = () => {
    reason ??= 'user';
    controller.abort();
  };
  req.signal.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => {
    reason ??= 'timeout';
    controller.abort();
  }, req.timeoutMs);
  try {
    const res = await deps.fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      redirect: 'error',
      mode: 'cors',
      signal: controller.signal,
    });
    if (res.status < 200 || res.status >= 300) return { status: res.status, headers: res.headers, body: parseBody(await readCapped(res)) };
    if (!res.body) {
      for (const line of (await readCapped(res)).split('\n')) if (line.startsWith('data:')) onData(line.slice(5).trim());
      return { status: res.status, headers: res.headers, body: null };
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let pending = '';
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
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
    return { status: res.status, headers: res.headers, body: null };
  } catch (error) {
    throw new AiError(mapThrown(provider, error, reason));
  } finally {
    clearTimeout(timer);
    req.signal.removeEventListener('abort', onAbort);
  }
}
