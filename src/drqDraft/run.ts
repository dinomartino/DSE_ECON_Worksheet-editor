import { aiErrorInfo, mapThrown } from '@/ai/errors';
import type { AiErrorInfo, CompletionRequest } from '@/ai/types';
import { buildPlanRequest, buildWriteRequest } from './prompt';
import type { DrqDeps, DrqDraftOutcome, DrqPlanOutcome, DrqRequest, DrqWriteRequest, Usage } from './types';
import { checkDrq, checkPlan, parseDrqReply, parsePlanReply, type DrqCheckContext } from './validate';

/**
 * The DRQ writer's two calls (k-0855). Pure over injected deps; never rejects; honours the
 * signal. As `lqDraft/run.ts`: an unreadable or cut-off reply is asked once more; a reply that
 * cannot be built comes back as `fails` for the teacher to read, never inserted. Nothing here
 * runs on its own: no UI calls it yet (2c), and no live run without the user's OK.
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

const hasNews = (request: DrqRequest): boolean => (request.articles ?? []).some((a) => a.text.trim() !== '');

/** Step 1: the plan card's content (sources, parts, key points, marks), checked. */
export async function planDrq(request: DrqRequest, deps: DrqDeps, signal: AbortSignal): Promise<DrqPlanOutcome> {
  const asked = await ask((s) => buildPlanRequest(request, deps.glossary, deps.preset, s), parsePlanReply, deps, signal);
  if (!asked.ok) return asked;
  const checked = checkPlan(asked.value, { sides: request.sides, marks: request.marks, news: hasNews(request) });
  if (checked.fails.length) return { ok: false, fails: checked.fails, model: asked.model };
  return { ok: true, plan: checked.plan, notes: checked.notes, model: asked.model, usage: asked.usage };
}

/** Step 2: the whole DRQ from the plan the teacher left, checked on the computer. */
export async function writeDrq(request: DrqWriteRequest, deps: DrqDeps, checks: Pick<DrqCheckContext, 'corpus'>, signal: AbortSignal): Promise<DrqDraftOutcome> {
  const asked = await ask((s) => buildWriteRequest(request, deps.glossary, deps.preset, s), parseDrqReply, deps, signal);
  if (!asked.ok) return asked;
  const checked = checkDrq(asked.value, {
    sides: request.sides,
    marks: request.marks,
    glossary: deps.glossary,
    corpus: checks.corpus,
    text: request.text,
    brief: request.brief,
    articles: request.articles,
    examples: request.examples,
    news: hasNews(request),
  });
  if (checked.fails.length) return { ok: false, fails: checked.fails, model: asked.model };
  return { ok: true, draft: checked.draft, notes: checked.notes, model: asked.model, usage: asked.usage };
}
