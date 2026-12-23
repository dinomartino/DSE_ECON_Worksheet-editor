import { thinkingRoom } from '@/ai/providers';
import type { CompletionRequest, JsonSchema, ProviderPreset } from '@/ai/types';
import { DSE_STYLE_PROFILE } from '@/dseStyle';
import type { Glossary } from '@/glossary/types';
import { isRichTextEmpty, plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import { encodeRuns, type WireCodec } from '@/translate/wire';
import type { RewriteChange, RewriteQuestion, RewriteRequest } from './types';

/**
 * The rewrite request (k-0687): one question a request. An MC question's system prompt opens
 * with `DSE_STYLE_PROFILE`, byte for byte the block Improve wording and the Question studio
 * send (one prefix a provider's prompt cache can reuse); a long question's has the rules only.
 * Texts travel in the translate engine's wire format (`<b>`, `<sub>`, `<blank/>` …), so a
 * teacher's bold, subscripts and blanks come back as they were. The glossary's lines for the
 * question's terms go with it, under the teacher's own term choices.
 */

/** Bump with any change to the rendered request (words, payload shape, schema). */
export const REWRITE_PROMPT_VERSION = 'r1';

/** Opens the task's rules: tests and the mock server find the request by it. */
export const REWRITE_MARKER = 'Task: question-rewrite.';

export const REWRITE_RULES = [
  `${REWRITE_MARKER} A teacher wrote this HKDSE Economics question and wants it written again. "task" says how:`,
  '- "focus": rewrite it so that it tests what "focus" asks for (another concept, skill, situation or angle), at the same level and in the same form: the same kind of question, the same parts in the same order, the same number of statements and options. Change the situation, numbers and options as the new focus needs.',
  '- "reword": say the same thing in different words. Keep the concept, situation, assumptions, every number, amount, percentage, year and unit, and the correct answer; change only the wording and sentence structure. A text that cannot be said better may stay as it is.',
  'Rules for both:',
  '1. One for one: return texts only for the ids given; never add, drop, merge, split or move a text. An MC question keeps exactly one correct option, and it stays at the letter given in "answer": return "answer" as the letter that is correct in your version.',
  '2. Work only in the languages a text has ("en" English, "zh" Hong Kong Traditional Chinese). Never fill a missing language. Where a text has both, the two say the same thing.',
  '3. Use the economics terms of the HKDSE syllabus. In 中文 use the EDB terms; where "glossary" lists a term, use exactly that form.',
  '4. Keep the inline tags: <b> bold (e.g. <b>NOT</b>), <i>, <u>, <sub>, <sup>, <s1>…<s9>, <blank/> for a blank line to fill, <br/>.',
  '5. Never write the question number, part labels ("(a)", "(ii)"), option letters ("A.", "(A)") or statement numbers ("(1)"): the paper prints them.',
  '6. "table" lines are context only (a table in the question, cells split by "|"): it is not rewritten, so the new question must still fit it. Never return it.',
  '7. "key" is the teacher\'s answer, marking scheme or explanation, context only: never return it. Set "keyFits" to "yes" when it still fits your version, "no" when the teacher would need to change it (say why in "keyWhy", one short sentence in English and in 中文), "none" when there is no "key".',
  '8. "previous", when present, is a version the teacher did not take: write a clearly different one.',
  '9. Return each text you changed with its "id" and the whole new text in every language it has ("" for a language it does not have). Then "summary": what you changed, one short sentence in English and in 中文.',
].join('\n');

const LONG_STYLE = 'Long questions follow the HKDSE Paper 2 register: short plain sentences, command words such as "Explain", "Describe", "With the aid of a diagram, explain" (中文 「解釋」、「描述」、「試以圖解釋」), and marks that fit the task.';

export const SYSTEM_REWRITE_MC = `${DSE_STYLE_PROFILE}\n\n${REWRITE_RULES}`;
export const SYSTEM_REWRITE_LONG = `${REWRITE_RULES}\n${LONG_STYLE}`;

const BI = {
  type: 'object',
  properties: { en: { type: 'string' }, zh: { type: 'string' } },
  required: ['en', 'zh'],
  additionalProperties: false,
} as const;

export const REWRITE_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    fields: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, en: { type: 'string' }, zh: { type: 'string' } },
        required: ['id', 'en', 'zh'],
        additionalProperties: false,
      },
    },
    answer: { type: 'string' },
    keyFits: { type: 'string', enum: ['yes', 'no', 'none'] },
    keyWhy: BI,
    summary: BI,
  },
  required: ['fields', 'answer', 'keyFits', 'keyWhy', 'summary'],
  additionalProperties: false,
} as const;

const SHAPE_HINT =
  'Reply with JSON only: {"fields":[{"id":"stem1","en":"…","zh":"…"}],"answer":"C","keyFits":"yes","keyWhy":{"en":"","zh":""},"summary":{"en":"…","zh":"…"}}';

/** Each sent text's codec, by `"<field key>|<side>"`: the reply is decoded against it. */
export type Codecs = Map<string, WireCodec>;
export const codecKey = (fieldKey: string, side: Side) => `${fieldKey}|${side}`;

