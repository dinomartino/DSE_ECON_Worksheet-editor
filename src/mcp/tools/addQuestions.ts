import { loadGlossary } from '@/glossary/load';
import { fillMcq, fillStructured } from '@/generate/build';
import { recipeFor, sidesFor } from '@/generate/recipe';
import { checkDraft, draftOf } from '@/generate/validate';
import type { ItemDraft } from '@/generate/types';
import { resolveFlow } from '@/model/flow';
import { topicOf } from '@/model/topics';
import type { McqQuestion, Question } from '@/model/types';
import { stemBlocks } from '@/questionStudio/stemTable';
import type { QuestionBuild } from '@/store/worksheetStore';
import { data, failure } from '../results';
import type { McpTool } from '../types';
import { findQuestion } from './find';
import { changed, numberOf, OTHER_PAPER, refusal, UNDO_NOTE } from './write';

const BI = {
  type: 'object',
  properties: { en: { type: 'string' }, zh: { type: 'string' } },
  description: 'The text in English and Chinese (write the languages the paper prints; get_paper says which). **bold** is the only markup.',
};

/** At most this many questions per call: one undo step should stay a step a teacher can judge. */
export const MAX_QUESTIONS = 10;
/** The most text one question may hold, all its fields together: several pages, past any real one. */
export const MAX_QUESTION_CHARS = 30_000;

/** The draft's own number check compares against a pasted source; here there is none. */
const NO_SOURCE_NOTE = /^Number not in the source/;

const letterIndex = (x: unknown): unknown => (typeof x === 'string' && /^[A-Da-d]$/.test(x.trim()) ? 'ABCD'.indexOf(x.trim().toUpperCase()) : x);

