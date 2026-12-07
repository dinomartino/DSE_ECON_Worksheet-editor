import { PRESETS } from '@/ai/providers';
import type { AiClient, AiFeature, CompletionRequest, CompletionResult } from '@/ai/types';
import { systemPrompt as answerSystem, DRAW_ANSWER_SCHEMA, SHAPE_HINT as ANSWER_HINT } from '@/diagramAnswer/prompt';
import { systemPrompt as diagramSystem } from '@/diagramGen/prompt';
import { DIAGRAM_SHAPE_HINT, DIAGRAM_SPEC_SCHEMA } from '@/diagramGen/schema';
import { systemPrompt as recreateSystem, RECREATE_SCHEMA, RECREATE_SHAPE_HINT } from '@/diagramRecreate/prompt';
import type { Side } from '@/model/textSlots';
import type { Worksheet } from '@/model/types';
import { runJobs, type MakeDeps } from './run';
import type { Job, Proposal, Triage } from './types';

/**
 * ✦ Make diagrams done by the teacher's own AI app (k-0764 step 4, plan §6): the same reading, the
 * same three engines with their checks, but every engine call is answered by the app instead of a
 * provider. `diagram_inputs` runs the jobs with a client that only records what each engine would
 * send (its request, word for word, and the pictures); `add_diagrams` runs them again with a client
 * that answers each call with the app's reply for that job. A repair turn gets the same reply back,
 * so the engine keeps the first and reports what failed: the app is told why and sends it again
 * (those turns cost its own plan, never credits). Nothing here touches the paper.
 */

/** The reply formats, one per engine: a picture copy, the diagram maker's spec, the answer drawing's steps. */
export type Format = 'recreate' | 'diagram' | 'steps';
export const FORMATS: readonly Format[] = ['recreate', 'diagram', 'steps'];

const FORMAT_OF: Partial<Record<AiFeature, Format>> = { 'diagram.recreate': 'recreate', 'studio.diagram': 'diagram', 'diagram.answer': 'steps' };

/**
 * The preset the engines shape their requests for. Nothing is sent to it: it only has to read
 * pictures (Recreate refuses a preset that cannot) and enforce no strict schema.
 */
export const APP_PRESET = PRESETS.gemini;

/** A format's instructions, as the engine's own request carries them. */
export function formatInstructions(format: Format): { system: string; schema: unknown; shapeHint: string } {
  if (format === 'recreate') return { system: recreateSystem(), schema: RECREATE_SCHEMA, shapeHint: RECREATE_SHAPE_HINT };
  if (format === 'diagram') return { system: diagramSystem(), schema: DIAGRAM_SPEC_SCHEMA, shapeHint: DIAGRAM_SHAPE_HINT };
  return { system: answerSystem(), schema: DRAW_ANSWER_SCHEMA, shapeHint: ANSWER_HINT };
}

/** One engine call as the app answers it: the request's last turn (parsed when it is JSON) and its pictures. */
export interface AppRequest {
  format: Format;
  request: unknown;
  /** `data:` URLs: the picture, then the page it was cut from (context only). */
  images: string[];
}

/** The app's replies for one job, each the JSON text its format asks for. */
export interface AppReplies {
  recreate?: string;
  diagram?: string;
  steps?: string;
}

export interface AppRun {
  proposals: Proposal[];
  /** Per job, the first request of each format its engines made (in order). */
  asked: Map<string, AppRequest[]>;
  /** Per job, the format it needed and had no reply for: its request is in `asked`. */
  missing: Map<string, Format>;
}

/** No reply for this call: the job stops there (an ordinary, non-fatal error, so the rest still run). */
class NoReply extends Error {
  constructor() {
    super('no reply from the app for this call');
    this.name = 'NoReply';
  }
}

function lastTurn(req: CompletionRequest): unknown {
  const content = req.turns[req.turns.length - 1]?.content ?? '';
  try {
    return JSON.parse(content);
  } catch {
    return content;
  }
}

/**
 * Runs `triage`'s jobs with the app's `replies` (by job id). With none at all it only records the
 * requests: every job stops at its first call, and a job drawn on another's result is not reached
 * (its request comes back from add_diagrams once the base exists).
 */
export async function runFromApp(
  worksheet: Worksheet,
  triage: Triage,
  sides: readonly Side[],
  replies: ReadonlyMap<string, AppReplies> = new Map(),
  page?: MakeDeps['page'],
): Promise<AppRun> {
  let current: Job | undefined;
  const asked = new Map<string, AppRequest[]>();
  const missing = new Map<string, Format>();
  const client: AiClient = {
    async complete(req: CompletionRequest): Promise<CompletionResult> {
      const job = current;
      const format = req.feature ? FORMAT_OF[req.feature] : undefined;
      if (!job || !format) throw new NoReply();
      const list = asked.get(job.id) ?? [];
      if (!list.some((r) => r.format === format)) {
        list.push({ format, request: lastTurn(req), images: (req.images ?? []).map((i) => i.dataUrl) });
        asked.set(job.id, list);
      }
      const text = replies.get(job.id)?.[format];
      if (text === undefined) {
        missing.set(job.id, format);
        throw new NoReply();
      }
      return { text, finish: 'stop', dialect: 'prompt', model: 'your AI app', ms: 0 };
    },
    listModels: async () => [],
  };
  const { proposals } = await runJobs(
    worksheet,
    triage,
    sides,
    { client, preset: APP_PRESET, ...(page ? { page } : {}) },
    new AbortController().signal,
    (p) => {
      if (p.state === 'running') current = p.job;
    },
  );
  return { proposals, asked, missing };
}
