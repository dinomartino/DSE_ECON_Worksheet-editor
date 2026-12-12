/**
 * esv1 error codes (docs/design/encrypted-cloud.md § 9). Every implementation reports the
 * same code for the same input; the frozen vectors in vectors/esv1/ assert them.
 */
export const VAULT_ERROR_CODES = [
  'truncated',
  'bad_magic',
  'bad_version',
  'newer_version',
  'bad_header',
  'bad_record',
  'wrong_kind',
  'wrong_vault',
  'wrong_object',
  'old_generation',
  'unknown_generation',
  'too_large',
  'empty_last_chunk',
  'commit_mismatch',
  'auth_failed',
  'bad_length',
  'bad_padding',
  'bad_password_text',
  'weak_kdf_settings',
  'kdf_settings_out_of_range',
  'wrong_password',
  'bad_code_format',
  'noncanonical_code',
  'bad_code_check',
  'wrong_code',
  'bad_key',
  'index_bad',
  'index_bad_entry',
  'index_newer_format',
  'index_generation_mismatch',
  'index_server_revision_mismatch',
  'index_rollback',
  'index_fork',
  'index_chain_break',
  'index_own_commit_missing',
  'index_foreign_writer',
  'index_device_regression',
  'pair_bad_point',
  'pair_commit_mismatch',
  'pair_bad_code_format',
  'pair_wrong_code',
  'pair_no_session',
  'pair_expired',
  'pair_bad_bundle',
] as const;

export type VaultErrorCode = (typeof VAULT_ERROR_CODES)[number];

/** A refusal with one of § 9's codes. The message never carries secrets or plaintext. */
export class VaultError extends Error {
  readonly code: VaultErrorCode;

  constructor(code: VaultErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'VaultError';
    this.code = code;
  }
}

/** Throws `VaultError(code)`. Written as a function so callers read as a guard. */
export function fail(code: VaultErrorCode, detail?: string): never {
  throw new VaultError(code, detail);
}
