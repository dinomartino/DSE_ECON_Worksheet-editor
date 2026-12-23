import { afterEach, describe, expect, it, vi } from 'vitest';
import { createVaultApi } from '@/encryptedCloud/api';
import { encryptedCloudSource } from '@/encryptedCloud/source';
import type { Worksheet } from '@/model/types';
import { useWorksheetStore } from '@/store/worksheetStore';
import { documentKey } from '@/sync/keys';
import { MemoryCloud } from '@/sync/memorySource';
import { plainNamer } from '@/sync/names';
import { openEditorGuard } from '@/sync/openEditor';
import { runSync, type SyncReport } from '@/sync/run';
import { createScheduler, type Scheduler } from '@/sync/scheduler';
import { setSyncPause, whileSyncPaused } from '@/sync/syncPause';
import { computer, edit, paper, settle, titles } from '@/sync/testKit';
import type { SyncSource } from '@/sync/types';
import { seededServer, testVault } from '@/test/encryptedCloudFixture';
import { openDocument } from './EditorHost';

/**
 * Opening a document while sync downloads a newer version of it (review 2026-10-08): the
 * open read the old version, the download landed, then the open saved the old one back
 * and the next run uploaded it over the newer one. The read and the writes now run with
 * sync held, and the editor counts as open before the swap.
 */

const initial = useWorksheetStore.getState();
afterEach(() => {
  useWorksheetStore.setState(initial, true);
  setSyncPause(undefined);
});

const printed = (worksheet: Worksheet) => worksheet.title.en.map((run) => run.text).join('');

async function downloading() {
  const cloud = new MemoryCloud();
  const a = computer(cloud, 'A');
  const b = computer(cloud, 'B');
  const doc = paper('One');
  await a.store.save(doc);
  await settle(cloud, a, b);
  await edit(a, doc.id, 'Two');
  await a.sync();
  // B's editor, as the app wires it: the guard hears B's store and reads `open`.
  let open = false;
  const guard = openEditorGuard(() => open);
  b.feed.subscribe(guard.onStoreChange);
  // A run is in flight on B (it will download "Two"), and gets there before the open's turn.
  const run = b.sync();
  setSyncPause(() => ({ holdWrites: async (work) => (await run, work()) }));
  const markOpen = () => {
    open = true;
  };
  return { cloud, a, b, doc, run, markOpen };
}

describe('opening a document while sync downloads it', () => {
  it('from the start screen: opens the downloaded version and never saves the old one back', async () => {
    const { cloud, a, b, doc, markOpen } = await downloading();
    await whileSyncPaused(async () => {
      const loaded = (await b.store.load(doc.id))!;
      await openDocument(loaded, false, markOpen, b.store);
    });
    expect(printed(useWorksheetStore.getState().worksheet)).toBe('Two');
    await settle(cloud, a, b);
    expect(await titles(a)).toEqual({ live: ['Two'], trash: [] });
    expect(await titles(b)).toEqual({ live: ['Two'], trash: [] });
  });

  it('opened from elsewhere with the old version: the download is taken in, not saved over', async () => {
    const { cloud, a, b, doc, markOpen } = await downloading();
    const old = (await b.store.load(doc.id))!;
    await openDocument(old, false, markOpen, b.store);
    expect(printed(useWorksheetStore.getState().worksheet)).toBe('Two');
    await settle(cloud, a, b);
    expect(await titles(a)).toEqual({ live: ['Two'], trash: [] });
  });

  it('a stored document reopened is not written again; a new one is', async () => {
    const { b, doc, run, markOpen } = await downloading();
    await run;
    b.feed.events.length = 0;
    await openDocument((await b.store.load(doc.id))!, false, markOpen, b.store);
    expect(b.feed.events).toEqual([]);
    const fresh = paper('New');
    await openDocument(fresh, true, markOpen, b.store);
    expect(b.feed.events).toEqual([{ docId: fresh.id, kind: 'saved' }]);
  });
});

/**
 * k-1022 (u-hiaz): opening used to wait out the run's network step. Now the run goes on and only
 * its local write waits, so each race is driven here with the real scheduler, guard and
 * `openDocument` over a source that stops at any call until told to go on.
 */
interface Step {
  call: 'list' | 'read' | 'write' | 'remove';
  key?: string;
  /** Held before the source is asked, or after it answered (the answer still on its way). */
  when: 'before' | 'after';
}

