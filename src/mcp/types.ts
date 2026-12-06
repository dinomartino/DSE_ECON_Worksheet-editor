import type { useWorksheetStore } from '@/store/worksheetStore';

/** The editor's store, as the tools see it. */
export type EditorState = ReturnType<typeof useWorksheetStore.getState>;

/** A change a write tool made, for the editor's notice ("Claude added Q5–Q6 · Undo"). */
export type McpChange =
  | { kind: 'added'; numbers: number[] }
  | { kind: 'edited'; number?: number; place?: string }
  | { kind: 'topics'; number: number }
  | { kind: 'scope' };

/** What a tool reads the editor through. Tests pass their own. */
export interface ToolContext {
  state(): EditorState;
  /** A paper is open in the editor (not the start screen or the question bank). */
  editorOpen(): boolean;
  /** The connected client's name, for the notice ("Claude added Q12"). */
  clientName?: string;
  /** After a write: `committed` is the document it produced (Undo applies while it is on top). */
  onChange?(change: McpChange, committed: EditorState['worksheet']): void;
}

export interface TextContent {
  type: 'text';
  text: string;
}

/** An MCP `tools/call` result. */
export interface ToolResult {
  content: TextContent[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

/** JSON Schema, as MCP sends it. */
export type JsonSchema = Record<string, unknown>;

export interface McpTool {
  name: string;
  title: string;
  /** For the AI, in English: what it does, when to call it, what comes back. */
  description: string;
  inputSchema: JsonSchema;
  annotations: { readOnlyHint: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
  /** Needs a paper open in the editor (every tool so far). */
  needsPaper: boolean;
  run(args: Record<string, unknown>, ctx: ToolContext): ToolResult | Promise<ToolResult>;
}

/** The part of a tool a client sees in `tools/list`. */
export function toolDefinition(tool: McpTool) {
  return { name: tool.name, title: tool.title, description: tool.description, inputSchema: tool.inputSchema, annotations: tool.annotations };
}
