import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { isDesktop } from '@/platform';
import {
  chooseLibraryFolder,
  desktopLibrary,
  forgetLibraryFolder,
  libraryLocation,
  type LibraryChooseResult,
  type LibraryLocation,
} from '@/platform/library';
import { purgedPapers } from '@/storage/purged';
import { onStoreChange, worksheetHashCache, worksheetStore } from '@/storage';
import { dismiss, notify } from '@/store/notices';
import { folderSource } from './folderSource';
import { offerFoundFolder, resetFoundFolderForTest, withdrawFoundFolder } from './foundFolder';
import { classifyKey } from './keys';
import { localNamer } from './localNamer';
import { openEditorGuard } from './openEditor';
import { createBaseStore, type PersistentBaseStore } from './persistentBase';
import type { SyncReport } from './run';
import { createScheduler, type Scheduler, type SchedulerEnv, type SyncStatus, type Timing } from './scheduler';
import { SYNC_MESSAGES } from './messages';
import { NOTICE_IDS, syncNotices } from './syncNotices';
import { syncOnce, type SyncOnce } from './syncOnce';
import { setSyncView, syncView, type AttentionItem } from './syncView';
import type { SyncSource } from './types';

/**
 * The app's sync controller (`docs/design/sync-engine.md` § The scheduler). Desktop only:
 * `EditorHost` loads it with `import()` and attaches (`startLibrarySync`), so the web bundle
 * carries none of it. It runs the scheduler whenever a folder is chosen (reachable or not: a
 * missing folder only pauses sync), publishes `{ location, status }` to `syncView.ts`, and
 * owns the actions Settings → Storage location calls: choose, stop, sync now.
 *
 * Every action runs in one queue, so choose, stop, Clear, attach and detach never interleave.
 * The scheduler is stopped before the folder changes under it: a base of one folder run
 * against another would read every missing document as deleted.
 */

/** The base belongs to (this computer, this folder): another folder starts a fresh one. */
export function folderSourceId(location: Pick<LibraryLocation, 'deviceId' | 'root'>): string | undefined {
  return location.root ? `folder:${location.deviceId}:${location.root}` : undefined;
}

/**
 * Encrypted cloud (k-0857, develop builds only: `encryptedCloud/flag.ts`). While one is set it is
 * the source instead of the folder; the two are never on together (Settings refuses the second).
 * Its base and its index state live and die together (esv1 § 8.7), so the target owns both ends.
 */
export interface CloudTarget {
  /** `vault:<vaultId>:<deviceId>`: another vault or a new device id starts a fresh base. */
  sourceId: string;
  /** The base to run on, when the target moves it itself; else the one of `sourceId`. */
  base?(): PersistentBaseStore;
  source(base: PersistentBaseStore): SyncSource & { close?(): void };
  /** Clear saved documents with the cloud on: forget it on this computer once its base is cleared. */
  forget(): Promise<void>;
}

/** Each run costs Mentor requests and R2 operations: a calmer pace than a folder (PLAN § 6). */
export const CLOUD_TIMING: Partial<Timing> = { saveDebounceMs: 30_000, rescanMs: 120_000 };

let cloud: CloudTarget | undefined;

/** Sets (or, with `undefined`, removes) the Encrypted cloud target; the scheduler follows at once. */
export function setCloudTarget(target: CloudTarget | undefined): Promise<void> {
  return serial(async () => {
    cloud = target;
    await ensureRunning();
  });
}

/** The cloud target in use, if any. */
export function cloudTarget(): CloudTarget | undefined {
  return cloud;
}

interface Running {
  scheduler: Scheduler;
  sourceId: string;
  detach: () => void;
}

export interface StartOptions {
  /** The editor is on screen (not the start screen): its document is the open one. */
  isEditorOpen: () => boolean;
  /** Where the location is read from; tests pass their own. */
  location?: () => Promise<LibraryLocation>;
  /** Encrypted cloud kept on this computer, if any (develop builds, `encryptedCloud/controller.ts`). */
  cloud?: () => Promise<CloudTarget | undefined>;
}

let host: StartOptions | undefined;
let running: Running | undefined;
let queue: Promise<unknown> = Promise.resolve();
const notices = syncNotices();
/** Conflict copies made this session, by copy id. */
let conflicts = new Map<string, AttentionItem>();

function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

/** The running scheduler, if any. */
export function librarySync(): Scheduler | undefined {
  return running?.scheduler;
}

