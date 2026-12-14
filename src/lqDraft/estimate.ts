import type { CreditJob } from '@/ai/credits';

/**
 * What ✦ Draft a long question costs before it runs (k-0797), for the dialog's estimate:
 * the pick (`questionStudio/pick.ts`: the syllabus list in, a few lines out) plus one write
 * (the rules, ~5 model questions a language in; a whole question with its schemes out, ~1 500
 * tokens a language). Priced as `studio.write`, the feature both calls are recorded under
 * (`ai/types.ts:AiFeature`; the pick is `studio.pick`, the same model today). An estimate to
 * re-measure after the first live runs, like `studioJob`.
 */
export const PICK_TOKENS = { input: 9000, output: 300 } as const;

export function lqDraftJob(sides: number, examples = 5): CreditJob {
  const n = Math.max(1, sides);
  return {
    inputTokens: PICK_TOKENS.input + 1800 + examples * 650 * n,
    outputTokens: PICK_TOKENS.output + 600 + 1500 * n,
    feature: 'studio.write',
  };
}

/**
 * What a change to an LQ draft costs (k-0906, `change.ts`): one write, no pick and no real long
 * questions; the draft itself goes in (about what it came out as) with the rules and the change
 * rules, and the changed question comes out.
 */
export function lqChangeJob(sides: number): CreditJob {
  const n = Math.max(1, sides);
  return { inputTokens: 2300 + 1500 * n, outputTokens: 600 + 1500 * n, feature: 'studio.write' };
}
