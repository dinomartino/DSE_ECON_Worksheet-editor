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

/**
 * Close every connection and forget the token. `switchOff`: the teacher turned the switch off,
 * so an AI app may no longer start Econ Studio when it is closed.
 */
export async function mcpStop(switchOff = false): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('mcp_stop', { switchOff });
}

/**
 * The Settings switch as kept on disk by the app (`mcp_switch`): the record that survives a quit
 * and that every copy of the app shares, unlike the webview's localStorage (u-fs32).
 */
export async function mcpSwitch(): Promise<boolean> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<boolean>('mcp_switch');
}

async function on<T>(event: string, handler: (payload: T) => void): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  const unlisten = await listen<T>(event, ({ payload }) => handler(payload));
  return () => unlistenSafely(unlisten);
}

export const onMcpCall = (handler: (call: McpCall) => void) => on<McpCall>(MCP_CALL_EVENT, handler);
export const onMcpClients = (handler: (clients: McpClient[]) => void) => on<McpClient[]>(MCP_CLIENTS_EVENT, handler);

/** One-click Connect (`src-tauri/src/mcp/connect.rs`): ids Rust accepts. Claude Code is copy-command only. */
export type OneClickClient = 'claudeDesktop' | 'antigravity' | 'codex';

export type McpClientState =
  | { state: 'notInstalled' }
  | { state: 'absent' }
  | { state: 'connected' }
  | { state: 'other'; command: string | null; exists: boolean }
  | { state: 'unreadable'; reason: string };

export type McpClientStatus = McpClientState & {
  client: OneClickClient;
  /** The app's config file on this computer. */
  file: string;
};

/** Why Rust left the file alone (rejects with this object). */
export type McpConnectRefusal =
  | { code: 'notInstalled' }
  | { code: 'unreadable'; reason: string }
  | { code: 'appLocation' }
  | { code: 'io'; message: string };

export async function mcpClients(): Promise<McpClientStatus[]> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<McpClientStatus[]>('mcp_clients');
}

/** Write our entry into the app's config file (the old file kept as `<file>.econ-studio.bak`). */
export async function mcpConnect(client: OneClickClient): Promise<McpClientStatus> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<McpClientStatus>('mcp_connect', { client });
}

export async function mcpDisconnect(client: OneClickClient): Promise<McpClientStatus> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<McpClientStatus>('mcp_disconnect', { client });
}
