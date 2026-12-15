/**
 * k-0864: the pairing methods of `tsVaultCore` (esv1 § 11.4), with the rules `vault_app.rs` keeps:
 * one pairing per side, the page names it, refusals end it (except a bad code format and
 * `pair_no_session`), 600 s per side, the box only after code N, the anchor from the approver's own
 * accepted index. The same cases as `vault_app.rs`'s pairing tests.
 */
import { describe, expect, it } from 'vitest';
import { TEST_KDF } from '@/test/encryptedCloudFixture';
import { VaultError } from '@/vault/errors';
import { BOX_LENGTH } from '@/vault/pair';
import { fromBase64, type PairBegun, type Sealed, type VaultCore } from './core';
import { tsVaultCore } from './tsCore';

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const other = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof VaultError) return e.code;
    if (e instanceof Error) return e.message;
    throw e;
  }
  return 'ok';
}

/** A set-up computer that has accepted its first index (one paper). */
async function approver(clock?: () => number) {
  const a = tsVaultCore({ kdf: TEST_KDF, ...(clock ? { clock } : {}) });
  const created = await a.create({ password: 'correct horse battery staple', deviceName: 'Room 3 laptop' });
  const paper = await a.sealPaper('papers/one', '第一份');
  const first = await a.sealNextIndex({ upserts: [{ key: 'papers/one', sha256: paper.sha256, size: paper.size }], tombstones: [] });
  const state = {
    deviceId: created.deviceId,
    revision: 0,
    sha256: null,
    lastGeneration: 0,
    myLastCommit: 0,
    pending: { revision: 1, sha256: first.sha256 },
    maxSeen: {},
    minGeneration: 1,
  };
  await a.acceptIndex({ state, bytes: first.bytes, serverRevision: 1, intermediates: [], daysSinceLastAccept: 0, pendingObject: null });
  return { a, created, first, paper };
}

const request = (b: PairBegun, vaultId: string) => ({ pairId: b.pairId, vaultId, generation: 1, deviceId: b.deviceId, commitment: b.commitment });

async function upToCodes(a: VaultCore, n: VaultCore, vaultId: string) {
  const begun = await n.pairBegin({ vaultId, generation: 1 });
  const answered = await a.pairAnswer(request(begun, vaultId));
  const revealed = await n.pairReveal({ pairId: begun.pairId, key: answered.key, deviceId: answered.deviceId });
  await a.pairOpenReveal({ pairId: begun.pairId, key: revealed.key });
  return { begun, answered, revealed };
}

