// The set: where things stand when one act hands over to the next, in each cut's own px. An act ends with them there and the next
// begins with them there (tools/seam.mjs compares the two frames).
import { rect, whole } from '../lib/still.js';

/** The app window (1280×720 CSS px) fills the 16:9 frame exactly. */
export const WINDOW = { x: 0, y: 0, k: 1.5 };

export const SET = {
  hero: {
    /** The sheet beside the words: the "quiz so far" composition. x, y of the page's corner, k = px per CSS px of the page. */
    sheet: { x: 862, y: 56, k: 1.25 },
    /** The chat box, lifted out of the panel. */
    box: { x: 370, y: 610, k: 3.15 },
    /** The point's place when an act begins. */
    point: { ask: [1850, 113] },
    /** The page while a draft is judged: questions 3, 4 and the room for 5, beside the words. */
    judge: { x: 790, y: -443, k: 1.5 },
    /** The page close up, when a question is written on it: the question (642 CSS px wide) in the middle, under the words. */
    macro: { x: 106.6, y: -763.4, k: 2.15 },
    words: { L: { x: 120, y: 150, w: 600 }, T: { x: 120, y: 96, w: 1680 } },
    /** The chat box when it comes up under the page, for a second request. */
    ask: { x: 120, y: 716, k: 3.15 },
    /** The long question's own page, whole, beside the words (px per px of its picture, which the app shows at 96 %). */
    lq: { x: 826, y: -14, k: 1.32 },
    /** The two exported files side by side, the paper and its answer key (`name`: the height of their names). */
    pair: { one: { x: 806, y: 170, k: 0.68 }, two: { x: 1350, y: 170, k: 0.68 }, name: 958, under: [15, 18] },
  },
  reels: {
    sheet: { x: 130, y: 620, k: 1.12 },
    box: { x: 71, y: 760, k: 2.5 },
    point: {},
    /** The whole page under the words, the count at its left; then question 4 alone on a slip of it (l, t, r, b: the slip's edges). */
    judge: { x: 170, y: 590, k: 1.05 },
    slip: { x: -38, y: -61, k: 1.458, l: 40, t: 560, r: 1040, b: 1120 },
    macro: { x: -55, y: -30, k: 1.5 },
    words: { L: { x: 72, y: 290, w: 936 }, T: { x: 72, y: 290, w: 936 } },
    ask: { x: 71, y: 1164, k: 2.5 },
    lq: { x: 116, y: 596, k: 1.11 },
    pair: { one: { x: 104, y: 690, k: 0.566 }, two: { x: 602, y: 690, k: 0.566 }, name: 640, under: [15, 34] },
  },
};

/** The page in the app window, as a pose of the clean sheet still (same words, same layout; the app shows it at 95 %). */
export function sheetInWindow(id = 'sheet-3') {
  const page = rect('app-start', 'paper'), clean = rect(id, 'paper'), s = whole(id);
  const k = (page.w / clean.w) * WINDOW.k;
  return { x: page.x * WINDOW.k - (clean.x - s.x) * k, y: page.y * WINDOW.k - (clean.y - s.y) * k, k };
}
/** Where question n starts on the page (CSS px from the page's top): the three that are there, then the two that are missing. */
export const questionY = (n) => 131 + 112 * (n - 1);

/** Where the point presses a button: its lower right, so it never covers the word on it. */
export const pressSpot = (b, dx = 0.88, dy = 0.7) => [b.x + b.w * dx, b.y + b.h * dy];

/** ✦ works where the first two rules of the draft's table will cross: act `run` ends and act `draft` begins with it there. */
export const starSpot = (cut) => { const m = SET[cut].macro, c = rect('page-draft', 'cells', 9), s = whole('page-draft'); return { x: m.x + (c.x - s.x) * m.k, y: m.y + (c.y - s.y) * m.k }; };
/** Where the point is when question 4 is in: at its number on the count (act `draft` ends and act `change` begins there). */
export const handCount = (cut) => { const j = SET[cut].judge; return [j.x - 34, j.y + (paperY(4) + 9) * j.k]; };
/** Where it waits for the long question (Reels: under the slip), then where question 5's number will be. */
export const handLong = (cut) => (cut === 'hero' ? handCount(cut) : [540, 1290]);
export const handFinish = (cut) => { const l = SET[cut].lq; return [l.x - 34, l.y + 81 * l.k]; };
/** Tops of the questions on the page once the fourth is in (CSS px from the page's top); the fifth is where it will be. */
export const paperY = (n) => (n <= 3 ? questionY(n) : n === 4 ? 467 : 799);
/** Reels: the app's mark, drawn in the gap at the end of act `gap`; act `ask` begins with it there and carries it to its name. */
export const gapMark = (cut) => { const q = SET[cut].sheet, size = 190; return { x: q.x + 400 * q.k - size / 2, y: q.y + (questionY(4.85) + 9) * q.k - size / 2, size }; };
/** The size of the point (against its own radius r) when it is the dot of a mark of `size` px. */
export const markDot = (size, r) => (30 * size) / 512 / r;
/** Reels: the white of the page as it closes in on question 4 (near 0..1), and what of the page's picture shows inside it. */
export const slipBox = (page, slip, near, lerp) => ({ l: lerp(page.l, slip.l, near), t: lerp(page.t, slip.t, near), r: lerp(page.r, slip.r, near), b: lerp(page.b, slip.b, near) });
export const slipClip = (box, at, near) => ({
  l: Math.max(0, (box.l - at.x) / at.k, 60 * near), t: Math.max(0, (box.t - at.y) / at.k, 451 * near),
  r: Math.max(0, 794 - (box.r - at.x) / at.k, 60 * near), b: Math.max(0, 1123 - (box.b - at.y) / at.k, (1123 - 790) * near), radius: 0,
});
/** The page of one of the two files, and the names under (Reels: over) them. */
export const fileNames = (ctx) => {
  const q = SET[ctx.cut].pair, o = { size: ctx.pick(42, 38), z: 14, color: ctx.lib.C.inkMuted, y: q.name };
  return [['Question paper', '試卷', q.one], ['Answer key', '評卷參考', q.two]].map(([en, zh, at]) => ctx.lib.tag(ctx, en, { ...o, zh, x: at.x + 381 * at.k }));
};
/** The answer key (the app's Marking scheme view), taken at the page's own size: its piece, and its k beside sheets shown at k. */
export const keySheet = (ctx, z) => {
  const s = whole('key');
  return { piece: ctx.lib.piece(ctx, 'key', { view: { x: s.x + 1, y: s.y + 2, w: s.w - 2, h: s.h - 4 }, shadow: ctx.lib.SHADOW.paper, z, radius: 1 }), k: (k) => (k * 762) / (s.w - 2) };
};
