import { afterEach, describe, expect, it, vi } from 'vitest';
import type { McpCall, McpClient } from '@/platform/mcp';
import { startMcpHost, type McpPlatform } from './host';
import { OFF, useMcpStatus } from './status';
import { openInStore, samplePaper } from './testKit';

const flush = () => new Promise((r) => setTimeout(r, 0));

function fakeSwitch(initial: boolean) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    enabled: () => value,
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    set(next: boolean) {
      value = next;
      listeners.forEach((l) => l());
    },
  };
}

function fakePlatform(opts: { startError?: string; saved?: () => Promise<boolean> } = {}) {
  let onCall: ((c: McpCall) => void) | undefined;
  let onClients: ((c: McpClient[]) => void) | undefined;
  const replies: Array<{ conn: number; message: unknown }> = [];
  const platform: McpPlatform & { calls: string[]; switchOffs: boolean[] } = {
    calls: [],
    switchOffs: [],
    start: vi.fn(async (tools: string) => {
      platform.calls.push('start');
      JSON.parse(tools);
      if (opts.startError) throw new Error(opts.startError);
      return { binary: '/app/econ-worksheet', clients: [] };
    }),
    stop: vi.fn(async (switchOff: boolean) => {
      platform.calls.push('stop');
      platform.switchOffs.push(switchOff);
    }),
    reply: vi.fn(async (conn: number, message: string) => (replies.push({ conn, message: JSON.parse(message) }), true)),
    onCall: async (h) => ((onCall = h), () => (onCall = undefined)),
    onClients: async (h) => ((onClients = h), () => (onClients = undefined)),
    ...(opts.saved ? { saved: opts.saved } : {}),
  };
  return { platform, replies, call: (c: McpCall) => onCall?.(c), clients: (c: McpClient[]) => onClients?.(c), listening: () => !!onCall };
}

const context = () => {
  const ctx = openInStore(samplePaper());
  return { state: ctx.state, editorOpen: ctx.editorOpen };
};

afterEach(() => useMcpStatus.setState(OFF, true));

