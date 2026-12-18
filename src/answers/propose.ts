import { questionsJob, type CreditJob } from '@/ai/credits';
import { AiError, isAiError, type AiErrorInfo, type CompletionRequest } from '@/ai/types';
import type { AnswerFill, AnswerLeaf, ChoiceLeaf, WrittenLeaf } from '@/model/answerLeaves';
import { groupPoints, isSchemeEmpty, routeGroups, schemeRoutes } from '@/model/markScheme';
import type { MarkScheme } from '@/model/markSchemeTypes';
import { isBiTextEmpty, plain } from '@/model/text';
import { collectTexts } from '@/model/textWalk';
import type { BiText, OutputMode, Worksheet } from '@/model/types';
import { applyAnswerWrites } from './apply';
import { buildAnswerChatRequest, currentOf, type AnswerChatInput, type CurrentItem, type PreviousItem } from './chatPrompt';
import { answerReadsLikeScheme, readSchemeJson, schemeFromJson, schemeJsonOf } from './chatScheme';
import { answerLeaves, answerSides, chunkAnswers, contextFor, needsOf } from './plan';
import { writesFor, type AnswerRunDeps } from './run';
import type { AnswerNeeds, AnswerPlan, AnswerResult, AnswersOutcome, AnswerTarget, AnswerWrite } from './types';
import { evaluateAnswer, finishText, missingSides, onSides } from './validate';

/**
 * Write the answer (k-0971, u-sz5w) and changing one (u-ud5k), proposed in the question chat as
 * a card the teacher accepts. Nothing is written by the run; Accept writes through the registry
 * hook `mapAnswers` (`applyAnswerWrites`), which skips a leaf that changed since.
 *
 * Two modes:
 * - `write`: what the question lacks, and nothing else (Accept fills only what is still empty);
 * - `change`: the teacher asked to change a long question's answer or marking scheme. Every
 *   part with words goes with what it has now; the reply says which it changed, and the card
 *   shows those before and after. Accepting replaces them (`replace`), the teacher's own ask.
 *   A part whose scheme has levels, EC, a stated content mark or a point's own figures is never
 *   sent to change (the reply could not hold them); such a question goes to Modify instead.
 *
 * The marking scheme comes back in the editor's own layout (`./chatScheme.ts`: groups, any N,
 * max, n@, first N only, "/" and OR). Before the teacher sees it, it must add up (every route
 * the part's marks, a group's rules that can be met) and the model answer must read as prose:
 * what fails is sent back once with what is wrong; what still fails is not offered (a scheme)
 * or flagged (an answer).
 *
 * What a question lacks, for `write`:
 * - a part or sub-part with words: its model answer when it has none, its marking points when
 *   it prints marks and has none (Write answers' `needsOf`);
 * - an MC with a key: its Explanation when it has none and no option is explained either (the
 *   question chat's Draft writes MCs that way). The key itself is never changed: the run says
 *   when the AI reads another option as correct, and the card says so.
 */

export type AnswerMode = 'write' | 'change';

const keyed = (leaf: ChoiceLeaf) =>
  Number.isInteger(leaf.answerIndex) && leaf.answerIndex >= 0 && leaf.answerIndex < leaf.options.length && !leaf.options[leaf.answerIndex].blank;

/** What the leaf lacks for Write the answer, or null when it has its answer. */
export function answerNeedsOf(leaf: AnswerLeaf): AnswerNeeds | null {
  if (leaf.shape === 'written') return needsOf(leaf);
  if (!keyed(leaf) || leaf.options.filter((o) => !o.blank).length < 2) return null;
  const explained = !isBiTextEmpty(leaf.explanation) || leaf.options.some((o) => !isBiTextEmpty(o.rationale));
  return explained ? null : { shape: 'choice', options: [leaf.options[leaf.answerIndex].id] };
}

/** A scheme the chat can't hold (levels, EC, a stated content mark, a point's own figures): never changed by it. */
export function schemeLocked(scheme: MarkScheme | undefined): boolean {
  if (!scheme) return false;
  if ((scheme.levels?.length ?? 0) > 0 || scheme.ec || scheme.contentMax !== undefined) return true;
  return schemeRoutes(scheme).some((route) => routeGroups(route).some((group) => groupPoints(group).some((point) => (point.blocks?.length ?? 0) > 0)));
}

