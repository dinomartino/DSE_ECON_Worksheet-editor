import type { ToolResult } from './types';

/**
 * Tool replies. Data goes back as JSON text (every client reads text) and as
 * `structuredContent`. Errors the AI may pass on to the teacher carry English and 中文,
 * the way the `--mcp` bridge's own errors do (`src-tauri/src/mcp/bridge.rs`).
 */
export function data(value: Record<string, unknown>): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], structuredContent: value };
}

export function failure(en: string, zh: string): ToolResult {
  return { content: [{ type: 'text', text: `${en} / ${zh}` }], isError: true };
}

export const NO_PAPER = failure(
  'No paper is open in Econ Studio. Call list_worksheets to find one, then open_worksheet (or pass its id as ' +
    'worksheet_id to this tool), or create_worksheet to make a new one. The teacher does not need to open it.',
  'Econ Studio 未開啟任何試卷。請用 list_worksheets 找出試卷，再用 open_worksheet 開啟（或把其 id 作為 worksheet_id ' +
    '傳給這個工具），或用 create_worksheet 建立新試卷。老師不必自行開啟。',
);
