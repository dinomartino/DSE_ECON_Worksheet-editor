import { contentOfText } from '@/sync/content';
import { classifyKey, documentKey } from '@/sync/keys';
import type { OwnText } from '@/sync/ownText';
import type { HeldHere } from '@/sync/snapshot';
import {
  DocumentTooLarge,
  type BaseStore,
  type ChangesResult,
  type ListResult,
  type ReadResult,
  type RemoveResult,
  type SyncSource,
  type Unavailable,
  type WriteResult,
} from '@/sync/types';
import { toHex } from '@/vault/bytes';
import { VaultError } from '@/vault/errors';
import { emptyIndexState, type IndexState } from '@/vault/index';
import { sha256 } from '@/vault/kdf';
import { MAX_DOCUMENT, peekGeneration } from '@/vault/object';
import { VaultApiError, VaultNetworkError, type VaultApi } from './api';
import { fromBase64, toBase64, type AcceptOutput, type NextIndexInput, type PlainEntry, type VaultCore } from './core';
import type { KeptState, SealedCommit, VaultStateStore } from './state';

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
 * - A commit whose answer never came may still be the one Mentor took: every such commit is remembered
 *   until an accepted index settles it (k-1089), never only the newest.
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
  | 'reseal'
  /** Another computer removed this one from the vault: it stops here, though its key still opens it. */
  | 'removed';

export interface EncryptedCloudOptions {
  api: VaultApi;
  core: VaultCore;
  state: VaultStateStore;
  /** The base of this source: cleared when the state is missing (§ 8.7); re-pointed after a key change. */
  base: Pick<BaseStore, 'clear'> & Partial<Pick<BaseStore, 'load' | 'put'>>;
  /** This computer's name, for a new device id (below). */
  deviceName?: () => string;
  /** What this computer's library holds at a key, to prove a forgotten commit its own (`ownForgottenCommit`). */
  heldHere?: (key: string) => Promise<HeldHere>;
  /** This computer's version of a paper, for Re-publish (`sync/ownText.ts`). Without it the new list never vouches. */
  ownText?: (key: string, asCopy: boolean) => Promise<OwnText | null>;
  /**
   * This computer took a new device id: its base goes on under it, and this is where its index state
   * goes from now on. Both are kept by that id, so left under the old one the next start would find
   * neither, take another id and do a first sync, at every start (k-1109).
   */
  moveTo?: (deviceId: string) => VaultStateStore;
  now?: () => number;
  /** Between the tries to learn how a key change ended (tests: 0). */
  pauseMs?: number;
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
  | { status: 'busy' }
  /** The line went as Mentor switched over, and stayed down: it may have changed, or not. */
  | { status: 'unknown' };

export interface RekeyRun {
  password: string;
  withCode: boolean;
  /** The `rekey` website confirmation (Mentor docs/VAULT.md § 4): its token, or null when the teacher didn't allow it. */
  confirm(): Promise<string | null>;
  progress?(done: number, total: number): void;
}

/**
 * The refusals Re-publish can end (esv1 § 8.7): Mentor's list is older than, or not a continuation of,
 * what this computer accepted. Not `index_foreign_writer`: that is a copy of this computer.
 */
export const REPUBLISH_REFUSALS: ReadonlySet<string> = new Set([
  'index_rollback',
  'index_fork',
  'index_chain_break',
  'index_own_commit_missing',
  'index_device_regression',
]);

export type RepublishOutcome =
  | { status: 'done' }
  /** Mentor's list is accepted here now: nothing to re-publish. */
  | { status: 'not_needed' }
  | { status: 'cancelled' }
  /** Other computers kept committing; try again later. */
  | { status: 'busy' };

export interface EncryptedCloudSource extends SyncSource {
  snapshot(): CloudSnapshot | null;
  /** The last refusal code, from the first read on; null once an index was accepted. */
  refusal(): string | null;
  close(): void;
  // ── k-0858: run inside the scheduler's `suspend` (manage.ts); failures throw ──
  /** Reads Mentor's head and accepts it (§ 8.5). */
  accepted(): Promise<CloudAccepted>;
  /** An index commit that changes no paper: removed computers, new record hashes, or nothing (an "I moved" commit). */
  commitChange(change: Omit<NextIndexInput, 'upserts' | 'tombstones'>): Promise<void>;
  /** esv1 § 11.3: every paper and name re-sealed under a new VK, one switch-over on Mentor. */
  rekey(run: RekeyRun): Promise<RekeyOutcome>;
  /** esv1 § 8.7: Mentor's list went back; this computer's papers and Mentor's become one new list. `confirm`: the `republish` website confirmation. */
  republish(run: { confirm(): Promise<string | null> }): Promise<RepublishOutcome>;
}

/** Mentor's word for an object's size, when it is one: it only sets how long the download may take. */
const sizeOf = (size: unknown) => (typeof size === 'number' && size >= 0 ? size : undefined);

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_COMMIT_TRIES = 5;
/** Unanswered commits remembered; past it the oldest goes (a commit's proof nonce lives 5 minutes, so it can't land by then). */
const MAX_UNANSWERED = 100;
/** Papers one commit may name (Mentor docs/VAULT.md § 6). */
const MAX_COMMIT_PAPERS = 200;
/** Revision numbers tried for one upload when files left by a restore are in the way (`upload`). */
const MAX_TAKEN = 200;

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

