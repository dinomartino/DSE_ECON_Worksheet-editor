import { describe, expect, it } from 'vitest';
import { toHex } from './bytes';
import { codeUnlockProof, decodeBackupCode, encodeBackupCode, newCodeSecret, openCodeWrap, sealCodeWrap } from './backupCode';
import { expectCode, hex, loadVectors, queueRandom } from './vectors';

interface Doc {
  vaultIdHex: string;
  encode: { secretHex: string; code: string }[];
  decodeOk: { input: string; secretHex: string }[];
  decodeFail: { input: string; expectError: string }[];
  valid: { code: string; recordHex: string; generation: number; vkHex: string; wrapKeyHex: string; unlockProofHex: string }[];
  mustFail: { name: string; code: string; recordHex: string; expectVaultIdHex: string; minGeneration: number; expectError: string }[];
}
const v = loadVectors<Doc>('backup-code');

describe('backup code text (spec § 5.1, § 5.2)', () => {
  it.each(v.encode)('encodes $secretHex', ({ secretHex, code }) => {
    expect(encodeBackupCode(hex(secretHex))).toBe(code);
    expect(toHex(decodeBackupCode(code))).toBe(secretHex);
  });

  it.each(v.decodeOk)('reads "$input"', ({ input, secretHex }) => {
    expect(toHex(decodeBackupCode(input))).toBe(secretHex);
  });

  it.each(v.decodeFail)('refuses "$input" -> $expectError', async ({ input, expectError }) => {
    await expectCode(() => decodeBackupCode(input), expectError);
  });

  it('refuses non-ASCII before anything else, even where upper-casing would map it (ß)', async () => {
    await expectCode(() => decodeBackupCode('ß'), 'bad_code_format');
    await expectCode(() => decodeBackupCode('７KBV-38P8-6J52-HW46-8529-C0GZ-7C8C'), 'bad_code_format');
  });

  it('a random secret from the injected source has 16 bytes and the system source works', () => {
    const fixed = hex('00112233445566778899aabbccddeeff');
    expect(toHex(newCodeSecret(() => fixed))).toBe(toHex(fixed));
    expect(newCodeSecret().length).toBe(16);
    expect(() => newCodeSecret(() => new Uint8Array(15))).toThrow();
  });
});

describe('code wrap record (spec § 5.3, § 5.4)', () => {
  const ok = v.valid[0];

  it('opens, and seals again byte for byte', async () => {
    const record = hex(ok.recordHex);
    const opened = await openCodeWrap({ record, code: ok.code, vaultId: hex(v.vaultIdHex), minGeneration: 1 });
    expect(toHex(opened.vk)).toBe(ok.vkHex);
    expect(opened.generation).toBe(ok.generation);
    expect(toHex(opened.unlockProof)).toBe(ok.unlockProofHex);

    const q = queueRandom(record.slice(60, 72));
    const sealed = await sealCodeWrap({
      secret: decodeBackupCode(ok.code),
      vk: hex(ok.vkHex),
      vaultId: hex(v.vaultIdHex),
      generation: ok.generation,
      random: q.random,
    });
    expect(toHex(sealed.record)).toBe(ok.recordHex);
    expect(toHex(sealed.wrapKey)).toBe(ok.wrapKeyHex);
    expect(toHex(sealed.unlockProof)).toBe(ok.unlockProofHex);
    expect(q.left()).toBe(0);
    expect(toHex(await codeUnlockProof(decodeBackupCode(ok.code), hex(v.vaultIdHex), ok.generation))).toBe(ok.unlockProofHex);
  });

  it.each(v.mustFail)('$name -> $expectError', async (m) => {
    await expectCode(
      () => openCodeWrap({ record: hex(m.recordHex), code: m.code, vaultId: hex(m.expectVaultIdHex), minGeneration: m.minGeneration }),
      m.expectError,
    );
  });

  it('refuses another vault, a newer version and a short record', async () => {
    const record = hex(ok.recordHex);
    const open = (r: Uint8Array, vault = v.vaultIdHex) => openCodeWrap({ record: r, code: ok.code, vaultId: hex(vault), minGeneration: 1 });
    await expectCode(() => open(record, '00'.repeat(16)), 'wrong_vault');
    const newer = record.slice();
    newer[4] = 2;
    await expectCode(() => open(newer), 'newer_version');
    const zero = record.slice();
    zero[4] = 0;
    await expectCode(() => open(zero), 'bad_version');
    await expectCode(() => open(record.slice(0, 7)), 'bad_record');
  });
});
