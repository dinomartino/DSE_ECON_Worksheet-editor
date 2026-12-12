import { VaultError } from '@/vault/errors';
import { VaultApiError, type PairCancelReason, type PairingView, type PairRequestView, type VaultApi } from './api';
import type { VaultCore } from './core';
import type { VaultStateStore } from './state';

/**
 * Adding a computer by approval (k-0864, esv1 § 11.4, Mentor docs/VAULT.md § 14), without any
 * interface: the Storage tab's screens and the two-computer harness both drive these.
 *
 * - `joinByApproval`: the new computer N. A request, the first answer, code A shown, code N typed,
 *   only then the box: the key core opens it and joins with the device id it committed to.
 * - `approveComputer`: the computer A that holds the key. The open request, an answer, the reveal,
 *   code A typed, the box sent and code N shown, until N says it is done.
 *
 * Every cryptographic check is the key core's (`vault_pair_*`); Mentor is trusted for nothing but
 * relaying. Both sides poll Mentor every 2 s while they wait. Anything that ends a pairing on one
 * side tells Mentor (cancel, best effort) and the key core, so nothing is left half-done.
 */

const POLL_MS = 2000;
const LIFETIME_MS = 10 * 60_000;

export interface PairingOptions {
  signal?: AbortSignal;
  intervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/** How a pairing ended for the side that asks. */
type Ended =
  | { status: 'replaced' }
  | { status: 'stopped'; reason: string | null }
  | { status: 'expired' }
  | { status: 'cancelled' };

/** A pairing ended; `tell` is what Mentor doesn't know yet (null when Mentor ended it). */
class Stop extends Error {
  constructor(
    readonly ended: Ended,
    readonly tell: PairCancelReason | null = null,
  ) {
    super(ended.status);
  }
}

/** The errors that end a pairing, as this side words them: Mentor's refusals, or this side's own clock. */
function stopOf(error: unknown): Stop | null {
  if (error instanceof Stop) return error;
  if (error instanceof VaultApiError) {
    if (error.code === 'pair_replaced') return new Stop({ status: 'replaced' });
    if (error.code === 'pair_expired') return new Stop({ status: 'expired' });
    // The cloud's key changed, or it was started over, mid-pairing: Mentor ended it (wiped).
    if (error.code === 'pair_stale' || error.code === 'no_vault') return new Stop({ status: 'stopped', reason: 'stale' });
  }
  // The key core's own 600 s ran out before Mentor's: Mentor is told, so the other side stops waiting.
  if (error instanceof VaultError && error.code === 'pair_expired') return new Stop({ status: 'expired' }, 'expired');
  return null;
}

interface Poller {
  /** Polls the pairing until `ready` (or it ends). */
  until(ready: (p: PairingView) => boolean): Promise<PairingView>;
  /** Runs `work` (a teacher typing a code) while watching for the pairing to end. */
  whileWatching<T>(work: Promise<T>): Promise<T>;
}

function poller(api: VaultApi, pairId: string, options: PairingOptions, started: number): Poller {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = options.now ?? Date.now;
  const interval = options.intervalMs ?? POLL_MS;
  const check = async (): Promise<PairingView> => {
    if (options.signal?.aborted) throw new Stop({ status: 'cancelled' }, options.signal.reason === 'not_mine' ? 'not_mine' : 'cancelled');
    if (now() - started >= LIFETIME_MS) throw new Stop({ status: 'expired' }, 'expired');
    let view: PairingView;
    try {
      view = await api.pairStatus(pairId);
    } catch (error) {
      throw stopOf(error) ?? error;
    }
    if (view.status === 'cancelled') throw new Stop({ status: 'stopped', reason: view.cancelReason });
    if (view.status === 'replaced') throw new Stop({ status: 'replaced' });
    if (view.status === 'expired') throw new Stop({ status: 'expired' });
    return view;
  };
  return {
    async until(ready) {
      for (;;) {
        const view = await check();
        if (ready(view)) return view;
        await sleep(interval);
      }
    },
    async whileWatching(work) {
      let done = false;
      const watch = (async (): Promise<never> => {
        for (;;) {
          await sleep(interval);
          if (done) return new Promise<never>(() => {});
          await check();
        }
      })();
      try {
        return await Promise.race([work, watch]);
      } finally {
        done = true;
      }
    },
  };
}

/** Ends this side's pairing in the key core and tells Mentor why (best effort: it may be gone already). */
async function endBoth(api: VaultApi, core: VaultCore, pairId: string, reason: PairCancelReason | null): Promise<void> {
  await core.pairCancel({ pairId }).catch(() => {});
  if (reason) await api.pairCancel(pairId, reason).catch(() => {});
}

// ── The new computer ─────────────────────────────────────────────────────────────────

export type JoinOutcome =
  | { status: 'joined'; vaultId: string; deviceId: string }
  | { status: 'no_vault' }
  | { status: 'rate_limited'; retryAfterSeconds: number | null }
  /** N6: code N didn't match; nothing was received. */
  | { status: 'wrong_code' }
  /** N11: the box failed its checks, a key was refused, or the vault changed: nothing was kept. */
  | { status: 'failed' }
  | Ended;

export interface JoinDeps {
  api: VaultApi;
  core: VaultCore;
  /** The index state store of the joined computer (read once the core holds the key). */
  state: VaultStateStore;
  /** Clears the sync base of the joined computer's source before its seeded state is saved. */
  clearBase?: () => Promise<void>;
}

export interface JoinHooks {
  deviceName: string;
  /** N2: the request is out, waiting for an approver. */
  onWaiting?(pairId: string): void;
  /**
   * N3: show code A; resolve with code N as typed. Called again (`again` true) after a typed code that
   * wasn't six digits (not an attempt). It may never resolve if the pairing ends first.
   */
  codeN(codeA: string, again: boolean): Promise<string>;
  /** N4: code N matched; waiting for the box. */
  onReceiving?(): void;
}

/**
 * N (esv1 § 11.4.3 steps 1, 3, 6, 7; § 11.4.5): joins this computer to the account's vault with no
 * password. The box isn't asked for before code N matched, and the joined computer starts from the
 * approver's index as its state, with no sync base (its first sync keeps both copies).
 */
export async function joinByApproval(deps: JoinDeps, hooks: JoinHooks, options: PairingOptions = {}): Promise<JoinOutcome> {
  const { api, core } = deps;
  const now = options.now ?? Date.now;
  let info;
  try {
    info = await api.getVault();
  } catch (error) {
    if (error instanceof VaultApiError && error.code === 'no_vault') return { status: 'no_vault' };
    throw error;
  }
  const begun = await core.pairBegin({ vaultId: info.vaultId, generation: info.generation });
  const pairId = begun.pairId;
  const started = now();
  try {
    await api.pairStart({ pairId, vaultId: info.vaultId, generation: info.generation, deviceId: begun.deviceId, commitment: begun.commitment });
  } catch (error) {
    await endBoth(api, core, pairId, null);
    if (error instanceof VaultApiError && error.code === 'rate_limited') return { status: 'rate_limited', retryAfterSeconds: error.retryAfterSeconds };
    if (error instanceof VaultApiError && (error.code === 'pair_stale' || error.code === 'device_exists')) return { status: 'failed' };
    throw error;
  }
  hooks.onWaiting?.(pairId);
  const poll = poller(api, pairId, options, started);
  let reason: PairCancelReason | null = 'cancelled';
  try {
    // Step 3: the first answer, and never another.
    const answered = await poll.until((p) => p.answer !== null);
    let revealed;
    try {
      revealed = await core.pairReveal({ pairId, key: answered.answer!.key, deviceId: answered.answer!.deviceId });
    } catch (error) {
      if (stopOf(error)) throw error;
      reason = 'bad_message';
      return { status: 'failed' };
    }
    await api.pairReveal(pairId, revealed.key);
    // Step 6: code N, one attempt. A typed code that isn't six digits isn't one.
    let again = false;
    for (;;) {
      const typed = await poll.whileWatching(hooks.codeN(revealed.codeA, again));
      try {
        await core.pairCheckCode({ pairId, code: typed });
        break;
      } catch (error) {
        if (error instanceof VaultError && error.code === 'pair_bad_code_format') {
          again = true;
          continue;
        }
        if (error instanceof VaultError && error.code === 'pair_wrong_code') {
          reason = 'code_mismatch';
          return { status: 'wrong_code' };
        }
        throw error;
      }
    }
    hooks.onReceiving?.();
    // Step 7: only now the box.
    const sealed = await poll.until((p) => p.box !== null);
    let joined;
    try {
      joined = await core.pairFinish({ pairId, box: sealed.box!, deviceName: hooks.deviceName });
    } catch (error) {
      if (stopOf(error)) throw error;
      if (error instanceof Error && error.message === 'already_unlocked') throw error;
      reason = 'bad_message';
      return { status: 'failed' };
    }
    // Joined in the core, not kept yet. First the state the anchor seeds, with no base (esv1
    // § 11.4.5, § 8.7: a state without a key does no harm), then the name registered with the proof
    // key the core now holds, then keep. Anything failing on the way forgets the key again and tells
    // the approver, so nothing is left half-done.
    try {
      await deps.clearBase?.();
      if (joined.state) await deps.state.save({ state: joined.state, acceptedAt: now() });
      else await deps.state.clear();
      await api.registerDevice(joined.deviceId, joined.deviceRecord);
      await core.keep();
    } catch (error) {
      await deps.state.clear().catch(() => {});
      await core.forget().catch(() => {});
      reason = 'bad_message';
      throw error;
    }
    reason = null;
    await api.pairDone(pairId).catch(() => api.pairDone(pairId).catch(() => {}));
    return { status: 'joined', vaultId: joined.vaultId, deviceId: joined.deviceId };
  } catch (error) {
    const stop = stopOf(error);
    if (stop) {
      // Mentor ended it (nothing to tell), or this side did: closed by the teacher, or out of time.
      reason = stop.tell;
      return stop.ended;
    }
    throw error;
  } finally {
    if (reason !== null) await endBoth(api, core, pairId, reason);
    else await core.pairCancel({ pairId }).catch(() => {});
  }
}

// ── The computer that approves ────────────────────────────────────────────────────────

export type ApproveOutcome =
  /** A7: the new computer joined. */
  | { status: 'joined' }
  /** A5: this computer can't sync now, so it can't approve. */
  | { status: 'needs_sync' }
  /** A5: the request is for a newer key than this computer holds (a full key change elsewhere). */
  | { status: 'behind' }
  /** A12 */
  | { status: 'wrong_vault' }
  /** A8: another of the teacher's computers answered first. */
  | { status: 'taken' }
  /** A9 */
  | { status: 'not_mine' }
  /** A10: the new computer's key didn't match its commitment, or wasn't a valid key. */
  | { status: 'bad_reveal' }
  /** A6: code A didn't match; nothing was sent. */
  | { status: 'wrong_code' }
  /**
   * The key was sent (code A matched, the box posted), then the pairing ended before the new
   * computer said it had joined. Whoever was on the other side may hold the key: never "stopped".
   */
  | { status: 'unfinished' }
  | Ended;

export interface ApproveDeps {
  api: VaultApi;
  core: VaultCore;
  /**
   * Reads Mentor's head and accepts it, just before answering, so the anchor N starts from is the
   * latest index (esv1 § 11.4.2). Failing (offline, signed out, a key change elsewhere) = `needs_sync`.
   */
  freshen?: () => Promise<void>;
}

export interface ApproveHooks {
  /** A2: waiting for a request. */
  onWaiting?(): void;
  /** A3: the request, answered (its code is on the new computer's screen in a moment). */
  onRequest?(request: PairRequestView): void;
  /**
   * A3: resolve with code A as typed, or `'not_mine'`. Called again (`again` true) after a typed code
   * that wasn't six digits (not an attempt).
   */
  codeA(request: PairRequestView, again: boolean): Promise<string | 'not_mine'>;
  /** A4: approved; show code N. */
  onCodeN?(codeN: string): void;
}

/**
 * A (esv1 § 11.4.3 steps 2, 4, 5): answers the account's open request, checks the new computer's key
 * against its commitment, takes code A (one attempt) and only then sends the box. The key core must
 * have accepted an index in this app run (sync first); the anchor and password record come from it.
 */
export async function approveComputer(deps: ApproveDeps, hooks: ApproveHooks, options: PairingOptions = {}): Promise<ApproveOutcome> {
  const { api, core } = deps;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = options.now ?? Date.now;
  hooks.onWaiting?.();
  let request: PairRequestView | null = null;
  while (!request) {
    if (options.signal?.aborted) return { status: options.signal.reason === 'not_mine' ? 'not_mine' : 'cancelled' };
    request = await api.pairOpen();
    if (!request) await sleep(options.intervalMs ?? POLL_MS);
  }
  const pairId = request.pairId;
  // Hygiene before answering (Mentor is not trusted, so none of this is the protection the codes
  // are): a request for a device id the vault already has is refused (a new computer's id is fresh);
  // this computer's own device is pointed at this sign-in (Mentor takes answers only from the
  // sign-in a computer registered with, and a computer signed in again hasn't re-registered yet);
  // and the latest index is accepted, so the anchor is current.
  const wanted = request.deviceId;
  try {
    const own = (await core.status()).deviceId;
    const info = await api.getVault();
    if (info.devices.some((d) => d.deviceId === wanted)) return { status: 'bad_reveal' };
    const me = info.devices.find((d) => d.deviceId === own && !d.removed);
    if (!own || !me) return { status: 'needs_sync' };
    await api.registerDevice(own, me.name);
    await deps.freshen?.();
  } catch {
    // Offline, signed out, removed, or the head not accepted: this computer can't approve now.
    return { status: 'needs_sync' };
  }
  let answer;
  try {
    answer = await core.pairAnswer({
      pairId,
      vaultId: request.vaultId,
      generation: request.generation,
      deviceId: request.deviceId,
      commitment: request.commitment,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'pair_needs_sync') return { status: 'needs_sync' };
    if (error instanceof VaultError) {
      if (error.code === 'wrong_vault') return { status: 'wrong_vault' };
      if (error.code === 'unknown_generation') return { status: 'behind' };
      return { status: 'bad_reveal' };
    }
    throw error;
  }
  const started = now();
  let reason: PairCancelReason | null = 'cancelled';
  let sent = false;
  try {
    try {
      await api.pairAnswer(pairId, answer);
    } catch (error) {
      if (error instanceof VaultApiError && error.code === 'pair_taken') {
        reason = null;
        return { status: 'taken' };
      }
      throw error;
    }
    hooks.onRequest?.(request);
    const poll = poller(api, pairId, options, started);
    const revealed = await poll.until((p) => p.reveal !== null);
    try {
      await core.pairOpenReveal({ pairId, key: revealed.reveal!.key });
    } catch (error) {
      if (stopOf(error)) throw error;
      reason = 'bad_message';
      return { status: 'bad_reveal' };
    }
    let again = false;
    let approved;
    for (;;) {
      const typed = await poll.whileWatching(hooks.codeA(request, again));
      if (typed === 'not_mine') {
        reason = 'not_mine';
        return { status: 'not_mine' };
      }
      try {
        approved = await core.pairApprove({ pairId, code: typed });
        break;
      } catch (error) {
        if (error instanceof VaultError && error.code === 'pair_bad_code_format') {
          again = true;
          continue;
        }
        if (error instanceof VaultError && error.code === 'pair_wrong_code') {
          reason = 'code_mismatch';
          return { status: 'wrong_code' };
        }
        throw error;
      }
    }
    // From here the key may have left (a failed post may still have reached Mentor).
    sent = true;
    await api.pairBundle(pairId, approved.box);
    hooks.onCodeN?.(approved.codeN);
    // Nothing of the pairing is left in the key core; wait for the new computer to say it joined.
    await poll.until((p) => p.status === 'done');
    reason = null;
    return { status: 'joined' };
  } catch (error) {
    const stop = stopOf(error);
    if (stop) reason = stop.tell;
    if (sent) return { status: 'unfinished' };
    if (stop) return stop.tell === 'not_mine' ? { status: 'not_mine' } : stop.ended;
    throw error;
  } finally {
    if (reason !== null) await endBoth(api, core, pairId, reason);
    else await core.pairCancel({ pairId }).catch(() => {});
  }
}

