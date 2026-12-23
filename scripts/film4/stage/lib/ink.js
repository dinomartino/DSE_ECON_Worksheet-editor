// The drawn shapes (MOTION.md "Six shapes"): the point, two lines, the axes, the dotted line, ✦. The sheets are real pictures (still.js).
// Everything here is ink on the cream or over blank paper; nothing here looks like a button, a field or a panel.
// Every setter is a pure function of its arguments: scenes compute positions from t and call set().
import { s, C } from './dom.js';
import { clamp, lerp, prog, outSoft, inOutSoft, outBack, outCubic } from './ease.js';
import { f } from './tween.js';

export const VIOLET = '#6A4FD8'; // ✦ at work: the colour the app gives the AI's own voice and its drafts
export const GREEN = '#047857'; // Accept

/** An SVG layer over the whole frame. */
export function inkLayer(ctx, { z = 5, parent = ctx.el } = {}) {
  return s('svg', {
    viewBox: `0 0 ${ctx.W} ${ctx.H}`, width: ctx.W, height: ctx.H, class: 'ink',
    style: { position: 'absolute', left: '0', top: '0', overflow: 'visible', zIndex: String(z), pointerEvents: 'none' },
  }, parent);
}

const vis = (el, on) => { el.style.visibility = on ? 'visible' : 'hidden'; };
const put = (el, a) => { for (const k in a) el.setAttribute(k, typeof a[k] === 'number' ? f(a[k], 2) : a[k]); };

// ---- the point -----------------------------------------------------------------------------------------------------------
/**
 * The point: the equilibrium dot. set({ x, y, k, ring, press }): k = size (1 = its own radius), ring = 0..1 progress of the
 * ripple (null = none), press = 0..1 how far it is pressed in (dips to 80 %), from = where it was half a frame ago (way() says): on a fast
 * move it is a short streak from there, as a camera would see it, so its way reads as one line; at rest it is the plain dot.
 */
export function dot(layer, { r = 14, color = C.markBlue, halo = C.cream } = {}) {
  const g = s('g', {}, layer);
  const ring = s('circle', { fill: 'none', stroke: color }, g);
  const rim = s('circle', { fill: halo }, g); // the knock-out: the mark's own gap around its dot
  const streak = s('line', { stroke: color, 'stroke-linecap': 'round' }, g);
  const c = s('circle', { fill: color }, g);
  return {
    g, r,
    set({ x, y, k = 1, ring: q = null, press = 0, rim: rimK = 0, color: col, ringR = 5.2, from = null }) {
      const rr = r * k * (1 - 0.2 * press);
      vis(g, rr > 0.05 || (q != null && q > 0 && q < 1));
      put(c, { cx: x, cy: y, r: Math.max(0, rr) });
      if (col) { c.setAttribute('fill', col); streak.setAttribute('stroke', col); }
      const far = from && rr > 0.05 && Math.hypot(x - from[0], y - from[1]) > 1;
      vis(streak, far);
      if (far) put(streak, { x1: from[0], y1: from[1], x2: x, y2: y, 'stroke-width': 2 * rr });
      put(rim, { cx: x, cy: y, r: Math.max(0, rr * (1 + 0.53 * rimK)) });
      vis(rim, rimK > 0.01 && rr > 0.05);
      const on = q != null && q > 0 && q < 1;
      vis(ring, on);
      if (on) {
        const e = outCubic(q);
        put(ring, { cx: x, cy: y, r: lerp(r * 0.9, r * ringR, e), 'stroke-width': lerp(r * 0.42, r * 0.16, e), opacity: 0.6 * (1 - q) });
      }
    },
  };
}

/**
 * The point's way through an act. keys: [{ t (arrives), dur (travel time), x, y, bend (px, the arc's height to the left of the way),
 * k (its size on arrival), press (true: it presses on arrival), pop (true: it appears here), ease, at(t) → [x, y] (rides something that moves) }].
 * Between keys it rests. Returns way(t) → the arguments of dot.set().
 */
