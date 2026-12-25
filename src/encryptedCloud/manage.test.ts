import { beforeAll, describe, expect, it } from 'vitest';
import { memoryBaseStore } from '@/sync/baseStore';
import { documentKey } from '@/sync/keys';
import { MemoryCloud } from '@/sync/memorySource';
import { computer, edit, library, paper } from '@/sync/testKit';
import { seededServer, testVault, TEST_KDF, TEST_PASSWORD, type MadeVault, type TestComputer } from '@/test/encryptedCloudFixture';
import type { FakeVaultServer } from './fakeVaultServer';
import {
  changeKey,
  changePassword,
  checkRecords,
  checkRemember,
  forgotPassword,
  memoryRememberStore,
  newBackupCode,
  overview,
  rememberDue,
  removeComputer,
  resealVault,
  sameGroup,
  skipRemember,
  startOver,
  unlockAgain,
  type ManageDeps,
} from './manage';
import { unlockVault, unlockVaultByCode } from './setup';
import { encryptedCloudSource } from './source';
import { memoryStateStore } from './state';
import { createVaultApi } from './api';
import { memoryShelf, tsVaultCore } from './tsCore';

/**
 * Encrypted cloud after setup (k-0858, PLAN § 4 / § 3.6; esv1 § 11): every action a teacher has in
 * Settings → Storage, against the TypeScript core and a fake Mentor. Argon2id runs at the 64 MiB
 * floor; each new password or code costs one.
 */

const NEW_PASSWORD = 'a brand new cloud storage password 新';
const DAY = 24 * 60 * 60 * 1000;

let vault: MadeVault;
beforeAll(async () => {
  vault = await testVault();
}, 30_000);

/** A computer's Settings → Storage: one live source, sync "held" by running the work at once. */
function manager(server: FakeVaultServer, c: TestComputer, confirm: ManageDeps['confirm'] = async (action) => approve(server, c, action)) {
  const live = c.source();
  const deps: ManageDeps = {
    api: c.api,
    core: c.core,
    source: () => live,
    hold: (work) => work(),
    confirm,
    remember: memoryRememberStore(),
    deviceName: () => c.name,
  };
  return { deps, live };
}

async function approve(server: FakeVaultServer, c: TestComputer, action: Parameters<ManageDeps['confirm']>[0]) {
  const start = await c.api.confirmStart(action);
  server.approve(start.token);
  return start.token;
}

/** A second computer holding the key, registered on Mentor with its name as setup does. */
async function registered(seeded: Awaited<ReturnType<typeof seededServer>>, name: string) {
  const c = seeded.join(name);
  const fresh = await c.core.newDevice({ deviceName: name });
  await c.api.registerDevice(fresh.deviceId, fresh.deviceRecord);
  return { c, id: fresh.deviceId };
}

