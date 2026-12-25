import { VaultError } from '@/vault/errors';
import { emptyIndexState } from '@/vault/index';
import { VaultApiError, type ConfirmAction, type ConfirmStart, type VaultApi, type VaultTries } from './api';
import { fromBase64, type VaultCore } from './core';
import type { VaultStateStore } from './state';

/**
 * The steps of turning Encrypted cloud on (k-0857, PLAN § 4 "Setting up" and "Adding a computer"),
 * without any interface: the Storage tab's wizard and the two-computer harness both drive these.
 *
 * First computer: `confirmOnWebsite('create')` → `createVault` (VK made in the core, the records sent,
 * the empty first index committed, the key kept in the keychain only once Mentor has the vault).
 * A computer for a vault that exists: `unlockVault` with the Cloud storage password.
 */

export interface SetupDeps {
  api: VaultApi;
  core: VaultCore;
  state: VaultStateStore;
  sleep?: (ms: number) => Promise<void>;
}

export type ConfirmOutcome = { status: 'approved'; token: string } | { status: 'denied' | 'expired' | 'cancelled' };

/**
 * A fresh website sign-in for one action (Mentor docs/VAULT.md § 4): `show` gets the code and the
 * page to open; then this polls until the teacher allows it there (or it ends).
 */
export async function confirmOnWebsite(
  deps: SetupDeps,
  action: ConfirmAction,
  show: (start: ConfirmStart) => void,
  options: { signal?: AbortSignal; intervalMs?: number; timeoutMs?: number } = {},
): Promise<ConfirmOutcome> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const start = await deps.api.confirmStart(action);
  show(start);
  const until = Date.now() + (options.timeoutMs ?? 10 * 60_000);
  while (Date.now() < until) {
    if (options.signal?.aborted) return { status: 'cancelled' };
    const status = await deps.api.confirmStatus(start.token);
    if (status === 'approved') return { status: 'approved', token: start.token };
    if (status === 'denied') return { status: 'denied' };
    if (status === 'expired' || status === 'used') return { status: 'expired' };
    await sleep(options.intervalMs ?? 3000);
  }
  return { status: 'expired' };
}

export type CreateOutcome = { status: 'created'; vaultId: string } | { status: 'exists' } | { status: 'confirm_again' };

/** Makes the vault (esv1 § 3, Mentor `POST /vault`), commits revision 1 (no papers yet) and keeps the key. */
export async function createVault(
  deps: SetupDeps,
  input: { password: string; deviceName: string; confirm: string },
): Promise<CreateOutcome> {
  const { api, core } = deps;
  const created = await core.create({ password: input.password, deviceName: input.deviceName });
  try {
    await api.createVault(
      {
        vaultId: created.vaultId,
        indexObjectId: created.indexObjectId,
        proofKey: created.proofKey,
        passwordWrap: created.passwordWrap,
        passwordProof: created.passwordProof,
        device: { deviceId: created.deviceId, name: created.deviceRecord },
      },
      input.confirm,
    );
  } catch (error) {
    await core.forget();
    if (error instanceof VaultApiError && error.code === 'vault_exists') return { status: 'exists' };
    if (error instanceof VaultApiError && error.code === 'confirm_required') return { status: 'confirm_again' };
    throw error;
  }
  // From here Mentor holds the vault: keep the key first, so a crash leaves a computer that can finish.
  await core.keep();
  await commitFirstIndex(deps, created.deviceId, created.generation);
  return { status: 'created', vaultId: created.vaultId };
}

/** Revision 1 with no entries, accepted at once, so every later computer finds a real index. */
export async function commitFirstIndex(deps: SetupDeps, deviceId: string, generation: number): Promise<void> {
  const { api, core, state } = deps;
  const first = await core.sealNextIndex({ upserts: [], tombstones: [] });
  const grant = await api.uploadGrant(await core.indexObjectId(), first.size, generation);
  await api.putBlob(grant, fromBase64(first.bytes));
  const pending = { ...emptyIndexState(deviceId, generation), pending: { revision: first.revision, sha256: first.sha256 } };
  await state.save({ state: pending, acceptedAt: null });
  const landed = await api.commit({ expectRevision: 0, index: { revision: grant.revision }, objects: [], deviceId });
  const out = await core.acceptIndex({
    state: pending,
    bytes: first.bytes,
    serverRevision: landed.indexRevision,
    intermediates: [],
    daysSinceLastAccept: 0,
    pendingObject: first.bytes,
  });
  await state.save({ state: out.state, acceptedAt: Date.now() });
}

export type UnlockOutcome =
  | { status: 'unlocked'; vaultId: string }
  | { status: 'wrong'; triesLeft: VaultTries | null }
  | { status: 'rate_limited'; retryAfterSeconds: number | null }
  | { status: 'locked' }
  | { status: 'no_vault' };

