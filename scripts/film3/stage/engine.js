// Film 3's 2D stage (FILM.md §7). window.film.seek(t) renders film time t as a pure
// function of t: the scenes whose windows hold t are set up lazily (and disposed when they
// leave), each updates its own DOM/SVG layer from its local time, the transition between two
// scenes is posed here, clips decode the exact frames asked for, fonts settle, and the frame
// is ready for the renderer's screenshot. The design space is the cut's own (?cut=hero 1920×1080,
// the default; ?cut=reels 1080×1920), scaled to the viewport.
import * as TL from '../timeline.mjs';
import { asset, assetUrl } from '../assets.mjs';
import * as lib from './lib/index.js';
import { ClipPlayer, PlaceholderClip, loadClipMeta, placedEvents } from './lib/clip.js';
import { clamp, lerp, prog, inOutSoft, outSoft, spring } from './lib/ease.js';
import { f } from './lib/tween.js';

const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) ? Number(q.get(k)) : d);
const CUT = TL.CUTS[q.get('cut') ?? 'hero'];
if (!CUT) throw new Error(`unknown cut "${q.get('cut')}" (${Object.keys(TL.CUTS).join(', ')})`);
const W = num('w', CUT.W);
const H = num('h', CUT.H);
const FPS = num('fps', CUT.FPS);
const DW = CUT.W, DH = CUT.H;

// ?lab=<id>&labdur=<s>: render one scene file (e.g. scenes/_lab.js, not in the timeline) alone
// from 0 s, for trying lib pieces (camera sizes, re-ink lifts) without touching the film.
const LAB = q.get('lab');
const LAB_INFO = LAB && { id: LAB, from: 0, to: num('labdur', 8), bars: [0, 0], in: { type: 'cut' } };
const SC = LAB
  ? { list: [LAB_INFO], at: (t) => (t >= 0 && t < LAB_INFO.to ? [LAB] : []), window: () => ({ start: 0, end: LAB_INFO.to, from: 0, to: LAB_INFO.to }) }
  : { list: CUT.SCENES, at: CUT.sceneAt, window: CUT.sceneWindow };

const root = document.getElementById('film');
const fx = document.getElementById('fx');
document.getElementById('stage').style.cssText = `width:${W}px;height:${H}px`;
for (const el of [root, fx]) {
  el.style.width = `${DW}px`;
  el.style.height = `${DH}px`;
  el.style.transform = `scale(${W / DW})`;
}
fx.setAttribute('viewBox', `0 0 ${DW} ${DH}`);

const errors = [];
addEventListener('error', (e) => errors.push(String(e.error?.stack ?? e.message)));
addEventListener('unhandledrejection', (e) => errors.push(String(e.reason?.stack ?? e.reason)));

// ---- fonts: every face loaded before any scene measures text ---------------------------
const FONTS = [
  ['400 100px Newsreader', 'Econ Studio'],
  ['400 100px Inter', 'Aa'],
  ['500 100px Inter', 'Aa'],
  ['600 100px Inter', 'Aa'],
  ['300 100px "PingFang HK"', '經濟備課室中文'], // 中文 inside serif headlines (lib/type.js)
  ['400 100px "PingFang HK"', '經濟備課室'],
  ['500 100px "PingFang HK"', '經濟備課室'],
];
const fontsReady = (async () => {
  await Promise.all(FONTS.map(([font, text]) => document.fonts.load(font, text)));
  for (const [font] of FONTS.slice(0, 2)) if (!document.fonts.check(font)) errors.push(`font not loaded: ${font}`);
  await document.fonts.ready;
})();

// ---- scenes ---------------------------------------------------------------------------
const defs = new Map();
const sceneDef = (name) => {
  if (!defs.has(name)) defs.set(name, import(`./scenes/${name}.js`).then((m) => m.default));
  return defs.get(name);
};
const infoOf = (id) => SC.list.find((s) => s.id === id);

function assetFor(id, scene, kind) {
  const a = asset(id);
  if (!LAB && !a.scenes?.includes(scene)) throw new Error(`asset "${id}" is not registered for scene ${scene} (assets.mjs)`);
  if ((kind === 'clip') !== (a.kind === 'clip')) throw new Error(`asset "${id}" is a ${a.kind}, not a ${kind}`);
  return a;
}

