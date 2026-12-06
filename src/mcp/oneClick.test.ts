import { describe, expect, it } from 'vitest';
import type { McpClientStatus, OneClickClient } from '@/platform/mcp';
import { refusalOf, repairMoved, rowOf } from './oneClick';

const at = (client: OneClickClient, state: Partial<McpClientStatus> & Pick<McpClientStatus, 'state'>) =>
  ({ client, file: `/cfg/${client}`, ...state }) as McpClientStatus;

describe('one-click rows', () => {
  it('offers the one action that fits each state', () => {
    expect(rowOf(undefined)).toEqual({ text: 'notInstalled', action: 'none', canDisconnect: false });
    expect(rowOf(at('codex', { state: 'notInstalled' })).action).toBe('none');
    expect(rowOf(at('codex', { state: 'absent' })).action).toBe('connect');
    expect(rowOf(at('codex', { state: 'connected' })).action).toBe('disconnect');
    expect(rowOf(at('codex', { state: 'other', command: '/x', exists: true }))).toEqual({
      text: 'other',
      action: 'update',
      canDisconnect: true,
    });
    expect(rowOf(at('codex', { state: 'other', command: null, exists: false })).text).toBe('otherGone');
    // A file that does not parse is never offered a write.
    expect(rowOf(at('codex', { state: 'unreadable', reason: 'x' })).action).toBe('none');
  });

  it('reads the Rust refusal, and anything else as an I/O failure', () => {
    expect(refusalOf({ code: 'appLocation' })).toEqual({ code: 'appLocation' });
    expect(refusalOf({ code: 'unreadable', reason: 'line 2' })).toEqual({ code: 'unreadable', reason: 'line 2' });
    expect(refusalOf({ code: 'io', message: 'denied' })).toEqual({ code: 'io', message: 'denied' });
    expect(refusalOf('Command mcp_connect not allowed')).toEqual({ code: 'io', message: 'Command mcp_connect not allowed' });
    expect(refusalOf(new Error('boom'))).toEqual({ code: 'io', message: 'boom' });
  });
});

describe('repairMoved', () => {
  it('re-points only entries whose app path is gone', async () => {
    const calls: OneClickClient[] = [];
    const fixed = await repairMoved(
      [
        at('claudeDesktop', { state: 'other', command: '/gone', exists: false }),
        at('antigravity', { state: 'other', command: '/Applications/Other copy', exists: true }),
        at('codex', { state: 'connected' }),
      ],
      async (client) => {
        calls.push(client);
        return at(client, { state: 'connected' });
      },
    );
    expect(calls).toEqual(['claudeDesktop']);
    expect(fixed).toEqual(['claudeDesktop']);
  });

  it('a refused write is left for the pane, and reported as not fixed', async () => {
    const fixed = await repairMoved([at('codex', { state: 'other', command: '/gone', exists: false })], async () => {
      throw { code: 'unreadable', reason: 'x' };
    });
    expect(fixed).toEqual([]);
  });
});
