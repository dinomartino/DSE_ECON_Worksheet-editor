import { unlistenSafely } from './index';

/**
 * The local MCP relay's commands (`src-tauri/src/mcp/commands.rs`, k-0759). Thin wrappers:
 * the socket, the token and every check on a connection are in Rust; the tools are in
 * `src/mcp/`. Desktop only: Tauri is reached by `import()` inside each call, never at module
 * load.
 */

export const MCP_CALL_EVENT = 'mcp-call';
export const MCP_CLIENTS_EVENT = 'mcp-clients';

export interface McpClient {
  conn: number;
  /** From the client's `initialize`, e.g. "claude-ai"; may be empty. */
  name: string;
  version: string;
}

export interface McpStarted {
  /** This app's executable, which an AI client's config launches with `--mcp`. */
  binary: string;
  clients: McpClient[];
}

export interface McpCall {
  conn: number;
  message: string;
}

/** Write the tool list and listen; starting again keeps the running relay. */
export async function mcpStart(tools: string): Promise<McpStarted> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<McpStarted>('mcp_start', { tools });
}

export async function mcpReply(conn: number, message: string): Promise<boolean> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<boolean>('mcp_reply', { conn, message });
}

/** Close every connection and forget the token. */
export async function mcpStop(): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('mcp_stop');
}

async function on<T>(event: string, handler: (payload: T) => void): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  const unlisten = await listen<T>(event, ({ payload }) => handler(payload));
  return () => unlistenSafely(unlisten);
}

export const onMcpCall = (handler: (call: McpCall) => void) => on<McpCall>(MCP_CALL_EVENT, handler);
export const onMcpClients = (handler: (clients: McpClient[]) => void) => on<McpClient[]>(MCP_CLIENTS_EVENT, handler);