async function createSlot(id, { dry = false } = {}) {
  await fontsReady;
  const info = infoOf(id);
  const def = await sceneDef(info.module ?? id); // an act's scene file: its `module` (timeline.mjs), default its id
  // The engine poses `wrap` (transitions: transform, clip, opacity); the scene owns `el`.
  const wrap = lib.h('div', { class: 'slot', 'data-slot': id }, root);
  const el = lib.h('div', { class: 'scene', 'data-scene': id }, wrap);
  const res = { clips: [], disposers: [] };
  const placements = [];
  const ctx = {
    id, el, dry, lib, tl: TL,
    cut: CUT.id, portrait: DH > DW, params: info.params ?? {},
    W: DW, H: DH, fps: FPS,
    from: info.from, to: info.to, dur: info.to - info.from, window: SC.window(id),
    PULSE: TL.PULSE, BEAT: TL.BEAT, BAR: TL.BAR,
    /** Scene-local seconds of pulse / beat / bar n counted from the scene's start. */
    pulse: (n) => n * TL.PULSE,
    beat: (n) => n * TL.BEAT,
    bar: (n) => n * TL.BAR,
    copy: TL.COPY[info.copy ?? id] ?? {},
    /** Scene-local seconds of cue `cueId` (this cut's cues). */
    cue: (cueId) => CUT.cueAt(cueId) - info.from,
    onDispose: (fn) => res.disposers.push(fn),
    load: {
      /** A clip player for asset `assetId` in box { x, y, w, h } of `parent` (default ctx.el). */
      // A clip that is not in the footage store yet becomes a labelled placeholder (same interface),
      // so a scene can be laid out and rendered as a still before the capture exists; film.missing()
      // lists them and render.mjs refuses to make a final video while any is missing.
      clip: async (assetId, box = {}, parent = el) => {
        const a = assetFor(assetId, id, 'clip');
        let c;
        try {
          const meta = await loadClipMeta(assetId, assetUrl(a));
          c = new ClipPlayer(meta, `${assetUrl(a)}/`, parent, box);
        } catch {
          c = new PlaceholderClip(assetId, parent, box);
        }
        res.clips.push(c);
        return c;
      },
      url: (assetId) => assetUrl(assetFor(assetId, id, 'image')),
    },
    /** Declare a clip use: clip time `from` plays at scene time `at`, at `rate`, for `dur`. */
    placeClip(assetId, p = {}) {
      assetFor(assetId, id, 'clip');
      placements.push({ name: assetId, at: 0, from: 0, rate: 1, ...p });
    },
    placements,
    /** lib/camera.js declares its shot list here (the doctor's shot-size budget). */
    registerShots(name, list, problems = []) {
      shots.push(...list.map((s) => ({ ...s, rig: name })));
      shotProblems.push(...problems.map((p) => `${name}: ${p}`));
    },
  };
  const shots = [], shotProblems = [];
  ctx.shotList = shots;
  ctx.shotProblems = shotProblems;
  await def.setup?.(ctx);
  return { id, info, def, ctx, res, el, wrap };
}

function disposeSlot(slot) {
  try {
    slot.def.dispose?.(slot.ctx);
  } catch (e) {
    errors.push(`dispose ${slot.id}: ${e.stack ?? e}`);
  }
  for (const fn of slot.res.disposers) fn();
  for (const c of slot.res.clips) c.dispose();
  slot.wrap.remove();
}

const slots = new Map();
const slotFor = (id) => {
  if (!slots.has(id)) slots.set(id, createSlot(id));
  return slots.get(id);
};

// ---- transitions (FILM.md §5): cut, push, dot-iris ----------------------------------------
const irisDot = lib.s('circle', { r: 0, fill: lib.C.markBlue }, fx);
const irisRing = lib.s('circle', { r: 0, fill: 'none', stroke: lib.C.markBlue }, fx);

// A slot is hidden with opacity, never visibility: a descendant that lib show() set to
// visibility: visible would ignore a hidden ancestor and leak into the other act.
const hide = (wrap) => (wrap.style.opacity = '0');

function resetPose(wrap) {
  wrap.style.transform = 'none';
  wrap.style.clipPath = 'none';
  wrap.style.opacity = '1';
}

