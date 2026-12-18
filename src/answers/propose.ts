import { questionsJob, type CreditJob } from '@/ai/credits';
import type { AnswerFill, AnswerLeaf, ChoiceLeaf } from '@/model/answerLeaves';
import { isSchemeEmpty } from '@/model/markScheme';
import { isBiTextEmpty, plain } from '@/model/text';
import { collectTexts } from '@/model/textWalk';
import type { BiText, OutputMode, Worksheet } from '@/model/types';
import { applyAnswerWrites } from './apply';
import { buildAnswerChatRequest, type AnswerChatInput, type PreviousItem } from './chatPrompt';
import { answerLeaves, answerSides, chunkAnswers, contextFor, needsOf } from './plan';
import { runAnswers, writesFor, type AnswerRunDeps } from './run';
import type { AnswerNeeds, AnswerPlan, AnswerResult, AnswersOutcome, AnswerTarget, AnswerWrite } from './types';

/**
 * Write the answer (k-0971, u-sz5w): the answers one question lacks, proposed in the question
 * chat as a card the teacher accepts. Nothing is written by the run; Accept writes through the
 * registry hook `mapAnswers` (`applyAnswerWrites`), which fills only what is still empty and
 * skips a leaf that changed since, so an answer the teacher has is never written over.
 *
 * What a question lacks:
 * - a part or sub-part with words: its model answer when it has none, its marking points when
 *   it prints marks and has none (Write answers' `needsOf`);
 * - an MC with a key: its Explanation when it has none and no option is explained either (the
 *   question chat's Draft writes MCs that way). The key itself is never changed: the run says
 *   when the AI reads another option as correct, and the card says so.
 */

const keyed = (leaf: ChoiceLeaf) =>
  Number.isInteger(leaf.answerIndex) && leaf.answerIndex >= 0 && leaf.answerIndex < leaf.options.length && !leaf.options[leaf.answerIndex].blank;

/** What the leaf lacks for Write the answer, or null when it has its answer. */
export function answerNeedsOf(leaf: AnswerLeaf): AnswerNeeds | null {
  if (leaf.shape === 'written') return needsOf(leaf);
  if (!keyed(leaf) || leaf.options.filter((o) => !o.blank).length < 2) return null;
  const explained = !isBiTextEmpty(leaf.explanation) || leaf.options.some((o) => !isBiTextEmpty(o.rationale));
  return explained ? null : { shape: 'choice', options: [leaf.options[leaf.answerIndex].id] };
}

export interface QuestionAnswerRead {
  plan: AnswerPlan;
  /** The parts that already have their answer, left as they are ("(b)(ii)"; '' = the whole question). */
  kept: string[];
}

/** What Write the answer would write for this question; no targets when it has every answer. */
export function readQuestionAnswer(ws: Worksheet, questionId: string, mode: Pick<OutputMode, 'language'>): QuestionAnswerRead | null {
  const question = ws.questions.find((q) => q.id === questionId);
  if (!question) return null;
  const slots = collectTexts(ws);
  const context = contextFor(questionId, slots);
  const targets: AnswerTarget[] = [];
  const kept: string[] = [];
  for (const leaf of answerLeaves(question)) {
    const needs = answerNeedsOf(leaf);
    if (!needs) {
      const answered = leaf.shape === 'written' ? !leaf.blank && (!isBiTextEmpty(leaf.answer) || !isSchemeEmpty(leaf.scheme)) : keyed(leaf);
      if (answered) kept.push(leaf.label);
      continue;
    }
    targets.push({ key: `a${targets.length + 1}`, questionId, where: `${context.where} ${leaf.label}`.trim(), leaf, needs });
  }
  const contexts = new Map(targets.length ? [[questionId, context]] : []);
  const plan: AnswerPlan = {
    worksheetId: ws.id,
    sides: answerSides(mode, contexts.values()),
    targets: new Map(targets.map((t) => [t.key, t])),
    contexts,
    chunks: chunkAnswers(targets, contexts),
  };
  return { plan, kept };
}

/** Whether the question lacks an answer Write the answer would write (its button shows). */
export function questionLacksAnswer(ws: Worksheet, questionId: string, mode: Pick<OutputMode, 'language'>): boolean {
  return (readQuestionAnswer(ws, questionId, mode)?.plan.targets.size ?? 0) > 0;
}

/** Room the long-question examples take in a request (two whole questions with their schemes). */
const EXAMPLE_TOKENS = 2500;

