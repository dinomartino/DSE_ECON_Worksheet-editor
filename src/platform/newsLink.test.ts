import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { canReadLinks, LINK_FAILS, linkError, readLink } from './newsLink';

it("reads the shell's error kinds; anything else is unreachable", () => {
  expect(linkError('refused: 403').kind).toBe('refused');
  expect(linkError(new Error('tooBig: read')).kind).toBe('tooBig');
  expect(linkError('command news_read_link not allowed').kind).toBe('unreachable');
});

it('knows every kind the shell gives', () => {
  // The two halves share only these words, so the Rust source is read.
  const rust = readFileSync('src-tauri/src/news_link.rs', 'utf8').split('#[cfg(test)]')[0];
  const kinds = new Set([...rust.matchAll(/"([a-zA-Z]+): /g)].map((m) => m[1]));
  expect([...kinds].sort()).toEqual([...LINK_FAILS].sort());
});

it('reads no link outside the desktop app', async () => {
  expect(canReadLinks()).toBe(false);
  await expect(readLink('https://example.com/')).rejects.toMatchObject({ kind: 'unreachable' });
});
