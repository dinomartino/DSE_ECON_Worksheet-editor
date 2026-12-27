import { describe, expect, it } from 'vitest';
import { toHex } from './bytes';
import {
  acceptIndex,
  buildNextIndex,
  buildRepublishedIndex,
  emptyIndexState,
  indexObjectId,
  openIndex,
  parseIndex,
  sealIndex,
  type IndexReader,
  type IndexState,
} from './index';
import { idKey, sha256 } from './kdf';
import { openObject, sealObject } from './object';
import { b64, expectCode, hex, loadVectors, queueRandom } from './vectors';

interface VState {
  deviceIdHex: string;
  revision?: number;
  lastGeneration?: number;
  sha256Hex?: string;
  myLastCommit?: number;
  maxSeen?: Record<string, number>;
  minGeneration?: number;
  pending?: [number, string];
}
interface Step {
  object: string;
  serverRevision: number;
  intermediates: string[] | null;
  daysSinceLastAccept?: number;
  expect: string;
}
interface Scenario {
  name: string;
  readerGeneration?: number;
  previousGeneration?: number;
  state: VState;
  steps: Step[];
}
interface Doc {
  vaultIdHex: string;
  vk1Hex: string;
  vk2Hex: string;
  indexObjectIds: { generation1Hex: string; generation2Hex: string };
  objects: Record<string, string>;
  plaintextOfR2: unknown;
  scenarios: Scenario[];
}
const v = loadVectors<Doc>('index');
const vaultId = hex(v.vaultIdHex);
const obj = (name: string) => b64(v.objects[name]);

function readerOf(s: Scenario): IndexReader {
  const gen = s.readerGeneration ?? 1;
  return {
    vk: hex(gen === 1 ? v.vk1Hex : v.vk2Hex),
    vaultId,
    generation: gen,
    minGeneration: gen,
    previous: s.previousGeneration ? { vk: hex(v.vk1Hex), generation: s.previousGeneration } : undefined,
  };
}

function stateOf(s: VState): IndexState {
  return {
    deviceId: s.deviceIdHex,
    revision: s.revision ?? 0,
    sha256: s.sha256Hex ?? null,
    lastGeneration: s.lastGeneration ?? (s.revision ? 1 : 0), // index.json predates lastGeneration: read it as 1
    myLastCommit: s.myLastCommit ?? 0,
    pending: s.pending ? { revision: s.pending[0], sha256: s.pending[1] } : null,
    maxSeen: s.maxSeen ?? {},
    minGeneration: s.minGeneration ?? 1,
  };
}

async function runScenario(sc: Scenario, objectOf: (name: string) => Uint8Array): Promise<void> {
  let state = stateOf(sc.state);
  const reader = readerOf(sc);
  for (const step of sc.steps) {
    const run = () =>
      acceptIndex({
        reader,
        state,
        bytes: objectOf(step.object),
        serverRevision: step.serverRevision,
        intermediates: step.intermediates === null ? null : step.intermediates.map(objectOf),
        daysSinceLastAccept: step.daysSinceLastAccept,
      });
    if (step.expect === 'ok' || step.expect === 'ok:chain_gap') {
      const got = await run();
      expect(got.note).toBe(step.expect === 'ok' ? null : 'chain_gap');
      expect(got.state.lastGeneration).toBe(got.index.generation);
      state = got.state; // the state changes only after an ok
    } else {
      const before = JSON.stringify(state);
      await expectCode(run, step.expect);
      expect(JSON.stringify(state)).toBe(before);
    }
  }
}

describe('index scenarios (spec § 8.4, § 8.5)', () => {
  for (const sc of v.scenarios) it(sc.name, () => runScenario(sc, obj));
});

interface Walk {
  objectsFrom: string;
  derived: Record<string, { base: string; flip: { offset: number; xor: string }[]; sha256Hex: string }>;
  scenarios: Scenario[];
}
const w = loadVectors<Walk>('index-walk');

