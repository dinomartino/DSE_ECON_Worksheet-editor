import { describe, expect, it } from 'vitest';
import { toHex } from './bytes';
import { openDeviceName, sealDeviceName } from './deviceName';
import { expectCode, hex, loadVectors, queueRandom } from './vectors';

interface Doc {
  vaultIdHex: string;
  vk1Hex: string;
  valid: { deviceIdHex: string; name: string; recordHex: string }[];
  mustFail: { name: string; deviceIdHex: string; recordHex: string; expectError: string }[];
}
const v = loadVectors<Doc>('device-names');
const read = (record: string, deviceId: string, extra: { generation?: number; minGeneration?: number } = {}) =>
  openDeviceName({
    record: hex(record),
    vk: hex(v.vk1Hex),
    vaultId: hex(v.vaultIdHex),
    generation: extra.generation ?? 1,
    minGeneration: extra.minGeneration ?? 1,
    deviceId: hex(deviceId),
  });

describe('device names (spec § 7)', () => {
  it('opens the vector, and seals again byte for byte', async () => {
    const r = v.valid[0];
    expect(await read(r.recordHex, r.deviceIdHex)).toBe(r.name);
    const record = hex(r.recordHex);
    const q = queueRandom(record.slice(76, 88));
    const sealed = await sealDeviceName({
      vk: hex(v.vk1Hex),
      vaultId: hex(v.vaultIdHex),
      generation: 1,
      deviceId: hex(r.deviceIdHex),
      name: r.name,
      random: q.random,
    });
    expect(toHex(sealed)).toBe(r.recordHex);
    expect(q.left()).toBe(0);
  });

  it.each(v.mustFail)('$name -> $expectError', async (m) => {
    await expectCode(() => read(m.recordHex, m.deviceIdHex), m.expectError);
  });

  it('refuses old and unknown generations, wrong vault, bad lengths', async () => {
    const r = v.valid[0];
    await expectCode(() => read(r.recordHex, r.deviceIdHex, { minGeneration: 2 }), 'old_generation');
    await expectCode(() => read(r.recordHex, r.deviceIdHex, { generation: 0 }), 'unknown_generation');
    await expectCode(() => read(r.recordHex + '00', r.deviceIdHex), 'auth_failed');
    await expectCode(() => read(r.recordHex.slice(0, 100), r.deviceIdHex), 'bad_record');
  });

  it('writers refuse empty, over-long and non-NFC names', async () => {
    const base = { vk: hex(v.vk1Hex), vaultId: hex(v.vaultIdHex), generation: 1, deviceId: hex(v.valid[0].deviceIdHex) };
    await expectCode(() => sealDeviceName({ ...base, name: '' }), 'bad_record');
    await expectCode(() => sealDeviceName({ ...base, name: 'a'.repeat(257) }), 'bad_record');
    await expectCode(() => sealDeviceName({ ...base, name: 'Cafe\u0301' }), 'bad_record');
    const max = await sealDeviceName({ ...base, name: 'a'.repeat(256) });
    expect(max.length).toBe(88 + 256 + 16);
    expect(await read(toHex(max), v.valid[0].deviceIdHex)).toBe('a'.repeat(256));
  });
});
