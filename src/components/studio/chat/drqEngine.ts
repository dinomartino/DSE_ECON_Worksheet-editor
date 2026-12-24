import type { AiErrorInfo } from '@/ai/types';
import { groundingTally } from '@/ai/grounding';
import { checkDrq, editDrq, planDrq, writeDrq, type DrqDeps, type DrqDraftOutcome, type DrqEditOutcome, type DrqEditRequest, type DrqExample, type DrqPlanOutcome, type DrqRequest, type DrqWriteRequest } from '@/drqDraft';
import { topicFit } from '@/lqDraft';
import { questionMarks } from '@/model/marks';
import type { Question } from '@/model/types';
import { usePastPaperBank } from '@/pastpapers/bank';
import { sourceKey, sourceLabel, type PastPaperItem, type WholeBlock } from '@/pastpapers/pack';
import type { CorpusIndex } from '@/questionStudio/nearCopy';
import { notesClient } from '@/settings/grounding';
import { liveLongEnv, writeGrounding } from './longEngine';

/**
 * The DRQ writer in the ✦ Write chat (k-1029, plan k-0830 § 2 Phase 2c): `src/drqDraft`'s calls
 * with what the app gives them. The chat store runs them as two replies with the
 * teacher's edits between (`drqChat.ts`). Up to two whole DRQs of the Past paper bank go as
 * models of shape, read at run time, never copied. Each call, the plan, the write and a
 * change, takes the teacher's notes while "Use my notes" is on (k-1077). Swapped in tests (`setDrqEnv`).
 */
export interface DrqEngine {
  resolve(): Promise<{ ok: true; deps: DrqDeps } | { ok: false; error: AiErrorInfo }>;
  /** Whole DRQs to show the writer, the best fit for `keyPoints` first (none known yet: the newest); never fails. */
  examples(keyPoints: readonly string[], opts: { signal: AbortSignal; limit: number; exclude: ReadonlySet<string> }): Promise<DrqExample[]>;
  /** `about`: what to look the teacher's notes up by, their own words and any key points known. */
  plan(request: DrqRequest, deps: DrqDeps, signal: AbortSignal, about: { text: string; keyPoints: readonly string[] }): Promise<{ out: DrqPlanOutcome; grounded: number }>;
  /**
   * `check`: what the draft is checked against where that isn't what was sent (the total the
   * teacher asked for, not the plan's; their own words, not what stands in for none).
   */
  write(request: DrqWriteRequest, deps: DrqDeps, signal: AbortSignal, opts: { keyPoints: readonly string[]; check?: Pick<DrqRequest, 'text' | 'marks' | 'examples'> }): Promise<{ out: DrqDraftOutcome; grounded: number }>;
  /** The DRQ changed as the words say: only the pieces they touch are written again. */
  edit(request: DrqEditRequest, deps: DrqDeps, signal: AbortSignal, opts: { keyPoints: readonly string[] }): Promise<{ out: DrqEditOutcome; grounded: number }>;
}

export interface DrqEnv {
  resolve: DrqEngine['resolve'];
  bank: { open(): Promise<void>; whole(): WholeBlock | undefined; items(id: string): Promise<PastPaperItem[] | undefined> };
  corpus(): Promise<CorpusIndex | null>;
}

export const liveDrqEnv: DrqEnv = {
  resolve: () => liveLongEnv.resolve(),
  bank: { open: () => liveLongEnv.bank.open(), whole: () => usePastPaperBank.getState().manifest?.lq?.whole, items: (id) => liveLongEnv.bank.items(id) },
  corpus: () => liveLongEnv.corpus(),
};

/** The most whole DRQs read to choose from: one file each. */
const READ_AT_MOST = 6;

export const tagsOf = (q: Question): string[] => [...(q.tags ?? []), ...(q.type === 'structured' ? q.parts.flatMap((p) => p.tags ?? []) : [])];

