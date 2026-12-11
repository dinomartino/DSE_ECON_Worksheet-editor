import { createMentorRelay } from '@/ai/mentor';
import { MENTOR } from '@/ai/mentorOrigin';
import { isDesktop, openExternal } from '@/platform';
import { deleteSecret, readSecret, writeSecret } from '@/platform/secrets';
import { desktopVaultCore } from '@/platform/vaultCore';
import { cloudTarget, setCloudTarget, type CloudTarget } from '@/sync/librarySync';
import { createBaseStore } from '@/sync/persistentBase';
import { subscribeSyncView } from '@/sync/syncView';
import pkg from '../../package.json';
import { VaultApiError, VaultNetworkError, createVaultApi, type ConfirmStart, type VaultApi } from './api';
import { setCloudView } from './cloudView';
import type { VaultCore } from './core';
import { ENCRYPTED_CLOUD_ENABLED } from './flag';
import { browserFetch } from './net';
import { confirmOnWebsite, createVault, unlockVault, type CreateOutcome, type UnlockOutcome } from './setup';
import { encryptedCloudSource, type EncryptedCloudSource } from './source';
import { createStateStore, type VaultStateStore } from './state';

/**
 * Encrypted cloud in the app (k-0857, PLAN § 4 and § 6): the live core, Mentor client and sign-in,
 * and the sync target handed to `librarySync.ts`. Desktop and develop builds only: EditorHost and
 * Settings → Storage load it with `import()` behind `ENCRYPTED_CLOUD_ENABLED`, so neither the web
 * bundle nor a release build reaches it (and the Rust commands refuse in a release build).
 *
 * Its own DSEcon Mentor sign-in (`ai:vault`, link scope `vault`), apart from the AI one, so a token
 * that does AI can't touch storage and the other way round.
 */

export interface CloudDeps {
  core: VaultCore;
  api: VaultApi;
  deviceName(): string;
}

function deviceLabel(): string {
  const ua = typeof navigator === 'undefined' ? '' : `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`;
  return /Win/i.test(ua) ? 'Econ Studio on Windows' : /Mac/i.test(ua) ? 'Econ Studio on Mac' : 'Econ Studio';
}

async function vaultToken(): Promise<string | null> {
  const read = await readSecret('ai:vault');
  return read.ok ? read.value : null;
}

let live: CloudDeps | undefined;

function liveDeps(): CloudDeps {
  if (!ENCRYPTED_CLOUD_ENABLED || !isDesktop()) throw new Error('Encrypted cloud is not in this build.');
  if (!live) {
    const core = desktopVaultCore();
    live = { core, api: createVaultApi({ api: MENTOR.api, token: vaultToken, core, send: browserFetch }), deviceName: deviceLabel };
  }
  return live;
}

/** The source id of a kept vault on this computer: a new vault or a new device id starts a fresh base. */
export const cloudSourceId = (vaultId: string, deviceId: string) => `vault:${vaultId}:${deviceId}`;

let current: EncryptedCloudSource | undefined;
let unwatch: (() => void) | undefined;

/** Publishes what the source last accepted (papers, computers) after every run. */
function watch(source: EncryptedCloudSource): void {
  unwatch?.();
  current = source;
  const publish = () => {
    const snap = current?.snapshot() ?? null;
    setCloudView({ on: true, papers: snap?.papers ?? null, computers: snap?.devices ?? null, refusal: snap?.lastRefusal ?? null });
  };
  unwatch = subscribeSyncView(publish);
  publish();
}

export function targetFor(deps: CloudDeps, vaultId: string, deviceId: string): CloudTarget {
  const sourceId = cloudSourceId(vaultId, deviceId);
  const state = createStateStore(sourceId);
  return {
    sourceId,
    source(base) {
      const source = encryptedCloudSource({ api: deps.api, core: deps.core, state, base, deviceName: deps.deviceName });
      watch(source);
      return source;
    },
    async forget() {
      await forgetHere(deps, sourceId);
    },
  };
}

/** Base, index state, key and vault sign-in on this computer; the cloud copy is left as it is. */
async function forgetHere(deps: CloudDeps, sourceId: string): Promise<void> {
  await createBaseStore(sourceId).clear();
  await createStateStore(sourceId).clear();
  await deps.core.forget();
  await deleteSecret('ai:vault').catch(() => undefined);
  unwatch?.();
  unwatch = undefined;
  current = undefined;
  setCloudView({ on: false, papers: null, computers: null, refusal: null });
}

/** For `startLibrarySync`: the target if this computer kept a vault key, else none. */
export async function keptCloudTarget(deps?: CloudDeps): Promise<CloudTarget | undefined> {
  if (!ENCRYPTED_CLOUD_ENABLED || !isDesktop()) return undefined;
  const d = deps ?? liveDeps();
  const status = await d.core.status();
  if (!status.kept || !status.vaultId || !status.deviceId) {
    setCloudView({ on: false });
    return undefined;
  }
  return targetFor(d, status.vaultId, status.deviceId);
}

// ── Setup steps, for the Storage tab's wizard ────────────────────────────