describe('Encrypted cloud: changing the password (esv1 § 11.1)', () => {
  it('checks the current password here first, refuses the same one, then re-wraps the same key', async () => {
    const seeded = await seededServer(vault);
    const { server, a } = seeded;
    const { deps } = manager(server, a);
    await deps.source().accepted();
    const before = server.vault()!.passwordWrap;

    expect(await changePassword(deps, { current: 'not it at all, not it', next: NEW_PASSWORD })).toEqual({ status: 'wrong_current' });
    expect(server.log.filter((l) => l.startsWith('PUT /vault/password'))).toHaveLength(0);
    expect(await changePassword(deps, { current: TEST_PASSWORD, next: TEST_PASSWORD })).toEqual({ status: 'same' });
    expect(server.vault()!.passwordWrap).toBe(before);

    expect(await changePassword(deps, { current: TEST_PASSWORD, next: NEW_PASSWORD })).toEqual({ status: 'changed' });
    expect(server.vault()!.passwordWrap).not.toBe(before);
    expect(server.vault()!.generation).toBe(1);
    // The index names the new record, so Mentor's records check out; the old password no longer opens it.
    expect(await checkRecords(deps)).toEqual({ password: true, code: true });
    expect(await a.core.checkPassword(NEW_PASSWORD)).toBe('ok');
    expect(await a.core.checkPassword(TEST_PASSWORD)).toBe('wrong');
  }, 60_000);

  it('another computer picks up the new record through the records check', async () => {
    const seeded = await seededServer(vault);
    const { server, a } = seeded;
    const b = seeded.join('B');
    const A = manager(server, a).deps;
    const B = manager(server, b).deps;
    await A.source().accepted();
    await B.source().accepted();
    await changePassword(A, { current: TEST_PASSWORD, next: NEW_PASSWORD });
    expect(await checkRecords(B)).toEqual({ password: true, code: true });
    expect(await b.core.checkPassword(NEW_PASSWORD)).toBe('ok');
  }, 60_000);

  it('a record Mentor swapped without a key holder is reported, not adopted', async () => {
    const seeded = await seededServer(vault);
    const { server, a } = seeded;
    const b = seeded.join('B');
    const A = manager(server, a).deps;
    await A.source().accepted();
    // B (same key) makes a record but never commits its hash: what a hostile Mentor could replay.
    const made = await b.core.newPasswordWrap({ password: NEW_PASSWORD });
    if (made.status !== 'ok') throw new Error(made.status);
    server.setRecords({ passwordWrap: made.passwordWrap });
    expect(await checkRecords(A)).toEqual({ password: false, code: true });
    expect(await a.core.checkPassword(TEST_PASSWORD)).toBe('ok');
  }, 60_000);

  it('Forgot: a website confirmation instead of the current password; nothing without it', async () => {
    const seeded = await seededServer(vault);
    const { server, a } = seeded;
    const before = server.vault()!.passwordWrap;
    const refused = manager(server, a, async () => null).deps;
    await refused.source().accepted();
    expect(await forgotPassword(refused, { next: NEW_PASSWORD })).toEqual({ status: 'cancelled' });
    expect(server.vault()!.passwordWrap).toBe(before);
    const allowed = manager(server, a).deps;
    expect(await forgotPassword(allowed, { next: NEW_PASSWORD })).toEqual({ status: 'changed' });
    expect(await checkRecords(allowed)).toEqual({ password: true, code: true });
  }, 60_000);
});

