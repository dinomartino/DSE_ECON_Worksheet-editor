import { setQuestionTopics } from '@/components/editor/topicSync';
import { isTopicCode, topicOf } from '@/model/topics';
import { questionTopicCodes } from '@/model/topicScope';
import { data, failure } from '../results';
import type { McpTool } from '../types';
import { findQuestion, QUESTION_REF_SCHEMA, questionRefOf } from './find';
import { changed, refusal, UNDO_NOTE } from './write';

export const setTopics: McpTool = {
  name: 'set_topics',
  title: 'Tag a question with topics',
  description:
    'Sets the syllabus topic codes of one question (codes from list_topics, e.g. "C" or "C.ped"), in one step the ' +
    'teacher can undo. mode "replace" (default) sets exactly these, "add" adds them, "remove" takes them off. ' +
    'Free-text tags the teacher wrote are kept. The coverage check counts these.',
  inputSchema: {
    type: 'object',
    properties: {
      ...QUESTION_REF_SCHEMA,
      topics: { type: 'array', items: { type: 'string' } },
      mode: { type: 'string', enum: ['replace', 'add', 'remove'] },
    },
    required: ['topics'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  needsPaper: true,
  run: async (args, ctx) => {
    const state = ctx.state();
    const refused = refusal(state);
    if (refused) return refused;
    const found = findQuestion(state.worksheet, questionRefOf(args));
    if (typeof found === 'string') return failure('Name one question of the open paper by number or id.', '請以題號或 id 指明開啟中試卷的一題。');
    const given = Array.isArray(args.topics) ? args.topics.filter((t): t is string => typeof t === 'string') : [];
    const unknown = given.filter((t) => !topicOf(t));
    if (unknown.length) return failure(`Not topic codes: ${unknown.join(', ')}. Use list_topics.`, `不是課題代號：${unknown.join('、')}。請使用 list_topics。`);
    const mode = args.mode === 'add' || args.mode === 'remove' ? args.mode : 'replace';
    const before = questionTopicCodes(found.question);
    const free = (found.question.tags ?? []).filter((t) => !isTopicCode(t));
    const codes = mode === 'replace' ? given : mode === 'add' ? [...new Set([...before, ...given])] : before.filter((c) => !given.includes(c));
    const startedWith = ctx.state().worksheet;
    // The teacher's free and system tags ride along unchanged; only the codes are this call's.
    const written = setQuestionTopics(found.question.id, [...new Set(codes), ...free]);
    // The open paper is changed at once; its other copies are written after. Read now, so the
    // notice's Undo is of this change and not of what the teacher typed meanwhile.
    const committed = ctx.state().worksheet;
    await written;
    const now = committed.questions.find((q) => q.id === found.question.id);
    const after = now ? questionTopicCodes(now) : [];
    if (committed !== startedWith) changed(ctx, { kind: 'topics', number: found.number }, committed);
    return data({ number: found.number, topics: after, changed: committed !== startedWith, note: UNDO_NOTE });
  },
};
