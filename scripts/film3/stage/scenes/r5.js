// r5: "A new explanation in one tap": the New explanation take (assets.mjs 'ai-explain', capture/ai-explain.mjs) as
// the fifth reveal, and the credits chip. One tap on "✦ New explanation" in the ✦ Write pane and the app works for
// 1.2 s; the new explanation lands as a card by the page's own text AT THE REPLY CUE (r5.reply, one bar in) and
// everything after follows the footage at 1:1: the card's dwell (the words out and in, English and 中文), Accept,
// Done on the review bar, then the pointer rests on the credits chip (the pane's "AI credits N", with the cost of
// the next run beside it). The hero (16:9) holds one MEDIUM of the question and its review room under a HEADLINE
// and ends on a CLOSE of the pane's chip once the headline has gone; the Reels cut (9:16) puts it on the desk in
// lib/cardcam.js's card with the caption underneath.
//
// Scene time → clip time: clipT = reply + (t − lift), lift = the cue r5.reply (scene-local). Every camera move
// and every line of copy names a moment of the clip (assets.mjs: send, reply, accept, done, chip, end) and a
// named box of its UI (assets.mjs rects, source CSS px), never a frame.
import { asset } from '../../assets.mjs';

const ID = 'ai-explain';
const A = asset(ID);
const M = A.moments;
const X = A.rects;
const SRC = { w: 1440, h: 900 }; // the capture's viewport, CSS px (the frames are 2×)

const mid = ([x, y, w, h]) => [x + w / 2, y + h / 2];

// ---- Reels: the card camera's keys, in clip seconds (lib/cardcam.js: move from `at` to `to`, view centre x, y in
// source CSS px, zoom = design px per CSS px; ×2.3 for what is read in the pane, ×2.0 for the page's text and the
// card, ×1.6 once, for the whole review room). The card shows 920/zoom × 905/zoom CSS px. The page views keep the
// question's left edge (the "Answer:" label, the explanation's first letters) inside the card; the pane views sit in
// the source's bottom-right corner, where the pills, the composer and the credits chip are.
const K = (at, to, x, y, zoom) => ({ at, to, x, y, zoom });
const PANE = [mid(X.panel)[0], SRC.h]; // the pane's bottom: the view is clamped to the source's corner
const PAGE_LEFT = X.question[0] - 3; // the question's left edge, with a little page margin
const PAGE_X = (z) => PAGE_LEFT + 920 / z / 2; // view centre x that puts PAGE_LEFT at the card's left edge
const REVIEW_ZOOM = 1.58; // 920 / 1.58 = 582 source px wide: the card and the whole bar (x 282..834), "Discard" included, are in view
const REELS_KEYS = [
  K(0, 0, ...PANE, 2.3), // the quick row, "✦ New explanation", the credits chip with the cost beside it
  K(M.send + 0.1, M.send + 0.65, PAGE_X(REVIEW_ZOOM), SRC.h, REVIEW_ZOOM), // the app works: the old explanation, "Writing the explanation again", room for the card and the wider bar that replace it at the reply
  K(M.reply, M.reply + 0.55, PAGE_X(2.0), 564, 2.0), // push in on the card by the explanation (the bar below is out of view); Accept is in it
  K(M.accept + 0.05, M.accept + 0.5, PAGE_X(2.0), 620, 2.0), // the explanation written into the page, the bar's Done in view
  K(M.done - 0.1, M.done + 0.5, ...PANE, 2.3), // the review closes; the pane's credits chip with its number
];

// ---- hero: the lines and the shots, in scene seconds (a HEADLINE is fully visible ≥ 2 s; a CLOSE has none) -------
// One MEDIUM band: the question (its top is the band's top plus a margin) down to the review bar, and just short of the
// pane's credits chip, which the CLOSE is for. The card is 744 design px tall, so ×1.24 shows 600 source px: the band's
// foot (y 843.5) is above the editor's zoom control (y 846) and the page's number "1" (y 856), so neither shows at the edge.
const MEDIUM_ZOOM = 1.24;
const MEDIUM = [0, X.question[1] - 10, SRC.w, 744 / MEDIUM_ZOOM];
// The CLOSE at ×3.0 shows the pane's bottom-right 640 × 360 source px. Its safe rect is the chip's number and the
// cost line beside it (the chip sits 12 px above the source's bottom edge, so the margin below it is 48 px).
const CLOSE_VIEW = [SRC.w - 640, SRC.h - 360, 640, 360];
const CLOSE_SAFE = [X.chip[0], X.chip[1] + 4, 215, 16];

const scene = {
  async setup(ctx) {
    const { lib } = ctx;
    ctx.lift = ctx.cue('r5.reply'); // scene-local second of the card landing
    const ts = (m) => ctx.lift + m - M.reply; // scene-local second of the clip's moment m
    const closeAt = ts(M.done) + 0.12;
    ctx.when = {
      head: { at: 0.1, out: closeAt - 0.25 },
      cap: { at: 0.05 },
    };
    if (ctx.portrait) {
      ctx.rig = lib.cardcam(ctx, { src: SRC, keys: REELS_KEYS });
      ctx.clip = await ctx.load.clip(ID, ctx.rig.box, ctx.rig.content);
      ctx.cap = lib.block(ctx.el, { ...lib.CAPTION, ...ctx.copy.head });
    } else {
      ctx.rig = lib.camera(ctx, { src: SRC });
      ctx.clip = await ctx.load.clip(ID, ctx.rig.box, ctx.rig.content);
      ctx.head = lib.block(ctx.el, { ...lib.HEADLINE, ...ctx.copy.head });
      ctx.rig.shots([
        { at: 0, size: 'medium', zoom: MEDIUM_ZOOM, focus: MEDIUM },
        { at: closeAt, size: 'close', zoom: 3.0, focus: CLOSE_VIEW, safe: CLOSE_SAFE },
      ]);
    }
    // Declare the clip use: clip second `from` plays at scene second `at`, 1:1, through the act.
    const clipT0 = M.reply - ctx.lift;
    const from = Math.max(0, clipT0);
    ctx.placeClip(ID, { at: from - clipT0, from, rate: 1, dur: M.end - from });
  },

  update(ctx, t) {
    const clipT = M.reply + (t - ctx.lift);
    ctx.clip.at(clipT);
    if (ctx.portrait) {
      ctx.rig.update(clipT);
      ctx.cap.show(t, { dur: 0.45, stagger: 0.07, ...ctx.when.cap });
    } else {
      ctx.rig.update(t);
      ctx.head.show(t, ctx.when.head);
    }
  },
};

export default scene;