describe('index-walk scenarios (spec § 8.5 rule 4, amended 2026-12-10)', () => {
  const objects = new Map<string, Uint8Array>(Object.keys(v.objects).map((n) => [n, obj(n)]));
  const objectOf = (name: string): Uint8Array => {
    const o = objects.get(name);
    if (!o) throw new Error(`unknown object ${name}`);
    return o;
  };

  // Built here, not inside a test, so every scenario below can run on its own (-t).
  for (const [name, d] of Object.entries(w.derived)) {
    const bytes = objectOf(d.base).slice();
    for (const f of d.flip) bytes[f.offset] ^= parseInt(f.xor, 16);
    objects.set(name, bytes);
  }

  it('builds every derived object with the listed hash', async () => {
    expect(w.objectsFrom).toBe('index.json');
    for (const [name, d] of Object.entries(w.derived)) {
      expect(toHex(await sha256(objectOf(name))), name).toBe(d.sha256Hex);
    }
  });

  for (const sc of w.scenarios) {
    it(sc.name, async () => {
      // The derived objects are built in the previous test; build them here too so each case stands alone.
      for (const [name, d] of Object.entries(w.derived)) {
        const bytes = obj(d.base).slice();
        for (const f of d.flip) bytes[f.offset] ^= parseInt(f.xor, 16);
        objects.set(name, bytes);
      }
      await runScenario(sc, objectOf);
    });
  }
});

describe('index objects', () => {
  const reader1 = { vk: hex(v.vk1Hex), vaultId, generation: 1, minGeneration: 1 };

  it('index object ids match the vectors', async () => {
    expect(toHex(await indexObjectId(hex(v.vk1Hex), vaultId, 1))).toBe(v.indexObjectIds.generation1Hex);
    expect(toHex(await indexObjectId(hex(v.vk2Hex), vaultId, 2))).toBe(v.indexObjectIds.generation2Hex);
  });

  it('r2 decrypts to the published plaintext', async () => {
    const opened = await openIndex(obj('r2'), reader1);
    expect(opened.index.revision).toBe(2);
    expect(opened.index.entries.map((e) => e.key)).toEqual(['3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b.worksheet.json']);
    expect(JSON.parse(JSON.stringify(opened.index.raw))).toEqual(v.plaintextOfR2);
  });

  it('every valid index object seals again byte for byte (DK, IV and nonce from its own bytes)', async () => {
    for (const name of Object.keys(v.objects)) {
      const bytes = obj(name);
      const gen = name.startsWith('k') ? 2 : 1;
      const vk = hex(gen === 1 ? v.vk1Hex : v.vk2Hex);
      const idBytes = await indexObjectId(vk, vaultId, gen);
      const o = await openObject({ bytes, vk, vaultId, generation: gen, minGeneration: 1, expectedKind: 2, expectedObjectId: idBytes });
      const { document, dk } = o;
      const q = queueRandom(dk, bytes.slice(92, 104), bytes.slice(152, 184));
      const again = await sealObject({ vk, vaultId, generation: gen, kind: 2, objectId: idBytes, document, random: q.random });
      expect(toHex(again.bytes), name).toBe(toHex(bytes));
    }
  });

  it('parseIndex refuses what § 8.4 says, with the first error in order', async () => {
    const ik = await idKey(hex(v.vk1Hex), vaultId, 1);
    const header = { vaultId, generation: 1 };
    const good = (await openIndex(obj('r2'), reader1)).index.raw;
    const attempt = (mutate: (d: Record<string, unknown>) => void) => {
      const d = JSON.parse(JSON.stringify(good)) as Record<string, unknown>;
      mutate(d);
      return parseIndex(new TextEncoder().encode(JSON.stringify(d)), header, ik);
    };
    await expectCode(() => attempt((d) => (d.format = 'other')), 'index_bad');
    await expectCode(() => attempt((d) => (d.version = '1')), 'index_bad');
    await expectCode(() => attempt((d) => { d.version = 2; delete d.writer; }), 'index_newer_format');
    await expectCode(() => attempt((d) => delete d.entries), 'index_bad');
    await expectCode(() => attempt((d) => (d.prev = null)), 'index_bad');
    await expectCode(() => attempt((d) => (d.revision = 0)), 'index_bad');
    await expectCode(() => attempt((d) => (d.codeWrap = undefined)), 'index_bad');
    await expectCode(() => attempt((d) => (d.writer = 'AA'.repeat(16))), 'index_bad');
    await expectCode(() => attempt((d) => (d.vaultId = '00'.repeat(16))), 'index_generation_mismatch');
    await expectCode(() => attempt((d) => (d.minGeneration = 0)), 'index_generation_mismatch');
    await expectCode(() => attempt((d) => (d.entries = [5])), 'index_bad_entry');
    await expectCode(() => attempt((d) => ((d.entries as Record<string, unknown>[])[0].size = '1')), 'index_bad_entry');
    await expectCode(() => attempt((d) => ((d.entries as Record<string, unknown>[])[0].key = 'é.worksheet.json')), 'index_bad_entry');
    await expectCode(
      () => attempt((d) => { const e = d.entries as unknown[]; e.push(e[0]); }),
      'index_bad_entry',
    );
    await expect(attempt(() => undefined)).resolves.toMatchObject({ revision: 2 });
  });
});

