import type { IndexState } from '@/vault/index';
import type { KdfSettings } from '@/vault/password';

/**
 * The key-holding half of Encrypted cloud (k-0857, PLAN § 3.1 / § 6). Everything that needs the
 * vault key VK, a document key DK or the proof key happens behind this interface; the page side
 * (`source.ts`, `setup.ts`) only moves sealed bytes, plain index state and ids.
 *
 * Two implementations, one contract:
 * - the app: Rust behind Tauri commands (`src-tauri/src/vault_app.rs`, called by
 *   `src/platform/vaultCore.ts`), so VK never enters the web page;
 * - `tsCore.ts`: the same over `src/vault/` (WebCrypto), for tests and the two-computer harness.
 *
 * Bytes cross as base64 (standard alphabet, padded); ids and hashes as lower-case hex. Every
 * refusal is a `VaultError` (`src/vault/errors.ts`) with the spec's code; the Rust side's error
 * strings are those codes too (`vaultCoreError`).
 */

/** What the core holds now. `unlocked`: a VK is in memory (from the keychain, a create or an unlock). */
export interface CoreStatus {
  unlocked: boolean;
  /** Kept in this computer's keychain (`keep`), not only in memory. */
  kept: boolean;
  vaultId?: string;
  generation?: number;
  deviceId?: string;
  minGeneration?: number;
  /**
   * This computer holds a copy of the current password record (k-0858), so it can run the 30-day
   * "Check you still remember it" on its own and refuse a new password equal to the current one.
   */
  passwordRecord?: boolean;
}

/** A sealed object or record, ready to upload. */
export interface Sealed {
  /** base64 */
  bytes: string;
  /** SHA-256 of `bytes`, hex. */
  sha256: string;
  size: number;
}

/** A new vault, made in memory by `create` (nothing kept until `keep`). Fields are what `POST /vault` takes. */
export interface CreatedVault {
  vaultId: string;
  generation: number;
  deviceId: string;
  indexObjectId: string;
  /** The proof key, hex: crosses the wire once per generation (esv1 § 3.5). */
  proofKey: string;
  /** ESPW record, base64. */
  passwordWrap: string;
  passwordProof: string;
  /** ESDN record of this computer's name, base64. */
  deviceRecord: string;
}

/** What Mentor tells a new computer (`GET /vault/unlock`). */
export interface UnlockInfo {
  vaultId: string;
  generation: number;
  kdf: KdfSettings & { salt: string };
}

export interface UnlockedVault {
  vaultId: string;
  generation: number;
  deviceId: string;
  /** ESDN record of this computer's name, base64, for `POST /vault/devices`. */
  deviceRecord: string;
}

/** One index entry as the page needs it: no key material. */
export interface PlainEntry {
  key: string;
  objectId: string;
  sha256: string;
  size: number;
  deleted: boolean;
}

export interface AcceptInput {
  state: IndexState;
  /** The head index object, base64. */
  bytes: string;
  /** Mentor's label for it. */
  serverRevision: number;
  /** Every index object between the last accepted revision and this one, oldest first; null = Mentor no longer has them. */
  intermediates: string[] | null;
  daysSinceLastAccept: number;
  /** The index object at `state.pending.revision`, when there is a pending commit and Mentor still has it (§ 8.5 rule 7). */
  pendingObject: string | null;
}

export interface AcceptOutput {
  state: IndexState;
  revision: number;
  sha256: string;
  entries: PlainEntry[];
  devices: Record<string, { revision: number; removed?: boolean }>;
  /** SHA-256 hex of the records a VK holder set (esv1 § 8.2): what Mentor's records must hash to. */
  wraps: { passwordWrap: string; codeWrap: string | null };
  note: 'chain_gap' | null;
}

export interface NextIndexInput {
  /** Papers written: the object id is computed in the core from the key. */
  upserts: { key: string; sha256: string; size: number }[];
  tombstones: string[];
  /** "Remove this computer" (esv1 § 8.2): these device ids get `removed: true`. */
  removeDevices?: string[];
  /** SHA-256 hex of a new ESPW record (a password change, § 11.1). */
  passwordWrap?: string;
  /** A new ESCW record's SHA-256 hex, or `{ sha256: null }` for no backup code (§ 11.2). */
  codeWrap?: { sha256: string | null };
}

