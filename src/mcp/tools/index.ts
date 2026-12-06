import type { McpTool } from '../types';
import { checkQuestions } from './checkQuestions';
import { getPaper } from './getPaper';
import { getQuestion } from './getQuestion';
import { getStyleGuide } from './getStyleGuide';
import { listTopics } from './listTopics';

/** Every tool the teacher's AI app sees, in the order `tools/list` gives them. */
export const MCP_TOOLS: readonly McpTool[] = [getPaper, getQuestion, listTopics, getStyleGuide, checkQuestions];
