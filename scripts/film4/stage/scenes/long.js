// Act 6, "long". One question is still missing. A long question is asked for in the same chat; the card is built part by part while the
// point counts its marks on a number line: 4 and 2 and 2 are 8. Then the marking scheme unrolls between the parts, one mark a beat, and
// its hops under the line reach the same 8. Accept.
import { SET, paperY, handLong, handFinish, slipClip } from './_set.js';

const ASK = 'write an 8-mark LQ on price ceilings';
const SCHEME = '#4A30C2'; // the colour the app prints answers in (sampled from the picture)
/** The card in strips, top to bottom, in its picture's own px (long-scheme): [name, top, bottom]. A strip that is not there yet has no height.
 * `blank` is the empty line between (b) and (c) while the scheme is hidden; "max: 2" stands there once it is shown. */
const STRIPS = [
  ['head', 4.4, 77.4], ['stem', 77.4, 141.4], ['a', 141.4, 205.4], ['a0', 205.4, 221.4], ['m1', 221.4, 269.4], ['m2', 269.4, 301.4], ['a1', 301.4, 317.4], ['m3', 317.4, 349.4], ['m4', 349.4, 381.4], ['gap', 381.4, 397.4],
  ['b', 397.4, 461.4], ['b0', 461.4, 477.4], ['m5', 477.4, 493.4], ['b1', 493.4, 541.4], ['b2', 541.4, 589.4], ['m6', 589.4, 637.4], ['blank', 381.4, 397.4], ['max', 637.4, 653.4], ['c', 653.4, 733.4], ['m7', 733.4, 749.4], ['m8', 749.4, 797.4], ['foot', 797.4, 1020],
];
const LIFT = { hero: 350, reels: 0 }; // px: the page moves up this much, to its gap (Reels: the slip stays where it is)
const LEFT = 4, WIDE = 365; // the card between its two edges
const PARTS = { stem: 0, a: 1, b: 2, c: 3 };

