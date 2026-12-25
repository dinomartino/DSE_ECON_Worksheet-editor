import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { droppedInSource, droppedText } from '../../scripts/check-minify.mjs';

/** The built app must write the same text as the source (`scripts/check-minify.mjs`, k-1109). */

it('the check sees the text the minifier drops, and only that', async () => {
  const source = (body: string) => ['const C = 1;', `export const text = ${body};`].join('\n');
  // Once this line fails, Next's minifier is mended and the check can go.
  expect(await droppedText(source('`a${C}b` + `c${C}d`'))).toEqual([2]);
  expect(await droppedText(source('`a${C}bc${C}d` + "e"'))).toEqual([]);
});

it('no text in src is lost in a production build', async () => {
  expect(await droppedInSource(fileURLToPath(new URL('../..', import.meta.url)))).toEqual([]);
}, 60_000);