export function way(keys, { pulse, rings = true } = {}) {
  const at = (key, t) => (key.at ? key.at(t) : [key.x, key.y]);
  const presses = keys.filter((k) => k.press || k.ring).map((k) => k.t + (k.after ?? 0));
  const SHUTTER = 0.036 * pulse; // half a frame at 60 a second
  const where = (t) => {
    let i = keys.length - 1;
    while (i > 0 && t < keys[i].t - (keys[i].dur ?? 0)) i--;
    const K = keys[i];
    let [x, y] = at(K, t);
    let size = K.k ?? 1;
    const dur = K.dur ?? 0;
    if (i > 0 && dur > 0 && t < K.t) {
      const prev = keys[i - 1];
      const [x0, y0] = at(prev, t);
      const e = (K.ease ?? inOutSoft)(prog(t, K.t - dur, K.t));
      const dx = x - x0, dy = y - y0, len = Math.hypot(dx, dy) || 1;
      const lift = (K.bend ?? 0) * 4 * e * (1 - e);
      const nx = dy / len, ny = -dx / len; // the left of the way (up, when it runs right)
      x = lerp(x0, x, e) + nx * lift;
      y = lerp(y0, y, e) + ny * lift;
      size = lerp(prev.k ?? 1, size, e);
    } else if (i === 0 && t < K.t && !K.rest) {
      size = 0;
    }
    const born = keys.slice(0, i + 1).findLast((k) => k.pop);
    if (born) size *= outBack(prog(t, born.t, born.t + pulse)); // it goes on popping when it sets off at once
    let press = 0, ring = null;
    for (const p of presses) {
      if (t >= p - 0.5 * pulse && t < p + 1.2 * pulse) press = t < p ? outSoft(prog(t, p - 0.5 * pulse, p)) : 1 - outBack(prog(t, p, p + 1.2 * pulse));
      if (rings && t >= p && t < p + 3 * pulse) ring = prog(t, p, p + 3 * pulse);
    }
    return { x, y, k: size, press: clamp(press), ring, moving: dur > 0 && t > K.t - dur && t < K.t };
  };
  return (t) => {
    const w = where(t);
    if (!w.moving) return w;
    const b = where(t - SHUTTER); // only its own travel leaves a streak, never what it rides on
    return { ...w, from: b.moving ? [b.x, b.y] : null };
  };
}

// ---- lines ---------------------------------------------------------------------------------------------------------------
/** A straight stroke. set(x1, y1, x2, y2, a, b): the part from a to b (0..1) of it. */
export function stroke(layer, { w = 5, color = C.ink, cap = 'round', o = 1 } = {}) {
  const el = s('line', { stroke: color, 'stroke-width': w, 'stroke-linecap': cap, opacity: o }, layer);
  return {
    el,
    set(x1, y1, x2, y2, a = 0, b = 1, over = {}) {
      vis(el, b - a > 1e-4);
      put(el, { x1: lerp(x1, x2, a), y1: lerp(y1, y2, a), x2: lerp(x1, x2, b), y2: lerp(y1, y2, b), ...over });
    },
  };
}

/** A dotted line, laid down dot by dot: set(x1, y1, x2, y2, p). The dots stay where they were laid. */
export function dotted(layer, { r = 2.2, gap = 11, color = C.inkMuted, o = 1 } = {}) {
  const el = s('line', { stroke: color, 'stroke-width': 2 * r, 'stroke-linecap': 'round', 'stroke-dasharray': `0 ${gap}`, opacity: o }, layer);
  return {
    el,
    set(x1, y1, x2, y2, p = 1, over = {}) {
      const len = Math.hypot(x2 - x1, y2 - y1);
      const n = Math.floor((len * clamp(p)) / gap); // whole dots only
      vis(el, p > 0.001);
      const q = len ? (n * gap + 0.01) / len : 0;
      put(el, { x1, y1, x2: lerp(x1, x2, q), y2: lerp(y1, y2, q), ...over });
    },
  };
}

/**
 * A hop on a number line, drawn as the point makes it: set(x0, x1, y, H, a, b) shows the part a..b of the parabola of height H (below the
 * line when H < 0). way()'s `bend: H` runs along exactly this curve, so the point is always at its tip.
 */
export function arcTo(layer, { w = 4, color = C.ink } = {}) {
  const el = s('path', { fill: 'none', stroke: color, 'stroke-width': w, 'stroke-linecap': 'round' }, layer);
  return {
    el,
    set(x0, x1, y, H, a = 0, b = 1) {
      vis(el, b - a > 1e-3);
      const at = (e) => [lerp(x0, x1, e), y - 4 * H * e * (1 - e)];
      const [p0, p2] = [at(a), at(b)];
      // the control point of the part a..b of a quadratic: where its two end tangents meet
      const cx = lerp(x0, x1, (a + b) / 2), cy = y - 2 * H * (a + b - 2 * a * b);
      el.setAttribute('d', `M${f(p0[0], 2)} ${f(p0[1], 2)}Q${f(cx, 2)} ${f(cy, 2)} ${f(p2[0], 2)} ${f(p2[1], 2)}`);
    },
  };
}