describe('Encrypted cloud: the backup code (esv1 § 11.2, § 5)', () => {
  it('is saved only once typed back, unlocks a new computer, which then sets a new password', async () => {
    const seeded = await seededServer(vault);
    const { server, a } = seeded;
    const { deps } = manager(server, a);
    await deps.source().accepted();
    const pending = await newBackupCode(deps, () => [1, 5]);
    const groups = pending.code.split('-');
    expect(groups).toHaveLength(7);
    expect(await pending.save([groups[1], groups[4]])).toBe('mismatch');
    expect(server.vault()!.hasCode).toBe(false);
    expect(await pending.save([groups[1].toLowerCase(), ` ${groups[5]} `])).toBe('saved');
    expect(server.vault()!.hasCode).toBe(true);
    expect(await checkRecords(deps)).toEqual({ password: true, code: true });

    // A new computer: a typo never leaves it; the right code unlocks; a new password follows.
    const core = tsVaultCore({ kdf: TEST_KDF });
    const api = createVaultApi({ api: server.api, token: async () => 'token-C', core, send: server.fetchFor('token-C') });
    const state = memoryStateStore();
    const typo = pending.code.slice(0, -1) + (pending.code.endsWith('0') ? '1' : '0');
    const tries = server.vault()!.wrongTries;
    expect((await unlockVaultByCode({ api, core, state }, { code: typo, deviceName: 'C' })).status).toBe('mistyped');
    expect(server.vault()!.wrongTries).toBe(tries);
    expect((await unlockVaultByCode({ api, core, state }, { code: pending.code, deviceName: 'C' })).status).toBe('unlocked');
    const C: ManageDeps = { ...deps, api, core, source: (() => { const s = encryptedCloudSource({ api, core, state, base: { clear: async () => {} } }); return () => s; })() };
    expect(await forgotPassword(C, { next: NEW_PASSWORD })).toEqual({ status: 'changed' });
    expect(await checkRecords(deps)).toEqual({ password: true, code: true });
    expect(await a.core.checkPassword(NEW_PASSWORD)).toBe('ok');

    // Replace (u-w21i): the old code keeps working until the new one is typed back; then only the new one does.
    const next = await newBackupCode(deps);
    const nextGroups = next.code.split('-');
    expect(await next.save(['0000', '0000'])).toBe('mismatch');
    expect((await unlockVaultByCode({ api, core: tsVaultCore({ kdf: TEST_KDF }), state: memoryStateStore() }, { code: pending.code, deviceName: 'D' })).status).toBe('unlocked');
    expect(await next.save([nextGroups[next.askGroups[0]], nextGroups[next.askGroups[1]]])).toBe('saved');
    expect(server.vault()!.hasCode).toBe(true);
    expect((await unlockVaultByCode({ api, core: tsVaultCore({ kdf: TEST_KDF }), state: memoryStateStore() }, { code: pending.code, deviceName: 'E' })).status).not.toBe('unlocked');
    expect((await unlockVaultByCode({ api, core: tsVaultCore({ kdf: TEST_KDF }), state: memoryStateStore() }, { code: next.code, deviceName: 'F' })).status).toBe('unlocked');
    expect(await checkRecords(deps)).toEqual({ password: true, code: true });
  }, 90_000);

  it('type-back forgives case, spaces and look-alike letters', () => {
    expect(sameGroup(' 7kbv ', '7KBV')).toBe(true);
    expect(sameGroup('O1L9', '0119')).toBe(true);
    expect(sameGroup('7KBW', '7KBV')).toBe(false);
  });
});

