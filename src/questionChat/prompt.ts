import { thinkingRoom } from '@/ai/providers';
import type { CompletionRequest, JsonSchema, ProviderPreset } from '@/ai/types';
import { DSE_STYLE_PROFILE } from '@/dseStyle';
import type { ItemDraft } from '@/generate/types';
import type { Glossary } from '@/glossary/types';
import { isRichTextEmpty, plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import { exactly, rangeText, type SizeRange } from '@/lqDraft/size';
import { codecKey, glossaryLines, type Codecs } from '@/rewrite/prompt';
import { diagramPayload } from '@/rewrite/diagrams';
import { marksOf } from '@/rewrite/marks';
import type { RewriteQuestion } from '@/rewrite/types';
import { encodeRuns } from '@/translate/wire';
import type { ChatAsk, ChatQuestion, DraftBrief, ModifyProposal } from './types';

/**
 * The two chat requests (u-x2xl), one JSON payload each, flat schemas (no optional fields or
 * unions: OpenAI strict mode, Anthropic and Gemini all take them). An MC question's system
 * prompt opens with `DSE_STYLE_PROFILE`, byte for byte the block Rewrite question, Improve
 * wording and the Question studio send (one prefix a provider's cache can reuse).
 *
 * - Modify: the question's texts in the translate engine's wire format (`<b>`, `<sub>`,
 *   `<blank/>` …) so formatting comes back as it was; changed texts come back whole.
 * - Draft: the whole question in the "Questions from a source" item shape (`**bold**` the only
 *   markup), checked by the same deterministic checks before the teacher sees it.
 */

/** Bump with any change to a rendered request (words, payload shape, schema). */
export const QUESTION_CHAT_PROMPT_VERSION = 'c7';

/** Open the tasks' rules: tests and the mock server find the requests by them. */
export const MODIFY_MARKER = 'Task: question-modify.';
export const DRAFT_MARKER = 'Task: question-draft.';

/** Earlier exchanges sent with a message: enough for "make it harder" to read right. */
export const HISTORY_SENT = 6;

const LONG_STYLE =
  'Long questions follow the HKDSE Paper 2 register: short plain sentences, command words such as "State", "Explain", "Describe", "With the aid of a diagram, explain" (中文 「指出」、「解釋」、「描述」、「試以圖解釋」), and marks that fit the task.';

const SHARED_RULES = [
  'Work only in the languages listed ("en" English, "zh" Hong Kong Traditional Chinese as in HKDSE papers). Never fill a language that is not listed. Where a text has both, the two say the same thing.',
  'Use the economics terms of the HKDSE syllabus. In 中文 use the EDB terms; where "glossary" lists a term, use exactly that form.',
  'Never write the question number, part labels ("(a)", "(ii)"), option letters ("A.", "(A)") or statement numbers ("(1)"): the paper prints them.',
  '"summary" is your reply to the teacher: one or two short sentences, in English and in 中文, saying what you did, or what you could not do and why.',
];

export const MODIFY_RULES = [
  `${MODIFY_MARKER} A teacher is editing one HKDSE Economics question with you in a chat. "message" is what they ask now; "history" is what was said before, oldest first. Change the question as the message asks, and nothing else. Messages are often dictated: "option dot", "option dee" or "option D." mean option D, "bee" B, "see" or "cee" C, and a garbled "distractor" ("discrtor", "distracted option") means a wrong option.`,
  'Rules:',
  '1. One for one: return texts only for the ids given; never add, drop, merge, split or move a text. You cannot add or remove a part, option or statement, change the kind of question, or draw a new figure from nothing (a table you can change, see rule 5; a figure that is already there, see rule 9). When the message asks for that, do what you can and say in "summary" what you could not do (the teacher can use "Draft this question" to have it written whole again).',
  '2. "draft", when present, is the version you proposed last, which the teacher has not accepted. A message usually refines it: start from it and keep its changes unless the message says otherwise.',
  '3. Return each text that should differ from "question" (the question as it is on the paper) with its "id" and the whole new text in every language it has ("" for a language it does not have). Leave out a text that stays as it is.',
  '4. Keep the inline tags: <b> bold (e.g. <b>NOT</b>), <i>, <u>, <sub>, <sup>, <s1>…<s9>, <blank/> for a blank line to fill, <br/>.',
  '5. A table in the question: its cells are fields with the role "cell", id "T1r2c3" = table 1, row 2, column 3 (from 1). Change a cell\'s number or words like any text, and whole: when you change a number, change every text of the question that states it (stem, statements, options, answer, explanation, marking points) so the question still holds together, and keep a table\'s units and its row and column headings unless the message changes them. "tables" lists each table\'s size ("id": "T1", "rows", "columns", "merged"); to add or remove rows or columns, return in "tables" its "ops", each {"op": "addRow" | "removeRow" | "addColumn" | "removeColumn", "at": a place counted from 0, "cells": [...]}: addRow and addColumn insert before place "at" (the current count adds at the end) and give one {"en","zh"} cell for every column (addRow) or row (addColumn), in order, in plain text without tags; a remove names the place removed and gives "cells": []. The ops run in order, each on the table the earlier ones left. Keep every table a full grid with at least one row and one column; leave a table with "merged": true to its cell texts. A table without cell fields has no words to change. "table" lines are the same table as text, for reading only. Return "tables": [] when no table changes shape.',
  '6. Texts with the role "answer", "explanation", "rationale", "schemePoint", "schemeLevel" or "schemeEc" are the teacher\'s answer and marking scheme, never printed for students. Change them when the message asks, and whenever your change to the question would make them wrong.',
  '7. A multiple-choice question keeps exactly one correct option. Return "answer" as the letter that is correct in your version; move it only when the message asks or your change needs it. For a long question, "answer" is "".',
  '8. "marks" (long questions) lists the marks of each part or sub-part ("of": "part", "subPart") and of each marking point ("of": "point"). Return in "marks" each one that should change, with its "id" and the new whole number; leave out the rest ([] for none). Change marks when the message asks or your change needs it, and keep a leaf\'s marking points adding up to its marks.',
  '9. A figure in the question ("diagrams": a graph with axes, a pie chart, a bar or line chart, or a flow chart): its words are fields with the role "diagram" (a curve\'s name, an axis title, a point\'s name…); change them like any text, and write subscripts with <sub> (D<sub>1</sub>). Its geometry is changed with "diagrams": [{"id": "G1", "ops": [...]}]. Positions are x from 0 (left) to 1 (right), y from 0 (bottom) to 1 (top). Each op is {"op", "id", "x", "y", "value", "values", "points", "label"} and gives every key (0, [] or {"en":"","zh":""} when unused). The ops: "moveCurve" (id "c1", x and y = how far it moves, e.g. x -0.15 moves it left: use it when the curve itself changes, as for "demand falls": the same curve, drawn further left); "shiftCurve" (id, x, y: adds a new curve beside it with the shift arrow and the new equilibrium, as a textbook shows a shift: use it when the message asks to draw the shift, keeping the original; give the new curve\'s name in "label" (D<sub>2</sub>) or leave it empty for the editor\'s own D<sub>1</sub>; the new equilibrium\'s name is not yours to set); "setCurve" (id, "points" = the whole line from left to right, 2 to 8 points: use it to change a curve\'s slope or shape); "addCurve" ("points", "label" = its name in each language); "movePoint" (id "p1", x and y = where it goes; a point marked "followsCurves" follows its curves and cannot be moved: move the curve); "remove" (id of a curve or point); "axisMax" (id "x" or "y", value = what the end of the axis stands for); "setSlice" (id "s1", value: a pie slice\'s number); "setSeries" (id "r1", "values" = one number for each category, in order: a bar or line chart\'s series). A curve marked "derived" is defined by another: change that one instead (a "shift" copy may be moved). Ops run in order on the figure the earlier ones left. Change a figure only as far as the message asks, keep its curves and points meeting where they did unless the message moves them, and when a figure\'s picture changes, change every text of the question that describes it (stem, options, answer, explanation) so they still agree. Return "diagrams": [] when no figure\'s geometry changes.',
  ...SHARED_RULES.map((rule, i) => `${i + 10}. ${rule}`),
].join('\n');

export const DRAFT_RULES = [
  `${DRAFT_MARKER} A teacher is writing one HKDSE Economics question with you in a chat. "message" is what they ask now; "history" is what was said before, oldest first. Write the whole question as they ask.`,
  'Rules:',
  '1. "type" is fixed. "mc": a multiple-choice question with one "stem", exactly four "options", "answer" the index 0–3 of the one correct option, and a one- or two-sentence "explanation" of why it is correct; "parts" is []. A combination item (HKEAA style) puts two to four statements in "statements", and its four options combine them written exactly like "(1) and (2) only", "(1), (2) and (3)" (中文 「只有(1)及(2)」、「(1)、(2)及(3)」); otherwise "statements" is []. No two options alike, no "all of the above".',
  '   "long": a structured question with a short lead-in "stem" (the situation) and its parts (a), (b)… in "parts". Each part has integer "marks", a model "answer" and marking "points" whose marks add up to the part\'s marks. Use HKDSE command words and write a number the student must meet in bold capitals: **ONE**, **TWO**. "statements" and "options" are [], "answer" is 0 and "explanation" is empty.',
  '2. "notes", when present, are the words the teacher has already put in the question: build on them.',
  '3. "figures" is how many pictures, tables or diagrams the question already has; they stay where they are, after the stem. "table" lines are a table in it (cells split by "|"). Write the question so it fits them, and never describe a picture you cannot see.',
  '4. "draft", when present, is the version you proposed last, which the teacher has not accepted. A message usually refines it: start from it and keep what the message does not ask to change.',
  '5. "marks", when present, is the usual total for a long question on this paper, a guide only: a short task needs fewer marks and parts, and one part is the whole task under the stem. Follow the teacher when they ask for other marks or another number of parts.',
  '6. "**bold**" is the only markup, for a word the student must not miss (**NOT**, **TWO**). Pitch the question at HKDSE (S4–S6).',
  '7. When the message cannot be done as asked (another type of question, say), write the closest question you can and say so in "summary".',
  '8. "brief", when present, is what the teacher set for this question; the message wins where the two differ. "keyPoint": the syllabus key point it tests. "level": "easier" or "harder" than a typical HKDSE question, or "same". "form" (mc): "plain" has no statements, "combination" has two to four. "marks" (long): the total, exactly; "parts": how many parts. Either may be a range such as "2–3": the size of the long questions the teacher picked, to stay within (it wins over rule 5). "references" are questions the teacher picked, each with its "kind": "mc" (stem, options and key) or "lq" (a long question with its parts, marks and marking scheme). One of this question\'s own kind shows the idea to test and the style and shape to follow; one of the other kind (an MC for a long question, a long question for an MC) shows the idea, the context and the data to test, while this question keeps its own kind and shape. Never copy their scenario, names, numbers or sentences. When "message" is empty, write the question from "brief" (a new version when "draft" is present).',
  ...SHARED_RULES.map((rule, i) => `${i + 9}. ${rule}`),
].join('\n');

export const SYSTEM_MODIFY_MC = `${DSE_STYLE_PROFILE}\n\n${MODIFY_RULES}`;
export const SYSTEM_MODIFY_LONG = `${MODIFY_RULES}\n${LONG_STYLE}`;
export const SYSTEM_DRAFT_MC = `${DSE_STYLE_PROFILE}\n\n${DRAFT_RULES}`;
export const SYSTEM_DRAFT_LONG = `${DRAFT_RULES}\n${LONG_STYLE}`;

const BI: JsonSchema = {
  type: 'object',
  properties: { en: { type: 'string' }, zh: { type: 'string' } },
  required: ['en', 'zh'],
  additionalProperties: false,
};

export const MODIFY_SCHEMA: JsonSchema = {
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
    marks: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, marks: { type: 'integer' } },
        required: ['id', 'marks'],
        additionalProperties: false,
      },
    },
    tables: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          ops: {
            type: 'array',
            items: {
              type: 'object',
              properties: { op: { type: 'string', enum: ['addRow', 'removeRow', 'addColumn', 'removeColumn'] }, at: { type: 'integer' }, cells: { type: 'array', items: BI } },
              required: ['op', 'at', 'cells'],
              additionalProperties: false,
            },
          },
        },
        required: ['id', 'ops'],
        additionalProperties: false,
      },
    },
    diagrams: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          ops: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                op: { type: 'string', enum: ['moveCurve', 'shiftCurve', 'setCurve', 'addCurve', 'movePoint', 'remove', 'axisMax', 'setSlice', 'setSeries'] },
                id: { type: 'string' },
                x: { type: 'number' },
                y: { type: 'number' },
                value: { type: 'number' },
                values: { type: 'array', items: { type: 'number' } },
                points: { type: 'array', items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'], additionalProperties: false } },
                label: BI,
              },
              required: ['op', 'id', 'x', 'y', 'value', 'values', 'points', 'label'],
              additionalProperties: false,
            },
          },
        },
        required: ['id', 'ops'],
        additionalProperties: false,
      },
    },
    summary: BI,
  },
  required: ['fields', 'answer', 'marks', 'tables', 'diagrams', 'summary'],
  additionalProperties: false,
};

