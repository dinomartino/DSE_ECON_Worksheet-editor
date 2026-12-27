import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Worksheet } from '@/model/types';
import { stringifyWorksheet } from '@/storage/document';
import { documentKey } from '@/sync/keys';
import { MemoryCloud } from '@/sync/memorySource';
import { plainNamer } from '@/sync/names';
import { readOwnText } from '@/sync/ownText';
import { readHeldAt } from '@/sync/snapshot';
import { computer, edit, library, paper, titles } from '@/sync/testKit';
import { seedCount } from '@/test/sample';
import { TEST_KDF, seededServer, testVault, type MadeVault, type TestComputer } from '@/test/encryptedCloudFixture';
import { memoryStateStore, parseStateFile, serializeStateFile, type KeptState } from './state';
import { memoryShelf, tsVaultCore } from './tsCore';
import { encryptedCloudSource } from './source';
import { VaultNetworkError, blobMs, createVaultApi } from './api';
import { DocumentTooLarge } from '@/sync/types';
import { VaultError } from '@/vault/errors';
import { MAX_DOCUMENT } from '@/vault/object';
import type { NetFetch } from './net';

/**
 * EncryptedCloudSource end to end (k-0857, PLAN § 8 phase 4 "Proves it"): two simulated computers,
 * each with its own key holder and library, through the real sync engine and a fake Mentor that
 * follows Mentor docs/VAULT.md, including a forced conflict, a withheld object and a rollback.
 */

let vault: MadeVault;
beforeAll(async () => {
  vault = await testVault();
}, 30_000);

function machine(c: TestComputer) {
  const source = c.source();
  return { ...computer(new MemoryCloud(), c.name, undefined, () => source), source };
}

async function pair() {
  const seeded = await seededServer(vault);
  const b = seeded.join('B');
  return { ...seeded, A: machine(seeded.a), B: machine(b), b };
}

type Drop = 'head' | 'body' | 'late' | 'resent';

/**
 * Computer A on a line that fails at chosen index commits (`drops`: the nth commit from here, 1-based):
 * - `head`: Mentor committed, no answer arrived;
 * - `body`: Mentor committed, the line went while the answer's body was being read;
 * - `resent`: Mentor committed, but the network sent the request twice and the second answer (409) came;
 * - `late`: the request is still on its way; Mentor gets it only at `deliver()`.
 * `restart()` is the app closed and opened: a new source over what the computer kept.
 */
async function shaky(drops: Record<number, Drop> = {}) {
  const seeded = await seededServer(vault);
  const { server, a } = seeded;
  const plan = { ...drops };
  let nth = 0;
  const waiting: (() => Promise<unknown>)[] = [];
  const inner = server.fetchFor('token-A');
  const send: NetFetch = async (url, req) => {
    const drop = url.endsWith('/vault/index/commit') ? plan[(nth += 1)] : undefined;
    if (drop === 'late') {
      waiting.push(() => inner(url, req));
      throw new TypeError('Failed to fetch');
    }
    const res = await inner(url, req);
    if (drop && res.status !== 200) throw new Error(`the commit to drop was refused (${res.status})`);
    if (drop === 'head') throw new TypeError('Failed to fetch');
    if (drop === 'resent') return { ...res, status: 409, text: async () => JSON.stringify({ error: 'conflict', indexRevision: 2 }) };
    if (drop === 'body') return { ...res, text: async () => { throw new TypeError('network error'); } };
    return res;
  };
  const api = createVaultApi({ api: server.api, token: async () => 'token-A', core: a.core, send });
  const base = { clear: async () => {} };
  const open = () => encryptedCloudSource({ api, core: a.core, state: a.state, base, heldHere: (key) => readHeldAt(A.store, key) });
  let source = open();
  const A = computer(new MemoryCloud(), 'A', undefined, () => ({
    list: () => source.list(),
    read: (key) => source.read(key),
    write: (key, text, o) => source.write(key, text, o),
    remove: (key, o) => source.remove(key, o),
    changes: (cursor) => source.changes(cursor),
  }));
  return {
    ...seeded,
    A,
    api,
    B: machine(seeded.join('B')),
    source: () => source,
    restart: () => void (source = open()),
    deliver: async () => {
      for (const go of waiting.splice(0)) await go();
    },
  };
}

type Shaky = Awaited<ReturnType<typeof shaky>>;

/** The record of an unanswered commit gone, as 1.0.1 left it (`pending: null` on disk), then a restart. */
async function forget(m: Shaky) {
  const { state, acceptedAt } = (await m.a.state.load())!;
  expect(state.pending).not.toBe(null);
  await m.a.state.save({ state: { ...state, pending: null }, acceptedAt });
  m.restart();
}

/** The ids of the live papers Mentor's index names, as another computer reads them. */
async function cloudIds(m: Shaky): Promise<string[]> {
  const listed = await m.join('Reader').source().list();
  return listed.status === 'ok' ? listed.entries.map((e) => e.key.split('/').pop()!.replace('.worksheet.json', '')) : [];
}

