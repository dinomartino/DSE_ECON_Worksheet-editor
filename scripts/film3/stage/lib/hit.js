// What the mark does on a hit of the music (scenes/title.js, scenes/end.js): one thin blue ring that leaves the dot
// and crosses the frame, and the dot's own beat on a bar line (a small swell with a ripple, softer than film 2's stab).
import { h, show, C } from './dom.js';
import { prog, lerp, outCubic } from './ease.js';
import { f } from './tween.js';

/**
 * A ring that leaves the point [x, y] at scene second `t0` and crosses the frame: out over `dur` seconds (fast, then
 * slow), fading as it goes. → { el, pose(t, t0 = 0) }; it takes no part in the scene's push (put it in the scene's root).
 */
export function shockRing(parent, [x, y], { reach = 1250, dur = 1.2, peak = 0.5 } = {}) {
  const el = h('div', { style: { position: 'absolute', borderRadius: '50%', boxSizing: 'border-box', border: `2.5px solid ${C.markBlue}`, visibility: 'hidden' } }, parent);
  return {
    el,
    pose(t, t0 = 0) {
      const p = outCubic(prog(t, t0, t0 + dur));
      const r = lerp(36, reach, p);
      Object.assign(el.style, { left: `${f(x - r, 2)}px`, top: `${f(y - r, 2)}px`, width: `${f(2 * r, 2)}px`, height: `${f(2 * r, 2)}px` });
      show(el, t >= t0 && p < 1 ? peak * (1 - p) ** 1.3 : 0);
    },
  };
}

/**
 * The dot of a lib/mark.js mark beating `dt` seconds after a bar line: it swells 16 % and settles over 0.42 s, one
 * ripple runs out over three pulses. Call it after mark.at(), whose own clock poses the same parts; `pulse` = the
 * music's eighth note in seconds.
 */
export function beatMark(mark, dt, pulse) {
  const { parts } = mark;
  const about = (sc) => `translate(256 256) scale(${f(sc, 5)}) translate(-256 -256)`;
  const pr = prog(dt, 0, 3 * pulse);
  const sc = lerp(0.3, 1.9, outCubic(pr));
  parts.ripple.setAttribute('transform', about(sc));
  parts.ripple.setAttribute('stroke-width', f(8 / sc, 3));
  parts.ripple.setAttribute('opacity', pr < 1 ? f(0.7 * (1 - pr), 4) : '0');
  parts.dot.setAttribute('transform', about(1 + 0.16 * Math.sin(Math.PI * prog(dt, 0, 0.42))));
}
