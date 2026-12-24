// Film 4's timeline (k-1060): pure data, browser-safe (the stage imports it too). STORYBOARD.md and MOTION.md in
// Outbox/k-1060 say why; this file says when.
//
// THE STORY: Monday's quiz has three questions and needs five. In economics that is a shortage: the film opens on the gap
// and ends at equilibrium. One teacher, one paper, one ✦ chat.
//
// BARS, NOT SECONDS. The track (Digital Clouds, 129 BPM) is built in bars of four beats, and an act names the TRACK bar it
// starts on (0.5 = the half-bar line). The track's structure sets the story: groove to bar 16, THE FIRST LIFT at 16 (the
// question is written), a step down at 24, an extra hit at 28 (the marks add up to 8), the breakdown at 32 (the answer lines),
// THE SECOND LIFT at 36 (the quiz is done), a dip at 40 (the mark, the name). Both cuts name the same bar for the same moment.
//
// Inside an act everything is written in PULSES from the act's first frame (a pulse is the music's eighth, 0.233 s): `words`
// (one statement at a time: key, in, out), `cuts` (hard changes inside the act, on the pulse), `presses` (the point presses
// something real; the sound pass reads them), `beats` (the moments something lands: name → pulse; the scene poses them and the sound
// pass hangs on them, so the two can't drift) and `still` (ranges where a held picture is meant). An act may hold two shots:
// they are one module because something travels from one to the next without a cut.
import GRID from './beatgrid.digital-clouds.json' with { type: 'json' };
import { MUSIC } from './music.mjs';

export { MUSIC, GRID };
const r6 = (x) => Math.round(x * 1e6) / 1e6;
export const BPM = GRID.bpm;
export const BEAT = GRID.beat;
export const PULSE = BEAT / 2;
export const BAR = GRID.bar ?? BEAT * 4;

/** Every act starts with a hard cut in the engine's sense: the motion that crosses the line is drawn on both sides of it. */
export const isCut = () => true;
export const halfIn = () => 0;

const HERO = {
  id: 'hero', W: 1920, H: 1080, FPS: 60, length: 78.1, endBar: 45, track: MUSIC,
  acts: [
    { id: 'gap', bar: 3, shots: { short: 0, open: 21 },
      words: [{ key: 'short', in: 2.4, out: 20.5 }, { key: 'open', in: 26.8, out: 39.5 }],
      presses: [36], beats: { one: 6, two: 8, three: 10, four: 12, five: 14, arrow: 17, cross: 25, star: 29 } },
    { id: 'ask', bar: 8, shots: { say: 0, pick: 20 },
      words: [{ key: 'say', in: 3.2, out: 19 }, { key: 'pick', in: 21, out: 39.5 }],
      presses: [19, 29, 31.5], beats: { ceiling: 12, table: 15, chip: 42 } },
    { id: 'run', bar: 13.5, shots: { go: 0 },
      words: [{ key: 'check', in: 1, out: 18.5 }],
      presses: [0, 7], beats: { step1: 9, step2: 11, step3: 13 } },
    { id: 'draft', bar: 16, shots: { draft: 0, accept: 14 }, lift: true,
      words: [{ key: 'draft', in: 1, out: 14 }, { key: 'accept', in: 16, out: 31.5 }],
      presses: [26], beats: { full: 6, close: 28 } },
    { id: 'change', bar: 20, shots: { change: 0, only: 20 },
      words: [{ key: 'harder', in: 0.5, out: 18 }, { key: 'only', in: 21, out: 35 }],
      presses: [8, 32], beats: { points: 12, shift: 14, only: 20 } },
    { id: 'long', bar: 24.5, shots: { long: 0, marks: 13, scheme: 32 },
      words: [{ key: 'long', in: 0.5, out: 12 }, { key: 'marks', in: 13.5, out: 31 }, { key: 'scheme', in: 32, out: 51 }],
      presses: [11, 49], beats: { a: 24, b: 26, c: 28, scheme: 33, eight: 45.5 } },
    { id: 'finish', bar: 31, shots: { format: 0, yours: 15.5, export: 27 },
      words: [{ key: 'format', in: 0.5, out: 15.5 }, { key: 'yours', in: 15.7, out: 27.6 }, { key: 'export', in: 28, out: 39.5 }],
      presses: [20.8, 23.2, 31.5, 34], beats: { five: 3, square: 37.6 } },
    { id: 'done', bar: 36, shots: { done: 0, end: 32 }, lift: true,
      words: [{ key: 'done', in: 2, out: 30 }, { key: 'name', in: 38, out: null }, { key: 'line', in: 44, out: null }, { key: 'facts', in: 52, out: null }, { key: 'get', in: 54, out: null }],
      presses: [], beats: { closed: 9, key: 22, mark: 36, facts: 52 }, still: [[22, 29.4], [56, 72]] },
  ],
};

