import type { CreditRates, MentorAccount } from './mentor';
import type { AiFeature } from './types';

/**
 * "Uses about N credits" before a run on the DSEcon Mentor account (k-0519, E4). An estimate,
 * not a quote: tokens are guessed from the text (a 中文 character ≈ 1 token, other text ≈ 4
 * characters a token), thinking is counted as output (Gemini bills it so), and the rates are
 * the account's, for the model the job's `feature` runs on (`/ai/credits` → `models`, v1.6;
 * an older Mentor's single `rates` otherwise; credits per million tokens). The server keeps the
 * real cost from Gemini's own counts.
 */

export interface CreditJob {
  inputTokens: number;
  outputTokens: number;
  /** The `feature` tag its calls send: the server picks the model, so the rates, by it (v1.6). */
  feature?: AiFeature;
  /**
   * The same job's input when Mentor answers it on Jev (`/ai/decide`, k-0567): Jev bills each
   * question's options with it, and no output. Used when the feature's model is a `jev-` one.
   */
  decideInputTokens?: number;
}

/** Gemini 4 Hydrogen, paid tier, US$ per million tokens (aistudio.google.com/docs/pricing, 2026-11-23). */
export const HYDROGEN_PRICE = { inputUsdPerM: 1.5, outputUsdPerM: 7.5 } as const;

/** One picture sent to Gemini, in input tokens (a page-sized image is about 1,100). */
export const IMAGE_TOKENS = 1100;

const CJK = /[㐀-鿿豈-﫿　-〿＀-￯]/g;

/** A text's tokens, roughly. */
export function textTokens(text: string): number {
  const cjk = text.match(CJK)?.length ?? 0;
  return Math.ceil(cjk + (text.length - cjk) / 4);
}

/** Jobs summed; the feature is kept only when they all share it (else the main model prices the lot). */
export function addJobs(...jobs: CreditJob[]): CreditJob {
  const sum: CreditJob = jobs.reduce<CreditJob>((a, b) => ({ inputTokens: a.inputTokens + b.inputTokens, outputTokens: a.outputTokens + b.outputTokens }), { inputTokens: 0, outputTokens: 0 });
  const feature = jobs[0]?.feature;
  return feature && jobs.every((j) => j.feature === feature) ? { ...sum, feature } : sum;
}

/** US$ for a job at Google's list price (the proposal's sums and the tests). */
export function usdFor(job: CreditJob, price: { inputUsdPerM: number; outputUsdPerM: number } = HYDROGEN_PRICE): number {
  return (job.inputTokens * price.inputUsdPerM + job.outputTokens * price.outputUsdPerM) / 1e6;
}

/**
 * The rates a call tagged `feature` is charged at: `models.rates[models.byFeature[feature] ??
 * models.default]` (CONTRACT v1.6), else the main model's `rates` (an older Mentor, or a model
 * it named no rates for: the dearer guess).
 */
export function ratesFor(account: Pick<MentorAccount, 'rates' | 'models'> | null, feature?: AiFeature): CreditRates | undefined {
  const models = account?.models;
  if (models) {
    const model = feature && Object.hasOwn(models.byFeature, feature) ? models.byFeature[feature] : models.default;
    if (Object.hasOwn(models.rates, model)) return models.rates[model];
  }
  return account?.rates;
}

/** Credits for a job at the rates of the model it runs on, or null when the account gives none. */
export function creditsFor(job: CreditJob, account: Pick<MentorAccount, 'rates' | 'models'> | null): number | null {
  const rates = ratesFor(account, job.feature);
  if (!rates) return null;
  const models = account?.models;
  const model = models && job.feature && Object.hasOwn(models.byFeature, job.feature) ? models.byFeature[job.feature] : undefined;
  if (model?.startsWith('jev-') && job.decideInputTokens !== undefined) return (job.decideInputTokens * rates.inputPerM) / 1e6;
  return (job.inputTokens * rates.inputPerM + job.outputTokens * rates.outputPerM) / 1e6;
}

/** "About" a number: whole credits, two significant figures from 100 (1,234 → 1,200), never 0. */
export function roundCredits(n: number): number {
  if (n <= 1) return 1;
  if (n < 100) return Math.ceil(n);
  const step = 10 ** (Math.floor(Math.log10(n)) - 1);
  return Math.ceil(n / step) * step;
}

