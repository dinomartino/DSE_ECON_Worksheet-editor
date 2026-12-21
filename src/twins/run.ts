import { addJobs, IMAGE_TOKENS, studioJob, textTokens, type CreditJob } from '@/ai/credits';
import { aiErrorInfo } from '@/ai/errors';
import type { AiErrorInfo } from '@/ai/types';
import { syllabusList } from '@/questionStudio/pick';
import { writeDrafts, type RunHooks } from '@/questionStudio/run';
import { withExampleFigures, type StudioEnv } from '@/questionStudio/session';
import { isCombinationSource } from '@/questionStudio/source';
import type { Finding, StudioDeps, StudioDraft, StudioRequest, Usage } from '@/questionStudio/types';
import { CARD_BATCH } from './card';
import type { ConceptCard, TwinOptions, TwinOriginal } from './types';

/**
 * Writing the twins (k-0983, plan § 2): one studio request per original (`writeDrafts`, so the
 * same writer, local checks, one rewrite of hard failures and blind solve as every studio draft),
 * in the Twin set's own mode (`StudioRequest.twin`): the original's concept, a new scenario, new
 * figures, new words, and the original held to the near-copy limit. Never rejects.
 */

/** The studio request for one original's twin; undefined when no key point is known yet. */
export function twinRequest(original: TwinOriginal, card: ConceptCard, options: TwinOptions): StudioRequest | undefined {
  if (!card.keyPoint) return undefined;
  const concept = card.concept.en.trim() || card.concept.zh.trim() ? card.concept : undefined;
  return {
    keyPoint: card.keyPoint,
    points: [],
    examples: [{ ...original.source, auto: false }],
    twin: { traps: options.traps ? card.traps : [] },
    count: 1,
    level: 'same',
    shape: isCombinationSource(original.source) ? 'combination' : 'plain',
    sides: options.sides,
    note: card.note,
    ...(concept ? { concept } : {}),
  };
}

/** A twin's own findings (the studio's checks are on the draft): the original's diagram and format kept. */
export function twinFindings(original: TwinOriginal, draft: StudioDraft, options: Pick<TwinOptions, 'diagrams'>): Finding[] {
  const out: Finding[] = [];
  if (options.diagrams && original.source.hasFigure && !drawn(draft)) out.push({ id: 'twin.noDiagram' });
  if (isCombinationSource(original.source) !== draft.draft.statements.length >= 2) out.push({ id: 'twin.format' });
  return out;
}

const drawn = (draft: StudioDraft): boolean =>
  Boolean(draft.diagram?.block) || Boolean(draft.diagramSet?.figures.some((f) => f.block));

/**
 * How a twin stands, for the review list: `failed` = a hard check failed (too close to the
 * original or another question, a broken format), never offered as fine; `look` = something to
 * read (a check, the solver, a lost diagram); `checked` = every check passed.
 */
export type TwinVerdict = 'checked' | 'look' | 'failed';

export function twinVerdict(draft: StudioDraft, findings: readonly Finding[]): TwinVerdict {
  if (draft.checks.some((c) => c.state === 'fail')) return 'failed';
  if (draft.status !== 'ok' || findings.length > 0) return 'look';
  return 'checked';
}

export type TwinOutcome =
  | { ok: true; draft: StudioDraft; request: StudioRequest; findings: Finding[]; verdict: TwinVerdict; usage: Usage; model: string }
  | { ok: false; reason: 'noKeyPoint'; usage: Usage }
  | { ok: false; reason: 'ai'; error: AiErrorInfo; request: StudioRequest; usage: Usage };

const noUsage = (): Usage => ({ requests: 0, input: 0, output: 0, thinking: 0, ms: 0 });

/**
 * One original's twin. `avoid`: twins already written for it (Another), which the new one must
 * differ from too. The original's pictures are read first (`env.figures`), as the studio does.
 */
export async function writeTwin(
  original: TwinOriginal,
  card: ConceptCard,
  options: TwinOptions,
  deps: StudioDeps,
  env: Pick<StudioEnv, 'figures'>,
  hooks: RunHooks,
  avoid: readonly StudioDraft[] = [],
): Promise<TwinOutcome> {
  const asked = twinRequest(original, card, options);
  if (!asked) return { ok: false, reason: 'noKeyPoint', usage: noUsage() };
  const request = await withExampleFigures(asked, env);
  // A diagram only where the original has one (plan § 2): the studio's switch draws one for every draft.
  const diagrams = options.diagrams && original.source.hasFigure && deps.diagrams !== false;
  const out = await writeDrafts(request, { ...deps, diagrams }, hooks, avoid.length ? { avoid } : {});
  if (!out.ok) return { ok: false, reason: 'ai', error: out.error, request, usage: out.usage };
  const draft = out.drafts[0];
  if (!draft) return { ok: false, reason: 'ai', error: aiErrorInfo('badOutput', deps.preset.id), request, usage: out.usage };
  const findings = twinFindings(original, draft, options);
  return { ok: true, draft, request, findings, verdict: twinVerdict(draft, findings), usage: out.usage, model: out.model };
}

/** Twins written at once: two, so a set of twenty finishes in minutes without flooding the relay. */
export const TWIN_PARALLEL = 2;

/**
 * Runs `work` over `items`, at most `limit` at a time, in order of starting; stops starting new
 * ones once `signal` is aborted. Never rejects: a job that throws is the caller's to catch.
 */
export async function inTurn<T>(items: readonly T[], limit: number, signal: AbortSignal, work: (item: T, index: number) => Promise<void>): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < items.length && !signal.aborted) {
      const at = next;
      next += 1;
      await work(items[at], at);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane));
}

/**
 * What a set would spend, for the estimate before Write (plan § 4): the card read (when the cards
 * are not read yet) and one studio job per twin, with its diagram and the original's pictures.
 * The same pricing the studio's own button uses (`studioJob`).
 */
export function twinSetJob(originals: readonly TwinOriginal[], options: Pick<TwinOptions, 'sides' | 'diagrams'>, cardsToRead = 0): CreditJob | null {
  if (originals.length === 0) return null;
  const sides = Math.max(1, options.sides.length);
  const twins = originals.map((o) =>
    studioJob({ questions: 1, sides, diagrams: options.diagrams && o.source.hasFigure ? 1 : 0, images: Math.min(6, o.source.figures?.length ?? (o.source.hasFigure ? 1 : 0)) }),
  );
  return addJobs(...twins, ...(cardsToRead > 0 ? [cardsJob(originals.slice(0, cardsToRead))] : []));
}

/** The card read's price: the syllabus list once a request, each question's words and pictures, about 300 tokens a card back. */
export function cardsJob(originals: readonly TwinOriginal[]): CreditJob {
  const requests = Math.max(1, Math.ceil(originals.length / CARD_BATCH));
  const words = originals.map((o) => [o.source.stem.en, o.source.stem.zh, ...o.source.options.flatMap((x) => [x.en, x.zh])].join(' ')).join(' ');
  const pictures = originals.reduce((n, o) => n + (o.source.figures?.length ?? (o.source.hasFigure ? 1 : 0)), 0);
  return {
    inputTokens: requests * (syllabusTokens() + 900) + textTokens(words) + pictures * IMAGE_TOKENS,
    outputTokens: requests * 600 + originals.length * 300,
    feature: 'studio.pick',
  };
}

let syllabusSize: number | undefined;
/** The syllabus list the card read sends once a request, in tokens (worked out once). */
const syllabusTokens = (): number => (syllabusSize ??= textTokens(JSON.stringify(syllabusList())));
