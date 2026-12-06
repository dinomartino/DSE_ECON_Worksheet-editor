import type { McpTool } from '../types';
import { getPaper } from './getPaper';

/** Every tool the teacher's AI app sees, in the order `tools/list` gives them. */
export const MCP_TOOLS: readonly McpTool[] = [getPaper];