  let stateStore = options.state;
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
  /** The commit `ownForgottenCommit` last failed to prove (its SHA-256): not asked again this session. */
  let unproven: string | null = null;

  let starting: Promise<void> | null = null;
  const start = () =>
    (starting ??= (async () => {
      const status = await core.status();
      if (!status.unlocked || !status.deviceId || !status.generation) throw new Stop('relock');
      generation = status.generation;
      deviceId = status.deviceId;
      const loaded = await stateStore.load();
      if (loaded && loaded.state.deviceId === status.deviceId) {
        kept = loaded;
      } else {
        // No state (or another device id's: a copied app folder, § 8.7): first sync, no base.
        await options.base.clear();
        kept = { state: emptyIndexState(status.deviceId, status.minGeneration ?? 1), acceptedAt: null };
        await stateStore.save(kept);
      }
    })().catch((error) => {
      starting = null;
      throw error;
    }));

  const state = (): IndexState => (kept ?? (() => { throw new Stop('relock'); })()).state;

  const saveState = async (next: IndexState, accepted: boolean, unanswered: SealedCommit[] = []) => {
    kept = {
      state: next,
      acceptedAt: accepted ? now() : (kept?.acceptedAt ?? null),
      ...(unanswered.length ? { unanswered } : {}),
      ...(kept?.whole !== undefined && kept.whole === next.revision ? { whole: kept.whole } : {}),
    };
    await stateStore.save(kept);
  };

  /** Every commit this computer sealed that no accepted index has settled yet, newest first. */
  const unsettled = (): SealedCommit[] => {
    const { pending } = state();
    return [...(pending ? [pending] : []), ...(kept?.unanswered ?? [])];
  };
  const saveUnsettled = (next: IndexState, accepted: boolean, commits: SealedCommit[]) =>
    saveState({ ...next, pending: commits[0] ?? null }, accepted, commits.slice(1));

  /**
   * § 8.3 step 4: durable before the swap, so a crash after it is recognised (rule 7). An earlier
   * commit with no answer stays beside it: it may have landed, or still land, in this one's place.
   */
  const aboutToCommit = ({ revision, sha256: sha }: SealedCommit) =>
    saveUnsettled(state(), false, [{ revision, sha256: sha }, ...unsettled()].slice(0, MAX_UNANSWERED));

  /** Mentor refused this one before it looked at the swap: it can't land. */
  const refusedCommit = (sha: string) => saveUnsettled(state(), false, unsettled().filter((c) => c.sha256 !== sha));

  /** An accepted index: it settles every commit at or below its revision (its `devices[me]` says which landed). */
  const took = async (out: AcceptOutput) => {
    // The papers of the index before: if the state can't be saved, the next step reads the index again.
    entries = null;
    await saveUnsettled(out.state, true, unsettled().filter((c) => c.revision > out.state.revision));
    entries = new Map(out.entries.map((e) => [e.key, e]));
    devices = Object.values(out.devices).filter((d) => !d.removed).length;
    lastAccepted = out;
    lastRefusal = null;
  };

  /** Puts sealed bytes at the object's next free revision (`putBlob` says when one is taken); that revision. */
  const upload = async (oid: string, sealed: { bytes: string; size: number }, at: number) => {
    for (let n = 0; n < MAX_TAKEN; n++) {
      const grant = await api.uploadGrant(oid, sealed.size, at);
      if ((await api.putBlob(grant, fromBase64(sealed.bytes))) === 'stored') return grant.revision;
    }
    throw new VaultApiError(409, 'upload_taken');
  };

