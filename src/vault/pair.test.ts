/**
 * vectors/esv1/pairing.json and the vendored Wycheproof P-256 ECDH tests (spec § 10, amended
 * 2026-12-12 for § 11.4). The vectors never change: if one fails, the code (or the spec) is wrong.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { toHex } from './bytes';
import { VaultError } from './errors';
import { acceptIndex, type IndexState } from './index';
import { kdf } from './kdf';
import {
  agree,
  BOX_LENGTH,
  buildBundle,
  checkPublicKey,
  newPairKey,
  p256Scalar,
  pairCodes,
  pairCommitment,
  pairTranscript,
  PairApprover,
  PairNew,
  readPairCode,
  sealBox,
  type PairAnchor,
} from './pair';
import { b64, hex, loadVectors, queueRandom } from './vectors';

interface Exchange {
  name: string;
  generation: number;
  vkHex: string;
  pairIdHex: string;
  newDeviceIdHex: string;
  approverDeviceIdHex: string;
  newRandomHex: string;
  newPublicHex: string;
  commitmentHex: string;
  approverRandomHex: string;
  approverPublicHex: string;
  transcriptHex: string;
  zHex: string;
  codeBytesHex: string;
  codeA: string;
  codeN: string;
  anchor: { revision: number; sha256Hex: string } | null;
  passwordRecordHex: string | null;
  bundleHex: string;
  boxIvHex: string;
  boxHex: string;
}

type Step = Record<string, string | number | undefined> & { call: string; expect: string; at?: number };
interface Run {
  name: string;
  exchange: string;
  heldGeneration?: number;
  steps: Step[];
}
interface AnchorScenario {
  name: string;
  state: { deviceIdHex: string; revision: number; sha256Hex: string; lastGeneration: number };
  steps: { object: string; serverRevision: number; intermediates: string[] | null; daysSinceLastAccept?: number; expect: string }[];
}
interface PairingVectors {
  vaultIdHex: string;
  vk1Hex: string;
  vk2Hex: string;
  approverDeviceIdHex: string;
  exchanges: Exchange[];
  approverRuns: Run[];
  newRuns: Run[];
  scalars: { randomHex: string; result: 'drawAgain' | 'ok' }[];
  publicKeys: { scalarHex: string; publicHex: string }[];
  codes: ({ input: string; result: string } | { input: string; expectError: string })[];
  anchorScenarios: AnchorScenario[];
}

const v = loadVectors<PairingVectors>('pairing');
const vault = hex(v.vaultIdHex);
const vkOf = (g: number) => hex(g === 1 ? v.vk1Hex : v.vk2Hex);
const exchanges = new Map(v.exchanges.map((e) => [e.name, e]));
const anchorOf = (e: Exchange): PairAnchor | null => (e.anchor ? { revision: e.anchor.revision, sha256: hex(e.anchor.sha256Hex) } : null);
const recordOf = (e: Exchange) => (e.passwordRecordHex ? hex(e.passwordRecordHex) : null);
const str = (x: string | number | undefined, fallback: string) => (typeof x === 'string' ? x : fallback);

/** `ok` or the VaultError's code; anything else is a bug and rethrown. */
async function outcome<T>(fn: () => Promise<T> | T, onOk: (value: T) => void | Promise<void> = () => {}): Promise<string> {
  let value: T;
  try {
    value = await fn();
  } catch (e) {
    if (e instanceof VaultError) return e.code;
    throw e;
  }
  await onOk(value);
  return 'ok';
}

describe('pairing.json: the values of each exchange', () => {
  it.each(v.exchanges.map((e) => [e.name, e] as const))('%s', async (_name, e) => {
    const [yn, ya] = [hex(e.newPublicHex), hex(e.approverPublicHex)];
    const [pid, nid, aid] = [hex(e.pairIdHex), hex(e.newDeviceIdHex), hex(e.approverDeviceIdHex)];
    const c = await pairCommitment(vault, e.generation, pid, nid, yn);
    expect(toHex(c)).toBe(e.commitmentHex);
    const th = await pairTranscript(vault, e.generation, pid, nid, c, ya, aid, yn);
    expect(toHex(th)).toBe(e.transcriptHex);
    for (const [rand, peer] of [
      [e.newRandomHex, ya],
      [e.approverRandomHex, yn],
    ] as const) {
      const key = await newPairKey(queueRandom(hex(rand)).random);
      expect(toHex(await agree(key.privateKey, peer))).toBe(e.zHex);
    }
    expect(toHex((await newPairKey(queueRandom(hex(e.newRandomHex)).random)).publicKey)).toBe(e.newPublicHex);
    const z = hex(e.zHex);
    const codes = await pairCodes(z, th);
    expect([codes.codeA, codes.codeN, toHex(codes.s)]).toEqual([e.codeA, e.codeN, e.codeBytesHex]);
    expect(toHex(await kdf(z, 'pair code', th))).toBe(e.codeBytesHex);
    const bundle = buildBundle(vault, e.generation, vkOf(e.generation), anchorOf(e), recordOf(e));
    expect(toHex(bundle)).toBe(e.bundleHex);
    const box = await sealBox(z, th, bundle, hex(e.boxIvHex));
    expect(box.length).toBe(BOX_LENGTH);
    expect(toHex(box)).toBe(e.boxHex);
  });
});

