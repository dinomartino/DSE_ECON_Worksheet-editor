import { describe, expect, it } from 'vitest';
import type { SyncReport } from './run';
import type { SyncStatus } from './scheduler';
import { syncOnce, type SyncOnceClock } from './syncOnce';

/** One whole sync, waited for: Settings → Storage's Switch from the folder (k-0903, u-g0n1). */

const report = (over: Partial<SyncReport> = {}): SyncReport =>
  ({ status: 'ok', remoteWasEmpty: false, counts: {}, conflicts: [], held: [], errors: [], ...over }) as SyncReport;

function fakeScheduler() {
  let listener: ((s: SyncStatus) => void) | undefined;
  let triggers = 0;
  return {
    trigger: () => void (triggers += 1),
    subscribe: (l: (s: SyncStatus) => void) => {
      listener = l;
      return () => void (listener = undefined);
    },
    emit: (s: SyncStatus) => listener?.(s),
    triggers: () => triggers,
    listening: () => listener !== undefined,
  };
}

function fakeClock() {
  let due: (() => void) | undefined;
  const clock: SyncOnceClock = { setTimeout: (run) => (due = run), clearTimeout: () => (due = undefined) };
  return { clock, fire: () => due?.() };
}

describe('syncOnce', () => {
  it('a clean run that started after the call: ok', async () => {
    const s = fakeScheduler();
    const out = syncOnce(s, 1000, fakeClock().clock);
    expect(s.triggers()).toBe(1);
    s.emit({ state: 'running' });
    s.emit({ state: 'idle', lastReport: report() });
    await expect(out).resolves.toEqual({ status: 'ok' });
    expect(s.listening()).toBe(false);
  });

  it('a run already in flight does not count: it waits for the next one', async () => {
    const s = fakeScheduler();
    const out = syncOnce(s, 1000, fakeClock().clock);
    // The earlier run ends (its start was before the call), then the triggered one fails.
    s.emit({ state: 'idle', lastReport: report() });
    s.emit({ state: 'running' });
    s.emit({ state: 'unavailable', reason: 'root-missing' });
    await expect(out).resolves.toEqual({ status: 'failed', reason: 'root-missing' });
  });

  it('a run with a paper it could not copy is failed, not ok', async () => {
    const s = fakeScheduler();
    const out = syncOnce(s, 1000, fakeClock().clock);
    s.emit({ state: 'running' });
    s.emit({ state: 'idle', lastReport: report({ errors: [{ key: 'a.json', message: 'EIO' }] }) });
    await expect(out).resolves.toEqual({ status: 'failed', reason: 'io' });
  });

  it('a run cut short waits for the run after it', async () => {
    const s = fakeScheduler();
    const out = syncOnce(s, 1000, fakeClock().clock);
    s.emit({ state: 'running' });
    s.emit({ state: 'idle', lastReport: report({ interrupted: true }) });
    s.emit({ state: 'running' });
    s.emit({ state: 'idle', lastReport: report() });
    await expect(out).resolves.toEqual({ status: 'ok' });
  });

  it('no run in time, the scheduler stopping, or no scheduler: failed', async () => {
    const a = fakeScheduler();
    const t = fakeClock();
    const late = syncOnce(a, 1000, t.clock);
    t.fire();
    await expect(late).resolves.toEqual({ status: 'failed', reason: 'timeout' });
    expect(a.listening()).toBe(false);
    const b = fakeScheduler();
    const stopped = syncOnce(b, 1000, fakeClock().clock);
    b.emit({ state: 'stopped' });
    await expect(stopped).resolves.toEqual({ status: 'failed' });
    await expect(syncOnce(undefined)).resolves.toEqual({ status: 'failed', reason: 'no-location' });
  });
});