const REELS = {
  id: 'reels', W: 1080, H: 1920, FPS: 60, length: 59.5, endBar: 40, track: MUSIC.reels,
  acts: [
    { id: 'gap', bar: 8, shots: { short: 0 },
      words: [{ key: 'short', in: -4, out: 14.5 }],
      presses: [], beats: { one: 1, two: 2, three: 3, four: 5, five: 7, arrow: 9, cross: 12, star: 15 } },
    { id: 'ask', bar: 10, shots: { say: 0, pick: 15 },
      words: [{ key: 'say', in: 0.1, out: 14.2 }, { key: 'pick', in: 14.5, out: 31 }],
      presses: [14, 20, 22], beats: { ceiling: 9, table: 11, chip: 30 } },
    { id: 'run', bar: 14, shots: { go: 0 },
      words: [{ key: 'check', in: 0.5, out: 15.5 }],
      presses: [0, 5], beats: { step1: 7, step2: 9, step3: 11 } },
    { id: 'draft', bar: 16, shots: { draft: 0, accept: 14 }, lift: true,
      words: [{ key: 'draft', in: 1.4, out: 14 }, { key: 'accept', in: 15, out: 31 }],
      presses: [24], beats: { full: 6, close: 26 } },
    { id: 'change', bar: 20, shots: { change: 0, only: 17 },
      words: [{ key: 'harder', in: 0.5, out: 15.5 }, { key: 'only', in: 17, out: 31 }],
      presses: [6, 28], beats: { points: 9, shift: 12, only: 17 } },
    { id: 'long', bar: 24, shots: { long: 0, marks: 12, scheme: 35 },
      words: [{ key: 'long', in: 0.5, out: 11.5 }, { key: 'marks', in: 12.5, out: 34 }, { key: 'scheme', in: 35, out: 51.5 }],
      presses: [9, 50], beats: { a: 28, b: 30, c: 32, scheme: 36.5, eight: 46 } },
    { id: 'finish', bar: 30.5, shots: { format: 0, yours: 16.5, export: 28.5 },
      words: [{ key: 'format', in: 1, out: 16.5 }, { key: 'yours', in: 16.8, out: 28.6 }, { key: 'export', in: 29, out: 43 }],
      presses: [21.8, 24.2, 34, 37], beats: { five: 3, square: 40.6 } },
    { id: 'done', bar: 36, shots: { done: 0, end: 11 }, lift: true,
      words: [{ key: 'done', in: -1, out: 10.2 }, { key: 'name', in: 12.3, out: null }, { key: 'line', in: 12.9, out: null }, { key: 'facts', in: 13.5, out: null }, { key: 'get', in: 14, out: null }],
      presses: [], beats: { closed: 4, mark: 11.5, facts: 13.5 }, still: [[16, 32]] },
  ],
};

/** Pulse, beat and bar lines of the track, in film seconds, for a cut that starts at track second `offset`. */
function gridAt(offset) {
  const T0 = GRID.firstDownbeat - offset;
  return {
    T0,
    pulse: (n) => r6(T0 + n * PULSE),
    beat: (n) => r6(T0 + n * BEAT),
    bar: (n) => r6(T0 + n * BAR),
    snap: (t) => r6(T0 + Math.round((t - T0) / PULSE) * PULSE),
  };
}