export const addQuestions: McpTool = {
  name: 'add_questions',
  title: 'Add questions to the paper',
  description:
    'Adds new questions to the open paper, in one step the teacher can undo. Each is an MC question ' +
    '(stem, 4 options, answer letter, optional combination statements without their "(1)" labels, optional explanation) ' +
    'or a structured question (stem and parts, each with marks, a model answer and optional marking points that total ' +
    'its marks). Optional topic codes from list_topics. A table in an MC stem can be written as rows "a | b | c". ' +
    'They go after question `after` (a number), or after the last question. Each is marked AI-made until the teacher ' +
    `checks it. A question that fails a basic check (empty stem, not 4 options, no answer) is not added; the reply says why. At most ${MAX_QUESTIONS} per call. ` +
    'Read get_style_guide first for MC questions.',
  inputSchema: {
    type: 'object',
    properties: {
      questions: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_QUESTIONS,
        items: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: ['mcq', 'structured'] },
            stem: BI,
            statements: { type: 'array', items: BI, description: 'MC combination statements (2-4), without "(1)" labels.' },
            options: { type: 'array', items: BI, minItems: 4, maxItems: 4, description: 'MC options A-D, without letters.' },
            answer: { type: 'string', enum: ['A', 'B', 'C', 'D'], description: 'MC: the correct option.' },
            explanation: BI,
            parts: {
              type: 'array',
              description: 'Structured: parts (a), (b)… without their letters.',
              items: {
                type: 'object',
                properties: {
                  stem: BI,
                  marks: { type: 'integer', minimum: 1 },
                  answer: BI,
                  points: {
                    type: 'array',
                    items: { type: 'object', properties: { text: BI, marks: { type: 'integer', minimum: 1 } }, required: ['text', 'marks'] },
                  },
                },
                required: ['stem', 'marks'],
              },
            },
            topics: { type: 'array', items: { type: 'string' }, description: 'Topic codes from list_topics, e.g. "C.ped".' },
          },
          required: ['kind', 'stem'],
        },
      },
      after: { type: 'integer', minimum: 1, description: 'Insert after this question number; omit to add after the last question.' },
    },
    required: ['questions'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  needsPaper: true,
  run: async (args, ctx) => {
    const state = ctx.state();
    const refused = refusal(state);
    if (refused) return refused;
    const raw = Array.isArray(args.questions) ? args.questions : [];
    if (!raw.length) return failure('Give at least one question.', '請至少提供一題。');
    if (raw.length > MAX_QUESTIONS) return failure(`At most ${MAX_QUESTIONS} questions per call.`, `每次最多 ${MAX_QUESTIONS} 題。`);

    const { worksheet, mode } = state;
    let afterId: string | undefined;
    if (args.after !== undefined) {
      const found = findQuestion(worksheet, { number: typeof args.after === 'number' ? args.after : Number.NaN });
      if (typeof found === 'string') return failure(`There is no single question ${String(args.after)} to add after.`, `找不到可在其後加入的第 ${String(args.after)} 題。`);
      afterId = found.question.id;
    } else {
      afterId = [...resolveFlow(worksheet)].reverse().find((item) => item.type === 'question')?.question.id;
    }

    const recipe = recipeFor(worksheet);
    const ctxCheck = {
      sides: sidesFor(mode.language),
      source: '',
      sourceSide: sidesFor(mode.language)[0]!,
      recipe: { ...recipe, marks: { min: 1, max: 1000 } },
      glossary: await loadGlossary().catch(() => null),
    };

    const builds: QuestionBuild[] = [];
    const report: Array<{ index: number; added: boolean; fails?: string[]; notes?: string[]; unknownTopics?: string[] }> = [];
    raw.forEach((entry, index) => {
      if (JSON.stringify(entry ?? null).length > MAX_QUESTION_CHARS) {
        return report.push({ index, added: false, fails: [`longer than ${MAX_QUESTION_CHARS} characters`] });
      }
      const item = { ...(entry as Record<string, unknown>) };
      item.answer = letterIndex(item.answer);
      const draft: ItemDraft | null = draftOf(item);
      if (!draft) return report.push({ index, added: false, fails: ['kind must be "mcq" or "structured"'] });
      // Checked on the sides on screen (an empty one fails), but built from both: the toolbar's
      // EN / 中文 is a view, so a side the AI wrote is kept for when the teacher switches.
      const checked = checkDraft(draft, ctxCheck);
      const notes = checked.looks.filter((note) => !NO_SOURCE_NOTE.test(note));
      if (checked.fails.length) return report.push({ index, added: false, fails: checked.fails, ...(notes.length ? { notes } : {}) });
      const kept = checkDraft(draft, { ...ctxCheck, sides: ['en', 'zh'] }).draft;
      const topics = Array.isArray(item.topics) ? item.topics.filter((t): t is string => typeof t === 'string') : [];
      const known = [...new Set(topics.filter((t) => topicOf(t)))];
      const unknown = topics.filter((t) => !topicOf(t));
      const tag = (q: Question): Question => ({ ...q, ...(known.length ? { tags: known } : {}), aiMade: true });
      const d = kept;
      builds.push(
        d.kind === 'mcq'
          ? { typeId: 'mcq', key: `mcp-${index}`, fill: (fresh) => tag({ ...(fillMcq(d)(fresh) as McqQuestion), blocks: stemBlocks(d.stem) }) }
          : { typeId: 'structured', key: `mcp-${index}`, fill: (fresh) => tag(fillStructured(d, recipe, [])(fresh)) },
      );
      report.push({ index, added: true, ...(notes.length ? { notes } : {}), ...(unknown.length ? { unknownTopics: unknown } : {}) });
    });

    if (!builds.length) return { ...data({ added: [], questions: report }), isError: true };
    const result = state.insertQuestionBatch(builds, { worksheetId: worksheet.id, afterId });
    if (!result.ok) return result.refused === 'otherDocument' ? OTHER_PAPER : failure('Econ Studio did not add the questions.', 'Econ Studio 未有加入題目。');
    const numbers = result.questionIds.map((id) => numberOf(result.committed, id)).filter((n): n is number => n !== undefined);
    changed(ctx, { kind: 'added', numbers }, result.committed);
    let next = 0;
    return data({
      added: result.questionIds.map((id, i) => ({ id, number: numbers[i] })),
      questions: report.map((r) => (r.added ? { ...r, id: result.questionIds[next++] } : r)),
      note: UNDO_NOTE,
    });
  },
};
