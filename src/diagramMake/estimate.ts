import { addJobs, textTokens, type CreditJob } from '@/ai/credits';
import type { AiFeature } from '@/ai/types';
import { systemPrompt as answerPrompt } from '@/diagramAnswer/prompt';
import { buildPayload as diagramPayload, systemPrompt as diagramPrompt } from '@/diagramGen/prompt';
import { DIAGRAM_SPEC_SCHEMA } from '@/diagramGen/schema';
import { buildPayload as recreatePayload, recreateJob } from '@/diagramRecreate/prompt';
import { pictureContext } from '@/diagramRecreate/target';
import { findDiagramBlock } from '@/model/edits';
import type { Side } from '@/model/textSlots';
import type { Worksheet } from '@/model/types';
import { isPartialFigure } from './run';
import { sideOf } from './triage';
import type { Job, Triage } from './types';

/**
 * "About N credits" before a run (plan §3): each job priced as its engine's own call. A run makes
 * its calls back to back, so after the first call of an engine its long instructions come from
 * Gemini's cache (billed at 1/20): those calls pay for their own part in full and the rest at the
 * cached rate. Calibrated on the k-0764 live set (gemini-4-hydrogen, 2026-12-07; 48 jobs): a picture
 * copy 12–33 credits (~24k tokens in, ~15k of them cached once warm), a diagram-maker call 9–39
 * (~21k in, ~19k cached), an answer drawing 5–15 (~2.7k in, too short to cache; 360–2,060 out
 * with thinking).
 */

/** The share of a warm call's input it still pays for at the full rate (its own part + the cached part at 1/20). */
const WARM_SHARE: Partial<Record<AiFeature, number>> = { 'diagram.recreate': 0.45, 'studio.diagram': 0.2 };

/** Engines that have made a call earlier in this run (a question's jobs, or a paper's in its order). */
export type Warm = Set<AiFeature>;

function priced(job: CreditJob, warm: Warm): CreditJob {
  const feature = job.feature;
  if (!feature) return job;
  const share = WARM_SHARE[feature];
  const out = warm.has(feature) && share ? { ...job, inputTokens: Math.ceil(job.inputTokens * share) } : job;
  warm.add(feature);
  return out;
}

/** The diagram maker's call: its fixed prompt, its schema and the words, ~1,500 tokens out with thinking, and its repair share. */
function diagramCall(question: string, key: string, sides: readonly Side[]): CreditJob {
  const text = textTokens(diagramPrompt()) + textTokens(JSON.stringify(DIAGRAM_SPEC_SCHEMA)) + textTokens(JSON.stringify(diagramPayload({ question, key, sides }, false)));
  // JSON-heavy, as Recreate's: Gemini counts ~1.3× the guess. One call in four repairs (k-0596 live runs).
  const input = Math.ceil(text * 1.3);
  return { inputTokens: Math.ceil(input * 1.25), outputTokens: Math.ceil(1500 * 1.25), feature: 'studio.diagram' };
}

/** An answer drawing: its small fixed prompt, the diagram in words and the answer (~1k tokens), ~1,300 out with thinking (median 1,219 live). */
function answerCall(): CreditJob {
  return { inputTokens: textTokens(answerPrompt()) + 1200, outputTokens: 1300, feature: 'diagram.answer' };
}

/** An answer whose figure is only partly printed (empty axes, one curve) is drawn whole by the diagram maker (run.ts). */
function partlyPrinted(worksheet: Worksheet, job: Extract<Job, { kind: 'answer' }>, side: Side): boolean {
  if (job.on.kind === 'diagram') {
    const block = findDiagramBlock(worksheet, job.on.blockId);
    return !!block && isPartialFigure(block.diagram);
  }
  // On a copy not made yet: judged by the picture's printed lines (the axes and at most one curve).
  const pictureId = job.on.jobId.startsWith('recreate:') ? job.on.jobId.slice('recreate:'.length) : '';
  const lines = pictureId ? pictureContext(worksheet, pictureId, side)?.block.pictureLines : undefined;
  return !!lines && lines.length <= 3;
}

/** One job, priced cold unless `warm` says its engine already ran in this run (and noting that it now has). */
export function jobEstimate(worksheet: Worksheet, job: Job, sides: readonly Side[], warm: Warm = new Set()): CreditJob {
  const side = sideOf(sides);
  if (job.kind === 'model') return addJobs(priced(diagramCall('', '', sides), warm), priced(answerCall(), warm));
  if (job.kind === 'answer' && partlyPrinted(worksheet, job, side)) return priced(diagramCall('', '', sides), warm);
  return priced(coldEstimate(worksheet, job, sides), warm);
}

function coldEstimate(worksheet: Worksheet, job: Job, sides: readonly Side[]): CreditJob {
  const side = sideOf(sides);
  switch (job.kind) {
    case 'recreate': {
      const context = pictureContext(worksheet, job.pictureId, side);
      if (!context) return { inputTokens: 0, outputTokens: 0 };
      const { block } = context;
      return recreateJob(recreatePayload({ sides, placement: context.placement, question: context.question, part: context.place.part, pictureWords: block.pictureWords ?? [], pictureLines: block.pictureLines, page: block.pagePicture }));
    }
    case 'figure':
      return diagramCall(job.words, '', sides);
    case 'answer':
      return answerCall();
    case 'model':
      // The scene path is one call; the other figures add an answer drawing.
      return addJobs(diagramCall('', '', sides), answerCall());
  }
}

/** A question's jobs; pass one `warm` through a paper's questions, in order, to price the whole run. */
export function triageEstimate(worksheet: Worksheet, triage: Triage, sides: readonly Side[], warm: Warm = new Set()): CreditJob | null {
  if (!triage.jobs.length) return null;
  return addJobs(...triage.jobs.map((job) => jobEstimate(worksheet, job, sides, warm)));
}
