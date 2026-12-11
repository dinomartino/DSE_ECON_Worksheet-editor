// Film 3's timeline (FILM.md §7): pure data, browser-safe (the stage imports it too). Two cuts of
// one story, the HERO (16:9, 1920×1080, 60 fps, 88 s) and the REELS cut (9:16, 1080×1920, 30 fps,
// 44 s), each a list of acts on the bar lines of the music's verified beat grid (music.mjs).
//
// TARGET SECONDS, SNAPPED TO BARS. A storyboard line says where an act should start in seconds of the
// target film (hero 0 / 12 / 28 …, FILM.md §3); snapToBars() is the one place those seconds become bar
// lines. Everything is measured from the LIFT (the moment the music lifts and the first draft lands):
// an act starts on the bar line nearest `lift + (at − liftAt)`. So swapping the track changes music.mjs
// (the grid, each cut's offset, its liftBar) and nothing here: the acts move with the lift, the film
// still ends on the half-bar line nearest its `length`. To move a cut, change the target seconds, never
// type a bar number.
//
// Time is film seconds. Music time = film time + the cut's offset. Units: pulse (the eighth) for
// accents and cuts, beat (the quarter), bar. The module exports the HERO's values at top level (so the
// audio and motion tools read it as film 2's did) and both cuts as CUTS.hero / CUTS.reels.
import { MUSIC } from './music.mjs';
import { asset } from './assets.mjs';

export { MUSIC };
/** The verified beat grid of MUSIC (the copy tools/beatgrid.mjs makes; a PLACEHOLDER until a track is picked). */
export const GRID = (await import(`./beatgrid.${MUSIC.slug}.json`, { with: { type: 'json' } })).default;

export const BPM = GRID.bpm; // quarter notes
export const BEAT = GRID.beat; // quarter note
export const PULSE = BEAT / 2; // the eighth: the unit for accents and cuts
export const BAR = GRID.beatsPerBar * BEAT;

const r6 = (t) => Math.round(t * 1e6) / 1e6;

/** The grid lines of a cut whose film second 0 is track second `offset` (a bar line of the track). */
function gridAt(offset) {
  const T0 = GRID.firstDownbeat - offset; // film time of bar 0
  const unit = { pulse: PULSE, beat: BEAT, bar: BAR };
  return {
    T0,
    /** Film time of pulse n (pulse 0 = the first downbeat; n may be negative). */
    pulse: (n) => r6(T0 + n * PULSE),
    /** Film time of beat n (quarter note). */
    beat: (n) => r6(T0 + n * BEAT),
    /** Film time of bar line n (1.5 is a half-bar line). */
    bar: (n) => r6(T0 + n * BAR),
    /** The grid line nearest film time t (unit 'pulse' | 'beat' | 'bar'). */
    snap: (t, u = 'pulse') => r6(T0 + Math.round((t - T0) / unit[u]) * unit[u]),
  };
}

/**
 * The bar line of each act: the first act starts at film 0, every later one on the bar line nearest
 * `liftT + (at − liftAt)` (liftT = the film time of the lift's bar line). Throws when two acts would
 * land on the same bar: the storyboard does not fit this grid (a track with bars that long).
 */
export function snapToBars(g, liftT, liftAt, acts) {
  const bars = acts.map((a, i) => (i === 0 ? Math.round(-g.T0 / BAR) : Math.round((liftT + (a.at - liftAt) - g.T0) / BAR)));
  bars.forEach((b, i) => {
    if (i && b <= bars[i - 1]) throw new Error(`timeline: acts "${acts[i - 1].id}" and "${acts[i].id}" land on the same bar line (${b}): the bars are too long for this storyboard`);
  });
  return bars;
}

/** A transition with no duration: a cut or a match cut. */
export const isCut = (s) => !s?.in || s.in.type === 'cut' || s.in.type === 'match';
/** Half the transition into scene `s`, in seconds (0 for a cut). */
export const halfIn = (s) => (isCut(s) ? 0 : ((s.in.pulses ?? 2) * PULSE) / 2);

// ---- the storyboards -------------------------------------------------------------------------
// An act: { id, at (target s), module (stage/scenes/<module>.js), params, copy (COPY key, default the
// id), in (transition into it, default a cut), declare(k) → { cuts, ui, holds, alive } }. k = { from,
// to, liftT, p(n) (film time n pulses after `from`) }; `cuts` = the act's intended hard changes inside
// it (film s, on pulses), `ui` = clicks in the footage whose response is an instant change, `holds` =
// [from, to] film s where a still picture is meant, `alive` = [[from, to], …] where a slow drift is
// meant (tools/motion-check.mjs exempts all of them; a flag elsewhere is a bug).
// `stub` acts (scenes/stub.js) show their COPY on cream with a PLACEHOLDER eyebrow until they are built.
const AI = asset('ai-write-mc').moments;
/** Film seconds the AI clip's footage lasts after the reply, i.e. after the lift. */
const TAIL = AI.end - AI.reply;