const POINT: JsonSchema = {
  type: 'object',
  properties: { text: BI, marks: { type: 'integer' } },
  required: ['text', 'marks'],
  additionalProperties: false,
};

const PART: JsonSchema = {
  type: 'object',
  properties: { stem: BI, marks: { type: 'integer' }, answer: BI, points: { type: 'array', items: POINT } },
  required: ['stem', 'marks', 'answer', 'points'],
  additionalProperties: false,
};

export const DRAFT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    stem: BI,
    statements: { type: 'array', items: BI },
    options: { type: 'array', items: BI },
    answer: { type: 'integer' },
    explanation: BI,
    parts: { type: 'array', items: PART },
    summary: BI,
  },
  required: ['stem', 'statements', 'options', 'answer', 'explanation', 'parts', 'summary'],
  additionalProperties: false,
};

const MODIFY_SHAPE_HINT = 'Reply with JSON only: {"fields":[{"id":"stem1","en":"…","zh":"…"}],"answer":"C","marks":[{"id":"m1","marks":3}],"tables":[{"id":"T1","ops":[{"op":"addRow","at":3,"cells":[{"en":"…","zh":"…"}]}]}],"diagrams":[{"id":"G1","ops":[{"op":"moveCurve","id":"c1","x":-0.15,"y":0,"value":0,"values":[],"points":[],"label":{"en":"","zh":""}}]}],"summary":{"en":"…","zh":"…"}}';
const DRAFT_SHAPE_HINT =
  'Reply with JSON only: {"stem":{"en":"…","zh":"…"},"statements":[],"options":[{"en":"…","zh":"…"}],"answer":0,"explanation":{"en":"…","zh":"…"},' +
  '"parts":[{"stem":{"en":"…","zh":"…"},"marks":2,"answer":{"en":"…","zh":"…"},"points":[{"text":{"en":"…","zh":"…"},"marks":1}]}],"summary":{"en":"…","zh":"…"}}';