/** Re-publish from this computer (esv1 § 8.7). */
export interface RepublishInput {
  state: IndexState;
  /** Mentor's head index object, base64, and Mentor's label for it. */
  head: string;
  serverRevision: number;
  /** This computer's papers that Mentor's list lacks. */
  upserts: NextIndexInput['upserts'];
  /**
   * This computer holds every paper of its last accepted list, and what Mentor's lacks is in `upserts`:
   * only then may the new list follow on from its own and speak for the commits it has seen.
   */
  vouch: boolean;
}

/** A new password record for the same VK (esv1 § 11.1), held in the core until `adoptPasswordWrap`. */
export type NewPasswordWrap =
  | {
      status: 'ok';
      /** ESPW, base64. */
      passwordWrap: string;
      /** Its unlock proof, hex (Mentor keeps a peppered hash). */
      passwordProof: string;
      /** SHA-256 of the record, hex, for the index. */
      sha256: string;
      /** The current password's unlock proof, hex: present when `current` was given (Mentor checks it). */
      currentProof?: string;
    }
  /** The new password opens the current record: refused (§ 11.1). */
  | { status: 'same' }
  /** `current` doesn't open this computer's copy of the current record. Nothing was sent anywhere. */
  | { status: 'wrong_current' };

/** A new backup code for the current VK (esv1 § 11.2). The code text is for the teacher to print, once. */
export interface NewBackupCode {
  /** 28 characters in seven groups (`7KBV-38P8-…`), esv1 § 5.1. */
  code: string;
  /** ESCW, base64. */
  codeWrap: string;
  codeProof: string;
  sha256: string;
}

/** A full key change, step 2 (esv1 § 11.3): the pending generation's records, before anything changes on Mentor. */
export interface RekeyStart {
  generation: number;
  indexObjectId: string;
  /** The new proof key, hex: crosses the wire once, in the switch-over. */
  proofKey: string;
  passwordWrap: string;
  passwordProof: string;
  codeWrap: string | null;
  codeProof: string | null;
  /** The new backup code's text when one was asked for, else null. */
  code: string | null;
}

export type ResealRecords =
  | { status: 'ok'; generation: number; passwordWrap: string; currentProof: string; proofKey: string }
  | { status: 'wrong' }
  | { status: 'no_record' };

/** A computer's name record as Mentor lists it (ESDN, base64). */
export interface DeviceRecord {
  deviceId: string;
  name: string;
}

