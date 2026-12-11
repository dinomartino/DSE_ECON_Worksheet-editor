// r4: "Diagrams drawn for you": the Make diagrams / Draw on the diagram take (assets.mjs 'ai-diagram', capture/
// ai-diagram.mjs) as the fourth reveal. The request is sent from ⌘K and the app works for 1.2 s; the figure lands
// AT THE REPLY CUE (r4.reply, one bar in) and everything after follows the footage at 1:1: the figure's dwell,
// Accept, the part's "✦ Draw on the diagram", the app working again, the red answer on the same axes, Accept,
// the finished page. The hero (16:9) frames it with lib/camera.js under a HEADLINE (the head line, then the
// sub line from the page's own button on) and ends on a CLOSE of the finished diagram once the headline has
// gone; the Reels cut (9:16) puts it on the desk in lib/cardcam.js's card with the caption underneath.
//
// Scene time → clip time: clipT = reply + (t − lift), lift = the cue r4.reply (scene-local). Every camera move
// and every line of copy names a moment of the clip (assets.mjs: send, reply, accept, close, send2, reply2,
// accept2, end) and a named box of its UI (assets.mjs rects, source CSS px), never a frame.
import { asset } from '../../assets.mjs';

const ID = 'ai-diagram';
const A = asset(ID);
const M = A.moments;
const X = A.rects;
const SRC = { w: 1440, h: 900 }; // the capture's viewport, CSS px (the frames are 2×)

// ---- Reels: the card camera's keys, in clip seconds (lib/cardcam.js: move from `at` to `to`, view centre x, y in
// source CSS px, zoom = design px per CSS px; ×2.3 for what is read in a menu / dialog, ×1.5–2.2 for a picture).
// Each hold is placed so that no line of text is cut by the card's left edge and no second dark button sits beside
// the one that is clicked (the dialog's footer row is below the view while Accept is clicked).
const K = (at, to, x, y, zoom) => ({ at, to, x, y, zoom });
const REELS_KEYS = [
  K(0, 0, 630, 250, 2.3), // ⌘K: the typed command and its row (the palette's left edge x 440 in view, the top bar above it out)
  K(M.send, M.send + 0.45, 440, 450, 2.3), // the dialog (x from 241): "Working on diagram 1 of 1…", its credits chip
  K(M.reply + 0.05, M.reply + 0.7, 526, 409, 1.7), // the figure lands: the picture (x 287..789; the dialog's first line, x from 261, in view)
  K(M.accept - 0.85, M.accept - 0.3, 1095, 532, 2.3), // Accept (the dialog's footer row and note are below the view); after it the part's "✦ Draw on the diagram", same view
  K(M.send2, M.send2 + 0.45, 600, 450, 2.3), // the dialog: "Reading the answer and drawing it…" (x from 490), its credits chip
  K(M.reply2 + 0.05, M.reply2 + 0.7, 483, 439, 2.2), // the red answer on the same axes: the picture fills the card
  K(M.accept2 - 0.9, M.accept2 - 0.35, 940, 575, 1.8), // the four steps (whole) and Accept
  K(M.accept2 + 0.1, M.accept2 + 0.75, 560, 570, 1.5), // the page with the finished diagram
];

// ---- hero: the lines and the shots, in scene seconds (a HEADLINE is fully visible ≥ 2 s; a CLOSE has none) -------
const MEDIUM_TOP = [0, 100, 1440, 620]; // the palette, the dialogs
const MEDIUM_LOW = [0, 175, 1440, 620]; // the finished page and the proposal, with the part's button
// The CLOSE at ×3.0 shows 640 × 360 source px: y 401.5..761.5 is the gap on the finished page between the question's
// last line of text (ends at y 395) and the part's first (starts at y 767), so the picture fills the frame with no
// sliver of a line at its top or bottom edge. The safe rect is the diagram's own ink (its axes, labels and curves).
const CLOSE_VIEW = [X.result2[0] + X.result2[2] / 2 - 320, 401.5, 640, 360];
const CLOSE_SAFE = [X.result2[0], 426, X.result2[2], 306];

const scene = {
  async setup(ctx) {
    const { lib } = ctx;
    ctx.lift = ctx.cue('r4.reply'); // scene-local second of the figure landing
    const ts = (m) => ctx.lift + m - M.reply; // scene-local second of the clip's moment m
    ctx.when = {
      head: { at: 0.1, out: ts(M.accept) - 0.3 },
      sub: { at: ts(M.close) - 0.1, out: ts(M.accept2) - 0.05 },
      capHead: { at: 0.05, out: ts(M.close) - 0.1 },
      capSub: { at: ts(M.close) + 0.1 },
    };
    if (ctx.portrait) {
      ctx.rig = lib.cardcam(ctx, { src: SRC, keys: REELS_KEYS });
      ctx.clip = await ctx.load.clip(ID, ctx.rig.box, ctx.rig.content);
      ctx.caps = ['head', 'sub'].map((k) => lib.block(ctx.el, { ...lib.CAPTION, ...ctx.copy[k] }));
    } else {
      ctx.rig = lib.camera(ctx, { src: SRC });
      ctx.clip = await ctx.load.clip(ID, ctx.rig.box, ctx.rig.content);
      ctx.heads = ['head', 'sub'].map((k) => lib.block(ctx.el, { ...lib.HEADLINE, ...ctx.copy[k] }));
      // One MEDIUM under the headline, nudged down once as the figure is accepted; once the headline has gone, a
      // CLOSE of the finished diagram on the page (a cut that changes the shot size).
      ctx.rig.shots([
        { at: 0, size: 'medium', focus: MEDIUM_TOP, move: { to: { focus: MEDIUM_LOW }, at: ts(M.accept) - 0.2, dur: 1.0 } },
        { at: ts(M.accept2) + 0.2, size: 'close', zoom: 3.0, focus: CLOSE_VIEW, safe: CLOSE_SAFE },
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
      ctx.caps[0].show(t, { dur: 0.45, stagger: 0.07, ...ctx.when.capHead });
      ctx.caps[1].show(t, { dur: 0.45, stagger: 0.07, ...ctx.when.capSub });
    } else {
      ctx.rig.update(t);
      ctx.heads[0].show(t, ctx.when.head);
      ctx.heads[1].show(t, ctx.when.sub);
    }
  },
};

export default scene;