const HERO = {
  id: 'hero', W: 1920, H: 1080, FPS: 60, length: 88, liftAt: 36, track: MUSIC,
  acts: [
    { id: 'cold', at: 0, module: 'stub' }, // the pain, then the dot (stage 2, with the track)
    { id: 'build', at: 12, module: 'stub' },
    { id: 'ask', at: 28, module: 'stub' }, // the dot becomes ✦
    { id: 'breath', at: 32, module: 'reveal', params: { keys: ['ask'] } }, // the request typed, sent, "Working…"
    { id: 'r1', at: 36, module: 'reveal', params: { keys: ['head', 'trust'] }, // THE LIFT: the draft lands, Accept (r1.sub waits for the bilingual take, stage 3)
      declare: (k) => ({ alive: k.liftT + TAIL < k.to ? [[r6(k.liftT + TAIL), k.to]] : [] }) }, // the footage ends: the last frame drifts
    { id: 'r2', at: 44, module: 'stub' }, // long questions with their marking schemes
    { id: 'r3', at: 52, module: 'stub' }, // wording that reads like the exam
    { id: 'r4', at: 60, module: 'stub' }, // diagrams
    { id: 'r5', at: 68, module: 'stub' }, // a new explanation, credits
    { id: 'title', at: 76, module: 'stub' },
    { id: 'end', at: 80, module: 'stub' }, // the Word-file coda, less formatting / more teaching, the end card
  ],
  cues: (k) => [
    { id: 'r1.lift', t: k.liftT, kind: 'accent', sfx: 'impact', note: 'THE LIFT: the proposal lands as the music lifts (the kit’s bloom leads into the bar)' },
    { id: 'title.in', t: k.at.title, kind: 'accent', note: 'the title card' },
    { id: 'end.in', t: k.at.end, kind: 'accent', note: 'the end card' },
  ],
};

const REELS = {
  id: 'reels', W: 1080, H: 1920, FPS: 30, length: 44, liftAt: 4.8, track: MUSIC.reels,
  acts: [
    { id: 'hook', at: 0, module: 'reveal', params: { keys: ['pain'], captionAt: -1 } }, // the pain line over the request being typed: already up on frame 0
    { id: 'breath', at: 2, module: 'reveal', params: { keys: ['ask'] } }, // "What if you just asked": Send, "Working…"
    { id: 'r1', at: 4.8, module: 'reveal', params: { keys: ['trust'] } }, // THE LIFT: the draft lands, Accept ("accept 4–8")
    { id: 'r2', at: 8, module: 'stub' },
    { id: 'r3', at: 16, module: 'stub' },
    { id: 'r4', at: 24, module: 'stub' },
    { id: 'r5', at: 32, module: 'stub' },
    { id: 'title', at: 36, module: 'stub' },
    { id: 'end', at: 40, module: 'stub' }, // the end line, the same words as the hero's end card
  ],
  cues: (k) => [
    { id: 'hook.hit', t: 0, kind: 'accent', grid: false, note: 'the kit’s hit on frame 0: the pain line lands (its sound is chosen with the track)' },
    { id: 'r1.lift', t: k.liftT, kind: 'accent', sfx: 'impact', note: 'THE LIFT: the proposal lands as the music lifts' },
    { id: 'title.in', t: k.at.title, kind: 'accent', note: 'the title card' },
    { id: 'end.in', t: k.at.end, kind: 'accent', note: 'the end card' },
  ],
};

