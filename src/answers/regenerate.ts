import type { AnswerFill, ChoiceLeaf } from '@/model/answerLeaves';
import { isBiTextEmpty } from '@/model/text';
import { mapSame, patch, sameRuns, type Side } from '@/model/textSlots';
import { collectTexts } from '@/model/textWalk';
import type { BiText, OutputMode, Question, Worksheet } from '@/model/types';
import type { EditTarget } from '@/render/ir';
import { getQuestionType } from '@/registry';
import { answerLeaves, answerSides, contextFor } from './plan';
import type { AnswerPlan, AnswersOutcome, QuestionContext } from './types';

/**
 * ✦ Regenerate explanation (k-0801, user u-bo0y): after a teacher edits a multiple-choice
 * question by hand, its explanation (the question's teacher-version Explanation and every
 * option's rationale that has words) is written again from the question as it is now. Same
 * engine and prompt as Write answers (`./prompt.ts`, unchanged): the existing texts become one
 * `choice` target asking for the key's letter and every explained option's letter; the key's
 * rationale is "why it is correct", which is what the Explanation says. Nothing is written by
 * the run: each new text is offered against the old one, and `applyExplanations` writes only
 * those texts, through the registry hook as a `replace` fill: never the stem, the options or
 * the key. Questions reach it only as a `choice` leaf.
 */

const KEY = 'a1';

export interface ExplanationText {
  /** 'explanation', or the option id whose rationale this is. */
  id: string;
  kind: 'explanation' | 'rationale';
  /** The option's letter (version A); for the explanation, the key's. */
  letter: string;
  before: BiText;
  target: EditTarget;
}

export interface RegeneratePlan {
  questionId: string;
  /** "Question 3". */
  where: string;
  answers: AnswerPlan;
  texts: ExplanationText[];
  /** The question's printed lines, its options and its key: the stale guard. */
  signature: string;
}

export type RegenerateRead =
  | { ok: true; plan: RegeneratePlan }
  /** notChoice: no options to explain (hidden); noKey: no answer set or under two options;
   *  none: no explanation written yet. */
  | { ok: false; reason: 'notChoice' | 'noKey' | 'none' };

export interface ExplanationChange {
  text: ExplanationText;
  after: BiText;
  /** The run's notes for this text (EDB terms, a missing language). */
  notes: string[];
}

const SIDES: readonly Side[] = ['en', 'zh'];
const same = (a: BiText, b: BiText) => sameRuns(a.en, b.en) && sameRuns(a.zh, b.zh);

const choiceLeaf = (question: Question): ChoiceLeaf | undefined =>
  answerLeaves(question).find((leaf): leaf is ChoiceLeaf => leaf.shape === 'choice');

/** Whether the question is one this action reads at all (it has options to explain). */
export const hasChoiceLeaf = (question: Question): boolean => choiceLeaf(question) !== undefined;

const signatureOf = (context: QuestionContext, leaf: ChoiceLeaf) =>
  JSON.stringify([context.lines, leaf.answerIndex, leaf.options.map((o) => [o.id, o.blank])]);

const keyed = (leaf: ChoiceLeaf) =>
  Number.isInteger(leaf.answerIndex) && leaf.answerIndex >= 0 && leaf.answerIndex < leaf.options.length && !leaf.options[leaf.answerIndex].blank;

/** The texts this action would rewrite: the explanation first, then each explained option. */
function textsOf(leaf: ChoiceLeaf): ExplanationText[] {
  const texts: ExplanationText[] = [];
  const key = leaf.options[leaf.answerIndex];
  if (leaf.explanationTarget && !isBiTextEmpty(leaf.explanation)) {
    texts.push({ id: 'explanation', kind: 'explanation', letter: key.letter, before: leaf.explanation!, target: leaf.explanationTarget });
  }
  for (const option of leaf.options) {
    if (option.blank || isBiTextEmpty(option.rationale)) continue;
    texts.push({ id: option.id, kind: 'rationale', letter: option.letter, before: option.rationale!, target: option.target });
  }
  return texts;
}

