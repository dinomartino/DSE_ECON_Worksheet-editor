import { describe, expect, it } from 'vitest';
import { concat, toHex } from './bytes';
import { sha256, objectId } from './kdf';
import { HEADER_LENGTH, MAX_DOCUMENT, openObject, peekGeneration, sealObject } from './object';
import { b64, expectCode, hex, loadVectors, queueRandom } from './vectors';

interface Reader {
  generation: number;
  minGeneration?: number;
}
interface Valid {
  name: string;
  kind: 1 | 2;
  generation: number;
  key: string;
  objectIdHex: string;
  dkHex: string;
  documentB64: string;
  objectB64: string;
  objectSha256Hex: string;
  reader?: Reader;
}
interface MustFail {
  name: string;
  base: string;
  edit: { slices?: [number, number][]; flip?: { offset: number; xor: string }[]; appendHex?: string };
  resultSha256Hex: string;
  expectKey: string;
  expectKind: 1 | 2;
  expectError: string;
  reader?: Reader;
}
interface Whole {
  name: string;
  objectB64: string;
  expectKey: string;
  expectKind: 1 | 2;
  expectError: string;
}
interface Objects {
  vaultIdHex: string;
  vk1Hex: string;
  vk2Hex: string;
  valid: Valid[];
  mustFail: MustFail[];
  mustFailWhole: Whole[];
}
const v = loadVectors<Objects>('objects');
const vaultId = hex(v.vaultIdHex);
const vkOf = (g: number) => hex(g === 1 ? v.vk1Hex : v.vk2Hex);

function applyEdit(base: Uint8Array, edit: MustFail['edit']): Uint8Array {
  let out: Uint8Array = base;
  if (edit.slices) out = concat(...edit.slices.map(([a, b]) => base.subarray(a, b)));
  else out = new Uint8Array(out);
  for (const f of edit.flip ?? []) out[f.offset] ^= parseInt(f.xor, 16);
  if (edit.appendHex) out = concat(out, hex(edit.appendHex));
  return out;
}

async function openAs(bytes: Uint8Array, key: string, kind: 1 | 2, reader: Reader | undefined) {
  const generation = reader?.generation ?? 1;
  const expected =
    key === '__header__'
      ? bytes.slice(24, 56)
      : await objectId(vkOf(generation), vaultId, generation, kind, key);
  return openObject({
    bytes,
    vk: vkOf(generation),
    vaultId,
    generation,
    minGeneration: reader?.minGeneration ?? 1,
    expectedKind: kind,
    expectedObjectId: expected,
  });
}

describe('objects: valid vectors (spec § 6)', () => {
  for (const o of v.valid) {
    it(`${o.name}: opens, and seals again byte for byte`, async () => {
      const bytes = b64(o.objectB64);
      expect(toHex(await sha256(bytes))).toBe(o.objectSha256Hex);
      const opened = await openAs(bytes, o.key, o.kind, o.reader);
      expect(toHex(opened.document)).toBe(toHex(b64(o.documentB64)));
      expect(toHex(opened.dk)).toBe(o.dkHex);
      expect(toHex(opened.sha256)).toBe(o.objectSha256Hex);
      expect(peekGeneration(bytes)).toBe(o.generation);

      const generation = o.reader?.generation ?? 1;
      const base = {
        vk: vkOf(generation),
        vaultId,
        generation,
        kind: o.kind,
        objectId: hex(o.objectIdHex),
        document: b64(o.documentB64),
      };
      // A new object: DK, DK-wrap IV and upload nonce come from the vector's own bytes.
      const dk = hex(o.dkHex);
      const iv = bytes.slice(92, 104);
      const nonce = bytes.slice(152, 184);
      const q1 = queueRandom(dk, iv, nonce);
      const fresh = await sealObject({ ...base, random: q1.random });
      expect(toHex(fresh.bytes)).toBe(toHex(bytes));
      expect(q1.left()).toBe(0);
      // A later upload: the existing DK wrap copied, only the nonce is new.
      const q2 = queueRandom(nonce);
      const again = await sealObject({ ...base, reuse: { dk, wrap: opened.wrap }, random: q2.random });
      expect(toHex(again.bytes)).toBe(toHex(bytes));
      expect(q2.left()).toBe(0);
    });
  }

  it('the second upload copies the first upload\'s DK wrap (bytes 60 to 152)', () => {
    const small = b64(v.valid.find((o) => o.name === 'small')!.objectB64);
    const second = b64(v.valid.find((o) => o.name === 'small-second-upload')!.objectB64);
    expect(toHex(second.subarray(60, 152))).toBe(toHex(small.subarray(60, 152)));
    expect(toHex(second.subarray(152, 184))).not.toBe(toHex(small.subarray(152, 184)));
  });
});

