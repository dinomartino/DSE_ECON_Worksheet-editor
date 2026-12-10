import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { holds } from '@/test/property';
import { toHex } from './bytes';
import { decodeBackupCode, encodeBackupCode } from './backupCode';
import { VaultError } from './errors';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const secrets = fc.uint8Array({ minLength: 16, maxLength: 16 });

function decodes(code: string): string | null {
  try {
    return toHex(decodeBackupCode(code));
  } catch (e) {
    expect(e).toBeInstanceOf(VaultError);
    return null;
  }
}

describe('backup code properties (spec § 5.1)', () => {
  it('encode then decode is the identity, lower case and without dashes too', () => {
    holds(
      fc.property(secrets, (secret) => {
        const code = encodeBackupCode(secret);
        expect(code).toMatch(/^[0-7][0-9A-Z]{3}(-[0-9A-Z]{4}){6}$/);
        expect(decodes(code)).toBe(toHex(secret));
        expect(decodes(code.toLowerCase().replace(/-/g, ' '))).toBe(toHex(secret));
      }),
      200,
    );
  });

  it('every single mistyped character is caught (all 28 positions, all 31 other digits)', () => {
    holds(
      fc.property(secrets, (secret) => {
        const plain = encodeBackupCode(secret).replace(/-/g, '');
        for (let pos = 0; pos < 28; pos++) {
          for (const ch of ALPHABET) {
            if (ch === plain[pos]) continue;
            expect(decodes(plain.slice(0, pos) + ch + plain.slice(pos + 1))).toBeNull();
          }
        }
      }),
      8,
    );
  });

  it('every swap of two different neighbouring characters is caught', () => {
    holds(
      fc.property(secrets, (secret) => {
        const plain = encodeBackupCode(secret).replace(/-/g, '');
        for (let pos = 0; pos < 27; pos++) {
          if (plain[pos] === plain[pos + 1]) continue;
          const swapped = plain.slice(0, pos) + plain[pos + 1] + plain[pos] + plain.slice(pos + 2);
          expect(decodes(swapped)).toBeNull();
        }
      }),
      200,
    );
  });

  it('a code shorter or longer than 28 digits never decodes', () => {
    holds(
      fc.property(secrets, fc.integer({ min: 0, max: 27 }), (secret, cut) => {
        const plain = encodeBackupCode(secret).replace(/-/g, '');
        expect(decodes(plain.slice(0, cut))).toBeNull();
        expect(decodes(plain + '0')).toBeNull();
      }),
      100,
    );
  });
});
