import { fromRuns } from '@/generate/validate';
import { questionMarks } from '@/model/marks';
import { collectTexts } from '@/model/textWalk';
import { questionTopicCodes } from '@/model/topicScope';
import { data, failure } from '../results';
import type { McpTool } from '../types';
import { findQuestion, QUESTION_REF_SCHEMA, questionRefOf } from './find';

const LETTERS = 'ABCDEFGH';

export const getQuestion: McpTool = {
  name: 'get_question',
  title: 'Read one question',
  description:
    'One question of the open paper in full: every text in English and Chinese (stem, statements, options, parts, ' +
    'answers, marking points, table cells, diagram labels), each with its `path` (the address edit tools use), its kind, ' +
    'who reads it (print = students, teacher = answer key only, meta = never printed) and its place ("(b)(ii)", "Option C"). ' +
    'Bold is written **like this**. For an MC question also the correct letter. Name the question by number or id.',
  inputSchema: { type: 'object', properties: QUESTION_REF_SCHEMA, additionalProperties: false },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  needsPaper: true,
  run: (args, ctx) => {
    const { worksheet } = ctx.state();
    const found = findQuestion(worksheet, questionRefOf(args));
    if (found === 'none') return failure('Give the question number or id.', '請提供題號或題目 id。');
    if (found === 'missing') return failure('There is no such question in the open paper. Call get_paper for the list.', '開啟中的試卷沒有這一題。請先用 get_paper 查看題目列表。');
    if (found === 'ambiguous') return failure('More than one question has that number (numbering restarts by section). Use the id from get_paper.', '多於一題使用此題號（各部分重新編號）。請使用 get_paper 提供的 id。');
    const { question, number } = found;
    const texts = collectTexts(worksheet)
      .filter((slot) => slot.questionId === question.id && !slot.unprinted)
      .map((slot) => ({
        path: slot.path,
        kind: slot.kind,
        role: slot.role,
        ...(slot.label ? { place: slot.label } : {}),
        en: fromRuns(slot.text.en),
        zh: fromRuns(slot.text.zh),
      }));
    return data({
      number,
      id: question.id,
      type: question.type,
      marks: questionMarks(question),
      topics: questionTopicCodes(question),
      ...(question.aiMade ? { aiMade: true } : {}),
      ...(question.type === 'mcq' ? { answer: LETTERS[question.answerIndex] ?? null } : {}),
      texts,
    });
  },
};