/** What would be rewritten for `questionId`, or why nothing can be. */
export function readRegenerate(ws: Worksheet, questionId: string, mode: Pick<OutputMode, 'language'>): RegenerateRead {
  const question = ws.questions.find((q) => q.id === questionId);
  const leaf = question && choiceLeaf(question);
  if (!leaf) return { ok: false, reason: 'notChoice' };
  if (!keyed(leaf) || leaf.options.filter((o) => !o.blank).length < 2) return { ok: false, reason: 'noKey' };
  const texts = textsOf(leaf);
  if (texts.length === 0) return { ok: false, reason: 'none' };

  const context = contextFor(questionId, collectTexts(ws));
  // The paper's languages, and any language the old texts were written in (a translated
  // explanation keeps its 中文 when the paper prints English only).
  const paper = answerSides(mode, [context]);
  const sides = SIDES.filter((side) => paper.includes(side) || texts.some((t) => t.before[side].length > 0));
  const keyId = leaf.options[leaf.answerIndex].id;
  const asked = [...new Set(texts.map((t) => (t.kind === 'explanation' ? keyId : t.id)))];
  const answers: AnswerPlan = {
    worksheetId: ws.id,
    sides,
    targets: new Map([[KEY, { key: KEY, questionId, where: context.where, leaf, needs: { shape: 'choice', options: asked } }]]),
    contexts: new Map([[questionId, context]]),
    chunks: [{ id: 'c1', targetKeys: [KEY] }],
  };
  return { ok: true, plan: { questionId, where: context.where, answers, texts, signature: signatureOf(context, leaf) } };
}

const forLetter = (note: string) => /\boption ([A-Z])\b/i.exec(note)?.[1]?.toUpperCase();

/**
 * The new texts the run wrote, each against its old one; a text the reply left out or wrote
 * word for word the same is not offered. A note naming an option goes on that option's text
 * (the key's letter is also the explanation's), any other note on the first text.
 */
export function explanationChanges(plan: RegeneratePlan, outcome: AnswersOutcome): ExplanationChange[] {
  const result = outcome.results.get(KEY);
  const fill = result?.fill;
  if (!result || !fill || fill.shape !== 'choice' || result.status === 'failed') return [];
  const leaf = plan.answers.targets.get(KEY)!.leaf as ChoiceLeaf;
  const keyId = leaf.options[leaf.answerIndex].id;
  const changes: ExplanationChange[] = [];
  for (const text of plan.texts) {
    const after = fill.rationales[text.kind === 'explanation' ? keyId : text.id];
    if (!after || isBiTextEmpty(after) || same(after, text.before)) continue;
    changes.push({ text, after, notes: [] });
  }
  for (const note of result.notes) {
    const letter = forLetter(note);
    if (!letter) {
      changes[0]?.notes.push(note);
      continue;
    }
    const own = changes.find((c) => c.text.kind === 'rationale' && c.text.letter === letter) ?? changes.find((c) => c.text.letter === letter);
    own?.notes.push(note);
  }
  return changes;
}

/** Whether `change` can still be written: its question as the AI read it, its old text still there. */
export function changeIsOpen(ws: Worksheet, plan: RegeneratePlan, change: ExplanationChange): boolean {
  if (ws.id !== plan.answers.worksheetId) return false;
  const question = ws.questions.find((q) => q.id === plan.questionId);
  const leaf = question && choiceLeaf(question);
  if (!leaf || signatureOf(contextFor(plan.questionId, collectTexts(ws)), leaf) !== plan.signature) return false;
  const now = change.text.kind === 'explanation' ? leaf.explanation : leaf.options.find((o) => o.id === change.text.id)?.rationale;
  return !!now && same(now, change.text.before);
}

/**
 * Writes the open changes, as one `replace` fill through the question's `mapAnswers`; the same
 * `Worksheet` and 0 when none is open.
 */
export function applyExplanations(ws: Worksheet, plan: RegeneratePlan, changes: readonly ExplanationChange[]): { worksheet: Worksheet; applied: number } {
  const open = changes.filter((c) => changeIsOpen(ws, plan, c));
  if (open.length === 0) return { worksheet: ws, applied: 0 };
  const explanation = open.find((c) => c.text.kind === 'explanation')?.after;
  const fill: AnswerFill = {
    shape: 'choice',
    rationales: Object.fromEntries(open.filter((c) => c.text.kind === 'rationale').map((c) => [c.text.id, c.after])),
    ...(explanation ? { explanation } : {}),
    replace: true,
  };
  const questions = mapSame(ws.questions, (question) => {
    if (question.id !== plan.questionId) return question;
    return getQuestionType(question.type)?.mapAnswers?.(question, (leaf) => (leaf.shape === 'choice' ? fill : undefined)) ?? question;
  });
  return { worksheet: patch(ws, { questions }), applied: open.length };
}