// Every test makes one or two vaults: real Argon2id at the 64 MiB floor, ~1 s each idle (k-0884).
describe('tsVaultCore pairing (k-0864)', { timeout: 30_000 }, () => {
  it('a new computer joins by approval', async () => {
    const { a, created, first, paper } = await approver();
    const n = tsVaultCore({ kdf: TEST_KDF });
    const { begun, revealed, answered } = await upToCodes(a, n, created.vaultId);
    expect(answered.deviceId).toBe(created.deviceId);
    const approved = await a.pairApprove({ pairId: begun.pairId, code: `${revealed.codeA.slice(0, 3)} ${revealed.codeA.slice(3)}` });
    expect(fromBase64(approved.box).length).toBe(BOX_LENGTH);
    expect(await codeOf(a.pairApprove({ pairId: begun.pairId, code: revealed.codeA }))).toBe('pair_no_session');

    const finish = { pairId: begun.pairId, box: approved.box, deviceName: 'Staff room iMac' };
    expect(await codeOf(n.pairFinish(finish))).toBe('pair_no_session');
    await n.pairCheckCode({ pairId: begun.pairId, code: approved.codeN });
    const joined = await n.pairFinish(finish);
    expect(joined.deviceId).toBe(begun.deviceId);
    expect(joined.vaultId).toBe(created.vaultId);
    expect(await n.status()).toMatchObject({ unlocked: true, kept: false, passwordRecord: true });
    expect(joined.state).toEqual({
      deviceId: begun.deviceId,
      revision: 1,
      sha256: first.sha256,
      lastGeneration: 1,
      myLastCommit: 0,
      pending: null,
      maxSeen: {},
      minGeneration: 1,
    });
    const out = await n.acceptIndex({ state: joined.state!, bytes: first.bytes, serverRevision: 1, intermediates: [], daysSinceLastAccept: 0, pendingObject: null });
    expect(out.revision).toBe(1);
    expect(await n.openPaper('papers/one', (paper as Sealed).bytes)).toBe('第一份');
    const fromN = await n.sealPaper('papers/two', 'from N');
    expect(await a.openPaper('papers/two', fromN.bytes)).toBe('from N');
    expect(await a.openDeviceNames([{ deviceId: joined.deviceId, name: joined.deviceRecord }])).toEqual(['Staff room iMac']);
  });

  it('a wrong code ends the pairing; a bad format does not', async () => {
    const { a, created } = await approver();
    const n = tsVaultCore({ kdf: TEST_KDF });
    let { begun, revealed } = await upToCodes(a, n, created.vaultId);
    for (const bad of ['12345', '1234567', '１２３４５６', '12a456', '']) {
      expect(await codeOf(a.pairApprove({ pairId: begun.pairId, code: bad })), bad).toBe('pair_bad_code_format');
    }
    expect(await codeOf(a.pairApprove({ pairId: toHex(new Uint8Array(16).fill(1)), code: revealed.codeA }))).toBe('pair_no_session');
    expect(await codeOf(a.pairApprove({ pairId: begun.pairId, code: other(revealed.codeA) }))).toBe('pair_wrong_code');
    expect(await codeOf(a.pairApprove({ pairId: begun.pairId, code: revealed.codeA }))).toBe('pair_no_session');

    ({ begun, revealed } = await upToCodes(a, n, created.vaultId));
    const approved = await a.pairApprove({ pairId: begun.pairId, code: revealed.codeA });
    expect(await codeOf(n.pairCheckCode({ pairId: begun.pairId, code: '12 34' }))).toBe('pair_bad_code_format');
    expect(await codeOf(n.pairCheckCode({ pairId: begun.pairId, code: other(approved.codeN) }))).toBe('pair_wrong_code');
    expect(await codeOf(n.pairCheckCode({ pairId: begun.pairId, code: approved.codeN }))).toBe('pair_no_session');
    expect(await codeOf(n.pairFinish({ pairId: begun.pairId, box: approved.box, deviceName: 'x' }))).toBe('pair_no_session');
    expect((await n.status()).unlocked).toBe(false);
  });

  it('a key swapped by the relay never matches', async () => {
    const { a, created } = await approver();
    const n = tsVaultCore({ kdf: TEST_KDF });
    const begun = await n.pairBegin({ vaultId: created.vaultId, generation: 1 });
    await a.pairAnswer(request(begun, created.vaultId));
    const m = await approver();
    const fake = await m.a.pairAnswer(request(begun, m.created.vaultId));
    const revealed = await n.pairReveal({ pairId: begun.pairId, key: fake.key, deviceId: fake.deviceId });
    await a.pairOpenReveal({ pairId: begun.pairId, key: revealed.key });
    expect(await codeOf(a.pairApprove({ pairId: begun.pairId, code: revealed.codeA }))).toBe('pair_wrong_code');
  });

  it('refusals and what they end', async () => {
    const { a, created } = await approver();
    const n = tsVaultCore({ kdf: TEST_KDF });
    expect(await codeOf(a.pairBegin({ vaultId: created.vaultId, generation: 1 }))).toBe('already_unlocked');
    const fresh = tsVaultCore({ kdf: TEST_KDF });
    const otherVault = await fresh.create({ password: 'correct horse battery staple', deviceName: 'x' });
    let begun = await n.pairBegin({ vaultId: otherVault.vaultId, generation: 1 });
    expect(await codeOf(fresh.pairAnswer(request(begun, otherVault.vaultId)))).toBe('pair_needs_sync');

    begun = await n.pairBegin({ vaultId: created.vaultId, generation: 1 });
    expect(await codeOf(a.pairAnswer(request(begun, otherVault.vaultId)))).toBe('wrong_vault');
    expect(await codeOf(a.pairAnswer({ ...request(begun, created.vaultId), generation: 2 }))).toBe('unknown_generation');
    expect(await codeOf(a.pairAnswer({ ...request(begun, created.vaultId), commitment: 'zz' }))).toBe('bad_record');
    await a.pairAnswer(request(begun, created.vaultId));
    expect(await codeOf(a.pairAnswer({ ...request(begun, created.vaultId), generation: 0 }))).toBe('old_generation');
    expect(await codeOf(a.pairOpenReveal({ pairId: begun.pairId, key: 'BA==' }))).toBe('pair_no_session');

    const answered = await a.pairAnswer(request(begun, created.vaultId));
    expect(await codeOf(a.pairOpenReveal({ pairId: begun.pairId, key: answered.key }))).toBe('pair_commit_mismatch');
    expect(await codeOf(a.pairOpenReveal({ pairId: begun.pairId, key: answered.key }))).toBe('pair_no_session');

    for (const key of ['@@', '']) {
      const b = await n.pairBegin({ vaultId: created.vaultId, generation: 1 });
      expect(await codeOf(n.pairReveal({ pairId: b.pairId, key, deviceId: toHex(new Uint8Array(16).fill(1)) }))).toBe('pair_bad_point');
      expect(await codeOf(n.pairCheckCode({ pairId: b.pairId, code: '000000' }))).toBe('pair_no_session');
    }
    begun = await n.pairBegin({ vaultId: created.vaultId, generation: 1 });
    const ans = await a.pairAnswer(request(begun, created.vaultId));
    expect(await codeOf(n.pairReveal({ pairId: begun.pairId, key: ans.key, deviceId: 'abcd' }))).toBe('bad_record');
    expect(await codeOf(n.pairReveal({ pairId: begun.pairId, key: ans.key, deviceId: ans.deviceId }))).toBe('pair_no_session');

    // A new request ends the earlier one, even when it is refused.
    const firstReq = await n.pairBegin({ vaultId: created.vaultId, generation: 1 });
    expect(await codeOf(n.pairBegin({ vaultId: 'not hex', generation: 1 }))).toBe('bad_record');
    const ans2 = await a.pairAnswer(request(firstReq, created.vaultId));
    expect(await codeOf(n.pairReveal({ pairId: firstReq.pairId, key: ans2.key, deviceId: ans2.deviceId }))).toBe('pair_no_session');

    const { begun: b3, revealed } = await upToCodes(a, n, created.vaultId);
    await a.pairCancel({ pairId: toHex(new Uint8Array(16).fill(9)) });
    await a.pairCancel({ pairId: b3.pairId });
    expect(await codeOf(a.pairApprove({ pairId: b3.pairId, code: revealed.codeA }))).toBe('pair_no_session');
    await n.pairCancel({ pairId: b3.pairId });
    expect(await codeOf(n.pairCheckCode({ pairId: b3.pairId, code: '000000' }))).toBe('pair_no_session');
  });

  it('expires after 600 seconds on each side', async () => {
    let now = 0;
    const clock = () => now;
    const { a, created } = await approver(clock);
    const n = tsVaultCore({ kdf: TEST_KDF, clock });
    let { begun, revealed } = await upToCodes(a, n, created.vaultId);
    now += 600;
    expect(await codeOf(a.pairApprove({ pairId: begun.pairId, code: revealed.codeA }))).toBe('pair_expired');
    expect(await codeOf(a.pairApprove({ pairId: begun.pairId, code: revealed.codeA }))).toBe('pair_no_session');

    ({ begun, revealed } = await upToCodes(a, n, created.vaultId));
    now += 599;
    const approved = await a.pairApprove({ pairId: begun.pairId, code: revealed.codeA });
    now += 1;
    expect(await codeOf(n.pairCheckCode({ pairId: begun.pairId, code: approved.codeN }))).toBe('pair_expired');
  });

  it('a new device id ends the approver’s pairing', async () => {
    const { a, created } = await approver();
    const n = tsVaultCore({ kdf: TEST_KDF });
    const { begun, revealed } = await upToCodes(a, n, created.vaultId);
    await a.newDevice({ deviceName: 'renamed' });
    expect(await codeOf(a.pairApprove({ pairId: begun.pairId, code: revealed.codeA }))).toBe('pair_no_session');
  });
});