const hasWrittenAnswer = (leaf: WrittenLeaf) => !leaf.blank && (!isBiTextEmpty(leaf.answer) || !isSchemeEmpty(leaf.scheme));

export interface QuestionAnswerRead {
  plan: AnswerPlan;
  /** The parts that already have their answer, left as they are ("(b)(ii)"; '' = the whole question). */
  kept: string[];
  /** Parts with an answer whose scheme the chat can't hold (`schemeLocked`). */
  locked: string[];
  /** Parts (written) that have an answer or a scheme now. */
  answered: number;
}

/** What Write the answer (`write`) or a change (`change`) would send for this question. */
export function readQuestionAnswer(ws: Worksheet, questionId: string, mode: Pick<OutputMode, 'language'>, kind: AnswerMode = 'write'): QuestionAnswerRead | null {
  const question = ws.questions.find((q) => q.id === questionId);
  if (!question) return null;
  const slots = collectTexts(ws);
  const context = contextFor(questionId, slots);
  const targets: AnswerTarget[] = [];
  const kept: string[] = [];
  const locked: string[] = [];
  let answered = 0;
  const add = (leaf: AnswerLeaf, needs: AnswerNeeds) =>
    targets.push({ key: `a${targets.length + 1}`, questionId, where: `${context.where} ${leaf.label}`.trim(), leaf, needs });
  for (const leaf of answerLeaves(question)) {
    if (leaf.shape === 'written' && hasWrittenAnswer(leaf)) {
      answered += 1;
      if (schemeLocked(leaf.scheme)) locked.push(leaf.label);
    }
    if (kind === 'change') {
      if (leaf.shape !== 'written' || leaf.blank || schemeLocked(leaf.scheme)) {
        if (leaf.shape === 'written' ? hasWrittenAnswer(leaf) : keyed(leaf)) kept.push(leaf.label);
        continue;
      }
      add(leaf, { shape: 'written', answer: true, scheme: (leaf.marks ?? 0) > 0 });
      continue;
    }
    const needs = answerNeedsOf(leaf);
    if (!needs) {
      if (leaf.shape === 'written' ? hasWrittenAnswer(leaf) : keyed(leaf)) kept.push(leaf.label);
      continue;
    }
    add(leaf, needs);
  }
  const contexts = new Map(targets.length ? [[questionId, context]] : []);
  const plan: AnswerPlan = {
    worksheetId: ws.id,
    sides: answerSides(mode, contexts.values()),
    targets: new Map(targets.map((t) => [t.key, t])),
    contexts,
    chunks: chunkAnswers(targets, contexts),
  };
  return { plan, kept, locked, answered };
}

/** Whether the question lacks an answer Write the answer would write (its button shows). */
export function questionLacksAnswer(ws: Worksheet, questionId: string, mode: Pick<OutputMode, 'language'>): boolean {
  return (readQuestionAnswer(ws, questionId, mode)?.plan.targets.size ?? 0) > 0;
}

/** Room the long-question examples take in a request (two whole questions with their schemes). */
const EXAMPLE_TOKENS = 2500;

/** What one Write the answer would cost (Write answers' estimate, plus the examples a long question sends). */
export function questionAnswerJob(
  ws: Worksheet,
  questionId: string,
  mode: Pick<OutputMode, 'language'>,
  examples: boolean,
  kind: AnswerMode = 'write',
): CreditJob | null {
  const read = readQuestionAnswer(ws, questionId, mode, kind);
  const parts = read?.plan.targets.size ?? 0;
  if (!read || parts === 0) return null;
  const lines = [...read.plan.contexts.values()].flatMap((c) => c.lines.map((l) => `${l.en}\n${l.zh}`)).join('\n');
  const job = questionsJob(parts, lines, 450, 'answers');
  return examples ? { ...job, inputTokens: job.inputTokens + EXAMPLE_TOKENS } : job;
}

