// Act 7, "finish": the quiet bars. The long question stands on its own page: question five is in, its number is ink. The point drops down the
// margin and the answer lines grow out of it, more for more marks; each part's "(4 marks)" comes up off the paper as the point touches it.
// Then the teacher checks: the app's own note on each of the two AI-made questions lies over the page and the point presses Checked on both.
// Last the app's Export dialog: Both, Export, and the two files come up side by side, the paper and its answer key.
import { SET, handFinish, fileNames, keySheet } from './_set.js';

const scene = {
  setup(ctx) {
    const { lib, cut } = ctx;
    const S = SET[cut];
    const { piece, rect, whole, h, inkLayer, stroke, dot, tag, SHADOW, C } = lib;
    ctx.hero = cut === 'hero';
    const [checked4, checked, both, press] = ctx.presses, five = ctx.beat('five'), square = ctx.beat('square');
    const Q = ctx.Q = S.lq, two = 'sheet-5-p2', src = whole(two), lines = rect(two, 'lines'), dots = rect(two, 'dotted');

    // ---- the two sheets of the paper ---------------------------------------------------------------------------------------------------------------------
    const page = (id, z) => { const s = whole(id), p = piece(ctx, id, { view: { x: s.x + 1, y: s.y + 2, w: 762, h: 1077 }, shadow: SHADOW.paper, z, radius: 1 }); return p; };
    ctx.one = page('sheet-5-p1', 4);
    ctx.two = page(two, 3);
    ctx.key = keySheet(ctx, 4);
    ctx.names = fileNames(ctx);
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
      rise: [0.15, 2.5], five, runs: ctx.pick([[5.3, 5.7, 7.8], [8.9, 9.3, 10.8], [11.8, 12.2, 13.6]], [[4.8, 5.3, 8.2], [9.3, 9.7, 11.3], [12.4, 12.8, 14.6]]),
      note: ctx.pick([15.4, 17.6], [16.2, 18.4]), file4: [checked4 + 0.3, checked4 + 1.5], file: [checked + 0.4, checked + 2], small: [checked + 1.4, checked + 4.2], dialog: [checked + 3, checked + 5.4], both, fold: [press + 0.4, press + 2.2], files: [press + 0.9, square - 0.5],
    };
    ctx.rowAt = ctx.parts.flatMap((q, k) => q.rows.map((_, i) => lib.lerp(T.runs[k][1], T.runs[k][2], i / (q.rows.length - 1))));

    // ---- five ---------------------------------------------------------------------------------------------------------------------------------------------
    const L = inkLayer(ctx, { z: 6 });
    ctx.axis = stroke(L, { w: 5 });
    ctx.tick = stroke(L, { w: 5 });
    ctx.num = tag(ctx, '5', { size: 46, z: 7 });

    // ---- the app's own note on an AI-made question: read it, then press Checked --------------------------------------------------------------
    const N = whole('note-5'), ck = rect('note-5', 'checked');
    const noteOf = (id, z, read) => { const n = whole(id); return piece(ctx, id, { view: { x: n.x + 1, y: n.y + 1, w: n.w - 2, h: n.h - 2 }, radius: 9, shadow: SHADOW.card, z, ...(read ? { read } : {}) }); };
    ctx.note = noteOf('note-5', 12, 'the note to check it');
    ctx.note4 = noteOf('note-4', 13);
    ctx.noteAt = ctx.pick({ x: 846, y: 560, k: 2.52 }, { x: 72, y: 1050, k: 2.24 });
    const nk = ctx.noteAt, checkedAt = [nk.x + (ck.x + ck.w * 0.98 - N.x - 1) * nk.k, nk.y + (ck.y + ck.h * 0.86 - N.y - 1) * nk.k];

    // ---- the app's Export dialog -----------------------------------------------------------------------------------------------------------------------------
    const D = whole('export-short'), go = rect('export-both', 'go');
    ctx.dialog = piece(ctx, 'export-short', { view: { x: D.x + 2.3, y: D.y + 3.3, w: D.w - 4.6, h: D.h - 6.6 }, radius: 16, shadow: SHADOW.card, z: 12, read: 'the Export dialog' });
    ctx.dialogAt = ctx.pick({ x: 860, y: (1080 - D.h * 1.9) / 2, k: 1.9 }, { x: 86, y: 604, k: 1.64 });
    ctx.dialog2 = piece(ctx, 'export-both', { view: ctx.dialog.view, radius: 16, z: 13 });
    const bt = rect('export-short', 'both');
    const at = ctx.dialogAt, bothAt = [at.x + (bt.x + bt.w * 0.96 - D.x - 2.3) * at.k, at.y + (bt.y + bt.h * 0.92 - D.y - 3.3) * at.k], goAt = [at.x + (go.x + go.w * 0.95 - D.x - 2.3) * at.k, at.y + (go.y + go.h * 0.86 - D.y - 3.3) * at.k];
    ctx.point = dot(inkLayer(ctx, { z: 30 }), { r: ctx.pick(15, 16) });
    ctx.w0 = ctx.words('format', { ...S.words.L, w: ctx.pick(560, 936) });
    ctx.w1 = ctx.words('yours', { ...S.words.L, w: ctx.pick(560, 936) });
    ctx.w2 = ctx.words('export', { ...S.words.L, w: ctx.pick(600, 936) });
    const [hx, hy] = handFinish(cut), X = (v) => Q.x + v * Q.k, Y = (v) => Q.y + v * Q.k, P = S.pair;
    ctx.way = lib.way([
      { t: 0, x: hx, y: hy, rest: true }, { t: five, x: hx, y: hy, ring: true },
      ...ctx.parts.flatMap((q, k) => [
        { t: T.runs[k][0], dur: k ? 1.1 : ctx.pick(2.2, 1.8), x: X(right + 22), y: Y(q.mark), bend: k ? 0 : ctx.pick(-90, -60), ring: true },
        { t: T.runs[k][2], dur: T.runs[k][2] - T.runs[k][1], x: X(right + 22), y: Y(q.rows.at(-1)), ease: lib.linear },
      ]),
      { t: checked4, dur: 3, x: checkedAt[0], y: checkedAt[1], bend: ctx.pick(90, 60), press: true },
      { t: checked, x: checkedAt[0], y: checkedAt[1], press: true },
      { t: both, dur: 3.4, x: bothAt[0], y: bothAt[1], bend: ctx.pick(-120, 60), press: true },
      { t: press, dur: 1.7, x: goAt[0], y: goAt[1], bend: ctx.pick(-30, -30), press: true },
      { t: square + 0.4, dur: 2.6, x: (P.one.x + 762 * P.one.k + P.two.x) / 2, y: P.one.y + 540 * P.one.k, bend: ctx.pick(-40, -40), ring: true }, // between the two
    ], { pulse: 1 });
  },

  update(ctx, p) {
    const { lib, T, Q, hero } = ctx;
    const { prog, inOutSoft, outSoft, outBack, inCubic, between, f, mix, C } = lib;
    const w = ctx.way(p);

    // ---- the page comes up; its answer lines grow out of the point as it passes --------------------------------------------------------------------------------
    const come = outSoft(prog(p, ...T.rise)), away = inCubic(prog(p, ...T.small)), P = SET[ctx.cut].pair, low = ctx.H - P.one.y + 60;
    const rise = (d) => (1 - outSoft(prog(p, T.files[0] + d, T.files[1] + d))) * low, out = p >= T.files[0];
    ctx.two.pose(out ? { x: P.one.x + P.under[0], y: P.one.y + P.under[1] + rise(0), k: P.one.k } : { x: Q.x + Q.k, y: Q.y + 2 * Q.k + (1 - come + away) * (ctx.H - Q.y + 60), k: Q.k });
    ctx.two.el.style.visibility = away >= 1 && !out ? 'hidden' : 'visible';
    ctx.one.pose({ ...P.one, y: P.one.y + rise(0) });
    ctx.key.piece.pose({ ...P.two, k: ctx.key.k(P.two.k), y: P.two.y + rise(0.5) });
    for (const o of [ctx.one, ctx.key.piece]) o.el.style.visibility = out ? 'visible' : 'hidden';
    ctx.names.forEach((n, i) => n.set({ p: outSoft(prog(p, T.files[1] - 0.6 + i * 0.5, T.files[1] + 0.5 + i * 0.5)) }));
    ctx.lids.forEach((l, i) => {
      const e = outSoft(prog(p, ctx.rowAt[i] - 0.1, ctx.rowAt[i] + 1.5));
      l.style.transform = `scaleX(${f(1 - e, 4)})`;
      l.style.visibility = e < 1 ? 'inherit' : 'hidden';
    });

    const lie = 1 - inOutSoft(prog(p, T.note[0] - 1.6, T.note[0]));
    ctx.notes.forEach((n, i) => {
      const up = outBack(prog(p, T.runs[i][0] - 0.3, T.runs[i][0] + 1)) * lie, k = 1 + 1.25 * up;
      n.p.pose({ x: n.x - n.v.w * k, y: n.y, k });
      n.p.el.style.visibility = up > 0.001 ? 'inherit' : 'hidden';
    });

    // ---- five of five --------------------------------------------------------------------------------------------------------------------------------------------
    const gone = inOutSoft(prog(p, T.small[0] - 0.4, T.small[0] + 1.2)), x = Q.x - 34, y5 = Q.y + 81 * Q.k, up = outSoft(prog(p, 0.8, 2.6));
    ctx.axis.set(x, -10, x, y5, gone, hero ? up : 0); // Reels: page one is not there, so a line up from here would lead nowhere
    ctx.tick.set(x, y5, x + 18, y5, 0, hero ? outSoft(prog(p, 1.6, 2.6)) * (1 - gone) : 0);
    ctx.num.set({ x: x - ctx.pick(40, 34), y: y5, p: outBack(prog(p, 1.6, 2.6)) * (1 + 0.25 * Math.sin(Math.PI * prog(p, T.five - 0.1, T.five + 1.3))) * (1 - gone), color: mix(C.markBlue, C.ink, prog(p, T.five - 0.1, T.five + 0.7)) });

    // ---- the note comes up over the page, and goes into the point that has checked it -----------------------------------------------------------
    const show = outSoft(prog(p, ...T.note)), filed = inCubic(prog(p, ...T.file)), n0 = ctx.noteAt;
    let nn = { ...n0, y: n0.y + (1 - show) * (ctx.H - n0.y + 40) };
    if (filed > 0) nn = between(n0, { x: w.x, y: w.y, k: 0.01 }, filed);
    ctx.note.pose(nn);
    const filed4 = inCubic(prog(p, ...T.file4)), lie4 = 1 - inOutSoft(prog(p, T.file4[0], T.file4[1] + 0.3)); // the second note lies under the first, and takes its place
    ctx.note4.pose(filed4 > 0 ? between(n0, { x: w.x, y: w.y, k: 0.01 }, filed4) : nn);
    ctx.note4.el.style.visibility = p >= T.note[0] && filed4 < 1 ? 'visible' : 'hidden';
    if (filed <= 0) ctx.note.pose({ ...nn, x: nn.x + 16 * lie4, y: nn.y - 18 * lie4 });
    ctx.note.el.style.visibility = p >= T.note[0] && filed < 1 ? 'visible' : 'hidden';

    // ---- Export ------------------------------------------------------------------------------------------------------------------------------------------------------
    const open = outSoft(prog(p, ...T.dialog)), fold = inCubic(prog(p, ...T.fold)), A = ctx.dialogAt, v = ctx.dialog.view;
    let d = between({ x: A.x + v.w * A.k * 0.5, y: A.y + v.h * A.k * 0.5, k: 0.01 }, A, open);
    if (fold > 0) d = between(A, { x: w.x, y: w.y, k: 0.01 }, fold);
    ctx.dialog.pose(d);
    ctx.dialog2.pose(d);
    ctx.dialog.el.style.visibility = p >= T.dialog[0] && fold < 1 ? 'visible' : 'hidden';
    ctx.dialog2.el.style.visibility = p >= T.both && fold < 1 ? 'visible' : 'hidden';

    ctx.w0.update(p);
    ctx.w1.update(p);
    ctx.w2.update(p);
    ctx.point.set(w);
    ctx.pt = w;
  },
};

export default scene;