export type SignInOutcome = 'ok' | 'denied' | 'expired' | 'keychain' | 'cancelled' | 'failed';

/** Is there a vault sign-in on this computer (it may have expired: Mentor says so on use). */
export async function hasVaultSignIn(): Promise<boolean> {
  return (await vaultToken().catch(() => null)) !== null;
}

/**
 * DSEcon Mentor's link sign-in, asking only for the `vault` scope (Mentor docs/VAULT.md § 2).
 * `show` gets the code and the page, which is opened in the browser too.
 */
export async function signInForVault(show: (code: string, url: string) => void, signal: AbortSignal): Promise<SignInOutcome> {
  try {
    const relay = createMentorRelay();
    const start = await relay.startLink(
      { platform: 'desktop', deviceLabel: deviceLabel(), appVersion: pkg.version, scopes: ['vault'] },
      signal,
    );
    show(start.code, start.verifyUrl);
    await openExternal(start.verifyUrl).catch(() => undefined);
    for (;;) {
      if (Date.now() >= start.expiresAt) return 'expired';
      await sleep(start.intervalMs, signal);
      const poll = await relay.pollLink(start.pollToken, signal);
      if (poll.status === 'pending') {
        if (poll.retryAfterMs) await sleep(poll.retryAfterMs, signal);
        continue;
      }
      if (poll.status !== 'approved') return poll.status;
      const kept = await writeSecret('ai:vault', poll.token, { remember: true });
      return kept.ok ? 'ok' : 'keychain';
    }
  } catch {
    return signal.aborted ? 'cancelled' : 'failed';
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, ms);
    const stop = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', stop, { once: true });
  });
}

export type VaultCheck = 'exists' | 'none' | 'signed_out' | 'off' | 'offline' | 'failed';

/** After the sign-in: does this account have a vault (unlock) or not (create)? */
export async function checkVault(deps: CloudDeps = liveDeps()): Promise<VaultCheck> {
  try {
    await deps.api.getVault();
    return 'exists';
  } catch (error) {
    if (error instanceof VaultNetworkError) return 'offline';
    if (error instanceof VaultApiError) {
      if (error.code === 'no_vault') return 'none';
      if (error.status === 401 || error.status === 403) return 'signed_out';
      if (error.code === 'not_found' || error.status === 404) return 'off';
    }
    return 'failed';
  }
}

/** Setup: a fresh website confirm, then the vault made, its first index committed, and sync on. */
export async function createAndTurnOn(
  input: { password: string },
  show: (start: ConfirmStart) => void,
  making: () => void,
  signal: AbortSignal,
  deps: CloudDeps = liveDeps(),
): Promise<CreateOutcome | { status: 'denied' | 'expired' | 'cancelled' }> {
  // The state's source id is known only once the core has made the vault, so it is read then.
  const setupDeps = { api: deps.api, core: deps.core, state: deferredState(deps) };
  const confirm = await confirmOnWebsite(setupDeps, 'create', show, { signal });
  if (confirm.status !== 'approved') return { status: confirm.status };
  making();
  const out = await createVault(setupDeps, { password: input.password, deviceName: deps.deviceName(), confirm: confirm.token });
  if (out.status === 'created') await turnOn(deps);
  return out;
}

/** A computer joining: the Cloud storage password, then sync on. */
export async function unlockAndTurnOn(input: { password: string }, deps: CloudDeps = liveDeps()): Promise<UnlockOutcome> {
  const out = await unlockVault({ api: deps.api, core: deps.core, state: deferredState(deps) }, { password: input.password, deviceName: deps.deviceName() });
  if (out.status === 'unlocked') await turnOn(deps);
  return out;
}

/** A state store whose source id is read from the core when first used (after create/unlock). */
function deferredState(deps: CloudDeps): VaultStateStore {
  const resolve = async () => {
    const status = await deps.core.status();
    if (!status.vaultId || !status.deviceId) throw new Error('no vault key yet');
    return createStateStore(cloudSourceId(status.vaultId, status.deviceId));
  };
  return {
    load: async () => (await resolve()).load(),
    save: async (kept) => (await resolve()).save(kept),
    clear: async () => (await resolve()).clear(),
  };
}

async function turnOn(deps: CloudDeps): Promise<void> {
  const target = await keptCloudTarget(deps);
  if (target) await setCloudTarget(target);
}

/**
 * Settings → Turn off on this computer: sync stops, and this computer forgets the key, the index
 * state, the base and the vault sign-in. Papers here and the cloud copy are both left as they are.
 */
export async function turnOffHere(deps: CloudDeps = liveDeps()): Promise<void> {
  const target = cloudTarget();
  await setCloudTarget(undefined);
  const status = await deps.core.status().catch(() => null);
  const sourceId = target?.sourceId ?? (status?.vaultId && status.deviceId ? cloudSourceId(status.vaultId, status.deviceId) : null);
  if (sourceId) await forgetHere(deps, sourceId);
  else {
    await deps.core.forget();
    await deleteSecret('ai:vault').catch(() => undefined);
    setCloudView({ on: false, papers: null, computers: null, refusal: null });
  }
}
