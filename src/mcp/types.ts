import type { BankRow } from '@/library/types';
import type { SavedCoverageReport } from '@/model/types';
import type { SearchRow, TopicEntry } from '@/pastpapers/pack';
import type { useWorksheetStore } from '@/store/worksheetStore';

/** The editor's store, as the tools see it. */
export type EditorState = ReturnType<typeof useWorksheetStore.getState>;

/** A change a write tool made, for the editor's notice ("Claude added Q5–Q6 · Undo"). */
export type McpChange =
  | { kind: 'added'; numbers: number[] }
  | { kind: 'edited'; number?: number; place?: string }
  | { kind: 'topics'; number: number }
  | { kind: 'scope' }
  /** A coverage check kept with the paper; Undo deletes it again. */
  | { kind: 'coverage'; record: SavedCoverageReport; hit: number; of: number };

/** Keeping and deleting a coverage check (`store/coverageReports.ts`); tests pass a fake. */
export interface CoverageKeeper {
  keep(record: SavedCoverageReport): Promise<boolean>;
}

/** The teacher's own questions and the Past paper bank's search list, as `search_bank` reads them. */
export interface BankAccess {
  mine(): Promise<readonly BankRow[]>;
  /** `undefined`: the Past paper bank could not be opened (offline, never downloaded). */
  past(): Promise<{ rows: readonly SearchRow[]; topics: readonly TopicEntry[] } | undefined>;
}

/** What a tool reads the editor through. Tests pass their own. */
export interface ToolContext {
  state(): EditorState;
  /** A paper is open in the editor (not the start screen or the question bank). */
  editorOpen(): boolean;
  /** The connected client's name, for the notice ("Claude added Q12"). */
  clientName?: string;
  /** After a write: `committed` is the document it produced (Undo applies while it is on top). */
  onChange?(change: McpChange, committed: EditorState['worksheet']): void;
  coverage?: CoverageKeeper;
  bank?: BankAccess;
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
