// Act 8, "done": the second lift. The finished paper is counted once more, and this time every number is ink; the gap that was
// measured is gone: beside the five stands the word for it, equilibrium. Both sheets lie side by side and the point is the statement's full stop. Then it goes to
// where two lines cross, and the app draws its own mark around it. The name, the line, the facts, where to get it.
// Hero: the paper runs past the count, page one, then page two; then page two slips under page one and the paper's answer key (the app's
// Marking scheme view) rises beside it. Reels has no room to run the paper beside its words: the lift is a step back from the finished page, as the
// film began, to the two files side by side; page two looks out from under page one, and five is counted there.
import { SET, fileNames, keySheet } from './_set.js';

const scene = {
  setup(ctx) {
    const { lib, cut } = ctx;
    const S = SET[cut];
    const { piece, rect, whole, inkLayer, dot, count, tag, SHADOW } = lib;
    const hero = ctx.hero = cut === 'hero';
    const closed = ctx.beat('closed'), mark = ctx.beat('mark');
    const T = ctx.T = ctx.pick(
      { n: [1.6, 3, 4.4, 5.8, 8.2], hop: 1.3, run: [3.6, 8.4], spread: [15.4, 18], stop: 18.6, named: 21.4, closed, slide: [29.4, 32.6], home: mark, speed: 1 },
      { n: [1.6, 2.2, 2.8, 3.4, closed], hop: 0.6, back: [0, 2.6], run: [0, 0], spread: [0, 0], stop: 6.8, closed, slide: [8.2, 9.8], home: mark, speed: 2, named: 2 },
    );

    // ---- the two sheets ------------------------------------------------------------------------------------------------------------------------------------------
    const page = (id, z) => { const s = whole(id); return piece(ctx, id, { view: { x: s.x + 1, y: s.y + 2, w: 762, h: 1077 }, shadow: SHADOW.paper, z, radius: 1 }); };
    ctx.one = page('sheet-5-p1', 3);
    ctx.two = page('sheet-5-p2', 2);
    ctx.col = { x: 862, y: 56, k: 1.3, gap: 26 }; // hero: one above the other, as the app shows them
    ctx.side = S.pair;
    ctx.key = keySheet(ctx, 4);
    ctx.names = fileNames(ctx);
    if (hero) {
      const at = ctx.beat('key');
      Object.assign(T, { tuck: [at - 3.6, at - 1], key: [at - 3.2, at] });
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
    ctx.count = count(ctx, L, { first: 1, last: 5, z: 14, size: ctx.pick(46, 40), off: ctx.pick(40, 28), tick: ctx.pick(18, 10) });
    if (hero) {
      ctx.even = tag(ctx, 'Equilibrium', { size: 46, align: 'right', zh: '均衡', z: 14 });
    }

    // ---- the end card -----------------------------------------------------------------------------------------------------------------------------------------------
    const size = ctx.pick(420, 250), M = ctx.pick({ x: 322, y: 330 }, { x: 415, y: 364 });
    ctx.mark = lib.mark(ctx.el, { ...M, size });
    ctx.mark.el.style.zIndex = '10';
    const home = [M.x + size / 2, M.y + size / 2], Z = lib.SIZES[cut];
    const base = { ...ctx.pick({ align: 'left', x: 868 }, { align: 'center', x: 540 }), w: ctx.pick(960, 900) };
    const small = { ...base, size: ctx.pick(Z.small, 42), zhSize: ctx.pick(Z.smallZh, 41), gap: ctx.pick(12, 8), face: 'sans', tracking: -0.005, stagger: 0.08, lh: 1.25 };
    ctx.w = [
      ctx.words('done', { ...S.words.L }),
      ctx.words('name', { ...base, y: ctx.pick(110, 642), size: ctx.pick(Z.name, 120), zhSize: ctx.pick(Z.nameZh, 54), gap: ctx.pick(10, 2), zhColor: lib.C.ink }),
      ctx.words('line', { ...base, y: ctx.pick(400, 902), size: ctx.pick(64, 62), zhSize: ctx.pick(44, 46), gap: ctx.pick(12, 8) }),
      ctx.words('facts', { ...small, y: ctx.pick(610, 1080), color: lib.C.inkMuted }),
      ctx.words('get', { ...small, y: ctx.pick(874, 1334), zhColor: lib.C.ink }),
    ];

    ctx.point = dot(inkLayer(ctx, { z: 30 }), { r: ctx.pick(15, 16) });
    const stop = ctx.w[0].endAt();
    ctx.way = lib.way([
      { t: 0, at: () => [ctx.ax, ctx.top(ctx.yOf(1))], rest: true },
      ...T.n.map((t, i) => ({ t, dur: i === 4 ? t - T.n[3] : T.hop, at: () => [ctx.ax, ctx.yOf(i + 1)], ...(i === 4 ? { ring: true, after: closed - t } : {}) })),
      { t: T.stop, dur: ctx.pick(3, 2.4), x: stop.x + ctx.pick(15, 14), y: stop.y - 9, k: ctx.pick(0.62, 0.58), bend: ctx.pick(140, 90) },
      { t: T.home, dur: ctx.pick(3.4, 2), x: home[0], y: home[1], k: ((30 / 512) * size) / ctx.pick(15, 16), bend: ctx.pick(-160, 100), ring: true },
    ], { pulse: 1 });
  },

  update(ctx, p) {
    const { lib, T, col, hero } = ctx;
    const { prog, inOutSoft, outSoft, outBack, inCubic, between, clamp } = lib;

    // ---- the paper: past the count (hero), side by side, then gone ---------------------------------------------------------------------------------------------------
    const run = inOutSoft(prog(p, ...T.run)) * ctx.down, spread = hero ? inOutSoft(prog(p, ...T.spread)) : 1;
    const A = ctx.side, back = hero ? 1 : outSoft(prog(p, ...T.back)), near = { x: 90, y: 560, k: 1.18 };
    const one = hero ? between({ x: col.x, y: col.y - run, k: col.k }, A.one, spread) : between(near, A.one, back);
    const two = hero ? between({ x: col.x, y: col.y + (1077 + col.gap) * col.k - run, k: col.k }, A.two, spread) : A.two;
    ctx.yOf = hero ? (n) => col.y + (n < 5 ? ctx.ys[n - 1] : 1077 + col.gap + ctx.five) * col.k - run : (n) => one.y + (n < 5 ? ctx.ys[n - 1] : 1077) * one.k + (n < 5 ? 0 : A.under[1] / 2); // Reels: five is on the page under it
    if (!hero) ctx.ax = one.x - 22;
    // hero: page two slips under page one, and the answer key comes up into its place
    const tuck = hero ? inOutSoft(prog(p, ...T.tuck)) : 1, under = hero ? { x: A.one.x + A.under[0], y: A.one.y + A.under[1], k: A.one.k } : { x: one.x + A.under[0], y: one.y + A.under[1], k: one.k };
    const low = ctx.H - ctx.side.one.y + 60;
    ctx.one.pose({ ...one, y: one.y + low * inCubic(prog(p, ...T.slide)) });
    const late = low * inCubic(prog(p, T.slide[0] + 0.3, T.slide[1] + 0.3)), sheet2 = between(two, under, tuck);
    ctx.two.pose({ ...sheet2, y: sheet2.y + late });
    const on = p < T.slide[1] + 0.3 ? 'visible' : 'hidden';
    ctx.one.el.style.visibility = on;
    ctx.two.el.style.visibility = on;
    const keyPiece = ctx.key.piece;
    keyPiece.pose({ ...ctx.side.two, x: A.two.x + 640 * (1 - back), k: ctx.key.k(ctx.side.two.k), y: ctx.side.two.y + (hero ? low * (1 - outSoft(prog(p, ...T.key))) : 0) + late });
    keyPiece.el.style.visibility = !hero || p >= T.key[0] ? on : 'hidden';
    ctx.names.forEach((n, i) => n.set({ p: outSoft(prog(p, T.named + i, T.named + 1.2 + i)) * (1 - inCubic(prog(p, T.slide[0] - 0.6, T.slide[0] + 0.4))) }));

    // ---- one to five, all ink ------------------------------------------------------------------------------------------------------------------------------------------
    const w = ctx.way(p), leave = hero ? T.spread[0] - 0.8 : T.stop - 1.6, away = inOutSoft(prog(p, leave, leave + (hero ? 1.8 : 1.4))), last = 5, head = ctx.top(ctx.yOf(1));
    ctx.count.set({
      x: ctx.ax, top: head, bottom: p < T.n[last - 1] ? Math.max(head, w.y) : ctx.yOf(last), right: ctx.ax, y: ctx.yOf, line: [away, 1],
      up: (k) => prog(p, T.n[k - 1] - 0.15, T.n[k - 1] + 0.85) * (1 - away), have: () => 1, dots: () => 0,
    });
    if (hero) {
      ctx.even.set({ x: ctx.ax - 92, y: ctx.yOf(5), p: outBack(prog(p, T.closed, T.closed + 1.1)) * (1 - inCubic(prog(p, leave, leave + 1.2))) });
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
