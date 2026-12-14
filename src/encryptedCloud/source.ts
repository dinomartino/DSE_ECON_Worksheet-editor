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
import { peekGeneration } from '@/vault/object';
import { VaultApiError, VaultNetworkError, type VaultApi } from './api';
import { fromBase64, toBase64, type AcceptOutput, type NextIndexInput, type PlainEntry, type VaultCore } from './core';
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
  | 'relock'
  /** Mentor can't open the records it keeps (a lost `VAULT_SEAL_KEY`, Mentor docs/VAULT.md § 13): restore from Settings. */
  | 'reseal';

export interface EncryptedCloudOptions {
  api: VaultApi;
  core: VaultCore;
  state: VaultStateStore;
  /** The base of this source: cleared when the state is missing (§ 8.7); re-pointed after a key change. */
  base: Pick<BaseStore, 'clear'> & Partial<Pick<BaseStore, 'load' | 'put'>>;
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

/** What the accepted index says, for Settings → Storage (k-0858). No key material. */
export interface CloudAccepted {
  revision: number;
  generation: number;
  deviceId: string;
  entries: PlainEntry[];
  devices: AcceptOutput['devices'];
  wraps: AcceptOutput['wraps'];
}

export type RekeyOutcome =
  | { status: 'done'; generation: number; revision: number; code: string | null }
  /** A paper the cloud doesn't serve as the index says: nothing changed (a key change must carry every paper). */
  | { status: 'unreadable'; key: string }
  | { status: 'cancelled' }
  /** The new password opens the current record: refused, esv1 § 11.3 step 4 wants a new one (manage.ts). */
  | { status: 'same' }
  /** Other computers kept committing; try again later. Nothing changed. */
  | { status: 'busy' };

export interface RekeyRun {
  password: string;
  withCode: boolean;
  /** The `rekey` website confirmation (Mentor docs/VAULT.md § 4): its token, or null when the teacher didn't allow it. */
  confirm(): Promise<string | null>;
  progress?(done: number, total: number): void;
}

export interface EncryptedCloudSource extends SyncSource {
  snapshot(): CloudSnapshot | null;
  close(): void;
  // ── k-0858: run inside the scheduler's `suspend` (manage.ts); failures throw ──
  /** Reads Mentor's head and accepts it (§ 8.5). */
  accepted(): Promise<CloudAccepted>;
  /** An index commit that changes no paper: removed computers, new record hashes, or nothing (an "I moved" commit). */
  commitChange(change: Omit<NextIndexInput, 'upserts' | 'tombstones'>): Promise<void>;
  /** esv1 § 11.3: every paper and name re-sealed under a new VK, one switch-over on Mentor. */
  rekey(run: RekeyRun): Promise<RekeyOutcome>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_COMMIT_TRIES = 5;

export class Stop extends Error {
  constructor(readonly reason: CloudUnavailableReason) {
    super(reason);
    this.name = 'CloudStop';
  }
}

/** Every failure → the reason the run stops for; a programming error stays an error. */
export function reasonOf(error: unknown): CloudUnavailableReason | null {
  if (error instanceof Stop) return error.reason;
  if (error instanceof VaultNetworkError) return 'offline';
  if (error instanceof VaultApiError) {
    if (error.status === 401) return 'signed_out';
    if (error.status === 403 && (error.code === 'token_scope' || error.code === 'desktop_only')) return 'signed_out';
    if (error.code === 'not_found') return 'off';
    if (error.code === 'no_vault') return 'no_vault';
    if (error.code === 'quota_exceeded') return 'quota';
    if (error.code === 'generation_mismatch') return 'relock';
    if (error.code === 'records_unreadable') return 'reseal';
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
  let lastAccepted: AcceptOutput | null = null;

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
    // Unlocked again after a key change made elsewhere (k-0858): the same device id and state, a newer key.
    const held = await core.status();
    if (held.unlocked && held.generation && held.generation !== generation) generation = held.generation;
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
    // A newer generation's index (a key change made on another computer, esv1 § 11.3 step 6): § 6.5
    // checks its new object id before its generation, so the core would say `wrong_object`. The
    // header's generation byte, unauthenticated, only decides that this computer asks for the new
    // password, the same trust as Mentor's own `generation` field.
    const headGeneration = peekGeneration(bytes);
    if (headGeneration !== null && headGeneration > generation) {
      lastRefusal = 'unknown_generation';
      throw new Stop('relock');
    }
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
      lastAccepted = out;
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
    lastAccepted = out;
    return 'ok';
  }

  const view = (): CloudAccepted => {
    const out = lastAccepted ?? (() => { throw new Stop('server'); })();
    return {
      revision: out.revision,
      generation: out.state.lastGeneration,
      deviceId,
      entries: out.entries,
      devices: out.devices,
      wraps: out.wraps,
    };
  };

  /** esv1 § 11.3 (k-0858). Run while sync is held; the caller has refreshed nothing. */
  async function rekey(run: RekeyRun): Promise<RekeyOutcome> {
    await refresh();
    if (!lastAccepted) throw new Stop('server');
    const start = await core.beginRekey({ password: run.password, withCode: run.withCode });
    let switched = false;
    try {
      /** Per key: the old object's SHA-256 it was read from, and its new upload. */
      const done = new Map<string, { from: string; sha256: string; size: number; objectId: string; revision: number }>();
      let confirmToken: string | null = null;
      let confirms = 0;
      for (let attempt = 0; attempt < MAX_COMMIT_TRIES; attempt++) {
        // § 11.3 step 1: the fresh website confirmation before anything is uploaded. It lasts 10
        // minutes; if the uploads outlast it, Mentor says `confirm_required` and it is asked once more.
        if (confirmToken === null) {
          confirmToken = await run.confirm();
          confirms += 1;
          if (confirmToken === null) return { status: 'cancelled' };
        }
        const live = [...(entries ?? new Map<string, PlainEntry>()).values()].filter((e) => !e.deleted);
        for (const key of [...done.keys()]) if (!live.some((e) => e.key === key)) done.delete(key);
        let count = live.filter((e) => done.get(e.key)?.from === e.sha256).length;
        run.progress?.(count, live.length);
        for (const entry of live) {
          if (done.get(entry.key)?.from === entry.sha256) continue;
          const bytes = await fetchChecked(entry);
          if (!bytes) return { status: 'unreadable', key: entry.key };
          let text: string;
          try {
            text = await core.openPaper(entry.key, toBase64(bytes));
          } catch (error) {
            if (error instanceof VaultError && reasonOf(error) !== 'relock') return { status: 'unreadable', key: entry.key };
            throw error;
          }
          const sealed = await core.rekeySealPaper(entry.key, text);
          const grant = await api.uploadGrant(sealed.objectId, sealed.size, start.generation);
          await api.putBlob(grant, fromBase64(sealed.bytes));
          done.set(entry.key, { from: entry.sha256, sha256: sealed.sha256, size: sealed.size, objectId: sealed.objectId, revision: grant.revision });
          run.progress?.(++count, live.length);
        }
        const info = await api.getVault();
        const names = await core.rekeyDeviceNames(info.devices.map((d) => ({ deviceId: d.deviceId, name: d.name })));
        const papers = live.map((e) => {
          const d = done.get(e.key)!;
          return { key: e.key, sha256: d.sha256, size: d.size };
        });
        const index = await core.rekeySealIndex({ papers });
        const indexGrant = await api.uploadGrant(index.objectId, index.size, start.generation);
        await api.putBlob(indexGrant, fromBase64(index.bytes));
        const s = state();
        // § 8.3 step 4: durable before the swap, so a crash after it is recognised (rule 7).
        await saveState({ ...s, pending: { revision: index.revision, sha256: index.sha256 } }, false);
        let landed: { generation: number; indexRevision: number };
        try {
          landed = await api.rekey(
            {
              generation: start.generation,
              expectRevision: s.revision,
              indexObjectId: index.objectId,
              index: { revision: indexGrant.revision },
              objects: live.map((e) => ({ objectId: done.get(e.key)!.objectId, revision: done.get(e.key)!.revision })),
              proofKey: start.proofKey,
              passwordWrap: start.passwordWrap,
              passwordProof: start.passwordProof,
              codeWrap: start.codeWrap,
              codeProof: start.codeProof,
              devices: names,
              deviceId,
            },
            confirmToken,
          );
        } catch (error) {
          if (error instanceof VaultApiError && error.status === 409 && error.code === 'conflict') {
            // Another computer committed first: read it, re-seal what changed, try again.
            await saveState({ ...state(), pending: null }, false);
            await refresh();
            continue;
          }
          if (error instanceof VaultApiError && error.code === 'confirm_required' && confirms < 2) {
            // The confirmation ran out while the papers uploaded (10 minutes): ask once more.
            await saveState({ ...state(), pending: null }, false);
            confirmToken = null;
            continue;
          }
          if (error instanceof VaultApiError && error.code === 'upload_missing') {
            await saveState({ ...state(), pending: null }, false);
            done.clear();
            continue;
          }
          // Outcome unknown (the answer was lost). If Mentor's head is exactly the index this computer
          // sealed, the switch-over happened: take it, or the new backup code would never be shown.
          const head = await api.index().catch(() => null);
          const top = head?.revisions[head.revisions.length - 1];
          const got = top ? await api.getBlob(top.url).catch(() => null) : null;
          if (!top || !got || toHex(await sha256(got)) !== index.sha256) throw error; // The pending commit stays.
          landed = { generation: start.generation, indexRevision: top.revision };
        }
        // Mentor switched over: the new key is this computer's from here on.
        await core.commitRekey();
        switched = true;
        generation = start.generation;
        const out = await core.acceptIndex({
          state: state(),
          bytes: index.bytes,
          serverRevision: landed.indexRevision,
          intermediates: [],
          daysSinceLastAccept: 0,
          pendingObject: index.bytes,
        });
        await saveState(out.state, true);
        entries = new Map(out.entries.map((e) => [e.key, e]));
        devices = Object.values(out.devices).filter((d) => !d.removed).length;
        lastAccepted = out;
        await repointBase(new Map([...done.values()].map((d) => [d.from, d.sha256])));
        return { status: 'done', generation: start.generation, revision: out.revision, code: start.code };
      }
      return { status: 'busy' };
    } finally {
      if (!switched) await core.cancelRekey().catch(() => undefined);
    }
  }

  /**
   * After a key change every paper has a new object, so a new revision: the base would read that
   * as "changed in the cloud" and make a conflict copy of any paper edited meanwhile. The content is
   * the same, so the base moves to the new revisions.
   */
  async function repointBase(map: Map<string, string>): Promise<void> {
    const { load, put } = options.base;
    if (!load || !put) return;
    for (const entry of (await load.call(options.base)).values()) {
      const next = map.get(entry.revision);
      if (next) await put.call(options.base, { ...entry, revision: next });
    }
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

    async accepted() {
      await refresh();
      return view();
    },

    async commitChange(change) {
      await refresh();
      for (let attempt = 0; attempt < MAX_COMMIT_TRIES; attempt++) {
        if ((await commit({ upserts: [], tombstones: [], ...change }, [])) === 'ok') return;
      }
      throw new Stop('busy');
    },

    rekey,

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
