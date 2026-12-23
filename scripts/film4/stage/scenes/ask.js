// Act 2, "ask". The chat box is lifted out of the app and the request is typed, key by key; the two things the words name are drawn as
// they are said (a price ceiling, a table). Then the picker opens from the box's own button, scrolls to a real HKDSE question, and
// that question folds up into the chip on the box.
import { SET, WINDOW, pressSpot, gapMark, markDot } from './_set.js';

const SAY = 'A price ceiling question with a table';
const HEAD = '#FDFBF7', FOOT = '#F5F1E9'; // the picker's own grounds (sampled from the picture)

const scene = {
  setup(ctx) {
    const { lib, cut } = ctx;
    const S = SET[cut];
    const { piece, stack, rect, pad, SHADOW, inkLayer, dot, stroke, dotted, measure, plot, tag, C } = lib;
    const hero = cut === 'hero';
    const T = ctx.T = hero
      ? { focus: 1.8, lift: [2.2, 5], drop: [1.7, 4.4], type: [4, 13.2], back: [17.4, 18.9], press: 19, open: [19.2, 22.2], scroll: [22.8, 27], tap: 29, use: 31.5, out: [31.7, 34.5], fall: [31.8, 34.2], fold: [39, 42], boxUp: [38.4, 41], pop: 42, send: 43.9 }
      : { focus: -1, lift: [-1, 0], drop: [-1, 0], type: [1.6, 8.4], back: [12.6, 13.8], press: 14, open: [14.2, 16.4], scroll: [16.6, 19.4], tap: 20, use: 22, out: [22.2, 24.4], fall: [22.2, 24.2], fold: [27.4, 29.9], boxUp: [27, 29], pop: 30, send: 31.9 };

    // ---- the app window, left behind (hero); the panel's own tab row (Reels) ---------------------------------------------------------
    if (hero) {
      ctx.win = piece(ctx, 'app-write', { z: 2 });
      const b = rect('app-write', 'box');
      ctx.hole = lib.h('div', { style: { position: 'absolute', left: `${b.x - 6}px`, top: `${b.y - 6}px`, width: `${b.w + 12}px`, height: `${b.h + 12}px`, background: C.panel, visibility: 'hidden' } }, ctx.win.el);
    } else {
      ctx.tabs = piece(ctx, 'app-write', { view: { x: 880, y: 56, w: 400, h: 39 }, z: 6, radius: 8, shadow: SHADOW.card });
    }

    // ---- the chat box --------------------------------------------------------------------------------------------------------------------
    const ids = Array.from({ length: SAY.length + 1 }, (_, i) => `say-${String(i).padStart(2, '0')}`);
    const last = ids.at(-1);
    const box = rect(last, 'box');
    ctx.box = stack(ctx, ids, { view: pad(box, 3.5), radius: 19, shadow: SHADOW.card, z: 9 });
    ctx.boxAt = { x: S.box.x - 3.5 * S.box.k, y: S.box.y - 3.5 * S.box.k, k: S.box.k };
    const b0 = hero ? rect('app-write', 'box') : null;
    ctx.boxFrom = hero ? { x: (b0.x - 3.5) * WINDOW.k, y: (b0.y - 3.5) * WINDOW.k, k: WINDOW.k } : { ...ctx.boxAt, y: 2000 };
    ctx.keys = lib.keyTimes(SAY);
    const put = (r, at = ctx.boxAt) => ({ x: at.x + (r.x - (box.x - 3.5)) * at.k, y: at.y + (r.y - (box.y - 3.5)) * at.k, w: r.w * at.k, h: r.h * at.k });
    const ref = put(rect(last, 'addRef'));
    ctx.addRef = pressSpot(ref, 0.97, 0.82);
    // where the two words stand in the box
    const meta = lib.info(last).font, input = put(rect(last, 'input'));
    const wide = (str) => lib.textWidth(str, meta.font) * ctx.boxAt.k;
    const x0 = input.x + parseFloat(meta.pad[0]) * ctx.boxAt.k, yText = input.y + parseFloat(meta.pad[1]) * ctx.boxAt.k;
    const word = (before, w) => ({ x: x0 + wide(before) + wide(w) / 2, top: yText, bottom: yText + parseFloat(meta.lineHeight) * ctx.boxAt.k });
    ctx.wCeil = word('A ', 'price ceiling');
    ctx.wTable = word('A price ceiling question with a ', 'table');
    ctx.tCeil = T.type[0] + (T.type[1] - T.type[0]) * ctx.keys['A price ceiling'.length - 1];
    ctx.tTable = T.type[1];

    // ---- what the words name, drawn ----------------------------------------------------------------------------------------------------------
    const L = inkLayer(ctx, { z: 8 });
    const over = inkLayer(ctx, { z: 30 });
    const g1 = ctx.pick({ x: 1130, y: 150, w: 300, h: 262 }, { x: 150, y: 1120, w: 300, h: 262 });
    const g2 = ctx.pick({ x: 1540, y: 176, w: 270, h: 210 }, { x: 580, y: 1150, w: 290, h: 210 });
    ctx.g1 = g1; ctx.g2 = g2;
    ctx.lead = [dotted(L, { r: 3, gap: 14, color: C.inkSubtle }), dotted(L, { r: 3, gap: 14, color: C.inkSubtle })];
    ctx.plot = plot(L, { ...g1, weight: 5 });
    ctx.dem = stroke(L, { w: 6 });
    ctx.sup = stroke(L, { w: 6 });
    ctx.ceil = stroke(L, { w: 6, color: C.markBlue });
    ctx.gapArrow = measure(L, { w: 4, head: 13 });
    ctx.cols = Array.from({ length: 5 }, () => stroke(L, { w: 5 }));
    ctx.rows = Array.from({ length: 4 }, () => stroke(L, { w: 5 }));
    ctx.eq = [g1.x + g1.w * 0.5, g1.y + g1.h * 0.44];

    // ---- the picker ------------------------------------------------------------------------------------------------------------------------------
    const dlg = (() => { const s = lib.whole('picker'); return pad(s, -2); })();
    const list = rect('picker', 'view'), card = rect('picker-on', 'card'), use = rect('picker-on', 'use');
    const view = hero ? dlg : { x: list.x, y: dlg.y, w: dlg.x + dlg.w - list.x, h: dlg.h };
    ctx.dlgAt = ctx.pick({ x: 648, y: 122, k: 1.1 }, { x: 58, y: 590, k: 964 / view.w });
    ctx.dlg = lib.h('div', { style: { position: 'absolute', left: '0', top: '0', transformOrigin: '0 0', zIndex: '7' } }, ctx.el);
    ctx.picker = piece(ctx, 'picker', { view, radius: 15, shadow: SHADOW.card, parent: ctx.dlg }).pose({ x: 0, y: 0, k: 1 });
    ctx.list = lib.h('div', { style: { position: 'absolute', overflow: 'hidden', left: `${list.x - view.x}px`, top: `${list.y - view.y}px`, width: `${list.w}px`, height: `${list.h}px`, background: C.desk } }, ctx.dlg);
    ctx.stop = lib.info('list-2').scroll;
    ctx.strip = ['list-0', 'list-1', 'list-2'].map((id) => ({ s: lib.info(id).scroll, p: piece(ctx, id, { parent: ctx.list }) }));
    ctx.pickerOn = piece(ctx, 'picker-on', { view, radius: 15, parent: ctx.dlg }).pose({ x: 0, y: 0, k: 1 });
    if (!hero) for (const [x, y, w, h, c] of [[283, 4, 70, 56, HEAD], [283, 706, 240, 54, FOOT]]) { // the window's left column is off the frame: so are the halves of its words
      lib.h('div', { style: { position: 'absolute', left: `${x + dlg.x - 2 - view.x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, background: c } }, ctx.dlg);
    }
    const inDlg = (r) => [ctx.dlgAt.x + (r.x + r.w / 2 - view.x) * ctx.dlgAt.k, ctx.dlgAt.y + (r.y + r.h / 2 - view.y) * ctx.dlgAt.k];
    ctx.cardAt = [inDlg(card)[0], inDlg({ ...card, h: 40 })[1]];
    ctx.useAt = inDlg({ x: use.x + use.w * 0.9, y: use.y + use.h * 0.78, w: 0, h: 0 });

    // ---- the question, lifted out to be read, then folded into the chip --------------------------------------------------------------------------
    ctx.card = piece(ctx, 'card', { view: pad(lib.whole('card'), -6), radius: 13, shadow: SHADOW.card, z: 11, read: 'past paper question' });
    const cv = ctx.card.view;
    ctx.cardFrom = { x: ctx.dlgAt.x + (card.x - view.x) * ctx.dlgAt.k, y: ctx.dlgAt.y + (card.y - view.y) * ctx.dlgAt.k, k: ctx.dlgAt.k };
    ctx.cardRead = ctx.pick({ x: 1860 - cv.w * 2.06, y: (1080 - cv.h * 2.06) / 2, k: 2.06 }, { x: (1080 - cv.w * 1.8) / 2, y: 610, k: 1.8 });
    const chip = rect('say-chip', 'chip'), box2 = rect('say-chip', 'box');
    ctx.boxChip = piece(ctx, 'say-chip', { view: pad(box2, 3.5), radius: 19, shadow: SHADOW.card, z: 9 });
    ctx.chip = piece(ctx, 'say-chip', { view: chip, radius: 7, z: 12 });
    const kb = S.box.k;
    ctx.chipAt = { x: S.box.x + (chip.x - box2.x) * kb, y: S.box.y + (chip.y - box2.y) * kb, k: kb };
    ctx.box2At = { x: S.box.x - 3.5 * kb, y: S.box.y - 3.5 * kb, k: kb };
    const send2 = rect('say-chip', 'send');
    ctx.send2 = [S.box.x + (send2.x + send2.w * 0.84 - box2.x) * kb, S.box.y + (send2.y + send2.h * 0.8 - box2.y) * kb];

    ctx.point = dot(over, { r: ctx.pick(15, 16) });
    if (!hero) { // the mark goes from the gap to its name, over the app's own tab row
      const m = ctx.m0 = gapMark(cut);
      ctx.mark = lib.mark(ctx.el, m);
      ctx.mark.at(1e6);
      ctx.mark.el.style.transformOrigin = '0 0';
      ctx.mark.el.style.zIndex = '13';
      ctx.m1 = { x: 72, y: 536, size: 76 };
      ctx.markAt = (p) => { const e = lib.inOutSoft(lib.prog(p, 0, 1.8)), q = (k) => lib.lerp(m[k], ctx.m1[k], e); return { x: q('x'), y: q('y') - Math.sin(Math.PI * e) * 40, size: q('size') }; };
      ctx.name = tag(ctx, 'Econ Studio', { size: 46, align: 'left', zh: '經濟備課室', z: 13, x: 168, y: 575 });
    }

    ctx.wSay = ctx.words('say', { ...S.words.T, w: ctx.pick(900, 936) });
    ctx.wPick = ctx.words('pick', { ...S.words.L, w: ctx.pick(500, 936) });

    const textAt = [ctx.boxAt.x + 330 * ctx.boxAt.k * 0.9, input.y + 10];
    ctx.way = lib.way([
      ...(hero ? [
        { t: 0, x: S.point.ask[0], y: S.point.ask[1], rest: true },
        { t: T.focus, dur: 1.8, x: 1560, y: 905, bend: -60, press: true },
        { t: T.lift[1], dur: T.lift[1] - T.lift[0], x: textAt[0], y: textAt[1], ease: lib.inOutSoft },
      ] : [{ t: 0, at: (p) => { const m = ctx.markAt(p); return [m.x + m.size / 2, m.y + m.size / 2]; }, rest: true, k: markDot(ctx.m0.size, 16) }, { t: 2.6, dur: 1.9, x: textAt[0], y: textAt[1] }]),
      { t: ctx.tCeil + 1.7, dur: 1.7, x: ctx.eq[0], y: ctx.eq[1], bend: ctx.pick(60, -60), ring: true },
      { t: T.press, dur: T.press - T.back[0], x: ctx.addRef[0], y: ctx.addRef[1], bend: ctx.pick(90, -60), press: true },
      { t: T.tap, dur: ctx.pick(2.8, 2.4), x: ctx.cardAt[0], y: ctx.cardAt[1], bend: 120, press: true },
      { t: T.use, dur: 1.7, x: ctx.useAt[0], y: ctx.useAt[1], bend: ctx.pick(90, 60), press: true },
      { t: T.out[1] + 0.6, dur: 2.6, x: ctx.cardRead.x - 34, y: ctx.cardRead.y + 30, bend: -60 },
      { t: T.fold[1], dur: T.fold[1] - T.fold[0], x: ctx.chipAt.x + 8 * kb, y: ctx.chipAt.y - 6 * kb, bend: ctx.pick(-90, -60), ring: true },
      { t: T.send, dur: 1.8, x: ctx.send2[0], y: ctx.send2[1], bend: -90, ease: lib.sineInOut },
    ], { pulse: 1 });
  },

  update(ctx, p) {
    const { lib, T } = ctx;
    const { prog, lerp, inOutSoft, outSoft, outBack, inCubic, inOutCubic, between, clamp, outCubic } = lib;
    const hero = ctx.cut === 'hero';

    // ---- the window drops away, the chat box stays in the hand ---------------------------------------------------------------------------------
    if (hero) {
      const away = inCubic(prog(p, ...T.drop));
      ctx.win.pose({ x: 0, y: away * 1130, k: WINDOW.k });
      ctx.win.el.style.visibility = away < 1 ? 'visible' : 'hidden';
      ctx.hole.style.visibility = p >= T.focus && away < 1 ? 'visible' : 'hidden';
    } else {
      const rise = outSoft(prog(p, 0, 2)), off = inCubic(prog(p, T.open[0], T.open[0] + 1.6));
      ctx.tabs.pose({ x: lerp(1180, 60, rise), y: 640 + off * 1500, k: 2.4 });
      const m = ctx.markAt(p), gone = inCubic(prog(p, T.open[0] - 0.6, T.open[0] + 0.6));
      ctx.mark.el.style.transform = `translate(${lib.f(m.x - ctx.m0.x, 2)}px, ${lib.f(m.y - ctx.m0.y, 2)}px) scale(${lib.f((m.size / ctx.m0.size) * (1 - gone), 5)})`;
      ctx.mark.el.style.visibility = gone < 1 ? 'visible' : 'hidden';
      ctx.name.set({ p: outSoft(prog(p, 1.4, 2.8)) * (1 - gone) });
    }
    const lift = inOutSoft(prog(p, ...T.lift));
    const down = inCubic(prog(p, T.open[0], T.open[0] + 1.9));
    let bp = hero ? between(ctx.boxFrom, ctx.boxAt, lift) : { ...ctx.boxAt, y: lerp(ctx.H + 30, ctx.boxAt.y, outSoft(prog(p, 0.1, 2.4))) };
    if (hero && lift < 1) bp = { ...bp, y: bp.y - Math.sin(Math.PI * lift) * 40 };
    ctx.box.pose({ ...bp, y: bp.y + down * 1100 });
    ctx.box.el.style.visibility = p >= (hero ? T.focus : 0) && down < 1 ? 'visible' : 'hidden';
    ctx.box.at(lib.typedAt(ctx.keys, prog(p, ...T.type)));
    ctx.wSay.update(p);

    // ---- a price ceiling, a table ------------------------------------------------------------------------------------------------------------------
    const back = inOutSoft(prog(p, ...T.back));
    const a = ctx.tCeil, g = ctx.g1, G = ctx.g2;
    const side = ctx.pick(-1, 1); // the drawings stand above the box (hero) or below it (Reels)
    const w1 = ctx.wCeil, w2 = ctx.wTable;
    const y1 = side < 0 ? w1.top - 6 : ctx.boxAt.y + 116 * ctx.boxAt.k * 0.94, y2 = side < 0 ? w2.top - 6 : y1;
    const e1 = [g.x + g.w / 2, side < 0 ? g.y + g.h + 26 : g.y - 22], e2 = [G.x + G.w / 2, side < 0 ? G.y + G.h + 26 : G.y - 22];
    const lead = (d, x0, y0, x1, y1b, q, r) => { d.set(lerp(x0, x1, r), lerp(y0, y1b, r), x1, y1b, r > 0 ? 1 : q); if (r >= 1) d.el.style.visibility = 'hidden'; };
    // a dotted line is laid from the word; it is reeled in the same way
    lead(ctx.lead[0], w1.x, y1, e1[0], e1[1], prog(p, a, a + 1.3), back);
    lead(ctx.lead[1], w2.x, y2, e2[0], e2[1], prog(p, ctx.tTable, ctx.tTable + 1.1), back);
    const q = (from, dur) => inOutCubic(prog(p, a + from, a + from + dur)) * (1 - back);
    ctx.plot.axes(q(0.9, 1.3));
    ctx.dem.set(g.x + g.w * 0.12, g.y + g.h * 0.06, g.x + g.w * 0.88, g.y + g.h * 0.82, 0, q(1.4, 1.5));
    ctx.sup.set(g.x + g.w * 0.12, g.y + g.h * 0.82, g.x + g.w * 0.88, g.y + g.h * 0.06, 0, q(1.6, 1.5));
    const yc = lerp(g.y - 10, g.y + g.h * 0.66, outBack(prog(p, a + 3, a + 4.4)));
    ctx.ceil.set(g.x - 2, yc, g.x + g.w * 0.98, yc, 0, outSoft(prog(p, a + 2.7, a + 3.4)) * (1 - back));
    const at = (y) => (y - (g.y + g.h * 0.06)) / (g.h * 0.76); // 0..1 down the demand curve
    const xd = g.x + g.w * (0.12 + 0.76 * at(yc)), xs = g.x + g.w * (0.88 - 0.76 * at(yc));
    ctx.gapArrow.set(xs + 8, yc + 24, xd - 8, yc + 24, outSoft(prog(p, a + 4.6, a + 5.8)) * (1 - back));
    const n = ctx.cols.length, m = ctx.rows.length;
    ctx.rows.forEach((r, i) => { const y = G.y + (G.h * i) / (m - 1); r.set(G.x, y, G.x + G.w, y, 0, inOutCubic(prog(p, ctx.tTable + 0.5 + i * 0.16, ctx.tTable + 1.6 + i * 0.16)) * (1 - back)); });
    ctx.cols.forEach((c, i) => { const x = i === 0 ? G.x : G.x + G.w * (0.34 + (0.66 * (i - 1)) / (n - 2)); c.set(x, G.y, x, G.y + G.h, 0, inOutCubic(prog(p, ctx.tTable + 0.8 + i * 0.16, ctx.tTable + 1.9 + i * 0.16)) * (1 - back)); });

    // ---- the picker opens from the button, scrolls, stops ------------------------------------------------------------------------------------------------
    const open = outSoft(prog(p, ...T.open)), fall = inCubic(prog(p, ...T.fall));
    const D = ctx.dlgAt, [bx, by] = ctx.addRef;
    const k = lerp(0.06, D.k, open);
    ctx.dlg.style.transform = `translate(${lib.f(lerp(bx, D.x, open), 2)}px, ${lib.f(lerp(by, D.y, open) + fall * 1150, 2)}px) scale(${lib.f(k, 5)})`;
    ctx.dlg.style.visibility = p >= T.open[0] && fall < 1 ? 'visible' : 'hidden';
    const span = ctx.stop - ctx.strip[0].s;
    const flick = lib.cubicBezier(0.3, 0.05, 0.12, 1)(prog(p, ...T.scroll));
    const s = ctx.strip[0].s + span * flick;
    ctx.strip.forEach((x) => x.p.pose({ x: 0, y: x.s - s, k: 1 }));
    ctx.pickerOn.el.style.visibility = p >= T.tap && fall < 1 ? 'visible' : 'hidden';

    // ---- the question comes out to be read, then folds into the chip -----------------------------------------------------------------------------------------
    const up = inOutSoft(prog(p, ...T.out)), fold = inOutSoft(prog(p, ...T.fold));
    const cv = ctx.card.view;
    let c = between(ctx.cardFrom, ctx.cardRead, up);
    const chipW = ctx.chip.view.w * ctx.chipAt.k;
    if (fold > 0) {
      const kEnd = (chipW / cv.w) * 1.32;
      c = between(ctx.cardRead, { x: ctx.chipAt.x + 2, y: ctx.chipAt.y - 4, k: kEnd }, fold);
      c.y -= Math.sin(Math.PI * fold) * ctx.pick(120, 60);
    }
    ctx.card.pose(c);
    ctx.card.clip({ b: (cv.h - 40) * outCubic(prog(p, T.fold[0], T.fold[1] - 0.6)), r: cv.w * 0.26 * inOutSoft(prog(p, T.fold[0] + 1, T.fold[1])), radius: 13 });
    ctx.card.shade(1 - fold);
    ctx.card.el.style.visibility = p >= T.out[0] && p < T.pop ? 'visible' : 'hidden';
    const bu = outSoft(prog(p, ...T.boxUp));
    ctx.boxChip.pose({ ...ctx.box2At, y: ctx.box2At.y + (1 - bu) * 700 });
    ctx.boxChip.el.style.visibility = p >= T.boxUp[0] ? 'visible' : 'hidden';
    const pop = outBack(prog(p, T.pop, T.pop + 1));
    ctx.chip.pose({ x: ctx.chipAt.x, y: ctx.chipAt.y + (1 - pop) * 8, k: ctx.chipAt.k });
    ctx.chip.el.style.visibility = p >= T.pop ? 'visible' : 'hidden';
    ctx.wPick.update(p);

    const w = ctx.way(p);
    ctx.point.set(w);
    ctx.pt = w;
    void clamp;
  },
};

export default scene;