describe('MCP host', () => {
  it('does nothing while the switch is off', async () => {
    const fake = fakePlatform();
    const stop = startMcpHost({ platform: fake.platform, enabled: fakeSwitch(false), context: context() });
    await flush();
    expect(fake.platform.start).not.toHaveBeenCalled();
    expect(fake.listening()).toBe(false);
    stop();
  });

  it('starts with the tool list, answers calls, shows clients, and stops when switched off', async () => {
    const fake = fakePlatform();
    const sw = fakeSwitch(true);
    const stop = startMcpHost({ platform: fake.platform, enabled: sw, context: context() });
    await flush();
    const tools = JSON.parse(vi.mocked(fake.platform.start).mock.calls[0]![0]);
    expect(tools.map((t: { name: string }) => t.name)).toContain('get_paper');
    expect(useMcpStatus.getState()).toMatchObject({ running: true, binary: '/app/econ-worksheet' });

    fake.clients([{ conn: 1, name: 'claude-ai', version: '1' }]);
    expect(useMcpStatus.getState().clients).toHaveLength(1);
    fake.call({ conn: 1, message: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'get_paper' } }) });
    fake.call({ conn: 1, message: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled' }) });
    await flush();
    await flush();
    expect(fake.replies).toHaveLength(1);
    expect(fake.replies[0]).toMatchObject({ conn: 1, message: { id: 9 } });

    sw.set(false);
    await flush();
    expect(fake.platform.calls).toEqual(['start', 'stop']);
    expect(fake.listening()).toBe(false);
    expect(useMcpStatus.getState()).toEqual(OFF);
    stop();
  });

  it('says once when an AI app connects', async () => {
    const fake = fakePlatform();
    const said: string[] = [];
    const stop = startMcpHost({ platform: fake.platform, enabled: fakeSwitch(true), context: context(), onConnected: (l) => said.push(l) });
    await flush();
    fake.clients([{ conn: 1, name: 'claude-ai', version: '1' }]);
    fake.clients([{ conn: 1, name: 'claude-ai', version: '1' }, { conn: 2, name: 'codex-mcp-client', version: '1' }]);
    fake.clients([{ conn: 2, name: 'codex-mcp-client', version: '1' }]);
    expect(said).toEqual(['Claude', 'Codex']);
    stop();
  });

  it('tells the editor which app made a change', async () => {
    const fake = fakePlatform();
    const seen: string[] = [];
    const base = context();
    const stop = startMcpHost({
      platform: fake.platform,
      enabled: fakeSwitch(true),
      context: { ...base, onChange: (change, _committed, client) => seen.push(`${client}:${change.kind}`) },
    });
    await flush();
    fake.clients([{ conn: 4, name: 'codex-mcp-client', version: '1' }]);
    fake.call({
      conn: 4,
      message: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'set_topic_scope', arguments: { topics: ['C'] } } }),
    });
    for (let i = 0; i < 5; i++) await flush();
    expect(seen).toEqual(['Codex:scope']);
    stop();
  });

  it('answers calls one at a time, in order', async () => {
    const fake = fakePlatform();
    const stop = startMcpHost({ platform: fake.platform, enabled: fakeSwitch(true), context: context() });
    await flush();
    for (let id = 1; id <= 5; id++) {
      fake.call({ conn: 2, message: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'get_paper' } }) });
    }
    for (let i = 0; i < 10; i++) await flush();
    expect(fake.replies.map((r) => (r.message as { id: number }).id)).toEqual([1, 2, 3, 4, 5]);
    stop();
  });

  it('a quick on-off-on keeps order: the relay ends up running once', async () => {
    const fake = fakePlatform();
    const sw = fakeSwitch(false);
    const stop = startMcpHost({ platform: fake.platform, enabled: sw, context: context() });
    sw.set(true);
    sw.set(false);
    sw.set(true);
    for (let i = 0; i < 10; i++) await flush();
    expect(fake.platform.calls.at(-1)).toBe('start');
    expect(useMcpStatus.getState().running).toBe(true);
    stop();
  });

  it('tells the relay the switch went off (no more starting the app), but not when the window goes away', async () => {
    const fake = fakePlatform();
    const sw = fakeSwitch(true);
    const stop = startMcpHost({ platform: fake.platform, enabled: sw, context: context() });
    await flush();
    sw.set(false);
    await flush();
    sw.set(true);
    await flush();
    stop();
    await flush();
    expect(fake.platform.calls).toEqual(['start', 'stop', 'start', 'stop']);
    expect(fake.platform.switchOffs).toEqual([true, false]);
  });

  it('stops the relay when the editor host goes away', async () => {
    const fake = fakePlatform();
    const stop = startMcpHost({ platform: fake.platform, enabled: fakeSwitch(true), context: context() });
    await flush();
    stop();
    await flush();
    expect(fake.platform.calls).toEqual(['start', 'stop']);
  });

  it('says another window has it, or that it failed', async () => {
    const other = fakePlatform({ startError: 'already-running' });
    const stopA = startMcpHost({ platform: other.platform, enabled: fakeSwitch(true), context: context() });
    await flush();
    await flush();
    expect(useMcpStatus.getState()).toMatchObject({ running: false, problem: 'otherWindow' });
    stopA();
    await flush();
    const broken = fakePlatform({ startError: 'socket path too long' });
    const stopB = startMcpHost({ platform: broken.platform, enabled: fakeSwitch(true), context: context() });
    await flush();
    await flush();
    expect(useMcpStatus.getState()).toMatchObject({ problem: 'failed', detail: 'socket path too long' });
    stopB();
  });

  // u-fs32: the switch "turned itself off". Its page copy is the webview's localStorage, which
  // WKWebView can lose when the app quits soon after a change (and which a dev window keeps
  // apart from the installed app); the launch marker on disk said on, so the AI app started
  // Econ Studio, which then showed the switch off and refused every call.
  describe('the switch kept on disk (u-fs32)', () => {
    const deferred = () => {
      let resolve!: (on: boolean) => void;
      const promise = new Promise<boolean>((r) => (resolve = r));
      return { promise, resolve };
    };

    it('on disk but lost from the page: comes back on and starts', async () => {
      const fake = fakePlatform({ saved: async () => true });
      const sw = fakeSwitch(false);
      const stop = startMcpHost({ platform: fake.platform, enabled: sw, context: context() });
      await flush();
      await flush();
      expect(sw.enabled()).toBe(true);
      expect(fake.platform.calls).toEqual(['start']);
      expect(useMcpStatus.getState()).toMatchObject({ running: true });
      stop();
    });

    it('off on disk but still on in the page: goes off and never starts', async () => {
      const fake = fakePlatform({ saved: async () => false });
      const sw = fakeSwitch(true);
      const stop = startMcpHost({ platform: fake.platform, enabled: sw, context: context() });
      await flush();
      await flush();
      expect(sw.enabled()).toBe(false);
      expect(fake.platform.calls).toEqual([]);
      stop();
    });

    it('starts nothing before the disk has answered', async () => {
      const disk = deferred();
      const fake = fakePlatform({ saved: () => disk.promise });
      const stop = startMcpHost({ platform: fake.platform, enabled: fakeSwitch(true), context: context() });
      await flush();
      expect(fake.platform.calls).toEqual([]);
      disk.resolve(true);
      await flush();
      await flush();
      expect(fake.platform.calls).toEqual(['start']);
      stop();
    });

    it('a click while the disk is read wins', async () => {
      const disk = deferred();
      const fake = fakePlatform({ saved: () => disk.promise });
      const sw = fakeSwitch(false);
      const stop = startMcpHost({ platform: fake.platform, enabled: sw, context: context() });
      sw.set(true);
      disk.resolve(false);
      await flush();
      await flush();
      expect(sw.enabled()).toBe(true);
      expect(fake.platform.calls).toEqual(['start']);
      stop();
    });

    it('a disk that cannot be read leaves the page copy in charge', async () => {
      const fake = fakePlatform({ saved: async () => Promise.reject(new Error('no command')) });
      const sw = fakeSwitch(true);
      const stop = startMcpHost({ platform: fake.platform, enabled: sw, context: context() });
      await flush();
      await flush();
      expect(sw.enabled()).toBe(true);
      expect(fake.platform.calls).toEqual(['start']);
      stop();
    });

    it('a start that fails leaves the switch on and says why', async () => {
      const fake = fakePlatform({ startError: 'socket path too long', saved: async () => true });
      const sw = fakeSwitch(true);
      const stop = startMcpHost({ platform: fake.platform, enabled: sw, context: context() });
      await flush();
      await flush();
      expect(sw.enabled()).toBe(true);
      expect(useMcpStatus.getState()).toMatchObject({ running: false, problem: 'failed', detail: 'socket path too long' });
      expect(fake.platform.switchOffs).toEqual([]);
      stop();
    });
  });
});
