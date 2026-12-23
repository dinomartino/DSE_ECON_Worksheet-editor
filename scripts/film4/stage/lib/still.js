// Real pictures of the app (capture/states.mjs) and how the film may touch them: mask, move, scale. Never redrawn, retyped or
// recoloured. A still's own coordinates are the app's CSS px in the window it was taken in, so every box the capture measured
// (`rects`) can be used as it is: `view(rect)` shows only that part, `pose` puts a source box somewhere on the frame.
import { h } from './dom.js';
import { STILLS } from '../stills.js';
import { f } from './tween.js';
import { lerp } from './ease.js';

/** The app's paper shadow (globals.css .paper-shadow) and the shadow of its cards and dialogs. */
export const SHADOW = {
  paper: '0 1px 2px rgb(0 0 0 / .07), 0 8px 24px -6px rgb(0 0 0 / .13), 0 24px 48px -12px rgb(0 0 0 / .11)',
  card: '0 1px 2px rgb(42 38 32 / .06), 0 10px 30px -8px rgb(42 38 32 / .20), 0 30px 60px -20px rgb(42 38 32 / .18)',
};

export const info = (id) => {
  const s = STILLS[id];
  if (!s) throw new Error(`no still "${id}" (stage/stills.js: run capture/states.mjs and register.mjs)`);
  return s;
};
/** A measured box of a still, in the window's CSS px. rect('page-draft', 'cells', 3) reads the fourth cell. */
export function rect(id, name, i) {
  const r = info(id).rects[name];
  const v = i == null ? r : r?.[i];
  if (!v) throw new Error(`still "${id}" has no box "${name}"${i == null ? '' : ` #${i}`}`);
  return v;
}
/** The whole still as a box. */
export const whole = (id) => { const s = info(id); return { x: s.x, y: s.y, w: s.w, h: s.h }; };
export const pad = (r, a, b = a) => ({ x: r.x - a, y: r.y - b, w: r.w + 2 * a, h: r.h + 2 * b });
export const union = (...rs) => {
  const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
};

/**
 * A piece of a real picture: the part `view` (a source box, default the whole still) in a box of its own.
 *   piece(ctx, 'page-draft', { view: rect('page-draft', 'table'), radius: 8, shadow: SHADOW.card, parent })
 * pose({ x, y, k, o }): the piece's top-left at (x, y), k film px per CSS px. place(box): the same from a target box (its width decides k).
 * read: 'what it is' marks a picture the viewer has to read (tools/doctor.mjs keeps it inside the safe area while it rests).
 * clip({ l, t, r, b }) cuts that many source px off each side (a mask that opens). toFrame(sx, sy) / box(rect): where a source point or box is now.
 */
export function piece(ctx, id, { view, radius = 0, shadow = null, parent = ctx.el, z, bg = null, read = null } = {}) {
  const s = info(id);
  const v = view ?? whole(id);
  const el = h('div', { class: 'piece', 'data-still': id, ...(read ? { 'data-read': read } : {}), style: { position: 'absolute', left: '0', top: '0', width: `${f(v.w)}px`, height: `${f(v.h)}px`, transformOrigin: '0 0', ...(z != null ? { zIndex: String(z) } : {}) } }, parent);
  const under = shadow ? h('div', { style: { position: 'absolute', inset: '0', borderRadius: `${radius}px`, boxShadow: shadow } }, el) : null; // it follows what a clip leaves
  const mask = h('div', { style: { position: 'absolute', inset: '0', overflow: 'hidden', borderRadius: `${radius}px`, ...(bg ? { background: bg } : {}) } }, el);
  const img = h('img', { src: ctx.load.still(id), decoding: 'sync', draggable: 'false', style: { position: 'absolute', left: `${f(s.x - v.x)}px`, top: `${f(s.y - v.y)}px`, width: `${s.w}px`, height: `${s.h}px`, display: 'block' } }, mask);
  ctx.decode(img);
  const p = {
    el, mask, img, view: v, id, x: 0, y: 0, k: 1,
    pose({ x = p.x, y = p.y, k = p.k, o } = {}) {
      p.x = x; p.y = y; p.k = k;
      el.style.transform = `translate(${f(x, 3)}px, ${f(y, 3)}px) scale(${f(k, 5)})`;
      if (o != null) p.show(o);
      return p;
    },
    place(box) { return p.pose({ x: box.x, y: box.y, k: box.w / v.w }); },
    show(o) { el.style.visibility = o > 0.001 ? 'visible' : 'hidden'; el.style.opacity = o >= 0.999 ? '1' : f(o, 4); return p; },
    /** A mask in source px from each side, with its own corner radius. */
    clip({ l = 0, t = 0, r = 0, b = 0, radius: rad = radius } = {}) {
      const q = `inset(${f(t, 2)}px ${f(r, 2)}px ${f(b, 2)}px ${f(l, 2)}px round ${f(rad, 2)}px)`;
      mask.style.clipPath = l || t || r || b ? q : 'none';
      if (under) Object.assign(under.style, { inset: `${f(t, 2)}px ${f(r, 2)}px ${f(b, 2)}px ${f(l, 2)}px`, borderRadius: `${f(rad, 2)}px` });
      return p;
    },
    /** How strong its shadow is, 0..1. */
    shade(o) {
      if (under) under.style.opacity = f(o, 3);
      return p;
    },
    /** Swaps the picture for another state of the same part (same window, same view). */
    state(other) {
      if (p.id === other) return p;
      throw new Error('use stack() for several states of one part');
    },
    frame: (sx, sy) => [p.x + (sx - v.x) * p.k, p.y + (sy - v.y) * p.k],
    box: (r) => ({ x: p.x + (r.x - v.x) * p.k, y: p.y + (r.y - v.y) * p.k, w: r.w * p.k, h: r.h * p.k }),
  };
  return p;
}

/**
 * Several states of one part (typing: one still per key; steps: one per row), exactly one shown. The frame and the pose are shared.
 *   const box = stack(ctx, ids, { view, radius, shadow }); box.pose({…}); box.at(i)
 * same: 'id' = every state was framed on the part itself (the chat box moves in its panel while it is typed in): place each as that one is.
 */
export function stack(ctx, ids, o = {}) {
  const base = piece(ctx, ids[0], o);
  const v = base.view, as = o.same ? info(o.same) : null;
  const imgs = [base.img];
  if (as) Object.assign(base.img.style, { left: `${f(as.x - v.x)}px`, top: `${f(as.y - v.y)}px` });
  for (const id of ids.slice(1)) {
    const s = as ? { ...info(id), x: as.x, y: as.y } : info(id);
    const img = h('img', { src: ctx.load.still(id), decoding: 'sync', style: { position: 'absolute', left: `${f(s.x - v.x)}px`, top: `${f(s.y - v.y)}px`, width: `${s.w}px`, height: `${s.h}px`, visibility: 'hidden' } }, base.mask);
    ctx.decode(img);
    imgs.push(img);
  }
  let shown = -1;
  base.at = (i) => {
    const n = Math.max(0, Math.min(ids.length - 1, Math.round(i)));
    if (n !== shown) { imgs.forEach((im, j) => { im.style.visibility = j === n ? 'inherit' : 'hidden'; }); shown = n; }
    base.id = ids[n];
    return base;
  };
  base.at(0);
  return base;
}

/** A pose half way between two (x, y, k), for a move that also grows. */
export const between = (a, b, e) => ({ x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e), k: lerp(a.k, b.k, e) });
/** The pose that puts source box `r` of view `v` at `x`, `y` with scale k. */
export const poseFor = (v, r, { x, y, k }) => ({ x: x - (r.x - v.x) * k, y: y - (r.y - v.y) * k, k });