/** The glossary lines for the question's words, both ways (a 中文-only paper pins from 中文). */
export function glossaryLines(q: RewriteQuestion, glossary: Glossary | null): string[] {
  if (!glossary) return [];
  const texts = (side: Side) => q.fields.map((f) => plain(f.text[side])).filter(Boolean);
  const lines = q.sides.includes('en')
    ? glossary.pin(texts('en'), 'toZh', { denyHints: true })
    : glossary.pin(texts('zh'), 'toEn', { denyHints: true });
  return [...new Set(lines.map((pin) => pin.line))].slice(0, 40);
}

export function buildPayload(q: RewriteQuestion, request: RewriteRequest, codecs: Codecs, glossary: string[], previous?: readonly RewriteChange[]) {
  return {
    task: request.mode,
    ...(request.mode === 'focus' ? { focus: request.focus.trim() } : {}),
    question: {
      type: q.question.type === 'mcq' ? 'mc' : 'long',
      languages: q.sides,
      ...(q.answer ? { answer: q.answer } : {}),
      fields: q.fields.map((field) => {
        const entry: Record<string, string> = { id: field.key, role: field.kind, ...(field.label && field.kind === 'part' ? { where: field.label } : {}) };
        for (const side of q.sides) {
          if (isRichTextEmpty(field.text[side])) continue;
          const { wire, codec } = encodeRuns(field.text[side]);
          if (!wire.trim()) continue;
          codecs.set(codecKey(field.key, side), codec);
          entry[side] = wire;
        }
        return entry;
      }),
      ...(Object.keys(q.table).length ? { table: q.table } : {}),
      ...(q.key.length ? { key: q.key.map((k) => ({ where: k.where, ...(k.en ? { en: k.en } : {}), ...(k.zh ? { zh: k.zh } : {}) })) } : {}),
    },
    ...(glossary.length ? { glossary } : {}),
    ...(previous?.length
      ? { previous: previous.map((c) => ({ id: c.key, ...Object.fromEntries(c.sides.map((side) => [side, plain(c.after[side])])) })) }
      : {}),
  };
}

/** What a question sends, in characters (the estimate and the output budget). */
export const questionText = (q: RewriteQuestion): string =>
  [...q.fields.flatMap((f) => q.sides.map((side) => plain(f.text[side]))), ...q.key.flatMap((k) => [k.en, k.zh])].join('\n');

export function buildRequest(
  q: RewriteQuestion,
  request: RewriteRequest,
  preset: ProviderPreset,
  signal: AbortSignal,
  opts: { glossary?: string[]; previous?: readonly RewriteChange[] } = {},
): { request: CompletionRequest; codecs: Codecs } {
  const codecs: Codecs = new Map();
  const payload = buildPayload(q, request, codecs, opts.glossary ?? [], opts.previous);
  const thinking = thinkingRoom(preset, 2048);
  const fieldChars = q.fields.reduce((n, f) => n + JSON.stringify(f.text).length / 3, 0);
  return {
    codecs,
    request: {
      system: q.question.type === 'mcq' ? SYSTEM_REWRITE_MC : SYSTEM_REWRITE_LONG,
      turns: [{ role: 'user', content: JSON.stringify(payload) }],
      schema: REWRITE_SCHEMA,
      shapeHint: SHAPE_HINT,
      // Every text could come back rewritten, in both languages, plus the summary.
      maxOutputTokens: Math.min(preset.outputCap, 1024 + thinking + Math.ceil(fieldChars * 1.6) + 400),
      feature: 'rewrite',
      signal,
    },
  };
}

export interface RawRewriteReply {
  fields: Array<{ id: string; en: string; zh: string }>;
  answer: string;
  keyFits: 'yes' | 'no' | 'none';
  keyWhy: { en: string; zh: string };
  summary: { en: string; zh: string };
}

const str = (x: unknown): string => (typeof x === 'string' ? x : '');
const bi = (x: unknown): { en: string; zh: string } => {
  const o = typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : { en: x };
  return { en: str(o.en).trim().slice(0, 300), zh: str(o.zh).trim().slice(0, 300) };
};

/** The reply, or null when it is not a `{fields: [...]}` object. Malformed entries are dropped. */
export function parseRewriteReply(text: string): RawRewriteReply | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const o = parsed as Record<string, unknown>;
  if (!Array.isArray(o.fields)) return null;
  const fields = o.fields.flatMap((f) => {
    if (typeof f !== 'object' || f === null) return [];
    const field = f as Record<string, unknown>;
    return typeof field.id === 'string' ? [{ id: field.id.trim(), en: str(field.en), zh: str(field.zh) }] : [];
  });
  const fits = str(o.keyFits).toLowerCase();
  return {
    fields,
    answer: str(o.answer).trim().toUpperCase(),
    keyFits: fits === 'no' ? 'no' : fits === 'none' ? 'none' : 'yes',
    keyWhy: bi(o.keyWhy),
    summary: bi(o.summary),
  };
}
