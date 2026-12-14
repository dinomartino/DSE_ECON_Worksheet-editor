// end: the end card. One module for both cuts (timeline.mjs: hero bars 40–47.5 = 13.95 s, Reels bars 38–40 = 3.72 s).
//
// HERO. end.in (the act's first frame): a REAL exported Word file lands on the desk in a generic window (the picture
// of the file the app's own Export made, capture/export-page.mjs; the window shows the file's name and nothing of any
// word processor) and pushes in slowly while its page scrolls. end.less: "Less formatting" lands on the left (C2) as
// the window glides to the object slot on the right and scrolls on to the page with the diagram. end.more: "More
// teaching" under it. Then the window leaves, the four text lines squash into rules and travel into the mark's four
// strokes (film 2's fold), the tile grows under them, and the dot lands on end.ai (the bell): "AI is now in the editor"
// under the mark, held to the end; end.trial: the trial line under it. The fold starts 4.5 pulses before end.ai, so
// end.ai is the one cue the sound hangs on.
//
// The cues are the timeline's (scene-local seconds); each has a fallback in `PLAN` for a cut that does not carry it.
// The bars this act is timed for, which give every line ≥ 3 s legible and the key line ≥ 4 s: end.in 40, end.less 42,
// end.more 42.5, end.ai 45, end.trial 45.5 (the hero ends at 47.5).
//
// REELS: no window. The mark with its dot landing on the act's first frame (the bell) and, under it, the key line and
// the trial line: all three up by 0.55 s, so the key line and the trial line are each held ≥ 3 s of the 3.72.
//
// HERO CARD (v2, `params.card`; k-0860 v2 S13): no window, no fold. The title's lockup (scenes/title.js, the act before it)
// keeps its mark where the title put it and the name gives way to the key line: the dot lands on the act's first frame (the
// chime), "AI is now in the editor" sets over the hit and the trial line comes in half a bar later (cue end.trial).
import { BAR, PULSE, CUTS } from '../../timeline.mjs';
import { asset } from '../../assets.mjs';
import { cueOr, cutOf } from '../lib/cues.js';
import { cubicBezier } from '../lib/ease.js';

const LEAD = 0.05; // s the dot runs early so it is visible on the chime's attack (film 2's sync #7)
const PLAN = { less: 2 * BAR, more: 2.5 * BAR, ai: 5 * BAR, trial: 5.5 * BAR }; // the cues' bars (42, 42.5, 45, 45.5) when the timeline has none
const FOLD = 4.5; // pulses from the first squash to the dot
const FILES = ['export-page-1', 'export-page-2'];
const WIN = { w: 1160, h: 1500, pageW: 980 };
const POSE_A = { cx: 960, top: 104, push: 0.05 }; // the window alone, centred, bleeding off the bottom
const SLOT = { cx: 1416, top: 96, scale: 816 / 1160 }; // lib/layout.js C2.object: x 1008..1824 from the top
const SCROLL = { a: 150, page2: 1100 }; // the canvas's scroll (design px): page 1's end, then well into page 2
const AXIS_COLOR = '#7C7772'; // the mark's axes on the tile: cream at .34 over #3A342E
const SIZE = 360; // END_CARD.size
const TOP = 158; // END_CARD.top
const K = SIZE / 512;
const X0 = 960 - SIZE / 2;
const DRIFT = 1.08; // the card's push, about the frame's centre, to the last frame

// The mark's strokes in tile units [from, to, width] (lib/mark.js; film 2's fold).
const STROKES = {
  axisV: [[118, 394], [118, 106], 20],
  axisH: [[118, 394], [406, 394], 20],
  demand: [[150, 150], [362, 362], 30],
  supply: [[150, 362], [362, 150], 30],
};
// Which text line becomes which stroke: the two long English lines the diagonals, the short Chinese lines the axes.
const ROUTE = [['less', 'en', 'demand'], ['less', 'zh', 'axisV'], ['more', 'en', 'supply'], ['more', 'zh', 'axisH']];
const toTile = ([x, y]) => [(x - X0) / K, (y - TOP) / K];
const SQUASH = cubicBezier(0.65, 0, 0.8, 0.8);
const TRAVEL = cubicBezier(0.3, 0.3, 0.35, 1);

