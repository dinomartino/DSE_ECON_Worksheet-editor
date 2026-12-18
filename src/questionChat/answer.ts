import { AiError } from '@/ai/types';
import { previousOf, proposeAnswers, readQuestionAnswer, type AnswerMode } from '@/answers/propose';
import type { PreviousItem } from '@/answers/chatPrompt';
import type { LqExample } from '@/lqDraft/types';
import type { LanguageMode, Worksheet } from '@/model/types';
import type { TurnPart } from '@/questionStudio/understand';
import type { AnswerProposal, ChatAsk, ChatDeps, ChatResult, ChatScope } from './types';

/**
 * Write the answer in the question chat (k-0971, u-sz5w): the answers this question lacks, as
 * one proposal card; and (u-ud5k) a long question's answer or marking scheme changed as the
 * teacher asks, its scheme's layout included (groups, any N, max…), shown before and after. The
 * words of the card's summary come from the chat (`summary`), the rest from
 * `answers/propose.ts`. A follow-up while the card waits refines the same parts.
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
  const parts = mc ? scope?.parts ?? [] : longParts(scope);
  return !parts.length || parts.every((p) => ANSWER_PARTS.has(p));
}

/** A long question has no options or statements: a part list naming them (the planner's habit) reads without. */
const longParts = (scope: ChatScope | undefined): TurnPart[] => (scope?.parts ?? []).filter((p) => p !== 'options' && p !== 'statements');

/** Words about a long question's answer or marking scheme (to change one it has), its notation ("any ONE", "max 2") included. */
const ABOUT_ANSWER_EN = /\b(answers?|marking (scheme|points?)|mark ?scheme|model answer|any (one|two|three|\d)|max(imum)?)\b/i;
const ABOUT_ANSWER_ZH = /(答案|評分|評卷|任何[一二三兩\d]項|最高)/;

/**
 * Whether a message to a long question is about its answer or marking scheme (u-ud5k): the ✦
 * Write chat named only the answer or the explanation (options and statements aside: a long
 * question has none), or (no part named) the words are about one. Such a request goes to the
 * answer engine, which can change the scheme's layout; Modify can only reword its slots.
 */
export function asksAboutLongAnswer(ask: Pick<ChatAsk, 'message' | 'scope'>): boolean {
  const named = ask.scope?.parts ?? [];
  const parts = longParts(ask.scope);
  if (named.length > 0) return parts.length > 0 && parts.every((p) => ANSWER_PARTS.has(p));
  return ABOUT_ANSWER_EN.test(ask.message) || ABOUT_ANSWER_ZH.test(ask.message);
}

export interface AnswerOnceOptions {
  /** `write`: what the question lacks; `change`: what the teacher asks to change (long questions). */
  mode: AnswerMode;
  examples: readonly LqExample[];
  previous?: AnswerProposal;
  summary(kinds: { mc: boolean; scheme: boolean; change: boolean }): { en: string; zh: string };
  /** Said when the question has every answer by now (`write`). */
  hasAnswer: { en: string; zh: string };
  /** Said when the reply changed nothing (`change`). */
  noChange: { en: string; zh: string };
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
  const read = readQuestionAnswer(ws, questionId, { language }, opts.mode);
  if (!read) return { kind: 'failed' };
  if (read.plan.targets.size === 0) return opts.mode === 'write' ? { kind: 'unchanged', summary: opts.hasAnswer } : { kind: 'failed' };
  const previous = opts.previous ? carried(opts.previous, read.plan) : undefined;
  const run = await proposeAnswers(read.plan, deps, { request: ask.message, mode: opts.mode, examples: opts.examples, ...(previous?.size ? { previous } : {}) }, signal);
  if (run.outcome.stopped) throw new AiError({ kind: 'cancelled', provider: deps.preset.id, message: 'Stopped.', fatal: false, actions: [] });
  if (run.writes.length === 0) {
    if (run.outcome.fatal) throw new AiError(run.outcome.fatal);
    if (run.unchanged) return { kind: 'unchanged', summary: opts.noChange };
    return { kind: 'failed' };
  }
  const offered = run.answers.filter((a) => a.status !== 'failed').map((a) => read.plan.targets.get(a.key)!);
  const proposal: AnswerProposal = {
    kind: 'answer',
    questionId,
    worksheetId: ws.id,
    mode: opts.mode,
    plan: read.plan,
    answers: run.answers,
    writes: run.writes,
    kept: read.kept,
    ...(run.keyCheck ? { keyCheck: run.keyCheck } : {}),
    summary: opts.summary({
      mc: offered.every((t) => t.leaf.shape === 'choice'),
      scheme: run.answers.some((a) => a.status !== 'failed' && a.fill?.shape === 'written' && a.fill.scheme !== undefined),
      change: opts.mode === 'change',
    }),
  };
  return { kind: 'proposal', proposal };
}
