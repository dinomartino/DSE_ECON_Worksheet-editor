import { AiError } from '@/ai/types';
import type { ItemDraft, Recipe } from '@/generate/types';
import { checkDraft, draftOf } from '@/generate/validate';
import { markChanges, marksOf } from '@/rewrite/marks';
import { parseRewriteReply } from '@/rewrite/prompt';
import { proposalOf } from '@/rewrite/run';
import type { RewriteQuestion } from '@/rewrite/types';
import { buildDraftRequest, buildModifyRequest, parseObject, summaryOf, type DraftSetting } from './prompt';
import type { ChatAsk, ChatDeps, ChatQuestion, ChatResult, DraftProposal, ModifyProposal } from './types';

/**
 * One chat message to the AI (u-x2xl): a request, its reply read and checked, asked once more
 * when it is cut off, unreadable or (Draft) fails a hard check. Throws AiError (a setup or
 * account error, or Stop); otherwise always a result.
 */

const LETTERS = 'ABCDEFGH';

/** The reply's `marks` entries that read as `{id, marks}`. */
function marksIn(x: unknown): Array<{ id: string; marks: number }> {
  if (!Array.isArray(x)) return [];
  return x.flatMap((m) => {
    const o = typeof m === 'object' && m !== null ? (m as Record<string, unknown>) : {};
    return typeof o.id === 'string' && typeof o.marks === 'number' ? [{ id: o.id, marks: o.marks }] : [];
  });
}

const cancelled = (deps: ChatDeps): AiError => new AiError({ kind: 'cancelled', provider: deps.preset.id, message: 'Stopped.', fatal: false, actions: [] });

/** Modify: the question's texts changed as asked, one for one, and the key when it moved. */
export async function modifyOnce(q: RewriteQuestion, ask: ChatAsk, deps: ChatDeps, signal: AbortSignal, previous?: ModifyProposal): Promise<ChatResult> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (signal.aborted) throw cancelled(deps);
    const built = buildModifyRequest(q, ask, deps.preset, signal, { glossary: deps.glossary, ...(previous ? { previous } : {}) });
    const result = await deps.client.complete(built.request);
    if (result.finish === 'safety') break;
    if (result.finish === 'length') continue;
    const raw = parseRewriteReply(result.text);
    if (!raw) continue;
    const object = parseObject(result.text);
    const summary = summaryOf(object?.summary);
    const marks = markChanges(marksOf(q.question), marksIn(object?.marks));
    // The key is the teacher's to move here: it is a change, not a warning.
    const read = proposalOf(q, { ...raw, keyFits: 'none', keyWhy: { en: '', zh: '' }, summary }, built.codecs, { mode: 'focus' }, deps.glossary);
    const moved = q.answer && /^[A-H]$/.test(raw.answer) && raw.answer !== q.answer && LETTERS.indexOf(raw.answer) < (q.question.type === 'mcq' ? q.question.options.length : 0);
    const answer = moved ? { from: q.answer!, to: raw.answer } : undefined;
    if (read.kind === 'failed') continue;
    if (read.kind === 'unchanged' && !answer && !marks.length) return { kind: 'unchanged', summary };
    const base = read.kind === 'proposal' ? read.proposal : { changes: [], warnings: [], termFixes: [] };
    const proposal: ModifyProposal = {
      kind: 'modify',
      questionId: q.questionId,
      changes: base.changes,
      ...(answer ? { answer } : {}),
      marks,
      summary,
      warnings: base.warnings.filter((w) => w.code !== 'key'),
      termFixes: base.termFixes,
    };
    return { kind: 'proposal', proposal };
  }
  return { kind: 'failed' };
}

/** The draft's checks: the paper's languages, a long question's usual marks; no source. */
function checkContext(cq: ChatQuestion, ask: ChatAsk, setting: DraftSetting, deps: ChatDeps) {
  const recipe: Recipe = {
    paper: 'classroom',
    mcq: cq.mc ? 1 : 0,
    structured: cq.mc ? 0 : 1,
    combination: 0,
    marks: setting.brief?.marks ? { min: setting.brief.marks, max: setting.brief.marks } : (setting.marks ?? { min: 1, max: 99 }),
    sourceAs: 'stimulus',
    answerSpace: false,
  };
  // The teacher's words stand in for a source: numbers it states are theirs (a note only, never shown).
  return { sides: cq.paperSides, source: ask.message, sourceSide: cq.paperSides[0], recipe, glossary: deps.glossary };
}

/** Draft: the whole question of its own type, checked (four options, one key, marks that add up). */
export async function draftOnce(cq: ChatQuestion, ask: ChatAsk, setting: DraftSetting, deps: ChatDeps, signal: AbortSignal, previous?: ItemDraft): Promise<ChatResult> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (signal.aborted) throw cancelled(deps);
    const request = buildDraftRequest(cq, ask, setting, deps.preset, signal, { glossary: deps.glossary, ...(previous ? { previous } : {}) });
    const result = await deps.client.complete(request);
    if (result.finish === 'safety') break;
    if (result.finish === 'length') continue;
    const reply = parseObject(result.text);
    if (!reply) continue;
    const raw = draftOf({ ...reply, kind: cq.mc ? 'mcq' : 'structured' });
    if (!raw) continue;
    const checked = checkDraft(raw, checkContext(cq, ask, setting, deps));
    if (checked.fails.length) continue;
    const summary = summaryOf(reply.summary);
    // The checks tidied it (Hong Kong forms, labels the paper prints) and put the EDB forms in its 中文.
    const proposal: DraftProposal = { kind: 'draft', questionId: cq.questionId, draft: checked.draft, summary };
    return { kind: 'proposal', proposal };
  }
  return { kind: 'failed' };
}
