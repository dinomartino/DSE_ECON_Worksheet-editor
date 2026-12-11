// build (hero bars 5–12, 13 s): the music builds and the film shows what is coming, one glimpse a bar. The
// spine's blue dot rests on the cream the cold open left (DOT in scenes/reveal.js: the same diameter, the frame's
// centre); on every bar line a glimpse OPENS FROM THE DOT as a circular iris, holds, and the next one opens over
// it; the last bar's iris is the cream with the dot again: the hand-off to `ask`, where the dot flies to the
// ✦ chip. Each glimpse is a full-bleed CLOSE of the real footage (lib/camera.js) that keeps playing at 1:1
// while it is up; none of them shows the lift's own clip (the R1 reply is the next beat of the story).
//
// params.glimpses = [{ clip: <asset id>, from: [<moment>, <seconds after it>] | <clip seconds>, focus: [x, y, w, h]
//   (source CSS px), zoom?, bars?: 1 }], one per bar from params.first (default bar 1 of the act); the act's
// last bar is the closing cream. A glimpse's iris opens on its bar line over IRIS seconds.
//
// The dot is never still: while it rests (the act's first bar, the closing cream) it ticks on every beat, the
// groove's kick: up fast, back slow, size ×1.16 at the most; it is exactly at rest size on the cold open's last
// frame, on every iris's start and on `ask`'s first frame (the hand-offs).
import { asset } from '../../assets.mjs';

const SRC = { w: 1440, h: 900 };
const DOT = { d: 36, at: [960, 540] }; // the same dot as scenes/reveal.js (the ask act's start)
const IRIS = 0.5; // seconds for an iris to open (outCubic: most of it in the first third)
const R_MAX = 1260; // beyond the frame's corner (960, 540) → (0, 0) is 1101 px
const TICK = { up: 0.07, down: 0.34, size: 0.16 }; // the dot's beat: seconds up, seconds until back at rest, extra size

const scene = {
  async setup(ctx) {
    const { lib } = ctx;
    const gl = ctx.params.glimpses ?? [];
    const BAR = ctx.bar(1) - ctx.bar(0); // seconds in a bar (the act starts on a bar line)
    ctx.bars = ctx.params.first ?? 1;
    // The base layer: the cream with the dot, the film's resting state.
    ctx.base = lib.h('div', { style: { position: 'absolute', inset: 0, background: lib.C.cream } }, ctx.el);
    ctx.dot = lib.h('div', { style: { position: 'absolute', left: `${DOT.at[0] - DOT.d / 2}px`, top: `${DOT.at[1] - DOT.d / 2}px`, width: `${DOT.d}px`, height: `${DOT.d}px`, borderRadius: '50%', background: lib.C.markBlue } }, ctx.el);
    ctx.layers = [];
    for (let i = 0; i < gl.length; i++) {
      const g = gl[i];
      const a = asset(g.clip);
      const m = a.moments;
      const from = Array.isArray(g.from) ? m[g.from[0]] + g.from[1] : g.from;
      const layer = lib.h('div', { style: { position: 'absolute', inset: 0, overflow: 'hidden', visibility: 'hidden' } }, ctx.el);
      const rig = lib.camera(ctx, { src: SRC, parent: layer, name: `build-${i}` });
      const clip = await ctx.load.clip(g.clip, rig.box, rig.content);
      const start = (ctx.params.first ?? 1) * BAR + (g.offsetBars ?? i) * BAR; // scene second the glimpse's iris starts
      // The shot lasts the glimpse's own bar (the shot budget counts it so); the rig is posed with scene time.
      rig.shots([{ at: start, end: start + (g.bars ?? 1) * BAR, size: 'close', focus: g.focus, zoom: g.zoom, drift: 0.02 }]);
      const ring = lib.h('div', { style: { position: 'absolute', left: '0', top: '0', width: '100px', height: '100px', borderRadius: '50%', boxSizing: 'border-box', border: `3px solid ${lib.C.markBlue}`, visibility: 'hidden' } }, ctx.el);
      ctx.layers.push({ g, layer, rig, clip, ring, from, start, dur: (g.bars ?? 1) * BAR });
      ctx.placeClip(g.clip, { at: start, from, rate: 1, dur: Math.min(ctx.dur - start, m.end - from) });
    }
    // The closing cream: the same resting state again, opened from the dot over the last glimpse.
    ctx.close = { layer: lib.h('div', { style: { position: 'absolute', inset: 0, background: lib.C.cream, visibility: 'hidden' } }, ctx.el) };
    ctx.close.dot = lib.h('div', { style: { position: 'absolute', left: `${DOT.at[0] - DOT.d / 2}px`, top: `${DOT.at[1] - DOT.d / 2}px`, width: `${DOT.d}px`, height: `${DOT.d}px`, borderRadius: '50%', background: lib.C.markBlue } }, ctx.close.layer);
    ctx.close.start = (ctx.params.first ?? 1) * BAR + gl.length * BAR;
    ctx.ring0 = lib.h('div', { style: { position: 'absolute', left: '0', top: '0', width: '100px', height: '100px', borderRadius: '50%', boxSizing: 'border-box', border: `3px solid ${lib.C.markBlue}`, visibility: 'hidden' } }, ctx.el);
  },

  update(ctx, t) {
    const { lib } = ctx;
    const e = lib.ease;
    const iris = (el, ring, local) => {
      const p = e.outCubic(e.prog(local, 0, IRIS));
      const r = e.lerp(DOT.d / 2, R_MAX, p);
      el.style.clipPath = local < 0 ? 'circle(0px at 50% 50%)' : `circle(${r.toFixed(1)}px at ${DOT.at[0]}px ${DOT.at[1]}px)`;
      // The blue edge of the iris: a ring that opens with it and fades.
      const alpha = local >= 0 && p < 1 ? 0.9 * (1 - e.prog(local, 0.05, IRIS * 1.1)) : 0;
      Object.assign(ring.style, { width: `${(2 * r).toFixed(1)}px`, height: `${(2 * r).toFixed(1)}px`, left: `${(DOT.at[0] - r).toFixed(1)}px`, top: `${(DOT.at[1] - r).toFixed(1)}px`, opacity: alpha.toFixed(3), visibility: alpha > 0.002 ? 'visible' : 'hidden' });
    };
    // The dot: at rest (ticking on the beat) until the first iris opens from it.
    const BEAT = (ctx.bar(1) - ctx.bar(0)) / 4;
    const tick = (tt) => {
      const u = tt - Math.floor((tt + 1e-6) / BEAT) * BEAT;
      return 1 + TICK.size * (u < TICK.up ? e.outCubic(u / TICK.up) : 1 - e.inOutSoft(e.prog(u, TICK.up, TICK.down)));
    };
    const first = ctx.layers[0]?.start ?? ctx.close.start;
    ctx.dot.style.opacity = t < first ? '1' : '0';
    ctx.dot.style.transform = `scale(${tick(t).toFixed(4)})`;
    ctx.layers.forEach((L) => {
      const local = t - L.start;
      L.layer.style.visibility = local >= 0 ? 'visible' : 'hidden';
      if (local < 0) return;
      L.clip.at(L.from + local);
      L.rig.update(t);
      iris(L.layer, L.ring, local);
    });
    const c = ctx.close;
    const lc = t - c.start;
    c.layer.style.visibility = lc >= 0 ? 'visible' : 'hidden';
    if (lc >= 0) iris(c.layer, ctx.ring0, lc);
    c.dot.style.transform = `scale(${(lc >= IRIS ? tick(t) : 1).toFixed(4)})`; // the closing dot ticks once its iris has opened
  },
};

export default scene;
