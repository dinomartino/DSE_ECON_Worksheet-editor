// Act 4, "draft": the first lift. ✦ throws its arms across the paper; they are the first two rules of a table, the others split off from
// them in parallel, the figures drop in column by column, the words and the options rise. Then the page is seen from further off, the
// point comes out of the draft's own ✦ and passes its checks; the app's Accept comes up to be pressed: a ripple turns the draft into ink, and four is there.
import { SET, starSpot, paperY } from './_set.js';

const TINT = 'rgb(250, 249, 254)'; // the ground the app gives a draft (sampled from the picture)
const RULE = '#8895AA'; // and its table rules

const scene = {
  setup(ctx) {
    const { lib, cut } = ctx;
    const S = SET[cut];
    const { board, rect, whole, h, inkLayer, stroke, dot, count, SHADOW, C } = lib;
    const hero = ctx.hero = cut === 'hero';
    ctx.T = { cross: [0, 1], settle: [1, 2.8], split: 1.1, cells: 2, stem: 2.6, lines: 3.2, frame: [6, 8.4], chips: 6.6, whole: 9.6, pull: [13.4, 16.6], axis: [15.2, 17.2], pop: ctx.pick(18.4, 17), press: ctx.presses[0], ripple: [ctx.presses[0], ctx.presses[0] + 1.9], slide: [ctx.presses[0] + 1.4, ctx.presses[0] + 3], close: ctx.beat('close') };

    ctx.white = h('div', { style: { position: 'absolute', left: '0', top: '0', background: C.paper, boxShadow: SHADOW.paper, zIndex: '1' } }, ctx.el);
    const id = 'page-draft', b = ctx.b = board(ctx, id, { z: 3 });
    const P = ctx.P = whole(id), bl = rect(id, 'block'), cells = rect(id, 'cells'), lines = rect(id, 'lines'), table = rect(id, 'table'), chips = rect(id, 'chips').filter((c) => c.t);
    ctx.cell9 = cells[9];

    // ---- the draft in pieces -------------------------------------------------------------------------------------------------------------
    ctx.tint = h('div', { style: { position: 'absolute', left: `${bl.x - P.x}px`, top: `${bl.y - P.y}px`, width: `${bl.w}px`, height: `${bl.h}px`, background: TINT, transformOrigin: `${cells[9].x - bl.x}px ${cells[9].y - bl.y}px` } }, b.el);
    ctx.cells = cells.map((c, i) => ({ col: i % 8, row: Math.floor(i / 8), r: b.riser({ x: c.x + 1, y: c.y + 1, w: c.w - 2, h: c.h - 2 }) }));
    const line = (l) => b.riser({ x: bl.x, y: l.y - 0.5, w: bl.w, h: 16 });
    ctx.stem = line(lines[1]);
    ctx.lines = lines.filter((l) => l.y > table.y + table.h).map(line);
    const f = { l: P.x + 67, t: P.y + 502.5, r: P.x + 727, b: P.y + 835 };
    const strip = (x, y, w, hh) => b.part({ x, y, w, h: hh });
    ctx.strips = [strip(f.l, f.t, f.r - f.l, 9), strip(f.r - 9, f.t, 9, f.b - f.t), strip(f.l, f.b - 9, f.r - f.l, 9), strip(f.l, f.t, 9, f.b - f.t)];
    ctx.chips = chips.map((c) => b.riser({ x: c.x - 1, y: c.y - 0.6, w: c.w + 2, h: c.h + 1.4 }));
    // ---- and whole, once every piece has landed (the same pixels) ---------------------------------------------------------------------------
    ctx.full = b.part(P);
    ctx.seen = { l: 60, t: 480, r: 60, b: P.h - 838 };

    // ---- the same question accepted: revealed by the ripple, then moved up to its place ---------------------------------------------------------
    const a = whole('page-in'), va = ctx.va = { x: a.x + 60, y: a.y + 451, w: 674, h: 339 };
    ctx.acc = h('div', { style: { position: 'absolute', overflow: 'hidden', left: `${va.x - a.x}px`, top: `${va.y - a.y}px`, width: `${va.w}px`, height: `${va.h}px` } }, b.el);
    lib.piece(ctx, 'page-in', { view: va, parent: ctx.acc }).pose({ x: 0, y: 0, k: 1 });
    ctx.ring = h('div', { style: { position: 'absolute', borderRadius: '50%', border: `2px solid ${lib.GREEN}`, boxSizing: 'border-box' } }, ctx.acc);
    const ac = rect(id, 'accept');
    // Accept, big enough to read: the button itself, grown out of its own lower right corner and gone with the press
    ctx.lift = lib.piece(ctx, id, { view: { x: ac.x, y: ac.y, w: ac.w, h: ac.h }, radius: 6, shadow: SHADOW.card, z: 7 });
    ctx.big = (p) => {
      const g = lib.outSoft(lib.prog(p, ctx.T.press - 3.2, ctx.T.press - 1.6)), k = lib.lerp(b.k, 3.9, g), [x, y] = b.frame(ac.x + ac.w, ac.y + ac.h);
      return { x: x - ac.w * k, y: y - ac.h * k, k, on: g > 0 && p < ctx.T.press + 0.35 };
    };
    ctx.acceptAt = { x: ac.x + ac.w * 0.95, y: ac.y + ac.h * 0.9 };

    // ---- ink ------------------------------------------------------------------------------------------------------------------------------------
    const L = inkLayer(ctx, { z: 6 });
    ctx.xs = [...cells.slice(0, 8).map((c) => c.x), cells[7].x + cells[7].w];
    ctx.ys = [cells[0].y, cells[8].y, cells[16].y, cells[16].y + cells[16].h];
    ctx.vs = ctx.xs.map(() => stroke(L, { w: 2, cap: 'butt' }));
    ctx.hs = ctx.ys.map(() => stroke(L, { w: 2, cap: 'butt' }));
    ctx.star = lib.star(L);
    ctx.count = count(ctx, L, { first: hero ? 3 : 1, last: 5, z: 7, ...ctx.pick({}, { size: 42, off: 32, tick: 14 }) });
    ctx.point = dot(inkLayer(ctx, { z: 8 }), { r: ctx.pick(15, 16) });
    ctx.spot = starSpot(cut);

    ctx.wDraft = ctx.words('draft', { ...S.words.T, ...ctx.pick({ x: S.macro.x + 75.7 * S.macro.k, w: 1380 }, {}) });
    ctx.wAccept = ctx.words('accept', { ...S.words.L, w: ctx.pick(604, 936), ...ctx.pick({ en: 'Nothing\ngoes in until\nyou accept' }, {}) }); // hero: short lines, clear of the count's numbers

    // ---- the point: out of the draft's ✦, along its checks, Accept, and on to the count -------------------------------------------------------------
    const on = (x, y) => () => b.frame(x, y);
    const nice = chips[1], key = chips[2], T = ctx.T;
    ctx.way = lib.way([
      { t: T.pop, at: on(chips[0].x + 9.5, chips[0].y + chips[0].h / 2), pop: true },
      { t: T.pop + 2.6, dur: 1.9, at: on(nice.x + nice.w / 2, nice.y + nice.h + 6), bend: ctx.pick(-26, -30) },
      { t: T.pop + ctx.pick(5, 4.8), dur: 1.8, at: on(key.x + key.w / 2, key.y + key.h + 6), bend: ctx.pick(-40, -40) },
      { t: T.press, dur: 1.6, at: (p) => { const q = ctx.big(Math.min(p, T.press)), g = lib.inOutSoft(lib.prog(p, T.press + 0.3, T.press + 1.4)), [x, y] = b.frame(ctx.acceptAt.x, ctx.acceptAt.y); return [lib.lerp(q.x + ac.w * q.k * 0.95, x, g), lib.lerp(q.y + ac.h * q.k * 0.84, y, g)]; }, bend: -26, press: true },
      { t: T.close, dur: 1.9, x: S.judge.x - 34, at: () => [S.judge.x - 34, ctx.y4()], bend: 60, ring: true, ease: lib.sineInOut },
    ], { pulse: 1 });
  },

  update(ctx, p) {
    const { lib, T, b, hero } = ctx;
    const S = SET[ctx.cut];
    const { prog, lerp, inOutSoft, outSoft, outBack, inOutCubic, between, mix, C, f } = lib;

    // ---- close up, then from further off ----------------------------------------------------------------------------------------------------
    const pull = inOutSoft(prog(p, ...T.pull));
    b.pose(between(S.macro, S.judge, pull));
    const slide = inOutSoft(prog(p, ...T.slide));
    const page = { l: b.x, t: b.y, r: b.x + 793.7 * b.k, b: b.y + 1122.5 * b.k };
    const edge = inOutSoft(prog(p, T.pull[0], T.pull[1] - 0.6));
    const q = { l: lerp(Math.min(-40, page.l), page.l, edge), t: lerp(Math.min(-40, page.t), page.t, edge), r: lerp(Math.max(ctx.W + 40, page.r), page.r, edge), b: lerp(Math.max(ctx.H + 40, page.b), page.b, edge) };
    Object.assign(ctx.white.style, { left: `${f(q.l, 2)}px`, top: `${f(q.t, 2)}px`, width: `${f(q.r - q.l, 2)}px`, height: `${f(q.b - q.t, 2)}px` });
    ctx.y4 = () => b.y + (lerp(paperY(4) + 44, paperY(4), slide) + 9) * b.k;

    // ---- ✦ opens into rules --------------------------------------------------------------------------------------------------------------------
    const building = p < T.whole;
    const X = (v) => b.frame(v, 0)[0], Y = (v) => b.frame(0, v)[1];
    const s = ctx.spot, out = outSoft(prog(p, ...T.cross)), back = inOutSoft(prog(p, ...T.settle));
    const hue = mix(lib.VIOLET, RULE, prog(p, 0.8, 2.8)), wide = lerp(9, b.k, inOutSoft(prog(p, 0.5, 2.4)));
    const R0 = 150 * 1.42;
    ctx.star.set({ x: s.x, y: s.y, R: p < 1.6 ? lerp(hero ? R0 : 92 * 1.42, 0, inOutCubic(prog(p, 0.1, 1.6))) : 0, m: 1, rot: 0 });
    const far = { l: lerp(s.x - 90, -20, out), r: lerp(s.x + 90, ctx.W + 20, out), t: lerp(s.y - 90, -20, out), b: lerp(s.y + 90, ctx.H + 20, out) };
    const hx = [lerp(far.l, X(ctx.xs[0]) - 0.5, back), lerp(far.r, X(ctx.xs[8]) + 0.5, back)], vy = [lerp(far.t, Y(ctx.ys[0]) - 0.5, back), lerp(far.b, Y(ctx.ys[3]) + 0.5, back)];
    ctx.vs.forEach((l, i) => {
      const e = inOutSoft(prog(p, T.split + Math.abs(i - 1) * 0.14, T.split + 1.5 + Math.abs(i - 1) * 0.14)), x = lerp(s.x, X(ctx.xs[i]), i === 1 ? 1 : e);
      l.set(x, vy[0], x, vy[1], 0, building && (i === 1 || e > 0) ? 1 : 0, { stroke: hue, 'stroke-width': wide });
    });
    ctx.hs.forEach((l, i) => {
      const e = inOutSoft(prog(p, T.split + 0.2 + Math.abs(i - 1) * 0.2, T.split + 1.7 + Math.abs(i - 1) * 0.2)), y = lerp(s.y, Y(ctx.ys[i]), i === 1 ? 1 : e);
      l.set(hx[0], y, hx[1], y, 0, building && (i === 1 || e > 0) ? 1 : 0, { stroke: hue, 'stroke-width': wide });
    });

    // ---- the figures drop in, the words and the options rise ---------------------------------------------------------------------------------------
    const tint = inOutSoft(prog(p, 1.4, 3.4));
    ctx.tint.style.transform = `scale(${f(tint, 4)})`;
    ctx.tint.style.visibility = tint > 0 && building ? 'visible' : 'hidden';
    const up = (at, dur = 1.6) => (building ? outSoft(prog(p, at, at + dur)) : 0);
    for (const c of ctx.cells) c.r.set(up(T.cells + c.col * 0.25 + c.row * 0.12));
    ctx.stem.set(up(T.stem));
    ctx.lines.forEach((l, i) => l.set(up(T.lines + i * 0.25)));
    const len = [660, 332, 660, 332], total = len.reduce((x, y) => x + y, 0);
    let run = inOutSoft(prog(p, ...T.frame)) * total;
    ctx.strips.forEach((st, i) => {
      const k = Math.min(1, Math.max(0, run / len[i])), w = st.view.w, hh = st.view.h;
      run -= len[i];
      st.clip([{ r: w * (1 - k) }, { b: hh * (1 - k) }, { l: w * (1 - k) }, { t: hh * (1 - k) }][i]);
      st.el.style.visibility = building && k > 0 ? 'visible' : 'hidden';
    });
    ctx.chips.forEach((c, i) => c.set(up(T.chips + i * 0.3)));

    // ---- the page round it ---------------------------------------------------------------------------------------------------------------------------
    const z = ctx.seen, open = inOutSoft(prog(p, T.pull[0] + 0.2, T.pull[1]));
    const done = p >= T.ripple[1];
    ctx.full.el.style.visibility = building ? 'hidden' : 'visible';
    ctx.full.clip({ l: z.l * (1 - open), t: z.t * (1 - open), r: z.r * (1 - open), b: done ? ctx.P.h - 480 : z.b * (1 - open), radius: 0 });

    // ---- Accept: a ripple turns the draft into ink, and the question moves up to its place -----------------------------------------------------------------
    const e = outSoft(prog(p, ...T.ripple)), va = ctx.va, dy = 44 * (1 - slide);
    const cx = ctx.acceptAt.x - va.x, cy = ctx.acceptAt.y - va.y - 44, r = 740 * e;
    ctx.acc.style.transform = `translateY(${f(dy, 2)}px)`;
    ctx.acc.style.visibility = e > 0 ? 'visible' : 'hidden';
    ctx.acc.style.clipPath = e < 1 ? `circle(${f(r, 2)}px at ${f(cx, 2)}px ${f(cy, 2)}px)` : 'none';
    Object.assign(ctx.ring.style, { left: `${f(cx - r, 2)}px`, top: `${f(cy - r, 2)}px`, width: `${f(2 * r, 2)}px`, height: `${f(2 * r, 2)}px`, opacity: f(0.8 * (1 - e), 3), visibility: e > 0 && e < 1 ? 'visible' : 'hidden' });

    // ---- the count: three are there, this one is waiting, five is still missing ----------------------------------------------------------------------------------
    const grow = inOutSoft(prog(p, ...T.axis)), y5 = b.y + (lerp(paperY(5) + 44, paperY(5), slide) + 9) * b.k, n0 = hero ? 3 : 1;
    ctx.count.set({
      x: b.x - 34, top: hero ? -10 : b.y + (paperY(1) - 40) * b.k, bottom: y5, right: b.x + 722 * b.k,
      y: (k) => (k <= 3 ? b.y + (paperY(k) + 9) * b.k : k === 4 ? ctx.y4() : y5),
      line: [0, grow],
      up: (k) => prog(p, T.axis[0] + 0.7 + (k - n0) * (hero ? 0.5 : 0.25), T.axis[0] + 1.7 + (k - n0) * (hero ? 0.5 : 0.25)),
      have: (k) => (k <= 3 ? 1 : k === 4 ? prog(p, T.close - 0.1, T.close + 0.8) : 0),
      dots: (k) => (k === 5 ? prog(p, T.axis[1] - 0.2, T.axis[1] + 1.8) : 0),
    });
    const big = ctx.big(p);
    ctx.lift.pose(big);
    ctx.lift.el.style.visibility = big.on ? 'visible' : 'hidden';
    ctx.wDraft.update(p);
    ctx.wAccept.update(p);
    const w = ctx.way(p);
    ctx.point.set(w);
    ctx.pt = p >= T.pop ? w : null;
    void outBack; void C;
  },
};

export default scene;
