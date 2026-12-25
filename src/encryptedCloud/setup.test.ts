import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { TEST_KDF, TEST_PASSWORD } from '@/test/encryptedCloudFixture';
import { fromHex, toHex } from '@/vault/bytes';
import { createVaultApi } from './api';
import type { VaultCore } from './core';
import { fakeVaultServer } from './fakeVaultServer';
import { confirmOnWebsite, createVault, unlockVault } from './setup';
import { memoryStateStore } from './state';
import { encryptedCloudSource } from './source';
import { memoryShelf, tsVaultCore } from './tsCore';

/**
 * Turning Encrypted cloud on (k-0857): the first computer makes the vault after a website
 * confirmation; a second computer joins with the Cloud storage password; wrong passwords are
 * said with the tries left and never change anything. Argon2id runs at the 64 MiB floor here.
 */

function computerOn(server: ReturnType<typeof fakeVaultServer>, name: string, core: VaultCore = tsVaultCore({ kdf: TEST_KDF })) {
  const token = `token-${name}`;
  const api = createVaultApi({ api: server.api, token: async () => token, core, send: server.fetchFor(token) });
  return { core, api, state: memoryStateStore(), sleep: async () => {} };
}

describe('setup', () => {
  it('waits for the website confirmation, makes the vault, keeps the key, commits revision 1', async () => {
    const server = fakeVaultServer();
    server.approveAll = false;
    const shelf = memoryShelf();
    const a = computerOn(server, 'A', tsVaultCore({ kdf: TEST_KDF, shelf }));
    let shown = '';
    let polls = 0;
    const confirmed = await confirmOnWebsite({ ...a, sleep: async () => {
      polls += 1;
      if (polls === 2) server.approve('dsv_1');
    } }, 'create', (start) => (shown = start.code));
    expect(shown).toBe('CODE-1');
    expect(confirmed.status).toBe('approved');
    expect(shelf.get()).toBeNull();
    const outcome = await createVault(a, { password: TEST_PASSWORD, deviceName: 'Mac', confirm: (confirmed as { token: string }).token });
    expect(outcome.status).toBe('created');
    expect(shelf.get()?.vaultId).toBe((outcome as { vaultId: string }).vaultId);
    expect(server.vault()).toMatchObject({ indexRevision: 1, devices: 1 });
    expect((await a.state.load())?.state).toMatchObject({ revision: 1, myLastCommit: 1, pending: null });
    // A confirmation works once: a second create is refused and forgets the new key it made.
    const again = await createVault(computerOn(server, 'A2'), { password: TEST_PASSWORD, deviceName: 'Mac', confirm: 'dsv_1' });
    expect(again.status).toBe('exists');
  }, 30_000);

  it('a second computer: a wrong password says so with the tries left, the right one joins and syncs', async () => {
    const server = fakeVaultServer();
    const a = computerOn(server, 'A');
    const confirm = await confirmOnWebsite(a, 'create', () => {});
    await createVault(a, { password: TEST_PASSWORD, deviceName: 'Mac', confirm: (confirm as { token: string }).token });
    const sa = encryptedCloudSource({ api: a.api, core: a.core, state: a.state, base: { clear: async () => {} } });
    await sa.list();
    expect((await sa.write('p.worksheet.json', JSON.stringify({ id: 'p' }), { expectRevision: null })).status).toBe('ok');

    const b = computerOn(server, 'B');
    const wrong = await unlockVault(b, { password: `${TEST_PASSWORD} `, deviceName: 'Windows' });
    expect(wrong).toEqual({ status: 'wrong', triesLeft: { hour: 4, day: 19 } });
    expect((await b.core.status()).unlocked).toBe(false);
    const right = await unlockVault(b, { password: TEST_PASSWORD, deviceName: 'Windows' });
    expect(right.status).toBe('unlocked');
    expect(server.vault()).toMatchObject({ devices: 2, wrongTries: 0 });
    const sb = encryptedCloudSource({ api: b.api, core: b.core, state: b.state, base: { clear: async () => {} } });
    const listed = await sb.list();
    expect(listed.status === 'ok' && listed.entries.map((e) => e.key)).toEqual(['p.worksheet.json']);
    expect(await sb.read('p.worksheet.json')).toMatchObject({ status: 'ok', text: JSON.stringify({ id: 'p' }) });
  }, 30_000);

  it('an unlock that cannot register the computer leaves nothing unlocked, and can be tried again', async () => {
    const server = fakeVaultServer();
    const a = computerOn(server, 'A');
    const confirm = await confirmOnWebsite(a, 'create', () => {});
    await createVault(a, { password: TEST_PASSWORD, deviceName: 'Mac', confirm: (confirm as { token: string }).token });
    const b = computerOn(server, 'B');
    const broken = { ...b, api: { ...b.api, registerDevice: async () => Promise.reject(new Error('offline')) } };
    await expect(unlockVault(broken, { password: TEST_PASSWORD, deviceName: 'Windows' })).rejects.toThrow('offline');
    expect(await b.core.status()).toMatchObject({ unlocked: false, kept: false });
    expect((await unlockVault(b, { password: TEST_PASSWORD, deviceName: 'Windows' })).status).toBe('unlocked');
  }, 60_000);

  it('after five wrong tries in the hour Mentor stops answering; the screen gets rate_limited', async () => {
    const server = fakeVaultServer();
    const a = computerOn(server, 'A');
    const confirm = await confirmOnWebsite(a, 'create', () => {});
    await createVault(a, { password: TEST_PASSWORD, deviceName: 'Mac', confirm: (confirm as { token: string }).token });
    // Argon2id is the core's business; a stand-in core that proves nothing keeps this test fast.
    const guessing: VaultCore = { ...tsVaultCore(), unlockProof: async () => '00'.repeat(32) };
    const b = computerOn(server, 'B', guessing);
    const left: (number | undefined)[] = [];
    for (let i = 0; i < 5; i++) {
      const out = await unlockVault(b, { password: 'guess', deviceName: 'x' });
      left.push(out.status === 'wrong' ? out.triesLeft?.hour : -1);
    }
    expect(left).toEqual([4, 3, 2, 1, 0]);
    expect((await unlockVault(b, { password: 'guess', deviceName: 'x' })).status).toBe('rate_limited');
  }, 30_000);

  it('the request MAC is the one Mentor computes (docs/VAULT.md § 3, a fixed vector)', async () => {
    const core = tsVaultCore({ shelf: memoryShelf({ vaultId: '00'.repeat(16), generation: 1, deviceId: '11'.repeat(16), minGeneration: 1, vk: '33'.repeat(32), passwordWrapSha256: '44'.repeat(32) }) });
    const body = '{"a":1}';
    const bodySha256 = createHash('sha256').update(body).digest('hex');
    const mac = await core.requestProof({ nonce: '22'.repeat(32), method: 'post', path: '/api/app/v1/vault/index/commit', bodySha256 });
    // Mentor's framing (src/lib/vault/rules.ts requestMac), with this core's own proof key.
    const { proofKey } = await import('@/vault/kdf');
    const pk = await proofKey(fromHex('33'.repeat(32)), fromHex('00'.repeat(16)), 1);
    const expected = createHmac('sha256', Buffer.from(pk))
      .update(Buffer.from('esv1 request\u0000', 'latin1'))
      .update(Buffer.from('22'.repeat(32), 'hex'))
      .update(Buffer.from('POST\u0000/api/app/v1/vault/index/commit\u0000', 'utf8'))
      .update(Buffer.from(bodySha256, 'hex'))
      .digest('hex');
    expect(mac).toBe(expected);
    expect(toHex(pk)).toHaveLength(64);
  });
});