  const download = async ({ url, size }: { url: string; size?: number }): Promise<Uint8Array<ArrayBuffer>> => {
    const bytes = await api.getBlob(url, sizeOf(size));
    if (!bytes) throw new Stop('server');
    return bytes;
  };

  /** The index object at one revision of Mentor's history, base64; null when Mentor doesn't have it. */
  async function indexAt(revision: number): Promise<string | null> {
    let at: { revision: number; size?: number; url: string } | undefined;
    try {
      at = (await api.index({ revision })).revisions.find((r) => r.revision === revision);
    } catch (error) {
      if (error instanceof VaultApiError && error.status === 404) return null;
      throw error;
    }
    const bytes = at ? await api.getBlob(at.url, sizeOf(at.size)) : null;
    return bytes ? toBase64(bytes) : null;
  }

  /**
   * Up to 1.0.1 a dropped answer could make this computer forget a commit of its own (k-1089): Mentor's
   * index then shows one under this device id that nothing here vouches for, and § 8.5 rule 7 refuses
   * every index from then on. The hash is gone, so the commit is proven by what is in it instead: it
   * directly follows the last accepted index, and the only thing it changes is one paper this computer
   * holds with exactly that content (or a removal of one it doesn't hold). Then it is returned as the
   * pending commit it was, and the core runs every rule on it. Anything else (a paper edited since, a
   * computer or password changed, more than one paper) is no proof: null, and the refusal stands.
   */
  async function ownForgottenCommit(s: IndexState): Promise<{ commit: SealedCommit; object: string } | null> {
    if (!options.heldHere || s.revision === 0) return null;
    const object = await indexAt(s.revision + 1);
    if (!object) return null;
    const commit = { revision: s.revision + 1, sha256: toHex(await sha256(fromBase64(object))) };
    if (commit.sha256 === unproven) return null;
    const accepted = await indexAt(s.revision);
    if (!accepted) return null;
    if ([object, accepted].some((o) => peekGeneration(fromBase64(o)) !== generation)) return null;
    const look = (state: IndexState, bytes: string, serverRevision: number) =>
      core.acceptIndex({ state, bytes, serverRevision, intermediates: [], daysSinceLastAccept: 0, pendingObject: null });
    let proven = false;
    try {
      const before = await look(s, accepted, s.revision);
      const after = await look({ ...s, pending: commit }, object, commit.revision);
      proven = after.state.myLastCommit === commit.revision && (await onlyOurs(before, after));
    } catch (error) {
      if (!(error instanceof VaultError)) throw error; // The line again: asked anew on the next sync.
    } finally {
      // The core builds the next index on the last one it opened: back to the accepted one, always.
      await look(s, accepted, s.revision).catch(() => undefined);
    }
    if (proven) return { commit, object };
    unproven = commit.sha256;
    return null;
  }

