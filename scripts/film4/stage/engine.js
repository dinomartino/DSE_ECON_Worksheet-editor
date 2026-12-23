// Film 4's stage (k-1060). window.film.seek(t) renders film time t as a pure function of t: the act whose window holds t is set up
// when it is first asked for (and disposed when it leaves), it poses its own DOM and SVG from its local time in PULSES, every picture
// is decoded and the fonts are settled, and the frame is ready for the renderer's screenshot. The design space is the cut's own
// (?cut=hero 1920×1080, the default; ?cut=reels 1080×1920), scaled to the viewport.
//
// An act is one module in scenes/: its default export is { setup(ctx), update(ctx, p, t) }, p = pulses since the act began. Acts meet with a
// hard cut: what travels across the line (the point, a sheet, the chat box) is drawn at the same place on both sides, and
// tools/seam.mjs checks it. The two music lifts are the only real cuts of the film.
import * as TL from '../timeline.mjs';
import * as lib from './lib/index.js';

const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) ? Number(q.get(k)) : d);
const CUT = TL.CUTS[q.get('cut') ?? 'hero'];
if (!CUT) throw new Error(`unknown cut "${q.get('cut')}" (${Object.keys(TL.CUTS).join(', ')})`);
const DW = CUT.W, DH = CUT.H;
const W = num('w', DW), H = num('h', DH), FPS = num('fps', CUT.FPS);
const K = W / DW;

const root = document.getElementById('film');
document.getElementById('stage').style.cssText = `width:${W}px;height:${H}px`;
root.style.width = `${DW}px`;
root.style.height = `${DH}px`;
root.style.transform = `scale(${K})`;

const errors = [];
addEventListener('error', (e) => errors.push(String(e.error?.stack ?? e.message)));
addEventListener('unhandledrejection', (e) => errors.push(String(e.reason?.stack ?? e.reason)));

const FONTS = [
  ['400 100px Newsreader', 'Econ Studio'], ['500 100px Newsreader', 'Econ'], ['italic 400 100px Newsreader', 'P'],
  ['400 100px Inter', 'Aa'], ['500 100px Inter', 'Aa'], ['600 100px Inter', 'Aa'],
  ['400 100px "Noto Sans CJK HK"', '經濟備課室'],
];
const fontsReady = (async () => {
  await Promise.all(FONTS.map(([font, text]) => document.fonts.load(font, text)));
  for (const [font] of FONTS.slice(0, 1)) if (!document.fonts.check(font)) errors.push(`font not loaded: ${font}`);
  await document.fonts.ready;
})();

const defs = new Map();
const moduleOf = (name) => {
  if (!defs.has(name)) defs.set(name, import(`./scenes/${name}.js`).then((m) => m.default));
  return defs.get(name);
};
const infoOf = (id) => CUT.SCENES.find((s) => s.id === id);

async function createSlot(id) {
  await fontsReady;
  const info = infoOf(id);
  const def = await moduleOf(info.module);
  const el = lib.h('div', { class: 'scene', 'data-scene': id }, root);
  const pending = [];
  const used = new Set();
  const ctx = {
    id, el, lib, tl: TL, info, cut: CUT.id, portrait: DH > DW, W: DW, H: DH, fps: FPS,
    from: info.from, to: info.to, dur: info.to - info.from, pulses: info.pulses, PULSE: TL.PULSE,
    /** hero ? a : b */
    pick: (a, b) => (DH > DW ? b : a),
    shots: info.shots,
    k: () => root.getBoundingClientRect().width / DW,
    load: { still: (sid) => { used.add(sid); return `/assets/stills/${sid}.png`; } },
    decode: (img) => { pending.push(img.decode().catch(() => { errors.push(`picture not loaded: ${img.src}`); })); },
    /** A statement of this act (timeline.mjs `words`), laid out by `o`; its .update(p) keeps the timeline's in and out. `o.en`: the
     *  same words with the line breaks ("\n") this place needs. */
    words(key, o = {}) {
      const w = info.words.find((x) => x.key === key), flat = (x) => x.replace(/\s+/g, ' ');
      if (!w) throw new Error(`${CUT.id}/${id}: no words "${key}" in timeline.mjs`);
      if (o.en && flat(o.en) !== flat(TL.COPY[key].en)) throw new Error(`${CUT.id}/${id}: "${flat(o.en)}" is not the copy of "${key}" in timeline.mjs`);
      const b = lib.say(ctx, { ...TL.COPY[key], ...(o.en ? { en: o.en } : {}), ...(o.only === 'en' ? { zh: '' } : {}) }, o);
      return { ...b, at: w.in, out: w.out, update: (p) => b.show(p, { at: w.in, out: w.out }) };
    },
    /** Pulses at which the point presses something (timeline.mjs `presses`). */
    presses: info.presses,
    /** When a named moment lands (timeline.mjs `beats`), in pulses: the scene and the sound pass read the same number. */
    beat(name) {
      const n = info.beats?.[name];
      if (n == null) throw new Error(`${CUT.id}/${id}: no beat "${name}" in timeline.mjs`);
      return n;
    },
    /** Where the point is now: scenes set it on every update; film.point() and the seam check read it. */
    pt: null,
    used,
  };
  await def.setup(ctx);
  await Promise.all(pending);
  return { id, info, def, ctx, el };
}