function steppedSource(source: SyncSource) {
  let stopAt: ((step: Step) => boolean) | undefined;
  let reached: (() => void) | undefined;
  let goOn: (() => void) | undefined;
  const at = async (step: Step) => {
    if (!stopAt?.(step)) return;
    stopAt = undefined;
    const gone = new Promise<void>((resolve) => (goOn = resolve));
    reached?.();
    await gone;
  };
  const through = async <T>(call: Step['call'], key: string | undefined, work: () => Promise<T>): Promise<T> => {
    await at({ call, key, when: 'before' });
    const answer = await work();
    await at({ call, key, when: 'after' });
    return answer;
  };
  const wrapped: SyncSource = {
    list: () => through('list', undefined, () => source.list()),
    read: (key) => through('read', key, () => source.read(key)),
    write: (key, text, options) => through('write', key, () => source.write(key, text, options)),
    remove: (key, options) => through('remove', key, () => source.remove(key, options)),
    changes: (cursor) => source.changes(cursor),
  };
  return {
    source: wrapped,
    /** Resolves once a run is stopped at that call. */
    stopAt(match: (step: Step) => boolean): Promise<void> {
      stopAt = match;
      return new Promise((resolve) => (reached = resolve));
    },
    goOn: () => goOn?.(),
  };
}