describe('objects: must-fail vectors (spec § 6.5, first error in order)', () => {
  const bases = new Map(v.valid.map((o) => [o.name, b64(o.objectB64)]));
  for (const m of v.mustFail) {
    it(`${m.name} -> ${m.expectError}`, async () => {
      const edited = applyEdit(bases.get(m.base)!, m.edit);
      expect(toHex(await sha256(edited))).toBe(m.resultSha256Hex);
      await expectCode(() => openAs(edited, m.expectKey, m.expectKind, m.reader), m.expectError);
    });
  }
  for (const w of v.mustFailWhole) {
    it(`${w.name} -> ${w.expectError}`, async () => {
      await expectCode(() => openAs(b64(w.objectB64), w.expectKey, w.expectKind, undefined), w.expectError);
    });
  }
});

describe('objects: other rules', () => {
  const small = v.valid.find((o) => o.name === 'small')!;
  const key = small.key;

  it('refuses an object under 8 bytes as truncated, and a bad magic before anything else', async () => {
    await expectCode(() => openAs(new Uint8Array(7), key, 1, undefined), 'truncated');
    await expectCode(() => openAs(new Uint8Array(8), key, 1, undefined), 'bad_magic');
  });

  it('too_large: a body above maxBody is refused before any cryptography', async () => {
    const bytes = new Uint8Array(HEADER_LENGTH + 26_745_216 + 1);
    bytes.set(b64(small.objectB64).subarray(0, 216));
    await expectCode(() => openAs(bytes, key, 1, undefined), 'too_large');
  });

  it('refuses to seal a document above the 25 MiB cap, and a wrong-sized id', async () => {
    const base = { vk: vkOf(1), vaultId, generation: 1, kind: 1 as const, objectId: hex(small.objectIdHex) };
    await expectCode(() => sealObject({ ...base, document: new Uint8Array(MAX_DOCUMENT + 1) }), 'too_large');
    await expect(sealObject({ ...base, objectId: new Uint8Array(31), document: new Uint8Array(1) })).rejects.toThrow();
  });

  it('refuses a reused wrap that belongs to another object', async () => {
    const other = v.valid.find((o) => o.name === 'generation-2')!;
    const bytes = b64(other.objectB64);
    await expectCode(
      () =>
        sealObject({
          vk: vkOf(1),
          vaultId,
          generation: 1,
          kind: 1,
          objectId: hex(small.objectIdHex),
          document: new Uint8Array(0),
          reuse: { dk: hex(other.dkHex), wrap: bytes.slice(60, 152) },
        }),
      'commit_mismatch',
    );
  });

  it('a fresh seal with the system random source opens again, with new random bytes each time', async () => {
    const input = { vk: vkOf(1), vaultId, generation: 1, kind: 1 as const, objectId: hex(small.objectIdHex), document: Uint8Array.of(1, 2, 3) };
    const a = await sealObject(input);
    const b = await sealObject({ ...input, reuse: { dk: a.dk, wrap: a.wrap } });
    expect(toHex(a.bytes)).not.toBe(toHex(b.bytes));
    expect(toHex(b.bytes.subarray(60, 152))).toBe(toHex(a.bytes.subarray(60, 152)));
    expect(toHex(b.bytes.subarray(152, 184))).not.toBe(toHex(a.bytes.subarray(152, 184)));
    const opened = await openObject({
      bytes: b.bytes,
      vk: vkOf(1),
      vaultId,
      generation: 1,
      minGeneration: 1,
      expectedKind: 1,
      expectedObjectId: hex(small.objectIdHex),
    });
    expect(Array.from(opened.document)).toEqual([1, 2, 3]);
  });
});

describe('peekGeneration', () => {
  it('reads nothing from bytes that are not an esv1 object', () => {
    expect(peekGeneration(new TextEncoder().encode(`<!doctype html>${' '.repeat(200)}`))).toBeNull();
    expect(peekGeneration(new Uint8Array(59))).toBeNull();
  });
});
