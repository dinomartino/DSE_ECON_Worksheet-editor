// Act 7, "finish": the quiet bars. The long question stands on its own page; the point drops down its margin and the answer lines grow out
// of it, more for more marks. Each part's "(4 marks)" comes up off the paper as the point touches it, so the marks and their lines can be
// compared, and lies down again before the page moves on. Question five's number turns to ink: nothing is missing any more. Then Export to
// Word: the app's dialog, one press, and the two sheets square up into one stack.
import { SET, handFinish } from './_set.js';

const scene = {
  setup(ctx) {
    const { lib, cut } = ctx;
    const S = SET[cut];
    const { piece, rect, whole, h, inkLayer, stroke, dot, tag, SHADOW, C } = lib;
    ctx.hero = cut === 'hero';
    const press = ctx.presses[0], five = ctx.beat('five'), square = ctx.beat('square');
    const Q = ctx.Q = S.lq, two = 'sheet-5-p2', src = whole(two), lines = rect(two, 'lines'), dots = rect(two, 'dotted');

    // ---- the two sheets of the paper ---------------------------------------------------------------------------------------------------------------------
    const page = (id, z) => { const s = whole(id), p = piece(ctx, id, { view: { x: s.x + 1, y: s.y + 2, w: 762, h: 1077 }, shadow: SHADOW.paper, z, radius: 1 }); return p; };
    ctx.one = page('sheet-5-p1', 2);
    ctx.two = page(two, 3);
    // each answer line waits under a lid of blank paper, which draws back from the point
    ctx.lids = dots.map((r) => h('div', { style: { position: 'absolute', left: `${r.x - src.x - 1}px`, top: `${r.y - src.y - 3}px`, width: `${r.w + 4}px`, height: `${r.h + 2.5}px`, background: C.paper, transformOrigin: '0 0' } }, ctx.two.mask));
    // the three parts: where their marks stand, and their lines
    const part = (i, from, to) => ({ mark: lines[i].y - src.y - 2 + 17, rows: dots.slice(from, to).map((r) => r.y - src.y - 2 + r.h - 4), from });
    ctx.parts = [part(3, 0, 8), part(5, 8, 13), part(7, 13, 18)];
    const right = ctx.right = dots[0].x + dots[0].w - src.x - 1;
    // "(4 marks)": the words themselves, over their own place. They grow from their upper right corner into the empty line under them.
    ctx.notes = [3, 5, 7].map((i) => { const v = { x: src.x + 634, y: lines[i].y + 0.4, w: 58.5, h: 15 }; return { v, x: v.x + v.w - src.x - 1, y: v.y - src.y - 2, p: piece(ctx, two, { view: v, parent: ctx.two.mask, bg: C.paper }) }; });

    // when: the point touches a part's marks, then runs down past its lines
    const T = ctx.T = {
      rise: [0.15, 2.5], five, runs: ctx.pick([[3.2, 3.8, 6.8], [8, 8.5, 10.4], [11.6, 12.1, 14]], [[3.6, 4.2, 8], [9.6, 10.2, 12.4], [13.8, 14.4, 16.6]]),
      small: ctx.pick([19, 22], [22.4, 25]), dialog: ctx.pick([20.6, 23], [24.4, 26.8]), fold: [press + 0.4, press + 2.2], pile: [press + 1.6, square - 1.2], square: [square - 1.4, square],
    };
    ctx.rowAt = ctx.parts.flatMap((q, k) => q.rows.map((_, i) => lib.lerp(T.runs[k][1], T.runs[k][2], i / (q.rows.length - 1))));

    // ---- five ---------------------------------------------------------------------------------------------------------------------------------------------
    const L = inkLayer(ctx, { z: 6 });
    ctx.axis = stroke(L, { w: 5 });
    ctx.tick = stroke(L, { w: 5 });
    ctx.num = tag(ctx, '5', { size: 46, z: 7 });

    // ---- the app's Export dialog -----------------------------------------------------------------------------------------------------------------------------
    const D = whole('export-short'), go = rect('export-short', 'go');
    ctx.dialog = piece(ctx, 'export-short', { view: { x: D.x + 2.3, y: D.y + 3.3, w: D.w - 4.6, h: D.h - 6.6 }, radius: 16, shadow: SHADOW.card, z: 12, read: 'the Export dialog' });
    ctx.dialogAt = ctx.pick({ x: 800, y: (1080 - D.h * 2.14) / 2, k: 2.14 }, { x: 60, y: 596, k: 1.75 });
    const at = ctx.dialogAt, goAt = [at.x + (go.x + go.w * 0.95 - D.x - 2.3) * at.k, at.y + (go.y + go.h * 0.86 - D.y - 3.3) * at.k];
    // two sheets wait beside it (hero: lower left; Reels: behind it), then square up where it was
    ctx.small = ctx.pick({ one: { x: 120, y: 452, k: 0.52 }, two: { x: 330, y: 486, k: 0.52 } }, { one: { x: 72, y: 606, k: 0.66 }, two: { x: 505, y: 606, k: 0.66 } });
    ctx.pile = S.pile;

    ctx.point = dot(inkLayer(ctx, { z: 30 }), { r: ctx.pick(15, 16) });
    ctx.w1 = ctx.words('lines', { ...S.words.L, w: ctx.pick(560, 936) });
    ctx.w2 = ctx.words('export', { ...S.words.L, w: ctx.pick(600, 936) });
    const [hx, hy] = handFinish(cut), X = (v) => Q.x + v * Q.k, Y = (v) => Q.y + v * Q.k, P = ctx.pile;
    ctx.way = lib.way([
      { t: 0, x: hx, y: hy, rest: true },
      ...ctx.parts.flatMap((q, k) => [
        { t: T.runs[k][0], dur: k ? 1.2 : 2.6, x: X(right + 22), y: Y(q.mark), bend: k ? 0 : ctx.pick(-90, -60), ring: true },
        { t: T.runs[k][2], dur: T.runs[k][2] - T.runs[k][1], x: X(right + 22), y: Y(q.rows.at(-1)), ease: lib.linear },
      ]),
      { t: five, dur: 2.6, x: hx, y: hy, bend: ctx.pick(170, 120), ring: true },
      { t: T.dialog[0] + 0.3, dur: 2, x: at.x + D.w * at.k * 0.74, y: at.y + D.h * at.k * 0.585, bend: ctx.pick(-120, 60) }, // beside the formats, on no word
      { t: press, dur: 2.4, x: goAt[0], y: goAt[1], bend: ctx.pick(-60, -40), press: true },
      { t: square, dur: ctx.pick(3, 4), x: P.x + 764 * P.k, y: P.y + 1078 * P.k * ctx.pick(0.5, 0.5), bend: ctx.pick(-40, -40), ring: true },
    ], { pulse: 1 });
  },

  update(ctx, p) {
    const { lib, T, Q, hero } = ctx;
    const { prog, inOutSoft, outSoft, outBack, inCubic, between, f, mix, C } = lib;
    const w = ctx.way(p);

    // ---- the page comes up; its answer lines grow out of the point as it passes --------------------------------------------------------------------------------
    const come = outSoft(prog(p, ...T.rise)), small = inOutSoft(prog(p, ...T.small)), pile = inOutSoft(prog(p, ...T.pile)), sq = inOutSoft(prog(p, ...T.square));
    const P = ctx.pile, off = ctx.pick(46, 40);
    let two = { x: Q.x + Q.k, y: Q.y + 2 * Q.k + (1 - come) * (ctx.H - Q.y + 40), k: Q.k };
    two = between(two, ctx.small.two, small);
    two = between(two, { x: P.x + off * (1 - sq), y: P.y + off * (1 - sq), k: P.k }, pile);
    ctx.two.pose(two);
    let one = between({ x: Q.x - 900, y: Q.y + 2 * Q.k - 700, k: Q.k }, ctx.small.one, small);
    one = between(one, { x: P.x - off * (1 - sq), y: P.y - off * (1 - sq), k: P.k }, pile);
    ctx.one.pose(one);
    ctx.one.el.style.visibility = small > 0 ? 'visible' : 'hidden';
    // on top of the pile lies page one, as in any paper: they change over while they are apart
    ctx.one.el.style.zIndex = pile > 0.02 ? '4' : '2';
    ctx.lids.forEach((l, i) => {
      const e = outSoft(prog(p, ctx.rowAt[i] - 0.1, ctx.rowAt[i] + 1.5));
      l.style.transform = `scaleX(${f(1 - e, 4)})`;
      l.style.visibility = e < 1 ? 'inherit' : 'hidden';
    });

    const lie = 1 - inOutSoft(prog(p, T.five + 0.6, T.five + 2));
    ctx.notes.forEach((n, i) => {
      const up = outBack(prog(p, T.runs[i][0] - 0.3, T.runs[i][0] + 1)) * lie, k = 1 + 1.25 * up;
      n.p.pose({ x: n.x - n.v.w * k, y: n.y, k });
      n.p.el.style.visibility = up > 0.001 ? 'inherit' : 'hidden';
    });

    // ---- five of five --------------------------------------------------------------------------------------------------------------------------------------------
    const gone = inOutSoft(prog(p, T.small[0] - 0.4, T.small[0] + 1.2)), x = Q.x - 34, y5 = Q.y + 81 * Q.k, up = outSoft(prog(p, 0.8, 2.6));
    ctx.axis.set(x, hero ? -10 : y5 - 60 * up, x, y5, gone, hero ? up : up > 0 ? 1 : 0);
    ctx.tick.set(x, y5, x + 18, y5, 0, outSoft(prog(p, 1.6, 2.6)) * (1 - gone));
    ctx.num.set({ x: x - ctx.pick(40, 34), y: y5, p: outBack(prog(p, 1.6, 2.6)) * (1 + 0.25 * Math.sin(Math.PI * prog(p, T.five - 0.1, T.five + 1.3))) * (1 - gone), color: mix(C.markBlue, C.ink, prog(p, T.five - 0.1, T.five + 0.7)) });

    // ---- Export ------------------------------------------------------------------------------------------------------------------------------------------------------
    const open = outSoft(prog(p, ...T.dialog)), fold = inCubic(prog(p, ...T.fold)), A = ctx.dialogAt, v = ctx.dialog.view;
    let d = between({ x: A.x + v.w * A.k * 0.5, y: A.y + v.h * A.k * 0.5, k: 0.01 }, A, open);
    if (fold > 0) d = between(A, { x: w.x, y: w.y, k: 0.01 }, fold);
    ctx.dialog.pose(d);
    ctx.dialog.el.style.visibility = p >= T.dialog[0] && fold < 1 ? 'visible' : 'hidden';

    ctx.w1.update(p);
    ctx.w2.update(p);
    ctx.point.set(w);
    ctx.pt = w;
  },
};

export default scene;
