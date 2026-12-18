import { AiError } from '@/ai/types';
import type { ItemDraft, Recipe } from '@/generate/types';
import { checkDraft, draftOf } from '@/generate/validate';
import { markChanges, marksOf } from '@/rewrite/marks';
import { parseRewriteReply } from '@/rewrite/prompt';
import { proposalOf, rewordChecks, rewriteOne } from '@/rewrite/run';
import { checkDiagramOps, diagramChangeOf, parseDiagramOps, type DiagramChange } from '@/rewrite/diagrams';
import { checkTableOps, parseTableOps, tableChangeOf, type TableChange } from '@/rewrite/tables';
import type { RewriteMode, RewriteQuestion } from '@/rewrite/types';
import { buildDraftRequest, buildModifyRequest, parseObject, summaryOf, type DraftSetting } from './prompt';
import { scoped } from './scope';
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

/**
 * The reply's table changes, checked against the tables as read. `error` names the first op that
 * cannot be written (an unknown table, a place outside it, a ragged row, a merged table, an empty
 * language, a table left with no row): the whole reply is then asked again, never half written.
 */
export function tablesOf(q: RewriteQuestion, raw: unknown): { tables: TableChange[]; error?: string } {
  const byKey = parseTableOps(raw);
  const tables: TableChange[] = [];
  for (const [key, ops] of byKey) {
    const view = q.tables?.find((t) => t.key === key);
    if (!view) return { tables: [], error: `${key}: no such table` };
    const error = checkTableOps(view.table, view, ops, q.sides);
    if (error) return { tables: [], error };
    tables.push(tableChangeOf(view, view.table, ops));
  }
  return { tables };
}

/** The reply's figure changes, checked against the figures as read; `error` as `tablesOf`. */
export function diagramsOf(q: RewriteQuestion, raw: unknown): { diagrams: DiagramChange[]; error?: string } {
  const byKey = parseDiagramOps(raw);
  const diagrams: DiagramChange[] = [];
  for (const [key, ops] of byKey) {
    const view = q.diagrams?.find((d) => d.key === key);
    if (!view) return { diagrams: [], error: `${key}: no such figure` };
    const error = checkDiagramOps(view, ops, q.sides);
    if (error) return { diagrams: [], error };
    diagrams.push(diagramChangeOf(view, ops, q.sides));
  }
  return { diagrams };
}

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
    const shaped = tablesOf(q, object?.tables);
    if (shaped.error) continue;
    const tables = shaped.tables;
    const drawn = diagramsOf(q, object?.diagrams);
    if (drawn.error) continue;
    const diagrams = drawn.diagrams;
    // The key is the teacher's to move here: it is a change, not a warning.
    const read = proposalOf(q, { ...raw, keyFits: 'none', keyWhy: { en: '', zh: '' }, summary }, built.codecs, { mode: 'focus' }, deps.glossary);
    const moved = q.answer && /^[A-H]$/.test(raw.answer) && raw.answer !== q.answer && LETTERS.indexOf(raw.answer) < (q.question.type === 'mcq' ? q.question.options.length : 0);
    const answer = moved ? { from: q.answer!, to: raw.answer } : undefined;
    if (read.kind === 'failed') continue;
    if (read.kind === 'unchanged' && !answer && !marks.length && !tables.length && !diagrams.length) return { kind: 'unchanged', summary };
    const base = read.kind === 'proposal' ? read.proposal : { changes: [], warnings: [], termFixes: [] };
    // A follow-up to a Reword is still a Reword (k-0808): its numbers and option order are checked against the question as it stands.
    const reword = previous?.quick === 'reword';
    const printed = base.changes.filter((c) => c.kind !== 'key');
    const proposal: ModifyProposal = {
      kind: 'modify',
      questionId: q.questionId,
      changes: base.changes,
      ...(answer ? { answer } : {}),
      marks,
      ...(tables.length ? { tables } : {}),
      ...(diagrams.length ? { diagrams } : {}),
      summary,
      warnings: [...base.warnings.filter((w) => w.code !== 'key'), ...(reword ? rewordChecks(q, printed) : [])],
      termFixes: base.termFixes,
      ...(previous?.quick ? { quick: previous.quick } : {}),
    };
    // Cut to the parts the teacher picked on the chips (k-0964 B); all of it outside them = nothing changed.
    const cut = scoped(proposal, ask.scope);
    if (!cut) return { kind: 'unchanged', summary, outside: true };
    return { kind: 'proposal', proposal: cut };
  }
  return { kind: 'failed' };
}

/**
 * Modify's quick actions (k-0808, u-8hko): Change the focus (to `ask.message`) or Reword, through
 * Rewrite question's own engine on the question as Rewrite reads it (`readQuickQuestion`: the key
 * read-only). Its warnings all stand (terms, numbers, order, the key letter it reads, an answer or
 * scheme that may no longer fit); the key itself is never moved. `previous`: the waiting proposal
 * of the same action, so pressing it again asks for a clearly different version.
 */
export async function quickOnce(q: RewriteQuestion, mode: RewriteMode, ask: ChatAsk, deps: ChatDeps, signal: AbortSignal, previous?: ModifyProposal): Promise<ChatResult> {
  const result = await rewriteOne(q, { mode, focus: mode === 'focus' ? ask.message : '' }, deps, signal, previous?.quick === mode ? previous.changes : undefined);
  if (result.kind === 'failed') return { kind: 'failed', ...(result.error ? { error: result.error } : {}) };
  if (result.kind === 'unchanged') return { kind: 'unchanged', summary: result.summary };
  const { changes, summary, warnings, termFixes } = result.proposal;
  return { kind: 'proposal', proposal: { kind: 'modify', questionId: q.questionId, changes, marks: [], summary, warnings, termFixes, quick: mode } };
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
