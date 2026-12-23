// Typing, one real still per key. The rhythm is a person's: quicker inside a word, a breath after it. Fixed, never random.
import { clamp } from './ease.js';

/** Key times for `text`, 0..1 of the typing's length: keys(text)[i] = when character i + 1 is down. */
export function keyTimes(text) {
  const w = [...text].map((c, i) => (c === ' ' ? 1.5 : 1) + 0.34 * Math.sin(i * 2.4) + 0.2 * Math.sin(i * 5.1));
  const total = w.reduce((a, b) => a + b, 0);
  let at = 0;
  return w.map((x) => (at += x) / total);
}
/** How many characters are down at progress q (0..1). */
export const typedAt = (times, q) => (q <= 0 ? 0 : times.filter((x) => x <= clamp(q) + 1e-9).length);

/** The width of `str` in the app's own font (CSS px), for pointing at a word in the chat box. */
export function textWidth(str, font) {
  const cv = (textWidth.cv ??= document.createElement('canvas').getContext('2d'));
  cv.font = font;
  return cv.measureText(str).width;
}
