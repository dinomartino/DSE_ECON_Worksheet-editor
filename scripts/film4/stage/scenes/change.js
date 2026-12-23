// Act 5, "change". "make Q4 harder" is typed. The figures leave the table and become points on two curves; demand shifts right by 20 at
// every price and the point climbs supply to the new equilibrium: that is what the harder question asks. Then the app's own card shows
// exactly that, old words struck and new words in, and Accept puts it on the page.
import { SET, paperY, handCount, handLong, slipBox, slipClip } from './_set.js';

const ASK = 'make Q4 harder';
// The question's own table: price, quantity demanded, quantity supplied.
const P = [24, 22, 20, 18, 16, 14, 12], QD = [40, 50, 60, 70, 80, 90, 100], QS = [100, 90, 80, 70, 60, 50, 40], SHIFT = 20;
const LIFT = { hero: -41, reels: 0 }; // px: the page moves up this much to leave the chat box its room; the Reels go close up to question 4 instead, on a slip of the page
const GROUND = '#FDFBF7'; // the card's own ground (sampled from the picture)

const scene = {
  setup(ctx) {
    const { lib, cut } = ctx;
    const S = SET[cut];
    const { board, stack, piece, rect, info, whole, pad, h, inkLayer, stroke, dotted, measure, dot, plot, count, tag, s: svgEl, SHADOW, C } = lib;
    const hero = ctx.hero = cut === 'hero';
    const send = ctx.presses[0], acc = ctx.presses[1], only = ctx.beat('only');
    const T = ctx.T = {
      gone: [0, 1.5], rise: [0, 2], type: [1.8, send - 0.8], fall: [send + 0.2, send + 1.9],
      fly: [send + 0.7, ctx.beat('points')], lines: [ctx.beat('points') - 1.4, ctx.beat('points') + 0.4], shift: [ctx.beat('shift') - 1, ctx.beat('shift') + 1.4],
      gather: [only - ctx.pick(2.6, 2), only - 0.3], card: [only - 0.4, only + 1.8], ins: only + ctx.pick(1.5, 1.2),
      scroll: [acc - 3.6, acc - 1.4], near: [0, 2.4], fold: [acc + 0.3, acc + 2],
    };

    // ---- the page -----------------------------------------------------------------------------------------------------------------------------
    ctx.sheet = h('div', { style: { position: 'absolute', left: '0', top: '0', background: C.paper, boxShadow: SHADOW.paper, zIndex: '1' } }, ctx.el);
    const A = ctx.at = hero ? S.judge : S.slip;
    ctx.before = board(ctx, 'page-in', { z: 2 });
    ctx.beforeAll = ctx.before.part(whole('page-in'));
    ctx.after = board(ctx, 'page-harder', { z: 2 });
    ctx.afterAll = ctx.after.part(whole('page-harder'));

    // ---- the chat box ----------------------------------------------------------------------------------------------------------------------------
    const n = ASK.length, ids = Array.from({ length: n + 1 }, (_, i) => `harder-${String(i).padStart(2, '0')}`), box = rect(ids[n], 'box'), kb = S.ask.k;
    ctx.box = stack(ctx, ids, { view: pad(box, 3.5), same: ids[n], radius: 19, shadow: SHADOW.card, z: 9 });
    ctx.boxAt = { x: S.ask.x - 3.5 * kb, y: S.ask.y - 3.5 * kb, k: kb };
    ctx.keys = lib.keyTimes(ASK);
    const put = (x, y) => [ctx.boxAt.x + (x - box.x + 3.5) * kb, ctx.boxAt.y + (y - box.y + 3.5) * kb];
    const sd = rect(ids[n], 'send'), inp = rect(ids[n], 'input');
    const sendAt = put(sd.x + sd.w * 0.84, sd.y + sd.h * 0.8), typeAt = put(inp.x + 200, inp.y + 8);

    // ---- the diagram the figures make ------------------------------------------------------------------------------------------------------------------
    const L = inkLayer(ctx, { z: 6 }), top = inkLayer(ctx, { z: 30 });
    const g = ctx.pick({ x: 158, y: 600, w: 500, h: 384 }, { x: 190, y: 1206, w: 690, h: 226 });
    ctx.g = plot(L, { ...g, q: [30, 130], p: [10, 26], weight: 5 });
    const X = ctx.g.X, Y = ctx.g.Y;
    ctx.axes = [stroke(L, { w: 5 }), stroke(L, { w: 5 })];
    ctx.ghost = dotted(L, { r: 2.6, gap: 13, color: C.inkSubtle });
    ctx.sup = stroke(L, { w: 6 });
    ctx.dem = stroke(L, { w: 6 });
    ctx.arrow = measure(L, { w: 4, head: 13, color: C.markBlue });
    // a dot leaves each figure for its place in the diagram
    const cells = rect('page-in', 'cells'), page = whole('page-in');
    const mid = (c) => [A.x + (c.x + c.w / 2 - page.x) * A.k, A.y + (c.y + c.h / 2 - page.y) * A.k + LIFT[cut]];
    ctx.dots = P.flatMap((pr, i) => [[QD[i], cells[8 + i + 1], 0], [QS[i], cells[16 + i + 1], 1]].map(([q, c, row]) => ({ i, row, from: mid(c), to: [X(q), Y(pr)], el: svgEl('circle', { r: 7, fill: C.ink }, L) })));
    const tg = (t, o) => tag(ctx, t, { size: ctx.pick(42, 38), z: 7, ...o });
    ctx.tags = { P: tg('P', { style: 'italic' }), Q: tg('Q', { style: 'italic' }), D: tg('D'), S: tg('S'), plus: tg('+20', { size: 40, color: C.markBlue }), drawn: tg('Illustration', { size: 40, align: 'right', color: C.inkSubtle, zh: '示意圖' }) };

    // ---- the app's change card: longer than the frame, so it runs through a window, as it does in the app's own panel --------------------------------------
    const cs = whole('change'), view = pad(cs, -3), kc = ctx.pick(2.62, 2.4);
    const V = ctx.V = { ...ctx.pick({ x: 872, y: 48, h: 984 }, { x: 72, y: 596, h: 864 }), w: view.w * kc, k: kc };
    ctx.win = h('div', { style: { position: 'absolute', left: '0', top: '0', width: `${V.w}px`, height: `${V.h}px`, transformOrigin: '0 0', borderRadius: '26px', overflow: 'hidden', background: GROUND, boxShadow: SHADOW.card, zIndex: '12' } }, ctx.el);
    ctx.card = piece(ctx, 'change', { view, radius: 11, parent: ctx.win });
    const ac = rect('change', 'accept');
    ctx.down = view.h * kc - V.h; // how far it runs, so that Accept is in view
    const acceptAt = [V.x + (ac.x + ac.w * 0.95 - view.x) * kc, V.y + (ac.y + ac.h * 0.86 - view.y) * kc - ctx.down];
    h('div', { 'data-read': 'the changes', style: { position: 'absolute', left: `${17 * kc}px`, top: '28px', width: `${(view.w - 34) * kc}px`, height: `${V.h - 56}px` } }, ctx.win);
    // each new passage is written in, in reading order: a lid of the card's own ground slides off it
    ctx.lids = info('change').rects.ins.filter((r) => r.y < cs.y + 402).map((r) => {
      const m = h('div', { style: { position: 'absolute', overflow: 'hidden', left: `${r.x - view.x - 1}px`, top: `${r.y - view.y - 3.4}px`, width: `${r.w + 2}px`, height: `${r.h + 6.8}px` } }, ctx.card.mask);
      return h('div', { style: { position: 'absolute', inset: '0', background: GROUND } }, m);
    });

    ctx.count = count(ctx, L, { first: hero ? 3 : 1, last: 5, z: 7, ...ctx.pick({}, { size: 42, off: 32, tick: 14 }) });
    ctx.point = dot(top, { r: ctx.pick(15, 16) });
    ctx.w1 = ctx.words('harder', { ...S.words.L, w: ctx.pick(560, 936) });
    ctx.w2 = ctx.words('only', { ...S.words.L, w: ctx.pick(560, 936) });

    const start = handCount(cut); // it begins where act 4 left it
    ctx.from = ctx.pick([850, 420], [944, 900]); // the card opens out of the point
    ctx.way = lib.way([
      { t: 0, x: start[0], y: start[1], rest: true },
      { t: T.type[0] + 0.5, dur: 2, x: typeAt[0], y: typeAt[1], bend: ctx.pick(-60, 60) },
      { t: send, dur: 1.3, x: sendAt[0], y: sendAt[1], bend: 40, press: true },
      { t: T.lines[1], dur: 2.2, x: X(70), y: Y(18), bend: ctx.pick(-120, 80), ring: true },
      { t: T.shift[1], dur: T.shift[1] - T.shift[0], x: X(80), y: Y(20), ring: true },
      { t: only - 0.4, dur: 1.6, x: ctx.from[0], y: ctx.from[1], bend: ctx.pick(60, 0) },
      { t: acc, dur: 2.2, x: acceptAt[0], y: acceptAt[1], bend: ctx.pick(60, -60), press: true },
      { t: ctx.pulses - 0.4, dur: 2.2, x: handLong(cut)[0], y: handLong(cut)[1], bend: ctx.pick(-90, -40) },
    ], { pulse: 1 });
  },

  update(ctx, p) {
    const { lib, T, hero, at: A } = ctx;
    const { prog, lerp, inOutSoft, outSoft, outBack, inCubic, between, clamp, f } = lib;
    const G = ctx.g, X = G.X, Y = G.Y;

    // ---- the page: a little higher while the box is there -------------------------------------------------------------------------------------------
    const J = SET[ctx.cut].judge, near = hero ? 0 : inOutSoft(prog(p, ...T.near));
    const pose = hero ? { ...A, y: A.y + LIFT.hero * (inOutSoft(prog(p, 0, 2)) - inOutSoft(prog(p, T.fold[0], T.fold[1] + 0.8))) } : between(J, A, near);
    ctx.before.pose(pose);
    ctx.after.pose(pose);
    const changed = p >= T.fold[0];
    ctx.beforeAll.el.style.visibility = changed ? 'hidden' : 'visible';
    ctx.afterAll.el.style.visibility = changed ? 'visible' : 'hidden';
    const from = hero ? pose : J, page = { l: from.x, t: from.y, r: from.x + 793.7 * from.k, b: from.y + 1122.5 * from.k };
    const sh = hero ? page : slipBox(page, A, near, lerp);
    if (!hero) for (const q of [ctx.beforeAll, ctx.afterAll]) q.clip(slipClip(sh, pose, near));
    Object.assign(ctx.sheet.style, { left: `${f(sh.l, 2)}px`, top: `${f(sh.t, 2)}px`, width: `${f(sh.r - sh.l, 2)}px`, height: `${f(sh.b - sh.t, 2)}px` });

    // ---- typed, sent ---------------------------------------------------------------------------------------------------------------------------------
    const fall = inCubic(prog(p, ...T.fall));
    ctx.box.pose({ ...ctx.boxAt, y: ctx.boxAt.y + (1 - outSoft(prog(p, ...T.rise))) * (ctx.H - ctx.boxAt.y + 20) + fall * (ctx.H - ctx.boxAt.y + 20) });
    ctx.box.el.style.visibility = fall < 1 ? 'visible' : 'hidden';
    ctx.box.at(lib.typedAt(ctx.keys, prog(p, ...T.type)));

    // ---- the figures become points, the points become curves, demand moves; then all of it leaves into the point --------------------------------------
    const w = ctx.way(p), gone = inCubic(prog(p, ...T.gather));
    const into = (x, y) => [lerp(x, w.x, gone), lerp(y, w.y, gone)];
    const ink = (el, x1, y1, x2, y2, b) => el.set(...into(x1, y1), ...into(x2, y2), 0, gone < 1 ? b : 0);
    const each = 0.24, fly = T.fly[1] - T.fly[0] - 6 * each - 0.12;
    for (const d of ctx.dots) {
      const t0 = T.fly[0] + d.i * each + d.row * 0.12, q = inOutSoft(prog(p, t0, t0 + fly)), bow = Math.sin(Math.PI * q) * ctx.pick(46, 60);
      const melt = prog(p, T.lines[1] - 0.2, T.lines[1] + 0.8); // the line has taken it in
      d.el.setAttribute('cx', f(lerp(d.from[0], d.to[0], q), 2));
      d.el.setAttribute('cy', f(lerp(d.from[1], d.to[1], q) - bow, 2));
      d.el.setAttribute('r', f(Math.max(0, 7 * outBack(prog(p, t0 - 0.5, t0 + 0.3)) * (1 - melt)), 2));
      d.el.style.visibility = p > t0 - 0.5 && melt < 1 ? 'visible' : 'hidden';
    }
    G.axes(0);
    const ax = prog(p, T.fly[0] - 0.2, T.fly[0] + 2.4);
    ink(ctx.axes[0], G.x, G.y + G.h, G.x, G.y, outSoft(clamp(ax / 0.6)));
    ink(ctx.axes[1], G.x, G.y + G.h, G.x + G.w, G.y + G.h, outSoft(clamp((ax - 0.4) / 0.6)));
    const draw = inOutSoft(prog(p, ...T.lines)), e = inOutSoft(prog(p, ...T.shift)), add = SHIFT * e;
    ink(ctx.sup, X(37), Y(11.4), X(103), Y(24.6), draw);
    ink(ctx.dem, X(37 + add), Y(24.6), X(103 + add), Y(11.4), draw);
    ctx.ghost.set(X(37), Y(24.6), X(103), Y(11.4), e > 0.02 ? 1 - prog(p, T.gather[0] - 0.4, T.gather[0] + 0.8) : 0);
    const yA = Y(24.6), xA = X(37), wide = (X(SHIFT) - X(0)) * e; // from the old curve's top to the new one's: exactly the shift
    ctx.arrow.set(xA + 14, yA, xA + wide - 14, yA, outSoft(prog(p, T.shift[0] + 0.7, T.shift[1])) * (1 - prog(p, T.gather[0] - 0.4, T.gather[0] + 0.4)));
    const tg = ctx.tags, on = (at) => outBack(prog(p, at, at + 1)) * (1 - inCubic(prog(p, T.gather[0] - 0.5, T.gather[0] + 0.5)));
    tg.P.set({ x: G.x, y: G.y - 32, p: on(T.fly[0] + 1) });
    tg.Q.set({ x: G.x + G.w + 32, y: G.y + G.h, p: on(T.fly[0] + 1.6) });
    tg.drawn.set({ x: ctx.pick(G.x + G.w + 40, 907), y: G.y - 32, p: on(T.lines[1] - 0.8) });
    tg.S.set({ x: X(103) + 28, y: Y(24.6) - 8, p: on(T.lines[1] - 0.4) });
    tg.D.set({ x: X(103 + add) + 28, y: Y(11.4) - 10, p: on(T.lines[1] - 0.2) });
    tg.plus.set({ x: xA + wide / 2, y: yA - 34, p: on(T.shift[1] - 0.9) });

    // ---- only the changes show -------------------------------------------------------------------------------------------------------------------------------
    const open = outSoft(prog(p, ...T.card)), fold = inCubic(prog(p, ...T.fold)), V = ctx.V;
    let c = between({ x: ctx.from[0], y: ctx.from[1], k: 0.01 }, { x: V.x, y: V.y, k: 1 }, open);
    if (fold > 0) c = between({ x: V.x, y: V.y, k: 1 }, { x: w.x, y: w.y, k: 0.005 }, fold);
    ctx.win.style.transform = `translate(${f(c.x, 3)}px, ${f(c.y, 3)}px) scale(${f(c.k, 5)})`;
    ctx.win.style.visibility = p >= T.card[0] && fold < 1 ? 'visible' : 'hidden';
    ctx.card.pose({ x: 0, y: -ctx.down * inOutSoft(prog(p, ...T.scroll)), k: V.k });
    ctx.lids.forEach((l, i) => { const q = inOutSoft(prog(p, T.ins + i * 0.3, T.ins + 0.9 + i * 0.3)); l.style.transform = `translateX(${f(q * 101, 2)}%)`; l.style.visibility = q < 1 ? 'inherit' : 'hidden'; });

    // ---- the count steps back while the change is made, and is there again at the end ----------------------------------------------------------------------
    const off = inOutSoft(prog(p, T.gone[0], T.gone[1] - (hero ? 0 : 0.6))) * (hero ? 1 - inOutSoft(prog(p, T.fold[1] - 1, T.fold[1] + 1.2)) : 1);
    ctx.count.set({
      x: from.x - 34, top: hero ? -10 : from.y + (paperY(1) - 40) * from.k, bottom: from.y + (paperY(5) + 9) * from.k, right: from.x + 722 * from.k, y: (k) => from.y + (paperY(k) + 9) * from.k,
      line: [0, 1 - off], up: (k) => clamp(1 - off * 1.6 + (5 - k) * 0.1 * (off < 1 ? 1 : 0)) * (off < 1 ? 1 : 0), have: (k) => (k < 5 ? 1 : 0), dots: (k) => (k === 5 ? 1 - off : 0),
    });
    ctx.w1.update(p);
    ctx.w2.update(p);
    ctx.point.set(w);
    ctx.pt = w;
  },
};

export default scene;