function pose(active, t) {
  irisDot.style.visibility = 'hidden';
  irisRing.style.visibility = 'hidden';
  active.forEach((s, i) => {
    resetPose(s.wrap);
    s.wrap.style.zIndex = String(i + 1);
  });
  if (active.length < 2) return;
  const [A, B] = active;
  const tr = B.info.in ?? { type: 'cut' };
  const d = 2 * TL.halfIn(B.info) || 1e-6;
  const p = clamp((t - (B.info.from - d / 2)) / d);
  if (tr.type === 'push') {
    const e = inOutSoft(p);
    const [ax, ay] = tr.dir === 'up' ? [0, -DH] : [-DW, 0];
    A.wrap.style.transform = `translate(${f(ax * e, 2)}px, ${f(ay * e, 2)}px)`;
    B.wrap.style.transform = `translate(${f(-ax * (1 - e), 2)}px, ${f(-ay * (1 - e), 2)}px)`;
  } else if (tr.type === 'iris') {
    // The dot grows on A (a spring), then opens into B as a circle that covers the frame.
    const [cx, cy] = tr.at ?? [DW / 2, DH / 2];
    const R = Math.hypot(Math.max(cx, DW - cx), Math.max(cy, DH - cy)) + 4;
    const r0 = 44;
    const grow = spring(clamp(p / 0.35));
    const open = inOutSoft(clamp((p - 0.3) / 0.7));
    const r = r0 + (R - r0) * open;
    if (open <= 0) {
      hide(B.wrap);
      irisDot.setAttribute('cx', cx);
      irisDot.setAttribute('cy', cy);
      irisDot.setAttribute('r', f(r0 * grow, 2));
      irisDot.style.visibility = 'visible';
    } else {
      // A path, not circle(): Chrome's compositor erased everything outside a circle() clip
      // whose box overhangs the slot on every side (transparent corners in the screenshot).
      const rr = f(r, 2);
      B.wrap.style.clipPath = `path('M ${f(cx - r, 2)} ${cy} a ${rr} ${rr} 0 1 0 ${f(2 * r, 2)} 0 a ${rr} ${rr} 0 1 0 ${f(-2 * r, 2)} 0 Z')`;
      irisRing.setAttribute('cx', cx);
      irisRing.setAttribute('cy', cy);
      irisRing.setAttribute('r', f(r, 2));
      irisRing.setAttribute('stroke-width', f(10 * (1 - open), 3));
      irisRing.style.visibility = open < 1 ? 'visible' : 'hidden';
    }
  } else if (tr.type === 'axis') {
    // The wipe edge travels 1920 → 96 over the 2 pulses before the bar: the new act right of it.
    if (t >= B.info.from) hide(A.wrap);
    else B.wrap.style.clipPath = `inset(0px 0px 0px ${f(axisWipeX(t, B.info.from), 2)}px)`;
  } else hide(t >= B.info.from ? A.wrap : B.wrap);
}

// ---- the axis chapter (FILM.md §5): the frame draws the mark's axes between two acts ------
// Six pulses, from the bar line B: B-2..B0 a 4 px ink stroke wipes 1920 → 96 (inOutSoft), the
// blue dot (r 9) riding its top, one ring rippling out of it as it lands (B0..B+2, r 9 → 40); B0..B+1.5 the horizontal axis draws 96 → 1824 along y 1008
// (outSoft); the chapter LABEL (COPY.chapters[id]) sits on the axis at x 120: in B+0.25..B+0.5,
// fully visible B+0.5..B+3.5 (3 pulses, 1.33 s), out B+3.5..B+4 as the axis under it leaves;
// B+2.5..B+4 both strokes retract into the origin (inOutSoft) and the dot travels to
// `in.dotTo` (or rides the vertical down); it shrinks away B+3.5..B+4. CH = timeline.mjs AXIS_CHAPTER (pulses from B; scenes read it too).
const CH = TL.AXIS_CHAPTER;
const AX = lib.layout.AXES;
const chV = lib.s('line', { stroke: lib.C.ink, 'stroke-width': 4, 'stroke-linecap': 'round' }, fx);
const chH = lib.s('line', { stroke: lib.C.ink, 'stroke-width': 4, 'stroke-linecap': 'round' }, fx);
const chDot = lib.s('circle', { r: 0, fill: lib.C.markBlue }, fx);
const chRing = lib.s('circle', { r: 0, fill: 'none', stroke: lib.C.markBlue }, fx);
const DOT_R = 9; // the chapter dot, px (story review: 6 read as a speck)
const RING = { r: [DOT_R, 40], pulses: 2, opacity: 0.55, width: 3 }; // one ripple as the vertical lands (B0)
const fxh = lib.h('div', { style: { position: 'absolute', left: 0, top: 0, width: `${DW}px`, height: `${DH}px`, transformOrigin: '0 0', transform: `scale(${W / DW})`, pointerEvents: 'none', zIndex: 101 } }, document.getElementById('stage'));
const chLabels = new Map();
const axisWipeX = (t, B) => lerp(DW, AX.x, inOutSoft(prog(t, B - 2 * TL.PULSE, B)));

