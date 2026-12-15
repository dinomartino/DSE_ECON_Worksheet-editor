import { argon2id } from '@noble/hashes/argon2.js';
import { describe, expect, it } from 'vitest';
import { FULL } from '@/test/sample';
import { toHex } from './bytes';
import {
  checkKdfSettings,
  checkNewPassword,
  DEFAULT_KDF_SETTINGS,
  openPasswordWrap,
  passwordBytes,
  passwordUnlockProof,
  sealPasswordWrap,
} from './password';
import { expectCode, hex, loadVectors, queueRandom } from './vectors';

interface Settings {
  memoryKiB: number;
  passes: number;
  lanes: number;
}
interface Valid {
  name: string;
  password: string;
  recordHex: string;
  generation: number;
  vkHex: string;
  passwordKeyHex: string;
  wrapKeyHex: string;
  unlockProofHex: string;
  settings: Settings;
}
interface MustFail {
  name: string;
  recordHex: string;
  password?: string;
  passwordUtf16Hex?: string;
  expectVaultIdHex: string;
  minGeneration: number;
  expectError: string;
}
interface Doc {
  vaultIdHex: string;
  valid: Valid[];
  mustFail: MustFail[];
  newPasswordRule: { password: string; result: string }[];
}
const v = loadVectors<Doc>('password-wrap');

function passwordOf(m: MustFail): string {
  if (m.passwordUtf16Hex !== undefined) {
    const units = hex(m.passwordUtf16Hex);
    let s = '';
    for (let i = 0; i < units.length; i += 2) s += String.fromCharCode((units[i] << 8) | units[i + 1]);
    return s;
  }
  return m.password ?? '';
}

/*
 * Argon2id is the cost here (about 0.35 s at 64 MiB, 1.3 s at 256 MiB). Every vector that fails before
 * Argon2id runs always; of those that need it, the fast lane runs this fixed sample and TEST_FULL=1 runs all.
 */
const SAMPLE_VALID = new Set(['floor-settings', 'nfc-decomposed-input-opens-the-same-record', 'chinese-passphrase-generation-2']);
const SAMPLE_FAIL = new Set(['wrong-password', 'ciphertext-flipped', 'lanes-changed', 'vault-id-rewritten']);
const NEEDS_ARGON = new Set(['wrong_password', 'auth_failed']);

describe('password wrap: valid records (spec § 4.4)', () => {
  for (const r of v.valid.filter((x) => FULL || SAMPLE_VALID.has(x.name))) {
    it(`${r.name}: opens to VK with the listed keys`, async () => {
      const opened = await openPasswordWrap({
        record: hex(r.recordHex),
        password: r.password,
        vaultId: hex(v.vaultIdHex),
        minGeneration: 1,
      });
      expect(toHex(opened.vk)).toBe(r.vkHex);
      expect(opened.generation).toBe(r.generation);
      expect(opened.settings).toEqual(r.settings);
      expect(toHex(opened.unlockProof)).toBe(r.unlockProofHex);
    }, 30_000); // one Argon2id, up to 256 MiB (~1.3 s idle), timed out at 5 s in a loaded test:full (k-0884)
  }

  it('floor-settings: seals again byte for byte, with the listed intermediate keys', async () => {
    const r = v.valid.find((x) => x.name === 'floor-settings')!;
    const record = hex(r.recordHex);
    const q = queueRandom(record.slice(40, 72), record.slice(104, 116));
    const sealed = await sealPasswordWrap({
      password: r.password,
      vk: hex(r.vkHex),
      vaultId: hex(v.vaultIdHex),
      generation: r.generation,
      settings: r.settings,
      random: q.random,
    });
    expect(toHex(sealed.record)).toBe(r.recordHex);
    expect(toHex(sealed.passwordKey)).toBe(r.passwordKeyHex);
    expect(toHex(sealed.wrapKey)).toBe(r.wrapKeyHex);
    expect(toHex(sealed.unlockProof)).toBe(r.unlockProofHex);
    expect(q.left()).toBe(0);
    // A new computer builds the same proof from the settings and salt Mentor tells it.
    const proof = await passwordUnlockProof({
      password: r.password,
      vaultId: hex(v.vaultIdHex),
      generation: r.generation,
      settings: r.settings,
      salt: record.slice(40, 72),
    });
    expect(toHex(proof)).toBe(r.unlockProofHex);
  });

  if (FULL) it('every valid record seals again byte for byte', async () => {
    for (const r of v.valid) {
      const record = hex(r.recordHex);
      const sealed = await sealPasswordWrap({
        password: r.password,
        vk: hex(r.vkHex),
        vaultId: hex(v.vaultIdHex),
        generation: r.generation,
        settings: r.settings,
        random: queueRandom(record.slice(40, 72), record.slice(104, 116)).random,
      });
      expect(toHex(sealed.record), r.name).toBe(r.recordHex);
      expect(toHex(sealed.passwordKey), r.name).toBe(r.passwordKeyHex);
    }
  }, 60_000);
});

describe('password wrap: must-fail vectors (spec § 4.5, first error in order)', () => {
  for (const m of v.mustFail.filter((x) => FULL || !NEEDS_ARGON.has(x.expectError) || SAMPLE_FAIL.has(x.name))) {
    it(`${m.name} -> ${m.expectError}`, async () => {
      await expectCode(
        () =>
          openPasswordWrap({
            record: hex(m.recordHex),
            password: passwordOf(m),
            vaultId: hex(m.expectVaultIdHex),
            minGeneration: m.minGeneration,
          }),
        m.expectError,
      );
    }, 30_000);
  }
});

