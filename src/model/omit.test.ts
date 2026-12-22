import { expect, it } from 'vitest';
import { omit } from './omit';

it('omit copies without the named keys, and leaves the original and the key order alone', () => {
  const value = { a: 1, b: 2, c: undefined, d: 4 };
  const next = omit(value, 'b', 'd');
  expect(Object.keys(next)).toEqual(['a', 'c']);
  expect(next).not.toBe(value);
  expect(value).toEqual({ a: 1, b: 2, c: undefined, d: 4 });
  expect(omit({ a: 1 } as { a: number; b?: number }, 'b')).toStrictEqual({ a: 1 });
});