/** What one Write the answer would cost (Write answers' estimate, plus the examples a long question sends). */
export function questionAnswerJob(ws: Worksheet, questionId: string, mode: Pick<OutputMode, 'language'>, examples: boolean): CreditJob | null {
  const read = readQuestionAnswer(ws, questionId, mode);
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
  notes: string[];
}

export interface AnswerRun {
  answers: ProposedAnswer[];
  /** What Accept writes, each with its stale guard. */
  writes: AnswerWrite[];
  /** MC: the key, and the option the AI reads as correct when it is another. */
  keyCheck?: { key: string; ai: string };
  outcome: AnswersOutcome;
}

/** The key's rationale as the question's Explanation, where the type has one. */
function asExplanation(target: AnswerTarget, fill: AnswerFill | undefined): AnswerFill | undefined {
  const leaf = target.leaf;
  if (!fill || fill.shape !== 'choice' || leaf.shape !== 'choice' || !leaf.explanationTarget) return fill;
  const keyId = leaf.options[leaf.answerIndex].id;
  const text = fill.rationales[keyId];
  return text ? { shape: 'choice', rationales: {}, explanation: text } : undefined;
}

const LETTER = /^\s*\(?([A-Z])\)?[.)）]?\s*$/i;

/** Runs the request(s); never rejects (a fatal error is in `outcome.fatal`). */
export async function proposeAnswers(plan: AnswerPlan, deps: AnswerRunDeps, input: AnswerChatInput, signal: AbortSignal): Promise<AnswerRun> {
  let aiKey = '';
  const onReply = (_keys: readonly string[], text: string) => {
    const match = /"keyCheck"\s*:\s*"([^"]*)"/.exec(text);
    const letter = match && LETTER.exec(match[1])?.[1];
    if (letter) aiKey = letter.toUpperCase();
  };
  const outcome = await runAnswers(plan, deps, signal, () => {}, {
    build: (p, keys, d, s) => buildAnswerChatRequest(p, keys, d, input, s),
    onReply,
  });
  const answers: ProposedAnswer[] = [];
  const results = new Map(outcome.results);
  let keyCheck: AnswerRun['keyCheck'];
  for (const [key, target] of plan.targets) {
    const result = results.get(key);
    if (!result) continue;
    const leaf = target.leaf;
    const fill = result.status === 'failed' ? undefined : asExplanation(target, result.fill);
    if (leaf.shape === 'choice') {
      const letter = leaf.options[leaf.answerIndex].letter;
      if (aiKey && aiKey !== letter) keyCheck = { key: letter, ai: aiKey };
    }
    const status = !fill ? 'failed' : result.status;
    results.set(key, { ...result, status, ...(fill ? { fill } : {}) });
    answers.push({
      key,
      where: target.where,
      label: leaf.label,
      shape: leaf.shape,
      ...(leaf.shape === 'written' && leaf.marks !== undefined ? { marks: leaf.marks } : {}),
      status,
      ...(fill ? { fill } : {}),
      notes: result.notes,
    });
  }
  const converted: AnswersOutcome = { ...outcome, results };
  return { answers, writes: writesFor(plan, converted), ...(keyCheck ? { keyCheck } : {}), outcome: converted };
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
      const points = (fill.scheme?.routes[0]?.groups ?? []).flatMap((g) => g.points).map((p) => ({ en: plainSide(p.text, 'en'), zh: plainSide(p.text, 'zh'), marks: p.marks ?? 0 }));
      out.set(answer.key, { answerEn: plainSide(fill.answer, 'en'), answerZh: plainSide(fill.answer, 'zh'), points, rationales: [] });
    } else if (target.leaf.shape === 'choice') {
      const leaf = target.leaf;
      const letter = leaf.options[leaf.answerIndex].letter;
      const text = fill.explanation ?? fill.rationales[leaf.options[leaf.answerIndex].id];
      out.set(answer.key, { answerEn: '', answerZh: '', points: [], rationales: text ? [{ option: letter, en: plainSide(text, 'en'), zh: plainSide(text, 'zh') }] : [] });
    }
  }
  return out;
}

/** Whether every write can still go in as proposed (the stale test Accept makes). */
export function answerWritesFit(ws: Worksheet, worksheetId: string, writes: readonly AnswerWrite[]): boolean {
  if (ws.id !== worksheetId || writes.length === 0) return false;
  return applyAnswerWrites(ws, writes).report.applied.length === writes.length;
}