describe('building and sealing the next revision (spec § 8.2, § 8.3)', () => {
  const reader1 = { vk: hex(v.vk1Hex), vaultId, generation: 1, minGeneration: 1 };
  const me = 'aa'.repeat(16);

  it('carries unknown fields forward, drops them for a replaced entry, and the result is accepted', async () => {
    const r2 = await openIndex(obj('r2'), reader1);
    const keyName = r2.index.entries[0].key;
    const doc = buildNextIndex({
      accepted: r2.index,
      acceptedSha256: r2.sha256,
      deviceId: me,
      upserts: [{ key: keyName, objectId: r2.index.entries[0].objectId, sha256: 'bb'.repeat(32), size: 99, fields: { title: 'New title' } }],
    });
    expect((doc.futureField as { kept: boolean }).kept).toBe(true);
    expect(doc.revision).toBe(3);
    expect(doc.prev).toBe(r2.sha256);
    expect(doc.writer).toBe(me);
    expect(JSON.parse(JSON.stringify(doc.devices))).toEqual({
      ...JSON.parse(JSON.stringify(r2.index.raw.devices)),
      [me]: { revision: 3 },
    });
    const entry = (doc.entries as Record<string, unknown>[])[0];
    expect(entry.title).toBe('New title');
    expect(entry.sha256).toBe('bb'.repeat(32));

    const sealed = await sealIndex({ document: doc, vk: reader1.vk, vaultId, generation: 1, reuse: { dk: r2.dk, wrap: r2.wrap } });
    expect(toHex(sealed.bytes.subarray(60, 152))).toBe(toHex(r2.wrap));
    // A computer that holds r2 follows the new revision.
    // Step 4 of § 8.3: the pending commit is saved before the swap.
    const state: IndexState = {
      ...emptyIndexState(me),
      revision: 2,
      sha256: r2.sha256,
      pending: { revision: 3, sha256: sealed.sha256 },
    };
    const accepted = await acceptIndex({ reader: { ...reader1 }, state, bytes: sealed.bytes, serverRevision: 3, intermediates: [] });
    expect(accepted.state.revision).toBe(3);
    expect(accepted.state.myLastCommit).toBe(3);
    expect(accepted.sha256).toBe(sealed.sha256);
  });

  it('keeps an unchanged entry whole (unknown fields too), tombstones, drops, removes devices, sets wraps', async () => {
    const r2 = await openIndex(obj('r2'), reader1);
    const keep = r2.index.entries[0];
    const doc = buildNextIndex({
      accepted: r2.index,
      acceptedSha256: r2.sha256,
      deviceId: me,
      tombstones: [keep.key],
      removeDevices: ['9f417ec29bed5b7f4700eac47c23efba'],
      passwordWrap: 'cc'.repeat(32),
      codeWrap: null,
    });
    const e = (doc.entries as Record<string, unknown>[])[0];
    expect(e.deleted).toBe(true);
    expect(e.title).toBe('Vector paper');
    expect(e.objectId).toBe(keep.objectId);
    expect(JSON.parse(JSON.stringify(doc.devices))['9f417ec29bed5b7f4700eac47c23efba']).toEqual({ revision: 1, removed: true });
    expect(doc.passwordWrap).toBe('cc'.repeat(32));
    expect(doc.codeWrap).toBeNull();
    const dropped = buildNextIndex({ accepted: r2.index, acceptedSha256: r2.sha256, deviceId: me, drop: [keep.key] });
    expect(dropped.entries).toEqual([]);
  });

  it('a re-published list goes above both lists, and speaks for its own only when it vouches (§ 8.7, k-1132)', async () => {
    const head = await openIndex(obj('r2'), reader1);
    const other = '05'.repeat(16);
    const own = '08'.repeat(32);
    const state = { ...emptyIndexState(me), revision: 9, sha256: own, lastGeneration: 1, myLastCommit: 7, maxSeen: { [me]: 7, [other]: 8 } };
    const build = (more: { state?: IndexState; serverRevision?: number; vouch: boolean }) => {
      const doc = buildRepublishedIndex({ head, serverRevision: 2, state, upserts: [], ...more });
      const devices = doc.devices as Record<string, { revision: number }>;
      return { revision: doc.revision, prev: doc.prev, me: devices[me].revision, other: devices[other]?.revision };
    };
    expect(build({ vouch: true })).toEqual({ revision: 10, prev: own, me: 10, other: 8 });
    expect(build({ vouch: false })).toEqual({ revision: 10, prev: head.sha256, me: 10, other: undefined });
    const behind = { ...state, revision: 1, myLastCommit: 1, maxSeen: { [me]: 1 } };
    expect(build({ state: behind, vouch: true })).toEqual({ revision: 3, prev: head.sha256, me: 3, other: undefined });
    expect(build({ state: behind, serverRevision: 6, vouch: true }).revision).toBe(7);
  });

  it('sealIndex refuses a document its own readers would refuse', async () => {
    const r2 = await openIndex(obj('r2'), reader1);
    const doc = buildNextIndex({
      accepted: r2.index,
      acceptedSha256: r2.sha256,
      deviceId: me,
      upserts: [{ key: 'x.worksheet.json', objectId: '00'.repeat(32), sha256: 'bb'.repeat(32), size: 1 }],
    });
    await expectCode(() => sealIndex({ document: doc, vk: reader1.vk, vaultId, generation: 1 }), 'index_bad_entry');
  });

  it('a first index (revision 1) can be written from nothing and read back', async () => {
    const r1 = await openIndex(obj('r1'), reader1);
    expect(r1.index.prev).toBeNull();
    const sealed = await sealIndex({
      document: JSON.parse(JSON.stringify(r1.index.raw)) as never,
      vk: reader1.vk,
      vaultId,
      generation: 1,
    });
    const again = await openIndex(sealed.bytes, reader1);
    expect(again.index.revision).toBe(1);
  });

  it('crash recovery: a pending commit matching the index in hand is accepted from a fetched revision', async () => {
    const r3 = await openIndex(obj('r3'), reader1);
    const mineId = '9f417ec29bed5b7f4700eac47c23efba';
    expect(r3.index.devices[mineId].revision).toBe(3);
    // r4 shows my commit at revision 3, which is not the object served: it must be fetched by revision.
    const state: IndexState = {
      ...emptyIndexState(mineId),
      revision: 3,
      sha256: r3.sha256,
      myLastCommit: 1,
      pending: { revision: 3, sha256: r3.sha256 },
    };
    const run = (fetchRevision?: (r: number) => Promise<Uint8Array | null>) =>
      acceptIndex({ reader: reader1, state, bytes: obj('r4'), serverRevision: 4, intermediates: [], fetchRevision });
    await expectCode(() => run(), 'index_foreign_writer');
    await expectCode(() => run(async () => null), 'index_foreign_writer');
    await expectCode(() => run(async () => obj('r3-fork')), 'index_foreign_writer');
    const ok = await run(async (rev) => (rev === 3 ? obj('r3') : null));
    expect(ok.state.myLastCommit).toBe(3);
    expect(ok.state.pending).toBeNull();
  });
});