/** The cues of the hero's end act, scene-local seconds, from `get(id, fallback)`. */
const plan = (get) => {
  const p = { less: get('end.less', PLAN.less), more: get('end.more', PLAN.more), ai: get('end.ai', PLAN.ai), trial: get('end.trial', PLAN.trial) };
  return { ...p, fold: p.ai - FOLD * PULSE };
};

// The scene's static `events` (the sound pass has no ctx): the same cues, read from this cut's timeline.
const CUT = CUTS[cutOf()] ?? CUTS.hero;
const ACT = CUT.SCENES.find((s) => s.id === 'end');
const cueT = (id, fallback) => {
  try {
    return CUT.cueAt(id) - ACT.from;
  } catch {
    return fallback;
  }
};

function ramp(t, t0, t1, r) {
  const x = t <= t0 ? 0 : t < t0 + r ? (t - t0) ** 2 / (2 * r) : r / 2 + (t - t0 - r);
  return Math.min(1, x / (t1 - t0 - r / 2));
}

function mix(a, b, p) {
  const c = (hx) => [1, 3, 5].map((i) => parseInt(hx.slice(i, i + 2), 16));
  const [x, y] = [c(a), c(b)];
  const q = Math.min(1, Math.max(0, p));
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * q).toString(16).padStart(2, '0')).join('')}`;
}

/** The tagline slot's options (lib/type.js END_CARD.tagline), the trial line under the key line. */
function tagline(lib, ctx, x, y, w) {
  const tg = lib.END_CARD.tagline;
  return lib.block(ctx.group, {
    ...ctx.copy.trial, x, y, w, maxLines: tg.maxLines, face: tg.face, weight: tg.weight,
    size: tg.size, tracking: 0, color: lib.C.inkMuted, zhSize: tg.zhSize, zhTracking: tg.zhTracking, zhColor: tg.zhColor, zhGap: tg.zhGap, rise: 16,
  });
}

// ---- hero ---------------------------------------------------------------------------------------------------------
async function heroSetup(ctx) {
  const { lib } = ctx;
  const { h, C, layout } = lib;
  const { STACK_GAP, C2 } = layout;
  h('div', { style: { position: 'absolute', inset: '0', background: C.desk } }, ctx.el);
  ctx.plan = plan((id, d) => cueOr(ctx, id, d));

  // "Less formatting" and "More teaching": C2's statement column, stacked and centred as a group on y 540.
  ctx.stmt = h('div', { style: { position: 'absolute', inset: '0' } }, ctx.el);
  const stmt = { ...lib.STATEMENT, ...C2.statement, valign: 'top', y: 0, maxLines: 1 };
  ctx.less = lib.block(ctx.stmt, { ...stmt, ...ctx.copy.less });
  ctx.more = lib.block(ctx.stmt, { ...stmt, ...ctx.copy.more });
  const top = 540 - (ctx.less.height + STACK_GAP + ctx.more.height) / 2;
  ctx.less.at = top;
  ctx.more.at = top + ctx.less.height + STACK_GAP;
  ctx.less.el.style.top = `${ctx.less.at.toFixed(2)}px`;
  ctx.more.el.style.top = `${ctx.more.at.toFixed(2)}px`;
  ctx.lessEn = ctx.less.lines.find((l) => !l.classList.contains('zh'));

  // The window: the real export's two pages.
  const file = asset(FILES[0]);
  ctx.win = await lib.docWindow(ctx.el, {
    ...WIN, title: file.fileName,
    pages: FILES.map((id) => ({ url: ctx.load.url(id), w: asset(id).size.w, h: asset(id).size.h })),
  });

  // The card: the lockup (mark, "AI is now in the editor") and the trial line, film 2's end-card geometry.
  ctx.group = h('div', { style: { position: 'absolute', inset: '0', transformOrigin: '960px 540px' } }, ctx.el);
  ctx.lock = lib.lockup(ctx.group, { cx: lib.END_CARD.cx, top: TOP, size: SIZE, en: lib.END_CARD.en, zh: lib.END_CARD.zh, copy: ctx.copy.ai });
  ctx.free = tagline(lib, ctx, lib.END_CARD.cx, ctx.lock.bottom + lib.END_CARD.tagline.gap, lib.END_CARD.tagline.w);
  ctx.shock = lib.shockRing(ctx.el, [960, TOP + SIZE / 2], { peak: 0.4 });

  // Each text line's rule: through its glyphs' middle, as wide as the line, in frame px.
  ctx.routes = ROUTE.map(([key, lang, stroke]) => {
    const b = ctx[key];
    const ln = b.lines.find((l) => l.classList.contains('zh') === (lang === 'zh'));
    const span = ln.querySelector('.i');
    const y = b.at + ln.offsetTop + ln.offsetHeight * (lang === 'zh' ? 0.52 : 0.56);
    const x = b.left + ln.offsetLeft + span.offsetLeft;
    ln.style.transformOrigin = `50% ${(y - b.at - ln.offsetTop).toFixed(2)}px`;
    return {
      ln, stroke, from: [[x, y], [x + span.offsetWidth, y]],
      width: lang === 'zh' ? 3 : 4,
      color: lang === 'zh' ? C.inkMuted : key === 'less' ? C.inkMuted : C.ink,
    };
  });
  const { parts } = ctx.lock.mark;
  for (const k of Object.keys(STROKES)) parts[k].setAttribute('stroke-dasharray', 'none');
}

function heroUpdate(ctx, t) {
  const { lib } = ctx;
  const { place, f, C, ease: e } = lib;
  const { prog, lerp, outSoft, inOutSoft } = e;
  const S = ctx.plan;
  const P = PULSE;
  const win = ctx.win;

  // The window: lands on the hit (up from a little below), pushes in with a page that scrolls, glides to the object
  // slot as "Less formatting" lands and goes on to the page with the diagram, then leaves to the right before the fold.
  const land = outSoft(prog(t, -0.12, 0.5));
  const q = inOutSoft(prog(t, S.less - 0.55, S.less + 0.15)); // alone → in its slot: it has cleared the left half when the line starts to rise
  const base = 1 + POSE_A.push * ramp(Math.min(t, S.less - 0.55), 0, S.less - 0.55, 0.6);
  const drift = 1 + 0.03 * ramp(t, S.less + 0.15, S.fold - 0.2, 0.5);
  const exit = inOutSoft(prog(t, S.fold - 1.0, S.fold - 0.2));
  const scale = lerp(base * (0.96 + 0.04 * land), SLOT.scale, q) * (q >= 1 ? drift : 1);
  win.pose({
    x: lerp(POSE_A.cx, SLOT.cx, q) + exit * 900,
    y: lerp(POSE_A.top, SLOT.top, q) + (1 - land) * 40,
    scale,
    opacity: land * (1 - prog(exit, 0.45, 1)),
  });
  const q2 = inOutSoft(prog(t, S.less - 0.55, S.less + 1.1));
  const scroll0 = SCROLL.a * ramp(Math.min(t, S.less - 0.55), 0.3, S.less - 0.55, 0.8);
  const scroll2 = SCROLL.page2 + (win.range[1] - SCROLL.page2) * ramp(t, S.less + 1.1, S.fold, 0.4);
  win.scrollTo(t < S.less + 1.1 ? lerp(scroll0, SCROLL.page2, q2) : scroll2);

  // The two lines (alone, "Less formatting" pales to ink-muted as "More teaching" arrives: less, then more).
  ctx.less.show(t, { at: S.less - 0.12, dur: 0.8 });
  ctx.more.show(t, { at: S.more - 0.12, dur: 0.8 });
  ctx.lessEn.style.color = mix(C.ink, C.inkMuted, inOutSoft(prog(t, S.more, S.more + 0.9)));

  // The fold: each line squashes into its rule, the rule travels into its stroke and takes the tile's colours as
  // the tile grows under it; the squash ends moving and the travel starts moving, so the hand-off never stops.
  const squash = SQUASH(prog(t, S.fold, S.fold + 0.75 * P));
  const travel = TRAVEL(prog(t, S.fold + 0.75 * P, S.ai - P));
  const ink = outSoft(prog(t, S.ai - 1.5 * P, S.ai - 0.5 * P));
  const { parts } = ctx.lock.mark;
  for (const r of ctx.routes) {
    if (squash > 0) {
      r.ln.style.transform = `scaleY(${f(Math.max(0.001, 1 - squash), 4)})`;
      r.ln.style.visibility = squash >= 0.98 ? 'hidden' : 'visible';
    }
    const [a0, b0] = r.from.map(toTile);
    const [a1, b1, w1] = STROKES[r.stroke];
    const a = [lerp(a0[0], a1[0], travel), lerp(a0[1], a1[1], travel)];
    const b = [lerp(b0[0], b1[0], travel), lerp(b0[1], b1[1], travel)];
    const el = parts[r.stroke];
    el.setAttribute('d', `M${f(a[0], 2)} ${f(a[1], 2)}L${f(b[0], 2)} ${f(b[1], 2)}`);
    el.setAttribute('stroke-width', f(lerp((r.width * squash) / K, w1, travel), 3));
    el.setAttribute('stroke', mix(r.color, r.stroke.startsWith('axis') ? AXIS_COLOR : C.markCream, ink));
  }
  parts.axes.setAttribute('opacity', '1');

  // The mark: the tile grows from its centre under the strokes; knock, dot and ripple run on the splash's own clock
  // at half speed, the dot landing on end.ai (LEAD early).
  ctx.lock.mark.at(lib.SPLASH_PHASES.dot[0] + (t - S.ai + LEAD) * 500);
  for (const k of Object.keys(STROKES)) parts[k].removeAttribute('stroke-dashoffset');
  parts.g.removeAttribute('transform');
  parts.g.setAttribute('opacity', '1');
  parts.g.style.visibility = 'visible';
  const grow = inOutSoft(prog(t, S.ai - 1.5 * P, S.ai));
  const sz = 512 * grow;
  parts.tile.setAttribute('x', f(256 - sz / 2, 3));
  parts.tile.setAttribute('y', f(256 - sz / 2, 3));
  parts.tile.setAttribute('width', f(sz, 3));
  parts.tile.setAttribute('height', f(sz, 3));
  parts.tile.setAttribute('rx', f(114 * grow, 3));
  parts.tile.style.visibility = grow > 0 ? 'visible' : 'hidden';
  // drawable() re-hides strokes at progress 0: they are ours, keep them as posed above.
  for (const r of ctx.routes) parts[r.stroke].style.visibility = squash > 0.02 ? 'visible' : 'hidden';
  // The dot's beat on every bar line after the landing.
  const k = Math.floor((t + 1e-6) / BAR);
  if (k * BAR > S.ai + 0.5) lib.beatMark(ctx.lock.mark, t - k * BAR, PULSE);

  ctx.lock.wordAt(outSoft(prog(t, S.ai + 0.25 * P, S.ai + 0.25 * P + 0.9)));
  ctx.free.show(t, { at: S.trial, dur: 0.6 });
  ctx.shock.pose(t, S.ai);
  // The card's push: about the frame's centre at constant speed from the landing to the last frame.
  place(ctx.group, { scale: lerp(1, DRIFT, ramp(t, S.ai - P, ctx.dur, 1.5 * P)) });
}

// ---- Reels ----------------------------------------------------------------------------------------------------------
function reelsSetup(ctx) {
  const { lib } = ctx;
  const { h, C } = lib;
  h('div', { style: { position: 'absolute', inset: '0', background: C.desk } }, ctx.el);
  const cx = 486; // the middle of the live width x 65..907
  const size = 300;
  ctx.group = h('div', { style: { position: 'absolute', inset: '0', transformOrigin: `${cx}px 880px` } }, ctx.el);
  ctx.mark = lib.mark(ctx.group, { x: cx - size / 2, y: 0, size });
  ctx.key = lib.block(ctx.group, { ...lib.STATEMENT, ...ctx.copy.ai, x: cx, y: 0, w: 842, valign: 'top', maxLines: 2, balance: true });
  const tg = lib.END_CARD.tagline;
  ctx.free = tagline(lib, ctx, cx, 0, 842);
  // Stack: the mark, 56 px, the key line, 60 px, the trial line; the group's middle on y 880 (the safe band's lower middle).
  const keyGap = 56;
  const total = size + keyGap + ctx.key.height + tg.gap + ctx.free.height;
  const y0 = 880 - total / 2;
  ctx.mark.el.style.top = `${y0.toFixed(2)}px`;
  ctx.key.el.style.top = `${(y0 + size + keyGap).toFixed(2)}px`;
  ctx.free.el.style.top = `${(y0 + size + keyGap + ctx.key.height + tg.gap).toFixed(2)}px`;
  ctx.shock = lib.shockRing(ctx.el, [cx, y0 + size / 2], { peak: 0.4 });
}

function reelsUpdate(ctx, t) {
  const { lib } = ctx;
  const { place } = lib;
  const { lerp } = lib.ease;
  // The splash, a dot-landing before the hit: the finished tile on frame 0, the dot popping on it.
  ctx.mark.at(lib.SPLASH_PHASES.dot[0] + (t + 0.02) * 1000);
  ctx.key.show(t, { at: -0.25, dur: 0.6, stagger: 0.09 });
  ctx.free.show(t, { at: -0.1, dur: 0.5, stagger: 0.08 });
  ctx.shock.pose(t, -0.02);
  const k = Math.floor((t + 1e-6) / BAR);
  if (k >= 1) lib.beatMark(ctx.mark, t - k * BAR, PULSE);
  place(ctx.group, { scale: lerp(1, 1.05, ramp(t, 0, ctx.dur, 0.6)) });
}

// ---- hero card (v2) -------------------------------------------------------------------------------------------------
function cardSetup(ctx) {
  const { lib } = ctx;
  const { h, C } = lib;
  h('div', { style: { position: 'absolute', inset: '0', background: C.desk } }, ctx.el);
  const cy = ctx.params.centreY ?? 540; // the title's centre line (scenes/title.js, the same param): the mark stays where the title put it
  ctx.group = h('div', { style: { position: 'absolute', inset: '0', transformOrigin: `960px ${cy}px` } }, ctx.el);
  const box = h('div', { style: { position: 'absolute', inset: '0' } }, ctx.group);
  ctx.lock = lib.lockup(box, { cx: lib.END_CARD.cx, top: 0, size: SIZE, en: lib.END_CARD.en, zh: lib.END_CARD.zh, copy: ctx.copy.ai });
  const topY = cy - ctx.lock.bottom / 2;
  box.style.transform = `translateY(${topY.toFixed(2)}px)`;
  ctx.free = tagline(lib, ctx, lib.END_CARD.cx, topY + ctx.lock.bottom + lib.END_CARD.tagline.gap, lib.END_CARD.tagline.w);
  ctx.shock = lib.shockRing(ctx.el, [960, topY + SIZE / 2], { peak: 0.4 });
}

function cardUpdate(ctx, t) {
  const { lib } = ctx;
  const { prog, outSoft } = lib.ease;
  // The splash, a dot-landing before the hit: the finished tile on frame 0, the dot popping on it (as the title does).
  ctx.lock.mark.at(lib.SPLASH_PHASES.dot[0] + (t + 0.02) * 1000);
  ctx.lock.wordAt(outSoft(prog(t, -0.1, 0.8)));
  ctx.free.show(t, { at: cueOr(ctx, 'end.trial', BAR / 2), dur: 0.6 });
  ctx.shock.pose(t, -0.02);
  const k = Math.floor((t + 1e-6) / BAR);
  if (k >= 1) lib.beatMark(ctx.lock.mark, t - k * BAR, PULSE);
  // The card goes on at the title's own scale (its last frame, params.scale0) and pushes a little further: one slow, constant move.
  lib.place(ctx.group, { scale: (ctx.params.scale0 ?? 1) + (ctx.params.push ?? 0.03) * ramp(t, 0, ctx.dur, 0.6) });
}

const CARD = Boolean(ACT?.params?.card); // the hero's v2 card: its sound is the Reels' (the chime on the first frame)

const scene = {
  get events() {
    if (cutOf() === 'reels' || CARD) return [{ t: 0, kind: 'chime', label: 'the dot lands on the end line' }];
    const p = plan(cueT);
    return [
      { t: p.fold, kind: 'whoosh', size: 's', label: 'the words fold into lines' },
      { t: p.ai, kind: 'chime', label: 'the dot lands on end.ai: the lockup' },
    ];
  },
  setup: (ctx) => (ctx.portrait ? reelsSetup(ctx) : ctx.params.card ? cardSetup(ctx) : heroSetup(ctx)),
  update: (ctx, t) => (ctx.portrait ? reelsUpdate(ctx, t) : ctx.params.card ? cardUpdate(ctx, t) : heroUpdate(ctx, t)),
};

export default scene;
