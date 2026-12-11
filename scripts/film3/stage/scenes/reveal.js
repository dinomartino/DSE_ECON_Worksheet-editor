// reveal: the ✦ Write proof clip (assets.mjs 'ai-write-mc') as the reveal of the AI: the request typed and
// sent, "Working…", THE LIFT (the draft lands as the music lifts), Accept. The hero (16:9) frames it with
// lib/camera.js under a HEADLINE; the Reels cut (9:16) puts it on the desk in lib/cardcam.js's card with
// the caption underneath. One module for the scenes that carry the clip (timeline.mjs: hero breath and
// r1; Reels hook, breath and r1); `params.keys` says which COPY lines the act shows.
//
// Scene time → clip time: the reply lands AT THE LIFT (cue r1.lift, whatever bar the track puts it on),
// so clipT = reply + (t − lift). Acts before the lift see the earlier footage (the typing, Send,
// "Working…"); after the footage ends (3.25 s after the lift) the last frame holds and drifts: the release
// take (stage 3) records a longer tail. The camera shots / keys name the clip's moments, not frames.
import { asset } from '../../assets.mjs';

const ID = 'ai-write-mc';
const M = asset(ID).moments;
const SRC = { w: 1440, h: 900 }; // the capture's viewport, CSS px (the frames are 2×)

// ---- Reels: the card camera's keys, the proof take's frames at 60 fps (lib/cardcam.js) -----------------
// (move from frame, to frame, view centre x, y in source CSS px, zoom = design px per CSS px): a look at
// the page; the chip's menu; the composer, held through the Send click (frame 472, at x ≈ 870 in the card); then up to
// the user's line and "Working…"; the reply (the proposal
// card, Accept at its foot); back to the page for the new question (its box, x 253..864, in view). Re-derive them for a new take.
const K = (f0, f1, x, y, zoom) => ({ at: f0 / 60, to: f1 / 60, x, y, zoom });
const REELS_KEYS = [K(0, 0, 560, 430, 1.55), K(96, 140, 730, 600, 2.05), K(190, 235, 1240, 703, 2.3), K(480, 530, 1240, 300, 2.3), K(563, 625, 1240, 505, 2.3), K(668, 714, 560, 425, 1.45)];

// ---- hero: when each headline is up, scene seconds (a HEADLINE is fully visible ≥ 2 s) -------------------
const HEAD_AT = { ask: { at: -0.4, out: 3.1 }, head: { at: 0.1, out: 3.3 }, trust: { at: 3.6 } };

const scene = {
  async setup(ctx) {
    const { lib } = ctx;
    ctx.lift = ctx.cue('r1.lift'); // scene-local second of the lift (0 in r1, > 0 before it)
    const keys = ctx.params.keys ?? [];
    const ts = (m) => ctx.lift + m - M.reply; // scene-local second of the clip's moment m
    if (ctx.portrait) {
      ctx.rig = lib.cardcam(ctx, { src: SRC, keys: REELS_KEYS });
      ctx.clip = await ctx.load.clip(ID, ctx.rig.box, ctx.rig.content);
      ctx.caps = keys.map((k) => lib.block(ctx.el, { ...lib.CAPTION, ...ctx.copy[k] }));
    } else {
      ctx.rig = lib.camera(ctx, { src: SRC });
      ctx.clip = await ctx.load.clip(ID, ctx.rig.box, ctx.rig.content);
      ctx.heads = keys.map((k) => lib.block(ctx.el, { ...lib.HEADLINE, ...ctx.copy[k] }));
      // MEDIUM under the headline; before the lift a CLOSE on the composer just before Send is clicked
      // (a cut that changes the shot size). The headline is gone by then (HEAD_AT.ask.out): a CLOSE is full-bleed.
      const medium = { size: 'medium', focus: [0, 280, 1440, 620] };
      ctx.rig.shots(ctx.lift > 0 ? [
        { at: 0, ...medium },
        { at: ts(M.send) - 0.18, size: 'close', focus: [1050, 690, 390, 200], safe: [1060, 740, 360, 120] },
      ] : [{ at: 0, ...medium }]);
    }
    // Declare the clip use: clip second `from` plays at scene second `at`, 1:1, to the end of the footage.
    const clipT0 = M.reply - ctx.lift;
    const from = Math.max(0, clipT0);
    ctx.placeClip(ID, { at: from - clipT0, from, rate: 1, dur: M.end - from });
  },

  update(ctx, t) {
    const clipT = M.reply + (t - ctx.lift);
    ctx.clip.at(clipT);
    if (ctx.portrait) {
      ctx.rig.update(clipT);
      for (const c of ctx.caps) c.show(t, { at: ctx.params.captionAt ?? 0, dur: 0.45, stagger: 0.07 }); // up fast: a caption is held ≥ 1.8 s in a 2.4 s act
    } else {
      ctx.rig.update(t);
      ctx.heads.forEach((b, i) => b.show(t, HEAD_AT[ctx.params.keys[i]] ?? { at: 0.1 }));
    }
  },
};

export default scene;
