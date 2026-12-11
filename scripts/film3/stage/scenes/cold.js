// cold (HERO only: bars 0–5 = 0 … 9.30 s): the pain. A flat illustration of a Sunday night, no UI anywhere: a desk
// seen from above (#D2CDC2), a writing pad with ONE blank page and a blinking caret, a pile of blank pages that
// grows by one on every beat of the music (the kick), a coffee mug, a pen, a clock whose minute hand races, and
// "Forty questions due Monday" (COPY.cold.pain, a HEADLINE) readable by 0.7 s and held to 8.05 s. In the last bar
// the pile grows twice as fast (eighth notes), and on beat 18 the whole desk closes into one point: the desk
// and everything on it shrink about the frame's centre as a disc, and the disc turns into the blue dot.
//
// THE HAND-OFF TO `build` (scenes/build.js, its first frame is this frame): from beat 19 (8.837 s) to the act's
// end the frame is the cream ground C.cream (#F1ECE3) and ONE blue dot, #1E7FD4, DIAMETER 36 px (radius 18),
// centre exactly (960, 540), drawn like build's and reveal's DOT: a div 36 × 36 at left 942, top 522, radius 50 %.
// Nothing else on the frame at rest (a ripple ring runs out of it for 0.4 s after it lands, then it is gone).
//
// The beat grid: BEAT 0.4651 s, the act is 20 beats. Page k lands on beat k for k < 16 (page 0 at t = 0, on the
// film's first kick), pages 16–19 land on the eighth notes of bar 4 (bigger, heavier), the collapse is beat 18 → 19,
// the dot lands on beat 19. Nothing here reads a cue: the act starts on the bar line and its length is 5 bars.
import { BEAT, PULSE } from '../../timeline.mjs';

const DOT = { d: 36, at: [960, 540] }; // the same dot as scenes/build.js and scenes/reveal.js
const R0 = 1110; // the desk disc's radius: covers the frame (its half diagonal is 1101.4)
const S_END = DOT.d / 2 / R0; // the disc's scale when it is as big as the dot
const COLLAPSE = [18 * BEAT, 19 * BEAT];
const PAGE = { w: 440, h: 622 };
const PILE = { cx: 1330, cy: 650 };
const LONE = { x: 330, y: 328 }; // the lone page's top-left
const FALL = 0.3; // seconds a page is in the air (0.24 for the heavy ones)
const SHADOW = '60 52 40';
const COFFEE = '#5B4636';
const TINTS = ['#FDFBF7', '#F8F4EC', '#FFFFFF', '#F5F0E7', '#FBF8F2']; // the sheets of the pile, a shade apart so their edges read

// Landing times: beats 0–15 one page each, then the eighth notes of bar 4.
const LAND = [...Array.from({ length: 16 }, (_, i) => i * BEAT), ...Array.from({ length: 4 }, (_, j) => 16 * BEAT + j * PULSE)];
const HEAVY = (i) => i >= 16;

/** A fixed pseudo-random number in [0, 1) for page i and slot k: the same on every frame and every machine. */
const rnd = (i, k) => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** 0..1 through [t0, t1]: speeds up over `r` seconds, then constant speed (a push that is never at rest). */
function ramp(t, t0, t1, r) {
  const x = t <= t0 ? 0 : t < t0 + r ? (t - t0) ** 2 / (2 * r) : r / 2 + (t - t0 - r);
  return Math.min(1, x / (t1 - t0 - r / 2));
}