function browserEnv(): SchedulerEnv {
  return {
    visible: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
    onShown(listener) {
      const onVisibility = () => {
        if (document.visibilityState === 'visible') listener();
      };
      window.addEventListener('focus', listener);
      document.addEventListener('visibilitychange', onVisibility);
      return () => {
        window.removeEventListener('focus', listener);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    },
    onLeft(listener) {
      const onVisibility = () => {
        if (document.visibilityState === 'hidden') listener();
      };
      window.addEventListener('blur', listener);
      document.addEventListener('visibilitychange', onVisibility);
      return () => {
        window.removeEventListener('blur', listener);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    },
    onStoreChange,
  };
}

const readLocation = () => (host?.location ?? libraryLocation)();

async function refreshLocation(read: () => Promise<LibraryLocation> = readLocation): Promise<LibraryLocation | undefined> {
  const location = await read().catch(() => undefined);
  setSyncView({ location });
  return location;
}

/** What the last run held or failed on, named for the teacher. Busy (open, unsaved) is not news. */
async function attentionFrom(report: SyncReport): Promise<AttentionItem[]> {
  const held = report.held.flatMap((item) => (item.reason === 'busy' ? [] : [{ ...item, reason: item.reason }]));
  if (held.length === 0 && report.errors.length === 0) return [];
  const names = new Map<string, string>();
  const summaries = await Promise.all([worksheetStore.list(), worksheetStore.listTrash()]).catch(() => [[], []] as const);
  for (const summary of summaries.flat()) names.set(summary.id, summary.title);
  const named = (id: string | undefined, key: string | undefined): AttentionItem['name'] => {
    const stem = id ?? (key ? classifyKey(key)?.stem : undefined);
    return (stem && names.get(stem)) || key?.split('/').pop() || stem || '';
  };
  return [
    ...held.map((item) => ({
      kind: item.reason,
      ...(item.id ? { id: item.id } : {}),
      name: named(item.id, item.key),
    })),
    ...report.errors.map((error) => {
      const id = classifyKey(error.key)?.stem;
      return { kind: error.tooLarge ? ('too-large' as const) : ('error' as const), ...(id ? { id } : {}), name: named(id, error.key) };
    }),
  ];
}

function onReport(report: SyncReport): void {
  if (report.status !== 'ok') return;
  const before = conflicts.size;
  for (const conflict of report.conflicts) {
    conflicts.set(conflict.copyId, { kind: 'conflict', id: conflict.copyId, name: conflict.name });
  }
  if (conflicts.size !== before) conflicts = new Map(conflicts);
  notices.onReport(report, [...conflicts.values()].map((item) => item.name));
  void attentionFrom(report).then((rest) => {
    if (running) setSyncView({ attention: [...conflicts.values(), ...rest] });
  });
}

async function stopRunning(): Promise<void> {
  const current = running;
  if (!current) return;
  running = undefined;
  current.detach();
  delete (globalThis as { __econSync?: unknown }).__econSync;
  await current.scheduler.stop();
  notices.reset();
  setSyncView({ status: { state: 'stopped' }, attention: [...conflicts.values()] });
}

/** Runs the scheduler for the cloud, else the current location: none without a host or either. */
async function ensureRunning(): Promise<void> {
  const location = syncView().location;
  const target = cloud;
  const sourceId = !host ? undefined : target ? target.sourceId : location ? folderSourceId(location) : undefined;
  if (running && running.sourceId === sourceId) return;
  await stopRunning();
  if (!host || !sourceId) return;
  const guard = openEditorGuard(host.isEditorOpen);
  const base = target?.base?.() ?? createBaseStore(sourceId);
  const scheduler = createScheduler({
    source: target ? target.source(base) : folderSource(desktopLibrary),
    store: worksheetStore,
    base,
    ...(target ? { timing: CLOUD_TIMING } : {}),
    namer: localNamer(),
    hashCache: worksheetHashCache,
    purged: purgedPapers,
    isBusy: guard.isBusy,
    env: browserEnv(),
    onUnsent: (unsent) => setSyncView({ unsent }),
    onReport: (report) => {
      guard.onReport(report);
      onReport(report);
    },
  });
  const unsubscribeStore = onStoreChange(guard.onStoreChange);
  const unsubscribeStatus = scheduler.subscribe((status: SyncStatus) => {
    if (running?.scheduler !== scheduler) return;
    setSyncView({ status });
    notices.onStatus(status);
  });
  running = {
    scheduler,
    // Read each time: the cloud's changes when this computer takes a new device id.
    get sourceId() {
      return target ? target.sourceId : sourceId;
    },
    detach: () => {
      unsubscribeStore();
      unsubscribeStatus();
    },
  };
  // For a manual check by hand (`sync-engine.md` § First real run): `__econSync.status()`, `.syncNow()`.
  Object.assign(globalThis, { __econSync: { status: () => scheduler.status(), syncNow: () => scheduler.trigger() } });
  scheduler.start();
}

/** `keptCloudTarget`: this computer has a cloud key, but its keychain would not give it now. */
const keptButUnread = (error: unknown) => (error as { cloudKept?: unknown } | null)?.cloudKept === true;

/** Said, with a way to ask again: sync stopped in silence for the session, as if never set up. */
function sayKeyUnread(mine: StartOptions): void {
  const text = resolveMessages(SYNC_MESSAGES, uiLanguage());
  notify({
    id: NOTICE_IDS.keyUnread,
    tone: 'warning',
    body: text.cloudKeyUnread,
    actions: [
      {
        label: text.cloudKeyRetry,
        primary: true,
        run: () =>
          void serial(async () => {
            if (host !== mine || cloud) return;
            let unread = false;
            cloud = await mine.cloud?.().catch((error: unknown) => {
              unread = keptButUnread(error);
              return undefined;
            });
            if (unread) return sayKeyUnread(mine);
            dismiss(NOTICE_IDS.keyUnread);
            await ensureRunning();
          }),
      },
    ],
  });
}

/**
 * Attaches the controller (EditorHost, once): reads the location, syncs if a folder is
 * chosen, else offers a library found in a cloud folder (`foundFolder.ts`, not awaited).
 * Returns the detach, which stops syncing. Safe to call and detach at once.
 */
export function startLibrarySync(options: StartOptions): () => void {
  if (!isDesktop()) return () => {};
  const mine: StartOptions = { ...options };
  host = mine;
  void serial(async () => {
    if (host !== mine) return;
    const location = await refreshLocation();
    let unread = false;
    if (host === mine && !cloud && mine.cloud) {
      cloud = await mine.cloud().catch((error: unknown) => {
        unread = keptButUnread(error);
        return undefined;
      });
    }
    if (host === mine) await ensureRunning();
    if (host === mine && unread) sayKeyUnread(mine);
    if (host === mine && !cloud && !unread && location?.status === 'none') void offerFoundFolder({ choose: chooseFolder });
  });
  return () => {
    if (host !== mine) return;
    host = undefined;
    void serial(stopRunning);
  };
}

/**
 * Settings → Choose a folder…: the native picker (which also commits the folder), then
 * syncing starts at once. Sync is stopped while the picker is open and the folder changes.
 * `start`: a `CloudFolder.id` the picker opens at.
 */
export function chooseFolder(title?: string, start?: string): Promise<LibraryChooseResult> {
  return serial(async () => {
    setSyncView({ pending: 'choose' });
    try {
      await stopRunning();
      // A failure rejects, for the caller to say so; a refusal or a cancel changed nothing.
      const picked = await chooseLibraryFolder(title, start);
      if (picked.status === 'chosen') withdrawFoundFolder();
      return picked;
    } finally {
      await refreshLocation();
      setSyncView({ pending: undefined });
      await ensureRunning();
    }
  });
}

/**
 * Settings → Stop syncing on this computer: the folder is forgotten here and left as it is;
 * the library here is untouched. The base is kept, so choosing the same folder again resumes.
 */
export function stopSyncing(): Promise<void> {
  return serial(async () => {
    setSyncView({ pending: 'stop' });
    try {
      await stopRunning();
      await forgetLibraryFolder();
    } finally {
      await refreshLocation();
      setSyncView({ pending: undefined });
      await ensureRunning();
    }
  });
}

/**
 * Settings → Storage's Switch, from the folder (k-0903, u-g0n1): one whole sync, waited for, so
 * papers another computer put in the folder reach this computer before it stops (`syncOnce.ts`).
 */
export function syncFolderOnce(): Promise<SyncOnce> {
  if (cloud) return Promise.resolve({ status: 'failed', reason: 'no-location' });
  return syncOnce(running?.scheduler);
}

/** Before the app closes: what was saved and not yet synced goes now, for at most `capMs`. */
export function sendPendingSync(capMs: number): Promise<void> {
  return running?.scheduler.sendPending(capMs) ?? Promise.resolve();
}

/** Settings → Sync now. */
export function syncNow(): void {
  running?.scheduler.trigger();
}

/**
 * "Clear saved documents" with a folder chosen detaches it (user, 2026-10-07): syncing stops,
 * the folder's base is forgotten, the folder is forgotten here (its files left as they are),
 * then the library is cleared. Nothing refills it. A base that will not clear, or a folder
 * that will not detach, throws before anything is deleted, and syncing resumes.
 */
export function clearSavedLibrary(
  clear: () => Promise<void>,
  location: () => Promise<LibraryLocation> = readLocation,
): Promise<void> {
  if (!isDesktop()) return clear();
  return serial(async () => {
    const target = cloud;
    if (target) {
      // Same rule as a folder: detach first (base, index state and key here), then clear; the cloud's copy stays.
      await stopRunning();
      try {
        await createBaseStore(target.sourceId).clear();
        await target.forget();
      } catch (error) {
        await ensureRunning();
        throw error;
      }
      cloud = undefined;
      conflicts = new Map();
      setSyncView({ attention: [] });
      return clear();
    }
    const sourceId = folderSourceId(await location());
    if (!sourceId) return clear();
    await stopRunning();
    try {
      await createBaseStore(sourceId).clear();
      await forgetLibraryFolder();
    } catch (error) {
      await refreshLocation(location);
      await ensureRunning();
      throw error;
    }
    conflicts = new Map();
    await refreshLocation(location);
    setSyncView({ attention: [] });
    await clear();
  });
}

/** Test seam: detached, nothing queued, no copies remembered. */
export async function resetLibrarySyncForTest(): Promise<void> {
  host = undefined;
  cloud = undefined;
  await serial(stopRunning);
  conflicts = new Map();
  notices.reset();
  resetFoundFolderForTest();
}
