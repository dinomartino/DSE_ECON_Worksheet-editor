import { createMentorRelay } from '@/ai/mentor';
import { MENTOR } from '@/ai/mentorOrigin';
import { isDesktop, openExternal } from '@/platform';
import { deleteSecret, readSecret, writeSecret } from '@/platform/secrets';
import { desktopVaultCore } from '@/platform/vaultCore';
import { cloudTarget, librarySync, setCloudTarget, type CloudTarget } from '@/sync/librarySync';
import { createBaseStore, followingBaseStore } from '@/sync/persistentBase';
import { localNamer } from '@/sync/localNamer';
import { readOwnText } from '@/sync/ownText';
import { readHeldAt } from '@/sync/snapshot';
import { SYNC_MESSAGES } from '@/sync/messages';
import { subscribeSyncView } from '@/sync/syncView';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { worksheetStore } from '@/storage';
import { useAppDialogs } from '@/store/appDialogs';
import { dismiss, notify } from '@/store/notices';
import pkg from '../../package.json';
import { VaultApiError, VaultNetworkError, createVaultApi, type ConfirmAction, type ConfirmStart, type VaultApi } from './api';
import { setCloudView } from './cloudView';
import type { VaultCore } from './core';
import { approveComputer, joinByApproval, type ApproveHooks, type ApproveOutcome, type JoinHooks, type JoinOutcome } from './pairing';
import { ENCRYPTED_CLOUD_ENABLED } from './flag';
import { browserFetch } from './net';
import * as manage from './manage';
import { confirmOnWebsite, createVault, unlockVault, unlockVaultByCode, type CodeUnlockOutcome, type CreateOutcome, type UnlockOutcome } from './setup';
import { REPUBLISH_REFUSALS, encryptedCloudSource, type EncryptedCloudSource, type RepublishOutcome } from './source';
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
  /** Ends a sign-in at Mentor (tests; else Mentor's own sign-out). */
  endSignIn?(token: string, signal: AbortSignal): Promise<'revoked' | 'failed'>;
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
    const refusal = current?.refusal() ?? null;
    setCloudView({
      on: true,
      papers: snap?.papers ?? null,
      computers: snap?.devices ?? null,
      refusal,
      republish: refusal !== null && REPUBLISH_REFUSALS.has(refusal),
    });
  };
  unwatch = subscribeSyncView(publish);
  publish();
}

export function targetFor(deps: CloudDeps, vaultId: string, deviceId: string): CloudTarget {
  const sourceId = cloudSourceId(vaultId, deviceId);
  let state = createStateStore(sourceId);
  /** The id in use: another once this computer has had to take a new device id (`moveTo`). */
  let at = sourceId;
  let following: ReturnType<typeof followingBaseStore> | undefined;
  return {
    get sourceId() {
      return at;
    },
    base: () => (following ??= followingBaseStore(at)),
    source(base) {
      const source = encryptedCloudSource({
        api: deps.api,
        core: deps.core,
        state,
        base,
        deviceName: deps.deviceName,
        moveTo(next) {
          at = cloudSourceId(vaultId, next);
          following?.follow(at);
          // Kept here too: a second source of this target must read the state of the id in use.
          return (state = createStateStore(at));
        },
        heldHere: (key) => readHeldAt(worksheetStore, key),
        ownText: (key, asCopy) => readOwnText(worksheetStore, localNamer(), key, asCopy),
      });
      watch(source);
      return source;
    },
    async forget() {
      await forgetHere(deps, at);
    },
  };
}

/** Whether this computer keeps a key, remembered outside the keychain for when that won't answer. */
const KEPT_FLAG = 'econ-cloud-kept';
const keptFlag = {
  get: () => {
    try {
      return globalThis.localStorage?.getItem(KEPT_FLAG) === '1';
    } catch {
      return false;
    }
  },
  set: (kept: boolean) => {
    try {
      if (kept) globalThis.localStorage?.setItem(KEPT_FLAG, '1');
      else globalThis.localStorage?.removeItem(KEPT_FLAG);
    } catch {
      // Storage blocked: only the words at a refused keychain are lost.
    }
  },
};

