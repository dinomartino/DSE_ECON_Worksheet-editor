/**
 * Adding a computer by approval (k-0864), end to end: two key cores, the real flows (`pairing.ts`) and
 * a fake Mentor that follows docs/VAULT.md § 14 and can turn hostile (`server.pairing`). The honest
 * path, the joined computer's first sync, then one test or more per row of the design's attack table
 * (Outbox/k-0864/DESIGN.md § 4.4), in its order.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { MemoryCloud } from '@/sync/memorySource';
import { computer, library, paper } from '@/sync/testKit';
import { seededServer, testVault, TEST_KDF, type MadeVault, type TestComputer } from '@/test/encryptedCloudFixture';
import { fromHex, toHex } from '@/vault/bytes';
import { newPairKey, PairNew } from '@/vault/pair';
import { createVaultApi, type VaultApi } from './api';
import { toBase64, type VaultCore } from './core';
import type { FakeVaultServer } from './fakeVaultServer';
import { approveComputer, joinByApproval, type ApproveHooks, type JoinHooks, type PairingOptions } from './pairing';
import { encryptedCloudSource } from './source';
import { memoryStateStore } from './state';
import { memoryShelf, tsVaultCore } from './tsCore';

let vault: MadeVault;
beforeAll(async () => {
  vault = await testVault();
}, 30_000);

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
const never = <T,>() => new Promise<T>(() => {});
const other = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

interface NewComputer {
  name: string;
  core: VaultCore;
  api: VaultApi;
  state: ReturnType<typeof memoryStateStore>;
  clearBase: () => Promise<void>;
  basesCleared: number;
}

/** A computer with no key, signed in to the same account. `clockMs` drives its key core's clock. */
function newComputer(server: FakeVaultServer, name: string, clockMs?: () => number): NewComputer {
  const core = tsVaultCore({ kdf: TEST_KDF, ...(clockMs ? { clock: () => clockMs() / 1000 } : {}) });
  const token = `token-${name}`;
  const api = createVaultApi({ api: server.api, token: async () => token, core, send: server.fetchFor(token) });
  const self: NewComputer = {
    name,
    core,
    api,
    state: memoryStateStore(),
    basesCleared: 0,
    clearBase: async () => {
      self.basesCleared += 1;
    },
  };
  return self;
}

/**
 * The teacher between the two screens: reads code A on N and types it on A, then reads code N on A
 * and types it on N (`typeOnA`/`typeOnN` change what is typed). `pairId` resolves when N's request is out.
 */
function teacher(options: { typeOnA?: (shown: string) => string; typeOnN?: (shown: string) => string } = {}) {
  const onN = deferred<string>();
  const onA = deferred<string>();
  const pairId = deferred<string>();
  const n: JoinHooks = {
    deviceName: 'Staff room iMac',
    onWaiting: (id) => pairId.resolve(id),
    codeN: async (codeA) => {
      onN.resolve(codeA);
      const shown = await onA.promise;
      return options.typeOnN ? options.typeOnN(shown) : shown;
    },
  };
  const a: ApproveHooks = {
    codeA: async () => {
      const shown = await onN.promise;
      return options.typeOnA ? options.typeOnA(shown) : shown;
    },
    onCodeN: (code) => onA.resolve(code),
  };
  return { n, a, codeAOnN: onN.promise, codeNOnA: onA.promise, pairId: pairId.promise };
}

async function world() {
  const seeded = await seededServer(vault);
  return { ...seeded, n: newComputer(seeded.server, 'N') };
}

/** Both flows at once; `abort` ends whatever is still waiting (each test leaves nothing polling). */
function run(a: TestComputer, n: NewComputer, t = teacher(), extra: PairingOptions = {}) {
  const ac = new AbortController();
  const options = { intervalMs: 1, signal: ac.signal, ...extra };
  const approved = approveComputer({ api: a.api, core: a.core }, t.a, options);
  const joined = joinByApproval(n, t.n, options);
  return { approved, joined, abort: () => ac.abort(), t };
}