function chapter(t) {
  const P = TL.PULSE;
  for (const el of [chV, chH, chDot, chRing]) el.style.visibility = 'hidden';
  for (const l of chLabels.values()) l.show(0);
  const s = SC.list.find((x) => x.in?.type === 'axis' && t >= x.from + CH.wipe[0] * P && t < x.from + CH.end * P);
  if (!s) return;
  const B = s.from;
  const at = ([a, b]) => [B + a * P, B + b * P];
  const back = inOutSoft(prog(t, ...at(CH.back))); // the retract
  const x = t < B ? axisWipeX(t, B) : AX.x;
  const top = lerp(AX.top, AX.y, back);
  const right = t < B ? AX.x : lerp(lerp(AX.x, AX.right, outSoft(prog(t, ...at(CH.draw)))), AX.x, back);
  const attrs = (el, a) => Object.entries(a).forEach(([k, v]) => el.setAttribute(k, f(v, 2)));
  if (AX.y - top > 0.5) {
    attrs(chV, { x1: x, y1: top, x2: x, y2: AX.y });
    chV.style.visibility = 'visible';
  }
  if (right - AX.x > 0.5) {
    attrs(chH, { x1: AX.x, y1: AX.y, x2: right, y2: AX.y });
    chH.style.visibility = 'visible';
  }
  const to = s.in.dotTo;
  const travel = to ? back : 0;
  const [dx, dy] = [lerp(x, to?.[0] ?? x, travel), lerp(top, to?.[1] ?? top, travel)];
  const r = DOT_R * spring(clamp(prog(t, B - 2 * P, B - 1.5 * P))) * (1 - inOutSoft(prog(t, ...at(CH.dotOut))));
  if (r > 0.05) {
    attrs(chDot, { cx: dx, cy: dy, r });
    chDot.style.visibility = 'visible';
  }
  // The landing: one soft ring runs out of the dot where the vertical comes to rest (x 96, B0).
  const ring = prog(t, B, B + RING.pulses * P);
  if (ring > 0 && ring < 1) {
    const k = outSoft(ring);
    attrs(chRing, { cx: AX.x, cy: AX.top, r: lerp(RING.r[0], RING.r[1], k), 'stroke-width': RING.width * (1 - 0.5 * k), opacity: RING.opacity * (1 - k) });
    chRing.style.visibility = 'visible';
  }
  if (!chLabels.has(s.id)) {
    const c = TL.COPY.chapters?.[s.id] ?? { en: '', zh: '' };
    chLabels.set(s.id, lib.label(fxh, { ...lib.LABEL, en: c.en, zh: c.zh, x: 120, y: 984 }));
  }
  chLabels.get(s.id).show(outSoft(prog(t, ...at(CH.labelIn))) - inOutSoft(prog(t, ...at(CH.labelOut))));
}

const raf2 = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

async function doSeek(t) {
  const ids = SC.at(t);
  for (const [id, pending] of slots) {
    if (ids.includes(id)) continue;
    slots.delete(id);
    disposeSlot(await pending);
  }
  const active = [];
  for (const id of ids) active.push(await slotFor(id));
  for (const el of root.children) if (!active.some((s) => s.wrap === el)) hide(el);
  for (const s of active) s.def.update?.(s.ctx, t - s.info.from);
  for (const s of active) await Promise.all(s.res.clips.map((c) => c.flush()));
  pose(active, t);
  chapter(t);
  await document.fonts.ready;
  await raf2();
  if (errors.length) throw new Error(errors.join('\n'));
  return { t, scenes: ids };
}

let chain = Promise.resolve();
function seek(t) {
  const run = chain.then(() => doSeek(t));
  chain = run.catch(() => {});
  return run;
}

// ---- events and doctor probes -------------------------------------------------------
async function forEachDry(fn) {
  for (const info of SC.list) {
    const slot = await createSlot(info.id, { dry: true });
    try {
      await fn(info, slot);
    } finally {
      disposeSlot(slot);
    }
  }
}