describe('Encrypted cloud: computers and a full key change (esv1 § 11.3)', () => {
  async function twoComputers() {
    const seeded = await seededServer(vault);
    const { c: b, id: bId } = await registered(seeded, 'B');
    return { server: seeded.server, a: seeded.a, b, bId };
  }

  it('A changes the key: B asks for the new password once, keeps its papers, and shows as moved', async () => {
    const { server, a, b, bId } = await twoComputers();
    const A = manager(server, a);
    const B = manager(server, b);
    const kitA = computer(new MemoryCloud(), 'A', undefined, () => A.live);
    const kitB = computer(new MemoryCloud(), 'B', undefined, () => B.live);
    const doc = paper('Before the key change');
    await kitA.store.save(doc);
    await kitA.sync();
    await kitB.sync();
    expect(await library(kitB)).toEqual([`live ${doc.id} Before the key change`]);

    const steps: number[] = [];
    const out = await changeKey(A.deps, { password: NEW_PASSWORD, withCode: true, progress: (done) => steps.push(done) });
    expect(out.status).toBe('done');
    if (out.status !== 'done') return;
    expect(out.generation).toBe(2);
    expect(out.code?.split('-')).toHaveLength(7);
    expect(server.vault()).toMatchObject({ generation: 2, hasCode: true });
    expect(steps.at(-1)).toBe(1);
    // A keeps syncing on the new key; the old password no longer opens anything.
    const doc2 = paper('After the key change');
    await kitA.store.save(doc2);
    expect((await kitA.sync()).counts.uploaded).toBe(1);
    expect(await a.core.checkPassword(TEST_PASSWORD)).toBe('wrong');

    // B: relock (the new index's generation is newer than its key), never "untrusted".
    const report = await kitB.sync();
    expect(report).toMatchObject({ status: 'unavailable', reason: 'relock' });
    expect(B.live.snapshot()?.lastRefusal).toBe('unknown_generation');
    const list = await overview(A.deps);
    expect(list.computers.find((x) => x.deviceId === bId)).toMatchObject({ name: 'B', moved: false, thisComputer: false });
    expect(list.computers[0]).toMatchObject({ name: 'Computer A', thisComputer: true, moved: true });

    expect((await unlockAgain(B.deps, { password: TEST_PASSWORD })).status).toBe('wrong');
    expect(await unlockAgain(B.deps, { password: NEW_PASSWORD })).toEqual({ status: 'unlocked' });
    expect((await b.core.status()).generation).toBe(2);
    expect((await kitB.sync()).status).toBe('ok');
    expect((await library(kitB)).sort()).toEqual([`live ${doc.id} Before the key change`, `live ${doc2.id} After the key change`].sort());
    const after = await overview(A.deps);
    expect(after.generation).toBe(2);
    expect(after.computers.filter((x) => !x.removed).every((x) => x.moved === true)).toBe(true);
  }, 120_000);

  // It holds no key for the generation in between: the walk stops there (§ 8.5 rule 4, `chain_gap`).
  it('a computer away during two key changes unlocks with the newest password and syncs on', async () => {
    const { server, a, b } = await twoComputers();
    const A = manager(server, a);
    const B = manager(server, b);
    const kitA = computer(new MemoryCloud(), 'A', undefined, () => A.live);
    const kitB = computer(new MemoryCloud(), 'B', undefined, () => B.live);
    const doc = paper('Through two key changes');
    await kitA.store.save(doc);
    await kitA.sync();
    await kitB.sync();
    expect((await changeKey(A.deps, { password: NEW_PASSWORD, withCode: false })).status).toBe('done');
    expect((await changeKey(A.deps, { password: `${NEW_PASSWORD} again`, withCode: false })).status).toBe('done');
    expect(server.vault()!.generation).toBe(3);
    expect(await kitB.sync()).toMatchObject({ status: 'unavailable', reason: 'relock' });
    expect(await unlockAgain(B.deps, { password: `${NEW_PASSWORD} again` })).toEqual({ status: 'unlocked' });
    expect((await kitB.sync()).status).toBe('ok');
    expect(await library(kitB)).toEqual([`live ${doc.id} Through two key changes`]);
  }, 120_000);

  it('a conflict during the switch-over re-reads and finishes; a refused confirmation changes nothing', async () => {
    const { server, a } = await twoComputers();
    const A = manager(server, a);
    const no = manager(server, a, async () => null);
    await A.deps.source().accepted();
    const asked = () => server.log.filter((l) => l === 'POST /vault/confirm').length;
    const before = asked();
    expect(await changeKey(A.deps, { password: TEST_PASSWORD, withCode: false })).toEqual({ status: 'same' });
    expect(asked()).toBe(before);
    expect(await changeKey(no.deps, { password: NEW_PASSWORD, withCode: false })).toEqual({ status: 'cancelled' });
    expect(server.vault()!.generation).toBe(1);
    expect((await a.core.status()).generation).toBe(1);
    server.failNextCommit();
    const out = await changeKey(A.deps, { password: NEW_PASSWORD, withCode: false });
    expect(out).toMatchObject({ status: 'done', generation: 2, code: null });
    expect(server.vault()).toMatchObject({ generation: 2, hasCode: false });
  }, 90_000);

  it('a paper Mentor withholds stops the key change before anything switches', async () => {
    const seeded = await seededServer(vault);
    const { server, a } = seeded;
    const A = manager(server, a);
    const kitA = computer(new MemoryCloud(), 'A', undefined, () => A.live);
    const doc = paper('Held back');
    await kitA.store.save(doc);
    await kitA.sync();
    server.withhold(await a.core.objectId(documentKey(doc.id, 'live')));
    const out = await changeKey(A.deps, { password: NEW_PASSWORD, withCode: false });
    expect(out).toEqual({ status: 'unreadable', key: documentKey(doc.id, 'live') });
    expect(server.vault()!.generation).toBe(1);
    expect((await a.core.status()).generation).toBe(1);
  }, 60_000);

  it('after a key change the base follows the new revisions, so an edit made meanwhile is no conflict', async () => {
    const seeded = await seededServer(vault);
    const { server, a } = seeded;
    const base = memoryBaseStore();
    const live = encryptedCloudSource({ api: a.api, core: a.core, state: a.state, base });
    const deps: ManageDeps = { ...manager(server, a).deps, source: () => live };
    const key = documentKey('p1', 'live');
    const written = await live.write(key, JSON.stringify({ id: 'p1' }), { expectRevision: null });
    if (written.status !== 'ok') throw new Error('write');
    await base.put({ id: 'p1', kind: 'worksheet', place: 'live', hash: 'h', revision: written.revision, schemaVersion: 1 });
    const out = await changeKey(deps, { password: NEW_PASSWORD, withCode: false });
    expect(out.status).toBe('done');
    const listed = await live.list();
    if (listed.status !== 'ok') throw new Error('list');
    const now = listed.entries.find((e) => e.key === key)!.revision;
    expect(now).not.toBe(written.revision);
    expect((await base.load()).get('p1')?.revision).toBe(now);
  }, 60_000);

  it('a removed computer is marked in the index and refused when it unlocks again', async () => {
    const { server, a, b, bId } = await twoComputers();
    const A = manager(server, a);
    const B = manager(server, b);
    await B.deps.source().accepted();
    await removeComputer(A.deps, bId);
    const rows = await overview(A.deps);
    expect(rows.computers.find((x) => x.deviceId === bId)?.removed).toBe(true);
    expect(server.vault()!.removed).toContain(bId);
    await changeKey(A.deps, { password: NEW_PASSWORD, withCode: false });
    expect(await unlockAgain(B.deps, { password: NEW_PASSWORD })).toEqual({ status: 'removed' });
  }, 90_000);
});

