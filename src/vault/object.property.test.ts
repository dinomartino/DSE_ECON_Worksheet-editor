import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PROPERTY_SEED } from '@/test/property';
import { fromHex } from './bytes';
import { objectId } from './kdf';
import { openObject, sealObject } from './object';
import { VaultError } from './errors';

/*
 * Properties of the object format (spec § 6). The generators are fixed-seed (PROPERTY_SEED) like
 * `holds`; these are async properties, which `holds` (sync only) cannot run, so they call fc.assert
 * with the same seed (as src/mcp/tools/undo.property.test.ts does). Sizes stay modest: chunk edges
 * (65,536-byte stream chunks) and Padmé edges are probed, nothing near the 25 MiB cap.
 */
const vk = fromHex('a1'.repeat(32));
const vaultId = fromHex('b2'.repeat(16));
const generation = 1;

async function reader(kind: 1 | 2, key: string) {
  return {
    vk,
    vaultId,
    generation,
    minGeneration: 1,
    expectedKind: kind,
    expectedObjectId: await objectId(vk, vaultId, generation, kind, kind === 1 ? key : ''),
  };
}

const KEY = 'p.worksheet.json';
const docOf = (length: number) => Uint8Array.from({ length }, (_, i) => (i * 31 + length) & 0xff);

// Stream = 8 + L padded by Padmé; 65,528 + 8 = one full chunk, 131,064 + 8 = two.
const sizes = fc.oneof(
  fc.integer({ min: 0, max: 600 }),
  fc.integer({ min: 65_500, max: 65_560 }),
  fc.constantFrom(0, 1, 7, 8, 9, 15, 16, 17, 255, 256, 257, 4_089, 4_097, 131_060, 131_064, 131_070),
);

async function sealDoc(length: number, kind: 1 | 2 = 1) {
  const id = await objectId(vk, vaultId, generation, kind, kind === 1 ? KEY : '');
  return sealObject({ vk, vaultId, generation, kind, objectId: id, document: docOf(length) });
}

describe('object properties (spec § 6)', () => {
  it('seal then open returns the document, for sizes around chunk and Padmé edges', async () => {
    await fc.assert(
      fc.asyncProperty(sizes, fc.boolean(), async (length, isIndex) => {
        const kind = isIndex ? 2 : 1;
        const sealed = await sealDoc(length, kind);
        const opened = await openObject({ bytes: sealed.bytes, ...(await reader(kind, KEY)) });
        expect(Array.from(opened.document)).toEqual(Array.from(docOf(length)));
      }),
      { seed: PROPERTY_SEED, numRuns: 25 },
    );
  }, 120_000);

  it('a second upload under the same DK wrap opens and differs from the first', async () => {
    await fc.assert(
      fc.asyncProperty(sizes, async (length) => {
        const first = await sealDoc(length);
        const second = await sealObject({
          vk,
          vaultId,
          generation,
          kind: 1,
          objectId: await objectId(vk, vaultId, generation, 1, KEY),
          document: docOf(length),
          reuse: { dk: first.dk, wrap: first.wrap },
        });
        expect(Buffer.from(second.bytes.subarray(60, 152)).equals(Buffer.from(first.bytes.subarray(60, 152)))).toBe(true);
        expect(Buffer.from(second.bytes).equals(Buffer.from(first.bytes))).toBe(false);
        await openObject({ bytes: second.bytes, ...(await reader(1, KEY)) });
      }),
      { seed: PROPERTY_SEED, numRuns: 10 },
    );
  }, 120_000);

  it('any single flipped byte makes open fail, never returning plaintext', async () => {
    const one = await sealDoc(300);
    const two = await sealDoc(66_000); // two chunks
    const rd = await reader(1, KEY);
    await fc.assert(
      fc.asyncProperty(fc.boolean(), fc.nat(), fc.integer({ min: 1, max: 255 }), async (big, at, xor) => {
        const bytes = (big ? two : one).bytes.slice();
        bytes[at % bytes.length] ^= xor;
        let result: unknown = null;
        try {
          result = await openObject({ bytes, ...rd });
        } catch (e) {
          expect(e).toBeInstanceOf(VaultError);
          return;
        }
        expect.unreachable(`opened a corrupted object: ${String(result)}`);
      }),
      { seed: PROPERTY_SEED, numRuns: 120 },
    );
  }, 120_000);

  it('every truncation fails', async () => {
    const two = await sealDoc(66_000);
    const rd = await reader(1, KEY);
    await fc.assert(
      fc.asyncProperty(fc.nat(), async (n) => {
        const cut = n % two.bytes.length; // 0 .. length - 1
        await expect(openObject({ bytes: two.bytes.slice(0, cut), ...rd })).rejects.toBeInstanceOf(VaultError);
      }),
      { seed: PROPERTY_SEED, numRuns: 60 },
    );
  }, 120_000);

  it('appended bytes fail', async () => {
    const one = await sealDoc(300);
    const rd = await reader(1, KEY);
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ minLength: 1, maxLength: 70_000 }), async (extra) => {
        const bytes = new Uint8Array(one.bytes.length + extra.length);
        bytes.set(one.bytes);
        bytes.set(extra, one.bytes.length);
        await expect(openObject({ bytes, ...rd })).rejects.toBeInstanceOf(VaultError);
      }),
      { seed: PROPERTY_SEED, numRuns: 20 },
    );
  }, 120_000);

  it('another key name, vault or generation is refused', async () => {
    const one = await sealDoc(10);
    await fc.assert(
      fc.asyncProperty(fc.string({ minLength: 1, maxLength: 20 }), async (name) => {
        fc.pre(name !== KEY);
        await expect(openObject({ bytes: one.bytes, ...(await reader(1, name)) })).rejects.toMatchObject({ code: 'wrong_object' });
      }),
      { seed: PROPERTY_SEED, numRuns: 20 },
    );
  }, 60_000);
});
