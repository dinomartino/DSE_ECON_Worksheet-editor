import type { ChatTurn, CompletionRequest, JsonSchema } from '@/ai/types';
import { hasSide, questionText } from '@/lqDraft/exampleText';
import type { LqExample } from '@/lqDraft/types';
import type { Side } from '@/model/textSlots';
import { plain } from '@/model/text';
import type { BiText } from '@/model/types';
import { SCHEME_JSON_SCHEMA, schemeJsonOf, type SchemeJson } from './chatScheme';
import { askedSides, maxOutputTokens } from './prompt';
import type { AnswerRunDeps } from './run';
import type { AnswerPlan, AnswerTarget, ContextLine } from './types';

/**
 * Write the answer (k-0971, u-sz5w) and changing one (u-ud5k): the question chat's request for a
 * question's answers. Write answers' task (its first line, the mock provider's marker, and its
 * HKDSE rules), with what the chat adds: the teacher's words, real long questions with HKEAA
 * schemes on the same key point to copy the style of, the draft being refined, the answers and
 * schemes the question has now (to change them as asked), an MC's Explanation with a check of
 * its key, and the marking scheme in the editor's own layout (`./chatScheme.ts`): groups with
 * "any N", `max`, `n@`, first N only, "/" alternatives and OR routes. Bump `ANSWER_CHAT_VERSION`
 * with any change to these words.
 */
export const ANSWER_CHAT_VERSION = 'e1c.2';

export const SYSTEM_ANSWER_CHAT = `You write HKDSE Economics model answers and marking schemes for a secondary-school teacher.

This request comes from the teacher's chat about one question. The user sends one JSON object: "languages" (the languages to write), "glossary" (required English → Chinese term renderings), "request" (what the teacher asked, in their own words; "" when they only pressed Write the answer), "mode", "questions" (the question: "text" is its printed lines in order, each with an optional "label" such as "(b)(ii)" or "Option A", and "items", the things to write) and, when given, "examples".

"mode" is "write" or "change".
- "write": write every item. Set "change" to true on each.
- "change": the teacher wants something changed. An item with "current" shows what that part has now (its model answer and its marking scheme). Set "change" to true on the items the request is about, and write them whole as they should be after the change (the answer and the whole scheme, keeping what the request does not touch); set "change" to false on every other item and return its other fields empty. An item with no "current" has no answer yet: write it only when the request asks for it.

An item of type "written" is one part to answer; "label" says which part and "marks" is the marks it carries. "write" says what to write: "answer", "scheme" or both. When the item carries "answer", that is the teacher's own answer: write the scheme to match it and return "answerEn" and "answerZh" as "".
- The model answer ("answerEn", "answerZh") is what one strong candidate writes: one answer to each thing the part asks for, in full sentences, the economic reasoning step by step, terms used precisely, roughly one developed point per mark. Plain text; start each point on a new line. Never a list of the acceptable alternatives, never marking notation (any ONE, max, n@, marks), never the question or a part label.
- The marking scheme ("scheme") is HKEAA's notation in the editor's layout. "routes": almost always exactly one; two or more only for whole alternative approaches to the part, printed with OR between them, each awarding the full marks. A route has "groups"; a group has "points", each one creditable idea in short exact words ("en", "zh") with the whole marks it earns ("marks", at least 1) and "alternatives", other wordings of the same idea that earn the same mark (printed with "/"; [] when none). A different idea is another point, never an alternative. A group's rules, 0 or false when unused: "heading" (an underlined line such as "Advantage:" or "Possible reasons:"; {"en":"","zh":""} when none), "take" (N: "Any N of the following", only the best N points count), "firstOnly" (with "take": mark the first N points only), "each" (n@: every point earns n), "max" (the group never earns more than this).
- What a scheme awards: in each group, the best "take" points (all of them without "take"), each worth its "marks" ("each" when set), added up and capped at "max"; the groups of a route added up. Every route must award exactly the item's "marks". A "max" must be reachable, and "take" must not exceed the group's points.
- When several different answers are acceptable for one thing asked (the part says "Give ONE advantage", "State TWO reasons"), give that thing its own group: a "heading", "take" = how many the part asks for, the acceptable answers as separate points with the marks each earns, and "max" = the marks that thing carries. For "Give ONE advantage and ONE disadvantage" (4 marks): a group headed "Advantage:" with take 1 and max 2 and its acceptable advantages at 2 marks each, and a group headed "Disadvantage:" likewise. The model answer still gives one advantage and one disadvantage in prose.
- "previous", on an item, is the draft the teacher saw: change it as "request" says and keep what the request does not touch.
- "examples" are real long questions with their HKEAA marking schemes (past HKDSE papers, or the teacher's own) on the same syllabus point: write marking points as they are written. Never copy their wording where the question differs.

An item of type "choice" is a multiple-choice question and asks for its Explanation. "correct" is its key: never argue for another option. "write" holds only the key's letter: return one entry in "rationales" with "option" (that letter), "en" and "zh": two or three short sentences on why the key is right and why each other option is wrong. Also set "keyCheck" to the letter you find correct from the question alone, even when it is not "correct"; on a "written" item "keyCheck" is "".

Chinese is Traditional Chinese as used in Hong Kong secondary-school Economics, with full-width punctuation. Use every glossary rendering exactly as given. When "zh" is not in languages, every Chinese field is "".

Return every item with its "key". Return every field of every item: use "", [], 0, false or {"routes":[]} for what the item does not need.`;