describe('pairing.json: the approver', () => {
  it.each(v.approverRuns.map((r) => [r.name, r] as const))('%s', async (_name, run) => {
    const e = exchanges.get(run.exchange)!;
    const g = run.heldGeneration ?? e.generation;
    const a = new PairApprover(vault, g, hex(e.approverDeviceIdHex));
    for (const [i, st] of run.steps.entries()) {
      const what = `${run.name} step ${i} ${st.call}`;
      let got: string;
      if (st.call === 'answer') {
        got = await outcome(
          () =>
            a.answer(
              {
                pairId: hex(str(st.pairIdHex, e.pairIdHex)),
                vaultId: hex(str(st.vaultIdHex, v.vaultIdHex)),
                generation: typeof st.generation === 'number' ? st.generation : e.generation,
                newDeviceId: hex(str(st.newDeviceIdHex, e.newDeviceIdHex)),
                commitment: hex(str(st.commitmentHex, e.commitmentHex)),
              },
              queueRandom(hex(e.approverRandomHex)).random,
            ),
          (ya) => expect(toHex(ya), what).toBe(e.approverPublicHex),
        );
      } else if (st.call === 'openReveal') {
        got = await outcome(
          () => a.openReveal(hex(str(st.newPublicHex, e.newPublicHex)), st.at ?? 0),
          () => expect(a.peekCodeA(), what).toBe(str(st.expectCodeA, e.codeA)),
        );
      } else if (st.call === 'approve') {
        got = await outcome(
          () => a.approve(str(st.code, e.codeA), st.at ?? 0, vkOf(g), anchorOf(e), recordOf(e), queueRandom(hex(e.boxIvHex)).random),
          ({ box, codeN }) => {
            expect(toHex(box), what).toBe(e.boxHex);
            expect(codeN, what).toBe(e.codeN);
          },
        );
      } else {
        throw new Error(`${what}: unknown call`);
      }
      expect(got, what).toBe(st.expect);
    }
  });
});

describe('pairing.json: the new computer', () => {
  it.each(v.newRuns.map((r) => [r.name, r] as const))('%s', async (_name, run) => {
    const e = exchanges.get(run.exchange)!;
    const n = await PairNew.beginWith(vault, e.generation, hex(e.pairIdHex), hex(e.newDeviceIdHex), queueRandom(hex(e.newRandomHex)).random);
    expect(toHex(n.yn)).toBe(e.newPublicHex);
    expect(toHex(n.commitment)).toBe(e.commitmentHex);
    for (const [i, st] of run.steps.entries()) {
      const what = `${run.name} step ${i} ${st.call}`;
      let got: string;
      if (st.call === 'reveal') {
        got = await outcome(
          () => n.reveal(hex(str(st.approverPublicHex, e.approverPublicHex)), hex(str(st.approverDeviceIdHex, e.approverDeviceIdHex)), st.at ?? 0),
          (codeA) => {
            expect(codeA, what).toBe(str(st.expectCodeA, e.codeA));
            if (st.approverPublicHex === undefined) {
              const peek = n.peek()!;
              expect(toHex(peek.th), what).toBe(e.transcriptHex);
              expect(toHex(peek.z), what).toBe(e.zHex);
            }
          },
        );
      } else if (st.call === 'checkCode') {
        got = await outcome(() => n.checkCode(str(st.code, e.codeN), st.at ?? 0));
      } else if (st.call === 'receive') {
        got = await outcome(
          () => n.receive(hex(str(st.boxHex, e.boxHex)), st.at ?? 0),
          (b) => {
            expect(toHex(b.vk), what).toBe(toHex(vkOf(e.generation)));
            expect(toHex(b.vaultId), what).toBe(v.vaultIdHex);
            expect(b.generation, what).toBe(e.generation);
            const anchor = anchorOf(e);
            expect(b.anchor && { revision: b.anchor.revision, sha256: toHex(b.anchor.sha256) }, what).toEqual(
              anchor && { revision: anchor.revision, sha256: toHex(anchor.sha256) },
            );
            expect(b.record && toHex(b.record), what).toBe(e.passwordRecordHex);
          },
        );
      } else {
        throw new Error(`${what}: unknown call`);
      }
      expect(got, what).toBe(st.expect);
    }
  });
});

