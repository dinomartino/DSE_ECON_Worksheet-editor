// Film 3's timeline (FILM.md §3): pure data, browser-safe (the stage imports it too). Two cuts of
// one story, the HERO (16:9, 1920×1080, 60 fps, ≈ 88 s) and the REELS cut (9:16, 1080×1920, 30 fps,
// ≈ 48 s), each a list of acts on the bar lines of the music's verified beat grid (music.mjs).
//
// BARS, NOT SECONDS. The track (Digital Clouds, 129 BPM) is built in bars of four beats and a storyboard
// line names the TRACK bar an act starts on (`bar`: counted from the track's first downbeat, 0.5 is the
// half-bar line, beat 3). The track's own structure sets the beats of the story: the groove to bar 16,
// THE LIFT at bar 16 (the first draft lands), a step down at 24, an extra hit at 28, the breakdown at
// 32, the SECOND lift at bar 36 (the title), a dip at 40 (the end card). Both cuts therefore name the
// same bar for the same event (the hero's r1 and the Reels' r1 are both bar 16), and a cut's first act is
// the bar its window starts on (music.mjs `offset`: hero bar 0, Reels bar 14). buildCut() checks it
// all: the first act is on the window's first bar, bars strictly increase on beat 1 or 3, and the cut
// ends after its last act starts. To move an act, change its bar here; to swap the track, rewrite
// the bars from the new grid and music.mjs.
//
// Time is film seconds. Music time = film time + the cut's offset. Units: pulse (the eighth) for
// accents and cuts, beat (the quarter), bar. The module exports the HERO's values at top level (so the
// audio and motion tools read it as film 2's did) and both cuts as CUTS.hero / CUTS.reels.
import { MUSIC } from './music.mjs';
import { asset } from './assets.mjs';

export { MUSIC };
/** The verified beat grid of MUSIC (the copy tools/beatgrid.mjs makes). */
export const GRID = (await import(`./beatgrid.${MUSIC.slug}.json`, { with: { type: 'json' } })).default;

export const BPM = GRID.bpm; // quarter notes
export const BEAT = GRID.beat; // quarter note
export const PULSE = BEAT / 2; // the eighth: the unit for accents and cuts
export const BAR = GRID.beatsPerBar * BEAT;

const r6 = (t) => Math.round(t * 1e6) / 1e6;

/** The grid lines of a cut whose film second 0 is track second `offset` (a bar line of the track). */
function gridAt(offset) {
  const T0 = GRID.firstDownbeat - offset; // film time of track bar 0 (negative when the cut starts later in the track)
  const unit = { pulse: PULSE, beat: BEAT, bar: BAR };
  return {
    T0,
    /** Film time of pulse n (pulse 0 = the track's first downbeat; n may be negative). */
    pulse: (n) => r6(T0 + n * PULSE),
    /** Film time of beat n (quarter note). */
    beat: (n) => r6(T0 + n * BEAT),
    /** Film time of TRACK bar line n (1.5 is a half-bar line). */
    bar: (n) => r6(T0 + n * BAR),
    /** The grid line nearest film time t (unit 'pulse' | 'beat' | 'bar'). */
    snap: (t, u = 'pulse') => r6(T0 + Math.round((t - T0) / unit[u]) * unit[u]),
  };
}

/** A transition with no duration: a cut or a match cut. */
export const isCut = (s) => !s?.in || s.in.type === 'cut' || s.in.type === 'match';
/** Half the transition into scene `s`, in seconds (0 for a cut). */
export const halfIn = (s) => (isCut(s) ? 0 : ((s.in.pulses ?? 2) * PULSE) / 2);

