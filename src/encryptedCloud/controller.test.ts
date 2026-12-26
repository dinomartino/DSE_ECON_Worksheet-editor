import { describe, expect, it, vi } from 'vitest';
import { readSecret, writeSecret } from '@/platform/secrets';
import { useNoticeStore } from '@/store/notices';
import { TEST_KDF, TEST_PASSWORD, seededServer, testVault } from '@/test/encryptedCloudFixture';
import { createVaultApi } from './api';
import { CLOUD_NOTICE_IDS, cloudSourceId, checkVault, createAndTurnOn, keptCloudTarget, targetFor, turnOffHere, unlockAndTurnOn, type CloudDeps } from './controller';
import { fakeVaultServer } from './fakeVaultServer';
import { memoryShelf, tsVaultCore } from './tsCore';
import type * as StateModule from './state';

/** The state files of this "computer", by source id, so a test can see which one is in use. */
const kept = vi.hoisted(() => new Map<string, ReturnType<typeof StateModule.memoryStateStore>>());
vi.mock('./state', async (original) => {
  const real = await original<typeof StateModule>();
  return {
    ...real,
    createStateStore: (sourceId: string) => {
      if (!kept.has(sourceId)) kept.set(sourceId, real.memoryStateStore());
      return kept.get(sourceId)!;
    },
  };
});

/** Real Argon2id at the 64 MiB floor, ~1 s each idle and several times that under load (k-0884), as in setup.test.ts. */
const KDF_TIMEOUT = 30_000;

/**
 * The app's Encrypted cloud steps (k-0857) over the reference core and a fake Mentor: what the
 * Storage tab's wizard calls. The desktop half (keychain, state files, the scheduler) is the shell's
 * and `librarySync.test.ts`'s; here the computer is "the web", so nothing is attached to sync.
 */

function computer(server: ReturnType<typeof fakeVaultServer>, name: string): CloudDeps & { shelf: ReturnType<typeof memoryShelf> } {
  const shelf = memoryShelf();
  const core = tsVaultCore({ kdf: TEST_KDF, shelf });
  const token = `token-${name}`;
  return { core, shelf, api: createVaultApi({ api: server.api, token: async () => token, core, send: server.fetchFor(token) }), deviceName: () => name };
}

const signInNotice = () => useNoticeStore.getState().notices.find((n) => n.id === CLOUD_NOTICE_IDS.signIn);

describe('controller', () => {
  it('a sync source made after the computer got a new id goes on from the kept state', async () => {
    kept.clear();
    const { a } = await seededServer(await testVault());
    const first = await a.core.status();
    const deps: CloudDeps = { api: a.api, core: a.core, deviceName: () => 'Mac' };
    const target = targetFor(deps, first.vaultId!, first.deviceId!);
    expect((await target.source(target.base!()).list()).status).toBe('ok');
    const moved = (await a.core.status()).deviceId!;
    expect(moved).not.toBe(first.deviceId);

    // The next run makes its own source: it must read and write the moved state, not the emptied one.
    expect((await target.source(target.base!()).list()).status).toBe('ok');
    expect((await a.core.status()).deviceId).toBe(moved);
    expect(kept.get(cloudSourceId(first.vaultId!, moved))!.peek()!.state.deviceId).toBe(moved);
    expect(kept.get(cloudSourceId(first.vaultId!, first.deviceId!))!.peek()).toBeNull();
  });

  it('first computer: no vault yet → website confirm → making → made and kept; then the account has one', async () => {
    const server = fakeVaultServer();
    const a = computer(server, 'Mac');
    expect(await checkVault(a)).toBe('none');
    const seen: string[] = [];
    const out = await createAndTurnOn(
      { password: TEST_PASSWORD },
      (start) => seen.push(`code ${start.code}`),
      () => seen.push('making'),
      new AbortController().signal,
      a,
    );
    expect(out).toMatchObject({ status: 'created' });
    expect(seen).toEqual(['code CODE-1', 'making']);
    expect(a.shelf.get()).not.toBeNull();
    expect(await checkVault(a)).toBe('exists');
    expect(server.log.filter((r) => r.startsWith('POST /vault/index/commit'))).toHaveLength(1);
  }, KDF_TIMEOUT);

  it('second computer: a wrong password says the tries left and keeps nothing; the right one joins', async () => {
    const server = fakeVaultServer();
    const a = computer(server, 'Mac');
    await createAndTurnOn({ password: TEST_PASSWORD }, () => {}, () => {}, new AbortController().signal, a);
    const b = computer(server, 'Windows');
    const wrong = await unlockAndTurnOn({ password: 'not the cloud storage password at all' }, b);
    expect(wrong).toEqual({ status: 'wrong', triesLeft: { hour: 4, day: 19 } });
    expect(b.shelf.get()).toBeNull();
    const right = await unlockAndTurnOn({ password: TEST_PASSWORD }, b);
    expect(right).toMatchObject({ status: 'unlocked' });
    expect(b.shelf.get()).not.toBeNull();
    expect((await b.api.getVault()).devices).toHaveLength(2);
  }, KDF_TIMEOUT);

  it('the website not allowing it makes nothing', async () => {
    const server = fakeVaultServer();
    server.approveAll = false;
    const a = computer(server, 'Mac');
    const controller = new AbortController();
    const out = createAndTurnOn({ password: TEST_PASSWORD }, () => controller.abort(), () => {}, controller.signal, a);
    await expect(out).resolves.toEqual({ status: 'cancelled' });
    expect(a.shelf.get()).toBeNull();
    expect(await checkVault(a)).toBe('none');
  });

  it('Turn off ends the sign-in at Mentor, after this computer has forgotten everything (k-1132)', async () => {
    const { a } = await seededServer(await testVault());
    await writeSecret('ai:vault', 'dsl_vault_sign_in', { remember: true });
    const ended: { token: string; keyHere: boolean; signInHere: unknown }[] = [];
    const deps: CloudDeps = {
      api: a.api,
      core: a.core,
      deviceName: () => 'Mac',
      endSignIn: async (token) => {
        const here = await readSecret('ai:vault');
        ended.push({ token, keyHere: (await a.core.status()).kept, signInHere: here.ok && here.value });
        return 'revoked';
      },
    };
    await turnOffHere(deps);
    expect(ended).toEqual([{ token: 'dsl_vault_sign_in', keyHere: false, signInHere: null }]);
    expect(signInNotice()).toBeUndefined();
    // Nothing kept to end: Mentor isn't asked again.
    await turnOffHere(deps);
    expect(ended).toHaveLength(1);
  });

  it('Turn off with Mentor out of reach is still off here, and says the sign-in may go on (k-1132)', async () => {
    const { a } = await seededServer(await testVault());
    await writeSecret('ai:vault', 'dsl_vault_sign_in', { remember: true });
    await turnOffHere({ api: a.api, core: a.core, deviceName: () => 'Mac', endSignIn: async () => Promise.reject(new Error('offline')) });
    expect((await a.core.status()).kept).toBe(false);
    expect(await readSecret('ai:vault')).toMatchObject({ value: null });
    expect(signInNotice()).toMatchObject({ tone: 'warning', actions: [{ primary: true }] });
    useNoticeStore.setState({ notices: [] });
  });

  it('is not attached anywhere but the desktop; its source id names the vault and this computer', async () => {
    expect(await keptCloudTarget()).toBeUndefined();
    expect(cloudSourceId('ab', 'cd')).toBe('vault:ab:cd');
  });
});