/**
 * A page (or a card) as a board: parts of its picture sit in the picture's own px and move together.
 *   const b = board(ctx, 'page-draft', { z, shadow }); b.pose({ x, y, k }); b.part(view); b.riser(view)
 * A riser is a part that comes up out of its own lower edge, as the film's words do: riser.set(q), q = 0..1 (below 0 it has left upwards).
 */
export function board(ctx, id, { z, shadow = null, radius = 0, bg = null, parent = ctx.el } = {}) {
  const s = info(id);
  const el = h('div', { style: { position: 'absolute', left: '0', top: '0', width: `${f(s.w)}px`, height: `${f(s.h)}px`, transformOrigin: '0 0', borderRadius: `${radius}px`, boxShadow: shadow ?? 'none', ...(bg ? { background: bg } : {}), ...(z != null ? { zIndex: String(z) } : {}) } }, parent);
  const b = {
    el, id, x: 0, y: 0, k: 1,
    pose({ x = b.x, y = b.y, k = b.k } = {}) {
      b.x = x; b.y = y; b.k = k;
      el.style.transform = `translate(${f(x, 3)}px, ${f(y, 3)}px) scale(${f(k, 5)})`;
      return b;
    },
    show(on) { el.style.visibility = on ? 'visible' : 'hidden'; return b; },
    part(view, o = {}) {
      const src = info(o.id ?? id);
      const at = o.at ?? { x: view.x - src.x, y: view.y - src.y };
      return piece(ctx, o.id ?? id, { parent: el, ...o, view }).pose({ x: at.x, y: at.y, k: 1 });
    },
    riser(view, o = {}) {
      const src = info(o.id ?? id);
      const at = o.at ?? { x: view.x - src.x, y: view.y - src.y };
      const m = h('div', { style: { position: 'absolute', overflow: 'hidden', left: `${f(at.x)}px`, top: `${f(at.y)}px`, width: `${f(view.w)}px`, height: `${f(view.h)}px`, ...(o.z != null ? { zIndex: String(o.z) } : {}) } }, o.parent ?? el);
      const p = piece(ctx, o.id ?? id, { view, parent: m });
      return { el: m, piece: p, set(q) { p.pose({ x: 0, y: (1 - q) * view.h * 1.03, k: 1 }); m.style.visibility = q > 0.001 && q < 1.999 ? 'visible' : 'hidden'; } };
    },
    frame: (sx, sy) => [b.x + (sx - s.x) * b.k, b.y + (sy - s.y) * b.k],
    box: (r) => ({ x: b.x + (r.x - s.x) * b.k, y: b.y + (r.y - s.y) * b.k, w: r.w * b.k, h: r.h * b.k }),
  };
  return b;
}
