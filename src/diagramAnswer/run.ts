import { aiErrorInfo, mapThrown } from '@/ai/errors';
import type { AiClient, AiErrorInfo, CompletionResult, ProviderPreset } from '@/ai/types';
import type { Diagram } from '@/model/diagram';
import type { Side } from '@/model/textSlots';
import { drawAndCheck, repairable } from './check';
import { buildPayload, buildRepairRequest, buildRequest, parseReply } from './prompt';
import type { AnswerPiece, AnswerReply, DrawResult } from './types';

/**
 * One request: the call, the checks, at most one repair turn on failed steps (as the
 * studio's diagram maker), and the better of the two replies. Nothing here touches the
 * document; the result is a proposal (`proposal.ts`).
 */

export interface DrawAnswerDeps {
  client: AiClient;
  preset: ProviderPreset;
}

export interface DrawAnswerInput {
  diagram: Diagram;
  question: string;
  pieces: readonly AnswerPiece[];
  sides: readonly Side[];
  /** The side the pieces are written in. */
  language: Side;
  widthPx: number;
  mint: () => string;
}

export type DrawAnswerOutcome =
  | {
      kind: 'ok';
      reply: AnswerReply;
      result: DrawResult & { studentKept: boolean };
      /** Calls made (1, or 2 with the repair). */
      calls: number;
      repaired: boolean;
      /** Credits charged by the relay, when it says. */
      charged?: number;
    }
  | { kind: 'error'; error: AiErrorInfo };

const failedCount = (result: DrawResult) => result.outcomes.filter((o) => o.status === 'failed').length;
const drawnCount = (result: DrawResult) => result.outcomes.filter((o) => o.status === 'ok' || o.status === 'look').length;

export async function drawAnswer(input: DrawAnswerInput, deps: DrawAnswerDeps, signal: AbortSignal): Promise<DrawAnswerOutcome> {
  const { client, preset } = deps;
  const payload = buildPayload(input.diagram, input.question, input.pieces, input.language);
  const first = buildRequest(payload, preset, signal);
  let charged = 0;
  const call = async (req: typeof first): Promise<CompletionResult> => {
    const res = await client.complete(req);
    if (typeof res.charged === 'number') charged += res.charged;
    return res;
  };
  const draw = (reply: AnswerReply) =>
    drawAndCheck({ diagram: input.diagram, steps: reply.steps, pieces: input.pieces, sides: input.sides, mint: input.mint, widthPx: input.widthPx });

  try {
    const res = await call(first);
    if (res.finish === 'length') return { kind: 'error', error: aiErrorInfo('truncated', preset.id) };
    if (res.finish === 'safety') return { kind: 'error', error: aiErrorInfo('safety', preset.id) };
    let reply = parseReply(res.text);
    let raw = res.text;
    let calls = 1;
    if (!reply) {
      // Not the JSON asked for: ask once more, the same question.
      const again = await call(first);
      calls += 1;
      reply = parseReply(again.text);
      raw = again.text;
      if (!reply) return { kind: 'error', error: aiErrorInfo('badOutput', preset.id) };
    }
    let result = draw(reply);
    let repaired = false;
    const failed = repairable(result.outcomes);
    if (failed.length && calls === 1 && !signal.aborted) {
      const fix = await call(buildRepairRequest(first, raw, failed));
      calls += 1;
      const fixed = parseReply(fix.text);
      if (fixed) {
        const second = draw(fixed);
        // The repair wins only when it leaves fewer failures and draws no less.
        if (failedCount(second) < failedCount(result) && drawnCount(second) >= drawnCount(result)) {
          result = second;
          reply = fixed;
          repaired = true;
        }
      }
    }
    return { kind: 'ok', reply, result, calls, repaired, ...(charged ? { charged } : {}) };
  } catch (error) {
    return { kind: 'error', error: mapThrown(preset.id, error, signal.aborted ? 'user' : null) };
  }
}
