// The film's words: one statement at a time, English in Newsreader with its Hong Kong Chinese under it. Words rise out of their own
// baseline (a mask per line), in reading order, and leave the way they came. They are still while they are read.
// The doctor reads `el.fit` and `data-revealed` through film.text(). Sizes come from SIZES only.
import { h, s, C, FONT } from './dom.js';
import { prog, outSoft, inCubic, clamp } from './ease.js';
import { f } from './tween.js';
import { starPath, VIOLET } from './ink.js';

/** Type sizes (px of the cut's own frame): a 16:9 frame on a phone held upright is 390 pt wide, so nothing under 40 in the hero. */
export const SIZES = {
  hero: { en: 84, zh: 44, small: 42, smallZh: 40, gap: 20, name: 132, nameZh: 56 },
  reels: { en: 82, zh: 52, small: 46, smallZh: 42, gap: 20, name: 128, nameZh: 58 },
};
const ZH = `"PingFang HK", "Noto Sans CJK HK", "Noto Sans HK", ${FONT.zh}`;
const CJK = /[　-〿㐀-鿿豈-﫿＀-￯]/u;

/** One run of text in a line: words, Chinese characters, ✦ (drawn, the same shape as the ink's). */
function runs(line, zhLine) {
  const out = [];
  for (const tok of line.split(/(\s+)/)) {
    if (!tok) continue;
    if (/^\s+$/.test(tok)) { out.push({ space: true, text: ' ' }); continue; }
    if (tok === '✦') { out.push({ star: true, text: '✦' }); continue; }
    if (!zhLine) { out.push({ text: tok }); continue; }
    for (const m of tok.matchAll(/[A-Za-z0-9.'’&+-]+|[^\sA-Za-z0-9]/gu)) out.push({ text: m[0], latin: /[A-Za-z0-9]/.test(m[0]) });
  }
  return out;
}

/**
 * say(ctx, { en, zh }, { x, y, w, align: 'left' | 'center', valign: 'top' | 'middle' | 'bottom', size, zhSize, color, parent, z })
 * Returns { el, height, top, show(p, { at, out }) }, all in pulses of the act. `starAt()` = where the ✦ of the English line is.
 */
export function say(ctx, { en = '', zh = '' }, o = {}) {
  const S = SIZES[ctx.cut] ?? SIZES.hero;
  const opt = { x: 0, y: 0, w: 640, align: 'left', valign: 'top', size: S.en, zhSize: S.zh, color: C.ink, zhColor: C.inkMuted, face: 'serif', weight: 400, lh: 1.1, gap: S.gap, tracking: -0.018, zhWeight: 400, zhTracking: 0.03, preset: 'statement', stagger: 0.25, parent: ctx.el, z: 20, zhLines: 2, enLines: 4, ...o };
  const el = h('div', { class: 'tx', style: { position: 'absolute', width: `${opt.w}px`, textAlign: opt.align, zIndex: String(opt.z), whiteSpace: 'nowrap', pointerEvents: 'none' } }, opt.parent);
  const probe = h('span', { style: { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre' } }, el);
  const fontEn = `${opt.weight} ${opt.size}px ${opt.face === 'sans' ? FONT.sans : FONT.serif}`;
  const fontZh = `${opt.zhWeight} ${opt.zhSize}px ${ZH}`;
  const width = (text, zhLine) => {
    probe.style.font = zhLine ? fontZh : fontEn;
    probe.style.letterSpacing = `${zhLine ? opt.zhTracking : opt.tracking}em`;
    probe.textContent = text.replace('✦', zhLine ? '擬' : 'M');
    return probe.offsetWidth;
  };
  const wrap = (text, zhLine, max) => {
    const lines = [];
    for (const hard of String(text).split('\n')) {
      const toks = zhLine ? hard.match(/[A-Za-z0-9][A-Za-z0-9.'’+-]*|\s+|./gsu) ?? [] : hard.split(/(\s+)/).filter(Boolean);
      let line = '';
      for (const tok of toks) {
        if (line.trim() && !/^\s+$/.test(tok) && width((line + tok).trimEnd(), zhLine) > max && !/^[，。、：；！？）」]/u.test(tok)) { lines.push(line.trim()); line = tok; } else line += tok;
      }
      if (line.trim()) lines.push(line.trim());
    }
    return lines;
  };
  /** Even line lengths: the narrowest width that still gives the same number of lines. */
  const even = (text, zhLine) => {
    const first = wrap(text, zhLine, opt.w);
    if (first.length < 2) return first;
    let best = first;
    for (let w = opt.w - 6; w > opt.w * 0.45; w -= 6) {
      const l = wrap(text, zhLine, w);
      if (l.length !== first.length) break;
      best = l;
    }
    return best;
  };
  const enL = en ? even(en, false) : [];
  const zhL = zh ? even(zh, true) : [];
  const bits = []; // { inner, order }
  const stars = [];
  let order = 0;
  const addLine = (text, zhLine, i) => {
    const ln = h('div', { class: `ln${zhLine ? ' zh' : ''}`, style: {
      font: zhLine ? fontZh : fontEn, letterSpacing: `${zhLine ? opt.zhTracking : opt.tracking}em`,
      lineHeight: zhLine ? '1.36' : String(opt.lh), color: zhLine ? opt.zhColor : opt.color, marginTop: zhLine && i === 0 && enL.length ? `${opt.gap}px` : '0',
      overflow: 'hidden', paddingBottom: zhLine ? '0' : '0.14em', marginBottom: zhLine ? '0' : '-0.14em', paddingTop: '0.04em', marginBlockStart: undefined,
    } }, el);
    if (zhLine) ln.lang = 'zh-HK';
    const holder = h('span', { class: 'i', style: { display: 'inline-block' } }, ln);
    for (const r of runs(text, zhLine)) {
      if (r.space) { holder.append(document.createTextNode(' ')); continue; }
      const sp = h('span', { style: { display: 'inline-block', willChange: 'auto', whiteSpace: 'pre', ...(r.latin ? { letterSpacing: '0' } : {}) } }, holder);
      if (r.star) {
        const sz = zhLine ? opt.zhSize : opt.size, R = sz * (zhLine ? 0.4 : 0.39);
        const g = s('svg', { width: f(R * 2), height: f(R * 2), viewBox: `${f(-R)} ${f(-R)} ${f(R * 2)} ${f(R * 2)}`, style: { overflow: 'visible', display: 'inline-block', verticalAlign: zhLine ? '-0.06em' : '-0.04em', margin: '0 0.04em' } }, sp);
        const path = s('path', { d: starPath(R, 1, 2), fill: VIOLET }, g);
        stars.push({ el: g, path, R, zh: zhLine });
      } else sp.textContent = r.text;
      bits.push({ inner: sp, order: zhLine ? null : order, zh: zhLine });
      if (!zhLine) order += 1;
    }
  };
  enL.forEach((l, i) => addLine(l, false, i));
  zhL.forEach((l, i) => addLine(l, true, i));
  probe.remove();
  const height = el.offsetHeight;
  const left = opt.align === 'center' ? opt.x - opt.w / 2 : opt.align === 'right' ? opt.x - opt.w : opt.x;
  const top = opt.valign === 'middle' ? opt.y - height / 2 : opt.valign === 'bottom' ? opt.y - height : opt.y;
  el.style.left = `${f(left, 2)}px`;
  el.style.top = `${f(top, 2)}px`;
  const rendered = [...enL, ...zhL];
  el.fit = { en, zh, maxWidth: opt.w, maxLines: opt.enLines + opt.zhLines, fits: enL.length <= opt.enLines && zhL.length <= opt.zhLines && [...el.querySelectorAll('.i')].every((x) => x.offsetWidth <= opt.w + 1), scale: 1, lines: rendered.length, rendered, preset: opt.preset, size: opt.size, face: opt.face };
  // t, at and out are PULSES of the act (a scene's update works in pulses throughout).
  const P = 1;
  function show(t, { at = 0, out = null } = {}) {
    let all = true;
    for (const b of bits) {
      const start = at + (b.zh ? 1 : b.order * opt.stagger) * P;
      const up = outSoft(prog(t, start, start + 2.4 * P));
      const off = out == null ? 0 : inCubic(prog(t, out - 1.4 * P, out));
      if (up < 0.985 || off > 0) all = false;
      const y = (1 - up) * 112 - off * 112;
      b.inner.style.transform = Math.abs(y) < 0.05 ? 'none' : `translateY(${f(y, 2)}%)`;
      b.inner.style.visibility = up <= 0 || off >= 1 ? 'hidden' : 'visible';
    }
    const on = t >= at && (out == null || t < out);
    el.style.visibility = on ? 'visible' : 'hidden';
    el.dataset.revealed = on && all ? '1' : '0';
  }
  show(-1e6, { at: 0 });
  return {
    el, height, top, left, lines: rendered.length, stars, show,
    /** The foot of the last English word in frame px (its words are at rest there): the point can be the statement's full stop. */
    endAt() {
      const b0 = bits.filter((b) => !b.zh).at(-1);
      const keep = b0.inner.style.transform;
      b0.inner.style.transform = 'none';
      const k = ctx.k(), a = b0.inner.getBoundingClientRect(), b = ctx.el.getBoundingClientRect();
      b0.inner.style.transform = keep;
      return { x: (a.right - b.left) / k, y: (a.bottom - b.top) / k - opt.size * 0.21 };
    },
    /** The centre of the English line's ✦ in frame px, and its R (its words are at rest there). */
    starAt() {
      const st = stars.find((x) => !x.zh);
      if (!st) return null;
      const keep = st.el.parentElement.style.transform;
      st.el.parentElement.style.transform = 'none';
      const k = ctx.k();
      const a = st.el.getBoundingClientRect(), b = ctx.el.getBoundingClientRect();
      st.el.parentElement.style.transform = keep;
      return { x: (a.left - b.left) / k + st.R, y: (a.top - b.top) / k + st.R, R: st.R };
    },
  };
}

/** A small ink label (axis names, P, Q, D1): one line, no Chinese under it. (x, y) is its anchor. */
export function tag(ctx, text, o = {}) {
  const opt = { x: 0, y: 0, size: 34, color: C.ink, face: 'serif', weight: 400, align: 'center', style: 'normal', parent: ctx.el, z: 12, zh: '', ...o };
  const el = h('div', { class: 'tag', style: { position: 'absolute', left: '0', top: '0', whiteSpace: 'nowrap', font: `${opt.style} ${opt.weight} ${opt.size}px ${opt.face === 'sans' ? FONT.sans : FONT.serif}`, color: opt.color, lineHeight: '1', zIndex: String(opt.z), fontVariantNumeric: 'lining-nums tabular-nums' } }, opt.parent);
  const inner = h('span', { style: { display: 'inline-block' }, text }, el);
  if (opt.zh) { const z = h('span', { style: { font: `400 ${opt.size * 0.86}px ${ZH}`, marginLeft: '0.35em' }, text: opt.zh }, inner); z.lang = 'zh-HK'; }
  const w = el.offsetWidth, hh = el.offsetHeight;
  const dx = opt.align === 'center' ? -w / 2 : opt.align === 'right' ? -w : 0;
  return {
    el, w, h: hh,
    set({ x = opt.x, y = opt.y, p = 1, color, text: tx } = {}) {
      if (tx != null && inner.firstChild.nodeValue !== tx) inner.firstChild.nodeValue = tx;
      const q = clamp(p);
      el.style.visibility = q > 0.001 ? 'visible' : 'hidden';
      el.style.transform = `translate(${f(x + dx, 2)}px, ${f(y - hh / 2, 2)}px) scale(${f(q, 4)})`;
      el.style.transformOrigin = `${f(-dx, 2)}px ${f(hh / 2, 2)}px`;
      if (color) el.style.color = color;
    },
  };
}
export { CJK };