const history = (ask: ChatAsk) => ask.history.slice(-HISTORY_SENT).map((h) => ({ teacher: h.teacher, you: h.ai }));

/** Table rows of the question, its languages only. */
const tableOf = (q: RewriteQuestion | null, sides: readonly Side[]) => {
  const table: Partial<Record<Side, string[]>> = {};
  for (const side of sides) if (q?.table[side]?.length) table[side] = q.table[side];
  return table;
};

// ---- Modify ----

export function buildModifyPayload(q: RewriteQuestion, ask: ChatAsk, codecs: Codecs, glossary: string[], previous?: ModifyProposal) {
  const marks = marksOf(q.question);
  return {
    task: 'modify',
    message: ask.message.trim(),
    ...(ask.history.length ? { history: history(ask) } : {}),
    question: {
      type: q.question.type === 'mcq' ? 'mc' : 'long',
      languages: q.sides,
      ...(q.answer ? { answer: q.answer } : {}),
      fields: q.fields.map((field) => {
        const entry: Record<string, string> = { id: field.key, role: field.kind === 'key' ? (field.slotKind ?? 'answer') : field.kind, ...(field.label && (field.kind === 'part' || field.kind === 'key') ? { where: field.label } : {}) };
        for (const side of q.sides) {
          if (isRichTextEmpty(field.text[side])) continue;
          const { wire, codec } = encodeRuns(field.text[side]);
          if (!wire.trim()) continue;
          codecs.set(codecKey(field.key, side), codec);
          entry[side] = wire;
        }
        return entry;
      }),
      ...(q.diagrams?.length ? { diagrams: q.diagrams.map(diagramPayload) } : {}),
      ...(q.tables?.length ? { tables: q.tables.map((t) => ({ id: t.key, rows: t.rows, columns: t.columns, merged: t.merged })) } : {}),
      ...(Object.keys(q.table).length ? { table: q.table } : {}),
      ...(marks.length ? { marks: marks.map((m) => ({ id: m.key, of: m.of, where: m.where, marks: m.marks })) } : {}),
    },
    ...(glossary.length ? { glossary } : {}),
    ...(previous && (previous.changes.length || previous.answer || previous.marks.length || previous.tables?.length || previous.diagrams?.length)
      ? {
          draft: {
            texts: previous.changes.map((c) => ({ id: c.key, ...Object.fromEntries(q.sides.map((side) => [side, plain(c.after[side])])) })),
            ...(previous.answer ? { answer: previous.answer.to } : {}),
            ...(previous.diagrams?.length ? { diagrams: previous.diagrams.map((g) => ({ id: g.key, ops: g.ops.map((o) => ({ op: o.op, id: o.id, x: Number.isNaN(o.x) ? 0 : o.x, y: Number.isNaN(o.y) ? 0 : o.y, value: Number.isNaN(o.value) ? 0 : o.value, values: o.values, points: o.points, label: { en: plain(o.label.en), zh: plain(o.label.zh) } })) })) } : {}),
            ...(previous.tables?.length ? { tables: previous.tables.map((t) => ({ id: t.key, ops: t.ops.map((o) => ({ op: o.op, at: o.at, cells: o.cells.map((c) => ({ en: plain(c.en), zh: plain(c.zh) })) })) })) } : {}),
            ...(previous.marks.length ? { marks: previous.marks.map((m) => ({ id: m.key, marks: m.to })) } : {}),
          },
        }
      : {}),
  };
}

