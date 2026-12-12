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
import { PULSE } from '../../timeline.mjs';

const ID = 'ai-write-mc';
const M = asset(ID).moments;
const X = asset(ID).rects; // UI boxes, source CSS px (assets.mjs)
const SRC = { w: 1440, h: 900 }; // the capture's viewport, CSS px (the frames are 2×)

// ---- Reels: the card camera's keys, the take's frames at 60 fps (lib/cardcam.js) --------------------------
// (move from frame, to frame, view centre x, y in source CSS px, zoom = design px per CSS px): a look at
// the page; the chip's menu; the composer, held through the Send click (frame 472, at x ≈ 870 in the card); then up to
// the user's line and "Working…"; the reply (the proposal card, 642 px tall: the pane shows its foot, and the view ends at the
// chat's foot line 30 CSS px under Accept, so Discard and Accept sit clear of the card's edge); back to the page for the new
// question (its box, x 253..864, in view). Re-derive them for a new take.
const K = (f0, f1, x, y, zoom) => ({ at: f0 / 60, to: f1 / 60, x, y, zoom });
const ACCEPT_F = Math.round(M.accept * 60); // the Accept click's frame: the last key goes back to the page just before it
const USER_Y = 316; // the user's line and "Working…": the view's top edge (y 119) is just under the pane's header line ("Writing for … · drafting Question 2", y 96–118), so no half line shows there
const REPLY_Y = X.accept[1] + X.accept[3] + 30 - 905 / 2.3 / 2; // the view's foot (the card is 905 design px tall) 30 CSS px under Accept's bottom edge
const REELS_KEYS = [K(0, 0, 560, 430, 1.55), K(96, 140, 730, 600, 2.05), K(190, 235, 1240, 703, 2.3), K(480, 530, 1240, USER_Y, 2.3), K(563, 625, 1240, REPLY_Y, 2.3), K(ACCEPT_F - 5, ACCEPT_F + 41, 560, 425, 1.45)];

// ---- hero: when each headline is up, scene seconds (a HEADLINE is fully visible ≥ 2 s) -------------------
const HEAD_AT = { ask: { at: -0.4, out: 3.1 }, head: { at: 0.1, out: 3.3 }, trust: { at: 3.6 } };

// ---- the spine's dot (hero `ask`): from the frame's centre (where the build leaves it) to the chip ---
// DOT.d = the dot's diameter in design px; it lands on the chip as the click lands (the clip's `chip`
// moment), shrinks to the glyph's size and gives way to the chip's own ✦ with one ring.
const DOT = { d: 36, from: [960, 540], glyph: 0.5 };
const POINTS = asset(ID).points; // named UI points, source CSS px (the click's position on the chip)
// The CLOSE the act `ask` opens with: the chip (top right) and its menu below it, ×2.4 (the smallest CLOSE).
const CHIP_CLOSE = { focus: [545, 352, 370, 450], zoom: 2.4 };

function makeDot(lib, parent) {
  const base = { position: 'absolute', left: '0', top: '0', width: `${DOT.d}px`, height: `${DOT.d}px`, marginLeft: `${-DOT.d / 2}px`, marginTop: `${-DOT.d / 2}px`, borderRadius: '50%', boxSizing: 'border-box' };
  return {
    dot: lib.h('div', { class: 'spine-dot', style: { ...base, background: lib.C.markBlue } }, parent),
    ring: lib.h('div', { class: 'spine-ring', style: { ...base, border: `3px solid ${lib.C.markBlue}` } }, parent),
  };
}

function flyDot(ctx, t, landAt) {
  const { lib } = ctx;
  const e = lib.ease;
  const land = Math.max(0.3, landAt);
  const p = e.inOutSoft(e.prog(t, 0, land));
  const [tx, ty] = ctx.rig.toScreen(POINTS.chip);
  const x = e.lerp(DOT.from[0], tx, p), y = e.lerp(DOT.from[1], ty, p);
  const gone = e.outSoft(e.prog(t, land, land + 0.22));
  lib.place(ctx.dot.dot, { x, y, scale: e.lerp(1, DOT.glyph, p), opacity: 1 - gone });
  const rp = e.outCubic(e.prog(t, land, land + 0.5));
  lib.place(ctx.dot.ring, { x: tx, y: ty, scale: e.lerp(DOT.glyph, 2.4, rp), opacity: rp > 0 && rp < 1 ? 0.7 * (1 - rp) : 0 });
}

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
      if (ctx.params.dot) ctx.dot = makeDot(lib, ctx.el);
      // MEDIUM under the headline; before the lift a CLOSE on the composer just before Send is clicked
      // (a cut that changes the shot size). The headline is gone by then (HEAD_AT.ask.out): a CLOSE is full-bleed.
      // params.closeFirst = pulses of a CLOSE on the chip's menu before the MEDIUM (the dot lands in it: the act `ask`);
      // params.closeAt = the pulse the CLOSE on the composer starts at (default: 0.18 s before Send is clicked).
      const medium = { size: 'medium', focus: [0, 280, 1440, 620] };
      const open = (ctx.params.closeFirst ?? 0) * PULSE;
      const sendAt = ctx.params.closeAt != null ? ctx.params.closeAt * PULSE : ts(M.send) - 0.18;
      const list = [];
      if (open > 0) list.push({ at: 0, size: 'close', ...CHIP_CLOSE });
      list.push({ at: open, ...medium });
      if (ctx.lift > 0 && sendAt < ctx.dur - 0.2) list.push({ at: sendAt, size: 'close', focus: [1050, 690, 390, 200], safe: [1060, 740, 360, 120] });
      ctx.rig.shots(list);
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
      for (const c of ctx.caps) c.show(t, { at: ctx.params.captionAt ?? 0, dur: 0.45, stagger: 0.07 }); // up fast (params.captionAt −1 = up on the cut): a caption is held ≥ 1.8 s, so a one-bar act (1.86 s) must have it up on its first frame
    } else {
      ctx.rig.update(t);
      ctx.heads.forEach((b, i) => {
        const key = ctx.params.keys[i];
        b.show(t, { ...(HEAD_AT[key] ?? { at: 0.1 }), ...ctx.params.head?.[key] }); // params.head: this act's own timing of a line
      });
      if (ctx.dot) flyDot(ctx, t, ctx.lift + M.chip - M.reply);
    }
  },
};

export default scene;
