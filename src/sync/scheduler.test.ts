import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeLocalStorage, localFeed } from '@/library/bankTestKit';
import { LocalStorageWorksheetStore } from '@/storage';
import { withChangeFeed } from '@/storage/changes';
import { memoryBaseStore } from './baseStore';
import { folderSource } from './folderSource';
import { FakeLibrary } from './folderTestKit';
import { forgetOnWrite, memoryHashCache } from './hashCache';
import { documentKey } from './keys';
import { MemoryCloud } from './memorySource';
import { plainNamer } from './names';
import type { SyncReport } from './run';
import { createScheduler, DEFAULT_TIMING, type Scheduler } from './scheduler';
import { computer, paper, settle } from './testKit';
import type { SyncSource, SyncStore } from './types';

/** The scheduler over fake timers: when runs happen, never what they do (`run.test.ts`). */

const { soonMs, saveDebounceMs, rescanMs } = DEFAULT_TIMING;

/** Lets every pending promise chain finish; no timer moves. */
async function flush() {
  for (let i = 0; i < 300; i += 1) await Promise.resolve();
}

async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await flush();
}

type Wrap = (source: SyncSource & { close?(): void }) => SyncSource & { close?(): void };

function setup(options: { cloud?: MemoryCloud; folder?: boolean; wrap?: Wrap; visible?: boolean } = {}) {
  const cloud = options.cloud ?? new MemoryCloud();
  const fake = new FakeLibrary(cloud, 'B');
  const raw = options.folder ? folderSource(fake) : cloud.client('B');
  const source = options.wrap ? options.wrap(raw) : raw;
  const storage = fakeLocalStorage();
  const feed = localFeed();
  const cache = memoryHashCache();
  const store = withChangeFeed(forgetOnWrite(new LocalStorageWorksheetStore(Date.now, () => storage), cache), feed.emit);
  const base = { ...memoryBaseStore(), flush: vi.fn(async () => {}) };
  const shown = new Set<() => void>();
  const left = new Set<() => void>();
  const unsent: boolean[] = [];
  const env = {
    visible: () => options.visible ?? true,
    onShown: (listener: () => void) => (shown.add(listener), () => void shown.delete(listener)),
    onLeft: (listener: () => void) => (left.add(listener), () => void left.delete(listener)),
    onStoreChange: feed.subscribe,
  };
  const reports: SyncReport[] = [];
  const scheduler = createScheduler({
    source,
    store,
    base,
    namer: plainNamer('B'),
    hashCache: cache,
    env,
    onReport: (report) => reports.push(report),
    onUnsent: (waiting) => unsent.push(waiting),
  });
  return { cloud, fake, source, store, base, feed, scheduler, reports, unsent, leave: () => left.forEach((listener) => listener()), show: () => shown.forEach((listener) => listener()) };
}

/** The first `list` waits until `release`: a run held in flight. */
function gated() {
  let release: (() => void) | undefined;
  const opened = new Promise<void>((resolve) => (release = resolve));
  let first = true;
  const wrap: Wrap = (source) => ({
    list: async () => {
      if (first) {
        first = false;
        await opened;
      }
      return source.list();
    },
    read: (key) => source.read(key),
    write: (key, text, options) => source.write(key, text, options),
    remove: (key, options) => source.remove(key, options),
    changes: (cursor) => source.changes(cursor),
  });
  return { wrap, release: () => release!() };
}

let running: Scheduler | undefined;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(async () => {
  await running?.stop();
  running = undefined;
  vi.useRealTimers();
});

async function started(options: Parameters<typeof setup>[0] = {}) {
  const s = setup(options);
  running = s.scheduler;
  s.scheduler.start();
  await flush();
  return s;
}

