import type { VaultCore } from '@/encryptedCloud/core';
import { VAULT_ERROR_CODES, VaultError, type VaultErrorCode } from '@/vault/errors';

/**
 * The desktop `VaultCore` (k-0857): one Tauri command per method (`src-tauri/src/vault_app.rs`), so
 * the vault key, the document keys and the proof key never enter the web page. Only text, sealed
 * bytes (base64), hex ids and index state cross. `@tauri-apps/*` is loaded with a dynamic
 * `import()` inside each call, never at the top level (`src/test/tauriImports.test.ts`).
 *
 * The shell's refusals are bare strings: one of esv1's codes (`wrong_password`, …) becomes a
 * `VaultError`; `off` (a release build: Encrypted cloud is not in it, u-y26t), `no_key`, `keychain: …` and anything else becomes a plain `Error`.
 */

const CODES: ReadonlySet<string> = new Set(VAULT_ERROR_CODES);

/** What a rejected `invoke` becomes. Never echoes arguments. */
export function vaultCoreError(raw: unknown): Error {
  const text = typeof raw === 'string' ? raw : raw instanceof Error ? raw.message : 'vault command failed';
  return CODES.has(text) ? new VaultError(text as VaultErrorCode) : new Error(text);
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  try {
    return await invoke<T>(command, args);
  } catch (raw) {
    throw vaultCoreError(raw);
  }
}

export function desktopVaultCore(): VaultCore {
  return {
    status: () => call('vault_status'),
    create: (input) => call('vault_create', { input }),
    unlockProof: (input) => call('vault_unlock_proof', { input }),
    unlock: (input) => call('vault_unlock', { input }),
    newDevice: (input) => call('vault_new_device', { input }),
    keep: () => call('vault_keep'),
    forget: () => call('vault_forget'),
    objectId: (key) => call('vault_object_id', { key }),
    indexObjectId: () => call('vault_index_object_id'),
    sealPaper: (key, text) => call('vault_seal_paper', { key, text }),
    openPaper: (key, bytes) => call('vault_open_paper', { key, bytes }),
    acceptIndex: (input) => call('vault_accept_index', { input }),
    sealNextIndex: (input) => call('vault_seal_next_index', { input }),
    readIndex: (input) => call('vault_read_index', { input }),
    sealRepublish: (input) => call('vault_seal_republish', { input }),
    requestProof: (input) => call('vault_request_proof', { input }),
    codeUnlockProof: (input) => call('vault_code_unlock_proof', { input }),
    unlockByCode: (input) => call('vault_unlock_by_code', { input }),
    openDeviceNames: (records) => call('vault_open_device_names', { records }),
    adoptRecords: (input) => call('vault_adopt_records', { input }),
    checkPassword: (password) => call('vault_check_password', { password }),
    resealRecords: (password) => call('vault_reseal_records', { password }),
    newPasswordWrap: (input) => call('vault_new_password_wrap', { input }),
    adoptPasswordWrap: () => call('vault_adopt_password_wrap'),
    newBackupCode: () => call('vault_new_backup_code'),
    beginRekey: (input) => call('vault_begin_rekey', { input }),
    rekeySealPaper: (key, text) => call('vault_rekey_seal_paper', { key, text }),
    rekeyDeviceNames: (records) => call('vault_rekey_device_names', { records }),
    rekeySealIndex: (input) => call('vault_rekey_seal_index', { input }),
    commitRekey: () => call('vault_commit_rekey'),
    cancelRekey: () => call('vault_cancel_rekey'),
    pairBegin: (input) => call('vault_pair_begin', { input }),
    pairReveal: (input) => call('vault_pair_reveal', { input }),
    pairCheckCode: (input) => call('vault_pair_check_code', { input }),
    pairFinish: (input) => call('vault_pair_finish', { input }),
    pairAnswer: (input) => call('vault_pair_answer', { input }),
    pairOpenReveal: (input) => call('vault_pair_open_reveal', { input }),
    pairApprove: (input) => call('vault_pair_approve', { input }),
    pairCancel: (input) => call('vault_pair_cancel', { input }),
  };
}
