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
  note: 'chain_gap' | null;
}

export interface NextIndexInput {
  /** Papers written: the object id is computed in the core from the key. */
  upserts: { key: string; sha256: string; size: number }[];
  tombstones: string[];
}

export interface VaultCore {
  status(): Promise<CoreStatus>;
  /** A new VK, vault id and device id, the password wrap at the default Argon2id settings, the first computer's name. */
  create(input: { password: string; deviceName: string }): Promise<CreatedVault>;
  /** A new computer, step 1 (esv1 § 4.5): Argon2id with Mentor's settings; returns the unlock proof (hex). */
  unlockProof(input: { password: string; info: UnlockInfo }): Promise<string>;
  /** Step 2: opens the record Mentor released (its Q must be the one step 1 built). A new device id. */
  unlock(input: { wrap: string; deviceName: string }): Promise<UnlockedVault>;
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
  /** Mentor's `X-Vault-Proof` MAC (Mentor docs/VAULT.md § 3), hex. */
  requestProof(input: { nonce: string; method: string; path: string; bodySha256: string }): Promise<string>;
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
