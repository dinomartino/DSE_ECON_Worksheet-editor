import { omit } from '@/model/omit';
import { toHex } from '@/vault/bytes';
import { VaultError } from '@/vault/errors';
import { sha256 } from '@/vault/kdf';
import { VaultApiError, VaultNetworkError, type ConfirmAction, type VaultApi, type VaultTries } from './api';
import { fromBase64, type UnlockInfo, type VaultCore } from './core';
import type { EncryptedCloudSource, RekeyOutcome, RepublishOutcome } from './source';

/**
 * Encrypted cloud, after setup (k-0858, PLAN § 4 and the § 3.6 table; esv1 § 11): the computers
 * list, change / forgot / leaked password, the backup code, remove a computer, a full key change,
 * start over, unlocking again after a key change made elsewhere, the records check and the 30-day
 * "Check you still remember it". No interface: Settings → Storage drives these, and the tests run
 * them against `tsCore.ts` and `fakeVaultServer.ts`.
 *
 * Anything that commits an index runs through `hold`, which pauses sync (the scheduler's `suspend`)
 * so the one live source's index state can't go stale under it.
 */

export interface ManageDeps {
  api: VaultApi;
  core: VaultCore;
  /** The source sync runs on (or one made for this when sync isn't running). */
  source(): EncryptedCloudSource;
  /** Runs `work` with sync paused. */
  hold<T>(work: () => Promise<T>): Promise<T>;
  /** A fresh website confirmation for one action (Mentor docs/VAULT.md § 4): its token, or null if not allowed. */
  confirm(action: ConfirmAction): Promise<string | null>;
  remember: RememberStore;
  deviceName(): string;
  now?: () => number;
}

// ── What this computer remembers per vault (not secret) ─────────────────────────────────

export interface VaultMemo {
  /** When the teacher last proved they remember the password (or turned the cloud on here). */
  checkedAt: number | null;
  /** "Don't ask again" for the 30-day check. */
  off: boolean;
  /** The key change this computer made: the first revision of that generation (who has moved since). */
  rekey: { generation: number; revision: number } | null;
  /**
   * SHA-256 of a record this computer gave Mentor that no index names yet: the line went between the
   * two steps (k-1109). `checkRecords` finishes it, once Mentor's record is seen to be this one.
   */
  owed?: { passwordWrap?: string; codeWrap?: string };
}

export interface RememberStore {
  load(vaultId: string): VaultMemo;
  save(vaultId: string, memo: VaultMemo): void;
}

const EMPTY_MEMO: VaultMemo = { checkedAt: null, off: false, rekey: null };

function readMemo(raw: unknown): VaultMemo {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_MEMO };
  const r = raw as Record<string, unknown>;
  const rekey = r.rekey as Record<string, unknown> | null | undefined;
  const owed = r.owed as Record<string, unknown> | null | undefined;
  const sha = (value: unknown) => (typeof value === 'string' && /^[0-9a-f]{64}$/.test(value) ? value : undefined);
  const passwordWrap = sha(owed?.passwordWrap);
  const codeWrap = sha(owed?.codeWrap);
  return {
    checkedAt: typeof r.checkedAt === 'number' && Number.isFinite(r.checkedAt) ? r.checkedAt : null,
    off: r.off === true,
    rekey:
      rekey && Number.isSafeInteger(rekey.generation) && Number.isSafeInteger(rekey.revision)
        ? { generation: rekey.generation as number, revision: rekey.revision as number }
        : null,
    ...(passwordWrap || codeWrap ? { owed: { ...(passwordWrap ? { passwordWrap } : {}), ...(codeWrap ? { codeWrap } : {}) } } : {}),
  };
}

/** `localStorage['econ-cloud-memo:<vaultId>']`; a value that doesn't read is the empty memo. */
export function localRememberStore(storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage): RememberStore {
  const key = (vaultId: string) => `econ-cloud-memo:${vaultId}`;
  return {
    load(vaultId) {
      try {
        return readMemo(JSON.parse(storage?.getItem(key(vaultId)) ?? 'null'));
      } catch {
        return { ...EMPTY_MEMO };
      }
    },
    save(vaultId, memo) {
      try {
        storage?.setItem(key(vaultId), JSON.stringify(memo));
      } catch {
        // Full or blocked storage: the check asks again sooner, nothing worse.
      }
    },
  };
}