// ---- the storyboards -------------------------------------------------------------------------
// An act: { id, bar (track bar it starts on), module (stage/scenes/<module>.js, default the id),
// params, copy (COPY key, default the id), in (transition into it, default a cut), declare(k) →
// { cuts, ui, holds, alive } }. k = { from, to, liftT, p(n) (film time n pulses after `from`) };
// `cuts` = the act's intended hard changes inside it (film s, on pulses), `ui` = clicks in the footage
// whose response is an instant change, `holds` = [from, to] film s where a still picture is meant,
// `alive` = [[from, to], …] where a slow drift is meant (tools/motion-check.mjs exempts all of them; a
// flag elsewhere is a bug). `endBar` = the bar the cut ends on (a half-bar line at most).
//
// The story in bars (both cuts share the numbers from bar 14 on):
//   cold 0–5      the pain: the pile of blank pages, "Forty questions due Monday" (hero only)
//   build 5–12    glimpses of what is coming, one per bar, the dot lands (hero only)
//   ask 12–14     the dot becomes ✦, the composer opens (hero only)
//   breath 14–16  "What if you just asked": the request typed, Send, "Working…" (Reels: hook 14–15, breath 15–16)
//   r1 16–20      THE LIFT: the draft lands, Accept ("Describe a question, get a draft")
//   r2 20–24      long questions with their marking schemes     (step down at 24)
//   r3 24–28      wording that reads like the exam              (extra hit at 28)
//   r4 28–33      diagrams, the answer drawn on the same axes   (breakdown from 32)
//   r5 33–36      a new explanation in one tap, the credits chip
//   title 36–40   "Econ Studio 1.0" on the second lift
//   end 40–47.5   the Word file, less formatting / more teaching, AI is now in the editor, the trial line (Reels: 38–40, the end line)
// `stub` acts (scenes/stub.js: the copy on cream with a PLACEHOLDER eyebrow) stand in until a scene is built.
const AI = asset('ai-write-mc').moments;

/** The reveal acts' anchor cue `<act>.reply` sits one bar after the act starts (the answer lands on the beat). */
const REPLY_ACTS = ['r2', 'r3', 'r4', 'r5'];
/** Each reveal act's footage: the clip whose `reply` moment lands on the act's `<act>.reply` cue. */
const CLIP_OF = { r2: 'ai-write-lq', r3: 'ai-wording', r4: 'ai-diagram', r5: 'ai-explain' };
/** Seconds from the act's clip's reply to its moment `m` (assets.mjs; negative before the reply). */
const after = (act, m) => {
  const c = asset(CLIP_OF[act]).moments;
  if (c[m] === undefined) throw new Error(`timeline: the ${CLIP_OF[act]} clip has no moment "${m}" (assets.mjs)`);
  return c[m] - c.reply;
};
/** `after`, put on the pulse grid at or before the moment: a cut that hides the app's own change lands on the beat just before it. */
const beatBefore = (act, m) => Math.floor(after(act, m) / PULSE + 1e-6) * PULSE;
/** Film seconds of an act's reply cue, from the `declare` argument. */
const replyOf = (k) => r6(k.from + BAR);
/** The motion check's `ui`: the footage's instant changes (a click's response, the answer landing), film seconds. */
const uiOf = (act, k, names) => names.map((m) => (Array.isArray(m) ? r6(replyOf(k) + after(act, m[0]) + m[1]) : r6(replyOf(k) + after(act, m)))); // a name, or [name, seconds after it] for a change that settles later
/** The same for the R1 clip (it is placed so that its reply lands on the lift): the footage's instants at its moments `names`. */
const uiR1 = (k, names) => names.map((m) => r6(k.liftT + AI[m] - AI.reply));
/** The moments of the R4 and R5 clips at which the app changes at once (the figure lands, a dialog opens or closes, Accept is clicked). */
const R4_UI = ['send', 'reply', 'accept', 'close', 'send2', 'reply2', 'accept2', ['accept2', 0.15]]; // the last dialog fades 0.15 s after Accept
const R5_UI = ['send', 'reply', 'accept', 'done', ['done', 0.13]]; // the card closes just after Done