  /** Is all that `after` changes one paper, and is that this computer's own copy of it? */
  async function onlyOurs(before: AcceptOutput, after: AcceptOutput): Promise<boolean> {
    const rest = (out: AcceptOutput) =>
      JSON.stringify([
        Object.entries(out.devices)
          .filter(([id]) => id !== deviceId)
          .map(([id, d]) => [id, d.revision, d.removed === true])
          .sort(),
        out.devices[deviceId]?.removed === true,
        out.wraps.passwordWrap,
        out.wraps.codeWrap,
        out.state.minGeneration,
      ]);
    if (rest(before) !== rest(after)) return false;
    const was = new Map(before.entries.map((e) => [e.key, e]));
    const next = new Map(after.entries.map((e) => [e.key, e]));
    const same = (a?: PlainEntry, b?: PlainEntry) => a?.sha256 === b?.sha256 && a?.size === b?.size && a?.deleted === b?.deleted;
    const changed = [...new Set([...was.keys(), ...next.keys()])].filter((key) => !same(was.get(key), next.get(key)));
    if (changed.length > 1) return false;
    for (const key of changed) {
      const entry = next.get(key);
      if (!entry) return false;
      const held = await options.heldHere?.(key);
      if (entry.deleted) {
        if (held !== null || was.get(key)?.sha256 !== entry.sha256) return false;
        continue;
      }
      if (!held || held === 'unreadable') return false;
      const bytes = await fetchChecked(entry);
      if (!bytes) return false;
      const text = await core.openPaper(key, toBase64(bytes));
      try {
        if (contentOfText(text).hash !== held.hash) return false;
      } catch {
        return false;
      }
    }
    return true;
  }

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
    const bytes = await download(link);
    if (state() !== s) return refresh();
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
      else intermediates = await Promise.all(between.map(async (r) => toBase64(await download(r))));
    }
    let pendingObject: string | null = null;
    let claim = s;
    if (s.pending) {
      pendingObject = await indexAt(s.pending.revision).catch(() => null);
      // Which of this computer's unanswered commits is it? Only the claim is picked here: that it is
      // at that revision, with that hash, is still the core's to check (§ 8.5 rule 7).
      const inHand = new Set<string>();
      for (const object of [toBase64(bytes), ...(intermediates ?? []), ...(pendingObject ? [pendingObject] : [])]) {
        inHand.add(toHex(await sha256(fromBase64(object))));
      }
      claim = { ...s, pending: unsettled().find((c) => inHand.has(c.sha256)) ?? s.pending };
    }
    const served = {
      bytes: toBase64(bytes),
      serverRevision: link.revision,
      intermediates,
      daysSinceLastAccept: kept?.acceptedAt ? (now() - kept.acceptedAt) / DAY_MS : 0,
    };
    // Another job on this source (Settings → Storage) accepted or sealed an index while this one waited
    // for the network: what was read here belongs to the state before it, and saving that would take
    // this computer back past its own commit (k-1109). Read again.
    if (state() !== s) return refresh();
    try {
      let out: AcceptOutput;
      try {
        out = await core.acceptIndex({ state: claim, ...served, pendingObject });
      } catch (error) {
        if (!(error instanceof VaultError) || error.code !== 'index_foreign_writer') throw error;
        const own = await ownForgottenCommit(s);
        if (!own) throw error;
        out = await core.acceptIndex({ state: { ...s, pending: own.commit }, ...served, pendingObject: own.object });
      }
      if (state() !== s) return refresh();
      await took(out);
    } catch (error) {
      if (error instanceof VaultError && state() !== s) return refresh();
      if (error instanceof VaultError && error.code === 'index_foreign_writer' && s.revision === 0 && !s.pending && !renewed) {
        // This computer kept its key but lost its index state (app data cleared or restored):
        // its device id already has commits it can't vouch for. Like a missing keychain item
        // (esv1 § 8.7), it carries on as a new computer: a new device id, no state, no base.
        renewed = true;
        const fresh = await core.newDevice({ deviceName: options.deviceName?.() ?? 'Econ Studio' });
        await api.registerDevice(fresh.deviceId, fresh.deviceRecord);
        deviceId = fresh.deviceId;
        await options.base.clear();
        if (options.moveTo) {
          await stateStore.clear().catch(() => undefined);
          stateStore = options.moveTo(fresh.deviceId);
        }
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

  /**
   * § 6.6: a paper above the cap is not uploaded, and is that paper's own failure: as a refused
   * check it ended every run there, so no paper after it ever went up or came down (k-1109).
   */
  async function sealPaper(key: string, text: string) {
    // Sure without encoding it, and before 25 MB go to the key holder.
    if (text.length > MAX_DOCUMENT) throw new DocumentTooLarge();
    try {
      return await core.sealPaper(key, text);
    } catch (error) {
      if (error instanceof VaultError && error.code === 'too_large') throw new DocumentTooLarge();
      throw error;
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
    const bytes = await api.getBlob(url, entry.size);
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
    // The core seals on the index it opened last. If that isn't this state's, Mentor would still take
    // the result, and every computer would refuse it from then on: read again and seal anew.
    if (next.revision !== s.revision + 1) {
      await refresh();
      return 'lost';
    }
    const uploaded = await upload(await core.indexObjectId(), next, generation);
    await aboutToCommit(next);
    let landed: { indexRevision: number };
    try {
      landed = await api.commit({ expectRevision: s.revision, index: { revision: uploaded }, objects, deviceId });
    } catch (error) {
      if (error instanceof VaultApiError && error.status === 409 && error.code === 'conflict') {
        // Another index is at r + 1: another computer's, or an earlier commit of this one whose answer
        // was lost (this very commit too, sent twice by the network). The re-read index says which, and
        // only that settles what is pending.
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
    await took(out);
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
          const revision = await upload(sealed.objectId, sealed, start.generation);
          done.set(entry.key, { from: entry.sha256, sha256: sealed.sha256, size: sealed.size, objectId: sealed.objectId, revision });
          run.progress?.(++count, live.length);
        }
        const info = await api.getVault();
        const names = await core.rekeyDeviceNames(info.devices.map((d) => ({ deviceId: d.deviceId, name: d.name })));
        const papers = live.map((e) => {
          const d = done.get(e.key)!;
          return { key: e.key, sha256: d.sha256, size: d.size };
        });
        const index = await core.rekeySealIndex({ papers });
        if (index.revision !== state().revision + 1) {
          await refresh(); // As in `commit`: never an index sealed on another one than this state's.
          continue;
        }
        const indexUpload = await upload(index.objectId, index, start.generation);
        const s = state();
        await aboutToCommit(index);
        let landed: { generation: number; indexRevision: number };
        try {
          landed = await api.rekey(
            {
              generation: start.generation,
              expectRevision: s.revision,
              indexObjectId: index.objectId,
              index: { revision: indexUpload },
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
            await refresh();
            continue;
          }
          if (error instanceof VaultApiError && error.code === 'confirm_required' && confirms < 2) {
            // The confirmation ran out while the papers uploaded (10 minutes): ask once more.
            await refusedCommit(index.sha256);
            confirmToken = null;
            continue;
          }
          if (error instanceof VaultApiError && error.code === 'upload_missing') {
            await refusedCommit(index.sha256);
            done.clear();
            continue;
          }
          // Outcome unknown (the answer was lost). If Mentor's head is exactly the index this computer
          // sealed, the switch-over happened: take it, or the new backup code would never be shown.
          let head = await api.index().catch(() => null);
          for (let ask = 0; !head && ask < 2; ask++) {
            await new Promise((resolve) => setTimeout(resolve, options.pauseMs ?? 2000));
            head = await api.index().catch(() => null);
          }
          // Saying "nothing was changed" here would leave the teacher with a dead password and code.
          if (!head) return { status: 'unknown' };
          const top = head.revisions[head.revisions.length - 1];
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
        await took(out);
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

  /**
   * Does this computer hold every paper of the list just accepted? Asked before a run, so it is the
   * runs before that brought them. Only then may a re-publish speak for this list (esv1 § 8.7).
   */
  async function noteWhole(): Promise<void> {
    const { load } = options.base;
    const now = state();
    if (!load || !kept || kept.whole === now.revision) return;
    const held = new Map([...(await load.call(options.base)).values()].map((b) => [documentKey(b.id, b.place), b.revision]));
    for (const e of entries?.values() ?? []) if (!e.deleted && held.get(e.key) !== e.sha256) return;
    if (state() !== now) return;
    kept = { ...kept, whole: now.revision };
    await stateStore.save(kept);
  }

  /**
   * This computer's papers that Mentor's `head` lacks, as they go into the re-published list: under
   * their own key, or beside another version as the copy keep-both makes. Null: it can't bring every
   * paper of its last list, so it must not vouch for that list.
   */
  async function ownPapers(head: Map<string, PlainEntry>): Promise<OwnText[] | null> {
    const { base, ownText } = options;
    if (!base.load || !ownText || kept?.whole === undefined || kept.whole !== state().revision) return null;
    const bring: OwnText[] = [];
    for (const b of (await base.load()).values()) {
      const key = documentKey(b.id, b.place);
      const theirs = head.get(key);
      if (theirs?.sha256 === b.revision) continue;
      const theirHash = theirs ? await contentHash(theirs) : null;
      if (theirHash === b.hash) continue;
      const own = await ownText(key, theirs !== undefined);
      if (!own) return null;
      // The same as theirs since, or the same copy already put there by another computer.
      if (own.hash === theirHash || head.has(own.key)) continue;
      bring.push(own);
      if (bring.length > MAX_COMMIT_PAPERS) return null;
    }
    return bring;
  }

  /** The content hash of a paper Mentor serves as its entry says; null when it can't be read. */
  async function contentHash(entry: PlainEntry): Promise<string | null> {
    const bytes = await fetchChecked(entry);
    if (!bytes) return null;
    try {
      return contentOfText(await core.openPaper(entry.key, toBase64(bytes))).hash;
    } catch {
      return null;
    }
  }

  /** esv1 § 8.7 "Getting out of a refusal" (k-1132). Run while sync is held. */
  async function republish(run: { confirm(): Promise<string | null> }): Promise<RepublishOutcome> {
    try {
      await refresh();
      return { status: 'not_needed' };
    } catch (error) {
      if (!(error instanceof VaultError) || !REPUBLISH_REFUSALS.has(error.code)) throw error;
    }
    const token = await run.confirm();
    if (token === null) return { status: 'cancelled' };
    const blank = () => emptyIndexState(deviceId, state().minGeneration);
    for (let attempt = 0; attempt < MAX_COMMIT_TRIES; attempt++) {
      const s = state();
      const { revisions } = await api.index();
      const link = revisions[revisions.length - 1];
      if (!link) throw new Stop('untrusted');
      const head = toBase64(await download(link));
      // What it lists, by the core's own checks (§ 6.5, § 8.4) and against no state: nothing is accepted.
      const listed = await core.readIndex({ bytes: head });
      if (listed.devices[deviceId]?.removed) throw new Stop('removed');
      const own = await ownPapers(new Map(listed.entries.filter((e) => !e.deleted).map((e) => [e.key, e])));
      const upserts: NextIndexInput['upserts'] = [];
      const objects: { objectId: string; revision: number }[] = [];
      for (const { key, text } of own ?? []) {
        const sealed = await sealPaper(key, text);
        const objectId = await core.objectId(key);
        objects.push({ objectId, revision: await upload(objectId, sealed, generation) });
        upserts.push({ key, sha256: sealed.sha256, size: sealed.size });
      }
      const next = await core.sealRepublish({ state: s, head, serverRevision: link.revision, upserts, vouch: own !== null });
      const uploaded = await upload(await core.indexObjectId(), next, generation);
      await aboutToCommit(next);
      try {
        await api.commit({ expectRevision: link.revision, revision: next.revision, index: { revision: uploaded }, objects, deviceId }, token);
      } catch (error) {
        if (error instanceof VaultApiError && error.status === 409 && (error.code === 'conflict' || error.code === 'upload_missing')) continue;
        // No answer: it may have landed. Mentor's head says, or the next sync does (the commit stays pending).
        const top = error instanceof VaultNetworkError ? (await api.index().catch(() => null))?.revisions.at(-1) : undefined;
        const got = top?.revision === next.revision ? await api.getBlob(top.url).catch(() => null) : null;
        if (!got || toHex(await sha256(got)) !== next.sha256) throw error;
      }
      // No base before the new state: from here this is a first sync, which keeps both and never trashes.
      await options.base.clear();
      const out = await core.acceptIndex({
        state: { ...blank(), pending: { revision: next.revision, sha256: next.sha256 } },
        bytes: next.bytes,
        serverRevision: next.revision,
        intermediates: [],
        daysSinceLastAccept: 0,
        pendingObject: next.bytes,
      });
      await took(out);
      return { status: 'done' };
    }
    return { status: 'busy' };
  }

  const stem = (key: string) => classifyKey(key)?.stem;

  return {
    async list(): Promise<ListResult> {
      return guard(async () => {
        await refresh();
        if (lastAccepted?.devices[deviceId]?.removed) throw new Stop('removed');
        await noteWhole();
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
        const sealed = await sealPaper(key, text);
        const objectId = await core.objectId(key);
        let uploaded: number | null = null;
        for (let attempt = 0; attempt < MAX_COMMIT_TRIES; attempt++) {
          if ((live(key)?.sha256 ?? null) !== expectRevision) return { status: 'conflict' };
          uploaded ??= await upload(objectId, sealed, generation);
          let done: 'ok' | 'lost';
          try {
            done = await commit({ upserts: [{ key, sha256: sealed.sha256, size: sealed.size }], tombstones: [] }, [
              { objectId, revision: uploaded },
            ]);
          } catch (error) {
            if (error instanceof VaultApiError && error.code === 'upload_missing') {
              uploaded = null; // The paper's upload expired (24 h) or never landed: upload it again.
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
    republish,

    snapshot() {
      if (!kept || !entries) return null;
      return {
        revision: kept.state.revision,
        papers: [...entries.values()].filter((e) => !e.deleted).length,
        devices,
        lastRefusal,
      };
    },

    refusal: () => lastRefusal,

    close() {
      closed = true;
    },
  };
}
