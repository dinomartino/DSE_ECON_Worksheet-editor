import type { CreditJob } from '@/ai/credits';

/**
 * What each call of the DRQ writer costs before it runs (k-0855; the calls apart, k-1037), for a
 * card's estimate, priced as `studio.write`, the feature all of them are recorded under. The plan:
 * the syllabus list and the rules in, a short plan out. The write: the rules and the plan in, a
 * whole DRQ with its schemes out (~4 500 tokens a language with the essay's grid). Both read the
 * whole DRQs shown as models, and the articles. Guesses until the first live run (the user's
 * OK), like `lqDraftJob`; the plan's own figure was ≈ 110 credits.
 */
export const DRQ_PLAN_TOKENS = { input: 11000, output: 900 } as const;
/** What the teacher's notes add to a call that may use them (k-1077): Mentor sends at most five passages, ≈ 3,000 tokens. Finding them costs next to nothing. */
export const DRQ_NOTES_TOKENS = 3000;
const noteTokens = (notes: boolean) => (notes ? DRQ_NOTES_TOKENS : 0);
/** One whole DRQ sent to the model, a language. */
const TOKENS_A_DRQ = 2500;

const langs = (sides: number) => Math.max(1, sides);
const articleTokens = (chars: number) => Math.ceil(chars / 3);

export function drqPlanJob(sides: number, examples = 2, articleChars = 0, notes = false): CreditJob {
  return { inputTokens: DRQ_PLAN_TOKENS.input + examples * TOKENS_A_DRQ * langs(sides) + articleTokens(articleChars) + noteTokens(notes), outputTokens: DRQ_PLAN_TOKENS.output, feature: 'studio.write' };
}

export function drqWriteJob(sides: number, examples = 2, articleChars = 0, notes = false): CreditJob {
  return { inputTokens: 4000 + examples * TOKENS_A_DRQ * langs(sides) + articleTokens(articleChars) + noteTokens(notes), outputTokens: 1000 + 4500 * langs(sides), feature: 'studio.write' };
}

/** Both calls: a whole DRQ from nothing. */
export function drqDraftJob(sides: number, examples = 2, articleChars = 0, notes = false): CreditJob {
  const [plan, write] = [drqPlanJob(sides, examples, articleChars, notes), drqWriteJob(sides, examples, articleChars, notes)];
  return { inputTokens: plan.inputTokens + write.inputTokens, outputTokens: plan.outputTokens + write.outputTokens, feature: 'studio.write' };
}

/**
 * A change: the rules, the syllabus list and the DRQ itself (its facts and schemes make it twice an
 * example's length) in, and only the pieces that change out: a source and a part or two, say, with the essay.
 */
export function drqEditJob(sides: number, articleChars = 0, notes = false): CreditJob {
  return { inputTokens: DRQ_PLAN_TOKENS.input + 5000 + 2 * TOKENS_A_DRQ * langs(sides) + articleTokens(articleChars) + noteTokens(notes), outputTokens: 1000 + 2500 * langs(sides), feature: 'studio.write' };
}