const HERO = {
  id: 'hero', W: 1920, H: 1080, FPS: 60, length: 88, endBar: 47.5, track: MUSIC,
  acts: [
    { id: 'cold', bar: 0, // the pain, then the dot
      declare: (k) => ({ moves: [[r6(18 * BEAT), r6(19 * BEAT)]], holds: [[r6(18.5 * BEAT), k.to]] }) }, // the desk closes into the dot (beats 18–19; its last half is a slow settle), which then rests on the cream
    { id: 'build', bar: 5, in: { type: 'match' }, // the cold open's last frame: the cream and the dot, so the cut shows no change
      declare: (k) => ({ holds: [[k.from, r6(k.from + BAR)], [r6(k.from + 6 * BAR), k.to]], // the dot rests a bar; the closing cream rests a bar
        moves: [1, 2, 3, 4, 5, 6].map((i) => [r6(k.from + i * BAR), r6(k.from + i * BAR + 0.5)]) }), // each glimpse's iris opens from the dot on its bar line (build.js IRIS)
      params: { glimpses: [ // the dot rests a bar, then one glimpse of each reveal's payoff per bar (not R1: the lift is its own beat)
      { clip: 'ai-write-lq', from: ['accept', -0.25], zoom: 2.67, focus: [243, asset('ai-write-lq').rects.result[1] - 3, 610, 404.5] }, // R2: the long question written on the page (the frame's top is the white row 3 px over its box, its foot the white band between parts (b) and (c); the 2 % push takes each edge 4 px in)
      { clip: 'ai-wording', from: ['card', 0.1], zoom: 3.3, focus: [257, 452, 416, 328] }, // R3: the suggested wording, the words out and in
      { clip: 'ai-diagram', from: ['reply', -0.1], zoom: 2.9, focus: [269, 223, 642, 372] }, // R4: the figure lands
      { clip: 'ai-diagram', from: ['reply2', 0.1], zoom: 2.9, focus: [275, 250, 640, 360] }, // R4: the answer drawn on the same axes
      { clip: 'ai-explain', from: ['reply', -0.1], zoom: 3.2, focus: [253, 462, 440, 337.5] }, // R5: the new explanation lands, the words out and in (the frame's top is the white row, y 460–464, between the 中文 answer line and the old explanation; its foot 26 px under the card)
    ] } },
    { id: 'ask', bar: 12, module: 'reveal', copy: 'breath', params: { keys: ['ask'], dot: true, closeFirst: 6, head: { ask: { at: 1.6, out: null } } }, // the dot lands on the chip as a CLOSE on its menu; 6 pulses in, the pull-out to MEDIUM and the question goes up (it stays into `breath`)
      declare: (k) => ({ cuts: [r6(k.from + 6 * PULSE)], ui: uiR1(k, ['chip']), alive: [[k.from, k.to]] }) }, // the chip's menu opens on the click; the camera drifts under the footage
    { id: 'breath', bar: 14, module: 'reveal', in: { type: 'match' }, params: { keys: ['ask'], closeAt: 6, head: { ask: { at: -9, out: 6 * PULSE + 0.02 } } }, // the request typed, sent, "Working…": the CLOSE on the composer 6 pulses in (the question is already up: it goes as the CLOSE cuts in); the bar line continues the picture of `ask` (the same headline), so the cut is a match
      declare: (k) => ({ cuts: [r6(k.from + 6 * PULSE)], ui: uiR1(k, ['send']), alive: [[k.from, k.to]] }) }, // Send is clicked: the chat answers at once
    { id: 'r1', bar: 16, module: 'reveal', params: { keys: ['head', 'trust'] }, // THE LIFT: the draft lands, Accept (r1.sub waits for the bilingual take)
      declare: (k) => ({ ui: uiR1(k, ['accept']), alive: [[k.from, k.to]] }) }, // Accept writes the question; the camera drifts under the footage, and after it ends under its last frame
    { id: 'r2', bar: 20, declare: (k) => ({ cuts: [replyOf(k), r6(replyOf(k) + beatBefore('r2', 'appears'))], ui: uiOf('r2', k, ['send', 'reply', 'accept']), alive: [[k.from, k.to]] }) }, // long questions with their marking schemes: CLOSE → MEDIUM on the reply, → CLOSE on the beat before the question is written
    { id: 'r3', bar: 24, declare: (k) => ({ cuts: [r6(replyOf(k) + 4 * PULSE)], ui: uiOf('r3', k, ['send', 'reply', 'next', 'accept']), alive: [[k.from, k.to]] }) }, // wording that reads like the exam: MEDIUM → CLOSE 4 pulses after the reply (the card opens in the CLOSE)
    { id: 'r4', bar: 28, declare: (k) => ({ ui: uiOf('r4', k, R4_UI), alive: [[k.from, k.to]] }) }, // diagrams, then the answer drawn on the same axes
    { id: 'r5', bar: 33, declare: (k) => ({ ui: uiOf('r5', k, R5_UI), alive: [[k.from, k.to]] }) }, // a new explanation, the credits chip
    { id: 'title', bar: 36, declare: (k) => ({ alive: [[r6(k.from + 0.4), k.to]] }) }, // Econ Studio 1.0, on the second lift (the name settles, then drifts)
    { id: 'end', bar: 40, declare: (k) => ({ alive: [[r6(k.from + 5 * BAR), k.to]], holds: [[k.p(33.5), k.p(35.5)]] }) }, // the Word file, less formatting / more teaching, the end card (from end.ai the lockup pushes in); the page rests a beat before it folds (4.5 pulses before end.ai)
  ],
  cues: (k) => [
    { id: 'cold.in', t: k.bar(0), kind: 'accent', note: 'the film starts on the groove: the pain' },
    { id: 'build.in', t: k.at.build, kind: 'accent', note: 'the build: the dot lands in the page' },
    { id: 'ask.in', t: k.at.ask, kind: 'accent', note: 'the dot becomes ✦' },
    { id: 'breath.in', t: k.at.breath, kind: 'accent', note: 'the bar before the lift: "What if you just asked"' },
    { id: 'r1.lift', t: k.liftT, kind: 'accent', sfx: 'impact', note: 'THE LIFT: the proposal lands as the music lifts (the kit’s bloom leads into the bar)' },
    { id: 'r1.accept', t: r6(k.liftT + AI.accept - AI.reply), kind: 'click', grid: false, note: 'Accept is clicked' },
    ...k.reveals({ r2: { close: 'appears' } }),
    { id: 'title.in', t: k.at.title, kind: 'accent', note: 'the title card on the second lift' },
    { id: 'end.in', t: k.at.end, kind: 'accent', note: 'the end card: the Word file lands' },
    { id: 'end.less', t: k.bar(42), kind: 'accent', note: 'Less formatting' },
    { id: 'end.more', t: k.bar(42.5), kind: 'accent', note: 'More teaching' },
    { id: 'end.ai', t: k.bar(45), kind: 'accent', note: 'AI is now in the editor: the dot lands on the bell (the fold starts 4.5 pulses before)' },
    { id: 'end.trial', t: k.bar(45.5), kind: 'accent', note: 'the trial line' },
  ],
};

