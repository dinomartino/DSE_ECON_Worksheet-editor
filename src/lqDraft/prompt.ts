import { thinkingRoom } from '@/ai/providers';
import type { CompletionRequest, JsonSchema, ProviderPreset } from '@/ai/types';
import type { Glossary } from '@/glossary/types';
import type { Side } from '@/model/textSlots';
import { lookupCode } from '@/syllabus';
import { changePayload, LQ_CHANGE_RULES } from './change';
import { exampleParts, layoutAsked } from './layout';
import { layoutTarget, outlineWords } from './layoutEdit';
import { topicOfCode } from './topic';
import { hasSide, questionText } from './exampleText';
import { LQ_SAME_QUESTION_RULES } from './sameQuestion';
import { exactly, partsOf, rangeText, requestSize } from './size';
import { type LqDraft, type LqDraftRequest, type LqExample } from './types';

/**
 * The request for ✦ Draft a long question (k-0797): a static system prompt (HKDSE Paper 2's
 * shape and HKEAA's marking-scheme notation), one JSON payload (what the teacher asked, the key
 * point, the total, the languages, glossary pins and the model questions as text), and one
 * flat schema with no optional fields or unions, so it fits OpenAI strict mode, Anthropic and
 * Gemini alike (as `generate/prompt.ts`). `LQ_DRAFT_TASK_MARKER` opens the system prompt; the
 * mock server and the browser proof's faked relay answer on it.
 */

export const LQ_DRAFT_TASK_MARKER = 'Task: long-question-draft.';

const BI: JsonSchema = {
  type: 'object',
  properties: { en: { type: 'string' }, zh: { type: 'string' } },
  required: ['en', 'zh'],
  additionalProperties: false,
};

const POINT: JsonSchema = {
  type: 'object',
  properties: { text: BI, marks: { type: 'integer' }, alternatives: { type: 'array', items: BI } },
  required: ['text', 'marks', 'alternatives'],
  additionalProperties: false,
};

const GROUP: JsonSchema = {
  type: 'object',
  properties: {
    heading: BI,
    each: { type: 'integer' },
    take: { type: 'integer' },
    max: { type: 'integer' },
    points: { type: 'array', items: POINT },
  },
  required: ['heading', 'each', 'take', 'max', 'points'],
  additionalProperties: false,
};

const SCHEME: JsonSchema = {
  type: 'object',
  properties: { groups: { type: 'array', items: GROUP } },
  required: ['groups'],
  additionalProperties: false,
};

const SUB_PART: JsonSchema = {
  type: 'object',
  properties: { text: BI, marks: { type: 'integer' }, scheme: SCHEME },
  required: ['text', 'marks', 'scheme'],
  additionalProperties: false,
};

const PART: JsonSchema = {
  type: 'object',
  properties: { text: BI, marks: { type: 'integer' }, scheme: SCHEME, subParts: { type: 'array', items: SUB_PART } },
  required: ['text', 'marks', 'scheme', 'subParts'],
  additionalProperties: false,
};

export const LQ_DRAFT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: { stem: BI, parts: { type: 'array', items: PART } },
  required: ['stem', 'parts'],
  additionalProperties: false,
};

export const LQ_DRAFT_SHAPE_HINT =
  'Reply with one JSON object only, exactly in this shape: {"stem":{"en":"…","zh":"…"},"parts":[{"text":{"en":"…","zh":"…"},"marks":2,' +
  '"scheme":{"groups":[{"heading":{"en":"","zh":""},"each":0,"take":0,"max":0,"points":[{"text":{"en":"…","zh":"…"},"marks":1,"alternatives":[]}]}]},"subParts":[]}]}';

