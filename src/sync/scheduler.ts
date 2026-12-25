import type { StoreChangeListener } from '@/storage/changes';
import { createLocalGate } from './localGate';
import { runSync, type PurgedIds, type SyncReport } from './run';
import { fetchedTexts } from './snapshot';
import type { BaseStore, CopyNamer, HashCache, SyncSource, SyncStore } from './types';

/**
 * When the engine runs (`docs/design/sync-engine.md` § The scheduler). Source-agnostic: a
 * cloud folder today, a cloud API or an account server later. Every run is a full
 * comparison; triggers only say *when*, so a missed one costs a delay, never data.
 *
 * - Triggers: start; focus or visibility regained; a local save (debounced); the source's
 *   hint (`onHint`) when `changes()` names something this computer did not just write; a
 *   `reset`; a rescan every `rescanMs` while visible (a watcher is only a hint).
 * - One run at a time. Triggers during a run coalesce into exactly one follow-up.
 * - `unavailable` (or a run that throws) backs off, `backoffMs` stepping up; any trigger
 *   still runs at once. Never read as empty: the engine stops the run.
 * - The engine's own store writes (`origin: 'sync'`, and its Trash moves) trigger nothing.
 */

export interface SchedulerClock {
  now(): number;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** Where the app's own events come from; injected so tests drive them. */
export interface SchedulerEnv {
  /** In view now: the periodic rescan runs only then. */
  visible(): boolean;
  /** Focus or visibility regained. Returns the unsubscribe. */
  onShown(listener: () => void): () => void;
  /** The window hidden, or another app in front. Returns the unsubscribe. */
  onLeft?(listener: () => void): () => void;
  /** Every local store change (`onStoreChange`). Returns the unsubscribe. */
  onStoreChange(listener: StoreChangeListener): () => void;
}

/** Runs one sync inside a lock (a web source: Web Locks, so one tab runs at a time). */
export type Exclusive = (work: () => Promise<void>) => Promise<void>;

export interface Timing {
  /** Focus, hints, a follow-up: soon, so a burst of them is one run. */
  soonMs: number;
  /** After the last local save. */
  saveDebounceMs: number;
  /** After the first save not yet synced: later saves never put the run off past this. */
  saveMaxWaitMs: number;
  /** After a save made while the window is hidden or in the background: the teacher may be leaving. */
  leavingMs: number;
  rescanMs: number;
  backoffMs: readonly number[];
  /** How long a write this computer made is remembered for skipping its own echo. */
  ownWriteMs: number;
  /** A hint naming more keys than this runs without checking them one by one. */
  maxEchoKeys: number;
}

export const DEFAULT_TIMING: Timing = {
  soonMs: 250,
  saveDebounceMs: 3000,
  saveMaxWaitMs: 180_000,
  leavingMs: 1000,
  rescanMs: 60_000,
  backoffMs: [5000, 30_000, 120_000],
  ownWriteMs: 30_000,
  maxEchoKeys: 20,
};

export interface SchedulerOptions {
  source: SyncSource & { close?(): void };
  /** The app's store (the change-fed, `forgetOnWrite` singleton). */
  store: SyncStore;
  base: BaseStore & { flush?(): Promise<void> };
  namer: CopyNamer;
  hashCache?: HashCache;
  purged?: PurgedIds;
  isBusy?: (id: string) => boolean;
  env: SchedulerEnv;
  clock?: SchedulerClock;
  exclusive?: Exclusive;
  timing?: Partial<Timing>;
  /** A save is waiting for a run (true), or the run that takes it has started (false). */
  onUnsent?: (unsent: boolean) => void;
  /** Each finished run's report (an `unavailable` one too). */
  onReport?: (report: SyncReport) => void;
}

export interface SyncStatus {
  state: 'stopped' | 'idle' | 'running' | 'unavailable';
  /** With `unavailable`: the source's reason, or 'error' when the run threw. */
  reason?: string;
  /** The last finished run's report. */
  lastReport?: SyncReport;
  /** When the last `ok` run finished. */
  lastSyncedAt?: number;
  /** With `unavailable`: when the next try is due. */
  retryAt?: number;
}

export interface Scheduler {
  start(): void;
  /** A run soon (a "Sync now" button, the console). */
  trigger(): void;
  status(): SyncStatus;
  subscribe(listener: (status: SyncStatus) => void): () => void;
  /**
   * Syncs what was saved and not yet synced, before the app closes; at once when there is nothing.
   * Settles when a run has finished with it, or after `capMs`, whichever is first.
   */
  sendPending(capMs: number): Promise<void>;
  /**
   * Keeps sync from writing this computer's library while `work` reads and writes it, then runs
   * soon. Never waits for the network: a run in flight goes on, waiting only to put what it has
   * fetched in place, and re-reads the document before it does (`localGate.ts`). For opening a paper.
   */
  holdWrites<T>(work: () => Promise<T>): Promise<T>;
  /**
   * No run at all while `work` runs: stops one in flight at its next document (so this waits for
   * the network), holds new ones, then runs once. For Encrypted cloud's own index commits. Several
   * run one after the other: each reads the index and commits on what it read.
   */
  suspend<T>(work: () => Promise<T>): Promise<T>;
  /** Unsubscribes, stops a run in flight at its next document, flushes the base, closes the source. */
  stop(): Promise<void>;
}

/** What a pending timer is for: a debounce moves itself later; a rescan skips while hidden. */
type Due = 'soon' | 'debounce' | 'rescan' | 'retry';

const systemClock: SchedulerClock = {
  now: () => Date.now(),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** One tab at a time, where the browser has Web Locks; for a future web source. */
export function webLock(name = 'econ-studio-sync'): Exclusive | undefined {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks) return undefined;
  return async (work) => {
    await locks.request(name, async () => {
      await work();
    });
  };
}

export function createScheduler(options: SchedulerOptions): Scheduler {
  const timing = { ...DEFAULT_TIMING, ...options.timing };
  const clock = options.clock ?? systemClock;
  const { source, base, env } = options;

  let status: SyncStatus = { state: 'stopped' };
  const listeners = new Set<(status: SyncStatus) => void>();
  const setStatus = (next: SyncStatus) => {
    status = next;
    for (const listener of [...listeners]) {
      try {
        listener(status);
      } catch {
        // A listener's failure is its own.
      }
    }
  };

  let started = false;
  let stopped = false;
  let unsubscribes: (() => void)[] = [];
  /** The one pending timer: the next run, or the next rescan. */
  let timer: unknown;
  let dueAt = Infinity;
  let dueKind: Due = 'soon';
  let inFlight: Promise<void> | undefined;
  let again = false;
  let suspended = 0;
  let suspendedWork: Promise<unknown> = Promise.resolve();
  /** When the first save no run has started since was made. */
  let unsentSince: number | undefined;
  /** A save made while a run was in flight, which it may not have read. */
  let savedInRun = false;
  let away = false;
  const fetched = fetchedTexts();
  const gate = createLocalGate();
  let holds = 0;
  /** A document was written here while held: a run in flight may already have read past it. */
  let changedInHold = false;
  let failures = 0;
  let cursor: string | null = null;
  let checking = false;
  let hintPending = false;

  /** Keys this computer wrote (revision) or removed (null), and when. */
  const ownWrites = new Map<string, { revision: string | null; at: number }>();
  /** Ids the engine is writing locally right now: their change events are its own. */
  const engineWriting = new Map<string, number>();

  const recording: SyncSource = {
    list: () => source.list(),
    read: (key) => source.read(key),
    changes: (from) => source.changes(from),
    async write(key, text, writeOptions) {
      const written = await source.write(key, text, writeOptions);
      if (written.status === 'ok') ownWrites.set(key, { revision: written.revision, at: clock.now() });
      return written;
    },
    async remove(key, removeOptions) {
      const removed = await source.remove(key, removeOptions);
      if (removed.status === 'ok' || removed.status === 'missing') ownWrites.set(key, { revision: null, at: clock.now() });
      return removed;
    },
  };

  const writing = async <T>(id: string, work: () => Promise<T>): Promise<T> => {
    engineWriting.set(id, (engineWriting.get(id) ?? 0) + 1);
    try {
      return await work();
    } finally {
      const left = (engineWriting.get(id) ?? 1) - 1;
      if (left > 0) engineWriting.set(id, left);
      else engineWriting.delete(id);
    }
  };
  const engineStore: SyncStore = {
    list: (listOptions) => options.store.list(listOptions),
    listTrash: (listOptions) => options.store.listTrash(listOptions),
    load: (id) => options.store.load(id),
    loadTrashed: (id) => options.store.loadTrashed(id),
    adopt: (worksheet, expect) => writing(worksheet.id, () => options.store.adopt(worksheet, expect)),
    trash: (id) => writing(id, () => options.store.trash(id)),
    restore: (id) => writing(id, () => options.store.restore(id)),
  };

  function setUnsent(at: number | undefined) {
    const changed = (at === undefined) !== (unsentSince === undefined);
    unsentSince = at;
    if (changed) options.onUnsent?.(at !== undefined);
  }

  function clearTimer() {
    if (timer !== undefined) clock.clearTimeout(timer);
    timer = undefined;
    dueAt = Infinity;
  }

  /** A run at `now + ms`; the earliest pending one wins, except a debounce moves itself later. */
  function schedule(ms: number, kind: Due = 'soon') {
    if (stopped || !started) return;
    let at = clock.now() + ms;
    if (kind === 'debounce') {
      const since = (inFlight && !savedInRun ? undefined : unsentSince) ?? clock.now();
      if (inFlight) savedInRun = true;
      setUnsent(since);
      at = Math.min(at, since + timing.saveMaxWaitMs);
    }
    if (timer !== undefined && at >= dueAt && !(kind === 'debounce' && dueKind === 'debounce')) return;
    clearTimer();
    dueAt = at;
    dueKind = kind;
    timer = clock.setTimeout(() => {
      timer = undefined;
      dueAt = Infinity;
      // Hidden since: the next focus runs it instead.
      if (kind === 'rescan' && !env.visible()) return;
      request();
    }, Math.max(0, at - clock.now()));
  }

  /** Now, or once the run in flight ends. */
  function request() {
    if (stopped || !started) return;
    if (inFlight || suspended > 0) {
      again = true;
      return;
    }
    savedInRun = false;
    // Still unsent until the run ends: closing waits for it (`sendPending`).
    inFlight = runOnce().finally(() => {
      inFlight = undefined;
      if (!savedInRun) setUnsent(undefined);
      afterRun();
    });
  }

  async function runOnce(): Promise<void> {
    setStatus({ ...status, state: 'running', reason: undefined, retryAt: undefined });
    let report: SyncReport | undefined;
    let threw = false;
    const work = async () => {
      // Taken first, so what changes during the run is reported after it.
      const changed = await source.changes(cursor).catch(() => undefined);
      if (changed && changed.status !== 'unavailable') cursor = changed.cursor;
      try {
        report = await runSync({
          store: engineStore,
          source: recording,
          base,
          namer: options.namer,
          ...(options.hashCache ? { hashCache: options.hashCache } : {}),
          fetched,
          ...(options.purged ? { purged: options.purged } : {}),
          ...(options.isBusy ? { isBusy: options.isBusy } : {}),
          localTurn: gate.turn,
          // `suspend` or `stop` waits for one document, not the whole run.
          shouldStop: () => suspended > 0 || stopped,
        });
      } finally {
        await base.flush?.().catch(() => undefined);
      }
    };
    try {
      await (options.exclusive ? options.exclusive(work) : work());
    } catch {
      threw = true;
    }
    if (report) {
      try {
        options.onReport?.(report);
      } catch {
        // The report's reader fails on its own.
      }
    }
    const now = clock.now();
    if (threw || !report || report.status === 'unavailable') {
      failures += 1;
      const wait = timing.backoffMs[Math.min(failures, timing.backoffMs.length) - 1];
      setStatus({
        ...status,
        state: 'unavailable',
        reason: threw || !report ? 'error' : report.reason,
        ...(report ? { lastReport: report } : {}),
        retryAt: now + wait,
      });
      return;
    }
    failures = 0;
    // Cut short: not a finished run, so the last one's time stands; `suspend` runs again after.
    if (report.interrupted) setStatus({ ...status, state: 'idle', lastReport: report });
    else setStatus({ state: 'idle', lastReport: report, lastSyncedAt: now });
  }

  function afterRun() {
    if (stopped) return;
    if (again && suspended === 0) {
      again = false;
      schedule(timing.soonMs);
    } else if (status.state === 'unavailable' && status.retryAt !== undefined) {
      schedule(status.retryAt - clock.now(), 'retry');
    } else if (env.visible()) {
      schedule(timing.rescanMs, 'rescan');
    }
    if (hintPending) {
      hintPending = false;
      void check();
    }
  }

  /** The source hinted: run unless all it names is this computer's own last writes. */
  async function check(): Promise<void> {
    if (stopped || !started) return;
    if (inFlight || checking) {
      hintPending = true;
      return;
    }
    checking = true;
    try {
      const changed = await source.changes(cursor);
      if (changed.status === 'unavailable') return schedule(timing.soonMs);
      cursor = changed.cursor;
      if (changed.status === 'reset') return schedule(timing.soonMs);
      if (changed.keys.length === 0 || (await ownEcho(changed.keys))) return;
      schedule(timing.soonMs);
    } catch {
      schedule(timing.soonMs);
    } finally {
      checking = false;
      if (hintPending && !inFlight) {
        hintPending = false;
        void check();
      }
    }
  }

  /** Every key is one this computer just wrote (or removed), and still holds exactly that. */
  async function ownEcho(keys: string[]): Promise<boolean> {
    const now = clock.now();
    for (const [key, write] of ownWrites) if (now - write.at > timing.ownWriteMs) ownWrites.delete(key);
    if (keys.length > timing.maxEchoKeys) return false;
    for (const key of keys) {
      const mine = ownWrites.get(key);
      if (!mine) return false;
      const read = await source.read(key);
      if (mine.revision === null ? read.status !== 'missing' : read.status !== 'ok' || read.revision !== mine.revision) return false;
    }
    return true;
  }

  const onChange: StoreChangeListener = (change) => {
    if (change.origin === 'sync') return;
    if (change.docId !== undefined && engineWriting.has(change.docId)) return;
    if (holds > 0) changedInHold = true;
    schedule(away ? Math.min(timing.leavingMs, timing.saveDebounceMs) : timing.saveDebounceMs, 'debounce');
  };

  return {
    start() {
      if (started || stopped) return;
      started = true;
      setStatus({ state: 'idle' });
      unsubscribes = [
        env.onStoreChange(onChange),
        env.onShown(() => {
          away = false;
          schedule(timing.soonMs);
        }),
        ...(env.onLeft
          ? [
              env.onLeft(() => {
                away = true;
                if (unsentSince !== undefined && (!inFlight || savedInRun)) schedule(timing.soonMs);
              }),
            ]
          : []),
        ...(source.onHint ? [source.onHint(() => void check())] : []),
      ];
      request();
    },
    trigger() {
      schedule(0);
    },
    status: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async sendPending(capMs) {
      if (stopped || !started || unsentSince === undefined) return;
      let giveUp: unknown;
      const cap = new Promise<void>((resolve) => (giveUp = clock.setTimeout(resolve, capMs)));
      const sent = (async () => {
        await inFlight; // It may have read past the save already: one more run after it.
        if (unsentSince !== undefined) {
          clearTimer();
          request();
        }
        await inFlight;
      })();
      await Promise.race([sent, cap]);
      clock.clearTimeout(giveUp);
    },
    async holdWrites(work) {
      holds += 1;
      try {
        return await gate.hold(work);
      } finally {
        holds -= 1;
        if (holds === 0) {
          const run = changedInHold || !inFlight;
          changedInHold = false;
          // A run in flight is already comparing everything: one more only for what was written.
          if (run) schedule(timing.soonMs);
        }
      }
    },
    async suspend(work) {
      suspended += 1;
      const mine = suspendedWork.then(async () => {
        await inFlight;
        return work();
      });
      suspendedWork = mine.catch(() => undefined);
      try {
        return await mine;
      } finally {
        suspended -= 1;
        if (suspended === 0 && started && !stopped) {
          again = false;
          schedule(timing.soonMs);
        }
      }
    },
    async stop() {
      if (stopped) return;
      stopped = true;
      setUnsent(undefined);
      clearTimer();
      fetched.clear();
      for (const unsubscribe of unsubscribes) unsubscribe();
      unsubscribes = [];
      await inFlight;
      await base.flush?.().catch(() => undefined);
      source.close?.();
      setStatus({ ...status, state: 'stopped', retryAt: undefined });
    },
  };
}
