/**
 * esv1 objects (`ESV1`): header, document key wrap, plaintext stream, 64 KiB STREAM chunks
 * (docs/design/encrypted-cloud.md § 6.1 to § 6.6). `sealObject` writes one, `openObject` reads one in
 * exactly § 6.5's order.
 */
import { concat, constantTimeEqual, own, readU32, readU64, systemRandom, u32, u64, type RandomSource } from './bytes';
import { fail } from './errors';
import { aesGcmOpen, aesGcmSeal, kdf, sha256, type ObjectKind } from './kdf';
import { padme } from './padme';

export const HEADER_LENGTH = 216;
export const CHUNK_SIZE = 65_536;
const TAG = 16;
const FULL_CHUNK = CHUNK_SIZE + TAG;
/** § 6.6: 25 MiB of document text per object. */
export const MAX_DOCUMENT = 26_214_400;
const MAX_STREAM = padme(8 + MAX_DOCUMENT);
/** § 6.6: padme(8 + cap) plus 16 bytes of tag per chunk. */
export const MAX_BODY = MAX_STREAM + TAG * Math.ceil(MAX_STREAM / CHUNK_SIZE);

const MAGIC = Uint8Array.of(0x45, 0x53, 0x56, 0x31); // ESV1

export interface SealObjectInput {
  vk: Uint8Array;
  vaultId: Uint8Array;
  /** Generation of `vk`. */
  generation: number;
  kind: ObjectKind;
  /** The 32-byte object id (§ 3.4), computed by the caller from the key name. */
  objectId: Uint8Array;
  document: Uint8Array;
  /**
   * An existing object's DK and DK wrap (header bytes 60 to 152, 92 bytes), copied byte for byte into
   * this upload (§ 6.3). Omit it for a new object: a new DK is made.
   */
  reuse?: { dk: Uint8Array; wrap: Uint8Array };
  /**
   * Random bytes. Drawn in this order: DK (32) and the DK wrap IV (12) only when `reuse` is absent,
   * then the upload nonce N (32). Defaults to `crypto.getRandomValues`.
   */
  random?: RandomSource;
}

export interface SealedObject {
  bytes: Uint8Array<ArrayBuffer>;
  dk: Uint8Array<ArrayBuffer>;
  /** Header bytes 60 to 152: commitment, IV, wrapped DK. */
  wrap: Uint8Array<ArrayBuffer>;
}

function draw(random: RandomSource, length: number): Uint8Array<ArrayBuffer> {
  const out = random(length);
  if (out.length !== length) throw new Error(`random source returned ${out.length} bytes, wanted ${length}`);
  return own(out);
}

function chunkIv(index: number, last: boolean): Uint8Array<ArrayBuffer> {
  // 00 00 00 00 ‖ u56(i) ‖ last flag
  const iv = new Uint8Array(12);
  iv.set(u64(index).subarray(1), 4);
  iv[11] = last ? 1 : 0;
  return iv;
}

/** § 6.2: u64(L) ‖ document ‖ zeros up to padme(8 + L). */
function buildStream(document: Uint8Array): Uint8Array<ArrayBuffer> {
  const stream = new Uint8Array(padme(8 + document.length));
  stream.set(u64(document.length), 0);
  stream.set(document, 8);
  return stream;
}

async function aesKey(raw: Uint8Array, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey('raw', own(raw), 'AES-GCM', false, [usage]);
}

export async function sealObject(input: SealObjectInput): Promise<SealedObject> {
  const { vk, vaultId, generation, kind, document } = input;
  const random = input.random ?? systemRandom;
  if (vaultId.length !== 16 || input.objectId.length !== 32 || vk.length !== 32) throw new Error('bad key or id length');
  if (document.length > MAX_DOCUMENT) fail('too_large');

  const prefix = concat(MAGIC, Uint8Array.of(1, kind, 16, 0), vaultId, input.objectId, u32(generation));
  let dk: Uint8Array<ArrayBuffer>;
  let wrap: Uint8Array<ArrayBuffer>;
  if (input.reuse) {
    dk = own(input.reuse.dk);
    wrap = own(input.reuse.wrap);
    if (wrap.length !== 92 || dk.length !== 32) throw new Error('bad reused wrap');
    // The copied wrap must be this object's own: same VK, vault, object, generation.
    const opened = await openDkWrap(vk, prefix, wrap);
    if (!constantTimeEqual(opened, dk)) fail('commit_mismatch', 'reused wrap does not hold this DK');
  } else {
    dk = draw(random, 32);
    const iv = draw(random, 12);
    const commit = await kdf(vk, 'dk wrap commit', prefix);
    const key = await kdf(vk, 'dk wrap key', prefix);
    const wrapped = await aesGcmSeal(key, iv, dk, prefix);
    wrap = concat(commit, iv, wrapped);
  }
  const nonce = draw(random, 32);
  const uploadContext = concat(prefix, nonce);
  const uploadCommit = await kdf(dk, 'upload commit', uploadContext);
  const uploadKey = await kdf(dk, 'upload key', uploadContext);
  const header = concat(prefix, wrap, nonce, uploadCommit);
  if (header.length !== HEADER_LENGTH) throw new Error('internal: header length');

  const aad = await sha256(header);
  const stream = buildStream(document);
  const key = await aesKey(uploadKey, 'encrypt');
  const count = Math.ceil(stream.length / CHUNK_SIZE);
  const parts: Uint8Array[] = [header];
  for (let i = 0; i < count; i++) {
    const piece = stream.subarray(i * CHUNK_SIZE, Math.min(stream.length, (i + 1) * CHUNK_SIZE));
    const sealed = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: chunkIv(i, i === count - 1), additionalData: aad, tagLength: 128 },
      key,
      piece,
    );
    parts.push(new Uint8Array(sealed));
  }
  return { bytes: concat(...parts), dk, wrap };
}

