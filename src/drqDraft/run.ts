import { aiErrorInfo, mapThrown } from '@/ai/errors';
import type { AiErrorInfo, CompletionRequest } from '@/ai/types';
import { editedDrq, parseDrqEdit, type DrqCame } from './edit';
import { buildEditRequest, buildPlanRequest, buildWriteRequest } from './prompt';
import type { DrqDeps, DrqDraft, DrqDraftOutcome, DrqEditOutcome, DrqEditRequest, DrqPlanOutcome, DrqRequest, DrqWriteRequest, Usage } from './types';
import { checkDrq, checkPlan, markChangedFigures, parseDrqReply, parsePlanReply, schemesOff, settleCredits, type DrqCheckContext } from './validate';

/**
 * The DRQ writer's two calls (k-0855), and a change to what it wrote (k-1037). Pure over injected deps; never rejects; honours the
 * signal. As `lqDraft/run.ts`: an unreadable or cut-off reply is asked once more; a reply that
 * cannot be built comes back as `fails` for the teacher to read, never inserted. Nothing here
 * runs on its own (the ✦ Write chat calls it, develop builds only), and no live run without
 * the user's OK.
 */

type Asked<T> = { ok: true; value: T; model: string; usage: Usage } | { ok: false; error: AiErrorInfo };

async function ask<T>(build: (signal: AbortSignal) => CompletionRequest, parse: (text: string) => T | null, deps: DrqDeps, signal: AbortSignal): Promise<Asked<T>> {
  const provider = deps.preset.id;
  let error: AiErrorInfo = aiErrorInfo('badOutput', provider);
  const usage = { input: 0, output: 0 };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let text: string;
    let model: string;
    try {
      const res = await deps.client.complete(build(signal));
      usage.input += res.usage?.input ?? 0;
      usage.output += res.usage?.output ?? 0;
      if (res.finish === 'safety') return { ok: false, error: aiErrorInfo('safety', provider) };
      if (res.finish === 'length') {
        error = aiErrorInfo('truncated', provider);
        continue;
      }
      text = res.text;
      model = res.model;
    } catch (thrown) {
      return { ok: false, error: mapThrown(provider, thrown, signal.aborted ? 'user' : null) };
    }
    if (signal.aborted) return { ok: false, error: aiErrorInfo('cancelled', provider) };
    const value = parse(text);
    if (value === null) {
      error = aiErrorInfo('badOutput', provider);
      continue;
    }
    return { ok: true, value, model, usage };
  }
  return { ok: false, error };
}

const hasNews = (request: Pick<DrqRequest, 'articles'>): boolean => (request.articles ?? []).some((a) => a.text.trim() !== '');

/** Step 1: the plan card's content (sources, parts, key points, marks), checked. */
export async function planDrq(request: DrqRequest, deps: DrqDeps, signal: AbortSignal): Promise<DrqPlanOutcome> {
  const asked = await ask((s) => buildPlanRequest(request, deps.glossary, deps.preset, s), parsePlanReply, deps, signal);
  if (!asked.ok) return asked;
  const checked = checkPlan(asked.value, { sides: request.sides, marks: request.marks, news: hasNews(request) });
  if (checked.fails.length) return { ok: false, fails: checked.fails, failsZh: checked.failsZh, model: asked.model };
  return { ok: true, plan: checked.plan, notes: checked.notes, model: asked.model, usage: asked.usage };
}

/** Step 2: the whole DRQ from the plan the teacher left, checked on the computer. */
export async function writeDrq(request: DrqWriteRequest, deps: DrqDeps, checks: Pick<DrqCheckContext, 'corpus'>, signal: AbortSignal): Promise<DrqDraftOutcome> {
  const asked = await ask((s) => buildWriteRequest(request, deps.glossary, deps.preset, s), parseDrqReply, deps, signal);
  if (!asked.ok) return asked;
  const checked = checkDrq(settleCredits(asked.value, hasNews(request)), {
    sides: request.sides,
    marks: request.marks,
    glossary: deps.glossary,
    corpus: checks.corpus,
    text: request.text,
    brief: request.brief,
    articles: request.articles,
    neverCopy: request.neverCopy,
    examples: request.examples,
    news: hasNews(request),
  });
  if (checked.fails.length) return { ok: false, fails: checked.fails, failsZh: checked.failsZh, model: asked.model };
  return { ok: true, draft: checked.draft, notes: checked.notes, model: asked.model, usage: asked.usage };
}

/**
 * A change to a written DRQ. Only the pieces the reply sends are new; a reply that cannot be put
 * together with the rest is asked once more, like an unreadable one, and so is one that leaves a
 * scheme awarding other marks than its part (k-1058): told which, and kept with its red note if it
 * comes back no better. The checks read the teacher's own words, never the DRQ sent along, so its
 * figures don't vouch for themselves.
 */
export async function editDrq(request: DrqEditRequest, deps: DrqDeps, checks: Pick<DrqCheckContext, 'corpus'>, signal: AbortSignal): Promise<DrqEditOutcome> {
  type Edited = { draft: DrqDraft; came: DrqCame };
  // A scheme that was already off is not this change's doing.
  const wasOff = new Set(schemesOff(request.draft).map((x) => x.detail));
  let kept: Edited | undefined;
  let fix: string[] = [];
  const read = (text: string): Edited | null => {
    const edit = parseDrqEdit(text);
    const made = edit && editedDrq(request.draft, edit);
    if (!made || kept) return made;
    fix = schemesOff(made.draft).map((x) => x.detail).filter((d) => !wasOff.has(d));
    if (!fix.length) return made;
    kept = made;
    return null;
  };
  let model = '';
  const usage = { input: 0, output: 0 };
  const client: DrqDeps['client'] = {
    ...deps.client,
    complete: async (r) => {
      const res = await deps.client.complete(r);
      model = res.model;
      usage.input += res.usage?.input ?? 0;
      usage.output += res.usage?.output ?? 0;
      return res;
    },
  };
  const asked = await ask((s) => buildEditRequest({ ...request, ...(fix.length ? { fix } : {}) }, deps.glossary, deps.preset, s), read, { ...deps, client }, signal);
  // The second reply was no use: the first still did what was asked, but for its marks.
  const made = asked.ok ? asked.value : asked.error.kind !== 'cancelled' ? kept : undefined;
  if (!made) return asked as Extract<DrqEditOutcome, { ok: false }>;
  const news = hasNews(request);
  const old = new Map(request.draft.sources.map((s) => [s.letter, s]));
  const before = (i: number) => old.get(made.came.sources[i]);
  const draft = settleCredits(news ? markChangedFigures(made.draft, before) : made.draft, news, before);
  const checked = checkDrq(draft, {
    sides: request.sides,
    marks: request.marks,
    glossary: deps.glossary,
    corpus: checks.corpus,
    text: `${request.text}\n${request.words}`,
    brief: request.brief,
    articles: request.articles,
    neverCopy: request.neverCopy,
    examples: request.examples,
    news,
    ...(request.self ? { self: request.self } : {}),
  });
  if (checked.fails.length) return { ok: false, fails: checked.fails, failsZh: checked.failsZh, model };
  return { ok: true, draft: checked.draft, came: made.came, notes: checked.notes, model, usage };
}