describe('Encrypted cloud: the 30-day remember check and start over', () => {
  it('is due 30 days after the last check, asks nothing without a record, and can be turned off', async () => {
    const seeded = await seededServer(vault);
    let now = 1_000_000;
    const deps = { ...manager(seeded.server, seeded.a).deps, now: () => now };
    expect(await rememberDue(deps)).toBe(false); // starts the 30 days
    now += 29 * DAY;
    expect(await rememberDue(deps)).toBe(false);
    now += 2 * DAY;
    expect(await rememberDue(deps)).toBe(true);
    expect(await checkRemember(deps, 'wrong wrong wrong wrong')).toBe('wrong');
    expect(await rememberDue(deps)).toBe(true);
    expect(await checkRemember(deps, TEST_PASSWORD)).toBe('ok');
    expect(await rememberDue(deps)).toBe(false);
    now += 31 * DAY;
    await skipRemember(deps, true);
    expect(await rememberDue(deps)).toBe(false);

    const bare = { ...deps, core: tsVaultCore({ kdf: TEST_KDF }) };
    expect(await rememberDue(bare)).toBe(false);
  }, 60_000);

  it('start over deletes the vault only after the website confirmation', async () => {
    const seeded = await seededServer(vault);
    const { server, a } = seeded;
    let forgot = 0;
    expect(await startOver({ api: a.api, confirm: async () => null }, { withProof: true, forgetHere: async () => void (forgot += 1) })).toBe('cancelled');
    expect(server.vault()?.deleted).toBe(false);
    const deps = manager(server, a).deps;
    expect(await startOver(deps, { withProof: true, forgetHere: async () => void (forgot += 1) })).toBe('deleted');
    expect(server.vault()?.deleted).toBe(true);
    expect(forgot).toBe(1);
  });
});

