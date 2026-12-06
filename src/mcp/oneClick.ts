import type { McpClientStatus, McpConnectRefusal, OneClickClient } from '@/platform/mcp';

/**
 * One-click Connect (k-0759, u-ql9k): what each AI app's row says and offers, and the
 * quiet repair when Econ Studio has moved. Pure; the pane and the host call it.
 */

export const ONE_CLICK: readonly OneClickClient[] = ['claudeDesktop', 'antigravity', 'codex'];

export type RowText = 'notInstalled' | 'absent' | 'connected' | 'otherGone' | 'other' | 'unreadable';
export type RowAction = 'connect' | 'update' | 'disconnect' | 'none';

export interface Row {
  text: RowText;
  /** The main button. */
  action: RowAction;
  /** Disconnect beside Update when our entry points somewhere else. */
  canDisconnect: boolean;
}

export function rowOf(status: McpClientStatus | undefined): Row {
  switch (status?.state) {
    case undefined:
    case 'notInstalled':
      return { text: 'notInstalled', action: 'none', canDisconnect: false };
    case 'absent':
      return { text: 'absent', action: 'connect', canDisconnect: false };
    case 'connected':
      return { text: 'connected', action: 'disconnect', canDisconnect: false };
    case 'other':
      return { text: status.exists ? 'other' : 'otherGone', action: 'update', canDisconnect: true };
    case 'unreadable':
      return { text: 'unreadable', action: 'none', canDisconnect: false };
  }
}

/** Tauri rejects with the Rust `Refusal` object; anything else is an I/O failure. */
export function refusalOf(error: unknown): McpConnectRefusal {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code: unknown }).code;
    if (code === 'notInstalled' || code === 'appLocation') return { code };
    if (code === 'unreadable') return { code, reason: String((error as { reason?: unknown }).reason ?? '') };
    if (code === 'io') return { code, message: String((error as { message?: unknown }).message ?? '') };
  }
  return { code: 'io', message: error instanceof Error ? error.message : String(error) };
}

/**
 * Entries of ours whose app path is gone (Econ Studio was moved or reinstalled elsewhere):
 * point them at this copy. A path that still exists is another copy and is left for the
 * teacher to choose. Returns the apps that were updated.
 */
export async function repairMoved(
  statuses: readonly McpClientStatus[],
  connect: (client: OneClickClient) => Promise<McpClientStatus>,
): Promise<OneClickClient[]> {
  const fixed: OneClickClient[] = [];
  for (const s of statuses) {
    if (s.state !== 'other' || s.exists) continue;
    try {
      const after = await connect(s.client);
      if (after.state === 'connected') fixed.push(s.client);
    } catch {
      // Left as it was; the pane shows Update.
    }
  }
  return fixed;
}
