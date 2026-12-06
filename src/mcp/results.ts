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
  'No paper is open in Econ Studio. Ask the teacher to open one (from the start screen), then try again.',
  'Econ Studio 未開啟任何試卷。請老師從開始畫面開啟一份，然後再試。',
);