export function memoryRememberStore(): RememberStore {
  const memos = new Map<string, VaultMemo>();
  return {
    load: (vaultId) => ({ ...(memos.get(vaultId) ?? EMPTY_MEMO) }),
    save: (vaultId, memo) => void memos.set(vaultId, { ...memo }),
  };
}

async function vaultIdOf(core: VaultCore): Promise<string> {
  const status = await core.status();
  if (!status.vaultId) throw new Error('No cloud storage key on this computer.');
  return status.vaultId;
}

async function updateMemo(d: ManageDeps, change: (memo: VaultMemo) => VaultMemo): Promise<void> {
  const vaultId = await vaultIdOf(d.core);
  d.remember.save(vaultId, change(d.remember.load(vaultId)));
}

const infoFrom = (u: { vaultId: string; generation: number; kdf: { memoryKib: number; passes: number; lanes: number; salt: string } }): UnlockInfo => ({
  vaultId: u.vaultId,
  generation: u.generation,
  kdf: { memoryKiB: u.kdf.memoryKib, passes: u.kdf.passes, lanes: u.kdf.lanes, salt: u.kdf.salt },
});

// ── Computers ───────────────────────────────────────────────────────────────────────

export interface ComputerRow {
  deviceId: string;
  /** null: the name doesn't open with this key (never shown as text). */
  name: string | null;
  lastSeenAt: string;
  removed: boolean;
  thisComputer: boolean;
  /** After a key change made here: has it moved to the new key (esv1 § 11.3 step 6)? null when unknown. */
  moved: boolean | null;
}

export interface CloudOverview {
  generation: number;
  hasCode: boolean;
  computers: ComputerRow[];
}

/** Settings → Storage's list. Names opened in the core; "moved" read from the index, not Mentor. */
export async function overview(d: ManageDeps): Promise<CloudOverview> {
  return d.hold(async () => {
    const accepted = await d.source().accepted();
    const info = await d.api.getVault();
    const names = await d.core.openDeviceNames(info.devices.map((x) => ({ deviceId: x.deviceId, name: x.name })));
    const memo = d.remember.load(await vaultIdOf(d.core));
    const rekey = memo.rekey && memo.rekey.generation === accepted.generation ? memo.rekey : null;
    const computers = info.devices.map((x, i): ComputerRow => {
      const inIndex = accepted.devices[x.deviceId];
      const removed = x.removed || inIndex?.removed === true;
      return {
        deviceId: x.deviceId,
        name: names[i] ?? null,
        lastSeenAt: x.lastSeenAt,
        removed,
        thisComputer: x.deviceId === accepted.deviceId,
        moved: rekey && !removed ? x.deviceId === accepted.deviceId || (inIndex?.revision ?? 0) >= rekey.revision : null,
      };
    });
    computers.sort((a, b) => Number(b.thisComputer) - Number(a.thisComputer) || Number(a.removed) - Number(b.removed));
    return { generation: accepted.generation, hasCode: info.hasCode, computers };
  });
}

// ── Password ────────────────────────────────────────────────────────────────────────

export type PasswordOutcome = { status: 'changed' } | { status: 'same' } | { status: 'wrong_current' } | { status: 'cancelled' } | { status: 'unknown' };

/** esv1 § 11.1 "Change": the same key, a new record. The current password is checked before anything leaves. */
export async function changePassword(d: ManageDeps, input: { current: string; next: string }): Promise<PasswordOutcome> {
  return d.hold(async () => {
    const info = infoFrom(await d.api.unlockInfo());
    const made = await d.core.newPasswordWrap({ password: input.next, current: input.current, info });
    if (made.status !== 'ok') return made;
    try {
      const sent = await sendRecord(d, 'passwordWrap', made.sha256, () =>
        d.api.setPassword({ passwordWrap: made.passwordWrap, passwordProof: made.passwordProof, currentProof: made.currentProof }),
      );
      if (sent === 'unknown') return { status: 'unknown' };
    } catch (error) {
      if (error instanceof VaultApiError && error.code === 'wrong_proof') return { status: 'wrong_current' };
      throw error;
    }
    await finishPassword(d, made.sha256);
    return { status: 'changed' };
  });
}

/**
 * "Forgot your cloud storage password?" on a computer that holds the key: a website confirmation
 * instead of the current password (Mentor `forgot_password`). Also the last step of unlocking by the
 * backup code (PLAN § 4: a code always leads to a new password).
 */