export function buildModifyRequest(
  q: RewriteQuestion,
  ask: ChatAsk,
  preset: ProviderPreset,
  signal: AbortSignal,
  opts: { glossary?: Glossary | null; previous?: ModifyProposal } = {},
): { request: CompletionRequest; codecs: Codecs } {
  const codecs: Codecs = new Map();
  const payload = buildModifyPayload(q, ask, codecs, glossaryLines(q, opts.glossary ?? null), opts.previous);
  const thinking = thinkingRoom(preset, 2048);
  const fieldChars = q.fields.reduce((n, f) => n + JSON.stringify(f.text).length / 3, 0);
  return {
    codecs,
    request: {
      system: q.question.type === 'mcq' ? SYSTEM_MODIFY_MC : SYSTEM_MODIFY_LONG,
      turns: [{ role: 'user', content: JSON.stringify(payload) }],
      schema: MODIFY_SCHEMA,
      shapeHint: MODIFY_SHAPE_HINT,
      maxOutputTokens: Math.min(preset.outputCap, 1024 + thinking + Math.ceil(fieldChars * 1.6) + 400),
      // Mentor's relay records usage by feature (CONTRACT §3): a chat edit is a rewrite.
      feature: 'rewrite',
      signal,
    },
  };
}

// ---- Draft ----

