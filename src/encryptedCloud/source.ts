import { classifyKey } from '@/sync/keys';
import type {
  BaseStore,
  ChangesResult,
  ListResult,
  ReadResult,
  RemoveResult,
  SyncSource,
  Unavailable,
  WriteResult,
} from '@/sync/types';
import { toHex } from '@/vault/bytes';
import { VaultError } from '@/vault/errors';
import { emptyIndexState, type IndexState } from '@/vault/index';
import { sha256 } from '@/vault/kdf';
import { VaultApiError, VaultNetworkError, type VaultApi } from './api';
import { fromBase64, toBase64, type NextIndexInput, type PlainEntry, type VaultCore } from './core';
import type { KeptState, VaultStateStore } from './state';

/**
 * `EncryptedCloudSource implements SyncSource` (k-0857, PLAN § 6; esv1 § 8.3, § 8.6, § 8.7).
 *
 * - `list`: only from the authenticated index the core accepted (§ 8.6, PLAN R2). A paper the
 *   server doesn't serve, or serves with another hash, is `unreadable`, never gone: the planner's
 *   move-to-Trash rule never sees it.
 * - `write`: seal in the core → presigned PUT → seal index r + 1 → save it as pending → compare-and-swap
 *   on Mentor (`expectRevision` = r). `ok` only once the swap lands (the commit point, R1). A lost swap
 *   re-reads the index and, if the paper moved meanwhile, answers `conflict`: the engine's keep-both.
 * - `revision` = the entry's object SHA-256 (it changes with every upload, and binds one upload).
 * - Any `index_*` refusal stops this run as `unavailable` with reason `untrusted`; papers stay as
 *   they are locally (§ 8.5 last paragraph).
 *
 * The index state and the sync base live and die together (§ 8.7): no state → the base is cleared
 * before the first run, so that run keeps both and trashes nothing.
 */

/** Why the source can't be used now, for the Storage tab (`messages.ts` → `unavailableReason`). */
export type CloudUnavailableReason =
  | 'offline'
  | 'signed_out'
  | 'off'
  | 'no_vault'
  | 'server'
  | 'busy'
  | 'quota'
  | 'untrusted'
  | 'relock';

export interface EncryptedCloudOptions {
  api: VaultApi;
  core: VaultCore;
  state: VaultStateStore;
  /** The base of this source: cleared when the state is missing (§ 8.7). */
  base: Pick<BaseStore, 'clear'>;
  /** This computer's name, for a new device id (below). */
  deviceName?: () => string;
  now?: () => number;
}

export interface CloudSnapshot {
  revision: number;
  papers: number;
  devices: number;
  /** The last refusal code when `untrusted`/`relock`, for the troubleshooting export. */
  lastRefusal: string | null;
}