export interface ProposedAnswer {
  key: string;
  /** "Question 3 (a)". */
  where: string;
  /** "(a)"; '' for the whole question. */
  label: string;
  shape: 'written' | 'choice';
  marks?: number;
  /** ok / look: offered (look: with notes); failed: nothing offered. */
  status: AnswerResult['status'];
  fill?: AnswerFill;
  /** A change: what the part had, for the fields the fill replaces. */
  before?: { answer?: BiText; scheme?: MarkScheme };
  notes: string[];
}

export interface AnswerRun {
  answers: ProposedAnswer[];
  /** What Accept writes, each with its stale guard. */
  writes: AnswerWrite[];
  /** MC: the key, and the option the AI reads as correct when it is another. */
  keyCheck?: { key: string; ai: string };
  /** `change`: the reply changed nothing. */
  unchanged: boolean;
  outcome: AnswersOutcome;
}

/** One item of the reply, read leniently. */
interface ChatItem {
  key: string;
  change: boolean;
  answerEn: string;
  answerZh: string;
  scheme: unknown;
  rationales: Array<{ option: string; en: string; zh: string }>;
  keyCheck: string;
}

const str = (x: unknown) => (typeof x === 'string' ? x : '');

/** The reply's items, or null when it isn't `{items: [...]}` with string keys. */
export function parseAnswerChatReply(text: string): ChatItem[] | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  const items = (parsed as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return null;
  const out: ChatItem[] = [];
  for (const item of items) {
    if (typeof item !== 'object' || item === null || typeof (item as { key?: unknown }).key !== 'string') return null;
    const raw = item as Record<string, unknown>;
    out.push({
      key: raw.key as string,
      // A reply without the field changes what it returns.
      change: raw.change !== false,
      answerEn: str(raw.answerEn),
      answerZh: str(raw.answerZh),
      scheme: raw.scheme,
      rationales: (Array.isArray(raw.rationales) ? raw.rationales : [])
        .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
        .map((r) => ({ option: str(r.option), en: str(r.en), zh: str(r.zh) })),
      keyCheck: str(raw.keyCheck),
    });
  }
  return out;
}

/** One item judged: offered, failed, or (change) left as it is; `errors` go back to the model once. */
interface Judged {
  result?: AnswerResult;
  before?: ProposedAnswer['before'];
  unchanged?: true;
  /** The scheme doesn't add up: not offered while these stand. */
  schemeErrors: string[];
  /** The model answer reads like a scheme: flagged while these stand. */
  answerErrors: string[];
}

const sameText = (a: BiText | undefined, b: BiText | undefined) =>
  plain(a?.en ?? []).trim() === plain(b?.en ?? []).trim() && plain(a?.zh ?? []).trim() === plain(b?.zh ?? []).trim();
const sameScheme = (a: MarkScheme | undefined, b: MarkScheme | undefined) => JSON.stringify(schemeJsonOf(a)) === JSON.stringify(schemeJsonOf(b));
const schemeHasPoints = (json: ReturnType<typeof readSchemeJson>) => json.routes.some((r) => r.groups.some((g) => g.points.length > 0));

const settledResult = (key: string, fill: AnswerFill, notes: string[]): AnswerResult => ({
  key, status: notes.length > 0 ? 'look' : 'ok', fill, notes: [...new Set(notes)],
});

