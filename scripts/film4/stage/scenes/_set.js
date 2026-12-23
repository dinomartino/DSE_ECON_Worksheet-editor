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
    /** The finished paper as one squared stack: act `finish` ends and act `done` begins with it there. */
    pile: { x: 1080, y: 84, k: 0.84 },
  },
  reels: {
    sheet: { x: 130, y: 620, k: 1.12 },
    box: { x: 71, y: 760, k: 2.5 },
    point: {},
    /** Reels stays close up: the question fills the width, the words stand on the same paper above it. */
    judge: { x: -103, y: -87, k: 1.62 },
    macro: { x: -103, y: -87, k: 1.62 },
    words: { L: { x: 72, y: 290, w: 936 }, T: { x: 72, y: 290, w: 936 } },
    ask: { x: 71, y: 1164, k: 2.5 },
    lq: { x: 116, y: 596, k: 1.11 },
    pile: { x: 235, y: 640, k: 0.8 },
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
/** Where the point waits between two acts: beside question 4 on the page (Reels: under it), then where question 5's number will be. */
export const handLong = (cut) => { const j = SET[cut].judge; return cut === 'hero' ? [j.x - 34, j.y + (paperY(4) + 9) * j.k] : [540, 1290]; };
export const handFinish = (cut) => { const l = SET[cut].lq; return [l.x - 34, l.y + 81 * l.k]; };
/** Tops of the questions on the page once the fourth is in (CSS px from the page's top); the fifth is where it will be. */
export const paperY = (n) => (n <= 3 ? questionY(n) : n === 4 ? 467 : 799);