// ── Per feature (the shapes of their prompts, k-0519) ─────────────────────

/** Translate: the system prompt and glossary pins per request, the texts in, about as much back (+ JSON keys, + thinking). */
export function translateJob(sources: readonly string[], requests: number): CreditJob {
  const text = sources.reduce((n, s) => n + textTokens(s), 0);
  return { inputTokens: requests * 1800 + Math.ceil(text * 1.2), outputTokens: Math.ceil(text * 1.6) + requests * 300, feature: 'translate' };
}

/** Import check: the paper's text against the source's, one finding list back. */
export function importCheckJob(questions: number, paperText: string, images = 0): CreditJob {
  return {
    inputTokens: 2500 + Math.ceil(textTokens(paperText) * 2.2) + images * IMAGE_TOKENS,
    outputTokens: 600 + 250 * questions + 1500,
    feature: 'importCheck',
  };
}

/** Quality check (`quality`) and answer drafts (`answers`): the questions in; a few hundred tokens a question back. */
export function questionsJob(questions: number, text: string, outPerQuestion: number, feature: 'quality' | 'answers'): CreditJob {
  return { inputTokens: 2000 + Math.ceil(textTokens(text) * 1.1), outputTokens: 1000 + outPerQuestion * questions + 1500, feature };
}

/**
 * Wording enhancement (k-0549, `polish`): the questions' texts (stem, statements, options) in
 * chunks of up to 5, each request led by the HKDSE style block and the task's rules; back, the
 * texts that change (often most of them, in every language the question has), a reason each,
 * and the model's thinking.
 */
export const POLISH_CHUNK = 5;
export function polishJob(questions: number, text: string): CreditJob {
  const requests = Math.max(1, Math.ceil(questions / POLISH_CHUNK));
  const tokens = textTokens(text);
  return {
    inputTokens: requests * (STYLE_BLOCK_TOKENS + 900) + Math.ceil(tokens * 1.3),
    outputTokens: requests * 900 + Math.ceil(tokens * 1.2) + 120 * questions,
    feature: 'polish',
  };
}

/**
 * ✦ Rewrite question (k-0687, `rewrite`): one request a question, an MC one led by the HKDSE
 * style block, a long one by the rules only; the question's texts and its answer go in, and
 * every text can come back rewritten, plus a summary and the model's thinking.
 */
export function rewriteJob(questions: ReadonlyArray<{ mc: boolean; text: string }>): CreditJob {
  let input = 0;
  let output = 0;
  for (const q of questions) {
    const tokens = textTokens(q.text);
    input += (q.mc ? STYLE_BLOCK_TOKENS : 0) + 1100 + Math.ceil(tokens * 1.3);
    output += 700 + Math.ceil(tokens * 1.3);
  }
  return { inputTokens: input, outputTokens: output, feature: 'rewrite' };
}

/**
 * ✦ Draft this question (u-x2xl): one message writes one whole question (an MC one led by the
 * style block), in each of the paper's languages, with its answer and marking points, plus the
 * model's thinking. Recorded as `rewrite`, like the chat's Modify (CONTRACT §3).
 */
export function questionDraftJob(mc: boolean, sides: number, notes = ''): CreditJob {
  const tokens = textTokens(notes);
  const perSide = mc ? 450 : 900;
  return { inputTokens: (mc ? STYLE_BLOCK_TOKENS : 0) + 1300 + Math.ceil(tokens * 1.3), outputTokens: 700 + perSide * Math.max(1, sides), feature: 'rewrite' };
}

/**
 * AI tagging (k-0560, `tag`): up to 10 questions a request, each led by the topic list
 * (`autoTag/prompt.ts:systemTag`, about TAG_SYSTEM_TOKENS); back, one short item a question
 * (codes, a reason) and the model's thinking.
 */
export const TAG_CHUNK = 10;
export const TAG_SYSTEM_TOKENS = 3000;
/**
 * On Jev (k-0567): the topic options and the instructions go with every question or part. The
 * teacher's 72 MCQ topics and the electives (k-0569): measured ≈ 3,930 a question with its words
 * on the 89-question blind set (the k-0569 notes (outside the repo)), against ≈ 3,400 for the 53 EDB topics.
 */