function judgeWritten(target: AnswerTarget, item: ChatItem | undefined, mode: AnswerMode, plan: AnswerPlan, deps: AnswerRunDeps): Judged {
  const none = { schemeErrors: [], answerErrors: [] };
  const leaf = target.leaf as WrittenLeaf;
  const needs = target.needs as Extract<AnswerNeeds, { shape: 'written' }>;
  if (!item) return mode === 'change' ? { ...none, unchanged: true } : { ...none, result: { key: target.key, status: 'failed', notes: ['Missing from the reply. Nothing inserted'] } };
  if (mode === 'change' && !item.change) return { ...none, unchanged: true };
  const sides = plan.sides;
  const notes: string[] = [];
  const answerErrors: string[] = [];
  let schemeErrors: string[] = [];
  let answer: BiText | undefined;
  if (needs.answer) {
    const text = onSides(finishText(item.answerEn, item.answerZh, deps.glossary, notes), sides);
    const gaps = missingSides(text, sides);
    if (gaps.length < sides.length) {
      gaps.forEach((side) => notes.push(`No ${side === 'en' ? 'English' : '中文'} answer`));
      answer = text;
      if (answerReadsLikeScheme(text)) {
        answerErrors.push(`${target.where}: the model answer has marking notation in it (any ONE, max, n@, marks): write it as one strong candidate's answer in prose, and put the options in the marking scheme`);
      }
    }
  }
  if (mode === 'change' && answer && sameText(answer, leaf.answer)) answer = undefined;
  let scheme: MarkScheme | undefined;
  if (needs.scheme) {
    const json = readSchemeJson(item.scheme);
    const marks = leaf.marks ?? 0;
    if (schemeHasPoints(json)) {
      const built = schemeFromJson(json, marks, target.where, sides, deps.glossary, notes);
      scheme = built.scheme;
      schemeErrors = built.errors;
    } else if (mode === 'write' || isSchemeEmpty(leaf.scheme)) {
      schemeErrors = [`${target.where}: the marking scheme came back with no points; it must award ${marks} marks`];
    }
  }
  if (mode === 'change' && scheme && !schemeErrors.length && sameScheme(scheme, leaf.scheme)) scheme = undefined;
  if (mode === 'change' && !answer && !scheme && !schemeErrors.length) return { ...none, unchanged: true };
  if (mode === 'write' && needs.answer && !answer && !scheme && !schemeErrors.length) {
    return { ...none, result: { key: target.key, status: 'failed', notes: ['The reply had no answer. Nothing inserted'] } };
  }
  const before =
    mode === 'change'
      ? {
          ...(answer && !isBiTextEmpty(leaf.answer) ? { answer: leaf.answer } : {}),
          ...(scheme && !isSchemeEmpty(leaf.scheme) ? { scheme: leaf.scheme } : {}),
        }
      : undefined;
  const fill: AnswerFill = { shape: 'written', ...(answer ? { answer } : {}), ...(scheme ? { scheme } : {}), ...(mode === 'change' ? { replace: true as const } : {}) };
  return { result: settledResult(target.key, fill, notes), ...(before && (before.answer || before.scheme) ? { before } : {}), schemeErrors, answerErrors };
}

/** What still stands after the fix-up turn: a scheme that doesn't add up is not offered, an answer in notation is flagged. */
function settle(target: AnswerTarget, judged: Judged, mode: AnswerMode): Judged {
  const result = judged.result;
  if (!result?.fill || result.fill.shape !== 'written') return judged;
  let fill = result.fill;
  const notes = [...result.notes];
  if (judged.schemeErrors.length) {
    notes.push(`The marking scheme didn't add up (${judged.schemeErrors.map((e) => e.replace(`${target.where}`, '').replace(/^[: ]+/, '')).join('; ')}). Not offered`);
    fill = { shape: 'written', ...(fill.answer ? { answer: fill.answer } : {}), ...(fill.replace ? { replace: fill.replace } : {}) };
    // A change offers both or neither: half a change reads as the whole one.
    if (mode === 'change' || !fill.answer) return { ...judged, before: undefined, result: { key: result.key, status: 'failed', notes } };
  }
  if (judged.answerErrors.length) notes.push('The model answer has marking notation in it: check it');
  const before = judged.before && { ...(fill.answer ? { answer: judged.before.answer } : {}), ...(fill.scheme ? { scheme: judged.before.scheme } : {}) };
  return { ...judged, ...(before ? { before } : {}), result: { key: result.key, status: notes.length ? 'look' : 'ok', fill, notes: [...new Set(notes)] } };
}

/** The key's rationale as the question's Explanation, where the type has one. */
function asExplanation(target: AnswerTarget, fill: AnswerFill | undefined): AnswerFill | undefined {
  const leaf = target.leaf;
  if (!fill || fill.shape !== 'choice' || leaf.shape !== 'choice' || !leaf.explanationTarget) return fill;
  const keyId = leaf.options[leaf.answerIndex].id;
  const text = fill.rationales[keyId];
  return text ? { shape: 'choice', rationales: {}, explanation: text } : undefined;
}

