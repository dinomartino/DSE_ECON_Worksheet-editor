/**
 * Computer names (`ESDN`, docs/design/encrypted-cloud.md § 7): a name sealed under VK, bound to the
 * vault, generation and device id.
 */
import { concat, constantTimeEqual, own, readU32, systemRandom, u32, type RandomSource } from './bytes';
import { fail } from './errors';
import { aesGcmOpen, aesGcmSeal, kdf } from './kdf';

const MAGIC = Uint8Array.of(0x45, 0x53, 0x44, 0x4e); // ESDN
const encoder = new TextEncoder();

function buildQ(vaultId: Uint8Array, generation: number, deviceId: Uint8Array): Uint8Array<ArrayBuffer> {
  return concat(MAGIC, Uint8Array.of(1, 0, 0, 0), vaultId, u32(generation), deviceId);
}

export interface SealDeviceNameInput {
  vk: Uint8Array;
  vaultId: Uint8Array;
  generation: number;
  deviceId: Uint8Array;
  /** NFC UTF-8 of 1 to 256 bytes (writers only; anything else is `bad_record`). */
  name: string;
  /** Draws: IV (12). */
  random?: RandomSource;
}

export async function sealDeviceName(input: SealDeviceNameInput): Promise<Uint8Array<ArrayBuffer>> {
  const random = input.random ?? systemRandom;
  const bytes = encodeName(input.name);
  if (input.vk.length !== 32 || input.vaultId.length !== 16 || input.deviceId.length !== 16) throw new Error('bad key or id length');
  const iv = own(random(12));
  if (iv.length !== 12) throw new Error('random source returned the wrong length');
  const q = buildQ(input.vaultId, input.generation, input.deviceId);
  const commitment = await kdf(input.vk, 'device name commit', q);
  const key = await kdf(input.vk, 'device name key', q);
  return concat(q, commitment, iv, await aesGcmSeal(key, iv, bytes, q));
}

function encodeName(name: string): Uint8Array<ArrayBuffer> {
  if (!name.isWellFormed() || name.normalize('NFC') !== name) fail('bad_record', 'name is not NFC text');
  const bytes = encoder.encode(name);
  if (bytes.length < 1 || bytes.length > 256) fail('bad_record', 'name must be 1 to 256 bytes');
  return bytes;
}

export interface OpenDeviceNameInput {
  record: Uint8Array;
  vk: Uint8Array;
  vaultId: Uint8Array;
  /** Generation of the VK held. */
  generation: number;
  minGeneration: number;
  /** The row's device id. */
  deviceId: Uint8Array;
}

/** § 7's reading order. Returns the name. */
export async function openDeviceName(input: OpenDeviceNameInput): Promise<string> {
  const { record } = input;
  if (record.length < 8) fail('bad_record');
  for (let i = 0; i < 4; i++) if (record[i] !== MAGIC[i]) fail('bad_magic');
  if (record[4] === 0) fail('bad_version');
  if (record[4] > 1) fail('newer_version');
  if (record.length < 105 || record.length > 360 || record[5] !== 0 || record[6] !== 0 || record[7] !== 0) fail('bad_record');
  if (!constantTimeEqual(record.subarray(8, 24), input.vaultId)) fail('wrong_vault');
  const generation = readU32(record, 24);
  if (generation < input.minGeneration || generation < input.generation) fail('old_generation');
  if (generation > input.generation) fail('unknown_generation');
  if (!constantTimeEqual(record.subarray(28, 44), input.deviceId)) fail('wrong_object');
  const q = record.subarray(0, 44);
  const commitment = await kdf(input.vk, 'device name commit', q);
  if (!constantTimeEqual(record.subarray(44, 76), commitment)) fail('commit_mismatch');
  const key = await kdf(input.vk, 'device name key', q);
  const plain = await aesGcmOpen(key, record.subarray(76, 88), record.subarray(88), q);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(plain);
  } catch {
    return fail('bad_record', 'name is not UTF-8');
  }
}
