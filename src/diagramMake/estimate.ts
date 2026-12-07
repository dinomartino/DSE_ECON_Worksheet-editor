import { addJobs, textTokens, type CreditJob } from '@/ai/credits';
import { systemPrompt as answerPrompt } from '@/diagramAnswer/prompt';
import { buildPayload as diagramPayload, systemPrompt as diagramPrompt } from '@/diagramGen/prompt';
import { DIAGRAM_SPEC_SCHEMA } from '@/diagramGen/schema';
import { buildPayload as recreatePayload, recreateJob } from '@/diagramRecreate/prompt';
import { pictureContext } from '@/diagramRecreate/target';
import type { Side } from '@/model/textSlots';
import type { Worksheet } from '@/model/types';
import { sideOf } from './triage';
import type { Job, Triage } from './types';

/**
 * "About N credits" before a run (plan §3), uncached: each job priced as its engine's own call.
 * Live measurements (dev Mentor): a recreate ~37 cold, a diagram-maker call ~31–38 cold (k-0596),
 * an answer drawing ~7–11 (k-0654). Back-to-back calls reuse the cached instructions and cost
 * less, so a whole question usually comes in under this.
 */

/** The diagram maker's call: its fixed prompt, its schema and the words, ~1,500 tokens out with thinking, and its repair share. */
function diagramCall(question: string, key: string, sides: readonly Side[]): CreditJob {
  const text = textTokens(diagramPrompt()) + textTokens(JSON.stringify(DIAGRAM_SPEC_SCHEMA)) + textTokens(JSON.stringify(diagramPayload({ question, key, sides }, false)));
  // JSON-heavy, as Recreate's: Gemini counts ~1.3× the guess. One call in four repairs (k-0596 live runs).
  const input = Math.ceil(text * 1.3);
  return { inputTokens: Math.ceil(input * 1.25), outputTokens: Math.ceil(1500 * 1.25), feature: 'studio.diagram' };
}

/** An answer drawing: its small fixed prompt, the diagram in words and the answer (~1k tokens), ~600 out. */
function answerCall(): CreditJob {
  return { inputTokens: textTokens(answerPrompt()) + 1200, outputTokens: 900, feature: 'diagram.answer' };
}

export function jobEstimate(worksheet: Worksheet, job: Job, sides: readonly Side[]): CreditJob {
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

export function triageEstimate(worksheet: Worksheet, triage: Triage, sides: readonly Side[]): CreditJob | null {
  if (!triage.jobs.length) return null;
  return addJobs(...triage.jobs.map((job) => jobEstimate(worksheet, job, sides)));
}