const mixHex = (a, b, p) => {
  const c = (hx) => [1, 3, 5].map((i) => parseInt(hx.slice(i, i + 2), 16));
  const [x, y] = [c(a), c(b)];
  const q = Math.min(1, Math.max(0, p));
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * q).toString(16).padStart(2, '0')).join('')}`;
};

const scene = {
  // The dot's sound (the plip, "the blue dot"); the pages' landings are the music's own kick.
  events: [{ t: COLLAPSE[1], kind: 'pop', label: 'the dot lands' }],

  setup(ctx) {
    const { lib } = ctx;
    const { h, s, C } = lib;
    // The ground behind the disc: the cream the act hands over on.
    h('div', { style: { position: 'absolute', inset: '0', background: C.cream } }, ctx.el);
    // The desk, a disc that holds the whole illustration; at its full size it covers the frame. The world inside
    // keeps the frame's own coordinates (the disc's centre is the frame's centre).
    ctx.disc = h('div', { style: {
      position: 'absolute', left: `${DOT.at[0] - R0}px`, top: `${DOT.at[1] - R0}px`, width: `${2 * R0}px`, height: `${2 * R0}px`,
      borderRadius: '50%', overflow: 'hidden', background: C.desk,
    } }, ctx.el);
    ctx.world = h('div', { style: { position: 'absolute', left: `${R0 - 960}px`, top: `${R0 - 540}px`, width: '1920px', height: '1080px' } }, ctx.disc);
    // The slow push: the whole desk grows a few percent about the frame's centre, at constant speed, to the collapse.
    ctx.push = h('div', { style: { position: 'absolute', inset: '0', transformOrigin: '960px 540px' } }, ctx.world);

    // The writing pad under the lone page: a shade darker than the desk, flat.
    h('div', { style: { position: 'absolute', left: '236px', top: '300px', width: '628px', height: '724px', borderRadius: '20px', background: '#C8C2B5', boxShadow: 'inset 0 0 0 2px #BDB7AA' } }, ctx.push);

    // The props: the coffee ring on the desk, the mug, the pen and the clock, in one SVG in frame coordinates.
    const art = lib.svg(ctx.push, { x: 0, y: 0, w: 1920, h: 1080 });
    const soft = `rgb(${SHADOW} / .17)`;
    // The mug, from above.
    s('circle', { cx: 196, cy: 868, r: 78, fill: 'none', stroke: '#BDB6A8', 'stroke-width': 5, opacity: 0.55 }, art);
    s('circle', { cx: 168, cy: 856, r: 62, fill: soft }, art);
    s('circle', { cx: 252, cy: 850, r: 22, fill: 'none', stroke: '#BBB7AE', 'stroke-width': 17 }, art);
    s('circle', { cx: 252, cy: 850, r: 22, fill: 'none', stroke: '#F7F3EC', 'stroke-width': 11 }, art);
    s('circle', { cx: 176, cy: 846, r: 62, fill: '#F7F3EC', stroke: '#BBB7AE', 'stroke-width': 3 }, art);
    s('circle', { cx: 176, cy: 846, r: 49, fill: COFFEE }, art);
    s('path', { d: 'M149 827a32 32 0 0 1 28-17', fill: 'none', stroke: '#7C6552', 'stroke-width': 5, 'stroke-linecap': 'round' }, art);
    // The pen.
    const pen = s('g', { transform: 'translate(930 905) rotate(-22)' }, art);
    s('rect', { x: -109, y: 1, width: 230, height: 16, rx: 8, fill: soft }, pen);
    s('rect', { x: -115, y: -8, width: 230, height: 16, rx: 8, fill: C.ink }, pen);
    s('rect', { x: 36, y: -8, width: 79, height: 16, rx: 8, fill: '#948D80' }, pen);
    s('rect', { x: 34, y: -8, width: 6, height: 16, fill: C.inkMuted }, pen);
    s('path', { d: 'M-115-6L-141 0L-115 6Z', fill: C.inkMuted }, pen);
    // The clock: ticks, an hour hand, and a minute hand that races (poses in update).
    const ck = { x: 1792, y: 196, r: 84 };
    s('circle', { cx: ck.x + 8, cy: ck.y + 11, r: ck.r, fill: soft }, art);
    s('circle', { cx: ck.x, cy: ck.y, r: ck.r, fill: '#F7F3EC', stroke: '#BBB7AE', 'stroke-width': 5 }, art);
    for (let k = 0; k < 12; k++) {
      const a = (k * 30 * Math.PI) / 180;
      const long = k % 3 === 0;
      const r1 = ck.r - (long ? 24 : 18), r2 = ck.r - 11;
      s('line', { x1: ck.x + r1 * Math.sin(a), y1: ck.y - r1 * Math.cos(a), x2: ck.x + r2 * Math.sin(a), y2: ck.y - r2 * Math.cos(a), stroke: C.inkSubtle, 'stroke-width': long ? 6 : 3.5, 'stroke-linecap': 'round' }, art);
    }
    const hand = (len, w) => s('line', { x1: ck.x, y1: ck.y, x2: ck.x, y2: ck.y - len, stroke: C.ink, 'stroke-width': w, 'stroke-linecap': 'round' }, art);
    ctx.hourHand = hand(40, 8);
    ctx.minuteHand = hand(62, 5);
    ctx.clock = ck;
    s('circle', { cx: ck.x, cy: ck.y, r: 7, fill: C.ink }, art);

    // The lone page and its caret.
    ctx.lone = h('div', { style: { position: 'absolute', inset: '0' } }, ctx.push);
    h('div', { style: {
      position: 'absolute', left: `${LONE.x}px`, top: `${LONE.y}px`, width: `${PAGE.w}px`, height: `${PAGE.h}px`, background: C.panel,
      borderRadius: '2px', boxShadow: `0 0 0 1px ${C.line}, 0 2px 4px rgb(${SHADOW} / .12), 0 14px 30px -8px rgb(${SHADOW} / .24)`,
    } }, ctx.lone);
    ctx.caret = h('div', { style: { position: 'absolute', left: `${LONE.x + 46}px`, top: `${LONE.y + 58}px`, width: '4px', height: '44px', background: C.ink, borderRadius: '1px' } }, ctx.lone);

    // The pile: twenty blank pages, each posed on its beat in update.
    ctx.pile = h('div', { style: { position: 'absolute', inset: '0' } }, ctx.push);
    ctx.pages = LAND.map((L, i) => {
      const home = { x: (rnd(i, 1) - 0.5) * 70, y: (rnd(i, 2) - 0.5) * 54, rot: (rnd(i, 3) - 0.5) * 18 };
      const el = h('div', { style: {
        position: 'absolute', left: `${PILE.cx - PAGE.w / 2}px`, top: `${PILE.cy - PAGE.h / 2}px`, width: `${PAGE.w}px`, height: `${PAGE.h}px`,
        background: TINTS[i % TINTS.length], borderRadius: '2px', willChange: 'transform',
      } }, ctx.pile);
      return { el, home, i, L, fall: HEAVY(i) ? 0.24 : FALL };
    });

    // The headline, over the desk (not in the push: it holds still).
    ctx.head = lib.block(ctx.world, { ...lib.HEADLINE, ...ctx.copy.pain });

    // The dot and its ripple: the act's last frames, at the hand-off size.
    const dotBase = { position: 'absolute', left: `${DOT.at[0] - DOT.d / 2}px`, top: `${DOT.at[1] - DOT.d / 2}px`, width: `${DOT.d}px`, height: `${DOT.d}px`, borderRadius: '50%', boxSizing: 'border-box' };
    ctx.ring = h('div', { style: { ...dotBase, border: `3px solid ${C.markBlue}`, visibility: 'hidden' } }, ctx.el);
    ctx.dot = h('div', { style: { ...dotBase, background: C.markBlue, visibility: 'hidden' } }, ctx.el);
  },

  update(ctx, t) {
    const { lib } = ctx;
    const { place, show, C, ease: e } = lib;
    const { prog, lerp, outSoft, inOutSoft, outCubic, inCubic } = e;

    // The pain line: up by 0.7 s, held, gone just before the desk closes.
    ctx.head.show(t, { at: 0, dur: 0.75, out: COLLAPSE[0] - 0.32, outDur: 0.4 });
    place(ctx.push, { scale: 1 + 0.045 * ramp(t, 0, COLLAPSE[0], 0.8) });

    // The pile's jolt: every landing presses the pile down a few px, and it eases back.
    let jolt = 0;
    for (const pg of ctx.pages) {
      const dt = t - pg.L;
      if (dt >= 0 && dt < 0.4) jolt += (HEAVY(pg.i) ? 7 : 4.5) * (1 - outSoft(prog(dt, 0, 0.3)));
    }
    place(ctx.pile, { y: jolt });
    place(ctx.lone, { y: jolt * 0.25 });

    // The pages: in the air for FALL seconds before their beat (growing as they near the camera, shadow tightening), then down.
    for (const pg of ctx.pages) {
      const { home, i } = pg;
      const p = prog(t, pg.L - pg.fall, pg.L);
      const air = 1 - inCubic(p); // 1 in the air → 0 on the pile (gravity: slow, then fast)
      const big = HEAVY(i) ? 0.22 : 0.12;
      place(pg.el, {
        x: home.x + air * (rnd(i, 4) - 0.5) * 90,
        y: home.y - air * 34,
        scale: 1 + air * big,
        rot: home.rot + air * (rnd(i, 5) - 0.5) * 16,
      });
      show(pg.el, prog(p, 0, 0.28));
      const lift = 1 + 0.42 * i;
      pg.el.style.boxShadow = `0 0 0 1px ${C.line}, 0 ${(1 + lift * 0.5 + air * 16).toFixed(1)}px ${(4 + lift * 0.8 + air * 30).toFixed(1)}px -1px rgb(${SHADOW} / ${(0.2 - air * 0.07).toFixed(3)})`;
    }

    // The caret: on for one beat, off for the next, 80 ms fades, on at the first frame.
    const T2 = 2 * BEAT;
    const u = ((t % T2) + T2) % T2;
    const on = u < BEAT;
    show(ctx.caret, on ? (t < BEAT ? 1 : prog(u, 0, 0.08)) : 1 - prog(u - BEAT, 0, 0.08));

    // The clock: the minute hand runs 5° a second (a minute a second), the hour hand a twelfth of it. 11:43 on a Sunday night.
    const min = 43 * 6 + 5 * t;
    ctx.minuteHand.setAttribute('transform', `rotate(${min.toFixed(3)} ${ctx.clock.x} ${ctx.clock.y})`);
    ctx.hourHand.setAttribute('transform', `rotate(${(11 * 30 + 43 * 0.5 + (5 * t) / 12).toFixed(3)} ${ctx.clock.x} ${ctx.clock.y})`);

    // The collapse, beat 18 → 19: the desk, with everything on it, shrinks about the frame's centre (a zoom, so each
    // halving takes as long as the last) while it turns into the dot; at the end it is exactly the dot.
    const q = inOutSoft(prog(t, COLLAPSE[0], COLLAPSE[1]));
    const done = t >= COLLAPSE[1];
    const sc = Math.exp(Math.log(S_END) * q);
    ctx.disc.style.transform = q > 0 ? `scale(${sc.toFixed(5)})` : 'none';
    ctx.disc.style.background = mixHex(C.desk, C.markBlue, prog(q, 0.8, 0.97));
    ctx.world.style.opacity = (1 - prog(q, 0.5, 0.88)).toFixed(3);
    ctx.disc.style.visibility = done ? 'hidden' : 'visible';

    // The dot: the disc is the dot until beat 19; from there the dot itself lands (one small bounce) and a ripple runs out.
    const since = t - COLLAPSE[1];
    show(ctx.dot, done ? 1 : 0);
    place(ctx.dot, { scale: done ? 1 + 0.16 * Math.sin(Math.PI * prog(since, 0, 0.32)) : 1 });
    if (since >= 0.32) ctx.dot.style.transform = 'none'; // at rest it is drawn exactly like build's dot (no transform)
    const rp = outCubic(prog(since, 0, 0.42));
    place(ctx.ring, { scale: lerp(1, 3.3, rp) });
    show(ctx.ring, done && since < 0.42 ? 0.55 * (1 - prog(since, 0, 0.42)) : 0);
  },
};

export default scene;
