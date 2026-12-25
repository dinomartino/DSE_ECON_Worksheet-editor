import type { BankRow } from '@/library/types';
import type { LanguageMode, SavedCoverageReport, Worksheet } from '@/model/types';
import type { FolderState, WorksheetSummary } from '@/storage';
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
  | { kind: 'coverage'; record: SavedCoverageReport; hit: number; of: number }
  /** Diagrams the AI app drew for one question (add_diagrams), in one ⌘Z step. */
  | { kind: 'diagrams'; number: number; count: number }
  /** The AI app opened a saved paper (no Undo: the paper left is saved and still on the home page). */
  | { kind: 'opened'; title: string }
  /** The AI app made a new paper (and the blank partner of its set) and opened it. */
  | { kind: 'created'; title: string };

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

/**
 * The home page's documents, as the AI app sees them (`src/mcp/tools/library.ts`): the same
 * list, folders, open and create the teacher's own clicks use, so an AI-opened paper is opened
 * the normal way (the one left is saved first; edits after it are ⌘Z steps with notices).
 * `src/app/EditorHost.tsx` supplies it; tests pass a fake.
 */
export interface LibraryAccess {
  list(): Promise<{ rows: readonly WorksheetSummary[]; folders: FolderState }>;
  /**
   * Open a saved paper in the editor. `missing`: nothing is stored under that id. `unreadable`:
   * something is, but it would not read; it is left as it is.
   */
  open(id: string): Promise<'opened' | 'missing' | 'unreadable'>;
  /**
   * Save and open a new paper; `partner` (a mock set's blank other paper) is saved first, so
   * the set strip lists it. Both are filed in `folderId` when that folder exists.
   */
  create(paper: Worksheet, options: { partner?: Worksheet; folderId?: string; language?: LanguageMode }): Promise<void>;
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
  library?: LibraryAccess;
}

export interface TextContent {
  type: 'text';
  text: string;
}

/** A picture in a result (MCP `image` content), for apps that pass pictures to the model. */
export interface ImageContent {
  type: 'image';
  /** Base64, no `data:` prefix. */
  data: string;
  mimeType: string;
}

/** An MCP `tools/call` result. */
export interface ToolResult {
  content: TextContent[];
  /** Pictures, sent after the text, each after its label ("Picture 2"): `server.ts:wire` appends them to `content`. */
  images?: Array<{ label: string; image: ImageContent }>;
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
  /**
   * Needs a paper open in the editor. Such a tool also takes an optional `worksheet_id`
   * (added to its schema by `server.ts`): that paper is opened first when another, or none, is.
   */
  needsPaper: boolean;
  run(args: Record<string, unknown>, ctx: ToolContext): ToolResult | Promise<ToolResult>;
}

/** The part of a tool a client sees in `tools/list`. */
export function toolDefinition(tool: McpTool) {
  return { name: tool.name, title: tool.title, description: tool.description, inputSchema: tool.inputSchema, annotations: tool.annotations };
}
