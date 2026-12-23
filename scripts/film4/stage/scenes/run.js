// Act 3, "run". Send: the plan unfolds from the button. Go: the plan folds into the point, two lines cross there and taper into ✦ round it,
// and ✦ works, a quarter turn a beat, while the chat's own steps (plans, writes, checks) come up beside it. Then everything is drawn into ✦:
// the lift is next. The real run took longer, and a small line says so.
import { SET, pressSpot, starSpot } from './_set.js';

const scene = {
  setup(ctx) {
    const { lib, cut } = ctx;
    const S = SET[cut];
    const { piece, board, rect, info, pad, SHADOW, inkLayer, dot, tag, C } = lib;
    const B = [1, 2, 3].map((n) => ctx.beat(`step${n}`));
    ctx.B = B;
    const T = ctx.T = { fall: [0.3, 2.3], unfold: [0.7, 3.5], go: ctx.presses[1], fold: [ctx.presses[1] + 0.3, ctx.presses[1] + 1.9], cross: [ctx.presses[1] + 1.4, ctx.presses[1] + 2.4], taper: [ctx.presses[1] + 2.4, ctx.presses[1] + 3.6], rise: [ctx.presses[1] + 0.7, ctx.presses[1] + 2.6], gather: [ctx.pulses - 2.1, ctx.pulses - 0.2] };

    // ---- the chat box as act `ask` left it, and the plan it opens -------------------------------------------------------------------
    const box2 = rect('say-chip', 'box'), kb = S.box.k;
    ctx.box = piece(ctx, 'say-chip', { view: pad(box2, 3.5), radius: 19, shadow: SHADOW.card, z: 9 });
    ctx.boxAt = { x: S.box.x - 3.5 * kb, y: S.box.y - 3.5 * kb, k: kb };
    const chip = rect('say-chip', 'chip');
    ctx.chip = piece(ctx, 'say-chip', { view: chip, radius: 7, z: 12 });
    ctx.chipAt = { x: S.box.x + (chip.x - box2.x) * kb, y: S.box.y + (chip.y - box2.y) * kb, k: kb };
    const send = rect('say-chip', 'send');
    ctx.send = [S.box.x + (send.x + send.w * 0.84 - box2.x) * kb, S.box.y + (send.y + send.h * 0.8 - box2.y) * kb];

    const st = info('plan');
    const plan = { x: st.x + 3, y: st.y + 25, w: 367, h: 147.6 }; // the card itself, without the line above it
    ctx.plan = piece(ctx, 'plan', { view: plan, radius: 12, shadow: SHADOW.card, z: 8, read: 'plan' });
    ctx.planAt = ctx.pick({ x: (1920 - 367 * 3.2) / 2, y: 356, k: 3.2 }, { x: 72, y: 640, k: 936 / 367 });
    const go = rect('plan', 'go');
    const g = { x: ctx.planAt.x + (go.x - plan.x) * ctx.planAt.k, y: ctx.planAt.y + (go.y - plan.y) * ctx.planAt.k, w: go.w * ctx.planAt.k, h: go.h * ctx.planAt.k };
    ctx.goAt = pressSpot(g, 0.95, 0.84);

    // ---- the steps: the chat's own rows, one a beat --------------------------------------------------------------------------------------
    const k = ctx.pick(2.8, 2.37), P = 14;
    const rows = (id) => info(id).rects.rows;
    const done = rows('steps-done');
    const card = ctx.card = lib.h('div', { 'data-read': 'steps', style: { position: 'absolute', left: '0', top: '0', width: `${367 + 2 * P}px`, height: `${done[3].y + done[3].h - done[1].y + 2 * P}px`, background: C.panel, borderRadius: '14px', boxShadow: SHADOW.card, transformOrigin: '0 0', zIndex: '7' } }, ctx.el);
    ctx.cardAt = ctx.pick({ x: 646, y: 356, k }, { x: 72, y: 640, k });
    const y = (i) => P + done[i].y - done[1].y; // the first row ("Read …") is left out: three are enough to read in this time
    const row = (id, i, h) => { const r = rows(id)[i]; const b = board(ctx, id, { parent: card }); return b.riser({ x: r.x, y: r.y, w: r.w, h: h ?? r.h }, { at: { x: P, y: y(i) } }); };
    ctx.rows = [row('steps-3', 1), row('steps-3', 2), row('steps-done', 3)];
    ctx.doing = [row('steps-1', 1, 19.5), row('steps-2', 2), row('steps-3', 3)];
    // the ring that turns while a step runs: the app's own, turned about its middle
    ctx.spin = [['steps-1', 1], ['steps-2', 2], ['steps-3', 3]].map((q, i) => {
      const r = rows(q[0])[q[1]], v = { x: r.x, y: r.y + 3.5, w: 12.5, h: 12.5 };
      const m = ctx.doing[i].piece.el;
      lib.h('div', { style: { position: 'absolute', left: '0', top: '2px', width: '14px', height: '15px', background: C.panel } }, m);
      const s = piece(ctx, q[0], { view: v, parent: m }).pose({ x: 0, y: 3.5, k: 1 });
      s.img.style.transformOrigin = `${v.x - info(q[0]).x + 5.4}px ${v.y - info(q[0]).y + 6.2}px`;
      return s;
    });

    const L = inkLayer(ctx, { z: 10 });
    ctx.spot = starSpot(cut);
    ctx.workAt = ctx.pick(ctx.spot, { x: 540, y: 1236 }); // Reels: under the steps, where there is room for it
    ctx.cross = lib.crossToStar(L, { w: 9 });
    ctx.point = dot(L, { r: ctx.pick(15, 16) });
    ctx.cut1 = tag(ctx, 'Shortened', { ...ctx.pick({ x: 1822, y: 990 }, { x: 72, y: 1420 }), size: ctx.pick(42, 40), align: ctx.pick('right', 'left'), color: C.inkMuted, zh: '片段經剪輯', z: 7 });
    ctx.words1 = ctx.words('check', { ...S.words.T, w: ctx.pick(1680, 936) });
    ctx.way = lib.way([
      { t: 0, x: ctx.send[0], y: ctx.send[1], press: true, rest: true },
      { t: T.go, dur: 2.4, x: ctx.goAt[0], y: ctx.goAt[1], bend: ctx.pick(-80, -60), press: true },
      { t: T.cross[0] + 0.1, dur: 1.5, x: ctx.workAt.x, y: ctx.workAt.y, bend: ctx.pick(40, 50) },
    ], { pulse: 1 });
  },

  update(ctx, p) {
    const { lib, T, B } = ctx;
    const { prog, lerp, inOutSoft, outSoft, inCubic, between, clamp } = lib;
    const w = ctx.way(p);

    const fall = inCubic(prog(p, ...T.fall));
    ctx.box.pose({ ...ctx.boxAt, y: ctx.boxAt.y + fall * 1200 });
    ctx.chip.pose({ ...ctx.chipAt, y: ctx.chipAt.y + fall * 1200 });
    for (const o of [ctx.box, ctx.chip]) o.el.style.visibility = fall < 1 ? 'visible' : 'hidden';

    // ---- the plan: out of Send, into the point -----------------------------------------------------------------------------------------------
    const un = outSoft(prog(p, ...T.unfold)), fold = inCubic(prog(p, ...T.fold));
    let pl = between({ x: ctx.send[0], y: ctx.send[1], k: 0.06 }, ctx.planAt, un);
    if (fold > 0) pl = between(ctx.planAt, { x: w.x, y: w.y, k: 0.03 }, fold);
    ctx.plan.pose(pl);
    ctx.plan.el.style.visibility = p >= T.unfold[0] && fold < 1 ? 'visible' : 'hidden';

    // ---- ✦ at work: a quarter turn a beat, and a last fast one into the lift ----------------------------------------------------------------------
    const go = inOutSoft(prog(p, ...T.gather)), s = { x: lerp(ctx.workAt.x, ctx.spot.x, go), y: lerp(ctx.workAt.y, ctx.spot.y, go) }, R = 150, t0 = T.taper[1], N = Math.floor((T.gather[0] - t0) / 2 + 1e-6);
    const u = Math.max(0, (p - t0) / 2), n = Math.min(N, Math.floor(u));
    let rot = 90 * (n < N ? n + inOutSoft(clamp((u - n) / 0.75)) : N);
    const gather = inCubic(prog(p, ...T.gather));
    rot += 180 * inCubic(prog(p, T.gather[0], ctx.pulses));
    ctx.cross.set(p, { x: s.x, y: s.y, arm: 112, R, cross: T.cross, taper: T.taper, rot, k: lerp(1, ctx.pick(150, 92) * 1.42 / R, inCubic(prog(p, T.gather[0], ctx.pulses))) });

    // ---- the four steps ---------------------------------------------------------------------------------------------------------------------------
    const rise = outSoft(prog(p, ...T.rise));
    let c = { ...ctx.cardAt, y: ctx.cardAt.y + (1 - rise) * 1100 };
    if (gather > 0) c = between(ctx.cardAt, { x: s.x, y: s.y, k: 0.02 }, gather);
    ctx.card.style.transform = `translate(${lib.f(c.x, 2)}px, ${lib.f(c.y, 2)}px) scale(${lib.f(c.k, 5)})`;
    ctx.card.style.visibility = p >= T.rise[0] && gather < 1 ? 'visible' : 'hidden';
    const seen = p >= T.rise[0] && gather < 1;
    ctx.rows.forEach((r, i) => r.set(seen ? outSoft(prog(p, B[i] - 0.8, B[i] + 0.8)) : 0));
    ctx.doing.forEach((r, i) => {
      const from = i ? B[i - 1] : T.rise[0] + 0.6;
      const come = outSoft(prog(p, from + 0.3, from + 1.1)), leave = outSoft(prog(p, B[i] - 0.8, B[i] + 0.4));
      r.set(seen ? come + leave : 0);
      ctx.spin[i].img.style.transform = `rotate(${lib.f((p - from) * 105, 2)}deg)`;
    });

    ctx.words1.update(p);
    ctx.cut1.set({ p: p >= T.rise[1] ? outSoft(prog(p, T.rise[1], T.rise[1] + 1.2)) * (1 - inCubic(prog(p, T.gather[0] - 0.4, T.gather[0] + 0.6))) : 0 });
    const k = lerp(1, 0.72, prog(p, ...T.taper)) * (1 - prog(p, T.gather[0] + 0.6, T.gather[1])); // the point stays in the middle of ✦: this ✦ is the film's own
    ctx.point.set({ ...w, ...(p > T.taper[0] ? s : {}), k: w.k * k, rim: p > T.cross[0] && p < T.gather[1] ? 1 : 0 });
    ctx.pt = k > 0 ? { ...w, k: w.k * k } : null;
  },
};

export default scene;
