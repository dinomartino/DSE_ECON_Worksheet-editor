import { sidesFor } from '@/generate/recipe';
import { computeNumbering } from '@/model/numbering';
import { plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import { collectTexts } from '@/model/textWalk';
import type { ContentBlock, LanguageMode, Question, Worksheet } from '@/model/types';
import { rewriteQuestions } from '@/rewrite/collect';
import type { RewriteQuestion } from '@/rewrite/types';
import type { ChatQuestion } from './types';

/**
 * The selected question as a chat reads it (u-x2xl): its type, the paper's languages (what
 * Draft writes), Modify's editable texts (the Rewrite engine's fields, the answer, explanation
 * and marking points among them), how many printed words it has, and what Draft keeps.
 */

/** A table, picture, diagram or source: content Draft keeps, never rewrites. */
export const isFigure = (block: ContentBlock): boolean => block.kind !== 'paragraph';
const figuresIn = (blocks: readonly ContentBlock[] | undefined): number => (blocks ?? []).filter(isFigure).length;

/** Question-side figures: the stem's, each part's and sub-part's, each option's. */
export function figuresOf(question: Question): number {
  let n = figuresIn(question.blocks);
  if (question.type === 'mcq') for (const option of question.options) n += figuresIn(option.blocks);
  else {
    for (const part of question.parts) {
      n += figuresIn(part.blocksBefore) + figuresIn(part.blocks);
      for (const sub of part.subParts ?? []) n += figuresIn(sub.blocks);
    }
  }
  return n;
}

export function readChatQuestion(
  ws: Worksheet,
  questionId: string,
  language: LanguageMode,
  questionLabel: (n: number) => string = (n) => `Question ${n}`,
): ChatQuestion | null {
  const numbered = computeNumbering(ws).questions.find((entry) => entry.question.id === questionId);
  if (!numbered) return null;
  const slots = collectTexts(ws);
  const scope = { kind: 'questions' as const, ids: [questionId] };
  const rewrite = rewriteQuestions(ws, scope, slots, questionLabel, { keyFields: true, figureFields: true })[0] ?? null;
  const printed = (rewrite?.fields ?? []).filter((f) => f.kind !== 'key');
  const chars = (side: Side) => printed.reduce((n, f) => n + plain(f.text[side]).trim().length, 0);
  return {
    questionId,
    mc: numbered.question.type === 'mcq',
    where: questionLabel(numbered.number),
    paperSides: sidesFor(language),
    rewrite,
    printedChars: Math.max(chars('en'), chars('zh')),
    figures: figuresOf(numbered.question),
  };
}

/**
 * The question as Rewrite question reads it (k-0808, Modify's quick actions): its printed words as
 * fields, the answer, explanation and marking scheme as read-only `key` lines the AI only judges.
 */
export function readQuickQuestion(ws: Worksheet, questionId: string, questionLabel: (n: number) => string = (n) => `Question ${n}`): RewriteQuestion | null {
  return rewriteQuestions(ws, { kind: 'questions', ids: [questionId] }, collectTexts(ws), questionLabel)[0] ?? null;
}

/** The question exactly as stored: Accept writes only while it still reads so. */
export const baselineOf = (question: Question): string => JSON.stringify(question);