/** Base, index state, key and vault sign-in on this computer; the cloud copy is left as it is. */
async function forgetHere(deps: CloudDeps, sourceId: string): Promise<void> {
  await createBaseStore(sourceId).clear();
  await createStateStore(sourceId).clear();
  await deps.core.forget();
  keptFlag.set(false);
  const signIn = await takeSignIn();
  unwatch?.();
  unwatch = undefined;
  current = undefined;
  setCloudView({ on: false, papers: null, computers: null, refusal: null, republish: false });
  await endSignIn(deps, signIn);
}

/** How long Turn off waits to hear that Mentor ended the sign-in. */
const END_SIGN_IN_MS = 10_000;

type TakenSignIn = { token: string | null; unread: boolean };

/** The vault sign-in, taken off this computer; `unread`: the keychain would not say what it was. */
async function takeSignIn(): Promise<TakenSignIn> {
  const read = await readSecret('ai:vault').catch(() => ({ ok: false as const }));
  await deleteSecret('ai:vault').catch(() => undefined);
  return { token: read.ok ? read.value : null, unread: !read.ok };
}

/**
 * Ends that sign-in at Mentor too (k-1132), so a copy of it is worth nothing. After everything here is
 * forgotten: a slow or failing Mentor never keeps the cloud on. When it can't be confirmed, a notice
 * says where to end it, as the AI account's Sign out does.
 */
async function endSignIn(deps: CloudDeps, { token, unread }: TakenSignIn): Promise<void> {
  if (!token && !unread) return;
  const line = new AbortController();
  const timer = setTimeout(() => line.abort(), END_SIGN_IN_MS);
  const end = deps.endSignIn ?? ((t: string, signal: AbortSignal) => createMentorRelay().signOut(t, signal));
  const out = token ? await end(token, line.signal).catch(() => 'failed' as const) : 'failed';
  clearTimeout(timer);
  if (out === 'revoked') return;
  const text = resolveMessages(SYNC_MESSAGES, uiLanguage());
  notify({
    id: CLOUD_NOTICE_IDS.signIn,
    tone: 'warning',
    body: text.cloudSignInStays,
    actions: [{ label: text.openMentorAccount, run: () => void openExternal(MENTOR.buyUrl), primary: true }],
  });
}