function judgeChoice(target: AnswerTarget, item: ChatItem | undefined, plan: AnswerPlan, deps: AnswerRunDeps): Judged {
  const result = evaluateAnswer(target, item && { ...item, points: [] }, plan.sides, deps.glossary);
  const fill = result.status === 'failed' ? undefined : asExplanation(target, result.fill);
  return { schemeErrors: [], answerErrors: [], result: fill ? { ...result, fill } : { ...result, status: 'failed', fill: undefined } };
}

const LETTER = /^\s*\(?([A-Z])\)?[.)）]?\s*$/i;

const FAILED_REPLY: Record<'length' | 'safety' | 'bad', string> = {
  length: 'The reply was cut off. Nothing inserted',
  safety: 'The provider declined this question. Nothing inserted',
  bad: "The reply couldn't be read. Nothing inserted",
};

type Reply = { ok: true; text: string; items: ChatItem[] } | { ok: false; why: keyof typeof FAILED_REPLY };

/** One request, asked once more when the reply can't be read. Throws the provider's errors. */
async function fetchReply(deps: AnswerRunDeps, request: () => CompletionRequest): Promise<Reply> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await deps.client.complete(request());
    if (result.finish === 'length') return { ok: false, why: 'length' };
    if (result.finish === 'safety') return { ok: false, why: 'safety' };
    const items = parseAnswerChatReply(result.text);
    if (items) return { ok: true, text: result.text, items };
  }
  return { ok: false, why: 'bad' };
}

/**
 * Runs the request for the question (one: a question's parts go together), and once more with
 * what is wrong when a scheme doesn't add up or a model answer reads like one. Never rejects
 * (a fatal error is in `outcome.fatal`).
 */
export async function proposeAnswers(
  plan: AnswerPlan,
  deps: AnswerRunDeps,
  input: Omit<AnswerChatInput, 'mode' | 'current'> & { mode?: AnswerMode },
  signal: AbortSignal,
): Promise<AnswerRun> {
  const mode: AnswerMode = input.mode ?? 'write';
  const current = new Map<string, CurrentItem>();
  if (mode === 'change') {
    for (const [key, target] of plan.targets) {
      const leaf = target.leaf;
      if (leaf.shape === 'written' && hasWrittenAnswer(leaf)) current.set(key, currentOf(target)!);
    }
  }
  const full: AnswerChatInput = { ...input, mode, ...(current.size ? { current } : {}) };
  const results = new Map<string, AnswerResult>();
  const befores = new Map<string, NonNullable<ProposedAnswer['before']>>();
  let fatal: AiErrorInfo | undefined;
  let stopped = false;
  let aiKey = '';
  let unchanged = mode === 'change';

  const judgeAll = (items: ChatItem[]) => {
    const out = new Map<string, Judged>();
    for (const [key, target] of plan.targets) {
      const item = items.find((i) => i.key === key);
      out.set(key, target.leaf.shape === 'written' ? judgeWritten(target, item, mode, plan, deps) : judgeChoice(target, item, plan, deps));
      const letter = item && LETTER.exec(item.keyCheck)?.[1];
      if (target.leaf.shape === 'choice' && letter) aiKey = letter.toUpperCase();
    }
    return out;
  };
  const failAll = (note: string) => {
    for (const key of plan.targets.keys()) results.set(key, { key, status: 'failed', notes: [note] });
    unchanged = false;
  };

  try {
    if (signal.aborted) throw new AiError({ kind: 'cancelled', provider: deps.preset.id, message: 'Stopped.', fatal: false, actions: [] });
    const first = await fetchReply(deps, () => buildAnswerChatRequest(plan, deps, full, signal));
    if (!first.ok) failAll(FAILED_REPLY[first.why]);
    else {
      let judged = judgeAll(first.items);
      const errors = [...judged.values()].flatMap((j) => [...j.schemeErrors, ...j.answerErrors]);
      if (errors.length) {
        try {
          const second = await fetchReply(deps, () => buildAnswerChatRequest(plan, deps, full, signal, { reply: first.text, errors }));
          if (second.ok) judged = judgeAll(second.items);
        } catch (error) {
          // The first reply stands: what is still wrong in it is not offered or is flagged.
          if (signal.aborted || (isAiError(error) && error.info.kind === 'cancelled')) throw error;
          if (isAiError(error) && error.info.fatal) fatal = error.info;
        }
      }
      for (const [key, j] of judged) {
        const target = plan.targets.get(key)!;
        if (j.unchanged) continue;
        unchanged = false;
        const final = settle(target, j, mode);
        if (final.result) results.set(key, final.result);
        if (final.before && final.result?.status !== 'failed') befores.set(key, final.before);
      }
    }
  } catch (error) {
    if (signal.aborted || (isAiError(error) && error.info.kind === 'cancelled')) stopped = true;
    else if (isAiError(error) && error.info.fatal) fatal = error.info;
    else failAll(`${(isAiError(error) ? error.info.message : 'Something went wrong').replace(/[.。]\s*$/, '')}. Nothing inserted`);
  }

  const answers: ProposedAnswer[] = [];
  let keyCheck: AnswerRun['keyCheck'];
  for (const [key, target] of plan.targets) {
    const result = results.get(key);
    if (!result) continue;
    const leaf = target.leaf;
    if (leaf.shape === 'choice' && result.status !== 'failed') {
      const letter = leaf.options[leaf.answerIndex].letter;
      if (aiKey && aiKey !== letter) keyCheck = { key: letter, ai: aiKey };
    }
    const before = befores.get(key);
    answers.push({
      key,
      where: target.where,
      label: leaf.label,
      shape: leaf.shape,
      ...(leaf.shape === 'written' && leaf.marks !== undefined ? { marks: leaf.marks } : {}),
      status: result.status,
      ...(result.fill && result.status !== 'failed' ? { fill: result.fill } : {}),
      ...(before ? { before } : {}),
      notes: result.notes,
    });
  }
  const outcome: AnswersOutcome = { results, ...(fatal ? { fatal } : {}), stopped: stopped || signal.aborted };
  return { answers, writes: writesFor(plan, outcome), ...(keyCheck ? { keyCheck } : {}), unchanged: unchanged && !fatal && !outcome.stopped, outcome };
}

