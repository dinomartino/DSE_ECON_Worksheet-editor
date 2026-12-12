/**
 * esv1 key derivation and the WebCrypto primitives (docs/design/encrypted-cloud.md § 2.3 KDF,
 * § 2.4 AES-256-GCM, § 3.2 labels, § 3.4 object ids, § 3.5 proof key).
 */
import { concat, constantTimeEqual, own, u32, u8 } from './bytes';
import { fail } from './errors';

const subtle = (): SubtleCrypto => globalThis.crypto.subtle;
const encoder = new TextEncoder();

/** Every label of § 3.2, plus the commit siblings. */
export type KdfLabel =
  | 'password wrap key'
  | 'password wrap commit'
  | 'password unlock proof'
  | 'code wrap key'
  | 'code wrap commit'
  | 'code unlock proof'
  | 'object id'
  | 'server auth'
  | 'device name key'
  | 'device name commit'
  | 'dk wrap key'
  | 'dk wrap commit'
  | 'upload key'
  | 'upload commit'
  | 'pair code'
  | 'pair bundle key'
  | 'pair bundle commit';

const ZERO_SALT = new Uint8Array(32);

/** KDF(ikm, label, context) = HKDF-SHA-256(salt = 32 zero bytes, ikm, info = "esv1 " ‖ label ‖ 0x00 ‖ context, 32). */
export async function kdf(ikm: Uint8Array, label: KdfLabel, context: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const info = concat(encoder.encode(`esv1 ${label}`), u8(0), context);
  const key = await subtle().importKey('raw', own(ikm), 'HKDF', false, ['deriveBits']);
  const bits = await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: ZERO_SALT, info }, key, 256);
  return new Uint8Array(bits);
}

/** Plain HKDF-SHA-256 with an explicit salt and length, for the RFC 5869 test case. */
export async function hkdfSha256(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await subtle().importKey('raw', own(ikm), 'HKDF', false, ['deriveBits']);
  const bits = await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: own(salt), info: own(info) }, key, length * 8);
  return new Uint8Array(bits);
}

export async function sha256(data: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await subtle().digest('SHA-256', own(data)));
}

export async function hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const k = await subtle().importKey('raw', own(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await subtle().sign('HMAC', k, own(data)));
}

/** AES-256-GCM, 128-bit tag. Returns `ciphertext ‖ tag`. */
export async function aesGcmSeal(
  key: Uint8Array,
  iv: Uint8Array,
  plaintext: Uint8Array,
  aad: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  const k = await subtle().importKey('raw', own(key), 'AES-GCM', false, ['encrypt']);
  const out = await subtle().encrypt({ name: 'AES-GCM', iv: own(iv), additionalData: own(aad), tagLength: 128 }, k, own(plaintext));
  return new Uint8Array(out);
}

/** Opens `ciphertext ‖ tag`; any failure is `auth_failed` and no plaintext escapes. */
export async function aesGcmOpen(
  key: Uint8Array,
  iv: Uint8Array,
  sealed: Uint8Array,
  aad: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  const k = await subtle().importKey('raw', own(key), 'AES-GCM', false, ['decrypt']);
  try {
    const out = await subtle().decrypt({ name: 'AES-GCM', iv: own(iv), additionalData: own(aad), tagLength: 128 }, k, own(sealed));
    return new Uint8Array(out);
  } catch {
    return fail('auth_failed');
  }
}

/** § 3.4: a key name is NFC UTF-8 of 1 to 1024 bytes without U+0000. */
export function isValidKeyName(keyName: string): boolean {
  if (!keyName.isWellFormed()) return false;
  if (keyName.normalize('NFC') !== keyName) return false;
  if (keyName.includes('\u0000')) return false;
  const len = encoder.encode(keyName).length;
  return len >= 1 && len <= 1024;
}

/** `kind` 1 = paper, 2 = index (§ 3.4). */
export type ObjectKind = 1 | 2;

/** id key = KDF(VK, "object id", vaultId ‖ u32(g)). */
export async function idKey(vk: Uint8Array, vaultId: Uint8Array, generation: number): Promise<Uint8Array<ArrayBuffer>> {
  return kdf(vk, 'object id', concat(vaultId, u32(generation)));
}

/** objectId = HMAC-SHA-256(id key, u8(kind) ‖ keyName); the index (kind 2) has an empty key name. */
export async function objectId(
  vk: Uint8Array,
  vaultId: Uint8Array,
  generation: number,
  kind: ObjectKind,
  keyName: string,
): Promise<Uint8Array<ArrayBuffer>> {
  if (kind === 2) {
    if (keyName !== '') fail('bad_key', 'the index has no key name');
  } else if (!isValidKeyName(keyName)) {
    fail('bad_key');
  }
  return hmacSha256(await idKey(vk, vaultId, generation), concat(u8(kind), encoder.encode(keyName)));
}

/** proof key = KDF(VK, "server auth", vaultId ‖ u32(g)). */
export async function proofKey(vk: Uint8Array, vaultId: Uint8Array, generation: number): Promise<Uint8Array<ArrayBuffer>> {
  return kdf(vk, 'server auth', concat(vaultId, u32(generation)));
}

/** Constant-time check of a stored commitment against the derived one. */
export function commitmentMatches(stored: Uint8Array, derived: Uint8Array): boolean {
  return constantTimeEqual(stored, derived);
}