/** A double-headed arrow (it measures a gap), growing from its middle: set(x1, y1, x2, y2, p). */
export function measure(layer, { w = 4, head = 15, color = C.ink } = {}) {
  const g = s('g', { fill: 'none', stroke: color, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, layer);
  const bar = s('line', {}, g);
  const a = s('polyline', {}, g);
  const b = s('polyline', {}, g);
  return {
    g,
    set(x1, y1, x2, y2, p = 1) {
      vis(g, p > 0.001);
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      const ax = lerp(mx, x1, p), ay = lerp(my, y1, p), bx = lerp(mx, x2, p), by = lerp(my, y2, p);
      put(bar, { x1: ax, y1: ay, x2: bx, y2: by });
      const len = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / len, uy = (by - ay) / len;
      const h = Math.min(head, len * 0.4);
      const tip = (px, py, d) => `${f(px + d * ux * h - uy * h * 0.62, 2)},${f(py + d * uy * h + ux * h * 0.62, 2)} ${f(px, 2)},${f(py, 2)} ${f(px + d * ux * h + uy * h * 0.62, 2)},${f(py + d * uy * h - ux * h * 0.62, 2)}`;
      a.setAttribute('points', tip(ax, ay, 1));
      b.setAttribute('points', tip(bx, by, -1));
    },
  };
}

// ---- ✦ -------------------------------------------------------------------------------------------------------------------
/** The outline of the shape between two crossed lines (m = 0: arms of half-width hw) and ✦ (m = 1), arms of length R. */
export function starPath(R, m, hw) {
  const w = lerp(hw, 0.012 * R, m);
  const a = lerp(hw, 0.2 * R, m);
  const c1 = lerp(hw, 0.06 * R, m), c2 = lerp((R + hw) / 2, 0.34 * R, m);
  const n = (v) => f(v, 2);
  const arm = [
    // from the top tip, clockwise, one quadrant at a time (rotated in place)
    ([x, y]) => [x, y], ([x, y]) => [-y, x], ([x, y]) => [-x, -y], ([x, y]) => [y, -x],
  ];
  let d = '';
  arm.forEach((rot, i) => {
    const P = (x, y) => rot([x, y]).map(n).join(' ');
    d += `${i ? 'L' : 'M'}${P(-w, -R)}A${n(w)} ${n(w)} 0 0 1 ${P(w, -R)}Q${P(c1, -c2)} ${P(a, -a)}Q${P(c2, -c1)} ${P(R, -w)}`;
  });
  return `${d}Z`;
}
/** ✦ and what it is made of. set({ x, y, R, m, rot, hw, color, o }): m 0 = two crossed lines, 1 = ✦; rot in degrees (45 = the mark's ✕). */
export function star(layer, { color = VIOLET } = {}) {
  const el = s('path', { fill: color }, layer);
  return {
    el,
    set({ x, y, R, m = 1, rot = 0, hw = 2.5, color: col, sx = 1 }) {
      vis(el, R > 0.2);
      el.setAttribute('d', starPath(Math.max(R, 0.01), clamp(m), hw));
      el.setAttribute('transform', `translate(${f(x, 2)} ${f(y, 2)}) rotate(${f(rot, 3)})${sx !== 1 ? ` scale(${f(sx, 4)} 1)` : ''}`);
      if (col) el.setAttribute('fill', col);
    },
  };
}

/** Mixes two #RRGGBB colours. */
export function mix(a, b, p) {
  const c = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [c(a), c(b)];
  return `rgb(${x.map((v, i) => Math.round(lerp(v, y[i], clamp(p)))).join(',')})`;
}

// ---- a supply and demand diagram -------------------------------------------------------------------------------------------
/**
 * Axes and what stands on them. box { x, y, w, h } = the plot (origin at its lower left). q and p map numbers to px.
 * axes(p) draws the upright, then the base, as the launch screen does.
 */
export function plot(layer, { x, y, w, h, q = [0, 1], p = [0, 1], weight = 4, color = C.ink }) {
  const up = stroke(layer, { w: weight, color });
  const base = stroke(layer, { w: weight, color });
  const X = (v) => x + ((v - q[0]) / (q[1] - q[0])) * w;
  const Y = (v) => y + h - ((v - p[0]) / (p[1] - p[0])) * h;
  return {
    X, Y, x, y, w, h,
    axes(k) {
      up.set(x, y + h, x, y, 0, clamp(k / 0.6));
      base.set(x, y + h, x + w, y + h, 0, clamp((k - 0.4) / 0.6));
    },
  };
}

// ---- two lines cross, turn, and taper into ✦ -------------------------------------------------------------------------------------
/**
 * The film's own join between the two halves of the mark: supply and demand cross at the point, turn 45° and taper into ✦.
 * set(p, { x, y, arm, R, cross: [a, b], taper: [a, b] }): from two ink lines with arms of `arm` px to a violet ✦ of radius R.
 */
export function crossToStar(layer, { w = 9 } = {}) {
  const d = stroke(layer, { w }), sup = stroke(layer, { w }), st = star(layer);
  return {
    star: st,
    set(p, { x, y, arm, R, cross, taper, rot = 0, k = 1 }) {
      const mid = (cross[1] - cross[0]) * 0.14;
      const a = inOutSoft(prog(p, cross[0], cross[1] - mid)), b = inOutSoft(prog(p, cross[0] + mid, cross[1]));
      const lines = p < taper[0];
      d.set(x - arm, y - arm, x + arm, y + arm, 0, lines ? a : 0);
      sup.set(x - arm, y + arm, x + arm, y - arm, 0, lines ? b : 0);
      const tp = prog(p, ...taper), turn = inOutSoft(tp), thin = inOutSoft(clamp((tp - 0.15) / 0.85));
      st.set({ x, y, R: lines ? 0 : lerp(arm * Math.SQRT2, R, thin) * k, m: thin, rot: 45 * (1 - turn) + rot, hw: w / 2, color: mix(C.ink, VIOLET, thin) });
      return tp;
    },
  };
}