/** What the teacher has typed into the question so far, label by label. */
export function notesOf(cq: ChatQuestion): Array<{ where: string } & Partial<Record<Side, string>>> {
  const q = cq.rewrite;
  if (!q) return [];
  return q.fields
    .filter((f) => f.kind !== 'key')
    .map((f) => {
      const entry: { where: string } & Partial<Record<Side, string>> = { where: f.kind === 'option' ? `Option ${f.label}` : f.kind === 'statement' ? `Statement ${f.label}` : f.label };
      for (const side of q.sides) {
        const text = plain(f.text[side]).trim();
        if (text) entry[side] = text;
      }
      return entry;
    })
    .filter((entry) => entry.en || entry.zh);
}

/** The glossary lines for the teacher's words, toward the paper's other language. */
export function draftGlossary(cq: ChatQuestion, ask: ChatAsk, glossary: Glossary | null, denyHints: boolean): string[] {
  if (!glossary) return [];
  const texts = [ask.message, ...ask.history.map((h) => h.teacher), ...notesOf(cq).flatMap((n) => [n.en ?? '', n.zh ?? ''])].filter(Boolean);
  const lines = cq.paperSides.includes('zh') ? glossary.pin(texts, 'toZh', { denyHints }) : glossary.pin(texts, 'toEn', { denyHints });
  return [...new Set(lines.map((pin) => pin.line))].slice(0, 40);
}

