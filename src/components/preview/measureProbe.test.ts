import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The paginator's probe is absolutely positioned against a box outside the scrolling
 * desk, so if it keeps its full height it lengthens the document and the whole editor
 * scrolls up to an empty band. jsdom does no layout, so the class contract is the guard.
 */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('measurement probe', () => {
  it.each(['./Preview.tsx', './AnswerKeyPreview.tsx'])('%s clips its probe to zero height', (file) => {
    const probe = read(file).match(/data-measure-probe\s+className="([^"]*)"/);
    expect(probe).not.toBeNull();
    expect(probe![1].split(' ')).toEqual(expect.arrayContaining(['absolute', 'h-0', 'overflow-hidden']));
  });

  it('the app shell never scrolls on screen', () => {
    const source = read('../../app/EditorHost.tsx');
    const shell = source.match(/data-app-shell className=\{`([^`]*)`\}/);
    const height = source.match(/const APP_HEIGHT = '([^']*)'/);
    expect(shell).not.toBeNull();
    expect(height).not.toBeNull();
    const classes = shell![1].replace('${APP_HEIGHT}', height![1]).split(/\s+/);
    // Fills the window and clips, its panes scroll; print keeps its old overflow.
    expect(classes).toEqual(expect.arrayContaining(['flex', 'h-screen', 'flex-col', 'overflow-hidden', 'print:overflow-visible']));
    // A containing block, so an `absolute` element with no nearer positioned ancestor (a long
    // chat's `sr-only` label) is clipped rather than lengthening the document (u-jngs); static
    // in print, as before. `dvh` where the browser has it: an iPhone Safari tab's `100vh` is
    // taller than the window while its toolbar shows.
    expect(classes).toEqual(expect.arrayContaining(['relative', 'print:static', 'supports-[height:100dvh]:h-dvh']));
  });

  // k-0930: `overflow: hidden` is a scroll box code can move (a page question's centring
  // `scrollIntoView` moved it ~27 px, and no trackpad brought it back). Where the engine has
  // `clip` the shell is no scroll box at all; elsewhere a scroll of it is put back at once.
  // jsdom does no layout or scrolling, so the class and handler are the guard here;
  // `scripts/window-fit-verify.mjs` proves it in WebKit and Chromium.
  it('the app shell cannot be scrolled by code either', () => {
    const source = read('../../app/EditorHost.tsx');
    const shell = source.match(/<div data-app-shell className=\{`([^`]*)`\}([^>]*)>/);
    expect(shell).not.toBeNull();
    expect(shell![1].split(/\s+/)).toContain('supports-[overflow:clip]:overflow-clip');
    expect(shell![2]).toContain('onScroll={keepShellUnscrolled}');
    expect(source).toMatch(/function keepShellUnscrolled[\s\S]*?scrollTo\(0, 0\)/);
  });

  // The cause of k-0930 (and u-jngs): the chat's `sr-only` "You:" label had no positioned box
  // nearer than the shell, so in a long chat it lay below the window and gave the shell
  // something to scroll to. The bubble and the ✦ Write log now hold their `absolute` children.
  it('the chat keeps its absolute pieces inside itself', () => {
    const bubble = read('../questionChat/ChatTurns.tsx').match(/<p className="([^"]*)">\s*<span className="sr-only">/);
    expect(bubble).not.toBeNull();
    expect(bubble![1].split(' ')).toContain('relative');
    const log = read('../studio/panel/WritePanel.tsx').match(/<div ref=\{log\} className="([^"]*)"/);
    expect(log).not.toBeNull();
    expect(log![1].split(' ')).toEqual(expect.arrayContaining(['relative', 'overflow-y-auto']));
  });
});
