import type { CreditJob } from '@/ai/credits';
import { drqDraftJob } from '@/drqDraft';
import { DRQ_PLAN_TOKENS } from '@/drqDraft/estimate';

/**
 * What each step of a DRQ costs before it runs (k-1029): the plan and the writing are two paid
 * calls with the teacher between them, so each has its own figure. Together they are
 * `drqDraftJob`, with the whole DRQs the plan reads too (the engine's figure counts them once).
 */
const TOKENS_A_DRQ = 2500;

export function drqPlanJob(sides: number, examples = 2, articleChars = 0): CreditJob {
  return { inputTokens: DRQ_PLAN_TOKENS.input + examples * TOKENS_A_DRQ * Math.max(1, sides) + Math.ceil(articleChars / 3), outputTokens: DRQ_PLAN_TOKENS.output, feature: 'studio.write' };
}

export function drqWriteJob(sides: number, examples = 2, articleChars = 0): CreditJob {
  const whole = drqDraftJob(sides, examples, articleChars);
  return { ...whole, inputTokens: whole.inputTokens - DRQ_PLAN_TOKENS.input - Math.ceil(articleChars / 3), outputTokens: whole.outputTokens - DRQ_PLAN_TOKENS.output };
}

/** A change sends the DRQ itself, facts and schemes in both languages, and no models of shape. */
export function drqChangeJob(sides: number, articleChars = 0): CreditJob {
  const write = drqWriteJob(sides, 0, articleChars);
  return { ...write, inputTokens: write.inputTokens + 2 * TOKENS_A_DRQ * Math.max(1, sides) };
}