describe('the sync scheduler', () => {
  it('runs on start, then rescans every minute while visible', async () => {
    const { reports, scheduler, base } = await started();
    expect(reports).toHaveLength(1);
    expect(scheduler.status()).toMatchObject({ state: 'idle', lastReport: reports[0] });
    expect(base.flush).toHaveBeenCalledTimes(1);
    await advance(rescanMs - 1);
    expect(reports).toHaveLength(1);
    await advance(1);
    expect(reports).toHaveLength(2);
    expect(base.flush).toHaveBeenCalledTimes(2);
  });

  it('does not rescan while hidden; coming back into view runs, once for a burst of events', async () => {
    const { reports, show } = await started({ visible: false });
    await advance(rescanMs * 3);
    expect(reports).toHaveLength(1);
    show();
    show();
    await advance(soonMs);
    expect(reports).toHaveLength(2);
    await advance(soonMs * 4);
    expect(reports).toHaveLength(2);
  });

  it('runs after a local save, debounced', async () => {
    const { reports, store } = await started();
    const doc = paper('Mine');
    for (let i = 0; i < 3; i += 1) {
      await store.save({ ...doc, updatedAt: new Date().toISOString() });
      await advance(1000);
    }
    expect(reports).toHaveLength(1);
    await advance(saveDebounceMs - 1000);
    expect(reports).toHaveLength(2);
    expect(reports[1].counts.uploaded).toBe(1);
  });

  it("ignores the engine's own writes: downloads (origin sync) and its Trash moves", async () => {
    const cloud = new MemoryCloud();
    const a = computer(cloud, 'A');
    const doc = paper('Theirs');
    await a.store.save(doc);
    await a.sync();
    const { reports, feed, scheduler } = await started({ cloud });
    expect(reports[0].counts.downloaded).toBe(1);
    await a.store.trash(doc.id);
    await a.sync();
    scheduler.trigger();
    await advance(0);
    expect(reports[1].counts.movedLocal).toBe(1);
    expect(feed.events.map((event) => event.kind)).toEqual(['saved', 'trashed']);
    await advance(saveDebounceMs * 2);
    expect(reports).toHaveLength(2);
  });

  it('coalesces every trigger during a run into exactly one follow-up', async () => {
    const gate = gated();
    const { reports, store, show, scheduler } = await started({ wrap: gate.wrap });
    expect(scheduler.status().state).toBe('running');
    show();
    scheduler.trigger();
    await store.save(paper('During'));
    await advance(saveDebounceMs);
    expect(reports).toHaveLength(0);
    gate.release();
    await flush();
    expect(reports).toHaveLength(1);
    await advance(soonMs);
    // The run read the library after the save, so it took it; the follow-up is still owed.
    expect(reports).toHaveLength(2);
    expect(reports[0].counts.uploaded + reports[1].counts.uploaded).toBe(1);
    await advance(saveDebounceMs * 2);
    expect(reports).toHaveLength(2);
  });

  it('backs off while unavailable, steps up to the cap, and any trigger still runs at once', async () => {
    const cloud = new MemoryCloud();
    cloud.setUnavailable('B', true);
    const { reports, scheduler, show } = await started({ cloud });
    expect(scheduler.status()).toMatchObject({ state: 'unavailable', retryAt: Date.now() + 5000 });
    for (const wait of [5000, 30_000, 120_000, 120_000]) {
      const before = reports.length;
      await advance(wait - 1);
      expect(reports).toHaveLength(before);
      await advance(1);
      expect(reports).toHaveLength(before + 1);
    }
    show();
    await advance(soonMs);
    expect(reports).toHaveLength(6);
    expect(reports.every((report) => report.status === 'unavailable')).toBe(true);
    cloud.setUnavailable('B', false);
    show();
    await advance(soonMs);
    expect(scheduler.status()).toMatchObject({ state: 'idle' });
    // Recovered: the next unavailable starts from the first step again.
    cloud.setUnavailable('B', true);
    await advance(rescanMs);
    expect(scheduler.status()).toMatchObject({ state: 'unavailable', retryAt: Date.now() + 5000 });
  });

  it("carries the folder's reason, and a run that throws backs off as an error", async () => {
    const { fake, scheduler, reports } = await started({ folder: true });
    fake.root = 'no-marker';
    scheduler.trigger();
    await advance(0);
    expect(scheduler.status()).toMatchObject({ state: 'unavailable', reason: 'no-marker' });
    expect(reports.at(-1)?.reason).toBe('no-marker');
    fake.root = null;
    fake.list = async () => {
      throw new Error('bridge down');
    };
    scheduler.trigger();
    await advance(0);
    expect(scheduler.status()).toMatchObject({ state: 'unavailable', reason: 'error' });
  });

  it("skips a watcher burst naming only what this computer just wrote; another computer's write runs", async () => {
    const { fake, store, reports, cloud } = await started({ folder: true });
    const doc = paper('Mine');
    await store.save(doc);
    await advance(saveDebounceMs);
    expect(reports.at(-1)?.counts.uploaded).toBe(1);
    const key = documentKey(doc.id, 'live');
    fake.emit([key]);
    await advance(soonMs * 4);
    expect(reports).toHaveLength(2);
    // The same path, now holding other bytes: not an echo.
    const other = new FakeLibrary(cloud, 'A');
    const theirs = paper('Theirs');
    await folderSource(other).write(documentKey(theirs.id, 'live'), JSON.stringify(theirs), { expectRevision: null });
    fake.emit([key, documentKey(theirs.id, 'live')]);
    await advance(soonMs);
    expect(reports).toHaveLength(3);
    expect(reports[2].counts.downloaded).toBe(1);
  });

  it('a reset (the watcher lost events) runs', async () => {
    const { fake, reports } = await started({ folder: true });
    fake.emit([], { rescan: true });
    await advance(soonMs);
    expect(reports).toHaveLength(2);
  });

  it('suspend waits out a run in flight, holds new ones, then runs once', async () => {
    const gate = gated();
    const { reports, scheduler, show } = await started({ wrap: gate.wrap });
    const order: string[] = [];
    const suspended = scheduler.suspend(async () => {
      order.push(`work after ${reports.length} runs`);
      show();
      await advance(soonMs * 2);
      order.push(`still ${reports.length}`);
    });
    gate.release();
    await suspended;
    expect(order).toEqual(['work after 1 runs', 'still 1']);
    await advance(soonMs);
    expect(reports).toHaveLength(2);
  });

  it('holdWrites does not wait for a run in flight, which goes on and finishes whole', async () => {
    const gate = gated();
    const { reports, scheduler } = await started({ wrap: gate.wrap });
    let opened = false;
    await scheduler.holdWrites(async () => void (opened = true));
    expect(opened).toBe(true);
    expect(reports).toHaveLength(0);
    expect(scheduler.status().state).toBe('running');
    gate.release();
    await flush();
    expect(reports).toHaveLength(1);
    expect(reports[0].interrupted).toBeUndefined();
    // Nothing was written and that run compared everything: no second one.
    await advance(soonMs * 2);
    expect(reports).toHaveLength(1);
  });

  it('a paper written while held during a run is uploaded by one more run, soon', async () => {
    const gate = gated();
    const { reports, scheduler, store } = await started({ wrap: gate.wrap });
    await scheduler.holdWrites(() => store.save(paper('Written')));
    gate.release();
    await flush();
    await advance(soonMs * 2);
    expect(reports.map((report) => report.counts.uploaded).reduce((a, b) => a + b)).toBe(1);
    expect(reports).toHaveLength(2);
  });

  it('with nothing in flight, holdWrites is followed by one run', async () => {
    const { reports, scheduler } = await started();
    await scheduler.holdWrites(() => scheduler.holdWrites(async () => {}));
    await advance(soonMs * 2);
    expect(reports).toHaveLength(2);
  });

  it('stop waits out a run, flushes the base, closes the source, and nothing runs after', async () => {
    const { fake, scheduler, reports, base, show, store } = await started({ folder: true });
    expect(fake.watching).toBe(true);
    await scheduler.stop();
    running = undefined;
    expect(fake.watching).toBe(false);
    expect(base.flush).toHaveBeenCalledTimes(2);
    expect(scheduler.status().state).toBe('stopped');
    show();
    scheduler.trigger();
    await store.save(paper('Late'));
    await advance(rescanMs * 2);
    expect(reports).toHaveLength(1);
  });

  it('suspend stops a run in flight at its next document, and the run after finishes the rest', async () => {
    const cloud = new MemoryCloud();
    const a = computer(cloud, 'A');
    for (let i = 0; i < 5; i += 1) await a.store.save(paper(`P${i}`));
    await a.sync();
    const s = setup({ cloud });
    let opened: Promise<number> | undefined;
    // A teacher opens a paper just as the first download lands.
    const store: SyncStore = {
      list: (o) => s.store.list(o),
      listTrash: (o) => s.store.listTrash(o),
      load: (id) => s.store.load(id),
      loadTrashed: (id) => s.store.loadTrashed(id),
      trash: (id) => s.store.trash(id),
      restore: (id) => s.store.restore(id),
      adopt: async (worksheet, expect) => {
        const adopted = await s.store.adopt(worksheet, expect);
        opened ??= scheduler.suspend(async () => (await s.store.list()).length);
        return adopted;
      },
    };
    const scheduler = createScheduler({
      source: s.source,
      store,
      base: s.base,
      namer: plainNamer('B'),
      env: { visible: () => true, onShown: () => () => {}, onStoreChange: s.feed.subscribe },
      onReport: (report) => s.reports.push(report),
    });
    running = scheduler;
    scheduler.start();
    await flush();
    expect(await opened).toBe(1);
    expect(s.reports[0]).toMatchObject({ status: 'ok', interrupted: true, counts: { downloaded: 1 } });
    expect(scheduler.status().lastSyncedAt).toBeUndefined();
    await advance(soonMs);
    expect(s.reports[1].interrupted).toBeUndefined();
    expect(s.reports[1].counts.downloaded).toBe(4);
    expect(await s.store.list()).toHaveLength(5);
    expect(scheduler.status().lastSyncedAt).toBeDefined();
  });

  it('passes isBusy through: unsaved edits are held', async () => {
    const cloud = new MemoryCloud();
    const a = computer(cloud, 'A');
    const doc = paper('Shared');
    await a.store.save(doc);
    await a.sync();
    const s = setup({ cloud });
    await settle(cloud, a);
    const busy = createScheduler({
      source: s.source,
      store: s.store,
      base: s.base,
      namer: plainNamer('B'),
      env: { visible: () => true, onShown: () => () => {}, onStoreChange: s.feed.subscribe },
      isBusy: (id) => id === doc.id,
      onReport: (report) => s.reports.push(report),
    });
    running = busy;
    busy.start();
    await flush();
    expect(s.reports[0].held).toEqual([{ id: doc.id, reason: 'busy' }]);
  });

  it('jobs that suspend sync run one after the other, never at once', async () => {
    const { scheduler } = await started();
    const order: string[] = [];
    const job = (name: string, ms: number) =>
      scheduler.suspend(async () => {
        order.push(`${name} starts`);
        await new Promise((resolve) => setTimeout(resolve, ms));
        order.push(`${name} ends`);
      });
    const failing = scheduler.suspend(async () => Promise.reject(new Error('no'))).catch(() => order.push('failed'));
    const both = Promise.all([failing, job('slow', 300), job('quick', 50)]);
    await advance(400);
    await both;
    expect(order).toEqual(['failed', 'slow starts', 'slow ends', 'quick starts', 'quick ends']);
  });

  it('saves without a pause still sync, at the longest wait', async () => {
    const { store, reports } = await started({ visible: false });
    for (let ms = 0; ms < DEFAULT_TIMING.saveMaxWaitMs + saveDebounceMs; ms += saveDebounceMs / 2) {
      await store.save(paper(`v${ms}`, { id: 'one' }));
      await advance(saveDebounceMs / 2);
    }
    expect(reports).toHaveLength(2);
    expect(reports[1].counts.uploaded).toBe(1);
  });

  it('leaving the window sends what waits at once, and what is saved while away soon after', async () => {
    const { store, reports, leave, show } = await started({ visible: false });
    leave();
    await advance(saveDebounceMs * 2);
    expect(reports, 'nothing waits: leaving alone costs no run').toHaveLength(1);
    show();
    await advance(soonMs);
    await store.save(paper('one'));
    leave();
    await advance(soonMs);
    expect(reports).toHaveLength(3);
    await store.save(paper('two'));
    await advance(DEFAULT_TIMING.leavingMs);
    expect(reports).toHaveLength(4);
  });

  it('sendPending: at once with nothing waiting; else one run, waited for; never past the cap', async () => {
    const { store, reports, scheduler, unsent } = await started({ visible: false });
    await scheduler.sendPending(4000);
    expect(reports).toHaveLength(1);
    await store.save(paper('one'));
    expect(unsent).toEqual([true]);
    await scheduler.sendPending(4000);
    expect(reports).toHaveLength(2);
    expect(reports[1].counts.uploaded).toBe(1);
    expect(unsent).toEqual([true, false]);
  });

  it('sendPending gives up at the cap when the source does not answer', async () => {
    const gate = gated();
    const { store, scheduler } = await started({ wrap: gate.wrap });
    await store.save(paper('one'));
    let settled = false;
    const sent = scheduler.sendPending(4000).then(() => (settled = true));
    await advance(3999);
    expect(settled).toBe(false);
    await advance(1);
    await sent;
    expect(settled).toBe(true);
    gate.release();
  });

  it('a run under way still counts as unsent, and sendPending waits for it', async () => {
    const gate = gated();
    const { store, scheduler, unsent } = await started({ wrap: gate.wrap });
    await store.save(paper('one'));
    await advance(DEFAULT_TIMING.saveDebounceMs);
    expect(scheduler.status().state).toBe('running');
    expect(unsent).toEqual([true]);
    let settled = false;
    const sent = scheduler.sendPending(60_000).then(() => (settled = true));
    await advance(10);
    expect(settled).toBe(false);
    gate.release();
    await advance(10);
    await sent;
    expect(unsent.at(-1)).toBe(false);
  });
});
