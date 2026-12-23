// Act 1, "the gap". Monday's quiz has three questions; the point counts down the page, stops where four and five should be, and the
// gap is measured like a shortage. Then the app's own mark draws itself around the point, two lines crossing in the gap: Econ Studio. The app
// builds itself around the same sheet, and the point goes from the mark to ✦ Write.
import { SET, WINDOW, sheetInWindow, questionY, gapMark, markDot } from './_set.js';

const scene = {
  setup(ctx) {
    const { lib, cut } = ctx;
    const S = SET[cut];
    const { piece, SHADOW, inkLayer, dot, stroke, dotted, measure, tag, C } = lib;
    const sheet0 = S.sheet;
    ctx.sheetAt = { close: ctx.pick({ x: -196, y: 44, k: 2.91 }, { x: 130, y: 780, k: 1.12 }), rest: sheet0, app: sheetInWindow() };

    // ---- the app, in pieces of its own picture (hero) ---------------------------------------------------------------------------
    if (cut === 'hero') {
      ctx.desk = lib.h('div', { style: { position: 'absolute', left: '0', top: '0', background: C.desk, transformOrigin: '0 0' } }, ctx.el);
      const part = (view, z = 6, id = 'app-start') => piece(ctx, id, { view, z });
      // cut on whole px of the picture that are whole px of the frame too: Chrome snaps a picture to them, so a piece stands exactly where
      // the whole window will
      ctx.top = part({ x: 0, y: 0, w: 1280, h: 56 }, 8);
      ctx.rail = part({ x: 0, y: 56, w: 76, h: 664 }, 7);
      ctx.side = part({ x: 880, y: 56, w: 400, h: 664 }, 7);
      ctx.zoom = part({ x: 738, y: 662, w: 130, h: 48 }, 6);
      ctx.grips = [234, 340, 448].map((y) => part({ x: 144, y, w: 22, h: 38 }, 6));
      ctx.all = part({ x: 0, y: 0, w: 1280, h: 720 }, 9); // the same window in one piece, once everything has arrived
      ctx.side2 = part({ x: 880, y: 56, w: 400, h: 664 }, 10, 'app-write');
    }
    ctx.sheet = piece(ctx, 'sheet-3', { shadow: SHADOW.paper, z: 5, radius: 1 });

    // ---- ink ------------------------------------------------------------------------------------------------------------------------
    const L = inkLayer(ctx, { z: 14 });
    ctx.axis = stroke(L, { w: 5 });
    ctx.ticks = [1, 2, 3, 4, 5].map(() => stroke(L, { w: 5 }));
    ctx.dots = [4, 5].map(() => dotted(L, { r: ctx.pick(3, 3), gap: ctx.pick(15, 14), color: C.ink }));
    ctx.arrow = measure(L, { w: 5, head: 20 });
    ctx.nums = [1, 2, 3, 4, 5].map((n) => tag(ctx, String(n), { size: ctx.pick(46, 46), weight: 400, z: 14 }));
    ctx.short = tag(ctx, 'Shortage', { size: ctx.pick(46, 46), align: 'right', zh: '短缺', z: 14 });
    ctx.point = dot(L, { r: ctx.pick(15, 16) });

    ctx.wShort = ctx.words('short', { ...S.words.L });
    if (cut === 'hero') {
      const cx = ctx.sheetAt.app.x + 397 * ctx.sheetAt.app.k;
      const M = 150, gap = 34, wide = 822; // the mark, and the name beside it: one lock-up in the middle of the page
      ctx.wOpen = ctx.words('open', { x: cx - (M + gap + wide) / 2 + M + gap, y: 842, w: 900, size: 78, gap: 14 });
      ctx.markBox = { x: cx - (M + gap + wide) / 2, y: 842 + ctx.wOpen.height / 2 - M / 2, size: M };
    }

    // ---- where things are on the resting sheet -------------------------------------------------------------------------------------------
    const y = (n) => sheet0.y + (questionY(n) + 9) * sheet0.k;
    const ax = sheet0.x - ctx.pick(50, 34);
    ctx.geo = {
      y, ax, right: sheet0.x + 722 * sheet0.k,
      arrowX: ctx.pick(ax - 128, sheet0.x + 640 * sheet0.k),
      tickW: ctx.pick(18, 14),
    };
    const g = ctx.geo;
    // the point's way: it drops in, hops down the page one question a beat, measures the gap, and is carried to where the lines cross
    const B = ctx.B = ['one', 'two', 'three', 'four', 'five'].map((n) => ctx.beat(n));
    const T = ctx.T = ctx.pick(
      { pull: [0.2, 4], pop: 4.4, hop: 1.4, arrow: [15.4, 17.2], gone: [20.4, 22.2], sheet: [21.4, 26.2], chrome: 23.2, cross: [25, 27.1], tab: 36, unroll: [36, 38.9], end: [38.1, 39.5] },
      { pull: [0, 2.2], pop: 0.05, hop: 0.8, arrow: [7.4, 9.1], gone: [10.9, 11.9], sheet: [13.6, 16], chrome: 99, cross: [11.9, 13.8], tab: 99, unroll: [99, 100], end: [99, 100] },
    );
    ctx.dotted = [[B[3], B[3] + ctx.pick(2.4, 2)], [B[4], B[4] + ctx.pick(2.4, 2)]];
    const m = ctx.markBox ?? gapMark(cut), spot = { x: m.x + m.size / 2, y: m.y + m.size / 2 };
    ctx.mark = lib.mark(ctx.el, m);
    ctx.mark.el.style.zIndex = '13';
    ctx.spot = spot;
    ctx.way = lib.way([
      { t: T.pop, x: g.ax, y: y(0.62), pop: true },
      ...B.map((t, i) => ({ t, dur: T.hop, x: g.ax, y: y(i + 1) })),
      { t: T.arrow[1] + 0.2, dur: 1.8, x: g.arrowX, y: (y(3) + y(5)) / 2, bend: ctx.pick(-40, 60), ring: true },
      { t: T.cross[0] + 0.2, dur: T.cross[0] + 0.2 - T.gone[1] + ctx.pick(0, 1.4), x: spot.x, y: spot.y, bend: ctx.pick(-120, 0), k: markDot(m.size, ctx.pick(15, 16)) },
      ...(cut === 'hero' ? [{ t: T.tab, dur: 3.4, x: S.point.ask[0], y: S.point.ask[1], bend: 190, press: true }] : []),
    ], { pulse: 1 });
  },

  update(ctx, p) {
    const { lib, geo: g, T } = ctx;
    const { prog, lerp, inOutSoft, outSoft, outBack, inCubic, between } = lib;
    // ---- the sheet: pulled back from its title to the whole page, then into the app ------------------------------------------------
    const A = ctx.sheetAt;
    let pose = between(A.close, A.rest, ctx.pick(inOutSoft, outSoft)(prog(p, ...T.pull)));
    const go = inOutSoft(prog(p, ...T.sheet));
    if (ctx.cut === 'hero') pose = p < T.sheet[0] ? pose : between(A.rest, A.app, go);
    else if (go > 0) pose = { ...pose, y: pose.y + inCubic(prog(p, ...T.sheet)) * 1500 };
    ctx.sheet.pose(pose);

    // ---- the count ---------------------------------------------------------------------------------------------------------------------
    const leave = inOutSoft(prog(p, ...T.gone));
    const wp = ctx.way(p);
    const down = p < ctx.B[4] ? Math.max(g.y(0.62), wp.y) : g.y(5); // the axis is as long as the point has come
    ctx.axis.set(g.ax, lerp(g.y(0.62), g.y(5), leave), g.ax, down, 0, p >= T.pop && leave < 1 ? 1 : 0);
    ctx.nums.forEach((n, i) => {
      const k = i + 1, at = ctx.B[i];
      const up = outBack(prog(p, at - 0.15, at + 0.85));
      const out = inCubic(prog(p, T.gone[0] + i * 0.12, T.gone[0] + 0.8 + i * 0.12));
      n.set({ x: g.ax - ctx.pick(40, 34), y: g.y(k), p: up * (1 - out), color: k > 3 ? lib.C.markBlue : lib.C.ink });
      ctx.ticks[i].set(g.ax, g.y(k), g.ax + g.tickW, g.y(k), 0, outSoft(prog(p, at, at + 1)) * (1 - out));
    });
    ctx.dots.forEach((d, i) => {
      const y = g.y(4 + i);
      const lay = prog(p, ...ctx.dotted[i]);
      const lift = inOutSoft(prog(p, T.gone[0] + i * 0.2, T.gone[1] + i * 0.2));
      const x0 = g.ax + g.tickW + 12;
      d.set(lerp(x0, g.right, lift), y, g.right, y, lift > 0 ? 1 : lay);
      if (lift >= 1) d.el.style.visibility = 'hidden';
    });
    const m = outSoft(prog(p, ...T.arrow)) * (1 - inOutSoft(prog(p, T.gone[0], T.gone[0] + ctx.pick(1.6, 1))));
    ctx.arrow.set(g.arrowX, g.y(3) + 6, g.arrowX, g.y(5) - 6, m);
    ctx.short.set({ x: g.arrowX - ctx.pick(44, 44), y: ctx.pick((g.y(3) + g.y(5)) / 2, (g.y(4) + g.y(5)) / 2), p: outBack(prog(p, T.arrow[1] - 0.9, T.arrow[1] + 0.3)) * (1 - inCubic(prog(p, T.gone[0], T.gone[0] + 1))) });
    ctx.wShort.update(p);

    // ---- the mark draws itself around the point, as the app draws it when it opens -----------------------------------------------------------
    const gone = inCubic(prog(p, ...T.end));
    ctx.mark.at(Math.max(0, (p - T.cross[0]) * ctx.PULSE * 1000 * ctx.pick(1.2, 1.5)));
    ctx.mark.el.style.transform = gone > 0 ? `scale(${lib.f(1 - gone, 4)})` : 'none';
    ctx.mark.el.style.visibility = p >= T.cross[0] && gone < 1 ? 'visible' : 'hidden';

    // ---- the app builds itself around the sheet -------------------------------------------------------------------------------------------------
    if (ctx.cut === 'hero') {
      const k = WINDOW.k, c = T.chrome;
      const box = { x: 75 * k, y: 55 * k, w: 806 * k, h: 666 * k };
      const from = { x: pose.x, y: pose.y, w: 794 * pose.k, h: 1123 * pose.k };
      const d = inOutSoft(prog(p, T.sheet[0] + 0.8, T.sheet[1] + 0.4));
      const q = { x: lerp(from.x, box.x, d), y: lerp(from.y, box.y, d), w: lerp(from.w, box.w, d), h: lerp(from.h, box.h, d) };
      Object.assign(ctx.desk.style, { transform: `translate(${lib.f(q.x, 2)}px, ${lib.f(q.y, 2)}px)`, width: `${lib.f(q.w, 2)}px`, height: `${lib.f(q.h, 2)}px`, visibility: d > 0 ? 'visible' : 'hidden' });
      const e = (at, dur = 3) => outSoft(prog(p, at, at + dur));
      const slide = (o, at, dx, dy, dur) => { const q2 = 1 - e(at, dur); o.pose({ x: (o.view.x + dx * q2) * k, y: (o.view.y + dy * q2) * k, k }); o.el.style.visibility = p >= at ? 'visible' : 'hidden'; };
      slide(ctx.top, c, 0, -60);
      slide(ctx.rail, c + 0.5, -80, 0);
      slide(ctx.side, c + 0.25, 410, 0, 3.2);
      slide(ctx.side2, c + 0.25, 410, 0, 3.2);
      slide(ctx.zoom, c + 2, 0, 60, 2);
      ctx.grips.forEach((gr, i) => slide(gr, c + 2.6 + i * 0.25, -26, 0, 1.6));
      ctx.all.pose({ x: 0, y: 0, k }).el.style.visibility = p >= c + 5 ? 'visible' : 'hidden';
      // ✦ Write is pressed: its panel unrolls from the tab
      const un = outSoft(prog(p, ...T.unroll));
      ctx.side2.clip({ b: ctx.side2.view.h * (1 - un) });
      if (un <= 0) ctx.side2.el.style.visibility = 'hidden';
      ctx.wOpen.update(p);
    }
    const w = wp;
    ctx.point.set(w);
    ctx.pt = w;
  },
};

export default scene;
