import { geminiAdapter } from './gemini';
import { groundingField, readGroundingReceipt } from '../grounding';
import { balanceOf } from '../relayOutcome';
import type { CompletionRequest } from '../types';
import { isRecord, trimBase, type Adapter } from './adapter';

/**
 * DSEcon Mentor's relay (k-0519, the k-0518 notes (outside the repo) §3): Gemini's own request,
 * wrapped as `{ feature, stream, request }` and sent to `POST {base}/generate` with the
 * sign-in token as a bearer. The server picks the model (the URL names none). The whole
 * answer is `{ response: <Gemini's>, mentor: {…} }`; a stream passes Gemini's chunks
 * through and ends with Mentor's receipt (`event: mentor`) or `event: error`, so a stream
 * without the receipt failed (`mustSettle`). `Idempotency-Key` (k-0521 F10, CONTRACT v1.3)
 * carries `req.requestKey`: a key Mentor already saw answers `409 duplicate_request`, never charged.
 * `grounding` (k-0806, CONTRACT v1.10 §3b) goes beside `request` only when the request carries
 * one, which the client allows only for an account `/ai/credits` offered it to: without it the
 * body is exactly as before. The receipt's `grounding` (counts only) comes back on the result.
 */

/** A key Mentor accepts (CONTRACT v1.3): 8–100 of letters, digits and `- _ . :`; anything else is not sent. */
const REQUEST_KEY = /^[A-Za-z0-9._:-]{8,100}$/;

function wrap(wire: ReturnType<Adapter['build']>, req: CompletionRequest, stream: boolean, base: string, token: string | null) {
  const headers: Record<string, string> = { 'content-type': 'application/json', authorization: `Bearer ${token ?? ''}` };
  if (req.requestKey && REQUEST_KEY.test(req.requestKey)) headers['idempotency-key'] = req.requestKey;
  const grounding = groundingField(req.grounding);
  return {
    url: `${trimBase(base)}/generate`,
    headers,
    body: JSON.stringify({ feature: req.feature ?? 'other', stream, request: JSON.parse(wire.body ?? '{}') as unknown, ...(grounding ? { grounding } : {}) }),
  };
}

export const mentorAdapter: Adapter = {
  rungs: (preset) => geminiAdapter.rungs(preset),

  build(preset, config, req, dialect) {
    return wrap(geminiAdapter.build(preset, config, req, dialect), req, false, config.baseUrl, config.apiKey);
  },

  extract(body) {
    if (!isRecord(body)) return null;
    const out = geminiAdapter.extract(body.response);
    // `mentor.balance`: the credits left after this call (k-0524); `mentor.charged`: what it cost (k-0537).
    const balance = isRecord(body.mentor) ? balanceOf(body.mentor.balance) : undefined;
    const charged = isRecord(body.mentor) ? balanceOf(body.mentor.charged) : undefined;
    const grounding = isRecord(body.mentor) ? readGroundingReceipt(body.mentor.grounding) : undefined;
    if (!out) return out;
    return { ...out, ...(balance !== undefined ? { balance } : {}), ...(charged !== undefined ? { charged } : {}), ...(grounding ? { grounding } : {}) };
  },

  buildStream(preset, config, req, dialect) {
    return wrap(geminiAdapter.build(preset, config, req, dialect), req, true, config.baseUrl, config.apiKey);
  },

  streamPiece(event) {
    if (!isRecord(event)) return null;
    // `event: error` (`{"error":"upstream_error","refunded":true}`; `deadline` is charged) and Gemini's own error chunk.
    const balance = balanceOf(event.balance);
    const left = balance === undefined ? {} : { balance };
    if (typeof event.error === 'string') return { error: event.error, ...(typeof event.charged === 'number' ? { errorCharged: event.charged } : {}), ...left };
    // `event: mentor`: the receipt that closes a stream that went well.
    if (typeof event.requestId === 'string' && 'charged' in event) {
      const charged = balanceOf(event.charged);
      const grounding = readGroundingReceipt(event.grounding);
      return { settled: true, ...left, ...(charged !== undefined ? { charged } : {}), ...(grounding ? { grounding } : {}) };
    }
    return geminiAdapter.streamPiece(event);
  },

  mustSettle: true,

  models() {
    // One server-chosen model: nothing to list.
    return { url: '', headers: {} };
  },

  parseModels: () => [],
};