const ITEM: JsonSchema = {
  type: 'object',
  properties: {
    key: { type: 'string' },
    change: { type: 'boolean' },
    answerEn: { type: 'string' },
    answerZh: { type: 'string' },
    scheme: SCHEME_JSON_SCHEMA,
    rationales: {
      type: 'array',
      items: {
        type: 'object',
        properties: { option: { type: 'string' }, en: { type: 'string' }, zh: { type: 'string' } },
        required: ['option', 'en', 'zh'],
        additionalProperties: false,
      },
    },
    keyCheck: { type: 'string' },
  },
  required: ['key', 'change', 'answerEn', 'answerZh', 'scheme', 'rationales', 'keyCheck'],
  additionalProperties: false,
};

export const ANSWER_CHAT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: { items: { type: 'array', items: ITEM } },
  required: ['items'],
  additionalProperties: false,
};

export const ANSWER_CHAT_SHAPE_HINT =
  'Reply with one JSON object only, exactly in this shape: {"items":[{"key":"a1","change":true,"answerEn":"…","answerZh":"…","scheme":{"routes":[{"groups":[{"heading":{"en":"","zh":""},"each":0,"take":0,"firstOnly":false,"max":0,"points":[{"en":"…","zh":"…","marks":1,"alternatives":[]}]}]}]},"rationales":[],"keyCheck":""}]}';

/** What the draft being refined said, per target key. */
export interface PreviousItem {
  answerEn: string;
  answerZh: string;
  scheme: SchemeJson;
  rationales: Array<{ option: string; en: string; zh: string }>;
}

/** What a part has now, for a change. */
export interface CurrentItem {
  answerEn: string;
  answerZh: string;
  scheme: SchemeJson;
}

export interface AnswerChatInput {
  /** The teacher's words ('' from the Write the answer button). */
  request: string;
  /** write: the answers the question lacks; change: what the request asks to change. */
  mode: 'write' | 'change';
  /** Real long questions on the question's key point, style only. */
  examples: readonly LqExample[];
  /** Refining a proposal: what it said, by target key. */
  previous?: ReadonlyMap<string, PreviousItem>;
  /** change: what each answered part has now, by target key. */
  current?: ReadonlyMap<string, CurrentItem>;
}

type PayloadItem =
  | { key: string; type: 'written'; label: string; marks?: number; write: string[]; answer?: { en: string; zh: string }; current?: CurrentItem; previous?: PreviousItem }
  | { key: string; type: 'choice'; options: string[]; correct: string; write: string[]; previous?: PreviousItem };

export interface AnswerChatPayload {
  languages: Side[];
  glossary: string[];
  request: string;
  mode: 'write' | 'change';
  questions: Array<{ question: string; text: ContextLine[]; items: PayloadItem[] }>;
  examples?: Array<{ source: string; marks: number } & Partial<Record<Side, string>>>;
}

/** At most this many examples go with a request (each is a whole long question and its scheme). */
export const MAX_EXAMPLES = 2;