function buildCut(def) {
  const { offset, liftBar } = def.track;
  const g = gridAt(offset);
  const bars = def.acts.map((a) => a.bar);
  const first = Math.round(-g.T0 / BAR);
  if (Math.abs(g.T0 + first * BAR) > 1e-3) throw new Error(`timeline: the ${def.id} cut's offset ${offset} s is not a bar line of the track`);
  if (bars[0] !== first) throw new Error(`timeline: the ${def.id} cut's first act is on bar ${bars[0]}, its window (music.mjs) starts on bar ${first}`);
  bars.forEach((b, i) => {
    if (!Number.isInteger(b * 2)) throw new Error(`timeline: act "${def.acts[i].id}" starts on bar ${b}: whole or half bars only`);
    if (i && b <= bars[i - 1]) throw new Error(`timeline: act "${def.acts[i].id}" is out of order`);
  });
  if (!(def.endBar > bars.at(-1))) throw new Error(`timeline: the ${def.id} cut ends before its last act starts`);
  const DURATION = g.bar(def.endBar);
  const SCENES = def.acts.map((act, i) => {
    const from = i === 0 ? 0 : g.bar(bars[i]);
    const to = i === def.acts.length - 1 ? DURATION : g.bar(bars[i + 1]);
    const p = (n) => r6(from + n * PULSE);
    const last = Math.round((to - from) / PULSE);
    for (const [k, n] of Object.entries(act.beats ?? {})) if (!(n >= 0 && n <= last)) throw new Error(`timeline: ${def.id}/${act.id}: the beat "${k}" is at ${n}, the act has ${last} pulses`);
    for (const w of act.words) if (w.out != null && (w.out <= w.in || w.out > last)) throw new Error(`timeline: ${def.id}/${act.id}: the words "${w.key}" run ${w.in}..${w.out}, the act has ${last} pulses`);
    return {
      module: act.id, in: { type: 'cut' }, ...act, from, to, pulses: last,
      bars: [bars[i], i === def.acts.length - 1 ? def.endBar : bars[i + 1]],
      cuts: (act.cuts ?? []).map(p),
      ui: act.presses.map(p),
      holds: (act.still ?? []).map(([a, b]) => [p(a), p(b)]),
      alive: [],
    };
  });
  const infoOf = (id) => {
    const s = SCENES.find((x) => x.id === id);
    if (!s) throw new Error(`no scene ${id}`);
    return s;
  };
  const sceneWindow = (id) => { const s = infoOf(id); return { start: s.from, end: s.to, from: s.from, to: s.to }; };
  const sceneAt = (t) => SCENES.filter((s) => t >= s.from - 1e-9 && t < s.to - 1e-9).map((s) => s.id);
  // The cues the sound pass hangs on: each act's first frame, each press, each statement's arrival.
  const CUES = SCENES.flatMap((s) => [
    { id: `${s.id}.in`, t: s.from, kind: s.lift ? 'lift' : 'act', note: `act ${s.id}` },
    ...s.presses.map((n, i) => ({ id: `${s.id}.press${i + 1}`, t: r6(s.from + n * PULSE), kind: 'click', note: 'the point presses' })),
    ...Object.entries(s.beats ?? {}).map(([k, n]) => ({ id: `${s.id}.${k}`, t: r6(s.from + n * PULSE), kind: 'beat', grid: false, note: `${s.id}: ${k}` })),
    ...s.words.filter((w) => w.in > 0).map((w) => ({ id: `${s.id}.say-${w.key}`, t: r6(s.from + w.in * PULSE), kind: 'words', grid: false, note: COPY[w.key].en })),
  ]).sort((a, b) => a.t - b.t);
  const cueAt = (id) => {
    const c = CUES.find((x) => x.id === id);
    if (!c) throw new Error(`no cue ${id}`);
    return c.t;
  };
  return {
    id: def.id, W: def.W, H: def.H, FPS: def.FPS, length: def.length, offset, liftBar, liftT: g.bar(liftBar), END_BAR: def.endBar, DURATION,
    SCENES, CUES, SECTIONS: GRID.sections.map((x) => ({ ...x, t: r6(x.t - offset) })), AUDIBLE_END: r6(GRID.audibleEnd - offset),
    sceneWindow, sceneAt, cueAt, halfIn, isCut, pulse: g.pulse, beat: g.beat, bar: g.bar, snap: g.snap,
  };
}

// Every on-screen statement, English + Hong Kong Chinese. No line ends in punctuation; no web address, no model name. "\n"
// forces a line break. The Chinese uses the app's own terms: Write = 擬題, Accept = 接受, Export = 匯出, past paper question = 歷屆試題.
export const COPY = {
  short: { en: 'Monday’s quiz is two questions short', zh: '星期一的小測，還欠兩題' },
  open: { en: 'Econ Studio fills the gap', zh: '餘下兩題，交給經濟備課室' },
  say: { en: 'Tell the AI what you need', zh: '用日常語言告訴 AI 就可以' },
  pick: { en: 'Pick a past paper question to follow', zh: '選一道歷屆試題作參考' },
  check: { en: 'It plans, writes and checks', zh: '先計劃，再擬題，並核對答案' },
  draft: { en: 'A new HKDSE-style question', zh: '全新題目，貼近 HKDSE 題型' },
  accept: { en: 'Nothing goes in until you accept', zh: '按「接受」後，才會加入試卷' },
  harder: { en: 'Want it harder? Just ask', zh: '想難一點？說一聲' },
  only: { en: 'Every change is marked', zh: '改了甚麼，一目了然' },
  long: { en: 'Long questions too', zh: '長題目也可以' },
  marks: { en: 'The marks add up', zh: '各分題加起來，剛好 8 分' },
  format: { en: 'HKDSE format is taken care of', zh: 'HKDSE 格式，不用你操心' },
  scheme: { en: 'Marking scheme included', zh: '連評卷參考一併擬好' },
  yours: { en: 'Then you check it', zh: '最後由你把關' },
  export: { en: 'Export both to Word', zh: '試卷和評卷參考，匯出 Word' },
  done: { en: 'Monday’s quiz, done', zh: '星期一的小測，完成' },
  name: { en: 'Econ Studio', zh: '經濟備課室' },
  line: { en: 'Questions on demand', zh: '題目供求，從此平衡' },
  facts: { en: 'English or Chinese, Mac or Windows\nStart with free trial credits', zh: '中、英文試卷，Mac 及 Windows 適用\n新帳戶可獲免費試用點數' },
  get: { en: 'Get it on the DSEcon Mentor website', zh: '於 DSEcon Mentor 網站下載' },
};

export const CUTS = { hero: buildCut(HERO), reels: buildCut(REELS) };

// The hero's values at top level: the audio tools and the seam and motion checks read these.
export const { W, H, FPS, DURATION, END_BAR, AUDIBLE_END, SECTIONS, SCENES, CUES, pulse, beat, bar, snap, sceneWindow, sceneAt, cueAt } = CUTS.hero;
