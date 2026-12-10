import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { holds } from '@/test/property';
import { toHex } from './bytes';
import { VaultError } from './errors';
import { passwordBytes } from './password';

describe('password text properties (spec § 4.1)', () => {
  it('NFC and NFD spellings of one text give the same bytes', () => {
    holds(
      fc.property(fc.string({ unit: 'grapheme', minLength: 1, maxLength: 40 }), (text) => {
        expect(toHex(passwordBytes(text.normalize('NFD')))).toBe(toHex(passwordBytes(text.normalize('NFC'))));
      }),
      200,
    );
  });

  it('a text is accepted exactly when it is 1 to 1024 bytes after NFC', () => {
    holds(
      fc.property(fc.string({ unit: 'binary', minLength: 0, maxLength: 400 }), (text) => {
        const wellFormed = text.isWellFormed();
        const size = wellFormed ? new TextEncoder().encode(text.normalize('NFC')).length : -1;
        let accepted = true;
        try {
          passwordBytes(text);
        } catch (e) {
          expect(e).toBeInstanceOf(VaultError);
          expect((e as VaultError).code).toBe('bad_password_text');
          accepted = false;
        }
        expect(accepted).toBe(wellFormed && size >= 1 && size <= 1024);
      }),
      200,
    );
  });
});
