// A generic document window for the picture of a real exported file (scenes/end.js): a title bar that
// carries the file's name, a grey canvas and the file's pages as pictures with the paper shadow. Nothing of
// any word processor: no ribbon, no logo, no brand colour, neutral dots. It is built at its design size
// (w × the bar + h) with its top-left corner as the origin of its transform, and the scene poses it with
// pose(); the pictures are decoded before docWindow() returns, so the first frame already has them.
import { h, s, show, C, PAPER_SHADOW } from './dom.js';
import { clamp } from './ease.js';
import { f } from './tween.js';

export const WINDOW = Object.freeze({ bar: 46, radius: 14, pad: 36, gap: 28 });
const SHADOW = '0 0 0 1px rgb(60 52 40 / .26), 0 2px 6px rgb(60 52 40 / .12), 0 28px 70px -10px rgb(60 52 40 / .38)';

/**
 * docWindow(parent, { w, h, title, pageW, pages: [{ url, w, h }] }) → { el, width, height, pose, scrollTo, tops, contentH, range }
 *   w, h        the design size of the window and of its canvas (the bar is WINDOW.bar on top of h)
 *   title       the file's name, centred in the bar next to a plain page glyph
 *   pageW       the pages' width in design px (centred in the canvas); pages stack with WINDOW.gap between them
 *   pose({ x, y, scale, opacity })   x, y = the top-centre of the window on the frame, scale about it
 *   scrollTo(y) the canvas's scroll position, clamped to range = [0, contentH − h]; moves the scroll thumb too
 */
export async function docWindow(parent, { w = 1160, h: canvasH = 1500, title = '', pageW = 980, pages = [] } = {}) {
  const BAR = WINDOW.bar;
  const el = h('div', { class: 'docwin', style: {
    position: 'absolute', left: '0', top: '0', width: `${w}px`, height: `${BAR + canvasH}px`, borderRadius: `${WINDOW.radius}px`,
    background: C.panel, boxShadow: SHADOW, overflow: 'hidden', transformOrigin: '0 0',
  } }, parent);
  const bar = h('div', { style: { position: 'absolute', left: '0', top: '0', width: '100%', height: `${BAR}px`, background: C.raised, borderBottom: `1px solid ${C.line}`, boxSizing: 'border-box' } }, el);
  for (let i = 0; i < 3; i++) {
    h('div', { style: { position: 'absolute', left: `${20 + i * 22}px`, top: `${BAR / 2 - 7}px`, width: '14px', height: '14px', borderRadius: '50%', background: C.line, boxShadow: `inset 0 0 0 1px ${C.lineStrong}` } }, bar);
  }
  const name = h('div', { style: { position: 'absolute', left: '0', top: '0', width: '100%', height: `${BAR - 1}px`, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' } }, bar);
  const glyph = s('svg', { viewBox: '0 0 16 20', width: 16, height: 20, style: { display: 'block', flex: 'none' } }, name);
  s('path', { d: 'M1.5 1h8.5l4.5 4.5V19h-13z', fill: C.panel, stroke: C.inkSubtle, 'stroke-width': 1.4, 'stroke-linejoin': 'round' }, glyph);
  s('path', { d: 'M10 1v4.5h4.5', fill: 'none', stroke: C.inkSubtle, 'stroke-width': 1.4, 'stroke-linejoin': 'round' }, glyph);
  h('div', { text: title, style: { font: `500 17px "Inter", system-ui, sans-serif`, color: C.inkMuted, whiteSpace: 'nowrap' } }, name);

  const canvas = h('div', { style: { position: 'absolute', left: '0', top: `${BAR}px`, width: '100%', height: `${canvasH}px`, background: C.sunken, overflow: 'hidden' } }, el);
  const sheet = h('div', { style: { position: 'absolute', left: '0', top: '0', width: '100%', willChange: 'transform' } }, canvas);
  const left = (w - pageW) / 2;
  const tops = [];
  const imgs = [];
  let y = WINDOW.pad;
  for (const p of pages) {
    const ph = (pageW * p.h) / p.w;
    imgs.push(h('img', { src: p.url, style: {
      position: 'absolute', left: `${left}px`, top: `${y}px`, width: `${pageW}px`, height: `${f(ph, 2)}px`, display: 'block',
      background: '#FFFFFF', boxShadow: PAPER_SHADOW,
    } }, sheet));
    tops.push(y);
    y += ph + WINDOW.gap;
  }
  const contentH = y - WINDOW.gap + WINDOW.pad;
  const range = [0, Math.max(0, contentH - canvasH)];
  // The scroll thumb: only where the content is longer than the canvas.
  const track = canvasH - 16;
  const thumbH = Math.max(64, (track * canvasH) / Math.max(contentH, canvasH));
  const thumb = h('div', { style: { position: 'absolute', right: '6px', top: '8px', width: '8px', height: `${f(thumbH, 2)}px`, borderRadius: '4px', background: 'rgb(42 38 32 / .26)' } }, canvas);
  await Promise.all(imgs.map((im) => im.decode().catch(() => {}))); // a missing picture stays a plain white page

  return {
    el, width: w, height: BAR + canvasH, tops, contentH, range,
    scrollTo(sy) {
      const q = clamp(sy, range[0], range[1]);
      sheet.style.transform = `translateY(${f(-q, 2)}px)`;
      const k = range[1] > 0 ? q / range[1] : 0;
      thumb.style.top = `${f(8 + k * (track - thumbH), 2)}px`;
    },
    pose({ x = 0, y: py = 0, scale = 1, opacity = 1 } = {}) {
      el.style.transform = `translate(${f(x - (w * scale) / 2, 2)}px, ${f(py, 2)}px) scale(${f(scale, 5)})`;
      show(el, opacity);
    },
  };
}