export async function forgotPassword(d: ManageDeps, input: { next: string }): Promise<PasswordOutcome> {
  return d.hold(async () => {
    const made = await d.core.newPasswordWrap({ password: input.next });
    if (made.status !== 'ok') return made;
    const token = await d.confirm('forgot_password');
    if (!token) return { status: 'cancelled' };
    const sent = await sendRecord(d, 'passwordWrap', made.sha256, () =>
      d.api.setPassword({ passwordWrap: made.passwordWrap, passwordProof: made.passwordProof }, token),
    );
    if (sent === 'unknown') return { status: 'unknown' };
    await finishPassword(d, made.sha256);
    return { status: 'changed' };
  });
}

type RecordKind = 'passwordWrap' | 'codeWrap';

const owe = (d: ManageDeps, kind: RecordKind, sha256: string) =>
  updateMemo(d, (m) => ({ ...m, owed: { ...m.owed, [kind]: sha256 } }));

const settle = (d: ManageDeps, kind: RecordKind) =>
  updateMemo(d, ({ owed, ...m }) => {
    const left = omit(owed ?? {}, kind);
    return Object.keys(left).length ? { ...m, owed: left } : m;
  });

const recordHash = async (record: string | null) => (record ? toHex(await sha256(fromBase64(record))) : null);

/**
 * Gives Mentor a new record. A lost answer is no failure yet: Mentor is asked which record it holds
 * (k-1109). 'unknown' only when it can't be asked either; then the next records check finds out.
 */
async function sendRecord(d: ManageDeps, kind: RecordKind, sha: string, send: () => Promise<void>): Promise<'sent' | 'unknown'> {
  try {
    await send();
    return 'sent';
  } catch (error) {
    if (!(error instanceof VaultNetworkError)) throw error;
    const now = await d.api.records().catch(() => null);
    if (!now) {
      await owe(d, kind, sha);
      return 'unknown';
    }
    if ((await recordHash(now[kind])) !== sha) throw error; // It never arrived: nothing was changed.
    return 'sent';
  }
}

/** The index names the record Mentor already took. If the line goes here the change still stands: finished later. */
async function nameRecord(d: ManageDeps, kind: RecordKind, sha: string): Promise<void> {
  await owe(d, kind, sha);
  try {
    await d.source().commitChange(kind === 'passwordWrap' ? { passwordWrap: sha } : { codeWrap: { sha256: sha } });
  } catch {
    return; // Still owed.
  }
  await settle(d, kind);
}

async function finishPassword(d: ManageDeps, sha256: string): Promise<void> {
  // Mentor holds the new record from here: this computer's copy follows at once, then the index
  // names it (esv1 § 8.2) so every computer's records check agrees.
  await d.core.adoptPasswordWrap();
  await nameRecord(d, 'passwordWrap', sha256);
  await updateMemo(d, (m) => ({ ...m, checkedAt: (d.now ?? Date.now)() }));
}

// ── Backup code ─────────────────────────────────────────────────────────────────────

export interface PendingCode {
  /** 28 characters in seven groups, for the recovery sheet. Shown once. */
  code: string;
  /** The two groups the teacher must type back (0-based), before the code is saved anywhere. */
  askGroups: [number, number];
  /** Saves it: Mentor gets the record, the index names it. Only after the type-back matched. */
  save(typed: [string, string]): Promise<'saved' | 'mismatch' | 'unknown'>;
}

/** Groups are compared as typed in a hurry: case, spaces and dashes don't matter; O/I/L are 0/1/1. */
export function sameGroup(typed: string, group: string): boolean {
  const norm = (s: string) => s.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return norm(typed) === norm(group);
}

/** esv1 § 11.2 "Print a new backup code": the code is made here, saved only once typed back. */
export async function newBackupCode(d: ManageDeps, pick: () => [number, number] = randomGroups): Promise<PendingCode> {
  const made = await d.core.newBackupCode();
  const groups = made.code.split('-');
  const askGroups = pick();
  return {
    code: made.code,
    askGroups,
    async save(typed) {
      if (!sameGroup(typed[0], groups[askGroups[0]] ?? '') || !sameGroup(typed[1], groups[askGroups[1]] ?? '')) return 'mismatch';
      return d.hold(async () => {
        const sent = await sendRecord(d, 'codeWrap', made.sha256, () => d.api.setCode({ codeWrap: made.codeWrap, codeProof: made.codeProof }));
        if (sent === 'unknown') return 'unknown';
        await nameRecord(d, 'codeWrap', made.sha256);
        return 'saved';
      });
    },
  };
}