describe('Encrypted cloud: Mentor lost VAULT_SEAL_KEY (Mentor docs/VAULT.md § 13)', () => {
  it('a set-up computer gives back exactly what Mentor held; sync and new computers work again; the code is dropped', async () => {
    const seeded = await seededServer(vault);
    const { server, a } = seeded;
    const A = manager(server, a);
    const kitA = computer(new MemoryCloud(), 'A', undefined, () => A.live);
    const doc = paper('Kept through the outage');
    await kitA.store.save(doc);
    await kitA.sync();
    const code = await newBackupCode(A.deps, () => [0, 1]);
    const groups = code.code.split('-');
    expect(await code.save([groups[0], groups[1]])).toBe('saved');
    const before = server.vault()!.passwordWrap;

    server.loseSealKey();
    await edit(kitA, doc.id, 'Edited during the outage');
    expect(await kitA.sync()).toMatchObject({ status: 'unavailable', reason: 'reseal' });
    const refused = manager(server, a, async () => null);
    expect(await resealVault(refused.deps, { password: 'not the password, not at all' })).toEqual({ status: 'wrong', triesLeft: null });
    expect(server.vault()!.wrongTries).toBe(0); // checked on this computer: no try spent at Mentor
    expect(await resealVault(refused.deps, { password: TEST_PASSWORD })).toEqual({ status: 'cancelled' });

    expect(await resealVault(A.deps, { password: TEST_PASSWORD })).toEqual({ status: 'done', hadCode: true });
    expect(server.vault()).toMatchObject({ hasCode: false, passwordWrap: before });
    expect(await checkRecords(A.deps)).toEqual({ password: true, code: true });
    expect((await kitA.sync()).status).toBe('ok');
    // Not during an outage: nothing to restore.
    expect(await resealVault(A.deps, { password: TEST_PASSWORD })).toEqual({ status: 'not_needed' });

    // A new computer unlocks with the same password and reads the edit.
    const core = tsVaultCore({ kdf: TEST_KDF });
    const api = createVaultApi({ api: server.api, token: async () => 'token-N', core, send: server.fetchFor('token-N') });
    const state = memoryStateStore();
    expect((await unlockVault({ api, core, state }, { password: TEST_PASSWORD, deviceName: 'N' })).status).toBe('unlocked');
    const kitN = computer(new MemoryCloud(), 'N', undefined, () => encryptedCloudSource({ api, core, state, base: { clear: async () => {} } }));
    await kitN.sync();
    expect(await library(kitN)).toEqual([`live ${doc.id} Edited during the outage`]);
  }, 120_000);

  it('Start over still works during the outage (the proof key is what was lost)', async () => {
    const seeded = await seededServer(vault);
    const { server, a } = seeded;
    server.loseSealKey();
    expect(await startOver(manager(server, a).deps, { withProof: true, forgetHere: async () => {} })).toBe('deleted');
    expect(server.vault()?.deleted).toBe(true);
  });

  it('a computer without its copy of the record sends nothing', async () => {
    const seeded = await seededServer(vault);
    const { server, a } = seeded;
    server.loseSealKey();
    const bare = tsVaultCore({ kdf: TEST_KDF, shelf: memoryShelf({ ...vault.kept, passwordWrap: undefined }) });
    const deps = { ...manager(server, a).deps, core: bare };
    const sent = server.log.length;
    expect(await resealVault(deps, { password: TEST_PASSWORD })).toEqual({ status: 'no_record' });
    expect(server.log.length).toBe(sent);
  });
});

