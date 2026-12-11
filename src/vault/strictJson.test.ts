import { describe, expect, it } from 'vitest';
import { parseStrictJson } from './strictJson';
import { expectCode } from './vectors';

const enc = (s: string) => new TextEncoder().encode(s);

describe('strict JSON (spec § 8.2)', () => {
  it('reads ordinary JSON', () => {
    const v = parseStrictJson(enc(' {"a":[1,true,null,"x\\n\\u00e9\\ud83d\\ude00"],"b":{"c":0}} '));
    expect(JSON.parse(JSON.stringify(v))).toEqual({ a: [1, true, null, 'x\né😀'], b: { c: 0 } });
  });

  it('keeps a key named __proto__ as an ordinary key', () => {
    const v = parseStrictJson(enc('{"__proto__":1}')) as Record<string, unknown>;
    expect(Object.keys(v)).toEqual(['__proto__']);
    expect(v.__proto__).toBe(1);
  });

  it.each([
    ['duplicate key', '{"a":1,"a":2}'],
    ['duplicate key through an escape', '{"a":1,"\\u0061":2}'],
    ['duplicate key at depth', '{"x":{"y":[{"k":1,"k":1}]}}'],
    ['float', '{"a":2.0}'],
    ['exponent', '{"a":2e0}'],
    ['negative', '{"a":-1}'],
    ['leading zero', '{"a":01}'],
    ['2^53', '{"a":9007199254740992}'],
    ['lone high surrogate escape', '{"a":"\\ud800"}'],
    ['lone low surrogate escape', '{"a":"\\udc00x"}'],
    ['trailing comma', '{"a":1,}'],
    ['trailing text', '{"a":1} x'],
    ['single quotes', "{'a':1}"],
    ['raw control character', '{"a":"\u0001"}'],
    ['bad escape', '{"a":"\\x"}'],
    ['NaN', '{"a":NaN}'],
    ['empty', ''],
  ])('refuses %s', async (_name, text) => {
    await expectCode(() => parseStrictJson(enc(text)), 'index_bad');
  });

  it('accepts 2^53 - 1', () => {
    expect((parseStrictJson(enc('[9007199254740991]')) as number[])[0]).toBe(9007199254740991);
  });

  it('refuses a byte-order mark and invalid UTF-8', async () => {
    await expectCode(() => parseStrictJson(Uint8Array.of(0xef, 0xbb, 0xbf, 0x7b, 0x7d)), 'index_bad');
    await expectCode(() => parseStrictJson(Uint8Array.of(0x22, 0xff, 0x22)), 'index_bad');
  });

  it('refuses absurd nesting without overflowing the stack', async () => {
    await expectCode(() => parseStrictJson(enc('['.repeat(5000) + ']'.repeat(5000))), 'index_bad');
  });

  // No value deeper than 64, the top-level value being depth 0: the spec sets no limit, so
  // the Rust core and scripts/vault-decrypt.py pin the same edge (k-0814).
  it('allows depth 64 and refuses 65, as the Rust core and the Python decrypter do', async () => {
    const nest = (n: number, inner: string) => '['.repeat(n) + inner + ']'.repeat(n);
    expect(() => parseStrictJson(enc(nest(65, '')))).not.toThrow();
    await expectCode(() => parseStrictJson(enc(nest(65, '1'))), 'index_bad');
    await expectCode(() => parseStrictJson(enc(nest(66, ''))), 'index_bad');
  });
});
