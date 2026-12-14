import type { Scheduler, SyncStatus } from './scheduler';

/**
 * One whole sync, waited for (k-0903, u-g0n1): Settings → Storage's Switch syncs the folder once
 * before it stops it, so papers another computer put there reach this computer first. Like Sync
 * now (`trigger`), but it resolves when a run that started after the call has finished.
 *
 * `ok` only for a finished, clean run: every document went through. A run the folder could not
 * be reached for, one that threw, one with a document it could not copy, the scheduler stopping,
 * or no run within `timeoutMs` is `failed`, with the sync's reason when it gave one. A run cut
 * short (an open document asked for the library) does not count: the scheduler runs again after.
 */

export type SyncOnce = { status: 'ok' } | { status: 'failed'; reason?: string };

export interface SyncOnceClock {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const systemClock: SyncOnceClock = {
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function syncOnce(
  scheduler: Pick<Scheduler, 'trigger' | 'subscribe'> | undefined,
  timeoutMs = 60_000,
  clock: SyncOnceClock = systemClock,
): Promise<SyncOnce> {
  if (!scheduler) return Promise.resolve({ status: 'failed', reason: 'no-location' });
  return new Promise((resolve) => {
    // A run already in flight began before the call: only one whose start is seen here counts.
    let started = false;
    let done = false;
    const finish = (result: SyncOnce) => {
      if (done) return;
      done = true;
      unsubscribe();
      clock.clearTimeout(timer);
      resolve(result);
    };
    const unsubscribe = scheduler.subscribe((status: SyncStatus) => {
      if (status.state === 'stopped') return finish({ status: 'failed', reason: status.reason });
      if (status.state === 'running') {
        started = true;
        return;
      }
      if (!started) return;
      if (status.state === 'unavailable') return finish({ status: 'failed', reason: status.reason });
      const report = status.lastReport;
      if (report?.interrupted) {
        started = false;
        return;
      }
      if (!report || report.errors.length > 0) return finish({ status: 'failed', reason: 'io' });
      finish({ status: 'ok' });
    });
    const timer = clock.setTimeout(() => finish({ status: 'failed', reason: 'timeout' }), timeoutMs);
    scheduler.trigger();
  });
}