/** Another computer writing under A's own device id (esv1 § 8.7, a clone): one commit after A's last. */
async function cloneCommit(m: Shaky, change: { write?: Worksheet; remove?: string; removeDevice?: boolean }) {
  const core = tsVaultCore({ shelf: memoryShelf(m.a.core.held()!), kdf: TEST_KDF });
  const { api: at } = m.server;
  const api = createVaultApi({ api: at, token: async () => 'token-A', core, send: m.server.fetchFor('token-A') });
  const { state, acceptedAt } = (await m.a.state.load())!;
  const clone = encryptedCloudSource({ api, core, state: memoryStateStore({ state, acceptedAt }), base: { clear: async () => {} } });
  const listed = await clone.list();
  if (listed.status !== 'ok') throw new Error(`the clone could not read: ${listed.reason}`);
  const revisionOf = (id: string) => listed.entries.find((e) => e.key === documentKey(id, 'live'))?.revision ?? null;
  if (change.write) {
    const { id } = change.write;
    expect((await clone.write(documentKey(id, 'live'), stringifyWorksheet(change.write), { expectRevision: revisionOf(id) })).status).toBe('ok');
  }
  if (change.remove) expect((await clone.remove(documentKey(change.remove, 'live'), { expectRevision: revisionOf(change.remove)! })).status).toBe('ok');
  if (change.removeDevice) {
    const { devices, deviceId } = await clone.accepted();
    await clone.commitChange({ removeDevices: [Object.keys(devices).find((id) => id !== deviceId)!] });
  }
}

const decoder = new TextDecoder();

