// pages: the finished quiz, as the real Word file the app's own Export made (k-0860 v2, hero S11 "Monday's quiz, done",
// Reels R9). The pages are the exporter's: capture/v2-export.mjs saved the .docx, LibreOffice → PDF → pdftoppm at 200 dpi,
// one picture per A4 page (assets.mjs 'v2-export-page-N'), nothing drawn by hand. They sit in a generic document window
// (lib/win.js: the file's name in the bar, no ribbon, no logo, nothing of any word processor).
//
// HERO: the headline (COPY `head`) at the top, the window centred under it, its top on the C1 card's top (y 264) and bleeding
// off the bottom edge, the pages scrolling slowly from the top of page 1 to the end of the file. It lands on the act's first
// frame (the music's second lift). REELS: the window fills the card on the desk (x 40..960, y 285..1190), the caption under it.
import { PORTRAIT } from '../lib/layout.js';
import { asset } from '../../assets.mjs';

const WIN = { w: 1160, pageW: 1000 }; // design px of the window and of a page in it
const HERO = { cx: 960, top: 264, scale: 0.78, canvasH: 1500 }; // the window's pose; 264 = the C1 card's top (0.78 keeps the quiz's last line above the frame's foot)
const CARD = PORTRAIT.card;
const SCROLL = { from: 0.9, tail: 0.7 }; // seconds the pages rest before they scroll, and (hero) rest at the end: the push keeps it alive; the Reels has no push, so it scrolls to the last frame

/** 0 → 1 with a soft start and constant speed after it (r = the ramp's length). */
function ramp(t, t0, t1, r) {
  const x = t <= t0 ? 0 : t < t0 + r ? (t - t0) ** 2 / (2 * r) : r / 2 + (t - t0 - r);
  return Math.min(1, x / (t1 - t0 - r / 2));
}

const scene = {
  async setup(ctx) {
    const { lib, params: P } = ctx;
    const { h, C } = lib;
    h('div', { style: { position: 'absolute', inset: '0', background: C.desk } }, ctx.el);
    const files = P.pages ?? ['v2-export-page-1'];
    const first = asset(files[0]);
    const pages = files.map((id) => ({ url: ctx.load.url(id), w: asset(id).size.w, h: asset(id).size.h }));
    if (ctx.portrait) {
      const scale = CARD.w / WIN.w;
      const canvasH = Math.round(CARD.h / scale) - 46; // the window's foot is the card's foot
      ctx.k = scale;
      ctx.win = await lib.docWindow(ctx.el, { w: WIN.w, h: canvasH, title: first.fileName, pageW: WIN.pageW, pages });
      ctx.cap = lib.block(ctx.el, { ...lib.CAPTION, ...ctx.copy.head });
    } else {
      ctx.win = await lib.docWindow(ctx.el, { w: WIN.w, h: HERO.canvasH, title: first.fileName, pageW: WIN.pageW, pages });
      ctx.head = lib.block(ctx.el, { ...lib.HEADLINE, ...ctx.copy.head });
    }
  },

  update(ctx, t) {
    const { lib } = ctx;
    const e = lib.ease;
    const land = e.outSoft(e.prog(t, -0.12, 0.5)); // up from a little below, on the lift
    const win = ctx.win;
    const run = ramp(t, SCROLL.from, ctx.dur - (ctx.portrait ? 0 : SCROLL.tail), 0.8);
    win.scrollTo(win.range[1] * run);
    if (ctx.portrait) {
      win.pose({ x: CARD.x + CARD.w / 2, y: CARD.y + (1 - land) * 40, scale: ctx.k * (0.97 + 0.03 * land), opacity: land });
      ctx.cap.show(t, { at: -0.1, dur: 0.45, stagger: 0.07 });
    } else {
      const drift = 1 + 0.03 * ramp(t, 0, ctx.dur, 0.6); // alive: one slow push to the last frame
      win.pose({ x: HERO.cx, y: HERO.top + (1 - land) * 50, scale: HERO.scale * (0.97 + 0.03 * land) * drift, opacity: land });
      ctx.head.show(t, { at: -0.05 });
    }
  },
};

export default scene;