export interface EncryptedCloudSource extends SyncSource {
  snapshot(): CloudSnapshot | null;
  close(): void;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_COMMIT_TRIES = 5;

class Stop extends Error {
  constructor(readonly reason: CloudUnavailableReason) {
    super(reason);
  }
}

/** Every failure → the reason the run stops for; a programming error stays an error. */
function reasonOf(error: unknown): CloudUnavailableReason | null {
  if (error instanceof Stop) return error.reason;
  if (error instanceof VaultNetworkError) return 'offline';
  if (error instanceof VaultApiError) {
    if (error.status === 401) return 'signed_out';
    if (error.status === 403 && (error.code === 'token_scope' || error.code === 'desktop_only')) return 'signed_out';
    if (error.code === 'not_found') return 'off';
    if (error.code === 'no_vault') return 'no_vault';
    if (error.code === 'quota_exceeded') return 'quota';
    if (error.code === 'generation_mismatch') return 'relock';
    if (error.status === 429) return 'busy';
    return 'server';
  }
  if (error instanceof VaultError) {
    if (error.code === 'unknown_generation' || error.code === 'old_generation') return 'relock';
    return 'untrusted';
  }
  return null;
}

export function encryptedCloudSource(options: EncryptedCloudOptions): EncryptedCloudSource {
  const { api, core } = options;
  const now = options.now ?? (() => Date.now());

  let kept: KeptState | null = null;
  let entries: Map<string, PlainEntry> | null = null;
  let devices = 0;
  let generation = 0;
  let deviceId = '';
  let lastRefusal: string | null = null;
  let closed = false;
  /** A new device id was taken once this session (never loop on it). */
  let renewed = false;

  let starting: Promise<void> | null = null;
  const start = () =>
    (starting ??= (async () => {
      const status = await core.status();
      if (!status.unlocked || !status.deviceId || !status.generation) throw new Stop('relock');
      generation = status.generation;
      deviceId = status.deviceId;
      const loaded = await options.state.load();
      if (loaded && loaded.state.deviceId === status.deviceId) {
        kept = loaded;
      } else {
        // No state (or another device id's: a copied app folder, § 8.7): first sync, no base.
        await options.base.clear();
        kept = { state: emptyIndexState(status.deviceId, status.minGeneration ?? 1), acceptedAt: null };
        await options.state.save(kept);
      }
    })().catch((error) => {
      starting = null;
      throw error;
    }));

  const state = (): IndexState => (kept ?? (() => { throw new Stop('relock'); })()).state;

  const saveState = async (next: IndexState, accepted: boolean) => {
    kept = { state: next, acceptedAt: accepted ? now() : (kept?.acceptedAt ?? null) };
    await options.state.save(kept);
  };

  const download = async (url: string): Promise<Uint8Array<ArrayBuffer>> => {
    const bytes = await api.getBlob(url);
    if (!bytes) throw new Stop('server');
    return bytes;
  };

  /** esv1 § 8.5: fetch Mentor's head (and what the chain walk needs), have the core accept it. */
  async function refresh(): Promise<void> {
    await start();
    const s = state();
    const head = await api.index();
    const link = head.revisions[head.revisions.length - 1];
    if (head.indexRevision === 0 || !link) {
      // A vault with no commit yet. Fine only for a computer that has accepted nothing either.
      if (s.revision !== 0) {
        lastRefusal = 'index_rollback';
        throw new Stop('untrusted');
      }
      entries = new Map();
      return;
    }
    const bytes = await download(link.url);
    let intermediates: string[] | null = [];
    if (s.revision > 0 && link.revision > s.revision + 1) {
      const history = await api.index({ after: s.revision });
      const between = history.revisions.filter((r) => r.revision > s.revision && r.revision < link.revision);
      if (!history.complete) intermediates = null;
      else intermediates = await Promise.all(between.map(async (r) => toBase64(await download(r.url))));
    }
    let pendingObject: string | null = null;
    if (s.pending) {
      const one = await api.index({ revision: s.pending.revision }).catch(() => null);
      const at = one?.revisions.find((r) => r.revision === s.pending?.revision);
      const got = at ? await api.getBlob(at.url).catch(() => null) : null;
      if (got) pendingObject = toBase64(got);
    }
    const days = kept?.acceptedAt ? (now() - kept.acceptedAt) / DAY_MS : 0;
    try {
      const out = await core.acceptIndex({
        state: s,
        bytes: toBase64(bytes),
        serverRevision: link.revision,
        intermediates,
        daysSinceLastAccept: days,
        pendingObject,
      });
      await saveState(out.state, true);
      entries = new Map(out.entries.map((e) => [e.key, e]));
      devices = Object.values(out.devices).filter((d) => !d.removed).length;
      lastRefusal = null;
    } catch (error) {
      if (error instanceof VaultError && error.code === 'index_foreign_writer' && s.revision === 0 && !s.pending && !renewed) {
        // This computer kept its key but lost its index state (app data cleared or restored):
        // its device id already has commits it can't vouch for. Like a missing keychain item
        // (esv1 § 8.7), it carries on as a new computer: a new device id, no state, no base.
        renewed = true;
        const fresh = await core.newDevice({ deviceName: options.deviceName?.() ?? 'Econ Studio' });
        await api.registerDevice(fresh.deviceId, fresh.deviceRecord);
        deviceId = fresh.deviceId;
        await options.base.clear();
        await saveState(emptyIndexState(fresh.deviceId, s.minGeneration), false);
        return refresh();
      }
      if (error instanceof VaultError) lastRefusal = error.code;
      throw error;
    }
  }

  async function guard<T>(work: () => Promise<T>): Promise<T | Unavailable> {
    if (closed) return { status: 'unavailable', reason: 'off' };
    try {
      return await work();
    } catch (error) {
      const reason = reasonOf(error);
      if (reason === null) throw error;
      return { status: 'unavailable', reason };
    }
  }

  const live = (key: string): PlainEntry | undefined => {
    const e = entries?.get(key);
    return e && !e.deleted ? e : undefined;
  };

  async function ensureIndex(): Promise<void> {
    if (!entries) await refresh();
  }

  /** The object's bytes if Mentor serves exactly the upload the index names (§ 8.6), else null. */
  async function fetchChecked(entry: PlainEntry): Promise<Uint8Array<ArrayBuffer> | null> {
    let url: string;
    try {
      url = (await api.objectLink(entry.objectId)).url;
    } catch (error) {
      if (error instanceof VaultApiError && error.status === 404) return null;
      throw error;
    }
    const bytes = await api.getBlob(url);
    if (!bytes) return null;
    return toHex(await sha256(bytes)) === entry.sha256 ? bytes : null;
  }

  /**
   * Uploads index r + 1 and swaps it in. 'ok': committed and accepted. 'lost': another computer
   * committed first; the index has been read again.
   */
  async function commit(change: NextIndexInput, objects: { objectId: string; revision: number }[]): Promise<'ok' | 'lost'> {
    const s = state();
    const next = await core.sealNextIndex(change);
    const grant = await api.uploadGrant(await core.indexObjectId(), next.size, generation);
    await api.putBlob(grant, fromBase64(next.bytes));
    // § 8.3 step 4: durable before the swap, so a crash after it is recognised (rule 7).
    await saveState({ ...s, pending: { revision: next.revision, sha256: next.sha256 } }, false);
    let landed: { indexRevision: number };
    try {
      landed = await api.commit({ expectRevision: s.revision, index: { revision: grant.revision }, objects, deviceId });
    } catch (error) {
      if (error instanceof VaultApiError && error.status === 409 && error.code === 'conflict') {
        await saveState({ ...state(), pending: null }, false);
        await refresh();
        return 'lost';
      }
      throw error; // Outcome unknown: the pending commit stays, so the next read can tell.
    }
    const out = await core.acceptIndex({
      state: state(),
      bytes: next.bytes,
      serverRevision: landed.indexRevision,
      intermediates: [],
      daysSinceLastAccept: 0,
      pendingObject: next.bytes,
    });
    await saveState(out.state, true);
    entries = new Map(out.entries.map((e) => [e.key, e]));
    devices = Object.values(out.devices).filter((d) => !d.removed).length;
    return 'ok';
  }

  const stem = (key: string) => classifyKey(key)?.stem;

  return {
    async list(): Promise<ListResult> {
      return guard(async () => {
        await refresh();
        const list = [...(entries ?? new Map<string, PlainEntry>()).values()]
          .filter((e) => !e.deleted)
          .map((e) => ({ key: e.key, revision: e.sha256, size: e.size }));
        return { status: 'ok' as const, entries: list };
      });
    },

    async read(key: string): Promise<ReadResult> {
      return guard(async (): Promise<ReadResult> => {
        await ensureIndex();
        let entry = live(key);
        if (!entry) return { status: 'missing' };
        let bytes = await fetchChecked(entry);
        if (!bytes) {
          // Maybe newer than the index read (a race, not an attack): once more with a fresh index.
          await refresh();
          entry = live(key);
          if (!entry) return { status: 'missing' };
          bytes = await fetchChecked(entry);
          if (!bytes) return { status: 'unreadable' };
        }
        let text: string;
        try {
          text = await core.openPaper(key, toBase64(bytes));
        } catch (error) {
          if (error instanceof VaultError && reasonOf(error) !== 'relock') return { status: 'unreadable' };
          throw error;
        }
        // § 8.6: the paper's own id must be its key's.
        const expected = stem(key);
        if (expected !== undefined) {
          let id: unknown;
          try {
            id = (JSON.parse(text) as { id?: unknown }).id;
          } catch {
            return { status: 'unreadable' };
          }
          if (id !== expected) return { status: 'unreadable' };
        }
        return { status: 'ok', text, revision: entry.sha256 };
      });
    },

    async write(key, text, { expectRevision }): Promise<WriteResult> {
      return guard(async (): Promise<WriteResult> => {
        await ensureIndex();
        if ((live(key)?.sha256 ?? null) !== expectRevision) return { status: 'conflict' };
        const sealed = await core.sealPaper(key, text);
        const objectId = await core.objectId(key);
        let upload: number | null = null;
        for (let attempt = 0; attempt < MAX_COMMIT_TRIES; attempt++) {
          if ((live(key)?.sha256 ?? null) !== expectRevision) return { status: 'conflict' };
          if (upload === null) {
            const grant = await api.uploadGrant(objectId, sealed.size, generation);
            await api.putBlob(grant, fromBase64(sealed.bytes));
            upload = grant.revision;
          }
          let done: 'ok' | 'lost';
          try {
            done = await commit({ upserts: [{ key, sha256: sealed.sha256, size: sealed.size }], tombstones: [] }, [
              { objectId, revision: upload },
            ]);
          } catch (error) {
            if (error instanceof VaultApiError && error.code === 'upload_missing') {
              upload = null; // The paper's upload expired (24 h) or never landed: upload it again.
              continue;
            }
            throw error;
          }
          if (done === 'ok') return { status: 'ok', revision: sealed.sha256 };
        }
        throw new Stop('busy');
      });
    },

    async remove(key, { expectRevision }): Promise<RemoveResult> {
      return guard(async (): Promise<RemoveResult> => {
        await ensureIndex();
        for (let attempt = 0; attempt < MAX_COMMIT_TRIES; attempt++) {
          const entry = live(key);
          if (!entry) return { status: 'missing' };
          if (entry.sha256 !== expectRevision) return { status: 'conflict' };
          if ((await commit({ upserts: [], tombstones: [key] }, [])) === 'ok') {
            // The tombstone is the truth; this only starts the object's 30 days on Mentor.
            await api.deleteObject(entry.objectId).catch(() => undefined);
            return { status: 'ok' };
          }
        }
        throw new Stop('busy');
      });
    },

    async changes(): Promise<ChangesResult> {
      // No hint channel: the scheduler's rescan reads the index; the cursor is the revision held.
      return { status: 'ok', keys: [], cursor: String(kept?.state.revision ?? 0) };
    },

    snapshot() {
      if (!kept || !entries) return null;
      return {
        revision: kept.state.revision,
        papers: [...entries.values()].filter((e) => !e.deleted).length,
        devices,
        lastRefusal,
      };
    },

    close() {
      closed = true;
    },
  };
}
