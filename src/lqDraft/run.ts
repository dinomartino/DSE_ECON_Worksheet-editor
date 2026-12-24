import { aiErrorInfo, mapThrown } from '@/ai/errors';
import type { AiErrorInfo } from '@/ai/types';
import { buildDraftRequest } from './prompt';
import { shapeReply } from './layout';
import { layoutTarget, outline, outlineWords, sameOutline } from './layoutEdit';
import { requestSize, typedSize } from './size';
import type { LqDraftDeps, LqDraftOutcome, LqDraftRequest } from './types';
import { checkDraft, parseDraftReply, type DraftCheckContext } from './validate';

/**
 * Step 2 of ✦ Draft a long question (k-0797; step 1 is the studio's key-point pick,
 * `questionStudio/pick.ts`): one request writes the question, the reply is read and checked.
 * Pure over injected deps; never rejects; honours the signal. An unreadable or cut-off reply is
 * asked once more (as the pick does); a draft that cannot be built at all comes back as
 * `fails` for the teacher to read, never inserted.
 */
export async function draftLongQuestion(
  request: LqDraftRequest,
  deps: LqDraftDeps,
  checks: Pick<DraftCheckContext, 'corpus'>,
  signal: AbortSignal,
): Promise<LqDraftOutcome> {
  const provider = deps.preset.id;
  let error: AiErrorInfo = aiErrorInfo('badOutput', provider);
  const usage = { input: 0, output: 0 };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let text: string;
    let model: string;
    try {
      const res = await deps.client.complete(buildDraftRequest(request, deps.glossary, deps.preset, signal));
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
    const raw = parseDraftReply(text);
    if (!raw) {
      error = aiErrorInfo('badOutput', provider);
      continue;
    }
    // k-0970: no empty "(a)" over (i), (ii) unless the teacher asked for (i)/(ii) (`layout.ts:shapeReply`).
    const shaped = shapeReply(raw, { text: request.text, ...(request.edit ? { edit: request.edit.question } : {}), typedParts: typedSize(request.text).parts });
    const checked = checkDraft(shaped, { sides: request.sides, size: requestSize(request), glossary: deps.glossary, corpus: checks.corpus, ...(request.repeats && !request.edit ? { repeats: request.repeats } : {}) });
    if (checked.fails.length) return { ok: false, fails: checked.fails, model };
    // k-0970: a layout change is checked against the layout asked; another one is a note, never hidden.
    const target = request.edit ? layoutTarget(request.text, request.edit.question) : undefined;
    if (target && !sameOutline(outline(checked.draft), target)) {
      checked.notes.push({ code: 'parts', detail: `${outlineWords(outline(checked.draft)).join(', ')} (asked for ${outlineWords(target).join(', ')})` });
    }
    return { ok: true, draft: checked.draft, notes: checked.notes, model, usage };
  }
  return { ok: false, error };
}
