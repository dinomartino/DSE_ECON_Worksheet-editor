import { normalizeTopicScope, topicScopeOf, withTopicScope } from '@/model/topicScope';
import { data, failure } from '../results';
import type { McpTool } from '../types';
import { changed, refusal, UNDO_NOTE, unknownTopicCodes } from './write';

export const setTopicScope: McpTool = {
  name: 'set_topic_scope',
  title: 'Set the paper\'s topic scope',
  description:
    'Sets which syllabus topics the open paper covers (codes from list_topics: a whole topic "C" or key points ' +
    '"C.ped"), in one step the teacher can undo. The coverage report measures the paper against it. ' +
    'Give at least one code; an empty list is refused. Give `all: true` to go back to every topic.',
  inputSchema: {
    type: 'object',
    properties: { topics: { type: 'array', items: { type: 'string' } }, all: { type: 'boolean' } },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  needsPaper: true,
  run: (args, ctx) => {
    const state = ctx.state();
    const refused = refusal(state);
    if (refused) return refused;
    let scope: string[] | undefined;
    if (args.all === true) scope = undefined;
    else {
      const given = Array.isArray(args.topics) ? args.topics.filter((t): t is string => typeof t === 'string') : [];
      // An empty list is no topics, never all of them (k-0766): the teacher's scope stays.
      if (!given.length) return failure('Give at least one topic code, or all: true. An empty list does not clear the scope.', '請提供至少一個課題代號，或 all: true。空白清單不會清除課題範圍。');
      const unknown = unknownTopicCodes(given);
      if (unknown.length) return failure(`Not topic codes: ${unknown.join(', ')}. Use list_topics.`, `不是課題代號：${unknown.join('、')}。請使用 list_topics。`);
      scope = normalizeTopicScope(given);
    }
    const before = state.worksheet;
    state.commit((draft) => withTopicScope(draft, scope));
    const committed = ctx.state().worksheet;
    if (committed !== before) changed(ctx, { kind: 'scope' }, committed);
    return data({ topicScope: topicScopeOf(committed) ?? 'all topics', changed: committed !== before, note: UNDO_NOTE });
  },
};