/**
 * A computer joining a vault (PLAN § 4 "Adding a computer", esv1 § 4.5): Mentor's settings and
 * salt → the unlock proof → the wrap → VK in the core → this computer's name → kept. A wrong
 * password is said plainly with the tries left this hour; nothing else changes.
 */
export async function unlockVault(deps: SetupDeps, input: { password: string; deviceName: string }): Promise<UnlockOutcome> {
  const { api, core } = deps;
  let info;
  try {
    info = await api.unlockInfo();
  } catch (error) {
    if (error instanceof VaultApiError && error.code === 'no_vault') return { status: 'no_vault' };
    throw error;
  }
  if (info.locked) return { status: 'locked' };
  const proof = await core.unlockProof({
    password: input.password,
    info: {
      vaultId: info.vaultId,
      generation: info.generation,
      kdf: { memoryKiB: info.kdf.memoryKib, passes: info.kdf.passes, lanes: info.kdf.lanes, salt: info.kdf.salt },
    },
  });
  let wrap: string;
  try {
    wrap = (await api.unlock(proof)).wrap;
  } catch (error) {
    if (error instanceof VaultApiError) {
      if (error.code === 'wrong_proof') return { status: 'wrong', triesLeft: error.triesLeft };
      if (error.code === 'rate_limited') return { status: 'rate_limited', retryAfterSeconds: error.retryAfterSeconds };
      if (error.code === 'unlock_locked') return { status: 'locked' };
    }
    throw error;
  }
  let unlocked;
  try {
    unlocked = await core.unlock({ wrap, deviceName: input.deviceName });
  } catch (error) {
    // Mentor released a record the password doesn't open: worded as a wrong password (esv1 § 9).
    if (error instanceof VaultError && error.code === 'wrong_password') return { status: 'wrong', triesLeft: null };
    throw error;
  }
  await registerAndKeep(api, core, unlocked);
  await deps.state.clear();
  return { status: 'unlocked', vaultId: unlocked.vaultId };
}

/**
 * Mentor lists this computer, then the key is kept here. If either fails the key doesn't stay in
 * memory: half unlocked, asking for approval on another computer would answer "already unlocked"
 * until a restart (k-1109).
 */
async function registerAndKeep(api: VaultApi, core: VaultCore, unlocked: { deviceId: string; deviceRecord: string }): Promise<void> {
  try {
    await api.registerDevice(unlocked.deviceId, unlocked.deviceRecord);
    await core.keep();
  } catch (error) {
    // Only what this try unlocked: a key this computer already kept is never dropped here.
    const kept = await core.status().then((status) => status.kept, () => true);
    if (!kept) await core.forget().catch(() => undefined);
    throw error;
  }
}

export type CodeUnlockOutcome = UnlockOutcome | { status: 'mistyped' } | { status: 'no_code' };

/**
 * A computer joining by the backup code (PLAN § 4 "Forgot your cloud storage password?" on a
 * computer with no key; esv1 § 5.4). A typo is caught by the check digits before anything is sent.
 * The screen then asks for a new password at once (`manage.ts` `forgotPassword`): a code always
 * leads to one.
 */
export async function unlockVaultByCode(deps: SetupDeps, input: { code: string; deviceName: string }): Promise<CodeUnlockOutcome> {
  const { api, core } = deps;
  let info;
  try {
    info = await api.unlockInfo();
  } catch (error) {
    if (error instanceof VaultApiError && error.code === 'no_vault') return { status: 'no_vault' };
    throw error;
  }
  if (info.locked) return { status: 'locked' };
  if (!info.hasCode) return { status: 'no_code' };
  let proof: string;
  try {
    proof = await core.codeUnlockProof({ code: input.code, info: { vaultId: info.vaultId, generation: info.generation } });
  } catch (error) {
    if (error instanceof VaultError && (error.code === 'bad_code_format' || error.code === 'noncanonical_code' || error.code === 'bad_code_check')) {
      return { status: 'mistyped' };
    }
    throw error;
  }
  let wrap: string;
  try {
    wrap = (await api.unlockCode(proof)).wrap;
  } catch (error) {
    if (error instanceof VaultApiError) {
      if (error.code === 'wrong_proof') return { status: 'wrong', triesLeft: error.triesLeft };
      if (error.code === 'rate_limited') return { status: 'rate_limited', retryAfterSeconds: error.retryAfterSeconds };
      if (error.code === 'unlock_locked') return { status: 'locked' };
      if (error.code === 'no_code') return { status: 'no_code' };
    }
    throw error;
  }
  let unlocked;
  try {
    unlocked = await core.unlockByCode({ wrap, deviceName: input.deviceName });
  } catch (error) {
    if (error instanceof VaultError && error.code === 'wrong_code') return { status: 'wrong', triesLeft: null };
    throw error;
  }
  await registerAndKeep(api, core, unlocked);
  await deps.state.clear();
  return { status: 'unlocked', vaultId: unlocked.vaultId };
}
