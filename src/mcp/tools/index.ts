import type { McpTool } from '../types';
import { checkQuestions } from './checkQuestions';
import { coverageInputs, saveCoverage } from './coverage';
import { getPaper } from './getPaper';
import { getQuestion } from './getQuestion';
import { getStyleGuide } from './getStyleGuide';
import { listTopics } from './listTopics';
import { addQuestions } from './addQuestions';
import { editText } from './editText';
import { setTopicScope } from './setTopicScope';
import { setTopics } from './setTopics';
import { searchBank } from './searchBank';
import { createWorksheet, listWorksheets, openWorksheet } from './library';
import { addDiagrams, diagramInputs } from './diagrams';
import { RECREATE_AVAILABLE } from '@/diagramRecreate/available';

/** Every tool the teacher's AI app sees, in the order `tools/list` gives them. */
export const MCP_TOOLS: readonly McpTool[] = [
  listWorksheets,
  openWorksheet,
  createWorksheet,
  getPaper,
  getQuestion,
  listTopics,
  getStyleGuide,
  checkQuestions,
  coverageInputs,
  // ✦ Make diagrams (k-0764 step 4): develop builds only, as the button (`RECREATE_AVAILABLE`).
  ...(RECREATE_AVAILABLE ? [diagramInputs] : []),
  searchBank,
  addQuestions,
  editText,
  setTopics,
  setTopicScope,
  saveCoverage,
  ...(RECREATE_AVAILABLE ? [addDiagrams] : []),
];
