import type { McpCall, McpClient, McpStarted } from '@/platform/mcp';
import { clientLabel } from './clientNames';
import { handleMcpMessage, toolList } from './server';
import { OFF, useMcpStatus } from './status';
import type { Worksheet } from '@/model/types';
import type { McpChange, ToolContext } from './types';

/**
 * Runs the page half while the Settings switch is on (k-0759): starts the relay with the
 * tool list, answers each `mcp-call` through `server.ts`, keeps `useMcpStatus` current, and
 * stops the relay (closing every connection, dropping the token) when the switch goes off
 * or the editor host unmounts. Calls run one at a time, in the order they came, so two
 * writes never interleave.
 */

export interface McpPlatform {
  start(tools: string): Promise<McpStarted>;
  reply(conn: number, message: string): Promise<boolean>;
  /**
   * `switchOff`: the teacher turned the switch off, so the AI app may no longer start Econ
   * Studio either (`src-tauri/src/mcp/presence.rs`). The window going away keeps that.
   */
  stop(switchOff: boolean): Promise<void>;
  onCall(handler: (call: McpCall) => void): Promise<() => void>;
  onClients(handler: (clients: McpClient[]) => void): Promise<() => void>;
  /**
   * The switch as the app last kept it on disk (`mcp_switch`), written by `start` and by a
   * switch-off `stop`. Read once before anything starts: it wins over `McpSwitch`, whose copy
   * (the webview's localStorage) can lose a change made just before the app quit, and is a
   * separate copy in a dev window (u-fs32).
   */
  saved?(): Promise<boolean>;
}

export interface McpSwitch {
  enabled(): boolean;
  subscribe(listener: () => void): () => void;
  /** Bring the page's copy in line with the one on disk (`McpPlatform.saved`). */
  set?(on: boolean): void;
}

export interface McpHostDeps {
  platform: McpPlatform;
  enabled: McpSwitch;
  /** `onChange` also gets the label of the app that made the change (the host knows which). */
  context: Omit<ToolContext, 'clientName' | 'onChange'> & {
    onChange?(change: McpChange, committed: Worksheet, client: string): void;
  };
  /** An AI app just connected (its label): the editor says so, with Disconnect. */
  onConnected?: (label: string) => void;
}

export function startMcpHost({ platform, enabled, context, onConnected }: McpHostDeps): () => void {
  let on = false;
  let disposed = false;
  let unlisten: Array<() => void> = [];
  let queue: Promise<unknown> = Promise.resolve();
  /** Starts and stops run in order, so a stop can never land before the start it undoes. */
  let lifecycle: Promise<unknown> = Promise.resolve();
  /** Bumped on every change of the switch: a start that resolves after a stop is undone. */
  let generation = 0;

  const names = new Map<number, string>();
  const setStatus = (patch: Partial<ReturnType<typeof useMcpStatus.getState>>) => useMcpStatus.setState(patch);

  const answer = (call: McpCall) => {
    queue = queue
      .then(async () => {
        const client = names.get(call.conn) ?? clientLabel('');
        const { onChange, ...rest } = context;
        const ctx: ToolContext = {
          ...rest,
          clientName: client,
          ...(onChange ? { onChange: (change: McpChange, committed: Worksheet) => onChange(change, committed, client) } : {}),
        };
        const line = await handleMcpMessage(call.message, ctx);
        if (line !== null) await platform.reply(call.conn, line);
      })
      .catch(() => undefined);
  };

  const clients = (list: McpClient[]) => {
    const fresh = list.filter((c) => !names.has(c.conn)).map((c) => clientLabel(c.name));
    names.clear();
    for (const c of list) names.set(c.conn, clientLabel(c.name));
    setStatus({ clients: list });
    for (const label of new Set(fresh)) onConnected?.(label);
  };

  const turnOn = async (mine: number) => {
    if (mine !== generation || disposed) return;
    const listeners = await Promise.all([platform.onCall(answer), platform.onClients(clients)]);
    if (mine !== generation || disposed) return listeners.forEach((u) => u());
    unlisten = listeners;
    try {
      const started = await platform.start(JSON.stringify(toolList()));
      if (mine !== generation || disposed) return;
      clients(started.clients);
      setStatus({ running: true, binary: started.binary, problem: undefined, detail: undefined });
    } catch (cause) {
      if (mine !== generation || disposed) return;
      const detail = cause instanceof Error ? cause.message : String(cause);
      setStatus({ ...OFF, problem: detail === 'already-running' ? 'otherWindow' : 'failed', detail });
    }
  };

  const turnOff = async (switchOff: boolean) => {
    unlisten.forEach((u) => u());
    unlisten = [];
    names.clear();
    useMcpStatus.setState(OFF, true);
    await platform.stop(switchOff).catch(() => undefined);
  };

  /** False until the switch on disk has been read: nothing starts or stops before that. */
  let ready = !platform.saved;
  /** The teacher flipped the switch while it was being read: their click wins. */
  let flipped = false;

  const sync = () => {
    if (!ready && !disposed) {
      flipped = true;
      return;
    }
    const want = !disposed && enabled.enabled();
    if (want === on) return;
    on = want;
    const mine = ++generation;
    // Off by the switch, not by the editor host going away (the window closing).
    const switchOff = !disposed;
    lifecycle = lifecycle.then(() => (want ? turnOn(mine) : turnOff(switchOff))).catch(() => undefined);
  };

  const unsubscribe = enabled.subscribe(sync);
  if (platform.saved) {
    const settle = (onDisk?: boolean) => {
      if (disposed) return;
      ready = true;
      if (onDisk !== undefined && !flipped && onDisk !== enabled.enabled()) enabled.set?.(onDisk);
      sync();
    };
    platform.saved().then(settle, () => settle());
  } else {
    sync();
  }
  return () => {
    disposed = true;
    unsubscribe();
    sync();
  };
}
