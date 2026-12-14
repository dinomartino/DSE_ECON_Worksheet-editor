import { AiError, isAiError, type AiErrorInfo } from '@/ai/types';
import { OPTION_LETTER, STATEMENT_NUMBER, STEM_NUMBER } from '@/generate/validate';
import type { Glossary } from '@/glossary/types';
import { normalizeRuns, plain } from '@/model/text';
import { sameRuns, type Side } from '@/model/textSlots';
import type { BiText, RichText } from '@/model/types';
import { numbersMoved, orderMoved } from '@/polish/guard';
import { tidyRuns } from '@/polish/run';
import { isActionableTerm } from '@/translate/termCheck';
import { decodeWire, spacesAsBlanks } from '@/translate/wire';
import { buildRequest, codecKey, glossaryLines, parseRewriteReply, type Codecs, type RawRewriteReply } from './prompt';
import type { RewriteChange, RewriteDeps, RewriteField, RewriteProposal, RewriteQuestion, RewriteRequest, RewriteResult, RewriteWarning } from './types';

/**
 * The run (k-0687): one request a question, the reply decoded against the texts as sent and
 * tidied as Improve wording tidies (Hong Kong forms, full-width punctuation in 中文), then
 * read for what the teacher must see: Check terms' safe fixes put in the rewritten 中文 (and
 * any other term finding shown), a Reword that moved a number or the order of the options,
 * an MC whose key moved, an answer or marking scheme the AI says no longer fits. A cut-off or
 * unreadable reply is asked again once. Never rejects.
 */

const PART_LABEL = /^\s*[(（](?:[a-h]|[ivx]{1,4})[)）]\s*/i;
/** A teacher-only text prints no label of its own: nothing to strip. */
const NOTHING = /(?!)/;
const STRIP: Record<RewriteField['kind'], RegExp> = { stem: STEM_NUMBER, part: PART_LABEL, statement: STATEMENT_NUMBER, option: OPTION_LETTER, key: NOTHING, cell: NOTHING, diagram: NOTHING };

/** One side of the model's text back to runs, or null when it cannot be read. */
function decodeSide(raw: string, field: RewriteField, side: Side, codecs: Codecs): RichText | null {
  const codec = codecs.get(codecKey(field.key, side));
  if (!codec) return null;
  // A label the paper prints is dropped, unless the teacher's own text starts that way.
  const text = STRIP[field.kind].test(plain(field.text[side])) ? raw.trim() : raw.trim().replace(STRIP[field.kind], '');
  if (!text) return null;
  const decoded = decodeWire(spacesAsBlanks(text), codec, side, field.kind === 'key' || field.kind === 'cell' || field.kind === 'diagram' ? (field.slotKind ?? (field.kind === 'cell' ? 'tableCell' : field.kind === 'diagram' ? 'diagramLabel' : 'answer')) : field.kind);
  if (!decoded.ok) return null;
  return normalizeRuns(tidyRuns(decoded.runs, side));
}

const normKey = (k: string) => k.toLowerCase().replace(/\s+/g, '');

/** EDB forms in place of wrong ones (Check terms' safe fixes), and what is left to look at. */
export function termsOf(change: RewriteChange, glossary: Glossary | null): { after: BiText; fixes: Array<{ from: string; to: string }>; warnings: RewriteWarning[] } {
  const en = plain(change.after.en);
  if (!glossary || !en.trim() || !plain(change.after.zh).trim()) return { after: change.after, fixes: [], warnings: [] };
  const fixed = glossary.autoFix(en, change.after.zh);
  const zh = normalizeRuns(fixed.runs);
  const warnings: RewriteWarning[] = glossary
    .checkEnToZh(en, plain(zh))
    .filter(isActionableTerm)
    .map((check) => ({ code: 'term', label: change.label, en: check.en, expected: check.expected, ...(check.found ? { found: check.found.text } : {}) }));
  return { after: { ...change.after, zh }, fixes: fixed.fixes.map(({ from, to }) => ({ from, to })), warnings };
}

/**
 * Reword's guards (k-0687): a number lost or added in a changed text (once a text), and options
 * or statements that read as moved. Also run on a chat's follow-up to a Reword (k-0808), so a
 * refined Reword is held to the same promise.
 */
export function rewordChecks(q: Pick<RewriteQuestion, 'fields' | 'sides'>, changes: readonly RewriteChange[]): RewriteWarning[] {
  const warnings: RewriteWarning[] = [];
  for (const change of changes) {
    for (const side of change.sides) {
      const moved = numbersMoved(change.before[side], change.after[side]);
      if (!moved) continue;
      warnings.push({ code: 'numbers', label: change.label, detail: [...moved.lost.map((n) => `−${n}`), ...moved.added.map((n) => `+${n}`)].join(' ') });
      break;
    }
  }
  for (const kind of ['option', 'statement'] as const) {
    const list = q.fields.filter((f) => f.kind === kind);
    const now = list.map((f) => changes.find((c) => c.path === f.path)?.after ?? f.text);
    if (orderMoved(list.map((f) => f.text), now, q.sides)) {
      warnings.push({ code: 'order' });
      break;
    }
  }
  return warnings;
}

