// Act 8, "done": the second lift. The finished paper is counted once more, and this time every number is ink; the gap that was
// measured is gone: beside the five stands the word for it, equilibrium. Both sheets lie side by side and the point is the statement's full stop. Then it goes to
// where two lines cross, and the app draws its own mark around it. The name, the line, the facts.
// Hero: the paper runs past the count, page one, then page two; side by side, page two slips under page one and the paper's answer key
// (the app's Marking scheme view) rises into its place. Reels has no room for that beside its words: both sheets are there at once.
import { SET } from './_set.js';

const scene = {
  setup(ctx) {
    const { lib, cut } = ctx;
    const S = SET[cut];
    const { piece, rect, whole, inkLayer, stroke, dot, count, tag, SHADOW } = lib;
    const hero = ctx.hero = cut === 'hero';
    const closed = ctx.beat('closed'), mark = ctx.beat('mark');
    const T = ctx.T = ctx.pick(
      { n: [1.6, 3, 4.4, 5.8, 8.2], hop: 1.3, run: [3.6, 8.4], spread: [15.4, 18], stop: 18.6, named: 21.4, closed, slide: [29.4, 32.6], home: mark, speed: 1 },
      { n: [0.8, 1.6, 2.4, 3.2, closed], hop: 0.8, run: [0, 0], spread: [0, 0], stop: 7.8, closed, slide: [8.6, 10.4], home: mark, speed: 1.4 },
    );

    // ---- the two sheets ------------------------------------------------------------------------------------------------------------------------------------------
    const page = (id, z) => { const s = whole(id); return piece(ctx, id, { view: { x: s.x + 1, y: s.y + 2, w: 762, h: 1077 }, shadow: SHADOW.paper, z, radius: 1 }); };
    ctx.one = page('sheet-5-p1', 3);
    ctx.two = page('sheet-5-p2', 2);
    ctx.col = { x: 862, y: 56, k: 1.3, gap: 26 }; // hero: one above the other, as the app shows them
    ctx.side = ctx.pick({ one: { x: 806, y: 170, k: 0.68 }, two: { x: 1350, y: 170, k: 0.68 } }, { one: { x: 104, y: 640, k: 0.566 }, two: { x: 602, y: 640, k: 0.566 } });
    if (hero) {
      const at = ctx.beat('key');
      Object.assign(T, { tuck: [at - 3.6, at - 1], key: [at - 3.2, at] });
      const s = whole('key'); // taken at the page's own size, the two sheets at the 96 % the app showed them at
      ctx.key = piece(ctx, 'key', { view: { x: s.x + 1, y: s.y + 2, w: s.w - 2, h: s.h - 4 }, shadow: SHADOW.paper, z: 4, radius: 1 });
      ctx.keyK = (ctx.side.two.k * 762) / (s.w - 2);
    }
    const q1 = whole('sheet-5-p1'), five = rect('sheet-5-p2', 'q1').y - whole('sheet-5-p2').y - 2 + 9;
    ctx.ys = [1, 2, 3, 4].map((n) => rect('sheet-5-p1', `q${n}`).y - q1.y - 2 + 9);
    ctx.five = five;
    ctx.down = (1077 + ctx.col.gap + five) * ctx.col.k - 560; // how far the paper runs up, so that five stands in the middle

    // ---- the count and the gap ------------------------------------------------------------------------------------------------------------------------------------
    const L = inkLayer(ctx, { z: 14 });
    const from = hero ? ctx.col : ctx.side.one;
    ctx.ax = from.x - ctx.pick(50, 22);
    ctx.top = (y1) => y1 - ctx.pick(78, 40);
    ctx.count = count(ctx, L, { first: 1, last: hero ? 5 : 4, z: 14, size: ctx.pick(46, 40), off: ctx.pick(40, 28), tick: ctx.pick(18, 10) });
    if (hero) {
      ctx.even = tag(ctx, 'Equilibrium', { size: 46, align: 'right', zh: '均衡', z: 14 });
      const T0 = { size: 42, z: 14, color: lib.C.inkMuted }, mid = (q) => q.x + 381 * q.k;
      ctx.names = [tag(ctx, 'Question paper', { ...T0, zh: '試卷', x: mid(ctx.side.one), y: 958 }), tag(ctx, 'Answer key', { ...T0, zh: '評卷參考', x: mid(ctx.side.two), y: 958 })];
    } else { // five starts page two, which lies beside page one
      ctx.five5 = [ctx.side.two.x - 22, ctx.side.two.y + five * ctx.side.two.k];
      ctx.num5 = tag(ctx, '5', { size: 40, z: 14 });
      ctx.tick5 = stroke(L, { w: 5 });
    }

    // ---- the end card -----------------------------------------------------------------------------------------------------------------------------------------------
    const size = ctx.pick(420, 250), M = ctx.pick({ x: 322, y: 330 }, { x: 415, y: 484 });
    ctx.mark = lib.mark(ctx.el, { ...M, size });
    ctx.mark.el.style.zIndex = '10';
    const home = [M.x + size / 2, M.y + size / 2], Z = lib.SIZES[cut];
    const base = { ...ctx.pick({ align: 'left', x: 868 }, { align: 'center', x: 540 }), w: ctx.pick(960, 900) };
    ctx.w = [
      ctx.words('done', { ...S.words.L }),
      ctx.words('name', { ...base, y: ctx.pick(190, 762), size: ctx.pick(Z.name, 120), zhSize: ctx.pick(Z.nameZh, 54), gap: ctx.pick(10, 2), zhColor: lib.C.ink }),
      ctx.words('line', { ...base, y: ctx.pick(480, 1022), size: ctx.pick(64, 62), zhSize: ctx.pick(44, 46), gap: ctx.pick(12, 8) }),
      ctx.words('facts', { ...base, y: ctx.pick(690, 1200), size: ctx.pick(Z.small, 42), zhSize: ctx.pick(Z.smallZh, 41), gap: ctx.pick(12, 8), face: 'sans', color: lib.C.inkMuted, tracking: -0.005, stagger: 0.08, lh: 1.25 }),
    ];

    ctx.point = dot(inkLayer(ctx, { z: 30 }), { r: ctx.pick(15, 16) });
    const stop = ctx.w[0].endAt();
    ctx.way = lib.way([
      { t: 0, at: () => [ctx.ax, ctx.top(ctx.yOf(1))], rest: true },
      ...T.n.map((t, i) => ({ t, dur: i === 4 ? t - T.n[3] : T.hop, at: hero || i < 4 ? () => [ctx.ax, ctx.yOf(i + 1)] : () => ctx.five5, ...(i === 4 ? { ring: true, after: closed - t, ...(hero ? {} : { bend: 120 }) } : {}) })),
      { t: T.stop, dur: ctx.pick(3, 2.4), x: stop.x + ctx.pick(15, 14), y: stop.y - 9, k: ctx.pick(0.62, 0.58), bend: ctx.pick(140, 90) },
      { t: T.home, dur: ctx.pick(3.4, 2), x: home[0], y: home[1], k: ((30 / 512) * size) / ctx.pick(15, 16), bend: ctx.pick(-160, 100), ring: true },
    ], { pulse: 1 });
  },

  update(ctx, p) {
    const { lib, T, col, hero } = ctx;
    const { prog, inOutSoft, outSoft, outBack, inCubic, between, clamp } = lib;

    // ---- the paper: past the count (hero), side by side, then gone ---------------------------------------------------------------------------------------------------
    const run = inOutSoft(prog(p, ...T.run)) * ctx.down, spread = hero ? inOutSoft(prog(p, ...T.spread)) : 1;
    ctx.yOf = hero ? (n) => col.y + (n < 5 ? ctx.ys[n - 1] : 1077 + col.gap + ctx.five) * col.k - run : (n) => ctx.side.one.y + ctx.ys[n - 1] * ctx.side.one.k;
    const one = between({ x: col.x, y: col.y - run, k: col.k }, ctx.side.one, spread), two = between({ x: col.x, y: col.y + (1077 + col.gap) * col.k - run, k: col.k }, ctx.side.two, spread);
    // hero: page two slips under page one, and the answer key comes up into its place
    const tuck = hero ? inOutSoft(prog(p, ...T.tuck)) : 0, under = { x: ctx.side.one.x + 15, y: ctx.side.one.y + 18, k: ctx.side.one.k };
    const low = ctx.H - ctx.side.one.y + 60, up = hero ? [0, 0] : [40 * (1 - outSoft(prog(p, 0, 2))), 90 * (1 - outSoft(prog(p, 0, 2.6)))]; // Reels: they come up with the lift
    ctx.one.pose({ ...one, y: one.y + up[0] + low * inCubic(prog(p, ...T.slide)) });
    const late = low * inCubic(prog(p, T.slide[0] + 0.3, T.slide[1] + 0.3)), sheet2 = between(two, under, tuck);
    ctx.two.pose({ ...sheet2, y: sheet2.y + up[1] + late });
    const on = p < T.slide[1] + 0.3 ? 'visible' : 'hidden';
    ctx.one.el.style.visibility = on;
    ctx.two.el.style.visibility = on;
    if (hero) {
      ctx.key.pose({ ...ctx.side.two, k: ctx.keyK, y: ctx.side.two.y + low * (1 - outSoft(prog(p, ...T.key))) + late });
      ctx.key.el.style.visibility = p >= T.key[0] ? on : 'hidden';
    }

    // ---- one to five, all ink ------------------------------------------------------------------------------------------------------------------------------------------
    const w = ctx.way(p), leave = hero ? T.spread[0] - 0.8 : T.stop - 1.6, away = inOutSoft(prog(p, leave, leave + (hero ? 1.8 : 1.4))), last = hero ? 5 : 4, head = ctx.top(ctx.yOf(1));
    ctx.count.set({
      x: ctx.ax, top: head, bottom: p < T.n[last - 1] ? Math.max(head, w.y) : ctx.yOf(last), right: ctx.ax, y: ctx.yOf, line: [away, 1],
      up: (k) => prog(p, T.n[k - 1] - 0.15, T.n[k - 1] + 0.85) * (1 - away), have: () => 1, dots: () => 0,
    });
    if (hero) {
      ctx.even.set({ x: ctx.ax - 92, y: ctx.yOf(5), p: outBack(prog(p, T.closed, T.closed + 1.1)) * (1 - inCubic(prog(p, leave, leave + 1.2))) });
      ctx.names.forEach((n, i) => n.set({ p: outSoft(prog(p, T.named + i, T.named + 1.2 + i)) * (1 - inCubic(prog(p, T.slide[0] - 0.6, T.slide[0] + 0.4))) }));
    } else {
      const [x, y] = ctx.five5, u = prog(p, T.n[4] - 0.15, T.n[4] + 0.85) * (1 - away);
      ctx.num5.set({ x: x - 28, y, p: outBack(u) });
      ctx.tick5.set(x, y, x + 10, y, 0, outSoft(u));
    }

    // ---- the mark, as the app draws it when it opens, around the point -------------------------------------------------------------------------------------------------------
    const ms = 1000 * ctx.PULSE * (p - T.home) * T.speed + 760;
    ctx.mark.at(clamp(ms, 0, 1e6));
    ctx.mark.el.style.visibility = ms > 0 ? 'visible' : 'hidden';

    for (const s of ctx.w) s.update(p);
    const k = 1 - prog(p, T.home + 1.8, T.home + 3); // the mark's own dot has taken its place, just as big, under it
    ctx.point.set({ ...w, k: w.k * k });
    ctx.pt = k > 0 ? { ...w, k: w.k * k } : null;
  },
};

export default scene;