/** Cues + scene events + placed clip events, film time, sorted (the SFX pass reads these). */
async function events() {
  const out = CUT.CUES.map((c) => ({ ...c, source: 'cue' }));
  await forEachDry(async (info, slot) => {
    const win = SC.window(info.id);
    for (const e of slot.def.events ?? []) out.push({ ...e, t: info.from + e.t, source: 'scene', scene: info.id });
    for (const p of slot.ctx.placements) {
      let meta;
      try {
        meta = await loadClipMeta(p.name, assetUrl(asset(p.name)));
      } catch {
        out.push({ t: info.from + p.at, kind: 'missing-clip', clip: p.name, source: 'clip', scene: info.id });
        continue;
      }
      for (const e of placedEvents(meta, p, info.from)) if (e.t >= win.start && e.t < win.end) out.push({ ...e, source: 'clip', scene: info.id });
    }
  });
  // A cue with `replaces: { scene, label }` is that scene event's sound, retimed: the scene
  // events whose label starts with `label` go silent. `replaced` counts them (sfx.mjs warns at 0).
  for (const c of out.filter((x) => x.source === 'cue' && x.replaces)) {
    const hit = (e) => e.source === 'scene' && e.scene === c.replaces.scene && String(e.label ?? '').startsWith(c.replaces.label);
    c.replaced = out.filter(hit).length;
    for (let i = out.length - 1; i >= 0; i--) if (hit(out[i])) out.splice(i, 1);
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Ids of the registered clips that cannot be loaded (no <store>/<path>.json), for the scenes that place them. */
async function missing() {
  const ids = new Set();
  await forEachDry(async (info, slot) => {
    for (const p of slot.ctx.placements) {
      try {
        await loadClipMeta(p.name, assetUrl(asset(p.name)));
      } catch {
        ids.add(p.name);
      }
    }
  });
  return [...ids];
}

/** Every clip placement: scene, clip id, and its window. */
async function placements() {
  const out = [];
  await forEachDry((info, slot) => {
    const win = SC.window(info.id);
    for (const p of slot.ctx.placements) {
      const dur = Math.min(p.dur ?? Infinity, win.end - (info.from + p.at));
      out.push({ scene: info.id, clip: p.name, at: p.at, from: p.from, rate: p.rate, dur });
    }
  });
  return out;
}

/** Every declared camera shot (lib/camera.js), film seconds, clipped to its scene's window. */
async function shots() {
  const out = [], problems = [];
  await forEachDry((info, slot) => {
    const win = SC.window(info.id);
    problems.push(...slot.ctx.shotProblems.map((p) => `${info.id}: ${p}`));
    for (const s of slot.ctx.shotList) {
      const from = Math.max(win.start, info.from + s.at), to = Math.min(win.end, info.from + s.end);
      if (to > from) out.push({ scene: info.id, rig: s.rig, from, to, size: s.size, to_size: s.to, moveAt: info.from + s.moveAt });
    }
  });
  return { shots: out, problems };
}

/** The text blocks on screen now, design px: fit data, reveal, line widths and bounds. */
function text() {
  const k = W / DW;
  const out = [];
  for (const el of root.querySelectorAll('.tx')) {
    if (!el.fit) continue;
    const spans = [...el.querySelectorAll('.ln .i')].filter((s) => s.textContent);
    const shown = el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const r = spans.map((s) => s.getBoundingClientRect()).reduce((u, b) => ({
      l: Math.min(u.l, b.left), t: Math.min(u.t, b.top), r: Math.max(u.r, b.right), b: Math.max(u.b, b.bottom),
    }), { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity });
    out.push({
      ...el.fit,
      scene: el.closest('.scene')?.dataset.scene,
      revealed: shown && el.dataset.revealed === '1',
      widths: spans.map((s) => s.offsetWidth),
      lines: spans.map((s) => s.textContent),
      box: { l: r.l / k, t: r.t / k, r: r.r / k, b: r.b / k },
    });
  }
  return out;
}

const ready = (async () => {
  await fontsReady;
  await raf2();
})();

window.film = {
  ready: () => ready,
  cut: CUT.id,
  fps: FPS,
  duration: CUT.DURATION,
  frames: Math.round(CUT.DURATION * FPS),
  size: { w: W, h: H },
  design: { w: DW, h: DH },
  seek,
  events,
  missing,
  placements,
  shots,
  text,
  errors: () => errors.slice(),
  scenesAt: (t) => SC.at(t),
  // No WebGL: the DOM stage needs no GPU (v1's chrome.mjs asks for this).
  gpu: () => ({ renderer: 'DOM/SVG (no WebGL)', vendor: 'n/a' }),
};
