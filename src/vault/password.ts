/**
 * The Cloud storage password (docs/design/encrypted-cloud.md § 4): text rules § 4.1, the new-password
 * rule § 4.2, Argon2id settings § 4.3, the `ESPW` record § 4.4 and opening it in § 4.5's order.
 */
import { argon2idAsync } from '@noble/hashes/argon2.js';
import { concat, constantTimeEqual, own, readU32, systemRandom, u32, type RandomSource } from './bytes';
import { fail } from './errors';
import { aesGcmOpen, aesGcmSeal, kdf } from './kdf';

export const ESPW_LENGTH = 164;
const MAGIC = Uint8Array.of(0x45, 0x53, 0x50, 0x57); // ESPW
const encoder = new TextEncoder();

export interface KdfSettings {
  memoryKiB: number;
  passes: number;
  lanes: number;
}

export const KDF_FLOOR = { memoryKiB: 65_536, passes: 3 } as const;
export const KDF_CEILING = { memoryKiB: 1_048_576, passes: 16, maxLanes: 16 } as const;
/** The settings of every new password wrap (§ 4.3): frozen 2026-12-10 from phase 2's timing (u-q6g4). */
export const DEFAULT_KDF_SETTINGS: KdfSettings = { memoryKiB: 262_144, passes: 3, lanes: 4 };
export const MAX_PASSWORD_BYTES = 1024;
export const MIN_NEW_PASSWORD_CODE_POINTS = 10;

/** § 4.1: valid Unicode (checked before NFC), NFC, UTF-8, 1 to 1024 bytes. Nothing is trimmed. */
export function passwordBytes(text: string): Uint8Array<ArrayBuffer> {
  if (!text.isWellFormed()) fail('bad_password_text', 'not valid Unicode');
  const bytes = encoder.encode(text.normalize('NFC'));
  if (bytes.length === 0) fail('bad_password_text', 'empty');
  if (bytes.length > MAX_PASSWORD_BYTES) fail('bad_password_text', 'longer than 1024 bytes');
  return bytes;
}

/** § 4.2: at least 10 code points after NFC (u-apzt; NIST asks 15). Only when a password is set or changed, never to unlock. */
export function checkNewPassword(text: string): 'ok' | 'too_short' {
  passwordBytes(text);
  const count = Array.from(text.normalize('NFC')).length;
  return count >= MIN_NEW_PASSWORD_CODE_POINTS ? 'ok' : 'too_short';
}

/** § 4.3: floor first (`weak_kdf_settings`), then ceiling and lanes (`kdf_settings_out_of_range`). Before any Argon2id. */
export function checkKdfSettings(s: KdfSettings): void {
  if (s.memoryKiB < KDF_FLOOR.memoryKiB || s.passes < KDF_FLOOR.passes) fail('weak_kdf_settings');
  if (
    s.memoryKiB > KDF_CEILING.memoryKiB ||
    s.passes > KDF_CEILING.passes ||
    s.lanes < 1 ||
    s.lanes > KDF_CEILING.maxLanes
  ) {
    fail('kdf_settings_out_of_range');
  }
}

/** Q, the record's first 72 bytes (magic through salt). */
function buildQ(vaultId: Uint8Array, generation: number, s: KdfSettings, salt: Uint8Array): Uint8Array<ArrayBuffer> {
  return concat(
    MAGIC,
    Uint8Array.of(1, 1, 0, 0),
    vaultId,
    u32(generation),
    u32(s.memoryKiB),
    u32(s.passes),
    u32(s.lanes),
    salt,
  );
}

/** PK = Argon2id(P = password bytes, S = vault id ‖ salt, p, T = 32, m, t), version 0x13 (§ 4.4). */
export async function derivePasswordKey(
  password: Uint8Array,
  vaultId: Uint8Array,
  salt: Uint8Array,
  s: KdfSettings,
): Promise<Uint8Array<ArrayBuffer>> {
  const out = await argon2idAsync(password, concat(vaultId, salt), {
    t: s.passes,
    m: s.memoryKiB,
    p: s.lanes,
    dkLen: 32,
    version: 0x13,
    maxmem: 2 ** 31,
  });
  return own(out);
}

export interface PasswordKeys {
  wrapKey: Uint8Array<ArrayBuffer>;
  commitment: Uint8Array<ArrayBuffer>;
  unlockProof: Uint8Array<ArrayBuffer>;
}

/** The three values derived from PK and Q (§ 3.2). */
export async function passwordKeysFrom(pk: Uint8Array, q: Uint8Array): Promise<PasswordKeys> {
  return {
    wrapKey: await kdf(pk, 'password wrap key', q),
    commitment: await kdf(pk, 'password wrap commit', q),
    unlockProof: await kdf(pk, 'password unlock proof', q),
  };
}

