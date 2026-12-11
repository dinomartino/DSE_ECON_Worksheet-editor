import { toHex } from '@/vault/bytes';
import { KDF_FLOOR } from '@/vault/password';
import { createVaultApi, type VaultApi } from '@/encryptedCloud/api';
import type { CreatedVault } from '@/encryptedCloud/core';
import { fakeVaultServer, type FakeVaultServer } from '@/encryptedCloud/fakeVaultServer';
import { commitFirstIndex } from '@/encryptedCloud/setup';
import { memoryStateStore, type VaultStateStore } from '@/encryptedCloud/state';
import { encryptedCloudSource, type EncryptedCloudSource } from '@/encryptedCloud/source';
import { memoryShelf, tsVaultCore, type KeptVault } from '@/encryptedCloud/tsCore';

/**
 * Test-only (k-0857): one vault made once (one Argon2id at the 64 MiB floor), then any number of
 * fresh fake Mentors seeded with it and computers that hold its key, so source tests don't pay
 * for Argon2id each time. Shipped code never imports it.
 */

export const TEST_PASSWORD = 'correct horse battery staple 經濟';
export const TEST_KDF = { memoryKiB: KDF_FLOOR.memoryKiB, passes: KDF_FLOOR.passes, lanes: 4 };

export interface MadeVault {
  created: CreatedVault;
  kept: KeptVault;
}

let made: Promise<MadeVault> | undefined;

export function testVault(): Promise<MadeVault> {
  return (made ??= (async () => {
    const core = tsVaultCore({ kdf: TEST_KDF });
    const created = await core.create({ password: TEST_PASSWORD, deviceName: 'Computer A' });
    return { created, kept: core.held()! };
  })());
}

export interface TestComputer {
  name: string;
  core: ReturnType<typeof tsVaultCore>;
  api: VaultApi;
  state: VaultStateStore & { peek(): unknown };
  source: () => EncryptedCloudSource;
}

/** A fake Mentor holding `vault`, its first index committed by computer A. */
export async function seededServer(vault: MadeVault): Promise<{ server: FakeVaultServer; a: TestComputer; join(name: string): TestComputer }> {
  const server = fakeVaultServer();
  const make = (name: string, kept: KeptVault): TestComputer => {
    const core = tsVaultCore({ shelf: memoryShelf(kept), kdf: TEST_KDF });
    const api = createVaultApi({ api: server.api, token: async () => `token-${name}`, core, send: server.fetchFor(`token-${name}`) });
    const state = memoryStateStore();
    return { name, core, api, state, source: () => encryptedCloudSource({ api, core, state, base: { clear: async () => {} } }) };
  };
  const a = make('A', vault.kept);
  const confirm = await a.api.confirmStart('create');
  const c = vault.created;
  await a.api.createVault(
    {
      vaultId: c.vaultId,
      indexObjectId: c.indexObjectId,
      proofKey: c.proofKey,
      passwordWrap: c.passwordWrap,
      passwordProof: c.passwordProof,
      device: { deviceId: c.deviceId, name: c.deviceRecord },
    },
    confirm.token,
  );
  await commitFirstIndex({ api: a.api, core: a.core, state: a.state }, c.deviceId, c.generation);
  let n = 0;
  return {
    server,
    a,
    join(name) {
      n += 1;
      const deviceId = toHex(new TextEncoder().encode(`device-${name}-${n}`.padEnd(16, '.').slice(0, 16)));
      return make(name, { ...vault.kept, deviceId });
    },
  };
}