async function openDkWrap(vk: Uint8Array, prefix: Uint8Array, wrap: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const commit = await kdf(vk, 'dk wrap commit', prefix);
  if (!constantTimeEqual(wrap.subarray(0, 32), commit)) fail('commit_mismatch');
  const key = await kdf(vk, 'dk wrap key', prefix);
  return aesGcmOpen(key, wrap.subarray(32, 44), wrap.subarray(44, 92), prefix);
}

export interface OpenObjectInput {
  bytes: Uint8Array;
  /** The VK held, for `generation`. */
  vk: Uint8Array;
  vaultId: Uint8Array;
  /** Generation of the VK held. */
  generation: number;
  /** This computer's minimum generation. */
  minGeneration: number;
  expectedKind: ObjectKind;
  /** The object id the caller computed from the key name (or the index's id). */
  expectedObjectId: Uint8Array;
}

export interface OpenedObject {
  document: Uint8Array<ArrayBuffer>;
  dk: Uint8Array<ArrayBuffer>;
  /** Header bytes 60 to 152, to copy into the next upload of this object. */
  wrap: Uint8Array<ArrayBuffer>;
  /** SHA-256 of the whole object (the index's `sha256`). */
  sha256: Uint8Array<ArrayBuffer>;
}

/** The generation a header names, without any check; null when the bytes are too short. For § 8.5's walk. */
export function peekGeneration(bytes: Uint8Array): number | null {
  // Not an esv1 object at all (an error page answered as one) has no generation to read.
  return bytes.length >= 60 && MAGIC.every((byte, i) => bytes[i] === byte) ? readU32(bytes, 56) : null;
}

/** § 6.5, steps 1 to 14, in that order. Returns the document bytes or throws a VaultError. */
export async function openObject(input: OpenObjectInput): Promise<OpenedObject> {
  const { bytes } = input;
  // 1
  if (bytes.length < 8) fail('truncated');
  // 2
  for (let i = 0; i < 4; i++) if (bytes[i] !== MAGIC[i]) fail('bad_magic');
  // 3
  if (bytes[4] === 0) fail('bad_version');
  if (bytes[4] > 1) fail('newer_version');
  // 4
  if (bytes.length < HEADER_LENGTH + 17) fail('truncated');
  // 5
  const kind = bytes[5];
  if ((kind !== 1 && kind !== 2) || bytes[6] !== 16 || bytes[7] !== 0) fail('bad_header');
  // 6
  if (kind !== input.expectedKind) fail('wrong_kind');
  // 7
  if (!constantTimeEqual(bytes.subarray(8, 24), input.vaultId)) fail('wrong_vault');
  // 8
  if (!constantTimeEqual(bytes.subarray(24, 56), input.expectedObjectId)) fail('wrong_object');
  // 9
  const generation = readU32(bytes, 56);
  if (generation < input.minGeneration || generation < input.generation) fail('old_generation');
  if (generation > input.generation) fail('unknown_generation');
  // 10
  const bodyLength = bytes.length - HEADER_LENGTH;
  if (bodyLength > MAX_BODY) fail('too_large');
  const count = Math.ceil(bodyLength / FULL_CHUNK);
  const lastLength = bodyLength - (count - 1) * FULL_CHUNK;
  if (lastLength < 17) fail('empty_last_chunk');
  // 11
  const prefix = bytes.subarray(0, 60);
  const wrap = bytes.subarray(60, 152);
  const dk = await openDkWrap(input.vk, prefix, wrap);
  // 12
  const nonce = bytes.subarray(152, 184);
  const uploadContext = concat(prefix, nonce);
  const uploadCommit = await kdf(dk, 'upload commit', uploadContext);
  if (!constantTimeEqual(bytes.subarray(184, 216), uploadCommit)) fail('commit_mismatch');
  // 13: every chunk must pass before any plaintext is used.
  const uploadKey = await kdf(dk, 'upload key', uploadContext);
  const aad = await sha256(bytes.subarray(0, HEADER_LENGTH));
  const key = await aesKey(uploadKey, 'decrypt');
  const pieces: Uint8Array[] = [];
  for (let i = 0; i < count; i++) {
    const start = HEADER_LENGTH + i * FULL_CHUNK;
    const end = i === count - 1 ? bytes.length : start + FULL_CHUNK;
    try {
      const plain = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: chunkIv(i, i === count - 1), additionalData: aad, tagLength: 128 },
        key,
        own(bytes.subarray(start, end)),
      );
      pieces.push(new Uint8Array(plain));
    } catch {
      return fail('auth_failed');
    }
  }
  const stream = concat(...pieces);
  // 14
  if (stream.length < 8) fail('bad_length');
  const declared = readU64(stream, 0);
  if (declared > BigInt(stream.length - 8)) fail('bad_length');
  if (declared > BigInt(MAX_DOCUMENT)) fail('too_large');
  const length = Number(declared);
  if (stream.length !== padme(8 + length)) fail('bad_padding');
  let nonZero = 0;
  for (let i = 8 + length; i < stream.length; i++) nonZero |= stream[i];
  if (nonZero !== 0) fail('bad_padding');
  return {
    document: own(stream.subarray(8, 8 + length)),
    dk,
    wrap: own(wrap),
    sha256: await sha256(bytes),
  };
}