const REELS = {
  id: 'reels', W: 1080, H: 1920, FPS: 30, length: 48, endBar: 40, track: MUSIC.reels,
  acts: [
    { id: 'hook', bar: 14, module: 'reveal', params: { keys: ['pain'], captionAt: -1 }, declare: (k) => ({ alive: [[k.from, k.to]] }) }, // the pain line over the request being typed: already up on frame 0; the card's hold push keeps every footage act alive (cardcam.js)
    { id: 'breath', bar: 15, module: 'reveal', in: { type: 'match' }, params: { keys: ['ask'], captionAt: -1 }, // "What if you just asked": Send, "Working…" (up on the cut: a one-bar act holds it ≥ 1.8 s); the card and the pain line carry across the bar line
      declare: (k) => ({ ui: uiR1(k, ['send']), alive: [[k.from, k.to]] }) },
    { id: 'r1', bar: 16, module: 'reveal', params: { keys: ['trust'] }, declare: (k) => ({ ui: uiR1(k, ['accept']), alive: [[k.from, k.to]] }) }, // THE LIFT: the draft lands, Accept
    { id: 'r2', bar: 20, declare: (k) => ({ ui: uiOf('r2', k, ['send', 'reply', 'accept']), alive: [[k.from, k.to]] }) },
    { id: 'r3', bar: 24, declare: (k) => ({ ui: uiOf('r3', k, ['send', 'reply', 'next', 'accept']), alive: [[k.from, k.to]] }) },
    { id: 'r4', bar: 28, declare: (k) => ({ ui: uiOf('r4', k, R4_UI), alive: [[k.from, k.to]] }) },
    { id: 'r5', bar: 33, declare: (k) => ({ ui: uiOf('r5', k, R5_UI), alive: [[k.from, k.to]] }) },
    { id: 'title', bar: 36, declare: (k) => ({ alive: [[r6(k.from + 0.4), k.to]] }) }, // the second lift (the name settles, then the card pushes in)
    { id: 'end', bar: 38, declare: (k) => ({ alive: [[r6(k.from + 0.6), k.to]] }) }, // the end line, the same words as the hero's end card (up by 0.55 s, then the card pushes in)
  ],
  cues: (k) => [
    { id: 'hook.hit', t: 0, kind: 'accent', grid: false, note: 'the kit’s hit on frame 0: the pain line lands (its sound is chosen with the track)' },
    { id: 'breath.in', t: k.at.breath, kind: 'accent', note: 'the bar before the lift: "What if you just asked"' },
    { id: 'r1.lift', t: k.liftT, kind: 'accent', sfx: 'impact', note: 'THE LIFT: the proposal lands as the music lifts' },
    { id: 'r1.accept', t: r6(k.liftT + AI.accept - AI.reply), kind: 'click', grid: false, note: 'Accept is clicked' },
    ...k.reveals(),
    { id: 'title.in', t: k.at.title, kind: 'accent', note: 'the title card on the second lift' },
    { id: 'end.in', t: k.at.end, kind: 'accent', note: 'the end line' },
  ],
};