/** For `startLibrarySync`: the target if this computer kept a vault key, else none. */
export async function keptCloudTarget(deps?: CloudDeps): Promise<CloudTarget | undefined> {
  if (!ENCRYPTED_CLOUD_ENABLED || !isDesktop()) return undefined;
  const d = deps ?? liveDeps();
  let status;
  try {
    status = await d.core.status();
  } catch (error) {
    // Known from the last start that the key is here: `librarySync.ts` says it could not be read.
    if (keptFlag.get()) throw Object.assign(new Error('The key on this computer could not be read.', { cause: error }), { cloudKept: true });
    throw error;
  }
  keptFlag.set(Boolean(status.kept && status.vaultId && status.deviceId));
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
 * state, the base and the vault sign-in, which Mentor is told to end (k-1132). Papers here and the cloud copy are both left as they are.
 */
export async function turnOffHere(deps: CloudDeps = liveDeps()): Promise<void> {
  const target = cloudTarget();
  await setCloudTarget(undefined);
  const status = await deps.core.status().catch(() => null);
  const sourceId = target?.sourceId ?? (status?.vaultId && status.deviceId ? cloudSourceId(status.vaultId, status.deviceId) : null);
  if (sourceId) await forgetHere(deps, sourceId);
  else {
    await deps.core.forget();
    keptFlag.set(false);
    const signIn = await takeSignIn();
    setCloudView({ on: false, papers: null, computers: null, refusal: null, republish: false });
    await endSignIn(deps, signIn);
  }
}

// ── Phase 5 (k-0858): after setup ────────────────────────────────────────────────────

/** Shows the website confirmation's code and page (the same inline step as setup). */
export type ShowConfirm = (start: ConfirmStart) => void;

const remember = manage.localRememberStore();

/** The live source (sync's own when it runs), else one made for this: the base is the cloud's. */
async function liveSource(deps: CloudDeps): Promise<EncryptedCloudSource> {
  if (current) return current;
  const target = cloudTarget() ?? (await keptCloudTarget(deps));
  if (!target) throw new Error('Encrypted cloud is off on this computer.');
  return target.source(target.base?.() ?? createBaseStore(target.sourceId)) as EncryptedCloudSource;
}

async function manageDeps(show: ShowConfirm, signal: AbortSignal | undefined, deps: CloudDeps = liveDeps()): Promise<manage.ManageDeps> {
  const source = await liveSource(deps);
  return {
    api: deps.api,
    core: deps.core,
    source: () => source,
    // Sync pauses (the scheduler's suspend) so nothing else commits an index meanwhile.
    hold: (work) => {
      const running = librarySync();
      return running && cloudTarget() ? running.suspend(work) : work();
    },
    confirm: async (action: ConfirmAction) => {
      const out = await confirmOnWebsite({ api: deps.api, core: deps.core, state: deferredState(deps) }, action, show, { signal });
      return out.status === 'approved' ? out.token : null;
    },
    remember,
    deviceName: deps.deviceName,
  };
}

const noConfirm: ShowConfirm = () => {
  throw new Error('This step needs no website confirmation.');
};

export async function cloudOverview(): Promise<manage.CloudOverview> {
  return manage.overview(await manageDeps(noConfirm, undefined));
}

export async function changeCloudPassword(input: { current: string; next: string }): Promise<manage.PasswordOutcome> {
  return manage.changePassword(await manageDeps(noConfirm, undefined), input);
}

export async function forgotCloudPassword(input: { next: string }, show: ShowConfirm, signal: AbortSignal): Promise<manage.PasswordOutcome> {
  return manage.forgotPassword(await manageDeps(show, signal), input);
}

export async function makeBackupCode(): Promise<manage.PendingCode> {
  return manage.newBackupCode(await manageDeps(noConfirm, undefined));
}

export async function removeCloudComputer(deviceId: string): Promise<void> {
  return manage.removeComputer(await manageDeps(noConfirm, undefined), deviceId);
}

export async function changeCloudKey(
  input: { password: string; withCode: boolean; progress?: (done: number, total: number) => void },
  show: ShowConfirm,
  signal: AbortSignal,
) {
  return manage.changeKey(await manageDeps(show, signal), input);
}

/** After a key change made on another computer (sync stopped with `relock`). */
export async function unlockCloudAgain(input: { password: string } | { code: string }): Promise<manage.UnlockAgainOutcome> {
  const out = await manage.unlockAgain(await manageDeps(noConfirm, undefined), input);
  if (out.status === 'unlocked') librarySync()?.trigger();
  return out;
}

/** A computer joining by the backup code; the screen asks for a new password next (`forgotCloudPassword`). */
export async function unlockByCodeAndTurnOn(input: { code: string }, deps: CloudDeps = liveDeps()): Promise<CodeUnlockOutcome> {
  const out = await unlockVaultByCode({ api: deps.api, core: deps.core, state: deferredState(deps) }, { code: input.code, deviceName: deps.deviceName() });
  if (out.status === 'unlocked') await turnOn(deps);
  return out;
}

/**
 * A new computer joining with no password (k-0864, esv1 § 11.4): code A shown, code N typed, the key received.
 * On `joined` sync is turned on, as after a password unlock.
 */
export async function joinByApprovalAndTurnOn(hooks: Omit<JoinHooks, 'deviceName'>, signal: AbortSignal, deps: CloudDeps = liveDeps()): Promise<JoinOutcome> {
  const out = await joinByApproval(
    {
      api: deps.api,
      core: deps.core,
      state: deferredState(deps),
      clearBase: async () => {
        const status = await deps.core.status();
        if (status.vaultId && status.deviceId) await createBaseStore(cloudSourceId(status.vaultId, status.deviceId)).clear();
      },
    },
    { ...hooks, deviceName: deps.deviceName() },
    { signal },
  );
  if (out.status === 'joined') await turnOn(deps);
  return out;
}

/** A set-up computer approving a new one: answers the account's open request (k-0864). */
export function approveCloudComputer(hooks: ApproveHooks, signal: AbortSignal, deps: CloudDeps = liveDeps()): Promise<ApproveOutcome> {
  return approveComputer(
    {
      api: deps.api,
      core: deps.core,
      // Accept Mentor's head just before answering; a failure here makes the flow say needs_sync.
      freshen: async () => {
        const d = await manageDeps(noConfirm, undefined, deps);
        await d.hold(async () => {
          await d.source().accepted();
        });
      },
    },
    hooks,
    { signal },
  );
}

/**
 * Start over: the vault deleted on Mentor (website confirmation), then this computer forgets it.
 * `withProof`: from Settings on a set-up computer; false from the unlock step (no key here).
 */
export async function startOverCloud(input: { withProof: boolean }, show: ShowConfirm, signal: AbortSignal, deps: CloudDeps = liveDeps()) {
  const confirm = async (action: ConfirmAction) => {
    const out = await confirmOnWebsite({ api: deps.api, core: deps.core, state: deferredState(deps) }, action, show, { signal });
    return out.status === 'approved' ? out.token : null;
  };
  return manage.startOver({ api: deps.api, confirm }, { withProof: input.withProof, forgetHere: () => turnOffHere(deps) });
}

/** Mentor lost VAULT_SEAL_KEY (its docs/VAULT.md § 13): give it back the records it held. */
export async function resealCloud(input: { password: string }, show: ShowConfirm, signal: AbortSignal): Promise<manage.ResealOutcome> {
  const out = await manage.resealVault(await manageDeps(show, signal), input);
  if (out.status === 'done') librarySync()?.trigger();
  return out;
}

/** Mentor's list went back to an earlier one (sync refused it): this computer's papers and Mentor's as one new list. */
export async function republishCloud(show: ShowConfirm, signal: AbortSignal): Promise<RepublishOutcome> {
  const out = await manage.republish(await manageDeps(show, signal));
  if (out.status === 'done' || out.status === 'not_needed') librarySync()?.trigger();
  return out;
}

export async function checkCloudRecords(): Promise<manage.RecordsCheck> {
  return manage.checkRecords(await manageDeps(noConfirm, undefined));
}

export async function cloudRememberDue(deps: CloudDeps = liveDeps()): Promise<boolean> {
  return manage.rememberDue({ core: deps.core, remember });
}

export async function checkCloudRemember(password: string, deps: CloudDeps = liveDeps()) {
  const out = await manage.checkRemember({ core: deps.core, remember }, password);
  if (out !== 'wrong') dismiss(CLOUD_NOTICE_IDS.remember);
  return out;
}

export async function skipCloudRemember(forever: boolean, deps: CloudDeps = liveDeps()): Promise<void> {
  await manage.skipRemember({ core: deps.core, remember }, forever);
  dismiss(CLOUD_NOTICE_IDS.remember);
}

export async function setCloudRememberOn(on: boolean, deps: CloudDeps = liveDeps()): Promise<void> {
  return manage.setRememberOn({ core: deps.core, remember }, on);
}

// ── Reminders while the app is open (k-0858) ─────────────────────────────────────────

export const CLOUD_NOTICE_IDS = { remember: 'cloud-remember', records: 'cloud-records', signIn: 'cloud-sign-in' } as const;

let checks: ReturnType<typeof setInterval> | undefined;

/**
 * From EditorHost when the app starts: a little after the first sync, and then once a day, the
 * records check (esv1 § 8.2) and the 30-day "Check you still remember it" (PLAN § 3.6), each a
 * notice that opens Settings → Storage, where the check itself happens. Quiet when the cloud is off
 * here or anything fails (offline, signed out): the next day tries again.
 */
export function scheduleCloudChecks(options: { firstAfterMs?: number; everyMs?: number } = {}): void {
  if (!ENCRYPTED_CLOUD_ENABLED || !isDesktop() || checks) return;
  const run = () => void runCloudChecks().catch(() => undefined);
  setTimeout(run, options.firstAfterMs ?? 90_000);
  checks = setInterval(run, options.everyMs ?? 24 * 60 * 60 * 1000);
}

export async function runCloudChecks(deps: CloudDeps = liveDeps()): Promise<void> {
  if (!cloudTarget()) return;
  const text = resolveMessages(SYNC_MESSAGES, uiLanguage());
  const open = () => useAppDialogs.getState().openSettings({ section: 'storage' });
  const records = await checkCloudRecords().catch(() => null);
  if (records && (!records.password || !records.code)) {
    notify({
      id: CLOUD_NOTICE_IDS.records,
      tone: 'warning',
      body: !records.password ? text.cloudRecordsMismatch : text.cloudCodeMismatch,
      actions: [{ label: text.openCloudStorage, run: open, primary: true }],
    });
  }
  if (await cloudRememberDue(deps).catch(() => false)) {
    notify({ id: CLOUD_NOTICE_IDS.remember, tone: 'info', body: text.cloudRememberDue, actions: [{ label: text.openCloudStorage, run: open }] });
  }
}