/** Builds one cut's scenes, cues and lookups from its storyboard and the music's grid. */
function buildCut(def) {
  const { offset, liftBar } = def.track;
  const g = gridAt(offset);
  const liftT = g.bar(liftBar);
  const bars = snapToBars(g, liftT, def.liftAt, def.acts);
  const END_BAR = Math.round((2 * (def.length - g.T0)) / BAR) / 2; // the nearest half-bar line to the target length
  const DURATION = g.bar(END_BAR);
  if (!(END_BAR > bars[bars.length - 1])) throw new Error(`timeline: the ${def.id} cut ends (bar ${END_BAR}) before its last act starts (bar ${bars[bars.length - 1]})`);

  const SCENES = def.acts.map((act, i) => {
    const from = i === 0 ? 0 : g.bar(bars[i]);
    const to = i === def.acts.length - 1 ? DURATION : g.bar(bars[i + 1]);
    const k = { from, to, liftT, p: (n) => r6(from + n * PULSE) };
    const { declare, at: target, ...rest } = act;
    return { module: act.id, params: {}, in: { type: 'cut' }, ...rest, target, bars: [bars[i], i === def.acts.length - 1 ? END_BAR : bars[i + 1]], from, to, ...(declare?.(k) ?? {}) };
  });
  const startOf = Object.fromEntries(SCENES.map((s) => [s.id, s.from]));

  const sceneWindow = (id) => {
    const i = SCENES.findIndex((s) => s.id === id);
    if (i < 0) throw new Error(`no scene ${id}`);
    const s = SCENES[i];
    return { start: r6(Math.max(0, s.from - halfIn(s))), end: r6(Math.min(DURATION, s.to + halfIn(SCENES[i + 1]))), from: s.from, to: s.to };
  };
  const sceneAt = (t) => SCENES.filter((s) => {
    const w = sceneWindow(s.id);
    return t >= w.start && t < w.end;
  }).map((s) => s.id);

  const CUES = def.cues({ liftT, at: startOf }).sort((x, y) => x.t - y.t);
  const cueAt = (id) => {
    const c = CUES.find((x) => x.id === id);
    if (!c) throw new Error(`no cue ${id}`);
    return c.t;
  };

  const SECTIONS = GRID.sections.map((x) => ({ ...x, t: r6(x.t - offset) }));
  const tail = SECTIONS.find((x) => x.label === 'tail')?.t ?? DURATION - 2 * BAR;
  return {
    id: def.id, W: def.W, H: def.H, FPS: def.FPS, length: def.length, offset, liftBar, liftT, liftAt: def.liftAt, END_BAR, DURATION,
    /** The mix fades out from here to exactly DURATION (audio/mix.mjs): the music's tail, at most 2 bars before the end. */
    FADE_FROM: Math.min(Math.max(tail, 0), DURATION - BAR),
    SCENES, CUES, SECTIONS, AUDIBLE_END: r6(GRID.audibleEnd - offset),
    sceneWindow, sceneAt, cueAt, halfIn, isCut,
    pulse: g.pulse, beat: g.beat, bar: g.bar, snap: g.snap,
  };
}

export const CUTS = { hero: buildCut(HERO), reels: buildCut(REELS) };

// The hero's values, at top level: the audio tools, the seam and motion checks read these.
export const { W, H, FPS, DURATION, END_BAR, FADE_FROM, AUDIBLE_END, SECTIONS, SCENES, CUES, pulse, beat, bar, snap, sceneWindow, sceneAt, cueAt } = CUTS.hero;

/**
 * The axis chapter's marks (the engine can still draw it between two acts: `in: { type: 'axis' }`),
 * in pulses from the act's bar line B (film 2's chapter; no film 3 act uses it yet).
 */
export const AXIS_CHAPTER = Object.freeze({ wipe: [-2, 0], draw: [0, 1.5], labelIn: [0.25, 0.5], labelOut: [3.5, 4], back: [2.5, 4], dotOut: [3.5, 4], end: 4 });

// Every on-screen string, en + zh (FILM.md §3). A line never ends in , . ， 。 ; ； (the doctor
// enforces it); "AI" stays English inside the Chinese; no web address, no model name. "\n" forces a
// line break. Keys per act id; an act's `copy` field points at another act's lines. The last answers
// (u-yk0v): end card A, the trial line kept without its number, the Reels end line = the end card.
const PAIN = { en: 'Forty questions due Monday', zh: '星期一前要出四十題' };
export const COPY = {
  chapters: {},
  cold: { pain: PAIN },
  hook: { pain: PAIN },
  breath: { ask: { en: 'What if you just asked', zh: '如果只需要開口問' } },
  r1: {
    head: { en: 'Describe a question, get a draft', zh: '描述題目，即得草稿' },
    sub: { en: 'In English and 中文 together', zh: '中英雙語同步擬好' },
    trust: { en: 'Nothing changes until you accept', zh: '接受之前不會改動任何內容' },
  },
  r2: { head: { en: 'Long questions with their marking schemes', zh: '長題目連評卷參考一併擬好' } },
  r3: { head: { en: 'Wording that reads like the exam', zh: '字眼貼近考試風格' } },
  r4: {
    head: { en: 'Diagrams drawn for you', zh: '圖表替你繪製' },
    sub: { en: 'The answer, drawn on the same axes', zh: '答案直接畫在同一幅圖上' },
  },
  r5: { head: { en: 'A new explanation in one tap', zh: '一按重寫解釋' } },
  title: { name: { en: 'Econ Studio 1.0', zh: '經濟備課室 1.0' } },
  end: {
    less: { en: 'Less formatting', zh: '少排版' },
    more: { en: 'More teaching', zh: '多教學' },
    ai: { en: 'AI is now in the editor', zh: 'AI 現已加入編輯器' },
    trial: { en: 'New accounts get free trial credits', zh: '新帳戶可獲免費試用點數' },
  },
};