/** Checks one cut's bars against its window (the doctor's first line of defence) and returns them. */
function checkBars(def, g) {
  const bars = def.acts.map((a) => a.bar);
  const first = Math.round(-g.T0 / BAR);
  if (Math.abs(g.T0 + first * BAR) > 1e-3) throw new Error(`timeline: the ${def.id} cut's offset ${def.track.offset} s is not a bar line of the track`);
  bars.forEach((b, i) => {
    if (!Number.isInteger(b * 2)) throw new Error(`timeline: act "${def.acts[i].id}" starts on bar ${b}: bars are whole or half-bars`);
    if (i && b <= bars[i - 1]) throw new Error(`timeline: acts "${def.acts[i - 1].id}" and "${def.acts[i].id}" are not in order (bars ${bars[i - 1]}, ${b})`);
  });
  if (bars[0] !== first) throw new Error(`timeline: the ${def.id} cut's first act "${def.acts[0].id}" is on bar ${bars[0]}, its window (music.mjs offset ${def.track.offset} s) starts on bar ${first}`);
  if (!(def.endBar > bars[bars.length - 1])) throw new Error(`timeline: the ${def.id} cut ends (bar ${def.endBar}) before its last act starts (bar ${bars[bars.length - 1]})`);
  return bars;
}

/** Builds one cut's scenes, cues and lookups from its storyboard and the music's grid. */
function buildCut(def) {
  const { offset, liftBar } = def.track;
  const g = gridAt(offset);
  const liftT = g.bar(liftBar);
  const bars = checkBars(def, g);
  const END_BAR = def.endBar;
  const DURATION = g.bar(END_BAR);

  const SCENES = def.acts.map((act, i) => {
    const from = i === 0 ? 0 : g.bar(bars[i]);
    const to = i === def.acts.length - 1 ? DURATION : g.bar(bars[i + 1]);
    const k = { from, to, liftT, p: (n) => r6(from + n * PULSE) };
    const { declare, bar, ...rest } = act;
    return { module: act.id, params: {}, in: { type: 'cut' }, ...rest, bars: [bar, i === def.acts.length - 1 ? END_BAR : bars[i + 1]], from, to, ...(declare?.(k) ?? {}) };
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

  // The reveal acts' cues: `<act>.in` (the cut) and `<act>.reply` (the answer lands, one bar in). The
  // `<act>.accept` cues are the clip's own click: the footage's moments (assets.mjs) after the reply.
  // `extra` = { <act>: { <cue name>: <footage moment> } }: a cut on the beat just before that moment (hero only).
  const reveals = (extra = {}) => REPLY_ACTS.filter((id) => id in startOf).flatMap((id) => {
    const reply = r6(startOf[id] + BAR);
    const m = asset(CLIP_OF[id]).moments;
    return [
      { id: `${id}.in`, t: startOf[id], kind: 'accent', note: `${id}: the cut on the bar line` },
      { id: `${id}.reply`, t: reply, kind: 'accent', note: `${id}: the answer lands on the beat (the footage's reply is placed here)` },
      ...(m.accept === undefined ? [] : [{ id: `${id}.accept`, t: r6(reply + m.accept - m.reply), kind: 'click', grid: false, note: `${id}: Accept is clicked (the footage's own click)` }]),
      ...Object.entries(extra[id] ?? {}).map(([name, at]) => ({ id: `${id}.${name}`, t: r6(reply + beatBefore(id, at)), kind: 'accent', note: `${id}: the cut on the beat just before the footage's "${at}"` })),
    ];
  });
  const CUES = def.cues({ liftT, at: startOf, bar: g.bar, reveals }).sort((x, y) => x.t - y.t);
  const cueAt = (id) => {
    const c = CUES.find((x) => x.id === id);
    if (!c) throw new Error(`no cue ${id}`);
    return c.t;
  };

  const SECTIONS = GRID.sections.map((x) => ({ ...x, t: r6(x.t - offset) }));
  return {
    id: def.id, W: def.W, H: def.H, FPS: def.FPS, length: def.length, offset, liftBar, liftT, END_BAR, DURATION,
    SCENES, CUES, SECTIONS, AUDIBLE_END: r6(GRID.audibleEnd - offset),
    sceneWindow, sceneAt, cueAt, halfIn, isCut,
    pulse: g.pulse, beat: g.beat, bar: g.bar, snap: g.snap,
  };
}

export const CUTS = { hero: buildCut(HERO), reels: buildCut(REELS) };

// The hero's values, at top level: the audio tools, the seam and motion checks read these.
export const { W, H, FPS, DURATION, END_BAR, AUDIBLE_END, SECTIONS, SCENES, CUES, pulse, beat, bar, snap, sceneWindow, sceneAt, cueAt } = CUTS.hero;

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
