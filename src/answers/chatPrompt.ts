import type { CompletionRequest, JsonSchema } from '@/ai/types';
import { hasSide, questionText } from '@/lqDraft/exampleText';
import type { LqExample } from '@/lqDraft/types';
import type { Side } from '@/model/textSlots';
import { ANSWERS_SCHEMA, askedSides, buildPayload, maxOutputTokens, type AnswersPayload } from './prompt';
import { SYSTEM_ANSWERS } from './promptText';
import type { AnswerRunDeps } from './run';
import type { AnswerPlan } from './types';

/**
 * Write the answer (k-0971, u-sz5w): the question chat's request for the answers a question
 * lacks. Write answers' engine and words (`./promptText.ts`, unchanged, so its marker and checks
 * hold), with what a chat adds: the teacher's own words, real long questions with HKEAA marking
 * schemes on the same key point (the past paper bank's and the teacher's own, `lqDraft`'s finder)
 * to copy the style of, the draft being refined, and for an MC the question's Explanation and
 * a check of the key. Bump `ANSWER_CHAT_VERSION` with any change to these words.
 */
export const ANSWER_CHAT_VERSION = 'e1c.1';

export const ANSWER_CHAT_ADDENDUM = `This request comes from the teacher's chat about one question.
- "request", when not "", is what the teacher asked in their own words: follow it where it keeps the rules above.
- "examples", when given, are real long questions with their HKEAA marking schemes (past HKDSE papers, or the teacher's own) on the same syllabus point. Write the marking points as they are written: short, exact, one creditable idea each, and mark a diagram, a calculation or a "Do you agree" part as they do. Never copy their wording where the question differs.
- "previous", on an item, is the draft the teacher saw: change it as "request" says and keep what the request does not touch.
- An item of type "choice" asks for the question's Explanation: "write" holds only the key's letter, and that one entry in "rationales" is two or three short sentences on why the key is right and why each other option is wrong. Also set "keyCheck" to the letter you find correct from the question alone, even when it is not "correct"; on a "written" item "keyCheck" is "".`;

export const SYSTEM_ANSWER_CHAT = `${SYSTEM_ANSWERS}\n\n${ANSWER_CHAT_ADDENDUM}`;

/** Write answers' reply shape with `keyCheck` on each item (flat and every field required, as there). */
const ITEMS = (ANSWERS_SCHEMA.properties as Record<string, JsonSchema>).items;
const ITEM = ITEMS.items as JsonSchema & { properties: Record<string, JsonSchema>; required: string[] };
export const ANSWER_CHAT_SCHEMA: JsonSchema = {
  ...ANSWERS_SCHEMA,
  properties: {
    items: { ...ITEMS, items: { ...ITEM, properties: { ...ITEM.properties, keyCheck: { type: 'string' } }, required: [...ITEM.required, 'keyCheck'] } },
  },
} as JsonSchema;

export const ANSWER_CHAT_SHAPE_HINT =
  'Reply with one JSON object only, exactly in this shape: {"items":[{"key":"a1","answerEn":"…","answerZh":"…","points":[{"en":"…","zh":"…","marks":1}],"rationales":[{"option":"A","en":"…","zh":"…"}],"keyCheck":""}]}';

/** What the draft being refined said, per target key, as the model reads it. */
export interface PreviousItem {
  answerEn: string;
  answerZh: string;
  points: Array<{ en: string; zh: string; marks: number }>;
  rationales: Array<{ option: string; en: string; zh: string }>;
}

export interface AnswerChatInput {
  /** The teacher's words ('' from the Write the answer button). */
  request: string;
  /** Real long questions on the question's key point, style only. */
  examples: readonly LqExample[];
  /** Refining a proposal: what it said, by target key. */
  previous?: ReadonlyMap<string, PreviousItem>;
}

export type AnswerChatPayload = AnswersPayload & {
  request: string;
  examples?: Array<{ source: string; marks: number } & Partial<Record<Side, string>>>;
};

/** At most this many examples go with a request (each is a whole long question and its scheme). */
export const MAX_EXAMPLES = 2;

export function examplesFor(examples: readonly LqExample[], sides: readonly Side[]): NonNullable<AnswerChatPayload['examples']> {
  return examples.slice(0, MAX_EXAMPLES).map((e) => {
    const text: Partial<Record<Side, string>> = {};
    for (const side of sides) if (hasSide(e.question, side)) text[side] = questionText(e.question, side);
    return { source: e.from === 'bank' ? e.id : "teacher's own", marks: e.marks, ...text };
  });
}

export function buildAnswerChatPayload(plan: AnswerPlan, keys: readonly string[], deps: AnswerRunDeps, input: AnswerChatInput): AnswerChatPayload {
  const base = buildPayload(plan, keys, deps.glossary, deps.preset);
  const questions = base.questions.map((q) => ({
    ...q,
    items: q.items.map((item) => {
      const previous = input.previous?.get(item.key);
      return previous ? { ...item, previous } : item;
    }),
  }));
  const examples = examplesFor(input.examples, askedSides(plan.sides));
  return { ...base, questions, request: input.request.trim(), ...(examples.length ? { examples } : {}) };
}

/** The request for one chunk (`runAnswers`'s `build`). */
export function buildAnswerChatRequest(plan: AnswerPlan, keys: readonly string[], deps: AnswerRunDeps, input: AnswerChatInput, signal: AbortSignal): CompletionRequest {
  const payload = buildAnswerChatPayload(plan, keys, deps, input);
  return {
    system: SYSTEM_ANSWER_CHAT,
    turns: [{ role: 'user', content: JSON.stringify(payload) }],
    schema: ANSWER_CHAT_SCHEMA,
    shapeHint: ANSWER_CHAT_SHAPE_HINT,
    maxOutputTokens: maxOutputTokens(plan, keys, deps.preset),
    feature: 'answers',
    signal,
  };
}