export const TAG_DECIDE_TOKENS_PER_ITEM = 3800;
export function tagJob(questions: number, text: string, items = questions): CreditJob {
  // A question with parts gets one item per part back (u-g13t), and a request holds ten items.
  const n = Math.max(questions, items);
  const requests = Math.max(1, Math.ceil(n / TAG_CHUNK));
  return {
    inputTokens: requests * TAG_SYSTEM_TOKENS + Math.ceil(textTokens(text) * 1.3),
    outputTokens: requests * 600 + 70 * n,
    decideInputTokens: n * TAG_DECIDE_TOKENS_PER_ITEM + Math.ceil(textTokens(text) * 1.3),
    feature: 'tag',
  };
}

/**
 * Question studio: per question, writing (both languages), solving and checking, a diagram
 * where asked, and the reference pictures. From the k-0517 proposal's measured shape:
 * 10 MC with diagrams ≈ 52k in / 37k out. Priced as `studio.write`, the bulk of it (its solve,
 * diagram and pick calls run on the same model today).
 */
/**
 * The HKDSE house-style block in every studio write call's system prompt (k-0548,
 * `dseStyle/profile.ts`, v4 ≈ 2,350 tokens by `textTokens`; `dseStyle/check.test.ts` keeps this at or
 * above it). Gemini counts more: the block added 1,822 input tokens per write call at v2, 2,047 at v3
 * and 3,023 at v4 (live, the k-0548 notes (outside the repo) and `DSE-STYLE.md` §7), so the estimate uses the measured
 * size. One write call writes the whole request.
 */
export const STYLE_BLOCK_TOKENS = 3050;

export function studioJob(opts: { questions: number; sides: number; diagrams?: number; images?: number }): CreditJob {
  const sides = Math.max(1, opts.sides);
  return {
    inputTokens: 3000 + STYLE_BLOCK_TOKENS + opts.questions * (3400 + 600 * sides) + (opts.diagrams ?? 0) * 2000 + (opts.images ?? 0) * IMAGE_TOKENS,
    outputTokens: 2000 + opts.questions * (1500 + 1100 * sides) + (opts.diagrams ?? 0) * 1000,
    feature: 'studio.write',
  };
}

// ── Buying credits (CONTRACT v1.4, u-1zca): any whole HK$ amount ─────────────────────────

/** The fee figures a credits payment is worked out from (`/ai/credits` → `buy`, `extraPct`, `rates`). */
export interface PaymentTerms {
  stripeFee: { pct: number; fixedHkd: number };
  extraPct: number;
  creditsPerHkd: number;
}

/**
 * Credits a payment of `hkd` gives: Mentor's own formula (CONTRACT §2, `creditsForPayment` in
 * Mentor's `src/lib/ai-credits-config.ts`), so the preview is the number the server grants.
 * Stripe's fee comes off, the rest is Google cost + `extraPct`% of it, rounded down to 10 credits
 * (`1e-9`: float noise never loses 10 credits).
 */
export function creditsForPayment(hkd: number, terms: PaymentTerms): number {
  if (!Number.isFinite(hkd) || hkd <= 0) return 0;
  const net = hkd - (hkd * (terms.stripeFee.pct / 100) + terms.stripeFee.fixedHkd);
  const googleHkd = net / (1 + terms.extraPct / 100);
  return Math.max(0, Math.floor((googleHkd * terms.creditsPerHkd) / 10 + 1e-9) * 10);
}

/** About how many studio questions `credits` make (a 10-question worksheet ≈ `studioWorksheet`), down to 5 from 10 up (Mentor's `studioQuestions`). */
export function studioQuestions(credits: number, studioWorksheet: number): number {
  if (!(studioWorksheet > 0)) return 0;
  const q = Math.max(0, Math.floor(credits / (studioWorksheet / 10)));
  return q >= 10 ? Math.floor(q / 5) * 5 : q;
}

/** A typed amount: a whole number of HK$ from `min` to `max`, else null (Mentor's `cleanBuyHkd`). */
export function cleanBuyHkd(text: string, range: { minHkd: number; maxHkd: number }): number | null {
  if (!/^\s*\d+\s*$/.test(text)) return null;
  const n = Number(text);
  return Number.isInteger(n) && n >= range.minHkd && n <= range.maxHkd ? n : null;
}