function randomGroups(): [number, number] {
  const r = new Uint8Array(2);
  crypto.getRandomValues(r);
  const a = r[0] % 7;
  const b = (a + 1 + (r[1] % 6)) % 7;
  return a < b ? [a, b] : [b, a];
}

// ── Computers: remove ───────────────────────────────────────────────────────────────

/**
 * "Remove this computer": Mentor stops serving it, the index marks it removed. It still holds the
 * key, so the screen offers a full key change after (PLAN § 4, a stolen computer).
 */
export async function removeComputer(d: ManageDeps, deviceId: string): Promise<void> {
  await d.hold(async () => {
    const here = (await d.core.status()).deviceId;
    if (deviceId === here) throw new Error('This computer is turned off with Turn off, not removed.');
    try {
      await d.api.removeDevice(deviceId);
    } catch (error) {
      if (!(error instanceof VaultApiError && error.status === 404)) throw error;
    }
    await d.source().commitChange({ removeDevices: [deviceId] });
  });
}

// ── Full key change ─────────────────────────────────────────────────────────────────

/**
 * esv1 § 11.3: "My cloud storage password may have leaked", "My backup code may have been seen",
 * and after removing a lost computer. Always a new password; a new backup code if one existed.
 */
export async function changeKey(
  d: ManageDeps,
  input: { password: string; withCode: boolean; progress?: (done: number, total: number) => void },
): Promise<RekeyOutcome> {
  return d.hold(async () => {
    // § 11.3 step 4: always a new password, or a hostile Mentor that kept the old records could hand
    // a new computer the old generation's wrap, which would open with what the teacher types. Checked
    // on this computer's copy of the current record (fetched and matched against the index if missing).
    let same = await d.core.checkPassword(input.password);
    if (same === 'no_record') {
      await d.source().accepted();
      await d.core.adoptRecords(await d.api.records());
      same = await d.core.checkPassword(input.password);
    }
    if (same === 'ok') return { status: 'same' } as const;
    const out = await d.source().rekey({
      password: input.password,
      withCode: input.withCode,
      confirm: () => d.confirm('rekey'),
      progress: input.progress,
    });
    if (out.status === 'done') {
      await updateMemo(d, (m) => ({ ...m, checkedAt: (d.now ?? Date.now)(), rekey: { generation: out.generation, revision: out.revision } }));
    }
    return out;
  });
}

// ── Re-publish from this computer (k-1132) ──────────────────────────────────────────

/** esv1 § 8.7: Mentor's list went back (a restored database); this computer's papers and Mentor's become one new list. */
export async function republish(d: ManageDeps): Promise<RepublishOutcome> {
  return d.hold(() => d.source().republish({ confirm: () => d.confirm('republish') }));
}

// ── Unlocking again (a key change made on another computer) ─────────────────────────

export type UnlockAgainOutcome =
  | { status: 'unlocked' }
  | { status: 'wrong'; triesLeft: VaultTries | null }
  | { status: 'rate_limited'; retryAfterSeconds: number | null }
  | { status: 'locked' }
  /** A backup code with a typo: its check digits caught it here, nothing was sent (esv1 § 5.1). */
  | { status: 'mistyped' }
  /** Another computer removed this one: the screen offers Turn off on this computer. */
  | { status: 'removed' };

/**
 * After `relock` (esv1 § 11.3 step 6): the new password once. This computer keeps its device id,
 * index state and base (the old key stays, read-only, for the chain walk), then makes one index
 * commit that changes nothing, so the computer that made the change sees it has moved.
 */
export async function unlockAgain(d: ManageDeps, input: { password: string } | { code: string }): Promise<UnlockAgainOutcome> {
  return d.hold(async () => {
    const u = await d.api.unlockInfo();
    if (u.locked) return { status: 'locked' };
    const info = infoFrom(u);
    let wrap: string;
    try {
      if ('password' in input) {
        const proof = await d.core.unlockProof({ password: input.password, info, again: true });
        wrap = (await d.api.unlock(proof)).wrap;
      } else {
        const proof = await d.core.codeUnlockProof({ code: input.code, info: { vaultId: info.vaultId, generation: info.generation } });
        wrap = (await d.api.unlockCode(proof)).wrap;
      }
    } catch (error) {
      const tried = triedOutcome(error);
      if (tried) return tried;
      throw error;
    }
    let unlocked;
    try {
      unlocked =
        'password' in input
          ? await d.core.unlock({ wrap, deviceName: d.deviceName(), again: true })
          : await d.core.unlockByCode({ wrap, deviceName: d.deviceName(), again: true });
    } catch (error) {
      if (error instanceof VaultError && (error.code === 'wrong_password' || error.code === 'wrong_code')) return { status: 'wrong', triesLeft: null };
      throw error;
    }
    try {
      await d.api.registerDevice(unlocked.deviceId, unlocked.deviceRecord);
    } catch (error) {
      if (error instanceof VaultApiError && error.code === 'device_removed') return { status: 'removed' };
      throw error;
    }
    await d.core.keep();
    await d.source().commitChange({});
    await updateMemo(d, (m) => ({ ...m, checkedAt: (d.now ?? Date.now)() }));
    return { status: 'unlocked' };
  });
}