describe('password text and settings rules (spec § 4.1 to § 4.3)', () => {
  it.each(v.newPasswordRule)('new password rule: $password -> $result', ({ password, result }) => {
    expect(checkNewPassword(password)).toBe(result);
  });

  it('NFC composed and decomposed give the same bytes; nothing is trimmed; case is kept', () => {
    expect(toHex(passwordBytes('Caf\u00e9'))).toBe(toHex(passwordBytes('Cafe\u0301')));
    expect(passwordBytes('Cafe\u0301').length).toBe(5);
    expect(passwordBytes(' a ').length).toBe(3);
    expect(toHex(passwordBytes('a'))).not.toBe(toHex(passwordBytes('A')));
  });

  it('refuses a lone surrogate (before NFC), empty text, and 1025 bytes; accepts 1024', async () => {
    await expectCode(() => passwordBytes('abc\ud800'), 'bad_password_text');
    await expectCode(() => passwordBytes(''), 'bad_password_text');
    await expectCode(() => passwordBytes('a'.repeat(1025)), 'bad_password_text');
    expect(passwordBytes('a'.repeat(1024)).length).toBe(1024);
  });

  it('settings: floor before ceiling, lanes 1 to 16', async () => {
    const ok = { memoryKiB: 65_536, passes: 3, lanes: 1 };
    expect(() => checkKdfSettings(ok)).not.toThrow();
    expect(() => checkKdfSettings({ memoryKiB: 1_048_576, passes: 16, lanes: 16 })).not.toThrow();
    await expectCode(() => checkKdfSettings({ ...ok, memoryKiB: 65_535 }), 'weak_kdf_settings');
    await expectCode(() => checkKdfSettings({ ...ok, passes: 2 }), 'weak_kdf_settings');
    await expectCode(() => checkKdfSettings({ memoryKiB: 32_768, passes: 20, lanes: 1 }), 'weak_kdf_settings');
    await expectCode(() => checkKdfSettings({ ...ok, memoryKiB: 1_048_577 }), 'kdf_settings_out_of_range');
    await expectCode(() => checkKdfSettings({ ...ok, passes: 17 }), 'kdf_settings_out_of_range');
    await expectCode(() => checkKdfSettings({ ...ok, lanes: 0 }), 'kdf_settings_out_of_range');
    await expectCode(() => checkKdfSettings({ ...ok, lanes: 17 }), 'kdf_settings_out_of_range');
  });

  it('sealing refuses settings below the floor before Argon2id runs', async () => {
    await expectCode(
      () =>
        sealPasswordWrap({
          password: 'correct horse battery staple 2026',
          vk: new Uint8Array(32),
          vaultId: new Uint8Array(16),
          generation: 1,
          settings: { memoryKiB: 19_456, passes: 2, lanes: 1 },
        }),
      'weak_kdf_settings',
    );
  });
});

// § 4.3's default for new wraps, frozen 2026-12-10 (u-q6g4).
describe('the frozen default settings (spec § 4.3)', () => {
  const settingsBytes = (s: Settings) => {
    const b = new Uint8Array(12);
    const dv = new DataView(b.buffer);
    dv.setUint32(0, s.memoryKiB);
    dv.setUint32(4, s.passes);
    dv.setUint32(8, s.lanes);
    return toHex(b);
  };

  it('are 256 MiB, 3 passes, 4 lanes: the frozen default vector, inside floor and ceiling, RFC 9106 § 7.2', () => {
    expect(DEFAULT_KDF_SETTINGS).toEqual({ memoryKiB: 262_144, passes: 3, lanes: 4 });
    expect(() => checkKdfSettings(DEFAULT_KDF_SETTINGS)).not.toThrow();
    expect(DEFAULT_KDF_SETTINGS.passes).toBeGreaterThan(Math.log2(DEFAULT_KDF_SETTINGS.memoryKiB * 1024) - 26);
    const r = v.valid.find((x) => x.name === 'provisional-default-256MiB')!;
    expect(r.settings).toEqual(DEFAULT_KDF_SETTINGS);
    expect(r.recordHex.slice(56, 80)).toBe(settingsBytes(DEFAULT_KDF_SETTINGS));
  });

  it('one step below the floor from the default is refused before Argon2id', async () => {
    await expectCode(() => checkKdfSettings({ ...DEFAULT_KDF_SETTINGS, memoryKiB: 65_535 }), 'weak_kdf_settings');
    await expectCode(() => checkKdfSettings({ ...DEFAULT_KDF_SETTINGS, passes: 2 }), 'weak_kdf_settings');
  });

  // Argon2id at 256 MiB twice in JavaScript (about 3 s): the full lane only.
  if (FULL) it('a wrap sealed without settings carries the default and opens', async () => {
    const vk = new Uint8Array(32).fill(7);
    const vaultId = hex(v.vaultIdHex);
    const sealed = await sealPasswordWrap({ password: 'correct horse battery staple 2026', vk, vaultId, generation: 1 });
    expect(toHex(sealed.record.slice(28, 40))).toBe(settingsBytes(DEFAULT_KDF_SETTINGS));
    const got = await openPasswordWrap({ record: sealed.record, password: 'correct horse battery staple 2026', vaultId, minGeneration: 1 });
    expect(toHex(got.vk)).toBe(toHex(vk));
    expect(got.settings).toEqual(DEFAULT_KDF_SETTINGS);
  }, 60_000);
});

describe('Argon2id library check (RFC 9106 § 5.3)', () => {
  it('matches the Argon2id test vector with secret K and associated data X', () => {
    const tag = argon2id(new Uint8Array(32).fill(1), new Uint8Array(16).fill(2), {
      t: 3,
      m: 32,
      p: 4,
      dkLen: 32,
      version: 0x13,
      key: new Uint8Array(8).fill(3),
      personalization: new Uint8Array(12).fill(4),
    });
    expect(toHex(tag)).toBe('0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659');
  });
});