const scene = {
  setup(ctx) {
    const { lib, cut } = ctx;
    const S = SET[cut];
    const { board, stack, piece, rect, whole, pad, h, inkLayer, stroke, arcTo, star, dot, count, tag, SHADOW, C } = lib;
    const hero = ctx.hero = cut === 'hero';
    const [send, acc] = ctx.presses, B = (n) => ctx.beat(n);
    // when each mark of the scheme lands: part (a) is held to be read, then (b) and (c)
    const m0 = B('scheme'), m8 = B('eight');
    const M = ctx.M = ctx.pick([m0, m0 + 1.5, m0 + 3, m0 + 4.5, m8 - 3, m8 - 2, m8 - 1, m8], [m0, m0 + 1, m0 + 2, m0 + 3, m8 - 3.6, m8 - 2.6, m8 - 1, m8]);
    const T = ctx.T = {
      up: ctx.pick([0, 3], [0, 2]), rise: [0.6, 2.8], type: ctx.pick([3.6, send - 1.1], [2, send - 0.8]), fall: [send + 0.2, send + 1.8], off: [send + 0.3, send + 2],
      spark: [send + 1.8, send + 3.6], card: [send + 2.9, send + 4.9], parts: ctx.pick([15.4, 17, 18.6, 20.2], [13.4, 15.4, 18, 20.6]), ruler: ctx.pick([18.4, 21.4], [20.5, 24]),
      back: [m0 - 3.4, m0 - 1.5], fold: [acc + 0.3, acc + 2.1],
    };

    // ---- the page with the gap still in it ------------------------------------------------------------------------------------------------------------
    ctx.sheet = h('div', { style: { position: 'absolute', left: '0', top: '0', background: C.paper, boxShadow: SHADOW.paper, zIndex: '1' } }, ctx.el);
    ctx.page = board(ctx, 'page-harder', { z: 2 });
    ctx.pageAll = ctx.page.part(whole('page-harder'));
    if (!hero) ctx.pageAll.clip(slipClip(S.slip, S.slip, 1));
    const L = inkLayer(ctx, { z: 6 }), top = inkLayer(ctx, { z: 30 });
    if (hero) ctx.count = count(ctx, L, { first: 3, last: 5, z: 7 });

    // ---- the chat box ----------------------------------------------------------------------------------------------------------------------------------
    const n = ASK.length, ids = Array.from({ length: n + 1 }, (_, i) => `long-${String(i).padStart(2, '0')}`), box = rect(ids[n], 'box'), kb = S.ask.k;
    ctx.box = stack(ctx, ids, { view: pad(box, 3.5), same: ids[n], radius: 19, shadow: SHADOW.card, z: 9 });
    ctx.boxAt = { x: S.ask.x - 3.5 * kb, y: S.ask.y - 3.5 * kb, k: kb };
    ctx.keys = lib.keyTimes(ASK);
    const put = (x, y) => [ctx.boxAt.x + (x - box.x + 3.5) * kb, ctx.boxAt.y + (y - box.y + 3.5) * kb];
    const sd = rect(ids[n], 'send'), inp = rect(ids[n], 'input');

    // ---- the card: a window on a column of strips that make room for each other --------------------------------------------------------------------------
    const V = ctx.V = ctx.pick({ x: 900, y: 46, h: 996, k: 2.46 }, { x: 106, y: 756, h: 764, k: 2.2 });
    V.w = WIDE * V.k;
    ctx.win = h('div', { style: { position: 'absolute', left: '0', top: '0', width: `${V.w}px`, height: `${V.h}px`, transformOrigin: '0 0', borderRadius: '26px', overflow: 'hidden', background: C.panel, boxShadow: SHADOW.card, zIndex: '12' } }, ctx.el);
    ctx.col = h('div', { style: { position: 'absolute', left: '0', top: '0', width: `${WIDE}px`, transformOrigin: '0 0' } }, ctx.win);
    const src = whole('long-scheme');
    ctx.strips = STRIPS.map(([name, y0, y1]) => {
      const el = h('div', { style: { position: 'absolute', left: '0', top: '0', width: `${WIDE}px`, overflow: 'hidden' } }, ctx.col);
      piece(ctx, 'long-scheme', { view: { x: src.x + LEFT, y: src.y + y0, w: WIDE, h: y1 - y0 }, parent: el });
      const o = { name, el, h: y1 - y0 };
      if (name === 'foot') { // under the sheet the app says "Show marking scheme" until it is shown
        const c = whole('long-card');
        ctx.foot0 = piece(ctx, 'long-card', { view: { x: c.x + LEFT, y: c.y + c.h - o.h, w: WIDE, h: o.h }, parent: el });
      }
      if (name in PARTS) { // its words come up out of a blank sheet: a white lid, and the same words rising over it
        const tx = { x: src.x + 22, y: src.y + y0, w: 329, h: y1 - y0 };
        o.lid = h('div', { style: { position: 'absolute', left: `${22 - LEFT}px`, top: '0', width: '329px', height: `${o.h}px`, background: C.paper, overflow: 'hidden' } }, el);
        o.up = piece(ctx, 'long-scheme', { view: tx, parent: o.lid });
      }
      return o;
    });
    h('div', { 'data-read': 'the long question', style: { position: 'absolute', left: `${(26 - LEFT) * V.k}px`, top: `${ctx.pick(30, 12)}px`, width: `${(347 - 26) * V.k}px`, height: `${ctx.pick(V.h - 66, 690)}px` } }, ctx.win);
    // each scheme strip opens so that it has landed on its mark
    const before = (at, d) => at - d;
    ctx.opens = { a0: before(M[0], 1.2), m1: M[0], m2: M[1], a1: before(M[2], 0.7), m3: M[2], m4: M[3], b0: before(M[4], 0.8), m5: M[4], b1: M[4] + 0.5, b2: before(M[5], 0.5), m6: M[5], max: M[5] + 0.3, m7: M[6], m8: M[7] };
    ctx.openFor = ctx.pick(1.5, 0.9);
    // where the window looks (its top, px of the picture): the parts, then (b) and (c) with their marks, then the note and Accept
    const end = 1020 - 4.4 - V.h / V.k;
    ctx.look = ctx.pick(
      [[0, 0], [M[4] - 2.2, 0], [M[4] - 0.4, 391, lib.inOutSoft], [m8 + 0.6, 391], [acc - 1.2, end, lib.inOutSoft]],
      [[0, 57], [M[4] - 2, 57], [M[4] - 0.4, 387, lib.inOutSoft], [M[5] + 0.2, 387], [M[6] - 0.2, 470, lib.inOutSoft], [m8 + 1, 470], [acc - 1.2, end, lib.inOutSoft]],
    );
    const ac = rect('long-scheme', 'accept');
    const acceptAt = [V.x + (ac.x + ac.w * 0.93 - src.x - LEFT) * V.k, V.y + (ac.y + ac.h * 0.84 - src.y - 4.4 - end) * V.k];

    // ---- the number line: the question's marks above it, the scheme's marks below ---------------------------------------------------------------------------
    const R = ctx.R = ctx.pick({ x: 132, y: 716, u: 66, H: [104, 58, 58], low: -34 }, { x: 122, y: 682, u: 78, H: [44, 32, 32], low: -24 });
    const at = (k) => R.x + k * R.u;
    ctx.rule = stroke(L, { w: 5 });
    ctx.ticks = Array.from({ length: 9 }, () => stroke(L, { w: 4 }));
    ctx.hops = [[0, 4], [4, 6], [6, 8]].map(([a, b], i) => ({ a: at(a), b: at(b), H: R.H[i], t: B('abc'[i]), arc: arcTo(L, { w: 4.5 }), label: tag(ctx, `(${'abc'[i]}) ${b - a}`, { size: ctx.pick(40, 34), z: 7 }) }));
    ctx.ones = M.map((t, i) => ({ a: at(i), b: at(i + 1), t, arc: arcTo(L, { w: 4.5, color: SCHEME }) }));
    ctx.eight = tag(ctx, '8', { size: ctx.pick(96, 76), align: 'left', z: 7 });
    ctx.marks = tag(ctx, 'marks', { size: ctx.pick(40, 38), align: 'left', z: 7 });
    ctx.hopFor = ctx.pick(1.5, 1.5);
    ctx.oneFor = ctx.pick(1.3, 0.85);

    ctx.spark = star(inkLayer(ctx, { z: 11 }));
    ctx.sparkAt = [V.x + V.w / 2, V.y + V.h * 0.42];
    ctx.point = dot(top, { r: ctx.pick(15, 16) });
    ctx.w = ['long', 'marks', 'scheme'].map((k) => ctx.words(k, { ...S.words.L, w: ctx.pick(560, 936) }));

    // ---- the point -------------------------------------------------------------------------------------------------------------------------------------------
    const [hx, hy] = handLong(cut), y5 = S.judge.y - LIFT.hero + (paperY(5) + 9) * S.judge.k;
    ctx.way = lib.way([
      { t: 0, x: hx, y: hy, rest: true },
      ...(hero ? [{ t: T.up[1], dur: 2.6, x: hx, y: y5, ring: true }] : []),
      { t: T.type[0] + 0.8, dur: ctx.pick(1.2, 2), ...xy(put(inp.x + 262, inp.y + 8)), bend: ctx.pick(-40, 60) },
      { t: send, dur: 1.2, ...xy(put(sd.x + sd.w * 0.84, sd.y + sd.h * 0.8)), bend: 30, press: true },
      { t: T.ruler[0] + 0.4, dur: ctx.pick(4, 4), x: at(0), y: R.y, bend: ctx.pick(-160, 220) },
      ...ctx.hops.map((q) => ({ t: q.t, dur: ctx.hopFor, x: q.b, y: R.y, bend: q.H, ...(q.b === at(8) ? { ring: true } : {}) })),
      { t: T.back[1], dur: T.back[1] - T.back[0], x: at(0), y: R.y },
      ...ctx.ones.map((q, i) => ({ t: q.t, dur: Math.min(ctx.oneFor, i ? q.t - ctx.ones[i - 1].t : 9), x: q.b, y: R.y, bend: R.low, ...(i === 7 ? { ring: true } : {}) })),
      { t: acc, dur: ctx.pick(2.6, 2.4), x: acceptAt[0], y: acceptAt[1], bend: ctx.pick(80, -60), press: true },
      { t: ctx.pulses - 0.3, dur: 2.2, x: handFinish(cut)[0], y: handFinish(cut)[1], bend: ctx.pick(-70, 50) },
    ], { pulse: 1 });
  },

  update(ctx, p) {
    const { lib, T, V, R, hero } = ctx;
    const S = SET[ctx.cut], A = hero ? S.judge : S.slip;
    const { prog, lerp, inOutSoft, outSoft, outBack, inCubic, clamp, f, keys } = lib;

    // ---- the page moves up to the gap, then leaves ---------------------------------------------------------------------------------------------------------
    const off = inCubic(prog(p, ...T.off)), y = A.y - LIFT[ctx.cut] * inOutSoft(prog(p, ...T.up)) + (hero ? -1000 : 2000) * off;
    ctx.page.pose({ ...A, y });
    const sh = hero ? { l: A.x, t: y, w: 793.7 * A.k, h: 1122.5 * A.k } : { l: A.l, t: A.t + 2000 * off, w: A.r - A.l, h: A.b - A.t };
    Object.assign(ctx.sheet.style, { left: `${f(sh.l, 2)}px`, top: `${f(sh.t, 2)}px`, width: `${f(sh.w, 2)}px`, height: `${f(sh.h, 2)}px`, visibility: off < 1 ? 'visible' : 'hidden' });
    ctx.pageAll.el.style.visibility = off < 1 ? 'visible' : 'hidden';
    if (hero) {
      const out = inCubic(prog(p, T.off[0], T.off[0] + 1.6));
      ctx.count.set({ x: A.x - 34, top: -10, bottom: y + (paperY(5) + 9) * A.k, right: A.x + 722 * A.k, y: (k) => y + (paperY(k) + 9) * A.k, line: [out, 1], up: () => 1 - out, have: (k) => (k < 5 ? 1 : 0), dots: (k) => (k === 5 && out < 1 ? 1 : 0) });
    }

    // ---- typed, sent -----------------------------------------------------------------------------------------------------------------------------------------
    const fall = inCubic(prog(p, ...T.fall)), low = ctx.H - ctx.boxAt.y + 20;
    ctx.box.pose({ ...ctx.boxAt, y: ctx.boxAt.y + (1 - outSoft(prog(p, ...T.rise))) * low + fall * low });
    ctx.box.el.style.visibility = p > T.rise[0] && fall < 1 ? 'visible' : 'hidden';
    ctx.box.at(lib.typedAt(ctx.keys, prog(p, ...T.type)));

    // ---- ✦ works, and the card opens out of it ----------------------------------------------------------------------------------------------------------------
    const sp = prog(p, ...T.spark), [sx, sy] = ctx.sparkAt;
    ctx.spark.set({ x: sx, y: sy, R: 70 * outBack(clamp(sp / 0.4)) * (1 - inCubic(clamp((sp - 0.72) / 0.28))), rot: 180 * inOutSoft(sp) });
    const w = ctx.way(p), open = outSoft(prog(p, ...T.card)), fold = inCubic(prog(p, ...T.fold));
    let q = { x: lerp(sx - 6, V.x, open), y: lerp(sy, V.y, open), kx: lerp(0.012, 1, open), ky: lerp(0.002, 1, open) };
    if (fold > 0) q = { x: lerp(V.x, w.x, fold), y: lerp(V.y, w.y, fold), kx: lerp(1, 0.005, fold), ky: lerp(1, 0.005, fold) };
    ctx.win.style.transform = `translate(${f(q.x, 3)}px, ${f(q.y, 3)}px) scale(${f(q.kx, 5)}, ${f(q.ky, 5)})`;
    ctx.win.style.visibility = p >= T.card[0] && fold < 1 ? 'visible' : 'hidden';

    // the window ends over the app's "Show marking scheme" until the scheme is shown
    ctx.win.style.height = `${f(lerp((383 - (hero ? 0 : 57)) * V.k, V.h, inOutSoft(prog(p, ctx.opens.a0 - ctx.openFor - 0.2, ctx.opens.a0))), 2)}px`;

    // ---- its strips: the parts rise one after the other, then the scheme makes itself room between them ------------------------------------------------------------
    let top = 0;
    for (const s of ctx.strips) {
      const at = ctx.opens[s.name === 'blank' ? 'max' : s.name], in1 = at == null ? 1 : inOutSoft(prog(p, at - ctx.openFor - 0.2, at + 0.25)), e = s.name === 'blank' ? 1 - in1 : in1;
      s.el.style.height = `${f(s.h * e, 3)}px`;
      s.el.style.transform = `translateY(${f(top, 3)}px)`;
      s.el.style.visibility = e > 0.001 ? 'inherit' : 'hidden';
      top += s.h * e;
      if (s.lid) {
        const t0 = T.parts[PARTS[s.name]], u = outSoft(prog(p, t0, t0 + 2));
        s.up.pose({ x: 0, y: (1 - u) * s.h, k: 1 });
        s.lid.style.visibility = u < 1 ? 'inherit' : 'hidden';
        s.up.el.style.visibility = u > 0 && u < 1 ? 'inherit' : 'hidden';
      }
    }
    ctx.foot0.el.style.visibility = p < ctx.opens.a0 - ctx.openFor - 0.2 ? 'inherit' : 'hidden';
    ctx.col.style.transform = `scale(${V.k}) translateY(${f(-keys(p, ctx.look), 3)}px)`;

    // ---- the marks add up --------------------------------------------------------------------------------------------------------------------------------------------
    const line = inOutSoft(prog(p, ...T.ruler)), out = inCubic(prog(p, T.fold[0], T.fold[1] - 0.2)), end = R.x + 8 * R.u;
    ctx.rule.set(R.x, R.y, end, R.y, out, line);
    ctx.ticks.forEach((t, i) => { const u = outSoft(prog(p, lerp(T.ruler[0], T.ruler[1], i / 8), lerp(T.ruler[0], T.ruler[1], i / 8) + 1)) * (1 - prog(p, T.fold[0] + i * 0.12, T.fold[0] + 0.5 + i * 0.12)); t.set(R.x + i * R.u, R.y - 9 * u, R.x + i * R.u, R.y + 9 * u, 0, u > 0.01 ? 1 : 0); });
    ctx.hops.forEach((h, i) => {
      const e = inOutSoft(prog(p, h.t - ctx.hopFor, h.t)), a = inCubic(prog(p, T.fold[0] + i * 0.15, T.fold[0] + 1 + i * 0.15));
      h.arc.set(h.a, h.b, R.y, h.H, a, Math.max(a, e));
      h.label.set({ x: (h.a + h.b) / 2, y: R.y - h.H - ctx.pick(34, 24), p: outBack(prog(p, h.t - 0.6, h.t + 0.4)) * (1 - inCubic(prog(p, T.fold[0], T.fold[0] + 0.8))) });
    });
    ctx.ones.forEach((h, i) => {
      const d = Math.min(ctx.oneFor, i ? h.t - ctx.ones[i - 1].t : 9), e = inOutSoft(prog(p, h.t - d, h.t)), a = inCubic(prog(p, T.fold[0] + i * 0.08, T.fold[0] + 0.8 + i * 0.08));
      h.arc.set(h.a, h.b, R.y, R.low, a, Math.max(a, e));
    });
    const c8 = ctx.hops[2].t, again = prog(p, ctx.M[7] - 0.2, ctx.M[7] + 1.6);
    const in8 = (at) => outBack(prog(p, at, at + 1.1)) * (1 - inCubic(prog(p, T.fold[0], T.fold[0] + 1))), x8 = end + ctx.pick(30, 24);
    ctx.eight.set({ x: x8, y: R.y - 4, p: in8(c8 - 0.3) * (1 + 0.16 * Math.sin(Math.PI * again)) });
    ctx.marks.set({ x: x8 + ctx.eight.w + 8, y: R.y + ctx.pick(15, 11), p: in8(c8) });

    for (const s of ctx.w) s.update(p);
    ctx.point.set(w);
    ctx.pt = w;
  },
};

const xy = ([x, y]) => ({ x, y });

export default scene;