const plainSide = (text: BiText | undefined, side: 'en' | 'zh') => (text ? plain(text[side]).trim() : '');

/** A proposal as the next request reads it ("previous"), by target key. */
export function previousOf(plan: AnswerPlan, answers: readonly ProposedAnswer[]): Map<string, PreviousItem> {
  const out = new Map<string, PreviousItem>();
  for (const answer of answers) {
    const fill = answer.fill;
    const target = plan.targets.get(answer.key);
    if (!fill || !target) continue;
    if (fill.shape === 'written') {
      const leaf = target.leaf.shape === 'written' ? target.leaf : undefined;
      // What the card showed: the fill, and what the part kept where the fill left it.
      const shownAnswer = fill.answer ?? leaf?.answer;
      const shownScheme = fill.scheme ?? leaf?.scheme;
      out.set(answer.key, { answerEn: plainSide(shownAnswer, 'en'), answerZh: plainSide(shownAnswer, 'zh'), scheme: schemeJsonOf(shownScheme), rationales: [] });
    } else if (target.leaf.shape === 'choice') {
      const leaf = target.leaf;
      const letter = leaf.options[leaf.answerIndex].letter;
      const text = fill.explanation ?? fill.rationales[leaf.options[leaf.answerIndex].id];
      out.set(answer.key, { answerEn: '', answerZh: '', scheme: { routes: [] }, rationales: text ? [{ option: letter, en: plainSide(text, 'en'), zh: plainSide(text, 'zh') }] : [] });
    }
  }
  return out;
}

/** Whether every write can still go in as proposed (the stale test Accept makes). */
export function answerWritesFit(ws: Worksheet, worksheetId: string, writes: readonly AnswerWrite[]): boolean {
  if (ws.id !== worksheetId || writes.length === 0) return false;
  return applyAnswerWrites(ws, writes).report.applied.length === writes.length;
}