/** The same wording as setup (esv1 § 9): a wrong password or code says so with the tries left. */
export function triedOutcome(error: unknown): Extract<UnlockAgainOutcome, { status: 'wrong' | 'rate_limited' | 'locked' | 'mistyped' }> | null {
  if (error instanceof VaultError && (error.code === 'bad_code_format' || error.code === 'noncanonical_code' || error.code === 'bad_code_check')) {
    return { status: 'mistyped' };
  }
  if (!(error instanceof VaultApiError)) return null;
  if (error.code === 'wrong_proof') return { status: 'wrong', triesLeft: error.triesLeft };
  if (error.code === 'rate_limited') return { status: 'rate_limited', retryAfterSeconds: error.retryAfterSeconds };
  if (error.code === 'unlock_locked') return { status: 'locked' };
  return null;
}

// ── Start over ──────────────────────────────────────────────────────────────────────

/**
 * "Start over": deletes the vault on Mentor (after a website confirmation; Mentor keeps it 30 days
 * to undo by email) so a new one can be made. `forgetHere` then clears this computer.
 * `withProof`: this computer holds the key (Settings), else the unlock step (no key).
 */
export async function startOver(
  deps: Pick<ManageDeps, 'api' | 'confirm'>,
  input: { withProof: boolean; forgetHere: () => Promise<void> },
): Promise<'deleted' | 'cancelled'> {
  // Gone already (an earlier try whose answer was lost): what is left is to forget it here.
  const gone = (error: unknown) => error instanceof VaultApiError && error.code === 'no_vault';
  try {
    const token = await deps.confirm('delete');
    if (!token) return 'cancelled';
    await deleteIt(deps.api, token, input.withProof);
  } catch (error) {
    const lost = error instanceof VaultNetworkError && (await deps.api.getVault().then(() => false, gone));
    if (!gone(error) && !lost) throw error;
  }
  await input.forgetHere();
  return 'deleted';
}

async function deleteIt(api: VaultApi, token: string, withProof: boolean): Promise<void> {
  try {
    await api.deleteVault(token, withProof);
  } catch (error) {
    // Mentor lost the key that opens the proof key (its docs/VAULT.md § 13): Start over works without the proof,
    // and the confirmation is spent only on success, so the same one is used again.
    if (!(withProof && error instanceof VaultApiError && error.code === 'records_unreadable')) throw error;
    await api.deleteVault(token, false);
  }
}

// ── Records check ───────────────────────────────────────────────────────────────────

export interface RecordsCheck {
  /** Mentor's password record is the one the index names: the password works. */
  password: boolean;
  /** The backup code record is the one the index names (or both say none). */
  code: boolean;
}

/**
 * esv1 § 8.2: Mentor's records against the hashes in the accepted index. A mismatch means Mentor
 * would hand out a record no key holder set: "Your cloud storage password may not work any more".
 * A matching password record becomes this computer's copy (another computer changed it).
 */
export async function checkRecords(d: ManageDeps): Promise<RecordsCheck> {
  return d.hold(async () => {
    await d.source().accepted();
    const records = await d.api.records();
    const { owed } = d.remember.load(await vaultIdOf(d.core));
    for (const kind of ['passwordWrap', 'codeWrap'] as const) {
      const sha = owed?.[kind];
      if (!sha) continue;
      // Only the record made here and held there now; one replaced since is somebody else's to name.
      if ((await recordHash(records[kind])) === sha) await nameRecord(d, kind, sha);
      else await settle(d, kind);
    }
    return d.core.adoptRecords(records);
  });
}

// ── The 30-day remember check ───────────────────────────────────────────────────────

export const REMEMBER_DAYS = 30;

