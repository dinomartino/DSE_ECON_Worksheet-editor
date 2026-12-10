import { describe, expect, it } from 'vitest';
import { fromHex, toHex } from './bytes';
import { aesGcmOpen, aesGcmSeal, hkdfSha256, idKey, isValidKeyName, kdf, objectId, proofKey, type KdfLabel } from './kdf';
import { expectCode, hex, loadVectors } from './vectors';

interface Primitives {
  vaultIdHex: string;
  vk1Hex: string;
  vk2Hex: string;
  kdf: { label: string; ikmHex: string; contextHex: string; outputHex: string }[];
  objectIds: { generation: number; kind: 1 | 2; key: string; objectIdHex: string }[];
  proofKeys: { generation: number; proofKeyHex: string }[];
  badKeys: string[];
}
const v = loadVectors<Primitives>('primitives');
const vaultId = hex(v.vaultIdHex);
const vkOf = (g: number) => hex(g === 1 ? v.vk1Hex : v.vk2Hex);

describe('kdf (spec § 2.3, § 3)', () => {
  it.each(v.kdf.map((k, i) => ({ ...k, i })))('KDF vector $i: $label', async (k) => {
    expect(toHex(await kdf(hex(k.ikmHex), k.label as KdfLabel, hex(k.contextHex)))).toBe(k.outputHex);
  });

  it('RFC 5869 Appendix A, test case 1 (HKDF-SHA-256)', async () => {
    const okm = await hkdfSha256(
      hex('0b'.repeat(22)),
      hex('000102030405060708090a0b0c'),
      hex('f0f1f2f3f4f5f6f7f8f9'),
      42,
    );
    expect(toHex(okm)).toBe(
      '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865',
    );
  });

  it('a salt of 32 zero bytes equals RFC 5869 "no salt" (HashLen zeros)', async () => {
    const a = await hkdfSha256(hex('0b'.repeat(22)), new Uint8Array(32), hex('01'), 32);
    const b = await hkdfSha256(hex('0b'.repeat(22)), new Uint8Array(0), hex('01'), 32);
    expect(toHex(a)).toBe(toHex(b));
  });

  it.each(v.objectIds.map((o, i) => ({ ...o, i })))('object id vector $i (generation $generation, kind $kind)', async (o) => {
    expect(toHex(await objectId(vkOf(o.generation), vaultId, o.generation, o.kind, o.key))).toBe(o.objectIdHex);
  });

  it.each(v.proofKeys)('proof key, generation $generation', async (p) => {
    expect(toHex(await proofKey(vkOf(p.generation), vaultId, p.generation))).toBe(p.proofKeyHex);
  });

  it('id key is the "object id" derivation', async () => {
    const a = await idKey(vkOf(1), vaultId, 1);
    expect(toHex(a)).toBe(v.kdf[0].outputHex);
  });

  it.each(v.badKeys.map((k) => ({ k, label: JSON.stringify(k).slice(0, 30) })))('refuses key name $label', async ({ k }) => {
    expect(isValidKeyName(k)).toBe(false);
    await expectCode(() => objectId(vkOf(1), vaultId, 1, 1, k), 'bad_key');
  });

  it('refuses a lone surrogate in a key name, and a key name on the index', async () => {
    expect(isValidKeyName('a\ud800b')).toBe(false);
    await expectCode(() => objectId(vkOf(1), vaultId, 1, 2, 'x'), 'bad_key');
  });

  it('accepts a 1024-byte key name and refuses 1025', () => {
    expect(isValidKeyName('a'.repeat(1024))).toBe(true);
    expect(isValidKeyName('a'.repeat(1025))).toBe(false);
  });

  it('AES-GCM seals and opens, and a wrong AAD is auth_failed', async () => {
    const key = fromHex('11'.repeat(32));
    const iv = fromHex('22'.repeat(12));
    const sealed = await aesGcmSeal(key, iv, Uint8Array.of(1, 2, 3), Uint8Array.of(9));
    expect(sealed.length).toBe(3 + 16);
    expect(toHex(await aesGcmOpen(key, iv, sealed, Uint8Array.of(9)))).toBe('010203');
    await expectCode(() => aesGcmOpen(key, iv, sealed, Uint8Array.of(8)), 'auth_failed');
  });
});
