/**
 * The backup code (docs/design/encrypted-cloud.md § 5): 16 random bytes as 26 Crockford base32 digits
 * plus 2 check digits (n mod 1021), § 5.1; reading a typed code, § 5.2; the `ESCW` record, § 5.3;
 * opening it in § 5.4's order.
 */
import { concat, constantTimeEqual, own, readU32, systemRandom, u32, type RandomSource } from './bytes';
import { fail } from './errors';
import { aesGcmOpen, aesGcmSeal, kdf } from './kdf';

export const ESCW_LENGTH = 120;
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const MAGIC = Uint8Array.of(0x45, 0x53, 0x43, 0x57); // ESCW
const CHECK_MODULUS = BigInt(1021);
const THIRTY_TWO = BigInt(32);

function bigFromBytes(bytes: Uint8Array): bigint {
  let n = BigInt(0);
  for (const b of bytes) n = (n << BigInt(8)) | BigInt(b);
  return n;
}

function bytesFromBig(n: bigint): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(16);
  let rest = n;
  for (let i = 15; i >= 0; i--) {
    out[i] = Number(rest & BigInt(0xff));
    rest >>= BigInt(8);
  }
  return out;
}

/** A fresh 16-byte code secret from the injected or system random source. */
export function newCodeSecret(random: RandomSource = systemRandom): Uint8Array<ArrayBuffer> {
  const secret = own(random(16));
  if (secret.length !== 16) throw new Error('random source returned the wrong length');
  return secret;
}

/** § 5.1: `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX` (26 data digits, then the 2 check digits). */
export function encodeBackupCode(secret: Uint8Array): string {
  if (secret.length !== 16) throw new Error('a code secret is 16 bytes');
  const n = bigFromBytes(secret);
  let digits = '';
  let rest = n;
  for (let i = 0; i < 26; i++) {
    digits = ALPHABET[Number(rest % THIRTY_TWO)] + digits;
    rest /= THIRTY_TWO;
  }
  const c = Number(n % CHECK_MODULUS);
  const all = digits + ALPHABET[c >> 5] + ALPHABET[c & 31];
  return all.match(/.{4}/g)!.join('-');
}

/** § 5.2: reading what was typed. Throws bad_code_format, noncanonical_code or bad_code_check. */
export function decodeBackupCode(input: string): Uint8Array<ArrayBuffer> {
  for (let i = 0; i < input.length; i++) if (input.charCodeAt(i) > 0x7f) fail('bad_code_format', 'non-ASCII');
  let s = input.replace(/[a-z]/g, (c) => c.toUpperCase()).replace(/[- ]/g, '');
  s = s.replace(/O/g, '0').replace(/[IL]/g, '1');
  if (s.length !== 28) fail('bad_code_format', 'length');
  const values: number[] = [];
  for (const ch of s) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) fail('bad_code_format', 'character');
    values.push(v);
  }
  if (values[0] > 7) fail('noncanonical_code');
  let n = BigInt(0);
  for (let i = 0; i < 26; i++) n = n * THIRTY_TWO + BigInt(values[i]);
  const check = values[26] * 32 + values[27];
  if (Number(n % CHECK_MODULUS) !== check) fail('bad_code_check');
  return bytesFromBig(n);
}

/** Q, the record's first 28 bytes (magic through generation). */
export function buildCodeQ(vaultId: Uint8Array, generation: number): Uint8Array<ArrayBuffer> {
  return concat(MAGIC, Uint8Array.of(1, 0, 0, 0), vaultId, u32(generation));
}

/** The unlock proof a new computer sends on the code route: it knows Q from the vault id and generation. */
export async function codeUnlockProof(secret: Uint8Array, vaultId: Uint8Array, generation: number): Promise<Uint8Array<ArrayBuffer>> {
  return kdf(secret, 'code unlock proof', buildCodeQ(vaultId, generation));
}

export interface SealCodeWrapInput {
  secret: Uint8Array;
  vk: Uint8Array;
  vaultId: Uint8Array;
  generation: number;
  /** Draws: IV (12). */
  random?: RandomSource;
}

export interface SealedCodeWrap {
  record: Uint8Array<ArrayBuffer>;
  unlockProof: Uint8Array<ArrayBuffer>;
  wrapKey: Uint8Array<ArrayBuffer>;
}

export async function sealCodeWrap(input: SealCodeWrapInput): Promise<SealedCodeWrap> {
  const random = input.random ?? systemRandom;
  if (input.secret.length !== 16 || input.vk.length !== 32 || input.vaultId.length !== 16) throw new Error('bad key or id length');
  const iv = own(random(12));
  if (iv.length !== 12) throw new Error('random source returned the wrong length');
  const q = buildCodeQ(input.vaultId, input.generation);
  const wrapKey = await kdf(input.secret, 'code wrap key', q);
  const commitment = await kdf(input.secret, 'code wrap commit', q);
  const unlockProof = await kdf(input.secret, 'code unlock proof', q);
  const sealed = await aesGcmSeal(wrapKey, iv, input.vk, q);
  return { record: concat(q, commitment, iv, sealed), unlockProof, wrapKey };
}

export interface OpenCodeWrapInput {
  record: Uint8Array;
  /** The typed code, as the teacher entered it. */
  code: string;
  vaultId: Uint8Array;
  minGeneration: number;
}

export interface OpenedCodeWrap {
  generation: number;
  vk: Uint8Array<ArrayBuffer>;
  unlockProof: Uint8Array<ArrayBuffer>;
}

/** § 5.4, steps 1 to 6, in that order. */
export async function openCodeWrap(input: OpenCodeWrapInput): Promise<OpenedCodeWrap> {
  const { record } = input;
  // 1
  const secret = decodeBackupCode(input.code);
  // 2
  if (record.length < 8) fail('bad_record');
  for (let i = 0; i < 4; i++) if (record[i] !== MAGIC[i]) fail('bad_magic');
  if (record[4] === 0) fail('bad_version');
  if (record[4] > 1) fail('newer_version');
  // 3
  if (record.length !== ESCW_LENGTH || record[5] !== 0 || record[6] !== 0 || record[7] !== 0) fail('bad_record');
  // 4
  if (!constantTimeEqual(record.subarray(8, 24), input.vaultId)) fail('wrong_vault');
  const generation = readU32(record, 24);
  if (generation < input.minGeneration) fail('old_generation');
  // 5
  const q = record.subarray(0, 28);
  const commitment = await kdf(secret, 'code wrap commit', q);
  if (!constantTimeEqual(record.subarray(28, 60), commitment)) fail('wrong_code');
  // 6
  const wrapKey = await kdf(secret, 'code wrap key', q);
  const vk = await aesGcmOpen(wrapKey, record.subarray(60, 72), record.subarray(72, 120), q);
  return { generation, vk, unlockProof: await kdf(secret, 'code unlock proof', q) };
}