const bundles = (server: FakeVaultServer) => server.log.filter((l) => l.endsWith('/bundle'));

describe('adding a computer by approval (k-0864)', () => {
  it('the honest path: N joins with the device id it committed to, seeded from A’s index, registered and kept', async () => {
    const { server, a, n } = await world();
    const { approved, joined, t } = run(a, n);
    expect(await approved).toEqual({ status: 'joined' });
    const outcome = await joined;
    expect(outcome).toMatchObject({ status: 'joined', vaultId: vault.created.vaultId });
    if (outcome.status !== 'joined') return;
    expect(await n.core.status()).toMatchObject({ unlocked: true, kept: true, vaultId: vault.created.vaultId, deviceId: outcome.deviceId });
    expect(outcome.deviceId).not.toBe(vault.created.deviceId);
    expect(server.vault()!.devices).toBe(2);
    // The anchor seeds N's index state (A's accepted revision 1), after its base was cleared.
    const kept = await n.state.load();
    expect(kept?.state).toMatchObject({ deviceId: outcome.deviceId, revision: 1, lastGeneration: 1 });
    expect(n.basesCleared).toBe(1);
    // Nothing of the pairing stays in either key core.
    await expect(a.core.pairApprove({ pairId: await t.pairId, code: await t.codeAOnN })).rejects.toMatchObject({ code: 'pair_no_session' });
    // Mentor's row ended as done and its box is gone.
    expect(server.pairingRow(await t.pairId)).toMatchObject({ status: 'done', holdsBox: false });
  });

  it('the joined computer’s first sync keeps both copies and trashes nothing (no base, esv1 § 8.7)', async () => {
    const { a, n } = await world();
    const source = a.source();
    const A = computer(new MemoryCloud(), 'A', undefined, () => source);
    const fromA = paper('Paper from A');
    await A.store.save(fromA);
    await A.sync();
    // A approves with the index its last sync accepted.
    const { joined } = run(a, n);
    expect((await joined).status).toBe('joined');
    const nSource = encryptedCloudSource({ api: n.api, core: n.core, state: n.state, base: { clear: n.clearBase } });
    const N = computer(new MemoryCloud(), 'N', undefined, () => nSource);
    const onN = paper('Paper made on N');
    await N.store.save(onN);
    const first = await N.sync();
    expect(first.counts).toMatchObject({ downloaded: 1, uploaded: 1 });
    expect((await library(N)).sort()).toEqual([`live ${fromA.id} Paper from A`, `live ${onN.id} Paper made on N`].sort());
    await A.sync();
    expect((await library(A)).sort()).toEqual([`live ${fromA.id} Paper from A`, `live ${onN.id} Paper made on N`].sort());
  });

  describe('after the step 8 review', () => {
    it('finding 1: once A sent the key, a new computer that never finishes leaves A saying so', async () => {
      const { server, a, n } = await world();
      // N opens the box but can't register (say, the network went): it forgets the key again.
      n.api.registerDevice = async () => {
        throw new Error('offline');
      };
      const { approved, joined, t } = run(a, n);
      await expect(joined).rejects.toThrow('offline');
      expect(await approved).toEqual({ status: 'unfinished' });
      expect(await n.core.status()).toMatchObject({ unlocked: false, kept: false });
      expect(await n.state.load()).toBeNull();
      expect(server.pairingRow(await t.pairId)).toMatchObject({ status: 'cancelled', cancelReason: 'bad_message', holdsBox: false });
    });

    it('finding 2: a request for a device id the vault already has is refused by Mentor, and by A', async () => {
      const { server, a, n } = await world();
      const info = await n.api.getVault();
      await expect(
        n.api.pairStart({ pairId: 'ab'.repeat(16), vaultId: info.vaultId, generation: info.generation, deviceId: vault.created.deviceId, commitment: 'cd'.repeat(32) }),
      ).rejects.toMatchObject({ code: 'device_exists' });
      // A hostile Mentor shows A a request naming A's own id: A doesn't answer it.
      server.pairing = { requestDeviceId: vault.created.deviceId };
      const { approved, joined, abort } = run(a, n);
      expect(await approved).toEqual({ status: 'bad_reveal' });
      expect(server.log.some((l) => l.endsWith('/answer'))).toBe(false);
      abort();
      expect(await joined).toEqual({ status: 'cancelled' });
    });

    it('finding 3: an answer must come from the sign-in its device registered with', async () => {
      const { server, a, n, join } = await world();
      const b = join('B');
      const bId = (await b.core.status()).deviceId!;
      await b.api.registerDevice(bId, 'Computer B');
      const t = teacher();
      const ac = new AbortController();
      const joined = joinByApproval(n, t.n, { intervalMs: 1, signal: ac.signal });
      const pairId = await t.pairId;
      const key = toBase64((await newPairKey()).publicKey);
      await expect(a.api.pairAnswer(pairId, { key, deviceId: bId })).rejects.toMatchObject({ code: 'device_not_registered' });
      expect(server.pairingRow(pairId)?.status).toBe('open');
      ac.abort();
      expect(await joined).toEqual({ status: 'cancelled' });
    });

    it('finding 3: a computer signed in again points its device at the new sign-in, then approves', async () => {
      const { server, a, n } = await world();
      const again = createVaultApi({ api: server.api, token: async () => 'token-A2', core: a.core, send: server.fetchFor('token-A2') });
      const t = teacher();
      const [approved, joined] = await Promise.all([approveComputer({ api: again, core: a.core }, t.a, { intervalMs: 1 }), joinByApproval(n, t.n, { intervalMs: 1 })]);
      expect(approved).toEqual({ status: 'joined' });
      expect(joined.status).toBe('joined');
    });

    it('finding 4: A accepts the latest index just before answering, so N starts from it', async () => {
      const { a, n, join } = await world();
      const b = join('B');
      await b.api.registerDevice((await b.core.status()).deviceId!, 'Computer B');
      const bSource = b.source();
      const B = computer(new MemoryCloud(), 'B', undefined, () => bSource);
      await B.store.save(paper('Made on B'));
      await B.sync(); // revision 2; A last accepted revision 1
      const aSource = a.source();
      const t = teacher();
      const [approved, joined] = await Promise.all([
        approveComputer({ api: a.api, core: a.core, freshen: async () => void (await aSource.accepted()) }, t.a, { intervalMs: 1 }),
        joinByApproval(n, t.n, { intervalMs: 1 }),
      ]);
      expect(approved).toEqual({ status: 'joined' });
      expect(joined.status).toBe('joined');
      expect((await n.state.load())?.state).toMatchObject({ revision: 2 });
    });

    it('finding 4: A that can’t accept the head doesn’t answer (needs_sync)', async () => {
      const { server, a, n } = await world();
      const t = teacher();
      const ac = new AbortController();
      const waiting = joinByApproval(n, t.n, { intervalMs: 1, signal: ac.signal });
      await t.pairId;
      const out = await approveComputer({ api: a.api, core: a.core, freshen: async () => Promise.reject(new Error('offline')) }, t.a, { intervalMs: 1 });
      expect(out).toEqual({ status: 'needs_sync' });
      expect(server.log.some((l) => l.endsWith('/answer'))).toBe(false);
      ac.abort();
      expect(await waiting).toEqual({ status: 'cancelled' });
    });

    it('finding 6: Start over mid-pairing ends it at once, wiped, and both sides say why', async () => {
      const { server, a, n } = await world();
      const t = teacher();
      const options = { intervalMs: 1 };
      const joined = joinByApproval(n, { ...t.n, codeN: (c) => (t.n.codeN(c, false), never()) }, options);
      const approved = approveComputer({ api: a.api, core: a.core }, { ...t.a, codeA: () => never() }, options);
      await t.codeAOnN;
      server.approveAll = true;
      const confirm = await a.api.confirmStart('delete');
      await a.api.deleteVault(confirm.token, true);
      expect(await joined).toEqual({ status: 'stopped', reason: 'stale' });
      expect(await approved).toEqual({ status: 'stopped', reason: 'stale' });
      expect(server.pairingRow(await t.pairId)).toEqual({ status: 'cancelled', cancelReason: 'stale', holdsBox: false, holdsKeys: false });
    });
  });

  describe('§ 4.4, attack by attack', () => {
    it('swapped key towards A (Mentor reveals a key of its own): A refuses it before any code, N is told', async () => {
      const { server, a, n } = await world();
      const own = await newPairKey();
      server.pairing = { reveal: toBase64(own.publicKey), skipCommitCheck: true };
      const { approved, joined } = run(a, n);
      expect(await approved).toEqual({ status: 'bad_reveal' });
      expect(await joined).toEqual({ status: 'stopped', reason: 'bad_message' });
      expect((await n.core.status()).unlocked).toBe(false);
      expect(bundles(server)).toEqual([]);
    });

    it('swapped key towards N, which is also the fake vault (Mentor plays A): code A fails on the real A, N never gets code N or a box', async () => {
      const { server, a, n } = await world();
      const mentorAsA = await newPairKey();
      server.pairing = { answer: { key: toBase64(mentorAsA.publicKey), deviceId: vault.created.deviceId } };
      const { approved, joined, t } = run(a, n);
      expect(await approved).toEqual({ status: 'wrong_code' });
      expect(await joined).toEqual({ status: 'stopped', reason: 'code_mismatch' });
      // The real A never showed a code N, so the teacher had nothing to type on N.
      let shown = false;
      void t.codeNOnA.then(() => (shown = true));
      await Promise.resolve();
      expect(shown).toBe(false);
      expect(bundles(server)).toEqual([]);
      expect((await n.core.status()).unlocked).toBe(false);
      expect(await n.state.load()).toBeNull();
    });

    it('swapped keys both ways (Mentor in the middle, with a commitment of its own): the codes differ, A sends nothing', async () => {
      const { server, a, n } = await world();
      const t = teacher();
      const ac = new AbortController();
      const joined = joinByApproval(n, t.n, { intervalMs: 1, signal: ac.signal });
      const pairId = await t.pairId;
      const real = (await a.api.pairOpen())!;
      // Mentor plays N towards A (its own key, committed under N's ids) and A towards N.
      const mentorAsN = await PairNew.beginWith(fromHex(real.vaultId), real.generation, fromHex(pairId), fromHex(real.deviceId));
      const mentorAsA = await newPairKey();
      server.pairing = {
        requestCommitment: toHex(mentorAsN.commitment),
        answer: { key: toBase64(mentorAsA.publicKey), deviceId: vault.created.deviceId },
        reveal: toBase64(mentorAsN.yn),
      };
      const approved = await approveComputer({ api: a.api, core: a.core }, t.a, { intervalMs: 1, signal: ac.signal });
      expect(approved).toEqual({ status: 'wrong_code' });
      expect(await joined).toEqual({ status: 'stopped', reason: 'code_mismatch' });
      expect(bundles(server)).toEqual([]);
    });

    it('replay of an old box: N refuses it (commit_mismatch under the new Z) and keeps nothing', async () => {
      const { server, a, n } = await world();
      // A first, honest pairing hands Mentor a box and a revealed key it can replay.
      const first = newComputer(server, 'N1');
      let oldBox = '';
      let oldKey = '';
      const status = first.api.pairStatus.bind(first.api);
      first.api.pairStatus = async (id) => {
        const view = await status(id);
        if (view.box) oldBox = view.box;
        return view;
      };
      const reveal = first.api.pairReveal.bind(first.api);
      first.api.pairReveal = async (id, key) => ((oldKey = key), reveal(id, key));
      expect((await run(a, first).joined).status).toBe('joined');
      expect(oldBox).not.toBe('');
      server.pairing = { box: oldBox };
      const second = run(a, n);
      expect(await second.joined).toEqual({ status: 'failed' });
      // A had sent its box, so it never says a plain "stopped" (review finding 1); Mentor's row says why.
      expect(await second.approved).toEqual({ status: 'unfinished' });
      expect(server.pairingRow(await second.t.pairId)).toMatchObject({ status: 'cancelled', cancelReason: 'bad_message', holdsBox: false });
      expect((await n.core.status()).unlocked).toBe(false);
      expect(await n.state.load()).toBeNull();
      // An old revealed key towards A fails its commitment (the pairId and device id are new).
      const third = newComputer(server, 'N3');
      server.pairing = { reveal: oldKey, skipCommitCheck: true };
      const replayed = run(a, third);
      expect(await replayed.approved).toEqual({ status: 'bad_reveal' });
      expect(await replayed.joined).toEqual({ status: 'stopped', reason: 'bad_message' });
    });

    it('reflected key (A’s own key sent back as N’s): A refuses it', async () => {
      const { server, a, n } = await world();
      const answer = a.api.pairAnswer.bind(a.api);
      a.api.pairAnswer = async (id, body) => {
        server.pairing = { reveal: body.key, skipCommitCheck: true };
        return answer(id, body);
      };
      const { approved, joined } = run(a, n);
      expect(await approved).toEqual({ status: 'bad_reveal' });
      expect(await joined).toEqual({ status: 'stopped', reason: 'bad_message' });
    });

    it('an invalid-curve point as the answer: N refuses it before any multiplication and tells A', async () => {
      const { server, a, n } = await world();
      const offCurve = new Uint8Array(65);
      offCurve[0] = 4;
      offCurve[64] = 1;
      server.pairing = { answer: { key: toBase64(offCurve), deviceId: vault.created.deviceId } };
      const { approved, joined } = run(a, n);
      expect(await joined).toEqual({ status: 'failed' });
      expect(await approved).toEqual({ status: 'stopped', reason: 'bad_message' });
    });

    it('a wrong code on A: one attempt, nothing sent, both sides end', async () => {
      const { server, a, n } = await world();
      const { approved, joined, t } = run(a, n, teacher({ typeOnA: other }));
      expect(await approved).toEqual({ status: 'wrong_code' });
      expect(await joined).toEqual({ status: 'stopped', reason: 'code_mismatch' });
      expect(bundles(server)).toEqual([]);
      expect(server.pairingRow(await t.pairId)).toMatchObject({ status: 'cancelled', cancelReason: 'code_mismatch', holdsKeys: false });
    });

    it('a wrong code on N: nothing opened, both sides end, Mentor drops the box', async () => {
      const { server, a, n } = await world();
      const { approved, joined, t } = run(a, n, teacher({ typeOnN: other }));
      expect(await joined).toEqual({ status: 'wrong_code' });
      // A had sent its box: "unfinished", never a plain "stopped" (review finding 1).
      expect(await approved).toEqual({ status: 'unfinished' });
      expect((await n.core.status()).unlocked).toBe(false);
      expect(server.pairingRow(await t.pairId)).toEqual({ status: 'cancelled', cancelReason: 'code_mismatch', holdsBox: false, holdsKeys: false });
    });

    it('a typed code that isn’t six digits is not an attempt, on either side', async () => {
      const { a, n } = await world();
      const t = teacher();
      const typed: string[] = [];
      const ac = new AbortController();
      const options = { intervalMs: 1, signal: ac.signal };
      const [approved, joined] = await Promise.all([
        approveComputer({ api: a.api, core: a.core }, { ...t.a, codeA: async (r, again) => (typed.push(`A${again}`), again ? t.a.codeA(r, again) : 'abc') }, options),
        joinByApproval(n, { ...t.n, codeN: async (c, again) => (typed.push(`N${again}`), again ? t.n.codeN(c, again) : '12345') }, options),
      ]);
      expect(approved.status).toBe('joined');
      expect(joined.status).toBe('joined');
      expect(typed.sort()).toEqual(['Afalse', 'Atrue', 'Nfalse', 'Ntrue']);
    });

    it('timeout, Mentor’s 10 minutes: a request nobody answers ends as expired', async () => {
      const { server, n } = await world();
      const t = teacher();
      const joined = joinByApproval(n, t.n, { intervalMs: 1 });
      await t.pairId;
      server.advance(600_000);
      expect(await joined).toEqual({ status: 'expired' });
      expect((await n.core.status()).unlocked).toBe(false);
    });

    it('timeout, the key core’s own clock: N’s 600 s end it, Mentor is told, A stops waiting', async () => {
      const { server, a } = await world();
      let clock = 1_000_000;
      const n = newComputer(server, 'N', () => clock);
      const t = teacher();
      const late: JoinHooks = { ...t.n, codeN: async (codeA, again) => ((clock += 600_000), t.n.codeN(codeA, again)) };
      const [approved, joined] = await Promise.all([approveComputer({ api: a.api, core: a.core }, t.a, { intervalMs: 1 }), joinByApproval(n, late, { intervalMs: 1 })]);
      expect(joined).toEqual({ status: 'expired' });
      // A had sent its box: "unfinished" (review finding 1); N told Mentor it ran out of time.
      expect(approved).toEqual({ status: 'unfinished' });
      expect(server.pairingRow(await t.pairId)).toMatchObject({ status: 'cancelled', cancelReason: 'expired', holdsBox: false });
      expect((await n.core.status()).unlocked).toBe(false);
    });

    it('timeout, the flow’s own clock: N gives up after 10 minutes even if Mentor never says so', async () => {
      const { n } = await world();
      let clock = 0;
      const t = teacher();
      const joined = joinByApproval(n, t.n, { intervalMs: 1, now: () => clock });
      await t.pairId;
      clock = 600_000;
      expect(await joined).toEqual({ status: 'expired' });
    });

    describe('two approvers', () => {
      async function three() {
        const w = await world();
        const b = w.join('B');
        // B is set up (its device registered, as unlocking does) and has synced (an index accepted).
        await b.api.registerDevice((await b.core.status()).deviceId!, 'Computer B');
        const source = b.source();
        await computer(new MemoryCloud(), 'B', undefined, () => source).sync();
        return { ...w, b };
      }

      /** Holds each approver's answer until both have read the request; `order` lets them through, the next only once Mentor has answered the one before (k-1034). */
      function gate(order: TestComputer[]) {
        const arrived = new Map<TestComputer, () => void>();
        const finished = new Map(order.map((c) => [c, deferred<void>()]));
        const all = deferred<void>();
        for (const c of order) {
          const answer = c.api.pairAnswer.bind(c.api);
          c.api.pairAnswer = async (id, body) => {
            const go = deferred<void>();
            arrived.set(c, go.resolve);
            if (arrived.size === order.length) all.resolve();
            await go.promise;
            try {
              return await answer(id, body);
            } finally {
              finished.get(c)!.resolve();
            }
          };
        }
        void all.promise.then(async () => {
          for (const c of order) {
            arrived.get(c)!();
            await finished.get(c)!.promise;
          }
        });
      }

      it('Mentor takes the first answer and tells the other it was taken', async () => {
        const { a, b, n } = await three();
        gate([a, b]);
        const t = teacher();
        const options = { intervalMs: 1 };
        const [onA, onB, joined] = await Promise.all([
          approveComputer({ api: a.api, core: a.core }, t.a, options),
          approveComputer({ api: b.api, core: b.core }, t.a, options),
          joinByApproval(n, t.n, options),
        ]);
        expect(onA).toEqual({ status: 'joined' });
        expect(onB).toEqual({ status: 'taken' });
        expect(joined.status).toBe('joined');
      });

      it('a hostile Mentor tells both “yes”: N’s code A fails on the second one, which never seals', async () => {
        const { server, a, b, n } = await three();
        server.pairing = { everyAnswer: true };
        gate([a, b]);
        const t = teacher();
        const ac = new AbortController();
        const options = { intervalMs: 1, signal: ac.signal };
        const joined = joinByApproval(n, t.n, options);
        // The teacher types N's code A on B (the second answer), never on A.
        const onA = approveComputer({ api: a.api, core: a.core }, { ...t.a, codeA: () => never() }, options);
        const onB = await approveComputer({ api: b.api, core: b.core }, t.a, options);
        expect(onB).toEqual({ status: 'wrong_code' });
        expect(await joined).toEqual({ status: 'stopped', reason: 'code_mismatch' });
        expect(await onA).toEqual({ status: 'stopped', reason: 'code_mismatch' });
        expect(bundles(server)).toEqual([]);
      });
    });

    it('two requests: the newer replaces the older, which says so; A sees only the newer', async () => {
      const { server, a, n } = await world();
      const thief = newComputer(server, 'thief');
      const ac = new AbortController();
      const options = { intervalMs: 1, signal: ac.signal };
      const tThief = teacher();
      const older = joinByApproval(thief, tThief.n, options);
      await tThief.pairId;
      const t = teacher();
      const newer = joinByApproval(n, t.n, options);
      await t.pairId;
      const seen: string[] = [];
      const approved = await approveComputer({ api: a.api, core: a.core }, { ...t.a, onRequest: (r) => seen.push(r.pairId) }, options);
      expect(await older).toEqual({ status: 'replaced' });
      expect(approved).toEqual({ status: 'joined' });
      expect((await newer).status).toBe('joined');
      expect(seen).toEqual([await t.pairId]);
    });

    it('talked into typing a stranger’s code: not cryptography; the completed approval is on Mentor’s record (its email)', async () => {
      const { server, a } = await world();
      const stranger = newComputer(server, 'stranger');
      const { approved, joined, t } = run(a, stranger);
      expect(await approved).toEqual({ status: 'joined' });
      expect((await joined).status).toBe('joined');
      const pairId = await t.pairId;
      expect(server.pairingRow(pairId)?.status).toBe('done');
      expect(server.log.filter((l) => l === `POST /vault/pair/${pairId}/done`)).toHaveLength(1);
    });

    it('a crash mid-pairing: the keys were only in memory, a restarted core has no pairing, N kept nothing', async () => {
      const { server, a, n } = await world();
      const t = teacher();
      const ac = new AbortController();
      const options = { intervalMs: 1, signal: ac.signal };
      const joined = joinByApproval(n, { ...t.n, codeN: (c) => (t.n.codeN(c, false), never()) }, options);
      const approved = approveComputer({ api: a.api, core: a.core }, t.a, options);
      const codeN = await t.codeNOnA;
      const pairId = await t.pairId;
      // N "crashes" with code N on A's screen: a restarted N has nothing to check it against.
      const restartedN = tsVaultCore({ kdf: TEST_KDF });
      await expect(restartedN.pairCheckCode({ pairId, code: codeN })).rejects.toMatchObject({ code: 'pair_no_session' });
      expect((await restartedN.status()).unlocked).toBe(false);
      expect(await n.state.load()).toBeNull();
      // A restarted A (key on its shelf) has no pairing either.
      const restartedA = tsVaultCore({ shelf: memoryShelf(vault.kept), kdf: TEST_KDF });
      await expect(restartedA.pairApprove({ pairId, code: await t.codeAOnN })).rejects.toMatchObject({ code: 'pair_no_session' });
      ac.abort();
      expect(await joined).toEqual({ status: 'cancelled' });
      // A had sent its box before the "crash": "unfinished" (review finding 1).
      expect(await approved).toEqual({ status: 'unfinished' });
      expect(server.pairingRow(pairId)).toMatchObject({ status: 'cancelled', cancelReason: 'cancelled', holdsBox: false });
    });

    it('a script in the page guessing on A: one attempt, then the right code is no use', async () => {
      const { server, a, n } = await world();
      const t = teacher();
      const ac = new AbortController();
      const options = { intervalMs: 1, signal: ac.signal };
      const joined = joinByApproval(n, t.n, options);
      let guessed: unknown = null;
      const approved = approveComputer(
        { api: a.api, core: a.core },
        {
          ...t.a,
          codeA: async (request) => {
            const right = await t.codeAOnN;
            guessed = await a.core.pairApprove({ pairId: request.pairId, code: other(right) }).catch((e: unknown) => e);
            return right;
          },
        },
        options,
      );
      await expect(approved).rejects.toMatchObject({ code: 'pair_no_session' });
      expect(guessed).toMatchObject({ code: 'pair_wrong_code' });
      expect(await joined).toEqual({ status: 'stopped', reason: 'cancelled' });
      expect(bundles(server)).toEqual([]);
    });

    it('Mentor drops the request: A keeps waiting until the teacher closes it, N until its time runs out', async () => {
      const { server, a, n } = await world();
      server.pairing = { hide: true };
      const { approved, joined, abort, t } = run(a, n);
      await t.pairId;
      await new Promise((r) => setTimeout(r, 20));
      abort();
      expect(await approved).toEqual({ status: 'cancelled' });
      expect(await joined).toEqual({ status: 'cancelled' });
      expect(server.pairingRow(await t.pairId)).toMatchObject({ status: 'cancelled', cancelReason: 'cancelled' });
    });

    it('Mentor cancels: both sides say so and keep nothing', async () => {
      const { server, a, n } = await world();
      const t = teacher();
      const options = { intervalMs: 1 };
      const joined = joinByApproval(n, { ...t.n, codeN: (c) => (t.n.codeN(c, false), never()) }, options);
      const approved = approveComputer({ api: a.api, core: a.core }, { ...t.a, codeA: () => never() }, options);
      await t.codeAOnN;
      server.cancelPairing(await t.pairId, 'cancelled');
      expect(await joined).toEqual({ status: 'stopped', reason: 'cancelled' });
      expect(await approved).toEqual({ status: 'stopped', reason: 'cancelled' });
      expect((await n.core.status()).unlocked).toBe(false);
    });

    it('a token thief alone: can start requests (rate-limited), can’t answer one without the proof key', async () => {
      const { server, n } = await world();
      const thief = newComputer(server, 'thief');
      const t = teacher();
      const ac = new AbortController();
      const waiting = joinByApproval(n, t.n, { intervalMs: 1, signal: ac.signal });
      const pairId = await t.pairId;
      const res = await server.fetchFor('token-thief')(`${server.api}/vault/pair/${pairId}/answer`, {
        method: 'POST',
        headers: { authorization: 'Bearer token-thief', 'content-type': 'application/json' },
        body: JSON.stringify({ key: toBase64((await newPairKey()).publicKey), deviceId: vault.created.deviceId }),
      });
      expect(res.status).toBe(403);
      expect(JSON.parse(await res.text())).toMatchObject({ error: 'proof_required' });
      expect(server.pairingRow(pairId)?.status).toBe('open');
      ac.abort();
      expect(await waiting).toEqual({ status: 'cancelled' });
      // Five starts an hour, then Mentor refuses (this test's N used one).
      for (let i = 0; i < 4; i += 1) {
        const s = teacher();
        const c = new AbortController();
        const j = joinByApproval(thief, s.n, { intervalMs: 1, signal: c.signal });
        await s.pairId;
        c.abort();
        await j;
      }
      expect(await joinByApproval(thief, teacher().n, { intervalMs: 1 })).toMatchObject({ status: 'rate_limited' });
    });
  });
});