describe('EncryptedCloudSource', () => {
  it('a paper on A reaches B, and Mentor never holds its text', async () => {
    const { server, A, B, a } = await pair();
    const doc = paper('Secret mock paper 保密');
    await A.store.save(doc);
    expect((await A.sync()).counts.uploaded).toBe(1);
    expect((await B.sync()).counts.downloaded).toBe(1);
    expect(await library(B)).toEqual([`live ${doc.id} Secret mock paper 保密`]);
    // Every byte that left A for R2 is sealed: neither the title nor the id appears in it.
    const paperObject = await a.core.objectId(documentKey(doc.id, 'live'));
    expect(server.log.some((line) => line === 'PUT r2')).toBe(true);
    const link = await a.api.objectLink(paperObject);
    const stored = decoder.decode((await a.api.getBlob(link.url))!);
    expect(stored).not.toContain('Secret mock paper');
    expect(stored).not.toContain(doc.id);
  });

  it('an edit on A reaches B, and a second run with nothing new uploads nothing', async () => {
    const { A, B } = await pair();
    const doc = paper('One');
    await A.store.save(doc);
    await A.sync();
    await B.sync();
    await edit(A, doc.id, 'Two');
    expect((await A.sync()).counts.uploaded).toBe(1);
    expect((await B.sync()).counts.downloaded).toBe(1);
    expect((await titles(B)).live).toEqual(['Two']);
    const again = await A.sync();
    expect(again.counts.uploaded).toBe(0);
    expect(again.status).toBe('ok');
  });

  it('a paper over the 25 MiB cap stays on its computer, named; every other paper still goes both ways (esv1 § 6.6)', async () => {
    const { A, B, a } = await pair();
    const seal = a.core.sealPaper;
    // The key holder's own refusal, for one paper in the middle of the list.
    a.core.sealPaper = async (key, text) => {
      if (text.includes('PageScans')) throw new VaultError('too_large');
      return seal.call(a.core, key, text);
    };
    const [first, big, last] = [paper('First', { id: 'a-first' }), paper('PageScans', { id: 'b-big' }), paper('Last', { id: 'c-last' })];
    for (const doc of [first, big, last]) await A.store.save(doc);
    await B.store.save(paper('FromB', { id: 'd-from-b' }));
    await B.sync();
    for (const uploaded of [2, 0]) {
      const report = await A.sync();
      expect(report).toMatchObject({ status: 'ok', counts: { uploaded } });
      expect(report.errors).toEqual([{ key: documentKey('b-big', 'live'), message: expect.any(String), tooLarge: true }]);
    }
    await B.sync();
    expect((await titles(A)).live).toEqual(['First', 'FromB', 'Last', 'PageScans']);
    expect((await titles(B)).live).toEqual(['First', 'FromB', 'Last']);
    // Made smaller, it goes up like any other.
    await edit(A, 'b-big', 'FewerScans');
    expect((await A.sync()).errors).toEqual([]);
    await B.sync();
    expect((await titles(B)).live).toEqual(['FewerScans', 'First', 'FromB', 'Last']);
  });

  it('text over the cap is refused before the key holder is asked', async () => {
    const { A, a } = await pair();
    let asked = 0;
    a.core.sealPaper = async () => {
      asked += 1;
      throw new VaultError('too_large');
    };
    const key = documentKey('big', 'live');
    await expect(A.source.write(key, 'x'.repeat(MAX_DOCUMENT + 1), { expectRevision: null })).rejects.toBeInstanceOf(DocumentTooLarge);
    expect(asked).toBe(0);
  });

  it('a forced conflict (both computers edit one paper) keeps both versions on both', async () => {
    const { A, B } = await pair();
    const doc = paper('Start');
    await A.store.save(doc);
    await A.sync();
    await B.sync();
    await edit(A, doc.id, 'FromA');
    await edit(B, doc.id, 'FromB');
    expect((await A.sync()).counts.uploaded).toBe(1);
    const report = await B.sync();
    expect(report.conflicts).toHaveLength(1);
    await A.sync();
    await B.sync();
    expect((await titles(A)).live.sort()).toEqual(['FromA', 'FromB']);
    expect((await titles(B)).live.sort()).toEqual(['FromA', 'FromB']);
  });

  it('a lost compare-and-swap on another paper re-reads the index and commits once more', async () => {
    const { server, A, B } = await pair();
    const one = paper('One');
    await A.store.save(one);
    await A.sync();
    await B.sync();
    await B.store.save(paper('Two'));
    server.failNextCommit();
    const report = await B.sync();
    expect(report.status).toBe('ok');
    expect(report.counts.uploaded).toBe(1);
    expect(report.conflicts).toHaveLength(0);
    await A.sync();
    expect((await titles(A)).live.sort()).toEqual(['One', 'Two']);
  });

  it('a withheld paper is held as unreadable, never trashed, and arrives once Mentor serves it', async () => {
    const { server, A, B, a } = await pair();
    const doc = paper('Withheld');
    await A.store.save(doc);
    await A.sync();
    const objectId = await a.core.objectId(documentKey(doc.id, 'live'));
    server.withhold(objectId);
    const report = await B.sync();
    expect(report.status).toBe('ok');
    expect(report.held.map((h) => h.reason)).toContain('unreadable');
    expect(await library(B)).toEqual([]);
    // A, which has it, keeps it live: an unserved paper is not "deleted remotely".
    await A.sync();
    expect(await library(A)).toEqual([`live ${doc.id} Withheld`]);
    server.withhold(objectId, false);
    expect((await B.sync()).counts.downloaded).toBe(1);
  });

  it('a paper served with other bytes is unreadable, not opened', async () => {
    const { server, A, B, a } = await pair();
    const doc = paper('Swapped');
    await A.store.save(doc);
    await A.sync();
    server.corrupt(await a.core.objectId(documentKey(doc.id, 'live')), new Uint8Array(400));
    const report = await B.sync();
    expect(report.held.map((h) => h.reason)).toContain('unreadable');
    expect(await library(B)).toEqual([]);
  });

  it('a delete on A reaches B as Trash, never as gone', async () => {
    const { A, B } = await pair();
    const doc = paper('Old');
    await A.store.save(doc);
    await A.sync();
    await B.sync();
    await A.store.trash(doc.id);
    await A.sync();
    await B.sync();
    expect(await library(B)).toEqual([`trash ${doc.id} Old`]);
  });

  it('a rolled-back index stops sync as untrusted and changes nothing locally', async () => {
    const { server, A } = await pair();
    const doc = paper('Kept');
    await A.store.save(doc);
    await A.sync();
    await edit(A, doc.id, 'Kept 2');
    await A.sync();
    server.rollbackIndex(2);
    const report = await A.sync();
    expect(report.status).toBe('unavailable');
    expect(report.reason).toBe('untrusted');
    expect(await library(A)).toEqual([`live ${doc.id} Kept 2`]);
    expect(A.source.snapshot()?.lastRefusal).toBe('index_rollback');
  });

  it('offline is unavailable (sync pauses), never an empty cloud', async () => {
    const { server, A } = await pair();
    const doc = paper('Here');
    await A.store.save(doc);
    await A.sync();
    server.offline = true;
    const report = await A.sync();
    expect(report.status).toBe('unavailable');
    expect(report.reason).toBe('offline');
    expect(await library(A)).toEqual([`live ${doc.id} Here`]);
  });

  it('a commit whose answer was lost is recognised as its own on the next read (esv1 § 8.3, rule 7)', async () => {
    const { server, a } = await pair();
    let dropCommitAnswer = true;
    const inner = server.fetchFor('token-A');
    const flaky: NetFetch = async (url, req) => {
      const res = await inner(url, req);
      if (dropCommitAnswer && url.endsWith('/vault/index/commit') && res.status === 200) {
        dropCommitAnswer = false;
        throw new TypeError('connection reset');
      }
      return res;
    };
    const { createVaultApi } = await import('./api');
    const api = createVaultApi({ api: server.api, token: async () => 'token-A', core: a.core, send: flaky });
    const source = encryptedCloudSource({ api, core: a.core, state: a.state, base: { clear: async () => {} } });
    expect((await source.list()).status).toBe('ok');
    const written = await source.write(documentKey('p1', 'live'), JSON.stringify({ id: 'p1' }), { expectRevision: null });
    expect(written).toEqual({ status: 'unavailable', reason: 'offline' });
    expect(server.vault()?.indexRevision).toBe(2);
    const listed = await source.list();
    expect(listed.status).toBe('ok');
    expect(listed.status === 'ok' && listed.entries.map((e) => e.key)).toEqual([documentKey('p1', 'live')]);
  });

  it('with no index state, the base is cleared before the first run (esv1 § 8.7)', async () => {
    const { b } = await pair();
    let cleared = 0;
    const base = { clear: async () => void (cleared += 1) };
    const kept = memoryStateStore();
    const first = encryptedCloudSource({ api: b.api, core: b.core, state: kept, base });
    expect((await first.list()).status).toBe('ok');
    expect(cleared).toBe(1);
    // A second source over the same (now saved) state keeps the base.
    const second = encryptedCloudSource({ api: b.api, core: b.core, state: kept, base });
    expect((await second.list()).status).toBe('ok');
    expect(cleared).toBe(1);
  });

  it('a computer that lost its index state but kept its key carries on under a new device id (esv1 § 8.7)', async () => {
    const { server, a } = await pair();
    const before = server.vault()!.devices;
    let cleared = 0;
    const source = encryptedCloudSource({
      api: a.api,
      core: a.core,
      state: memoryStateStore(),
      base: { clear: async () => void (cleared += 1) },
      deviceName: () => 'Mac again',
    });
    expect((await source.list()).status).toBe('ok');
    expect(server.vault()!.devices).toBe(before + 1);
    expect(cleared).toBe(2);
    expect((await a.core.status()).deviceId).not.toBe(vault.kept.deviceId);
    expect((await source.write(documentKey('n', 'live'), JSON.stringify({ id: 'n' }), { expectRevision: null })).status).toBe('ok');
  });

  it('a paper whose own id is not its key is unreadable', async () => {
    const { a, b } = await pair();
    const sa = a.source();
    await sa.list();
    const written = await sa.write(documentKey('right', 'live'), JSON.stringify({ id: 'wrong' }), { expectRevision: null });
    expect(written.status).toBe('ok');
    const sb = b.source();
    await sb.list();
    expect(await sb.read(documentKey('right', 'live'))).toEqual({ status: 'unreadable' });
  });

  it('a write against a stale revision is a conflict and uploads nothing', async () => {
    const { server, a } = await pair();
    const s = a.source();
    await s.list();
    const key = documentKey('p', 'live');
    const first = await s.write(key, JSON.stringify({ id: 'p' }), { expectRevision: null });
    expect(first.status).toBe('ok');
    const puts = server.log.filter((l) => l === 'PUT r2').length;
    expect(await s.write(key, JSON.stringify({ id: 'p', n: 2 }), { expectRevision: null })).toEqual({ status: 'conflict' });
    expect(server.log.filter((l) => l === 'PUT r2').length).toBe(puts);
  });

  describe('the line drops while papers wait to upload (k-1089)', () => {
    const NAMES = ['One', 'Two', 'Three'];

    for (const drop of ['head', 'body'] as const) {
      for (const [papers, at] of [[2, 1], [2, 2], [3, 1], [3, 2]] as const) {
        for (const restart of [false, true]) {
          it(`${papers} papers, the answer to commit ${at} lost (${drop})${restart ? ', then a restart' : ''}: the next syncs work and every paper arrives once`, async () => {
            const { A, B, source, ...m } = await shaky({ [at]: drop });
            const names = NAMES.slice(0, papers);
            for (const name of names) await A.store.save(paper(name));
            await A.sync();
            if (restart) m.restart();
            const next = await A.sync();
            expect([next.status, next.reason, source().snapshot()?.lastRefusal]).toEqual(['ok', undefined, null]);
            expect((await A.sync()).status).toBe('ok');
            await B.sync();
            expect(await titles(B)).toEqual({ live: [...names].sort(), trash: [] });
            expect(await library(A)).toEqual(await library(B));
          });
        }
      }
    }

    for (const restart of [false, true]) {
      it(`a commit that reaches Mentor only after the next sync read the index${restart ? ' (and a restart)' : ''} is still this computer's own`, async () => {
        const { A, B, source, deliver, api, ...m } = await shaky({ 1: 'late' });
        for (const name of NAMES) await A.store.save(paper(name));
        expect((await A.sync()).reason).toBe('offline');
        if (restart) m.restart();
        // The index is read (nothing new), then the late commit lands, then this run commits its own.
        const uploadGrant = api.uploadGrant;
        api.uploadGrant = async (...args) => {
          api.uploadGrant = uploadGrant;
          await deliver();
          return uploadGrant(...args);
        };
        const next = await A.sync();
        expect([next.status, source().snapshot()?.lastRefusal]).toEqual(['ok', null]);
        expect((await A.sync()).status).toBe('ok');
        await B.sync();
        expect(await titles(B)).toEqual({ live: [...NAMES].sort(), trash: [] });
        expect(await library(A)).toEqual(await library(B));
      });
    }

    it('two commits in a row with no answer: whichever lands is recognised, after a restart too', async () => {
      for (const lands of [0, 1]) {
        const { A, B, source, deliver, restart, server } = await shaky({ 1: 'late', 2: 'late' });
        for (const name of NAMES) await A.store.save(paper(name));
        expect((await A.sync()).reason).toBe('offline');
        expect((await A.sync()).reason).toBe('offline');
        // Mentor takes only the first one to arrive: the other's expectRevision is then old.
        if (lands === 1) server.failNextCommit();
        await deliver();
        restart();
        expect((await A.sync()).status).toBe('ok');
        expect(source().snapshot()?.lastRefusal).toBe(null);
        await B.sync();
        expect(await titles(B)).toEqual({ live: [...NAMES].sort(), trash: [] });
      }
    });

    it('its own commit answered 409 (the network sent it twice) is recognised, not lost', async () => {
      const { A, B, source } = await shaky({ 1: 'resent' });
      for (const name of NAMES) await A.store.save(paper(name));
      const report = await A.sync();
      expect([report.status, source().snapshot()?.lastRefusal]).toEqual(['ok', null]);
      expect(report.conflicts).toEqual([]);
      await B.sync();
      expect(await titles(B)).toEqual({ live: [...NAMES].sort(), trash: [] });
    });

    it('a key change that meets a late commit of its own takes it in and finishes', async () => {
      const { A, api, source, server, deliver } = await shaky({ 1: 'late' });
      server.approveAll = true;
      for (const name of ['One', 'Two']) await A.store.save(paper(name));
      expect((await A.sync()).reason).toBe('offline');
      const out = await source().rekey({
        password: 'another correct horse 經濟 staple',
        withCode: false,
        // The index has been read; the late commit lands while the teacher is on the website.
        confirm: async () => {
          await deliver();
          return (await api.confirmStart('rekey')).token;
        },
      });
      expect(out.status).toBe('done');
      const report = await A.sync();
      expect([report.status, report.conflicts]).toEqual(['ok', []]);
      const listed = await source().list();
      expect(listed.status === 'ok' && listed.entries.length).toBe(2);
    }, 30_000);

    it('an unanswered commit opens no door: an old index, or a commit it never sealed, is still refused', async () => {
      const rolled = await shaky({ 2: 'late' });
      for (const name of ['One', 'Two']) await rolled.A.store.save(paper(name));
      expect((await rolled.A.sync()).reason).toBe('offline');
      rolled.server.rollbackIndex(1);
      expect((await rolled.A.sync()).reason).toBe('untrusted');
      expect(rolled.source().snapshot()?.lastRefusal).toBe('index_rollback');

      const cloned = await shaky({ 1: 'late', 2: 'late' });
      for (const name of ['One', 'Two']) await cloned.A.store.save(paper(name));
      await cloned.A.sync();
      await cloned.A.sync();
      await cloneCommit(cloned, { write: paper('Foreign') });
      expect((await cloned.A.sync()).reason).toBe('untrusted');
      expect((await titles(cloned.A)).live).toEqual(['One', 'Two']);
    });

    it('unanswered commits are kept beside the state, where 1.0.1 passes over them; a file without any is as before', () => {
      const commit = (n: number) => ({ revision: 8, sha256: String(n).repeat(64) });
      const state = { deviceId: 'a'.repeat(32), revision: 7, sha256: 'b'.repeat(64), lastGeneration: 1, myLastCommit: 7, pending: commit(1), maxSeen: {}, minGeneration: 1 };
      const plain: KeptState = { state, acceptedAt: 5 };
      expect(serializeStateFile('v', plain)).toBe(JSON.stringify({ format: 1, sourceId: 'v', state, acceptedAt: 5 }));
      expect(parseStateFile('v', serializeStateFile('v', plain))).toEqual(plain);
      const kept: KeptState = { ...plain, unanswered: [commit(2), commit(3)] };
      const file = JSON.parse(serializeStateFile('v', kept));
      expect(file.state).toEqual(state);
      expect(parseStateFile('v', JSON.stringify(file))).toEqual(kept);
      expect(parseStateFile('v', JSON.stringify({ ...file, unanswered: [commit(2), { revision: 8 }, null] }))).toEqual({ ...plain, unanswered: [commit(2)] });
    });
  });

  describe('a computer 1.0.1 left stuck (k-1089)', () => {
    /** As 1.0.1 left it: Mentor took this computer's commit, and the record of it was overwritten and cleared. */
    async function stuck(...names: string[]) {
      const m = await shaky({ 1: 'body' });
      const papers = names.map((name) => paper(name));
      for (const doc of papers) await m.A.store.save(doc);
      await m.A.sync();
      await forget(m);
      const first = (await m.A.store.list()).map((row) => row.id);
      const entries = await cloudIds(m);
      return { ...m, papers, uploaded: first.find((id) => entries.includes(id))! };
    }

    it('recovers by itself when the forgotten upload is a paper it still holds unchanged', async () => {
      const m = await stuck('One', 'Two', 'Three');
      const before = await library(m.A);
      const report = await m.A.sync();
      expect([report.status, report.conflicts, m.source().snapshot()?.lastRefusal]).toEqual(['ok', [], null]);
      expect(await library(m.A)).toEqual(before);
      await m.B.sync();
      expect(await library(m.B)).toEqual(before);
      m.restart();
      expect((await m.A.sync()).status).toBe('ok');
    });

    it('recovers after other computers went on, and takes their papers in', async () => {
      const m = await stuck('One', 'Two');
      await m.B.store.save(paper('Bee'));
      await m.B.sync();
      await m.B.store.save(paper('Sea'));
      await m.B.sync();
      expect((await m.A.sync()).status).toBe('ok');
      await m.B.sync();
      expect(await titles(m.A)).toEqual({ live: ['Bee', 'One', 'Sea', 'Two'], trash: [] });
      expect(await library(m.A)).toEqual(await library(m.B));
    });

    it('the line failing at any request of the recovery changes nothing; the next sync finishes it', async () => {
      let whole = 0;
      for (let at = 1; whole === 0; at += 1) {
        const m = await stuck('One', 'Two');
        const before = await library(m.A);
        const { index, getBlob, objectLink } = m.api;
        let calls = 0;
        const fail = <A extends unknown[], R>(call: (...args: A) => Promise<R>) => async (...args: A): Promise<R> => {
          if ((calls += 1) === at) throw new VaultNetworkError('gone');
          return call(...args);
        };
        Object.assign(m.api, { index: fail(index), getBlob: fail(getBlob), objectLink: fail(objectLink) });
        const listed = await m.source().list();
        if (calls < at) whole = at;
        else expect(listed).toEqual({ status: 'unavailable', reason: 'offline' });
        Object.assign(m.api, { index, getBlob, objectLink });
        expect((await m.A.sync()).status).toBe('ok');
        expect(await library(m.A)).toEqual(before);
        await m.B.sync();
        expect(await library(m.B)).toEqual(before);
      }
      expect(whole).toBeGreaterThan(6);
    });

    it('recovers when what it forgot was a removal', async () => {
      const m = await shaky({ 3: 'body' });
      const doc = paper('Old');
      await m.A.store.save(doc);
      await m.A.sync();
      await m.A.store.trash(doc.id); // commit 2 writes the Trash copy, commit 3 removes the live one
      await m.A.sync();
      await forget(m);
      const next = await m.A.sync();
      expect([next.status, m.source().snapshot()?.lastRefusal]).toEqual(['ok', null]);
      await m.B.sync();
      expect(await titles(m.B)).toEqual({ live: [], trash: ['Old'] });
      expect(await titles(m.A)).toEqual({ live: [], trash: ['Old'] });
    });

    it('that paper edited since: no proof, so it stays refused and nothing here changes; off and on again keeps both versions', async () => {
      const m = await stuck('One', 'Two');
      await edit(m.A, m.uploaded, 'Edited');
      const before = await library(m.A);
      for (let i = 0; i < 2; i += 1) expect((await m.A.sync()).reason).toBe('untrusted');
      expect(await library(m.A)).toEqual(before);
      // Settings → Storage → turn off, then on with the password: a new device id, no state, no base.
      const again = m.join('A again').source();
      const fresh = computer(new MemoryCloud(), 'A', undefined, () => again);
      for (const row of await m.A.store.list()) await fresh.store.save((await m.A.store.load(row.id))!);
      expect((await fresh.sync()).status).toBe('ok');
      await fresh.sync();
      await m.B.sync();
      const original = m.papers.find((d) => d.id === m.uploaded)!.title.en.map((run) => run.text).join('');
      const other = original === 'One' ? 'Two' : 'One';
      expect(await titles(fresh)).toEqual({ live: ['Edited', original, other].sort(), trash: [] });
      expect(await library(m.B)).toEqual(await library(fresh));
    });

    it('a commit under its id that it can not vouch for stays refused: a foreign paper, version, removal or computer change', async () => {
      const held = paper('Mine');
      for (const change of [
        { write: paper('Foreign') },
        { write: { ...held, title: paper('Changed').title } },
        { remove: held.id },
        { removeDevice: true },
      ]) {
        const m = await shaky();
        await m.A.store.save(held);
        await m.B.store.save(paper('Bee'));
        await m.B.sync();
        await m.A.sync();
        const before = await library(m.A);
        await cloneCommit(m, change);
        const report = await m.A.sync();
        expect([report.reason, m.source().snapshot()?.lastRefusal]).toEqual(['untrusted', 'index_foreign_writer']);
        m.restart();
        expect((await m.A.sync()).reason).toBe('untrusted');
        expect(await library(m.A)).toEqual(before);
      }
    });
  });

  it('a slow read that ends after this computer committed never takes its state back', async () => {
    const seeded = await seededServer(vault);
    const { server, a } = seeded;
    let hold: Promise<void> | undefined;
    let waiting = 0;
    const inner = server.fetchFor('token-A');
    const api = createVaultApi({
      api: server.api,
      token: async () => 'token-A',
      core: a.core,
      send: async (url, req) => {
        const res = await inner(url, req);
        if (hold && req.method === 'GET' && !url.startsWith(server.api)) {
          const until = hold;
          hold = undefined;
          waiting += 1;
          await until;
        }
        return res;
      },
    });
    const source = encryptedCloudSource({ api, core: a.core, state: a.state, base: { clear: async () => {} } });
    expect((await source.write(documentKey('n', 'live'), JSON.stringify({ id: 'n' }), { expectRevision: null })).status).toBe('ok');
    let release!: () => void;
    hold = new Promise((resolve) => (release = resolve));
    const slow = source.accepted();
    await expect.poll(() => waiting).toBe(1);
    await source.commitChange({ codeWrap: { sha256: 'ab'.repeat(32) } });
    const { revision } = (await a.state.load())!.state;
    release();
    expect((await slow).revision).toBe(revision);
    expect((await a.state.load())!.state.revision).toBe(revision);
    expect((await source.list()).status).toBe('ok');
  });

  it('a new device id moves the kept state with it, so the next start finds it', async () => {
    const { a } = await pair();
    const old = memoryStateStore();
    const moved = new Map<string, ReturnType<typeof memoryStateStore>>();
    const source = encryptedCloudSource({
      api: a.api,
      core: a.core,
      state: old,
      base: { clear: async () => {} },
      moveTo: (deviceId) => {
        const store = memoryStateStore();
        moved.set(deviceId, store);
        return store;
      },
    });
    expect((await source.list()).status).toBe('ok');
    const { deviceId } = await a.core.status();
    expect([...moved.keys()]).toEqual([deviceId]);
    expect(old.peek()).toBeNull();
    expect(moved.get(deviceId!)!.peek()!.state).toMatchObject({ deviceId });
    expect(moved.get(deviceId!)!.peek()!.state.revision).toBeGreaterThan(0);
  });

  it('an index sealed on another one than this state is never committed', async () => {
    const { server, a, B } = await pair();
    const seal = a.core.sealNextIndex.bind(a.core);
    let wrong = 1;
    const core = { ...a.core, sealNextIndex: async (change: Parameters<typeof seal>[0]) => {
      const sealed = await seal(change);
      return wrong-- > 0 ? { ...sealed, revision: sealed.revision + 1 } : sealed;
    } };
    const source = encryptedCloudSource({ api: a.api, core, state: a.state, base: { clear: async () => {} } });
    const commits = () => server.log.filter((line) => line.startsWith('POST /vault/index/commit')).length;
    const before = commits();
    expect((await source.write(documentKey('n', 'live'), JSON.stringify({ id: 'n' }), { expectRevision: null })).status).toBe('ok');
    expect(commits()).toBe(before + 1);
    expect((await B.source.list()).status).toBe('ok');
  });

  it('a request that never answers is a dropped line, and its body too', async () => {
    vi.useFakeTimers();
    try {
      const never = () => new Promise<never>(() => {});
      const signals: AbortSignal[] = [];
      const make = (send: NetFetch) => createVaultApi({ api: 'https://mentor.test/api/app/v1', token: async () => 't', core: { requestProof: async () => 'x' }, send });
      const silent = make((_url, req) => (signals.push(req.signal!), never()));
      const cut = make(async () => ({ status: 200, header: () => null, text: never, bytes: never }));
      const got = Promise.allSettled([silent.getVault(), cut.getVault(), silent.getBlob('https://r2.test/x', 1000)]);
      await vi.advanceTimersByTimeAsync(blobMs(1000));
      for (const out of await got) expect(out).toMatchObject({ status: 'rejected', reason: { name: 'VaultNetworkError' } });
      expect(signals.every((s) => s.aborted)).toBe(true);
      expect(blobMs(25 * 1024 * 1024), 'the largest paper has time on a slow line').toBeGreaterThan(10 * 60_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a computer another one removed stops syncing and says so', async () => {
    const seeded = await seededServer(vault);
    const b = seeded.join('B');
    const fresh = await b.core.newDevice({ deviceName: 'B' });
    await b.api.registerDevice(fresh.deviceId, fresh.deviceRecord);
    const B = b.source();
    expect((await B.write(documentKey('n', 'live'), JSON.stringify({ id: 'n' }), { expectRevision: null })).status).toBe('ok');
    await seeded.a.source().commitChange({ removeDevices: [fresh.deviceId] });
    expect(await B.list()).toEqual({ status: 'unavailable', reason: 'removed' });
  });
});

/**
 * Re-publish from this computer (esv1 § 8.7, k-1132): Mentor restores a database backup, so its list and
 * papers go back; computers stand at different versions, some offline until later. Whatever happens, every
 * computer syncs again and no version a teacher made is gone, unless a later one was made from it.
 */
describe('re-publish after Mentor restores a backup', () => {
  async function world(names: string[]) {
    const seeded = await seededServer(vault);
    let clock = Date.now();
    const make = (t: TestComputer) => {
      const open = () =>
        encryptedCloudSource({
          api: t.api,
          core: t.core,
          state: t.state,
          base: { load: () => c.base.load(), put: (entry) => c.base.put(entry), clear: () => c.base.clear() },
          ownText: (key, asCopy) => readOwnText(c.store, plainNamer(t.name), key, asCopy),
          now: () => clock,
          pauseMs: 0,
        });
      let source = open();
      const c: ReturnType<typeof computer> = computer(new MemoryCloud(), t.name, undefined, () => ({
        list: () => source.list(),
        read: (key) => source.read(key),
        write: (key, text, o) => source.write(key, text, o),
        remove: (key, o) => source.remove(key, o),
        changes: (cursor) => source.changes(cursor),
      }));
      return { ...c, t, source: () => source, restart: () => void (source = open()) };
    };
    const machines = names.map((name) => make(name === 'A' ? seeded.a : seeded.join(name)));
    return { server: seeded.server, machines, days: (n: number) => void (clock += n * 86_400_000) };
  }
  type World = Awaited<ReturnType<typeof world>>;
  type Machine = World['machines'][number];

  const press = (m: Machine) => m.source().republish({ confirm: async () => (await m.t.api.confirmStart('republish')).token });

  /** Everyone syncs until nothing moves; who is refused presses Re-publish. How many times each did. */
  async function settleAll(w: World): Promise<Record<string, number>> {
    const presses: Record<string, number> = {};
    for (let round = 0; round < 25; round++) {
      const before = w.server.vault()!.indexRevision;
      let quiet = true;
      for (const m of w.machines) {
        let report = await m.sync();
        if (report.reason === 'untrusted') {
          expect(await press(m)).toEqual({ status: 'done' });
          presses[m.name] = (presses[m.name] ?? 0) + 1;
          report = await m.sync();
        }
        expect(report).toMatchObject({ status: 'ok', errors: [] });
        if (report.held.length || Object.values(report.counts).some((n) => n > 0)) quiet = false;
      }
      if (quiet && w.server.vault()!.indexRevision === before) return presses;
    }
    throw new Error('the computers never settled');
  }

  /** A paper at v1 everywhere; then A saves v2 (A and B have it), E saves v3 and a new paper (only E has them); restore. */
  async function apart(sweep: boolean, more: (w: World) => Promise<void> = async () => {}) {
    const w = await world(['A', 'B', 'C', 'E']);
    const [A, B, , E] = w.machines;
    const doc = paper('v1');
    await A.store.save(doc);
    for (const m of w.machines) await m.sync();
    const restore = w.server.backup();
    await edit(A, doc.id, 'v2');
    await A.sync();
    await B.sync();
    await E.sync();
    await edit(E, doc.id, 'v3');
    await E.store.save(paper('New'));
    await E.sync();
    await more(w);
    restore(sweep);
    return w;
  }
  const settled = async (w: World) => {
    const all = await Promise.all(w.machines.map(titles));
    for (const one of all) expect(one).toEqual(all[0]);
    return all[0];
  };

  for (const [when, later] of [
    ['soon', async () => {}],
    ['after 26 days', async (w: World) => w.days(26)],
    ['after 260 more saves by the others', async (w: World) => { for (let i = 0; i < 260; i++) await w.machines[0].source().commitChange({}); }],
  ] as const) {
    it(`four computers at three versions, the furthest ahead offline and back ${when}: every version reaches every computer`, async () => {
      const w = await apart(true);
      const online = { ...w, machines: w.machines.slice(0, 3) };
      await settleAll(online);
      expect((await settled(online)).live).toEqual(['v1', 'v2']);
      await later(w);
      const presses = await settleAll(w);
      expect(Object.values(presses).every((n) => n === 1)).toBe(true);
      expect(await settled(w)).toEqual({ live: ['New', 'v1', 'v2', 'v3'], trash: [] });
    }, 60_000);
  }

  it('two computers at the same version: one press is enough, the other just follows', async () => {
    const w = await world(['A', 'B']);
    const [A, B] = w.machines;
    const doc = paper('v1');
    await A.store.save(doc);
    for (const m of [A, B]) await m.sync();
    const restore = w.server.backup();
    await edit(A, doc.id, 'v2');
    await A.store.save(paper('New'));
    for (const m of [A, B, A, B]) await m.sync();
    restore(true);
    expect(await settleAll(w)).toEqual({ A: 1 });
    expect(await settled(w)).toEqual({ live: ['New', 'v1', 'v2'], trash: [] });
  });

  it('a computer that saw papers listed but never got them does not speak for them: they are never trashed', async () => {
    const w = await apart(true, async ({ machines: [A] }) => void (await A.source().list()));
    await settleAll({ ...w, machines: w.machines.slice(0, 3) });
    await settleAll(w);
    expect(await settled(w)).toEqual({ live: ['New', 'v1', 'v2', 'v3'], trash: [] });
  });

  it('files the restore left behind are never taken for a new upload, in a re-publish or an ordinary save', async () => {
    const w = await apart(false);
    const [, , C] = w.machines;
    await edit(C, (await C.store.list())[0].id, 'w2');
    expect((await C.sync()).status).toBe('ok');
    C.restart();
    expect((await C.sync()).status).toBe('ok');
    await settleAll(w);
    expect(await settled(w)).toEqual({ live: ['New', 'v2', 'v3', 'w2'], trash: [] });
  });

  it('the refusal is known after a restart; not allowed on the website changes nothing; nothing to do says so', async () => {
    const w = await apart(true);
    const [A] = w.machines;
    A.restart();
    await A.sync();
    expect(A.source().refusal()).toBe('index_rollback');
    const head = w.server.vault()!.indexRevision;
    const kept = await A.t.state.load();
    expect(await A.source().republish({ confirm: async () => null })).toEqual({ status: 'cancelled' });
    expect(w.server.vault()!.indexRevision).toBe(head);
    expect(await A.t.state.load()).toEqual(kept);
    expect(await press(A)).toEqual({ status: 'done' });
    expect(A.source().refusal()).toBe(null);
    expect(await press(A)).toEqual({ status: 'not_needed' });
  });

  it('the answer to the re-publish is lost: it is found again, or the next press finishes it', async () => {
    for (const askable of [true, false]) {
      const w = await apart(true);
      const [A] = w.machines;
      const { commit, index } = A.t.api;
      A.t.api.commit = async (...args) => {
        await commit(...args);
        if (!askable) A.t.api.index = async () => Promise.reject(new VaultNetworkError('gone'));
        throw new VaultNetworkError('gone');
      };
      await A.sync();
      if (askable) expect(await press(A)).toEqual({ status: 'done' });
      else await expect(press(A)).rejects.toBeInstanceOf(VaultNetworkError);
      Object.assign(A.t.api, { commit, index });
      await settleAll(w);
      expect(await settled(w)).toEqual({ live: ['New', 'v1', 'v2', 'v3'], trash: [] });
    }
  });

  it('another computer commits while it re-publishes: it reads again and both are kept', async () => {
    const w = await apart(true);
    w.server.failNextCommit();
    expect(await press(w.machines[0])).toEqual({ status: 'done' });
    await settleAll(w);
    expect(await settled(w)).toEqual({ live: ['New', 'v1', 'v2', 'v3'], trash: [] });
  });

  it('a list another copy of this computer wrote, or a removed computer, is not re-published', async () => {
    const m = await shaky();
    await m.A.store.save(paper('One'));
    await m.A.sync();
    await cloneCommit(m, { write: paper('Foreign') });
    const confirm = vi.fn(async () => 'token');
    await expect(m.source().republish({ confirm })).rejects.toMatchObject({ code: 'index_foreign_writer' });
    expect(confirm).not.toHaveBeenCalled();

    const w = await world(['A', 'B']);
    const [A, B] = w.machines;
    for (const one of [A, B, A]) await one.sync();
    await B.source().commitChange({});
    await B.source().commitChange({});
    const { deviceId } = await B.source().accepted();
    await A.source().commitChange({ removeDevices: [deviceId] });
    // B's own memory is ahead of Mentor's: refused, and the list says B was removed.
    const kept = (await B.t.state.load())!;
    await B.t.state.save({ ...kept, state: { ...kept.state, revision: 50 } });
    B.restart();
    await expect(press(B)).rejects.toMatchObject({ reason: 'removed' });
  });

  /** A repeatable dice: the same seeds every run (`REPUBLISH_SEEDS` for more). */
  const dice = (seed: number) => {
    let a = seed;
    return (n: number) => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) % n;
    };
  };

  it('random lives of 3 to 5 computers, runs stopped part-way, some offline during the re-publishing: nothing lost', async () => {
    for (let seed = 1; seed <= seedCount(process.env.REPUBLISH_SEEDS, 8, 80); seed++) {
      const r = dice(seed);
      const w = await world(['A', 'B', 'C', 'D', 'E'].slice(0, 3 + r(3)));
      const parent = new Map<string, string>();
      let made = 0;
      const live = async (m: Machine) => (await library(m)).filter((row) => row.startsWith('live')).map((row) => row.split(' '));
      const life = async (who: Machine[], steps: number, presses: boolean) => {
        for (let i = 0; i < steps && who.length; i++) {
          const m = who[r(who.length)];
          if (r(2)) {
            const docs = await live(m);
            const title = `t${++made}`;
            if (docs.length && r(3)) {
              const [, id, was] = docs[r(docs.length)];
              parent.set(title, was);
              await edit(m, id, title);
            } else await m.store.save(paper(title));
          }
          const kind = r(5);
          if (kind === 0) {
            await m.source().list(); // Closed right after the list was read.
            continue;
          }
          let left = kind === 1 ? 1 + r(3) : Infinity;
          const report = await m.sync({ shouldStop: () => left-- <= 0 });
          if (r(6) === 0) m.restart();
          if (report.reason === 'untrusted' && presses && r(2)) await press(m);
        }
      };
      await life(w.machines, 6 + r(8), false);
      const restore = w.server.backup();
      await life(w.machines, 3 + r(8), false);
      restore(r(2) === 0);
      await life(w.machines.filter(() => r(3) > 0), r(10), true);
      if (r(3) === 0) w.days(26);
      await settleAll(w);
      const { live: kept, trash } = await settled(w);
      const covered = new Set<string>();
      for (const title of kept) for (let at: string | undefined = title; at; at = parent.get(at)) covered.add(at);
      const lost = Array.from({ length: made }, (_, i) => `t${i + 1}`).filter((title) => !covered.has(title));
      expect({ seed, lost, trash }).toEqual({ seed, lost: [], trash: [] });
    }
  }, 180_000);
});