describe('pairing.json: scalars, public keys, typed codes', () => {
  it('draws a scalar only in [1, n)', () => {
    for (const s of v.scalars) expect(p256Scalar(hex(s.randomHex)) === null, s.randomHex).toBe(s.result === 'drawAgain');
  });

  it('a draw out of range is drawn again', async () => {
    const out = v.scalars.find((s) => s.result === 'drawAgain')!;
    const e = v.exchanges[0];
    const q = queueRandom(hex(out.randomHex), hex(e.newRandomHex));
    expect(toHex((await newPairKey(q.random)).publicKey)).toBe(e.newPublicHex);
    expect(q.left()).toBe(0);
  });

  it.each(v.publicKeys.map((p) => [p.scalarHex.slice(-8), p] as const))('public key of …%s', async (_n, p) => {
    expect(toHex((await newPairKey(queueRandom(hex(p.scalarHex)).random)).publicKey)).toBe(p.publicHex);
  });

  it.each(v.codes.map((c) => [JSON.stringify(c.input), c] as const))('typed code %s', async (_n, c) => {
    const got = await outcome(() => readPairCode(c.input));
    if ('expectError' in c) expect(got).toBe(c.expectError);
    else expect(readPairCode(c.input)).toBe(c.result);
  });
});

describe('pairing.json: the anchor seeds index state', () => {
  const ix = loadVectors<{ objects: Record<string, string> }>('index');
  const objects = new Map(Object.entries(ix.objects).map(([k, s]) => [k, b64(s)]));
  it.each(v.anchorScenarios.map((s) => [s.name, s] as const))('%s', async (_n, sc) => {
    for (const step of sc.steps) {
      const state: IndexState = {
        deviceId: sc.state.deviceIdHex,
        revision: sc.state.revision,
        sha256: sc.state.sha256Hex,
        lastGeneration: sc.state.lastGeneration,
        myLastCommit: 0,
        pending: null,
        maxSeen: {},
        minGeneration: 1,
      };
      const got = await outcome(() =>
        acceptIndex({
          reader: { vaultId: vault, generation: 1, vk: vkOf(1), minGeneration: 1 },
          state,
          bytes: objects.get(step.object)!,
          serverRevision: step.serverRevision,
          intermediates: step.intermediates === null ? null : step.intermediates.map((n) => objects.get(n)!),
          daysSinceLastAccept: step.daysSinceLastAccept ?? 0,
        }),
      );
      expect(got, sc.name).toBe(step.expect);
    }
  });
});

describe('Wycheproof ECDH P-256 (uncompressed points)', () => {
  const path = fileURLToPath(new URL('../../vectors/esv1/wycheproof/ecdh_secp256r1_ecpoint_test.json', import.meta.url));
  const w = JSON.parse(readFileSync(path, 'utf8')) as {
    testGroups: { tests: { tcId: number; public: string; private: string; shared: string; result: string }[] }[];
  };
  const tests = w.testGroups[0].tests;
  it('has the 355 vendored tests', () => expect(tests.length).toBe(355));
  it('valid gives the shared secret; invalid and acceptable are pair_bad_point', async () => {
    for (const t of tests) {
      let d = t.private.replace(/^(00)+(?=.{64}$)/, '');
      d = d.padStart(64, '0');
      const key = await newPairKey(queueRandom(hex(d)).random);
      let got: string;
      try {
        got = toHex(await agree(key.privateKey, hex(t.public)));
      } catch (e) {
        if (!(e instanceof VaultError)) throw e;
        got = e.code;
      }
      expect(got, `tcId ${t.tcId}`).toBe(t.result === 'valid' ? t.shared : 'pair_bad_point');
    }
  });
});

describe('rules no vector covers', () => {
  it('a refused answer ends the earlier pairing (§ 11.4.4)', async () => {
    const e = v.exchanges[0];
    const a = new PairApprover(vault, 1, hex(e.approverDeviceIdHex));
    const req = { pairId: hex(e.pairIdHex), vaultId: vault, generation: 1, newDeviceId: hex(e.newDeviceIdHex), commitment: hex(e.commitmentHex) };
    await a.answer(req, queueRandom(hex(e.approverRandomHex)).random);
    expect(await outcome(() => a.answer({ ...req, vaultId: new Uint8Array(16) }))).toBe('wrong_vault');
    expect(a.pairId).toBeNull();
    expect(await outcome(() => a.openReveal(hex(e.newPublicHex), 0))).toBe('pair_no_session');
  });

  it('two sides with system randomness agree, and each is spent', async () => {
    const vk = new Uint8Array(32).fill(9);
    const n = await PairNew.begin(vault, 1);
    const a = new PairApprover(vault, 1, new Uint8Array(16).fill(3));
    const ya = await a.answer({ pairId: n.pairId, vaultId: vault, generation: 1, newDeviceId: n.newDeviceId, commitment: n.commitment });
    const codeA = await n.reveal(ya, a.deviceId, 0);
    await a.openReveal(n.yn, 0);
    const { box, codeN } = await a.approve(codeA, 1, vk, null, null);
    n.checkCode(codeN, 2);
    const b = await n.receive(box, 3);
    expect(toHex(b.vk)).toBe(toHex(vk));
    expect(await outcome(() => n.receive(box, 0))).toBe('pair_no_session');
    expect(await outcome(() => a.approve(codeA, 0, vk, null, null))).toBe('pair_no_session');
  });

  it('checks a public key by hand before WebCrypto sees it', () => {
    expect(() => checkPublicKey(new Uint8Array(65))).toThrow(VaultError);
  });
});
