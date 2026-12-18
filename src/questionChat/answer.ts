import { AiError } from '@/ai/types';
import { previousOf, proposeAnswers, readQuestionAnswer } from '@/answers/propose';
import type { PreviousItem } from '@/answers/chatPrompt';
import type { LqExample } from '@/lqDraft/types';
import type { LanguageMode, Worksheet } from '@/model/types';
import type { TurnPart } from '@/questionStudio/understand';
import type { AnswerProposal, ChatAsk, ChatDeps, ChatResult, ChatScope } from './types';

/**
 * Write the answer in the question chat (k-0971, u-sz5w): the answers this question lacks, as
 * one proposal card. The words of the card's summary come from the chat (`summary`), the rest
 * from `answers/propose.ts`. A follow-up while the card waits refines the same parts.
 */

/** The parts a request for the answer names (the ✦ Write chat's `change` with these only). */
const ANSWER_PARTS: ReadonlySet<TurnPart> = new Set(['answer', 'explanation']);

/**
 * An option named by its letter ("make B the answer", "答案係C"): a key to move, for Modify. A
 * sentence's leading article ("A model answer for Q3") is not one.
 */
export function namesOption(text: string): boolean {
  for (const match of text.matchAll(/(?:^|[^A-Za-z])([A-H])(?![A-Za-z])/g)) {
    const at = (match.index ?? 0) + match[0].length - 1;
    const article = match[1] === 'A' && /^\s*$|[.!?。！？]\s*$/.test(text.slice(0, at)) && /^ [a-z]/.test(text.slice(at + 1));
    if (!article) return true;
  }
  return false;
}

/** Words that ask for an answer, a marking scheme or an explanation to be written. */
const ASKS_ANSWER_EN = /\b(write|draft|give|add|fill|provide|make|suggest|need)s?\b[^.?!]*\b(answers?|marking (scheme|points?)|mark ?scheme|model answer|explanation|key)\b/i;
const ASKS_ANSWER_ZH = /(寫|擬|補|加|俾|畀|給|提供|整|要)[^。？！]*(答案|評分|評卷|解釋|解說)/;

/**
 * Whether a message to this question asks for its missing answers (the question lacks one):
 * the ✦ Write chat named only the answer or the explanation, or (no part named) the words ask
 * for one. An MC's key named by its letter is a change for Modify, never this.
 */
export function asksForAnswer(ask: Pick<ChatAsk, 'message' | 'scope'>, mc: boolean): boolean {
  if (mc && namesOption(ask.message)) return false;
  const parts = ask.scope?.parts ?? [];
  if (parts.length > 0) return parts.every((p) => ANSWER_PARTS.has(p)) && !ask.scope?.options?.length;
  return ASKS_ANSWER_EN.test(ask.message) || ASKS_ANSWER_ZH.test(ask.message);
}

/** A follow-up while an answer card waits refines it, unless it names parts beyond the answer. */
export function refinesAnswer(scope: ChatScope | undefined, message: string, mc: boolean): boolean {
  if (mc && namesOption(message)) return false;
  return !scope?.parts.length || scope.parts.every((p) => ANSWER_PARTS.has(p));
}

export interface AnswerOnceOptions {
  examples: readonly LqExample[];
  previous?: AnswerProposal;
  summary(kinds: { mc: boolean; scheme: boolean }): { en: string; zh: string };
  /** Said when the question has every answer by now. */
  hasAnswer: { en: string; zh: string };
}

/** By the leaf each answer is for: a part the teacher answered meanwhile moves the keys. */
function carried(previous: AnswerProposal, plan: AnswerProposal['plan']): Map<string, PreviousItem> {
  const before = previousOf(previous.plan, previous.answers);
  const out = new Map<string, PreviousItem>();
  for (const [key, target] of plan.targets) {
    const old = [...previous.plan.targets.values()].find((t) => t.leaf.key === target.leaf.key);
    const item = old && before.get(old.key);
    if (item) out.set(key, item);
  }
  return out;
}

export async function answerOnce(ws: Worksheet, questionId: string, language: LanguageMode, ask: ChatAsk, deps: ChatDeps, signal: AbortSignal, opts: AnswerOnceOptions): Promise<ChatResult> {
  const read = readQuestionAnswer(ws, questionId, { language });
  if (!read) return { kind: 'failed' };
  if (read.plan.targets.size === 0) return { kind: 'unchanged', summary: opts.hasAnswer };
  const previous = opts.previous ? carried(opts.previous, read.plan) : undefined;
  const run = await proposeAnswers(read.plan, deps, { request: ask.message, examples: opts.examples, ...(previous?.size ? { previous } : {}) }, signal);
  if (run.writes.length === 0) {
    if (run.outcome.fatal) throw new AiError(run.outcome.fatal);
    return { kind: 'failed' };
  }
  const targets = [...read.plan.targets.values()];
  const proposal: AnswerProposal = {
    kind: 'answer',
    questionId,
    worksheetId: ws.id,
    plan: read.plan,
    answers: run.answers,
    writes: run.writes,
    kept: read.kept,
    ...(run.keyCheck ? { keyCheck: run.keyCheck } : {}),
    summary: opts.summary({
      mc: targets.every((t) => t.leaf.shape === 'choice'),
      scheme: targets.some((t) => t.needs.shape === 'written' && t.needs.scheme),
    }),
  };
  return { kind: 'proposal', proposal };
}
