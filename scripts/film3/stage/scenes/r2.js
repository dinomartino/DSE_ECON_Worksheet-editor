// r2: "Long questions with their marking schemes" (assets.mjs 'ai-write-lq'): the request typed and sent, "Working…",
// the proposal lands on the cue r2.reply (a bar after the cut: the beat), is read for 3.75 s, Accept writes the long
// question with its marking points in the answer colour. The clip is played 1:1 so the reply lands exactly on the cue:
// clipT = reply + (t − cue). The hero frames it with lib/camera.js (CLOSE on the composer through Send, MEDIUM under the
// HEADLINE while the proposal lands and is read, CLOSE on the written question: every cut changes the shot size, and the
// film's previous act, r1, ends on a MEDIUM); the Reels cut puts it on the desk in lib/cardcam.js's card with the
// caption underneath. The camera follows the clip's moments and rects (assets.mjs), never a frame number.
import { asset } from '../../assets.mjs';

const ID = 'ai-write-lq';
const A = asset(ID);
const M = A.moments;
const R = A.rects; // UI boxes [x, y, w, h], CSS px in the capture's viewport
const SRC = { w: 1440, h: 900 }; // the capture's viewport, CSS px (the frames are 2×)

// ---- hero: shots (scene seconds follow the clip's moments; source CSS px) -------------------------------------
// The chat's pane and its composer, the typed request, Send and the red stop button: 3× on the pane's foot.
const COMPOSER = [R.panel[0], 700, R.panel[2], 200];
const COMPOSER_SAFE = [R.composer[0], R.composer[1] - 4, R.composer[2], R.send[1] + R.send[3] - R.composer[1] + 8];
// The chat and the page: the card's first line (y 142) to Accept (y 685), the empty question on the page at left.
const CHAT_AND_PAGE = [0, 100, 1440, 620];
// The written question, its parts and marking points (the real answer: 528 px, parts (a) 1, (b) 3 and (c) 2 marks): the frame
// (×2.63) starts with the AI-made tag above it and ends after part (b)'s last marking point. Its top edge is the white row between
// the paper's instruction line and that tag (16.5 CSS px above the question's box) and its foot the white band between (b) and (c)
// (383–402 px under the question's top), so no half line shows at either edge, and the slow push (+1 %) keeps both in their rows.
const RESULT_TOP = R.result[1] - 16.5;
const RESULT_H = 411;
const RESULT = [R.result[0], RESULT_TOP, R.result[2], RESULT_H];
const RESULT_ZOOM = 1080 / RESULT_H;

// ---- Reels: the card camera's keys, in clip seconds (lib/cardcam.js) ---------------------------------------------
// (move from `at` to `to`, view centre x, y in source CSS px, zoom = design px per CSS px). The pane is 399 px wide:
// at ×2.3 it fills the 920 px card, so every word of the chat is read at 2.3×; the page's question is looked at at ×1.35.
const K = (at, to, x, y, zoom) => ({ at, to, x, y, zoom });
const PANE_X = R.panel[0] + R.panel[2] / 2;
// The page for the new question at ×1.35 (a view 681 px wide, 670 tall): the paper's title block above the whole question, 528 px,
// with its AI-made tag. The view starts in the 37 px white row between the page's running head ("Teacher Version") and the title
// (y 173–210, so the slow push cannot clip anything) and ends 15 px under the question (the page is blank there, and the editor's
// zoom control is off to the right, outside the view at this x).
const PAGE_ZOOM = 1.35;
const PAGE_X = 550;
const PAGE_Y = 191 + 905 / 2 / PAGE_ZOOM;
const REELS_KEYS = [
  K(0, 0, PANE_X, 700, 2.3), // the pane's foot: the typed request, Send
  K(M.send + 0.1, M.send + 0.8, PANE_X, 330, 2.3), // up to the user's line and "Working…"; the proposal lands under them
  K(M.accept - 0.85, M.accept - 0.35, PANE_X, 520, 2.3), // the card's foot: Discard, Accept, the pointer on its way
  K(M.accept - 0.2, M.accept + 0.6, PAGE_X, PAGE_Y, PAGE_ZOOM), // back to the page for the new question (its box, x 253..863, in view)
];

// ---- hero: when the headline is up, scene seconds relative to the reply ----------------------------------------
const HEAD = { at: 0.05, out: M.accept - M.reply - 0.15 }; // up with the proposal, gone just before the CLOSE on the result

const scene = {
  async setup(ctx) {
    const { lib } = ctx;
    ctx.reply = ctx.cue('r2.reply'); // scene-local second of the reply: the cut that lands the proposal
    if (ctx.portrait) {
      ctx.rig = lib.cardcam(ctx, { src: SRC, keys: REELS_KEYS });
      ctx.clip = await ctx.load.clip(ID, ctx.rig.box, ctx.rig.content);
      ctx.caps = [lib.block(ctx.el, { ...lib.CAPTION, ...ctx.copy.head })];
    } else {
      ctx.rig = lib.camera(ctx, { src: SRC });
      ctx.clip = await ctx.load.clip(ID, ctx.rig.box, ctx.rig.content);
      ctx.head = lib.block(ctx.el, { ...lib.HEADLINE, ...ctx.copy.head });
      ctx.rig.shots([
        { at: 0, size: 'close', focus: COMPOSER, safe: COMPOSER_SAFE }, // the request, Send, "Working…" (r1 ended on a MEDIUM)
        { at: ctx.reply, size: 'medium', focus: CHAT_AND_PAGE, drift: 0.02 }, // the cut lands the proposal on the beat
        { at: ctx.cue('r2.close'), size: 'close', focus: RESULT, zoom: RESULT_ZOOM, drift: 0.01 }, // the beat before Accept writes the question (cue r2.close)
      ]);
    }
    // Declare the clip use: clip second `from` plays at scene second `at`, 1:1, to the end of the act.
    const clipT0 = M.reply - ctx.reply;
    const from = Math.max(0, clipT0);
    ctx.placeClip(ID, { at: from - clipT0, from, rate: 1, dur: M.end - from });
  },

  update(ctx, t) {
    const clipT = M.reply + (t - ctx.reply);
    ctx.clip.at(clipT);
    if (ctx.portrait) {
      ctx.rig.update(clipT);
      for (const c of ctx.caps) c.show(t, { at: 0, dur: 0.45, stagger: 0.07 }); // up from the cut and held: ≥ 1.8 s in a 7.4 s act
    } else {
      ctx.rig.update(t);
      ctx.head.show(t, { at: ctx.reply + HEAD.at, out: ctx.reply + HEAD.out });
    }
  },
};

export default scene;