describe('opening a paper while a run waits for the network', () => {
  let scheduler: Scheduler | undefined;
  let release: (() => void) | undefined;
  afterEach(async () => {
    release?.();
    await scheduler?.stop();
    scheduler = release = undefined;
  });

  /** B as the app runs it, with `count` papers both computers have. */
  async function appOnB(count = 2) {
    const cloud = new MemoryCloud();
    const a = computer(cloud, 'A');
    const steps = steppedSource(cloud.client('B'));
    const b = computer(cloud, 'B', () => steps.source);
    const docs = Array.from({ length: count }, (_, i) => paper(`P${i}`));
    for (const doc of docs) await a.store.save(doc);
    await settle(cloud, a, b);
    let shown = false;
    const guard = openEditorGuard(() => shown);
    b.feed.subscribe(guard.onStoreChange);
    const reports: SyncReport[] = [];
    const ended: (() => void)[] = [];
    const running = createScheduler({
      source: steps.source,
      store: b.store,
      base: b.base,
      namer: plainNamer('B'),
      hashCache: b.hashCache,
      isBusy: guard.isBusy,
      env: { visible: () => true, onShown: () => () => {}, onStoreChange: b.feed.subscribe },
      timing: { soonMs: 0, saveDebounceMs: 5 },
      onReport: (report) => {
        guard.onReport(report);
        reports.push(report);
        for (const tell of ended.splice(0)) tell();
      },
    });
    scheduler = running;
    release = steps.goOn;
    setSyncPause(() => running);
    const idle = () => vi.waitFor(() => {
      expect(running.status().state).toBe('idle');
    });
    running.start();
    await idle();
    /** The home page's open, as `StartScreen.openSaved` does it. */
    const open = (id: string) =>
      whileSyncPaused(async () => {
        const loaded = (await b.store.load(id))!;
        await openDocument(loaded, shown, () => void (shown = true), b.store);
      });
    const save = async () => {
      await b.store.save(useWorksheetStore.getState().worksheet);
      useWorksheetStore.getState().markSaved();
    };
    /** A run stopped at `match`. */
    const runTo = async (match: (step: Step) => boolean) => {
      const there = steps.stopAt(match);
      running.trigger();
      await there;
    };
    const finish = async () => {
      steps.goOn();
      await new Promise((resolve) => setTimeout(resolve, 20));
      await idle();
    };
    /** Resolves when a run next ends. */
    const runEnds = () => new Promise<void>((resolve) => ended.push(resolve));
    return { cloud, a, b, docs, open, save, runTo, runEnds, finish, reports, running };
  }
  const type = (title: string) =>
    useWorksheetStore.getState().updateWorksheet({ title: { en: [{ text: title }], zh: [] } });
  const shownTitle = () => printed(useWorksheetStore.getState().worksheet);
  const liveKey = (doc: Worksheet) => documentKey(doc.id, 'live');

  it('opens with the run stopped at its very first call, which never answers', async () => {
    const app = await appOnB();
    await app.runTo((step) => step.call === 'list');
    await app.open(app.docs[0].id);
    expect(shownTitle()).toBe('P0');
    expect(app.running.status().state).toBe('running');
  });

  it.each(['before', 'after'] as const)('a newer version of it %s the wire is taken in after the open, never written over', async (when) => {
    const app = await appOnB();
    const [doc] = app.docs;
    await edit(app.a, doc.id, 'Newer');
    await app.a.sync();
    await app.runTo((step) => step.call === 'read' && step.key === liveKey(doc) && step.when === when);
    await app.open(doc.id);
    expect(shownTitle()).toBe('P0');
    await app.finish();
    expect(shownTitle()).toBe('Newer');
    await settle(app.cloud, app.a, app.b);
    for (const c of [app.a, app.b]) expect(await titles(c)).toEqual({ live: ['Newer', 'P1'], trash: [] });
  });

  it('a newer version ready to write between the open’s read and its save waits for both', async () => {
    const app = await appOnB();
    const [doc] = app.docs;
    await edit(app.a, doc.id, 'Newer');
    await app.a.sync();
    await app.runTo((step) => step.call === 'read' && step.key === liveKey(doc) && step.when === 'after');
    await whileSyncPaused(async () => {
      const loaded = (await app.b.store.load(doc.id))!;
      // A slow disk: the run has all it needs, and would write here.
      release?.();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(printed((await app.b.store.load(doc.id))!)).toBe('P0');
      await openDocument(loaded, false, () => {}, app.b.store);
    });
    await app.finish();
    await settle(app.cloud, app.a, app.b);
    for (const c of [app.a, app.b]) expect(await titles(c)).toEqual({ live: ['Newer', 'P1'], trash: [] });
  });

  it('typed into before the newer version arrives: held, then both are kept', async () => {
    const app = await appOnB();
    const [doc] = app.docs;
    await edit(app.a, doc.id, 'Newer');
    await app.a.sync();
    await app.runTo((step) => step.call === 'read' && step.key === liveKey(doc));
    await app.open(doc.id);
    type('Mine');
    await app.finish();
    expect(shownTitle()).toBe('Mine');
    expect(app.reports.at(-1)!.held).toEqual([{ id: doc.id, reason: 'busy' }]);
    await app.save();
    await app.finish();
    await settle(app.cloud, app.a, app.b);
    for (const c of [app.a, app.b]) expect(await titles(c)).toEqual({ live: ['Mine', 'Newer', 'P1'], trash: [] });
  });

  it('a download that finished just before the open is what opens', async () => {
    const app = await appOnB();
    const [doc] = app.docs;
    await edit(app.a, doc.id, 'Newer');
    await app.a.sync();
    app.running.trigger();
    await vi.waitFor(async () => expect(printed((await app.b.store.load(doc.id))!)).toBe('Newer'));
    await app.open(doc.id);
    expect(shownTitle()).toBe('Newer');
  });

  it.each(['before', 'after'] as const)('opens B with A unsaved while A uploads (%s the wire): A’s last edit goes up too', async (when) => {
    const app = await appOnB();
    const [one, two] = app.docs;
    await app.open(one.id);
    await app.finish();
    type('First');
    await app.save();
    await app.runTo((step) => step.call === 'write' && step.key === liveKey(one) && step.when === when);
    type('Second');
    await app.open(two.id);
    expect(shownTitle()).toBe('P1');
    await app.finish();
    await app.finish();
    await settle(app.cloud, app.a, app.b);
    for (const c of [app.a, app.b]) expect(await titles(c)).toEqual({ live: ['P1', 'Second'], trash: [] });
  });

  it('opens B with A unsaved while a newer A downloads: both versions of A are kept', async () => {
    const app = await appOnB();
    const [one, two] = app.docs;
    await app.open(one.id);
    await app.finish();
    await edit(app.a, one.id, 'Newer');
    await app.a.sync();
    await app.runTo((step) => step.call === 'read' && step.key === liveKey(one));
    type('Mine');
    await app.open(two.id);
    await app.finish();
    await settle(app.cloud, app.a, app.b);
    for (const c of [app.a, app.b]) expect(await titles(c)).toEqual({ live: ['Mine', 'Newer', 'P1'], trash: [] });
  });

  it('A’s edits still being written as it leaves the editor: sync leaves A alone until they are', async () => {
    const guard = openEditorGuard(() => true);
    const [one, two] = [paper('One'), paper('Two')];
    useWorksheetStore.getState().replaceWorksheet(one);
    type('Mine');
    let written = () => {};
    const store = {
      load: async () => two,
      save: () => new Promise<void>((resolve) => (written = resolve)),
    };
    const opened = openDocument(two, true, () => {}, store);
    expect(shownTitle()).toBe('Two');
    expect(guard.isBusy(one.id)).toBe(true);
    written();
    await opened;
    expect(guard.isBusy(one.id)).toBe(false);
  });

  it('deleted on the other computer as it is opened and edited here: the edit keeps it, out of Trash', async () => {
    const app = await appOnB();
    const [doc] = app.docs;
    await app.a.store.trash(doc.id);
    await app.a.sync();
    await app.runTo((step) => step.call === 'list' && step.when === 'after');
    await app.open(doc.id);
    type('StillMine');
    await app.finish();
    await app.save();
    await app.finish();
    await settle(app.cloud, app.a, app.b);
    for (const c of [app.a, app.b]) expect(await titles(c)).toEqual({ live: ['P1', 'StillMine'], trash: [] });
  });

  it('quit at every point of a run with a paper opened in it: the next start loses nothing', async () => {
    let points = 0;
    for (let calls = 0; calls < 20; calls += 1) {
      const app = await appOnB(3);
      const [one, two] = app.docs;
      await edit(app.a, one.id, 'NewerA');
      await app.a.sync();
      await edit(app.b, two.id, 'EditedB');
      let seen = 0;
      // Stopped at that call, or the run got to its end without one: never a guess from how long it takes (k-1040).
      const over = app.runEnds().then(() => false);
      const stopped = app.runTo(() => seen++ === calls).then(() => true);
      if (!(await Promise.race([stopped, over]))) break;
      await app.open(one.id);
      // Typed over the newer version itself when that had already come in: MineB holds it.
      const newer = shownTitle() === 'NewerA' ? [] : ['NewerA'];
      type('MineB');
      await app.save();
      // The app is gone with that call unanswered; the next start runs on what is on the disk.
      const run = () =>
        runSync({ store: app.b.store, source: app.cloud.client('B'), base: app.b.base, namer: plainNamer('B') });
      await run();
      await app.a.sync();
      await run();
      const live = (await titles(app.a)).live;
      expect(live, `quit at call ${calls}`).toEqual(expect.arrayContaining(['EditedB', 'MineB', 'P2', ...newer]));
      expect((await titles(app.b)).live, `quit at call ${calls}`).toEqual(live);
      points += 1;
      release = undefined;
      scheduler = undefined;
      useWorksheetStore.setState(initial, true);
    }
    // The run's list, a read and a write, each stopped before and after it.
    expect(points).toBeGreaterThanOrEqual(6);
  });
});

