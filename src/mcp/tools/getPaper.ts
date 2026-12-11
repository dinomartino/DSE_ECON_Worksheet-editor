import { documentShape } from '@/model/documentShape';
import { questionMarks, worksheetMarks } from '@/model/marks';
import { computeNumbering } from '@/model/numbering';
import { plain } from '@/model/text';
import { collectTexts } from '@/model/textWalk';
import { questionTopicCodes, topicScopeOf } from '@/model/topicScope';
import type { Worksheet } from '@/model/types';
import { data } from '../results';
import type { McpTool } from '../types';

/** How much of each question's first words the outline shows. */
export const PREVIEW_CHARS = 120;

const PAPER_KIND: Record<ReturnType<typeof documentShape>, string> = {
  classroom: 'worksheet',
  paper1: 'Paper 1 (multiple choice)',
  lqWorksheet: 'long-question worksheet',
  lqMock: 'Paper 2 (long questions, mock exam)',
};

const clipped = (text: string) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > PREVIEW_CHARS ? `${flat.slice(0, PREVIEW_CHARS - 1)}…` : flat;
};

/** Each question's first printed stem words, both sides. */
function previews(worksheet: Worksheet): Map<string, { en: string; zh: string }> {
  const out = new Map<string, { en: string; zh: string }>();
  for (const slot of collectTexts(worksheet)) {
    if (!slot.questionId || slot.kind !== 'stem' || slot.role !== 'print' || out.has(slot.questionId)) continue;
    const en = clipped(plain(slot.text.en));
    const zh = clipped(plain(slot.text.zh));
    if (en || zh) out.set(slot.questionId, { en, zh });
  }
  return out;
}

/** The open paper at a glance: what it is and its numbered questions. Read-only. */
export function paperOutline(worksheet: Worksheet, extra: { language: string; readOnly: boolean }) {
  const first = previews(worksheet);
  const scope = topicScopeOf(worksheet);
  return {
    id: worksheet.id,
    title: { en: plain(worksheet.title.en), zh: plain(worksheet.title.zh) },
    kind: PAPER_KIND[documentShape(worksheet)],
    language: extra.language,
    readOnly: extra.readOnly,
    totalMarks: worksheetMarks(worksheet),
    topicScope: scope ?? 'all topics',
    questions: computeNumbering(worksheet).questions.map(({ question, number }) => ({
      number,
      id: question.id,
      type: question.type,
      marks: questionMarks(question),
      topics: questionTopicCodes(question),
      ...(question.aiMade ? { aiMade: true } : {}),
      start: first.get(question.id) ?? { en: '', zh: '' },
    })),
  };
}

export const getPaper: McpTool = {
  name: 'get_paper',
  title: 'Read the open paper',
  description:
    'Outline of the paper open in Econ Studio: title, kind (Paper 1 MC, Paper 2 long questions, worksheet), ' +
    'language (en, zh or bilingual), total marks, topic scope (HKDSE Economics syllabus topic codes) and every ' +
    'question in order with its number, id, type (mcq or structured), marks, topic codes, whether AI made it, ' +
    `and its first ${PREVIEW_CHARS} characters in English and Chinese. Call this first.`,
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  needsPaper: true,
  run: (_args, ctx) => {
    const state = ctx.state();
    return data(paperOutline(state.worksheet, { language: state.mode.language, readOnly: state.readOnly }));
  },
};
