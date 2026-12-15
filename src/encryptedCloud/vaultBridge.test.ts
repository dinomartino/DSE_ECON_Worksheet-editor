import { describe, expect, it } from 'vitest';
import { TEST_KDF, TEST_PASSWORD } from '@/test/encryptedCloudFixture';
import fixture from '@/test/fixtures/vaultBridge/unlockProofInput.json';
import { createVaultApi } from './api';
import type { VaultCore } from './core';
import { fakeVaultServer } from './fakeVaultServer';
import { confirmOnWebsite, createVault, unlockVault } from './setup';
import { memoryStateStore } from './state';
import { tsVaultCore } from './tsCore';

/**
 * k-0921: the desktop core is Rust, and it reads what this side sends through serde. Tests here run
 * the TypeScript core, which never goes through that door, so 1.0.0 shipped a password unlock that
 * sent `memoryKiB` to a Rust struct that wanted `memoryKib`: every unlock failed before reaching
 * Mentor. `unlockProofInput.json` is the shape this side sends; the Rust test
 * `the_unlock_proof_input_reads_what_typescript_sends` (src-tauri/src/vault_app.rs) reads the same file.
 */

/** Every key path with its value's type: the wire shape, without the values. */
function shape(value: unknown, path = ''): string[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [`${path}: ${value === null ? 'null' : typeof value}`];
  return Object.entries(value as Record<string, unknown>)
    .flatMap(([k, v]) => shape(v, path ? `${path}.${k}` : k))
    .sort();
}

describe('the TypeScript → Rust vault bridge', () => {
  it('unlockVault sends unlockProof the shape the Rust core reads (the fixture)', async () => {
    const server = fakeVaultServer();
    const token = 'token-A';
    const coreA = tsVaultCore({ kdf: TEST_KDF });
    const a = { core: coreA, api: createVaultApi({ api: server.api, token: async () => token, core: coreA, send: server.fetchFor(token) }), state: memoryStateStore(), sleep: async () => {} };
    const confirm = await confirmOnWebsite(a, 'create', () => {});
    await createVault(a, { password: TEST_PASSWORD, deviceName: 'Mac', confirm: (confirm as { token: string }).token });

    const sent: unknown[] = [];
    // Argon2id is not the point here: a stand-in proof (a wrong try on the fake server) keeps it fast.
    const core: VaultCore = {
      ...tsVaultCore(),
      unlockProof: async (input) => {
        sent.push(JSON.parse(JSON.stringify(input)));
        return '00'.repeat(32);
      },
    };
    const tokenB = 'token-B';
    const b = { core, api: createVaultApi({ api: server.api, token: async () => tokenB, core, send: server.fetchFor(tokenB) }), state: memoryStateStore() };
    await unlockVault(b, { password: 'guess', deviceName: 'Windows' });

    expect(sent).toHaveLength(1);
    // `again` is optional on this side (absent = false); the fixture spells it out, as the Rust default does.
    expect(shape({ again: false, ...(sent[0] as object) })).toEqual(shape(fixture));
  }, 30_000);
});
