import type { McpTool } from '../types';
import { checkQuestions } from './checkQuestions';
import { getPaper } from './getPaper';
import { getQuestion } from './getQuestion';
import { getStyleGuide } from './getStyleGuide';
import { listTopics } from './listTopics';
import { addQuestions } from './addQuestions';
import { editText } from './editText';
import { setTopicScope } from './setTopicScope';
import { setTopics } from './setTopics';

/** Every tool the teacher's AI app sees, in the order `tools/list` gives them. */
export const MCP_TOOLS: readonly McpTool[] = [
  getPaper,
  getQuestion,
  listTopics,
  getStyleGuide,
  checkQuestions,
  addQuestions,
  editText,
  setTopics,
  setTopicScope,
];
