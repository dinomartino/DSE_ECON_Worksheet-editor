import type { CreditJob } from '@/ai/credits';

/**
 * What a DRQ draft costs before it runs (k-0855), for a card's estimate: the plan (the
 * syllabus list and the rules in, a short plan out) plus one write (the rules, the plan and up
 * to two whole DRQs a language in; a whole DRQ with its schemes out, ~4 500 tokens a language with the essay's grid).
 * Priced as `studio.write`, the feature both calls are recorded under. A guess until the first
 * live run (the user's OK), like `lqDraftJob`; the plan's own figure was ≈ 110 credits.
 */
export const DRQ_PLAN_TOKENS = { input: 11000, output: 900 } as const;

export function drqDraftJob(sides: number, examples = 2, articleChars = 0): CreditJob {
  const n = Math.max(1, sides);
  return {
    inputTokens: DRQ_PLAN_TOKENS.input + 4000 + examples * 2500 * n + Math.ceil(articleChars / 3) * 2,
    outputTokens: DRQ_PLAN_TOKENS.output + 1000 + 4500 * n,
    feature: 'studio.write',
  };
}