async function bankDrqs(bank: DrqEnv['bank'], keyPoints: readonly string[], opts: Parameters<DrqEngine['examples']>[1]): Promise<DrqExample[]> {
  if (opts.limit <= 0) return [];
  try {
    await bank.open();
    const rows = [...(bank.whole()?.search ?? [])].filter((r) => !opts.exclude.has(sourceKey(r.source))).sort((a, b) => (b.source.year ?? 0) - (a.source.year ?? 0));
    const loaded = await Promise.all(rows.slice(0, keyPoints.length ? READ_AT_MOST : opts.limit).map((r) => bank.items(r.topicId).catch(() => undefined)));
    if (opts.signal.aborted) return [];
    return loaded
      .flatMap((items) => items?.[0] ?? [])
      .flatMap((item) => (item.question.type === 'structured' ? [{ item, question: item.question, fit: topicFit(tagsOf(item.question), keyPoints) }] : []))
      .sort((a, b) => b.fit - a.fit)
      .slice(0, opts.limit)
      .map(({ item, question }) => ({ id: sourceKey(item.source), label: item.provenance.en || sourceLabel(item.source).en, question, marks: item.marks ?? questionMarks(question) }));
  } catch {
    // No bank, or no connection: written from the syllabus alone, and the reply says so.
    return [];
  }
}

/**
 * One call's client with the teacher's notes, looked up by `lines` and the key points; as it is
 * with "Use my notes" off, or an account Mentor offers none (its client has no `ground`, and drops
 * what it is given). The switch is read once, here, so the prompt's rule and the notes go together.
 */
function noted(deps: DrqDeps, lines: ReadonlyArray<string | undefined>, keyPoints: readonly string[]): { deps: DrqDeps; notes: { notes?: true }; passages: () => number } {
  const tally = groundingTally();
  const client = notesClient(deps.client, writeGrounding(lines.filter(Boolean).join('\n'), keyPoints), tally.seen);
  return { deps: { ...deps, client }, notes: client !== deps.client && client.ground ? { notes: true } : {}, passages: tally.passages };
}

export function drqEngineOf(env: DrqEnv): DrqEngine {
  return {
    resolve: () => env.resolve(),
    examples: (keyPoints, opts) => bankDrqs(env.bank, keyPoints, opts),
    async plan(request, deps, signal, { text, keyPoints }) {
      // The confirmed facts say what a news DRQ is about; its message names only the outlets.
      const own = noted(deps, [text, ...(request.brief ?? []), ...(request.articles ?? []).map((a) => a.text)], keyPoints);
      return { out: await planDrq({ ...request, ...own.notes }, own.deps, signal), grounded: own.passages() };
    },
    async write(request, deps, signal, { keyPoints, check }) {
      const corpus = await env.corpus();
      const theme = request.plan.theme.en || request.plan.theme.zh;
      const own = noted(deps, [check?.text ?? request.text, theme], keyPoints);
      const out = await writeDrq({ ...request, ...own.notes }, own.deps, { corpus }, signal);
      if (!out.ok || !check) return { out, grounded: own.passages() };
      const news = (request.articles ?? []).some((a) => a.text.trim() !== '');
      const again = checkDrq(out.draft, { sides: request.sides, glossary: deps.glossary, corpus, brief: request.brief, articles: request.articles, neverCopy: request.neverCopy, news, ...check });
      return { out: { ...out, draft: again.draft, notes: again.notes }, grounded: own.passages() };
    },
    async edit(request, deps, signal, { keyPoints }) {
      const corpus = await env.corpus();
      const own = noted(deps, [request.words, request.text], keyPoints);
      return { out: await editDrq({ ...request, ...own.notes }, own.deps, { corpus }, signal), grounded: own.passages() };
    },
  };
}

let envNow: DrqEnv = liveDrqEnv;
/** Test seam: the paper chat's DRQs on a fake bank and provider. */
export function setDrqEnv(next: DrqEnv | null): void {
  envNow = next ?? liveDrqEnv;
}
const now = () => drqEngineOf(envNow);

export const liveDrqEngine: DrqEngine = {
  resolve: () => now().resolve(),
  examples: (keyPoints, opts) => now().examples(keyPoints, opts),
  plan: (request, deps, signal, about) => now().plan(request, deps, signal, about),
  write: (request, deps, signal, opts) => now().write(request, deps, signal, opts),
  edit: (request, deps, signal, opts) => now().edit(request, deps, signal, opts),
};
