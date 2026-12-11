import { TOPICS } from '@/model/topics';
import { scopeKeyPoints, topicScopeOf } from '@/model/topicScope';
import { data } from '../results';
import type { McpTool } from '../types';

export const listTopics: McpTool = {
  name: 'list_topics',
  title: 'List syllabus topics',
  description:
    'The HKDSE Economics syllabus topics (A-J compulsory, EL1/EL2 electives) and their key points, each with its code ' +
    '(e.g. "C", "C.ped"), English and Chinese name, and whether it is inside the open paper\'s topic scope. Use these codes ' +
    'when you tag questions or talk about coverage.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  needsPaper: true,
  run: (_args, ctx) => {
    const { worksheet } = ctx.state();
    const scope = topicScopeOf(worksheet);
    const inScope = scopeKeyPoints(scope);
    return data({
      topicScope: scope ?? 'all topics',
      topics: TOPICS.map((topic) => ({
        code: topic.code,
        en: topic.en,
        zh: topic.zh,
        keyPoints: topic.children.map((kp) => ({ code: kp.code, en: kp.en, zh: kp.zh, inScope: inScope ? inScope.has(kp.code) : true })),
      })),
    });
  },
};