/** A question's proposal from its reply, every warning marked, nothing applied. */
export function proposalOf(q: RewriteQuestion, reply: RawRewriteReply, codecs: Codecs, request: Pick<RewriteRequest, 'mode'>, glossary: Glossary | null): RewriteResult {
  const fieldBy = new Map(q.fields.map((f) => [normKey(f.key), f]));
  const changes: RewriteChange[] = [];
  const warnings: RewriteWarning[] = [];
  const termFixes: RewriteProposal['termFixes'] = [];
  const seen = new Set<string>();
  for (const raw of reply.fields) {
    const field = fieldBy.get(normKey(raw.id));
    if (!field || seen.has(field.key)) continue;
    seen.add(field.key);
    const after: BiText = { en: field.text.en, zh: field.text.zh };
    for (const side of q.sides) {
      if (!raw[side].trim()) continue;
      const runs = decodeSide(raw[side], field, side, codecs);
      if (runs) after[side] = runs;
    }
    let change: RewriteChange = { path: field.path, ...(field.target ? { target: field.target } : {}), key: field.key, kind: field.kind, ...(field.slotKind ? { slotKind: field.slotKind } : {}), label: field.label, before: field.text, after, sides: [] };
    const terms = termsOf(change, glossary);
    change = { ...change, after: terms.after };
    change.sides = q.sides.filter((side) => !sameRuns(normalizeRuns(change.after[side]), normalizeRuns(field.text[side])));
    if (!change.sides.length) continue;
    changes.push(change);
    termFixes.push(...terms.fixes);
    warnings.push(...terms.warnings);
  }
  if (request.mode === 'reword') warnings.push(...rewordChecks(q, changes));
  if (q.answer && /^[A-H]$/.test(reply.answer) && reply.answer !== q.answer) warnings.push({ code: 'key', from: q.answer, to: reply.answer });
  if (q.key.length && reply.keyFits === 'no') warnings.push({ code: 'answer', why: reply.keyWhy });
  if (!changes.length) return { kind: 'unchanged', questionId: q.questionId, summary: reply.summary };
  return { kind: 'proposal', questionId: q.questionId, proposal: { questionId: q.questionId, changes, summary: reply.summary, warnings, termFixes } };
}

const cancelled = (deps: RewriteDeps): AiError => new AiError({ kind: 'cancelled', provider: deps.preset.id, message: 'Stopped.', fatal: false, actions: [] });

/** One question, asked once more when the reply is cut off or unreadable. Throws AiError. */
export async function rewriteOne(
  q: RewriteQuestion,
  request: RewriteRequest,
  deps: RewriteDeps,
  signal: AbortSignal,
  previous?: readonly RewriteChange[],
): Promise<RewriteResult> {
  const glossary = glossaryLines(q, deps.glossary);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (signal.aborted) throw cancelled(deps);
    const built = buildRequest(q, request, deps.preset, signal, { glossary, ...(previous ? { previous } : {}) });
    const result = await deps.client.complete(built.request);
    if (result.finish === 'safety') break;
    if (result.finish === 'length') continue;
    const reply = parseRewriteReply(result.text);
    if (reply) return proposalOf(q, reply, built.codecs, request, deps.glossary);
  }
  return { kind: 'failed', questionId: q.questionId };
}

export interface RewriteRun {
  results: RewriteResult[];
  stopped: boolean;
  /** A setup or account error that stopped every question (no key, no credits). */
  fatal?: AiErrorInfo;
}

/** Every question, the provider's concurrency at a time. Stop keeps what came back. */
export async function runRewrite(
  questions: readonly RewriteQuestion[],
  request: RewriteRequest,
  deps: RewriteDeps,
  signal: AbortSignal,
  onProgress: (done: number, total: number) => void = () => {},
  previous: ReadonlyMap<string, readonly RewriteChange[]> = new Map(),
): Promise<RewriteRun> {
  const results = new Map<string, RewriteResult>();
  const queue = [...questions];
  let fatal: AiErrorInfo | undefined;
  let stopped = false;
  onProgress(0, questions.length);
  const worker = async () => {
    while (queue.length && !fatal && !signal.aborted) {
      const q = queue.shift()!;
      try {
        results.set(q.questionId, await rewriteOne(q, request, deps, signal, previous.get(q.questionId)));
      } catch (error) {
        if (signal.aborted || (isAiError(error) && error.info.kind === 'cancelled')) {
          stopped = true;
          continue;
        }
        if (isAiError(error) && error.info.fatal) fatal ??= error.info;
        results.set(q.questionId, { kind: 'failed', questionId: q.questionId, ...(isAiError(error) ? { error: error.info } : {}) });
      }
      onProgress(results.size, questions.length);
    }
  };
  const workers = Math.max(1, Math.min(deps.preset.concurrency, questions.length));
  await Promise.all(Array.from({ length: workers }, worker));
  return {
    results: questions.flatMap((q) => results.get(q.questionId) ?? []),
    stopped: stopped || signal.aborted,
    ...(fatal ? { fatal } : {}),
  };
}