export interface SealPasswordWrapInput {
  /** The typed text; § 4.1 rules apply, the § 4.2 strength rule does not (check it in the setup flow). */
  password: string;
  vk: Uint8Array;
  vaultId: Uint8Array;
  generation: number;
  settings?: KdfSettings;
  /** Draws, in order: salt (32), IV (12). */
  random?: RandomSource;
}

export interface SealedPasswordWrap {
  record: Uint8Array<ArrayBuffer>;
  unlockProof: Uint8Array<ArrayBuffer>;
  passwordKey: Uint8Array<ArrayBuffer>;
  wrapKey: Uint8Array<ArrayBuffer>;
}

export async function sealPasswordWrap(input: SealPasswordWrapInput): Promise<SealedPasswordWrap> {
  const settings = input.settings ?? DEFAULT_KDF_SETTINGS;
  const random = input.random ?? systemRandom;
  const pw = passwordBytes(input.password);
  checkKdfSettings(settings);
  if (input.vk.length !== 32 || input.vaultId.length !== 16) throw new Error('bad key or id length');
  const salt = own(random(32));
  const iv = own(random(12));
  if (salt.length !== 32 || iv.length !== 12) throw new Error('random source returned the wrong length');
  const q = buildQ(input.vaultId, input.generation, settings, salt);
  const pk = await derivePasswordKey(pw, input.vaultId, salt, settings);
  const keys = await passwordKeysFrom(pk, q);
  const sealed = await aesGcmSeal(keys.wrapKey, iv, input.vk, q);
  return {
    record: concat(q, keys.commitment, iv, sealed),
    unlockProof: keys.unlockProof,
    passwordKey: pk,
    wrapKey: keys.wrapKey,
  };
}

/**
 * What a new computer sends before it has the record: it builds Q from the vault id, generation,
 * settings and salt Mentor told it (§ 4.5), so the settings are checked here too.
 */
export async function passwordUnlockProof(input: {
  password: string;
  vaultId: Uint8Array;
  generation: number;
  settings: KdfSettings;
  salt: Uint8Array;
}): Promise<Uint8Array<ArrayBuffer>> {
  const pw = passwordBytes(input.password);
  checkKdfSettings(input.settings);
  const q = buildQ(input.vaultId, input.generation, input.settings, input.salt);
  const pk = await derivePasswordKey(pw, input.vaultId, input.salt, input.settings);
  return (await passwordKeysFrom(pk, q)).unlockProof;
}

export interface OpenPasswordWrapInput {
  record: Uint8Array;
  password: string;
  vaultId: Uint8Array;
  /** This computer's minimum generation (1 for a new computer). */
  minGeneration: number;
}

export interface OpenedPasswordWrap {
  generation: number;
  vk: Uint8Array<ArrayBuffer>;
  settings: KdfSettings;
  unlockProof: Uint8Array<ArrayBuffer>;
}

/** § 4.5, steps 1 to 8, in that order. */
export async function openPasswordWrap(input: OpenPasswordWrapInput): Promise<OpenedPasswordWrap> {
  const { record } = input;
  // 1
  const pw = passwordBytes(input.password);
  // 2
  if (record.length < 8) fail('bad_record');
  for (let i = 0; i < 4; i++) if (record[i] !== MAGIC[i]) fail('bad_magic');
  if (record[4] === 0) fail('bad_version');
  if (record[4] > 1) fail('newer_version');
  // 3
  if (record.length !== ESPW_LENGTH || record[5] !== 1 || record[6] !== 0 || record[7] !== 0) fail('bad_record');
  // 4
  if (!constantTimeEqual(record.subarray(8, 24), input.vaultId)) fail('wrong_vault');
  // 5
  const generation = readU32(record, 24);
  if (generation < input.minGeneration) fail('old_generation');
  // 6
  const settings: KdfSettings = { memoryKiB: readU32(record, 28), passes: readU32(record, 32), lanes: readU32(record, 36) };
  checkKdfSettings(settings);
  // 7
  const q = record.subarray(0, 72);
  const pk = await derivePasswordKey(pw, input.vaultId, record.subarray(40, 72), settings);
  const keys = await passwordKeysFrom(pk, q);
  if (!constantTimeEqual(record.subarray(72, 104), keys.commitment)) fail('wrong_password');
  // 8
  const vk = await aesGcmOpen(keys.wrapKey, record.subarray(104, 116), record.subarray(116, 164), q);
  return { generation, vk, settings, unlockProof: keys.unlockProof };
}

