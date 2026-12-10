import { describe, expect, it } from 'vitest';
import { concat, constantTimeEqual, fromHex, readU32, readU64, toHex, u32, u64, u8 } from './bytes';

describe('bytes (spec § 2.1)', () => {
  it('writes big-endian integers', () => {
    expect(toHex(u8(0x1ff))).toBe('ff');
    expect(toHex(u32(1))).toBe('00000001');
    expect(toHex(u32(0xdeadbeef))).toBe('deadbeef');
    expect(toHex(u64(0x0102030405))).toBe('0000000102030405');
    expect(readU32(u32(0xcafebabe), 0)).toBe(0xcafebabe);
    expect(readU64(u64(2 ** 52), 0)).toBe(BigInt(2 ** 52));
  });

  it('round-trips hex and refuses bad hex', () => {
    expect(toHex(fromHex('00ff10'))).toBe('00ff10');
    expect(() => fromHex('abc')).toThrow();
    expect(() => fromHex('zz')).toThrow();
  });

  it('concatenates', () => {
    expect(toHex(concat(Uint8Array.of(1), new Uint8Array(0), Uint8Array.of(2, 3)))).toBe('010203');
  });

  it('compares in constant time, including different lengths', () => {
    expect(constantTimeEqual(Uint8Array.of(1, 2), Uint8Array.of(1, 2))).toBe(true);
    expect(constantTimeEqual(Uint8Array.of(1, 2), Uint8Array.of(1, 3))).toBe(false);
    expect(constantTimeEqual(Uint8Array.of(1, 2), Uint8Array.of(1, 2, 0))).toBe(false);
    expect(constantTimeEqual(new Uint8Array(0), new Uint8Array(0))).toBe(true);
  });
});
