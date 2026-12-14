// The keyframe card camera (FILM.md §8.3): the Reels cut's "card on the desk". The desk colour fills
// the frame, one rounded card in the upper safe area (layout.js PORTRAIT.card) shows a crop of the app,
// panned and zoomed between keyframes that follow the footage's own moments. update() takes CLIP seconds,
// not scene seconds: the camera follows what the clip is doing. Ported from the vertical prototype
// (Outbox/k-0860/tools/reels_reframe.py): smootherstep between keys, the zoom eased in log space, the
// window clamped so the card is always covered by the source (no ground inside the card).
//
//   const rig = lib.cardcam(ctx, { src: { w: 1440, h: 900 }, keys: [{ at: 0, to: 0, x: 560, y: 430, zoom: 1.55 }, …] });
//   const clip = await ctx.load.clip('ai-write-mc', rig.box, rig.content);
//   update: rig.update(clipT); clip.at(clipT);
import { h } from './dom.js';
import { clamp } from './ease.js';
import { f } from './tween.js';
import { PORTRAIT } from './layout.js';

const smoother = (x) => {
  const k = clamp(x);
  return k * k * k * (k * (k * 6 - 15) + 10);
};

/** A hold's slow push (film 3): the zoom grows PUSH per second while the camera holds a pose, at most PUSH_MAX, so a still crop of the app is never a frozen frame.
 *  PUSH_MAX is 8 s of push: the longest hold of the Reels cut (the draft, 7.4 s) never stops moving. */
const PUSH = 0.01;
const PUSH_MAX = 0.08;
const push = (secs) => 1 + Math.min(PUSH_MAX, PUSH * Math.max(0, secs));

/**
 * The pose { cx, cy, s } at clip second t (pure). keys[i] = { at, to, x, y, zoom }: from clip second
 * `at` the camera eases to centre (x, y) (source CSS px) at `zoom` (design px per source CSS px),
 * arriving at `to`; keys[0] is the start pose. The card shows card.w / s × card.h / s source px.
 * While the camera holds a pose it pushes in slowly (push above); the next move starts from the pushed zoom.
 */
export function poseAt(keys, t, src, card) {
  let cx = keys[0].x, cy = keys[0].y, s = keys[0].zoom;
  let arrived = keys[0].to ?? keys[0].at; // clip second the camera reached the pose it holds; null while it moves
  for (const k of keys.slice(1)) {
    if (t <= k.at) break; // still holding the pose reached before this move
    const s0 = s * push(k.at - arrived); // the hold's push goes into the move
    if (t < k.to) {
      const e = smoother((t - k.at) / (k.to - k.at));
      s = Math.exp(Math.log(s0) + e * (Math.log(k.zoom) - Math.log(s0)));
      cx += e * (k.x - cx);
      cy += e * (k.y - cy);
      arrived = null;
      break;
    }
    [cx, cy, s] = [k.x, k.y, k.zoom];
    arrived = k.to;
  }
  if (arrived !== null) s *= push(t - arrived);
  const hw = card.w / s / 2, hh = card.h / s / 2;
  return { cx: clamp(cx, hw, src.w - hw), cy: clamp(cy, hh, src.h - hh), s };
}

/** The rig in `parent` (default ctx.el): { el, card, content, box, src, update(clipT) → pose, toScreen([x, y], pose) }. */
export function cardcam(ctx, { src = { w: 1440, h: 900 }, card = PORTRAIT.card, keys, parent = ctx.el, desk = PORTRAIT.desk } = {}) {
  const el = h('div', { class: 'cardcam', style: { position: 'absolute', inset: 0, background: desk } }, parent);
  const cardEl = h('div', { class: 'cardcam-card', style: {
    position: 'absolute', left: `${card.x}px`, top: `${card.y}px`, width: `${card.w}px`, height: `${card.h}px`,
    borderRadius: `${card.radius}px`, overflow: 'hidden', background: '#FFFFFF', boxShadow: '0 14px 44px rgb(60 52 40 / 0.42)',
  } }, el);
  const content = h('div', { class: 'cardcam-content', style: {
    position: 'absolute', left: 0, top: 0, width: `${src.w}px`, height: `${src.h}px`, transformOrigin: '0 0',
  } }, cardEl);
  return {
    el, card: cardEl, content, src,
    box: { x: 0, y: 0, w: src.w, h: src.h },
    update(clipT) {
      const q = poseAt(keys, clipT, src, card);
      content.style.transform = `translate(${f(card.w / 2 - q.s * q.cx, 2)}px, ${f(card.h / 2 - q.s * q.cy, 2)}px) scale(${f(q.s, 5)})`;
      return q;
    },
    /** Source CSS px → design px under pose q. */
    toScreen([x, y], q) {
      return [card.x + card.w / 2 + q.s * (x - q.cx), card.y + card.h / 2 + q.s * (y - q.cy)];
    },
  };
}