export interface VaultCore {
  status(): Promise<CoreStatus>;
  /** A new VK, vault id and device id, the password wrap at the default Argon2id settings, the first computer's name. */
  create(input: { password: string; deviceName: string }): Promise<CreatedVault>;
  /** A new computer, step 1 (esv1 § 4.5): Argon2id with Mentor's settings; returns the unlock proof (hex). */
  unlockProof(input: { password: string; info: UnlockInfo; again?: boolean }): Promise<string>;
  /**
   * Step 2: opens the record Mentor released (its Q must be the one step 1 built). A new device id,
   * unless `again` and this computer already holds a key of the same vault (it is unlocking after a
   * key change made elsewhere, esv1 § 8.7): then it keeps its device id, and the key it held stays as
   * the previous generation's, read-only, for the chain walk (§ 8.5 rule 4).
   */
  unlock(input: { wrap: string; deviceName: string; again?: boolean }): Promise<UnlockedVault>;
  /** The backup code's unlock proof (esv1 § 5.4 step 1 first: a mistyped code throws and never reaches Mentor). */
  codeUnlockProof(input: { code: string; info: { vaultId: string; generation: number } }): Promise<string>;
  /** Opens the ESCW record Mentor released for that proof; `again` as for `unlock`. */
  unlockByCode(input: { wrap: string; deviceName: string; again?: boolean }): Promise<UnlockedVault>;
  /** A new device id for this computer (its local index state was lost, esv1 § 8.7); re-kept if the key was kept. */
  newDevice(input: { deviceName: string }): Promise<{ deviceId: string; deviceRecord: string }>;
  /** Puts the VK in this computer's keychain (Windows: local machine only). Until then it is memory only. */
  keep(): Promise<void>;
  /** Wipes the VK from memory and the keychain (Turn off on this computer). The cloud copy is untouched. */
  forget(): Promise<void>;
  objectId(key: string): Promise<string>;
  indexObjectId(): Promise<string>;
  /** esv1 § 6: a paper's text as an object for `key` (its DK wrap copied when the core knows it). */
  sealPaper(key: string, text: string): Promise<Sealed>;
  /** esv1 § 6.5: the paper's text, or a VaultError. The caller has checked the SHA-256 first (§ 8.6). */
  openPaper(key: string, bytes: string): Promise<string>;
  /** esv1 § 6.5, § 8.4, § 8.5 on Mentor's head index; the core then remembers it as the accepted one. */
  acceptIndex(input: AcceptInput): Promise<AcceptOutput>;
  /** esv1 § 8.3 step 3–4: revision r + 1 from the accepted index (revision 1 when none), sealed. */
  sealNextIndex(input: NextIndexInput): Promise<Sealed & { revision: number }>;
  /** esv1 § 6.5 and § 8.4 on an index object, and what it lists: nothing is accepted or remembered (§ 8.7). */
  readIndex(input: { bytes: string }): Promise<Pick<AcceptOutput, 'entries' | 'devices'>>;
  /**
   * esv1 § 8.7: Mentor's head (it must open and pass § 8.4) as this computer's new list, at a revision
   * above both. Nothing is accepted here: the page accepts it once Mentor took it.
   */
  sealRepublish(input: RepublishInput): Promise<Sealed & { revision: number }>;
  /** Mentor's `X-Vault-Proof` MAC (Mentor docs/VAULT.md § 3), hex. */
  requestProof(input: { nonce: string; method: string; path: string; bodySha256: string }): Promise<string>;

  // ── k-0858: computers, password, backup code, key change ─────────────────────────────

  /** The computers list: each ESDN record opened (esv1 § 7); null for one that doesn't open with this VK. */
  openDeviceNames(records: DeviceRecord[]): Promise<(string | null)[]>;
  /**
   * Mentor's current records (`POST /vault/records`) against the hashes the accepted index names
   * (esv1 § 8.2). A password record that matches is kept as this computer's copy (the remember check).
   */
  adoptRecords(input: { passwordWrap: string; codeWrap: string | null }): Promise<{ password: boolean; code: boolean }>;
  /** The 30-day "Check you still remember it" (PLAN § 3.6): one Argon2id against this computer's copy; nothing sent. */
  checkPassword(password: string): Promise<'ok' | 'wrong' | 'no_record'>;
  /**
   * Mentor docs/VAULT.md § 13 (k-0858, u-ks0v): Mentor lost `VAULT_SEAL_KEY`. This computer's copy of the
   * current password record, its unlock proof (hex) and the proof key (hex), only when the record opens with
   * `password` to the VK held at the held generation. Never a new record: Mentor gets back only what it had.
   */
  resealRecords(password: string): Promise<ResealRecords>;
  /**
   * esv1 § 11.1: a new ESPW of the current VK (a new salt; the current settings or the stronger
   * default). `current`: the current password (Change), checked first against this computer's copy
   * when it has one; `info`: Mentor's current settings and salt, for the current proof without a copy.
   * Without `current` it is "Forgot your cloud storage password?" (Mentor wants a website confirmation).
   */
  newPasswordWrap(input: { password: string; current?: string; info?: UnlockInfo }): Promise<NewPasswordWrap>;
  /** Mentor took the new record: it becomes this computer's current one (and its copy). */
  adoptPasswordWrap(): Promise<void>;
  /** esv1 § 11.2: a new backup code of the current VK. */
  newBackupCode(): Promise<NewBackupCode>;
  /**
   * esv1 § 11.3 step 2 and 4: a new VK (generation g + 1) beside the current one, sealed under a new
   * password and, with `withCode`, a new backup code. Nothing changes for the current key until
   * `commitRekey`; `cancelRekey` drops it.
   */
  beginRekey(input: { password: string; withCode: boolean }): Promise<RekeyStart>;
  /** A paper re-sealed under the pending VK: a new DK and the new generation's object id. */
  rekeySealPaper(key: string, text: string): Promise<Sealed & { objectId: string }>;
  /** Every computer's name re-sealed under the pending VK (§ 7); one that doesn't open now is left out. */
  rekeyDeviceNames(records: DeviceRecord[]): Promise<DeviceRecord[]>;
  /**
   * The first index of the new generation: revision r + 1 on the accepted index, `prev` chained to it,
   * generation and minimum g + 1, the new records' hashes, every live entry pointed at the paper
   * given here (each must be given), every tombstone carried under its new object id. Sealed under
   * the pending VK with a new DK.
   */
  rekeySealIndex(input: { papers: { key: string; sha256: string; size: number }[] }): Promise<Sealed & { revision: number; objectId: string }>;
  /** After Mentor's switch-over: the pending VK becomes the one held (the old one kept read-only as previous). */
  commitRekey(): Promise<void>;
  /** Drops a pending key change. */
  cancelRekey(): Promise<void>;