export const LQ_DRAFT_SYSTEM_PROMPT = [
  LQ_DRAFT_TASK_MARKER,
  'You write one original HKDSE Economics Paper 2 long question (structured question) for a Hong Kong secondary teacher, with its marking scheme in HKEAA notation.',
  '',
  'What to write:',
  '- Test the key point(s) given. Follow what the teacher asked; where it is silent, choose as an HKDSE setter would.',
  '- `topic`, when given, is the teacher\'s own long-question topic the question is filed under: keep the whole question squarely on it. `keyPoints` are the syllabus points it covers (none when the topic is a whole syllabus topic).',
  '- `examples` are real questions (past HKDSE/HKCEE papers, or the teacher\'s own). Copy their style: how a stem sets up a case, the command words, and how their schemes are written. Those with "picked": true are the ones the teacher chose to follow: copy their shape too (how many parts, the marks of each). The others show style only, not size. Never copy their scenario, names, numbers or sentences.',
  '- `mcReferences`, when given, are multiple-choice questions the teacher picked as references (stem, options and key). Take the idea they test, and their context and data where they fit, into the case and the parts; still write a long question in the shape above, never an MC. Never copy their scenario, names, numbers or sentences.',
  '- `stem`: a short, concrete Hong Kong or world case, with data where the parts need it. Write a data table as pipe rows on their own lines, a header row first: "| Year | 2023 | 2024 |". No pictures, no diagrams, no question number.',
  '- The size: `totalMarks` and `numberOfParts` are each a number (exactly that), a range such as "2–3" (the size of the questions the teacher picked: stay within it), or "any". With "any", choose what the request needs, as an HKDSE setter would: one short task is one part of 2 to 4 marks; a fuller case is 2 to 4 parts and 6 to 12 marks. Never stretch a short request into a long question, and never add parts only to fill marks. A size stated in `request` ("one part, 3 marks") wins.',
  '- `parts`: the parts in order, at most 5 (with two or more the paper prints the letters (a), (b), …; never write them). One part is the whole task, printed under the stem without a letter. A part may have 2 to 4 `subParts` (printed (i), (ii), …); a part with sub-parts has marks 0 and an empty scheme, and its `text` is the shared lead-in, never empty.',
  '- The layout the request describes wins over the examples\' shape. Teachers often call the parts (a), (b) "sub-parts" or "questions": "the first sub-part … the second …" is parts (a) and (b), no (i), (ii). Write sub-parts only when the request asks for (i), (ii) by those labels, or a picked example has them under a part with a lead-in of its own. `layout`, when given, is the layout asked: "parts" = parts (a), (b), … with no sub-parts; "subParts" = sub-parts (i), (ii), … as the request places them.',
  '- Every answer leaf (a part without sub-parts, or a sub-part) has whole marks of 1 or more. The leaves add up to the total.',
  '- Use HKDSE command words, building up across the parts when there are several: State / Name / Identify (1 mark each), Explain / Describe / Distinguish / Calculate (2 to 4), "With the aid of a diagram, explain …" (3 to 4), "Do you agree …? Explain." (3 to 4). No essay part, no part marked by levels.',
  '- Calculations must work out exactly with the data in the stem.',
  '',
  'The marking scheme, for every answer leaf:',
  '- `groups` of `points`, each point one creditable idea with its own marks. A group\'s rules are 0 when unused: `each` = "n@" (every point earns n), `take` = "any N of the following", `max` = "max: N". A `heading` such as "Possible reasons:" is optional ({"en":"","zh":""} when none).',
  '- The scheme awards exactly the leaf\'s marks: the points add up to it after the rules (for "any 2, 1@" with 4 points, 2).',
  '- `alternatives` are other wordings that earn the same mark (HKEAA\'s "/").',
  '- A diagram part: one point "Correct diagram: …" saying exactly what it shows (curves, shift, labels, equilibria), then the explanation points.',
  '- A calculation: the working and the answer with units, as separate points when they earn separate marks.',
  '- Write points as HKEAA does: short, exact, the economics only.',
  '',
  'Languages: write exactly the sides in `languages`; leave the other "" everywhere. 中文 is Hong Kong Traditional Chinese with the EDB terms; `glossary` lines are the forms to use.',
  'If `previous` is given, the teacher asked for another try: write a clearly different question (another case, other data) of the same size.',
  'Return JSON only.',
].join('\n');

const NEVER_COPY = ' Never copy their scenario, names, numbers or sentences.';
const ANOTHER_TRY = 'If `previous` is given, the teacher asked for another try: write a clearly different question (another case, other data) of the same size.\n';

/** The same question with new figures (u-e05m): the rules against copying it leave, and its own come in. */
export const LQ_SAME_QUESTION_SYSTEM_PROMPT = `${LQ_DRAFT_SYSTEM_PROMPT.replaceAll(NEVER_COPY, '').replace(ANOTHER_TRY, '').replace('You write one original HKDSE', 'You write one HKDSE')}\n${LQ_SAME_QUESTION_RULES}`;

/** The key points as the model reads them: code, names and the points the guide lists. */
export function keyPointList(codes: readonly string[]) {
  return codes.flatMap((code) => {
    const hit = lookupCode(code);
    return hit ? [{ code: hit.keyPoint.code, en: hit.keyPoint.en, zh: hit.keyPoint.zh, points: hit.keyPoint.points.map((p) => p.en) }] : [];
  });
}

