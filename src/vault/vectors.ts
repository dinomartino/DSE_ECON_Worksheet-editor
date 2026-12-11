/**
 * Test support for src/vault: the frozen vectors in vectors/esv1/ and small assertion helpers.
 * Imported only by the *.test.ts files of this folder (never by app code).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { fromHex } from './bytes';
import { VaultError } from './errors';

export function loadVectors<T>(name: string): T {
  const path = fileURLToPath(new URL(`../../vectors/esv1/${name}.json`, import.meta.url));
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

export function b64(text: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(Buffer.from(text, 'base64'));
}

export function hex(text: string): Uint8Array<ArrayBuffer> {
  return fromHex(text);
}

/** Runs `fn` and demands a VaultError with exactly this code. */
export async function expectCode(fn: () => unknown, code: string): Promise<void> {
  let caught: unknown = null;
  try {
    await fn();
  } catch (e) {
    caught = e;
  }
  expect(caught, `expected ${code}, got success`).not.toBeNull();
  expect(caught).toBeInstanceOf(VaultError);
  expect((caught as VaultError).code).toBe(code);
}

/** A random source that hands out the given byte strings in order, each of the length asked for. */
export function queueRandom(...chunks: Uint8Array[]): { random: (n: number) => Uint8Array; left: () => number } {
  const queue = [...chunks];
  return {
    random: (n: number) => {
      const next = queue.shift();
      if (!next) throw new Error('random queue is empty');
      if (next.length !== n) throw new Error(`random queue: wanted ${n} bytes, next has ${next.length}`);
      return next;
    },
    left: () => queue.length,
  };
}