  // ── k-0864: adding a computer by approval (esv1 § 11.4) ──────────────────────────────
  //
  // One pairing per side, in memory only, 600 s from each side's own start. The page names the
  // pairing it means (`pairId`); another id is `pair_no_session` and changes nothing. Every other
  // refusal ends the pairing on that computer, except `pair_bad_code_format` (not an attempt).

  /** N: a new request (`POST /vault/pair`). Refused (`already_unlocked`) on a computer that holds a key. */
  pairBegin(input: { vaultId: string; generation: number }): Promise<PairBegun>;
  /** N: the first answer Mentor relays → `Yn` to send (`/reveal`) and code A to show. */
  pairReveal(input: { pairId: string; key: string; deviceId: string }): Promise<{ key: string; codeA: string }>;
  /** N: code N as typed. One attempt; ask Mentor for the box only after this passed. */
  pairCheckCode(input: { pairId: string; code: string }): Promise<void>;
  /** N: opens the box and joins with the device id it committed to; returns the anchor's index state, if any. */
  pairFinish(input: { pairId: string; box: string; deviceName: string }): Promise<PairJoined>;
  /** A: answers Mentor's open request (`/answer`). Needs VK and an index accepted this run (`pair_needs_sync`). */
  pairAnswer(input: PairRequestJson): Promise<{ key: string; deviceId: string }>;
  /** A: `Yn` from Mentor, checked against the commitment. */
  pairOpenReveal(input: { pairId: string; key: string }): Promise<void>;
  /** A: code A as typed. One attempt; on a match the box to send (`/bundle`) and code N to show. */
  pairApprove(input: { pairId: string; code: string }): Promise<{ box: string; codeN: string }>;
  /** Either side: stops the pairing with this id. */
  pairCancel(input: { pairId: string }): Promise<void>;
}

/** N's request, as `POST /vault/pair` takes it (hex). */
export interface PairBegun {
  pairId: string;
  deviceId: string;
  commitment: string;
}

/** The open request as Mentor lists it to A (`GET /vault/pair`), hex. */
export interface PairRequestJson {
  pairId: string;
  vaultId: string;
  generation: number;
  deviceId: string;
  commitment: string;
}

/**
 * N joined (esv1 § 11.4.5): its device record for `POST /vault/devices`, and the index state the anchor
 * seeds (accepted now; null without an anchor). The state comes **without a sync base**: the first sync
 * is still a first sync (keep both, never trash).
 */
export interface PairJoined extends UnlockedVault {
  state: IndexState | null;
}

// ── base64, shared by both sides of the page ─────────────────────────────────────

export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