/** The examples as text, in the paper's sides (a side a question lacks is left out). */
export function examplesPayload(examples: readonly LqExample[], sides: readonly Side[], picked = 0) {
  return examples.map((e, i) => {
    const text: Partial<Record<Side, string>> = {};
    // k-0970: an excerpt that is one empty part over sub-parts is shown as its sub-parts, (a), (b): the shape a teacher means by it.
    const question = { ...e.question, parts: exampleParts(e) };
    for (const side of sides) if (hasSide(question, side)) text[side] = questionText(question, side);
    // u-28of: the teacher's picks carry their size (a question with no parts is one task) and say so.
    return { from: e.from === 'bank' ? 'past paper' : 'teacher', source: e.from === 'bank' ? e.id : 'teacher\'s own', marks: e.marks, parts: partsOf(e), ...(i < picked ? { picked: true } : {}), ...text };
  });
}

/** The MC references as text, in the paper's sides (a side one lacks is left out; one with neither, dropped). */
export function mcReferencesPayload(request: Pick<LqDraftRequest, 'mcReferences' | 'sides'>): Array<Partial<Record<Side, string>>> {
  return (request.mcReferences ?? []).flatMap((ref) => {
    const text: Partial<Record<Side, string>> = {};
    for (const side of request.sides) if (ref.text[side]) text[side] = ref.text[side];
    return Object.keys(text).length ? [text] : [];
  });
}

export function buildPayload(request: LqDraftRequest, glossary: Glossary | null, denyHints: boolean): Record<string, unknown> {
  const asked = request.text.trim();
  const size = requestSize(request);
  const topic = topicOfCode(request.topic);
  // Pins only when 中文 is written and there are English words to pin from.
  const pins = glossary && request.sides.includes('zh') && asked && /[A-Za-z]/.test(asked) ? glossary.pin([asked], 'toZh', { denyHints }) : [];
  return {
    task: 'long-question-draft',
    request: asked,
    ...(topic ? { topic: { en: topic.en, zh: topic.zh } } : {}),
    keyPoints: keyPointList(request.keyPoints),
    totalMarks: exactly(size.marks) ?? (size.marks ? rangeText(size.marks) : 'any'),
    numberOfParts: exactly(size.parts) ?? (size.parts ? rangeText(size.parts) : 'any'),
    languages: request.sides,
    glossary: pins.map((pin) => pin.line),
    examples: examplesPayload(request.examples, request.sides, request.picked ?? 0),
    ...(request.repeats?.length && !request.edit ? { sameQuestion: true } : {}),
    ...(mcReferencesPayload(request).length ? { mcReferences: mcReferencesPayload(request) } : {}),
    // k-0970: only when the words say it, so a request that says nothing is as before.
    ...(layoutAsked(asked) ? { layout: layoutAsked(asked) } : {}),
    ...(request.previous && !request.edit ? { previous: previousOf(request.previous) } : {}),
    ...(request.edit ? { change: changePayload(request.edit) } : {}),
    ...(request.edit && layoutTarget(asked, request.edit.question) ? { layoutTarget: outlineWords(layoutTarget(asked, request.edit.question)!) } : {}),
  };
}

/** The last try, short: its stem and part texts only (enough to write something else). */
function previousOf(draft: LqDraft) {
  return { stem: draft.stem, parts: draft.parts.map((p) => p.text) };
}

/** Output room: a whole question with schemes runs ~1 500 tokens a language; plus thinking, under the cap. */
export function maxOutputTokens(sides: number, preset: ProviderPreset): number {
  const thinking = thinkingRoom(preset, 4096);
  return Math.min(preset.outputCap, 2048 + 2500 * Math.max(1, sides) + thinking);
}

export function buildDraftRequest(request: LqDraftRequest, glossary: Glossary | null, preset: ProviderPreset, signal: AbortSignal): CompletionRequest {
  return {
    // A change (k-0906) adds its own rules; a new draft's prompt is as it always was.
    system: request.edit ? `${LQ_DRAFT_SYSTEM_PROMPT}\n${LQ_CHANGE_RULES}` : request.repeats?.length ? LQ_SAME_QUESTION_SYSTEM_PROMPT : LQ_DRAFT_SYSTEM_PROMPT,
    turns: [{ role: 'user', content: JSON.stringify(buildPayload(request, glossary, preset.denyHintsInPrompt)) }],
    schema: LQ_DRAFT_SCHEMA,
    shapeHint: LQ_DRAFT_SHAPE_HINT,
    maxOutputTokens: maxOutputTokens(request.sides.length, preset),
    feature: 'studio.write',
    signal,
  };
}