export function examplesFor(examples: readonly LqExample[], sides: readonly Side[]): NonNullable<AnswerChatPayload['examples']> {
  return examples.slice(0, MAX_EXAMPLES).map((e) => {
    const text: Partial<Record<Side, string>> = {};
    for (const side of sides) if (hasSide(e.question, side)) text[side] = questionText(e.question, side);
    return { source: e.from === 'bank' ? e.id : "teacher's own", marks: e.marks, ...text };
  });
}

const sidesOf = (text: BiText | undefined) => ({ en: text ? plain(text.en).trim() : '', zh: text ? plain(text.zh).trim() : '' });

/** A part's answer and scheme now, as `current` sends it. */
export function currentOf(target: AnswerTarget): CurrentItem | undefined {
  const leaf = target.leaf;
  if (leaf.shape !== 'written') return undefined;
  const answer = sidesOf(leaf.answer);
  return { answerEn: answer.en, answerZh: answer.zh, scheme: schemeJsonOf(leaf.scheme) };
}

function itemFor(target: AnswerTarget, input: AnswerChatInput): PayloadItem {
  const { leaf, needs } = target;
  const previous = input.previous?.get(target.key);
  if (leaf.shape === 'written' && needs.shape === 'written') {
    const current = input.current?.get(target.key);
    const write = [...(needs.answer ? ['answer'] : []), ...(needs.scheme ? ['scheme'] : [])];
    return {
      key: target.key,
      type: 'written',
      label: leaf.label,
      write,
      ...(leaf.marks !== undefined ? { marks: leaf.marks } : {}),
      ...(!needs.answer ? { answer: sidesOf(leaf.answer) } : {}),
      ...(current ? { current } : {}),
      ...(previous ? { previous } : {}),
    };
  }
  if (leaf.shape === 'choice' && needs.shape === 'choice') {
    const letters = leaf.options.filter((o) => !o.blank).map((o) => o.letter);
    const write = leaf.options.filter((o) => needs.options.includes(o.id)).map((o) => o.letter);
    return { key: target.key, type: 'choice', options: letters, correct: leaf.options[leaf.answerIndex].letter, write, ...(previous ? { previous } : {}) };
  }
  throw new Error('answer target shape mismatch');
}

export function buildAnswerChatPayload(plan: AnswerPlan, deps: AnswerRunDeps, input: AnswerChatInput): AnswerChatPayload {
  const questions: AnswerChatPayload['questions'] = [];
  for (const target of plan.targets.values()) {
    const context = plan.contexts.get(target.questionId)!;
    let group = questions.find((q) => q.question === context.where);
    if (!group) {
      group = { question: context.where, text: context.lines, items: [] };
      questions.push(group);
    }
    group.items.push(itemFor(target, input));
  }
  const languages = askedSides(plan.sides);
  const english = questions.flatMap((q) => q.text.map((line) => line.en).filter(Boolean));
  const pins = languages.includes('zh') ? deps.glossary?.pin(english, 'toZh', { denyHints: deps.preset.denyHintsInPrompt }) ?? [] : [];
  const examples = examplesFor(input.examples, languages);
  return {
    languages,
    glossary: pins.map((p) => p.line),
    request: input.request.trim(),
    mode: input.mode,
    questions,
    ...(examples.length ? { examples } : {}),
  };
}

/** The request; `fix` (the reply and what was wrong with it) asks once more for a corrected whole reply. */
export function buildAnswerChatRequest(
  plan: AnswerPlan,
  deps: AnswerRunDeps,
  input: AnswerChatInput,
  signal: AbortSignal,
  fix?: { reply: string; errors: string[] },
): CompletionRequest {
  const payload = buildAnswerChatPayload(plan, deps, input);
  const turns: ChatTurn[] = [{ role: 'user', content: JSON.stringify(payload) }];
  if (fix) {
    turns.push({ role: 'assistant', content: fix.reply });
    turns.push({ role: 'user', content: `Fix these, then return the whole JSON again, every item:\n- ${fix.errors.join('\n- ')}` });
  }
  const keys = [...plan.targets.keys()];
  // A scheme in groups with several acceptable answers is longer than a flat one.
  const room = maxOutputTokens(plan, keys, deps.preset);
  return {
    system: SYSTEM_ANSWER_CHAT,
    turns,
    schema: ANSWER_CHAT_SCHEMA,
    shapeHint: ANSWER_CHAT_SHAPE_HINT,
    maxOutputTokens: Math.min(deps.preset.outputCap, Math.ceil(room * 1.5)),
    feature: 'answers',
    signal,
  };
}