const draftShape = (d: ItemDraft) =>
  d.kind === 'mcq'
    ? { stem: d.stem, statements: d.statements, options: d.options, answer: d.answerIndex, explanation: d.explanation }
    : { stem: d.stem, parts: d.parts };

export interface DraftSetting {
  /** "HKDSE Economics Paper 1 (multiple choice)". */
  paper: string;
  /** A long question's usual total here; absent for MC. */
  marks?: { min: number; max: number };
  /** What the teacher set in the ✦ Write tab (u-cq0j); absent = the message alone. */
  brief?: DraftBrief;
}

/** A size as sent: one number, or "2–3". */
const sizeValue = (range: SizeRange | undefined): number | string | undefined => (range ? (exactly(range) ?? rangeText(range)) : undefined);

/** The brief as sent: only what says something (a "same"/"any" choice is left out). */
export function briefPayload(brief: DraftBrief, mc: boolean) {
  return {
    ...(brief.keyPoint ? { keyPoint: brief.keyPoint } : {}),
    ...(brief.level !== 'same' ? { level: brief.level } : {}),
    ...(mc && brief.form !== 'any' ? { form: brief.form } : {}),
    ...(!mc && (brief.marks || brief.size?.marks) ? { marks: brief.marks ?? sizeValue(brief.size?.marks) } : {}),
    ...(!mc && (brief.parts || brief.size?.parts) ? { parts: brief.parts ?? sizeValue(brief.size?.parts) } : {}),
    ...(brief.references.length
      ? { references: brief.references.map((r) => ({ label: r.label, kind: r.kind ?? 'mc', ...(r.marks ? { marks: r.marks } : {}), ...(r.parts ? { parts: r.parts } : {}), ...r.text })) }
      : {}),
  };
}

export function buildDraftPayload(cq: ChatQuestion, ask: ChatAsk, setting: DraftSetting, glossary: string[], previous?: ItemDraft) {
  const notes = notesOf(cq);
  const table = tableOf(cq.rewrite, cq.paperSides);
  const brief = setting.brief ? briefPayload(setting.brief, cq.mc) : undefined;
  return {
    task: 'draft',
    message: ask.message.trim(),
    ...(ask.history.length ? { history: history(ask) } : {}),
    type: cq.mc ? 'mc' : 'long',
    paper: setting.paper,
    languages: cq.paperSides,
    ...(!cq.mc && setting.marks && !setting.brief?.marks && !setting.brief?.size?.marks ? { marks: `${setting.marks.min}–${setting.marks.max}` } : {}),
    ...(notes.length ? { notes } : {}),
    ...(cq.figures ? { figures: cq.figures } : {}),
    ...(Object.keys(table).length ? { table } : {}),
    ...(glossary.length ? { glossary } : {}),
    ...(previous ? { draft: draftShape(previous) } : {}),
    ...(brief && Object.keys(brief).length ? { brief } : {}),
  };
}

export function buildDraftRequest(
  cq: ChatQuestion,
  ask: ChatAsk,
  setting: DraftSetting,
  preset: ProviderPreset,
  signal: AbortSignal,
  opts: { glossary?: Glossary | null; previous?: ItemDraft } = {},
): CompletionRequest {
  const thinking = thinkingRoom(preset, 4096);
  const payload = buildDraftPayload(cq, ask, setting, draftGlossary(cq, ask, opts.glossary ?? null, preset.denyHintsInPrompt), opts.previous);
  return {
    system: cq.mc ? SYSTEM_DRAFT_MC : SYSTEM_DRAFT_LONG,
    turns: [{ role: 'user', content: JSON.stringify(payload) }],
    schema: DRAFT_SCHEMA,
    shapeHint: DRAFT_SHAPE_HINT,
    maxOutputTokens: Math.min(preset.outputCap, 2048 + 2500 * Math.max(1, cq.paperSides.length) + thinking),
    feature: 'rewrite',
    signal,
  };
}

/** The reply's JSON object, or null. */
export function parseObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const str = (x: unknown): string => (typeof x === 'string' ? x : '');
/** A reply's summary, trimmed and capped. */
export function summaryOf(x: unknown): { en: string; zh: string } {
  const o = typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : { en: x };
  return { en: str(o.en).trim().slice(0, 400), zh: str(o.zh).trim().slice(0, 400) };
}