/** Is "Check you still remember it" due? Never without this computer's copy of the record. */
export async function rememberDue(d: Pick<ManageDeps, 'core' | 'remember' | 'now'>): Promise<boolean> {
  const status = await d.core.status();
  if (!status.vaultId || !status.passwordRecord) return false;
  const memo = d.remember.load(status.vaultId);
  if (memo.off) return false;
  const now = (d.now ?? Date.now)();
  if (memo.checkedAt === null) {
    // The first time it is seen: start the 30 days from today, not ask now.
    d.remember.save(status.vaultId, { ...memo, checkedAt: now });
    return false;
  }
  return now - memo.checkedAt >= REMEMBER_DAYS * 24 * 60 * 60 * 1000;
}

/** One Argon2id on this computer, nothing sent. A right answer restarts the 30 days. */
export async function checkRemember(d: Pick<ManageDeps, 'core' | 'remember' | 'now'>, password: string): Promise<'ok' | 'wrong' | 'no_record'> {
  const result = await d.core.checkPassword(password);
  if (result === 'ok') {
    const vaultId = await vaultIdOf(d.core);
    d.remember.save(vaultId, { ...d.remember.load(vaultId), checkedAt: (d.now ?? Date.now)() });
  }
  return result;
}

/** "Not now" (ask again in 30 days) or "Don't ask again". */
export async function skipRemember(d: Pick<ManageDeps, 'core' | 'remember' | 'now'>, forever: boolean): Promise<void> {
  const vaultId = await vaultIdOf(d.core);
  const memo = d.remember.load(vaultId);
  d.remember.save(vaultId, forever ? { ...memo, off: true } : { ...memo, checkedAt: (d.now ?? Date.now)() });
}

export async function setRememberOn(d: Pick<ManageDeps, 'core' | 'remember'>, on: boolean): Promise<void> {
  const vaultId = await vaultIdOf(d.core);
  d.remember.save(vaultId, { ...d.remember.load(vaultId), off: !on });
}

// ── Restoring Mentor's records after a lost VAULT_SEAL_KEY (k-0858, u-ks0v) ───────────

export type ResealOutcome =
  /** Mentor holds the records again. `hadCode`: the backup code stopped working (print a new one). */
  | { status: 'done'; hadCode: boolean }
  /** Not this computer's cloud storage password (checked here first: no try spent). */
  | { status: 'wrong'; triesLeft: VaultTries | null }
  | { status: 'rate_limited'; retryAfterSeconds: number | null }
  | { status: 'locked' }
  /** This computer keeps no copy of the current record (or not the one the index names). */
  | { status: 'no_record' }
  /** Mentor can open its records again: nothing to do. */
  | { status: 'not_needed' }
  | { status: 'cancelled' };

/**
 * Mentor docs/VAULT.md § 13: Mentor can't open the records it keeps, so this computer gives back exactly
 * what Mentor held (its copy of the current password record, the unlock proof, the proof key) with a
 * `reseal` website confirmation. The record goes only if its SHA-256 is the one the accepted index names
 * (esv1 § 8.2), so a stale copy is never planted. The code record can't be restored (no computer keeps it):
 * the index then says "no backup code" so every computer's records check agrees.
 */
export async function resealVault(d: ManageDeps, input: { password: string }): Promise<ResealOutcome> {
  return d.hold(async () => {
    const mine = await d.core.resealRecords(input.password);
    if (mine.status === 'wrong') return { status: 'wrong', triesLeft: null };
    if (mine.status === 'no_record') return mine;
    const accepted = await d.source().accepted();
    if (toHex(await sha256(fromBase64(mine.passwordWrap))) !== accepted.wraps.passwordWrap) return { status: 'no_record' };
    if ((await d.api.getVault()).recordsReadable === true) return { status: 'not_needed' };
    const token = await d.confirm('reseal');
    if (!token) return { status: 'cancelled' };
    try {
      await d.api.reseal(
        { generation: mine.generation, proofKey: mine.proofKey, passwordWrap: mine.passwordWrap, currentProof: mine.currentProof },
        token,
      );
    } catch (error) {
      if (error instanceof VaultApiError && error.code === 'records_readable') return { status: 'not_needed' };
      const tried = triedOutcome(error);
      if (tried && tried.status !== 'mistyped') return tried;
      throw error;
    }
    const hadCode = accepted.wraps.codeWrap !== null;
    if (hadCode) await d.source().commitChange({ codeWrap: { sha256: null } });
    return { status: 'done', hadCode };
  });
}
