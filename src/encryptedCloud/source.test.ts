import { beforeAll, describe, expect, it } from 'vitest';
import { documentKey } from '@/sync/keys';
import { MemoryCloud } from '@/sync/memorySource';
import { computer, edit, library, paper, titles } from '@/sync/testKit';
import { seededServer, testVault, type MadeVault, type TestComputer } from '@/test/encryptedCloudFixture';
import { memoryStateStore } from './state';
import { encryptedCloudSource } from './source';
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
});