describe('Encrypted cloud: the line drops half way (k-1109)', () => {
  /** A computer whose next request matching `at` acts on Mentor but whose answer, and `after` more requests, are lost. */
  async function dropping(at: RegExp, after = 0) {
    const seeded = await seededServer(vault);
    const inner = seeded.server.fetchFor('token-A');
    const plan = { armed: false, lost: 0 };
    const api = createVaultApi({
      api: seeded.server.api,
      token: async () => 'token-A',
      core: seeded.a.core,
      send: async (url, req) => {
        if (plan.lost > 0) {
          plan.lost -= 1;
          throw new TypeError('Failed to fetch');
        }
        const res = await inner(url, req);
        if (!plan.armed || !at.test(`${req.method} ${new URL(url).pathname}`)) return res;
        plan.armed = false;
        plan.lost = after;
        throw new TypeError('Failed to fetch');
      },
    });
    const source = encryptedCloudSource({ api, core: seeded.a.core, state: seeded.a.state, base: { clear: async () => {} }, pauseMs: 0 });
    const m = manager(seeded.server, seeded.a);
    return { ...seeded, deps: { ...m.deps, api, source: () => source }, source, drop: () => void (plan.armed = true) };
  }

  it('the password was changed though the answer was lost: said so, and the records check stays quiet', async () => {
    const d = await dropping(/PUT .*\/vault\/password$/);
    d.drop();
    expect(await changePassword(d.deps, { current: TEST_PASSWORD, next: NEW_PASSWORD })).toEqual({ status: 'changed' });
    expect(await checkRecords(d.deps)).toEqual({ password: true, code: true });
  }, 60_000);

  it('changed at Mentor, then the line went: changed, and the next check finishes the index', async () => {
    const d = await dropping(/PUT .*\/vault\/password$/);
    const set = d.deps.api.setPassword.bind(d.deps.api);
    const commit = d.source.commitChange;
    d.source.commitChange = async () => Promise.reject(new Error('offline'));
    expect(await changePassword({ ...d.deps, api: { ...d.deps.api, setPassword: set } }, { current: TEST_PASSWORD, next: NEW_PASSWORD })).toEqual({ status: 'changed' });
    d.source.commitChange = commit;
    expect(await checkRecords(d.deps)).toEqual({ password: true, code: true });
  }, 60_000);

  it('Mentor cannot be asked either: unknown, never "nothing was changed"', async () => {
    const d = await dropping(/PUT .*\/vault\/password$/, 20);
    d.drop();
    expect(await changePassword(d.deps, { current: TEST_PASSWORD, next: NEW_PASSWORD })).toEqual({ status: 'unknown' });
  }, 60_000);

  it('a new backup code whose answer was lost is saved', async () => {
    const d = await dropping(/PUT .*\/vault\/code$/);
    const pending = await newBackupCode(d.deps, () => [0, 1]);
    const [one, two] = pending.code.split('-');
    d.drop();
    expect(await pending.save([one, two])).toBe('saved');
    expect(await checkRecords(d.deps)).toEqual({ password: true, code: true });
  }, 60_000);

  it('a key change whose end cannot be learned is unknown', async () => {
    const d = await dropping(/POST .*\/vault\/rekey$/, 20);
    d.drop();
    expect(await changeKey(d.deps, { password: NEW_PASSWORD, withCode: false })).toEqual({ status: 'unknown' });
  }, 60_000);

  it('Start over whose answer was lost: a second try ends it here', async () => {
    const d = await dropping(/DELETE .*\/vault$/, 20);
    let forgotten = 0;
    const forgetHere = async () => void (forgotten += 1);
    d.drop();
    await expect(startOver(d.deps, { withProof: true, forgetHere })).rejects.toThrow();
    const plain = manager(d.server, d.a);
    expect(await startOver(plain.deps, { withProof: true, forgetHere })).toBe('deleted');
    expect(forgotten).toBe(1);
  }, 60_000);

  it('a website confirmation only ever opens a page of Mentor’s', async () => {
    const at = (url: string) =>
      createVaultApi({
        api: 'https://mentor.test/api/app/v1',
        token: async () => 't',
        core: { requestProof: async () => 'x' },
        send: async () => ({ status: 200, header: () => null, text: async () => JSON.stringify({ code: 'C', token: 'T', url }), bytes: async () => new Uint8Array() }),
      }).confirmStart('delete');
    expect((await at('https://mentor.test/vault/confirm')).url).toBe('https://mentor.test/vault/confirm');
    await expect(at('https://other.example/vault/confirm')).rejects.toMatchObject({ code: 'bad_answer' });
  });
});