const slots = new Map();
const slotFor = (id) => {
  if (!slots.has(id)) slots.set(id, createSlot(id));
  return slots.get(id);
};
const raf2 = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

async function doSeek(t) {
  const [id] = CUT.sceneAt(t);
  for (const [other, slot] of slots) {
    if (other === id) continue;
    slots.delete(other);
    (await slot).el.remove();
  }
  if (id) {
    const s = await slotFor(id);
    s.ctx.pt = null;
    s.def.update(s.ctx, (t - s.info.from) / TL.PULSE, t - s.info.from);
  }
  await raf2();
  if (errors.length) throw new Error(errors.join('\n'));
  return { t, scenes: id ? [id] : [] };
}

let chain = Promise.resolve();
function seek(t) {
  const run = chain.then(() => doSeek(t));
  chain = run.catch(() => {});
  return run;
}

/** Every act set up once: which stills it uses, whether they load, what words it holds (the doctor reads this). */
async function inventory() {
  const out = [];
  for (const info of CUT.SCENES) {
    const slot = await createSlot(info.id);
    out.push({ id: info.id, stills: [...slot.ctx.used], words: [...slot.el.querySelectorAll('.tx')].map((e) => e.fit) });
    slot.el.remove();
  }
  return out;
}

/** The text blocks on screen now, in the cut's own px: fit data, reveal, line widths and bounds. */
function text() {
  const out = [];
  for (const el of root.querySelectorAll('.tx')) {
    if (!el.fit) continue;
    const spans = [...el.querySelectorAll('.ln .i')].filter((s) => s.textContent);
    const shown = el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const r = spans.map((s) => s.getBoundingClientRect()).reduce((u, b) => ({ l: Math.min(u.l, b.left), t: Math.min(u.t, b.top), r: Math.max(u.r, b.right), b: Math.max(u.b, b.bottom) }), { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity });
    out.push({ ...el.fit, scene: el.closest('.scene')?.dataset.scene, revealed: shown && el.dataset.revealed === '1', widths: spans.map((s) => s.offsetWidth), box: { l: r.l / K, t: r.t / K, r: r.r / K, b: r.b / K } });
  }
  return out;
}

/** What a teacher has to read now, besides the statements: every visible [data-read] picture and its box in the cut's own px. */
function reads() {
  const out = [];
  for (const el of root.querySelectorAll('[data-read]')) {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    out.push({ scene: el.closest('.scene')?.dataset.scene, what: el.dataset.read, l: r.left / K, t: r.top / K, r: r.right / K, b: r.bottom / K });
  }
  return out;
}

/** The cues (timeline.mjs) plus the events the acts themselves declare ({ p, kind, label }), film time: the sound pass reads these. */
async function events() {
  const out = CUT.CUES.map((c) => ({ ...c, source: 'cue' }));
  for (const info of CUT.SCENES) {
    const def = await moduleOf(info.module);
    const list = typeof def.events === 'function' ? def.events(CUT.id, info) : def.events ?? [];
    for (const e of list) out.push({ ...e, t: info.from + e.p * TL.PULSE, source: 'scene', scene: info.id });
  }
  return out.sort((a, b) => a.t - b.t);
}

const ready = (async () => { await fontsReady; await raf2(); })();

window.film = {
  ready: () => ready, cut: CUT.id, fps: FPS, duration: CUT.DURATION, frames: Math.round(CUT.DURATION * FPS),
  size: { w: W, h: H }, design: { w: DW, h: DH },
  seek, events, inventory, text, reads,
  missing: async () => [],
  /** The point now: { scene, x, y, k } in the cut's px, or null when the act has none on screen. */
  point: () => { const el = root.querySelector('.scene'); const s = [...slots.values()].at(-1); return el && s ? Promise.resolve(s).then((x) => (x.ctx.pt ? { scene: x.id, ...x.ctx.pt } : null)) : null; },
  errors: () => errors.slice(),
  scenesAt: (t) => CUT.sceneAt(t),
  gpu: () => ({ renderer: 'DOM/SVG (no WebGL)', vendor: 'n/a' }),
};
