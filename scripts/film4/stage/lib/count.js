// The count: an axis down the left edge of the page, one tick a question. A question that is there has an ink number; one that is
// missing has a blue number and a dotted line where it should be. It opens the film (the gap) and closes it (five of five).
import { C } from './dom.js';
import { clamp, inOutSoft, outBack, outSoft } from './ease.js';
import { stroke, dotted, mix } from './ink.js';
import { tag } from './words.js';

/**
 * count(ctx, layer, { first, last, size, tick, off, z }).set({ x, top, bottom, right, y(k), line: [a, b], up(k), have(k), dots(k) }), all 0..1:
 * line = the drawn part of the axis, up = the number and its tick, have = missing (0) → there (1), dots = the dotted line laid so far.
 */
export function count(ctx, layer, { first = 1, last = 5, size = 46, tick = 18, off = 40, z = 14 } = {}) {
  const axis = stroke(layer, { w: 5 });
  const rows = Array.from({ length: last - first + 1 }, (_, i) => ({
    k: first + i, tick: stroke(layer, { w: 5 }), dots: dotted(layer, { r: 3, gap: 15, color: C.ink }), num: tag(ctx, String(first + i), { size, z }),
  }));
  return {
    set({ x, top, bottom, right, y, line = [0, 1], up = () => 1, have = () => 1, dots = () => 0 }) {
      axis.set(x, top, x, bottom, line[0], line[1]);
      for (const r of rows) {
        const u = clamp(up(r.k)), h = clamp(have(r.k)), d = clamp(dots(r.k));
        r.num.set({ x: x - off, y: y(r.k), p: outBack(u), color: mix(C.markBlue, C.ink, h) });
        r.tick.set(x, y(r.k), x + tick, y(r.k), 0, outSoft(u));
        const x0 = x + tick + 12;
        r.dots.set(x0 + (right - x0) * inOutSoft(h), y(r.k), right, y(r.k), d);
        if (h >= 1) r.dots.el.style.visibility = 'hidden';
      }
    },
  };
}