describe('opening a paper while Encrypted cloud waits for Mentor', () => {
  it('a slow upload and a slow check hold nothing up, and both computers end the same', async () => {
    const { server, a, join } = await seededServer(await testVault());
    const other = join('B');
    let answer = Promise.resolve();
    const send = server.fetchFor('token-B');
    const slow: typeof send = async (url, request) => (await answer, send(url, request));
    const api = createVaultApi({ api: server.api, token: async () => 'token-B', core: other.core, send: slow });
    const A = computer(new MemoryCloud(), 'A', undefined, () => a.source());
    const B = computer(new MemoryCloud(), 'B', undefined, () =>
      encryptedCloudSource({ api, core: other.core, state: other.state, base: { clear: async () => {} } }));
    const [one, two] = [paper('One'), paper('Two')];
    await A.store.save(one);
    await A.store.save(two);
    await A.sync();
    await B.sync();
    await edit(A, one.id, 'NewerOne');
    await A.sync();
    await edit(B, two.id, 'MyTwo');

    let go = () => {};
    answer = new Promise<void>((resolve) => (go = resolve));
    const run = B.sync();
    setSyncPause(() => ({ holdWrites: B.gate.hold }));
    await whileSyncPaused(async () => openDocument((await B.store.load(one.id))!, false, () => {}, B.store));
    expect(printed(useWorksheetStore.getState().worksheet)).toBe('One');
    go();
    expect(await run).toMatchObject({ status: 'ok', counts: { downloaded: 1, uploaded: 1, conflicts: 0 } });
    await A.sync();
    for (const c of [A, B]) expect(await titles(c)).toEqual({ live: ['MyTwo', 'NewerOne'], trash: [] });
  }, 30_000);
});
