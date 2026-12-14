// Film 3's timeline (FILM.md §3), v2 "the teacher demo" (STORYBOARD.md, k-0860 v2): pure data, browser-safe (the stage imports it too).
// Two cuts of one story, the HERO (16:9, 1920×1080, 60 fps, ≈ 88 s) and the REELS cut (9:16, 1080×1920, 30 fps, ≈ 57 s), each a list of
// acts on the bar lines of the music's verified beat grid (music.mjs).
//
// THE STORY (one job, one paper, one chat, start to finish): a teacher is one question short for Monday's quiz. They open ✦ Write, say what
// they need in plain words, point at a real past paper question to write like, and Send. The AI drafts a question in HKDSE format; they accept
// it, ask for a change, add a long question with its marking scheme, export to Word. Every footage act is the real app (capture/v2-*.mjs):
// Take A (scenes job … change), Take B (long), Take C (export) play 1:1 under a short caption, the camera only frames them.
//
// BARS, NOT SECONDS. The track (Digital Clouds, 129 BPM) is built in bars of four beats and an act names the TRACK bar it starts on (`bar`:
// counted from the track's first downbeat, 0.5 is the half-bar line, beat 3). The track's own structure sets the beats of the story: the groove
// to bar 16, THE LIFT at bar 16 (the draft lands), a step down at 24, an extra hit at 28, the breakdown at 32, the SECOND lift at bar 36 (the
// finished quiz), a dip at 40 (the title, the end card). Both cuts name the same bar for the same event, and a cut's first act is the bar its
// window starts on (music.mjs `offset`: hero bar 0, Reels bar 9). buildCut() checks it all: the first act is on the window's first bar, bars
// strictly increase on beat 1 or 3, and the cut ends after its last act starts.
//
// Time is film seconds. Music time = film time + the cut's offset. Units: pulse (the eighth) for accents and cuts, beat (the quarter), bar.
// The module exports the HERO's values at top level (so the audio and motion tools read it as film 2's did) and both cuts as CUTS.hero / CUTS.reels.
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

// ---- the footage's own moments (assets.mjs, from each take's marks) -------------------------------------------
const WR = asset('v3-write').moments; // Take A: clip second = hero second (the take starts on the hero's first frame)
const LG = asset('v3-long').moments; // Take B: clip second 0 = the first frame of the act `long`
const EX = asset('v3-export').moments; // Take C: clip second 0 = the first frame of the act `export`
const FULL = [0, 0, 1440, 900]; // the whole app, CSS px

/** The panel's framings (source CSS px, the capture's 1440 × 900 viewport): [focus box] + MEDIUM zoom. */
const F = {
  composer: { zoom: 2.0, focus: [1041, 690, 399, 200] }, // the box, its chip, settings row and the line under it (v3: the plan before Send)
  plan: { zoom: 1.9, focus: [1041, 250, 399, 210] }, // v3: the plan card (Write 1 new MC · Go · about N)
  dialogFoot: { zoom: 1.2, focus: [160, 280, 1280, 620] }, // the picker's lower two thirds and the panel's "+ Reference" row
  dialogTop: { zoom: 1.2, focus: [160, 70, 1120, 620] }, // the picker with its title and search row
  rail: { zoom: 1.9, focus: [161, 470, 480, 340] }, // the picker's topics (Market and Price → Price Ceiling)
  card: { zoom: 1.4, focus: [867, 144, 396, 473] }, // the picked past paper question
  cardFoot: { zoom: 1.4, focus: [867, 400, 396, 420] }, // … and the Use as reference button under it
  steps: { zoom: 1.9, focus: [1041, 330, 399, 180] }, // the Studio's steps in the chat
  menu: { zoom: 1.5, focus: [549, 300, 360, 480] }, // the question's ✦ AI chip and its menu
  quick: { zoom: 1.8, focus: [1041, 440, 399, 260] }, // the question chat's quick buttons (Harder)
  diff: { zoom: 1.75, focus: [1060, 185, 380, 430] }, // the proposal: only the changes, Discard / Accept
};
const GHOST = { zoom: 1.9, focus: { union: ['ghostHead', 'ghost'], pad: 6 } }; // the draft question on the page

/**
 * What counts as a frozen picture in an `alive` range (tools/motion-check.mjs: a frame is "still" only under this per-frame change of the 240 × 136
 * luma, so only repeated frames flag). The tool's default, 0.02, is for generated scenes; the real app under a slow camera (someone typing, the Studio
 * working, an idle app) and a slow card push move less than that (measured on the finals: 0.003–0.014 per frame at 60 fps, never a repeated frame).
 */
const FROZEN = 0.002;

/**
 * A footage act (scenes/demo.js). `shots` and `heads` name FILM seconds; they are turned into the act's own seconds here. `cuts` = the
 * camera's hard cuts (every shot after the first that is not a chained move), `ui` = the footage's instant changes (clicks, landings).
 */
function demo(k, { clip, at0 = 0, shots, heads, ui = [], ...extra }) {
  const rel = (t) => (t == null ? t : r6(t - k.from));
  return {
    params: {
      clip, at0,
      shots: shots.map(({ at, move, ...sh }) => ({ ...sh, at: rel(at), ...(move ? { move: { ...move, ...(move.at !== undefined ? { at: rel(move.at) } : {}) } } : {}) })),
      heads: heads.map((hd) => ({ ...hd, at: rel(hd.at), out: rel(hd.out) })),
    },
    cuts: shots.slice(1).filter((s) => !s.chain).map((s) => r6(s.at)),
    ui: ui.map(r6),
    alive: [[k.from, k.to, FROZEN]],
    ...extra,
  };
}

// ---- the storyboards ------------------------------------------------------------------------------------
// An act: { id, bar (track bar it starts on), module (stage/scenes/<module>.js, default the id), params, copy (COPY key, default the id),
// in (transition into it, default a cut), declare(k) → { params, cuts, ui, holds, alive } }. k = { from, to, liftT, p(n) (film time n pulses
// after `from`), at, bar }; `cuts` = the act's intended hard changes inside it (film s, on pulses), `ui` = clicks in the footage whose response is
// an instant change, `holds` = [from, to] film s where a still picture is meant, `alive` = [[from, to], …] where a slow drift is meant
// (tools/motion-check.mjs exempts all of them; a flag elsewhere is a bug). `endBar` = the bar the cut ends on (a half-bar line at most).
//
// The hero in bars (the music's beats in brackets):
//   job 0–2         the problem: the real editor, one question on the paper ("Monday's quiz needs one more question")
//   open 2–3.5      ✦ Write
//   say 3.5–5.5     the request typed in plain words; the line under the box: "I'll read this first"
//   pick 5.5–9.5    + Reference → Market and Price → Price Ceiling → HKDSE 2018 Paper 1 Q18, Use as reference
//   plan 9.5–12     v3: Send → the chat reads the request → its plan card (Write 1 new MC · Go · about N) → Go
//   send 12–16      the Studio's steps (it reads the question, picks the key point, writes, checks)   (the draft lands on the LIFT, bar 16)
//   draft 16–18.5   the draft on the page: a table question in HKDSE format
//   accept 18.5–20  Accept; the past paper reference leaves the box (its ✕)
//   change 20–25    v3: "make Q2 harder" in the same chat, the plan under the box before Send; only the changes show, Accept   (step down at 24)
//   long 25–34      v3: the same chat, "write an 8-mark LQ on price ceilings" (Auto: LQ); the marking scheme   (extra hit at 28, breakdown from 32)
//   export 34–36    Export to Word
//   done 36–40      "Monday's quiz, done": the Word file                                             (the SECOND LIFT, bar 36)
//   title 40–42.5   Econ Studio 1.0
//   end 42.5–47.5   AI is now in the editor, the trial line
const HERO = {
  id: 'hero', W: 1920, H: 1080, FPS: 60, length: 88, endBar: 47.5, track: MUSIC,
  acts: [
    { id: 'job', bar: 0, module: 'demo', // the editor, one question on the paper: the camera starts wide
      declare: (k) => demo(k, { clip: 'v3-write', heads: [{ key: 'head', at: k.from }],
        shots: [{ at: k.from, size: 'wide', focus: FULL, drift: 0.025 }] }) },
    { id: 'open', bar: 2, module: 'demo', // the camera comes to the panel's tab; the click opens ✦ Write
      declare: (k) => demo(k, { clip: 'v3-write', heads: [{ key: 'head', at: k.from }],
        shots: [{ at: k.from, size: 'medium', zoom: 1.5, focus: [900, 20, 540, 330], drift: 0.006, move: { to: F.composer, at: r6(k.to - 1.2), dur: 1.1 } }],
        ui: [WR.writeTab] }) },
    { id: 'say', bar: 3.5, module: 'demo', in: { type: 'match' }, // the camera stays on the box across the bar line (a match cut: only the caption changes); the request is typed, then it pulls back for the picker
      declare: (k) => demo(k, { clip: 'v3-write', heads: [{ key: 'head', at: k.from }],
        shots: [{ at: k.from, size: 'medium', ...F.composer, drift: 0.006, move: { to: F.dialogFoot, at: r6(k.to - 1.1), dur: 1.0 } }],
        ui: [WR.composer] }) },
    { id: 'pick', bar: 5.5, module: 'demo', // the picker: the topics, the card, Use as reference, the chip in the box
      declare: (k) => demo(k, { clip: 'v3-write', heads: [{ key: 'head', at: k.from, out: k.snap(WR.use + 0.2) }],
        shots: [
          { at: k.from, size: 'medium', ...F.dialogFoot, drift: 0.004, move: { to: F.rail, at: WR.addRef + 0.4, dur: 0.8 } },
          { at: WR.part - 0.03, chain: true, size: 'medium', ...F.rail, drift: 0.004, move: { to: F.card, at: WR.topic + 0.4, dur: 1.0 } },
          { at: WR.topic + 1.4, chain: true, size: 'medium', ...F.card, drift: 0.004, move: { to: F.cardFoot, at: WR.card + 0.1, dur: 0.55 } }, // v3: Use is clicked 0.95 s after the card, so the camera is there first
          { at: k.snap(WR.use + 0.2), size: 'close', zoom: 2.4, focus: [1045, 690, 385, 145], drift: 0.012 }, // the chip in the box, the Send button
        ],
        ui: [WR.addRef, WR.part, WR.topic, WR.card, WR.use] }) },
    { id: 'plan', bar: 9.5, module: 'demo', // v3: Send; the chat reads the request and shows its plan card (Write 1 new MC · Go · about N); Go
      declare: (k) => demo(k, { clip: 'v3-write', heads: [{ key: 'head', at: k.from }],
        shots: [{ at: k.from, size: 'medium', zoom: 1.2, focus: [160, 230, 1280, 620], drift: 0.004, move: { to: F.plan, at: WR.readLands + 0.1, dur: 0.9 } }],
        ui: [WR.send, WR.readLands] }) }, // Go (22.53 s) falls just after the bar: the next act's
    { id: 'send', bar: 12, module: 'demo', // after Go: the Studio's steps (it reads the question, picks the key point, writes, checks)
      declare: (k) => demo(k, { clip: 'v3-write', heads: [{ key: 'head', at: k.from }],
        shots: [{ at: k.from, size: 'medium', ...F.plan, drift: 0.004, move: { to: F.steps, at: WR.go + 0.5, dur: 1.0 } }],
        ui: [WR.go, WR.call1Lands, WR.call2Lands] }) },
    { id: 'draft', bar: 16, module: 'demo', // THE LIFT: the draft lands on the page (the cut hides the app's own change)
      declare: (k) => demo(k, { clip: 'v3-write', heads: [{ key: 'head', at: k.from, out: r6(k.from + 2.4) }, { key: 'head2', at: r6(k.from + 2.6) }],
        shots: [{ at: k.from, size: 'medium', ...GHOST, drift: 0.004 }],
        ui: [WR.reply] }) },
    { id: 'accept', bar: 18.5, module: 'demo', // Accept; the camera leaves for the question's ✦ AI chip as the click lands
      declare: (k) => demo(k, { clip: 'v3-write', heads: [{ key: 'head', at: k.from }],
        shots: [{ at: k.from, size: 'medium', ...GHOST, drift: 0.004, move: { to: F.composer, at: r6(WR.chipX - 0.9), dur: 0.8 } }],
        ui: [WR.accept, WR.chipX] }) },
    { id: 'change', bar: 20, module: 'demo', // v3: "make Q2 harder" typed in the same chat; the plan shows under the box before Send; only the changes; Accept
      declare: (k) => demo(k, { clip: 'v3-write', heads: [{ key: 'head', at: k.from, out: WR.modifyLands - 0.1 }, { key: 'head2', at: WR.modifyLands + 0.2 }],
        shots: [
          { at: k.from, size: 'medium', ...F.composer, drift: 0.004, move: { to: F.diff, at: WR.modifyLands + 0.05, dur: 0.8 } },
          { at: r6(WR.modifyLands + 0.85), chain: true, size: 'medium', ...F.diff, drift: 0.01 },
        ],
        ui: [WR.composer2, WR.send2, WR.modifyLands, WR.proposalTop, WR.accept2] }) },
    { id: 'long', bar: 25, module: 'demo', // v3 Take B: the same chat; "write an 8-mark LQ on price ceilings"; Auto reads LQ before Send; the LQ card, its marking scheme, Accept
      declare: (k) => demo(k, { clip: 'v3-long', at0: k.from,
        heads: [
          { key: 'same', at: k.from, out: r6(k.from + LG.reply - 0.1) },
          { key: 'head', at: r6(k.from + LG.reply + 0.2), out: r6(k.from + LG.scheme + 1.9) },
          { key: 'head2', at: r6(k.from + LG.scheme + 2.1) },
        ],
        shots: [
          { at: k.from, size: 'medium', zoom: 1.15, focus: [1041, 95, 399, 805], drift: 0.004, move: { to: F.composer, at: r6(k.from + LG.box - 0.6), dur: 0.8 } },
          { at: r6(k.from + LG.box + 0.25), chain: true, size: 'medium', ...F.composer, drift: 0.004, move: { to: { zoom: 1.5, focus: [1041, 300, 399, 600] }, at: r6(k.from + LG.send + 0.2), dur: 0.9 } },
          { at: r6(k.from + LG.send + 1.15), chain: true, size: 'medium', zoom: 1.5, focus: [1041, 300, 399, 600], drift: 0.012 },
        ],
        ui: [LG.box, LG.send, LG.call1Lands, LG.reply, LG.scheme, LG.accept].map((m) => r6(k.from + m)) }) },
    { id: 'export', bar: 34, module: 'demo', // Take C: Export → .docx → Export .docx
      declare: (k) => demo(k, { clip: 'v3-export', at0: k.from, heads: [{ key: 'head', at: k.from }],
        shots: [{ at: k.from, size: 'medium', zoom: 1.2, focus: [160, 0, 1280, 620], drift: 0.004, move: { to: { zoom: 1.2, focus: [160, 280, 1280, 620] }, at: r6(k.from + EX.docx + 0.1), dur: 0.7 } }],
        ui: [EX.exportBtn, EX.docx, EX.go, EX.closed].map((m) => r6(k.from + m)) }) },
    { id: 'done', bar: 36, module: 'pages', params: { pages: ['v3-export-page-1'] }, // THE SECOND LIFT: the finished quiz, the Word file the app made
      declare: (k) => ({ alive: [[k.from, k.to, FROZEN]] }) },
    { id: 'title', bar: 40, params: { centreY: 480 }, declare: (k) => ({ alive: [[r6(k.from + 0.4), k.to, FROZEN]] }) }, // Econ Studio 1.0 (the name settles, then the card pushes in)
    { id: 'end', bar: 42.5, params: { card: true, scale0: 1.06, push: 0.03, centreY: 480 }, // the card: AI is now in the editor, the trial line
      declare: (k) => ({ alive: [[r6(k.from + 0.3), k.to, FROZEN]] }) },
  ],
  cues: (k) => [
    { id: 'job.in', t: k.bar(0), kind: 'accent', note: 'the film starts on the groove: the editor, the problem' },
    { id: 'draft.lift', t: k.liftT, kind: 'accent', sfx: 'impact', note: 'THE LIFT: the draft lands on the page as the music lifts (the kit’s bloom leads into the bar)' },
    { id: 'accept.click', t: r6(WR.accept), kind: 'click', grid: false, note: 'Accept on the draft' },
    { id: 'change.reply', t: r6(WR.modifyLands), kind: 'accent', grid: false, note: 'the proposal lands: only the changes' },
    { id: 'change.accept', t: r6(WR.accept2), kind: 'click', grid: false, note: 'Accept on the proposal' },
    { id: 'long.reply', t: r6(k.at.long + LG.reply), kind: 'accent', grid: false, note: 'the long question lands, with its marking scheme' },
    { id: 'long.accept', t: r6(k.at.long + LG.accept), kind: 'click', grid: false, note: 'Accept on the long question' },
    { id: 'done.in', t: k.at.done, kind: 'accent', sfx: 'bloom', note: 'THE SECOND LIFT: the finished quiz, the Word file' },
    { id: 'title.in', t: k.at.title, kind: 'accent', note: 'Econ Studio 1.0 (the title’s own pop sounds)' },
    { id: 'end.in', t: k.at.end, kind: 'accent', note: 'the end card (its own chime sounds)' },
    { id: 'end.trial', t: k.bar(43), kind: 'accent', note: 'the trial line' },
  ],
};

// The Reels cut (9:16, 1080×1920, 30 fps): the same story, one caption at a time, a card on the desk (lib/cardcam.js) with the caption under it.
// The window starts on bar 9, so the lift is 7 bars (13 s) in. Take A is montaged by `segs` (a cut at every seg boundary, on a pulse); B and C play
// straight. The camera's keys are in CLIP seconds (the camera follows what the clip is doing); `caps` are in scene seconds (at −1 = up before frame 0).
/** Camera poses for the Reels card (920 × 905 design px): the card centre in source CSS px and the zoom (design px per CSS px). */
const RP = {
  paper: { x: 640, y: 450, zoom: 1.02 },
  tabs: { x: 1190, y: 200, zoom: 1.6 }, // the top bar's right end and the panel's top: the ✦ Write tab
  composer: { x: 1240, y: 790, zoom: 1.9 }, // the box, its chip, settings row and the line under it
  plan: { x: 1240, y: 355, zoom: 1.6 }, // v3: the plan card and its Go button
  go: { x: 1240, y: 372, zoom: 2.3 }, // v3: a punch-in on the plan card (CSS 1057–1423 × 292–439, measured on Take A's frame 1330), Go near its centre
  panelAll: { x: 1110, y: 577, zoom: 1.4 }, // the panel from its steps to its Send button
  steps: { x: 1240, y: 420, zoom: 1.7 }, // the Studio's steps
  dialog: { x: 700, y: 450, zoom: 1.02 }, // the picker, whole
  rail: { x: 500, y: 600, zoom: 1.5 }, // the topics and the cards beside them
  card: { x: 1065, y: 380, zoom: 1.5 }, // the picked card
  cardFoot: { x: 1190, y: 640, zoom: 1.5 }, // its Use as reference button
  ghost: { x: 558, y: 548, zoom: 1.36 }, // the draft on the page (its width 602 CSS px leaves 50 px either side, which the hold's push uses up: Accept never touches the card's edge)
  menu: { x: 729, y: 540, zoom: 1.3 }, // the question's ✦ AI chip and its menu
  quick: { x: 1190, y: 560, zoom: 1.6 }, // the question chat's quick buttons
  diff: { x: 1250, y: 400, zoom: 1.5 }, // the proposal
  longSettings: { x: 1240, y: 620, zoom: 1.5 }, // the composer's settings popover
  longList: { x: 860, y: 523, zoom: 1.2 }, // the long question cards and the Use button
  longPanel: { x: 1240, y: 560, zoom: 1.5 }, // the chat: steps, the draft
  export: { x: 1100, y: 300, zoom: 1.25 }, // the top bar's Export button
  exportDialog: { x: 720, y: 450, zoom: 1.25 }, // the Export dialog, whole
};
/** A footage act of the Reels (scenes/demo.js, portrait): `segs` in scene seconds on the pulse grid, `keys` and `ui` in clip seconds. */
function reelsDemo(k, { clip, segs, cam, caps, ui = [], ...extra }) {
  const filmOf = (c) => {
    const sg = [...segs].reverse().find((x) => c >= x.from - 1e-9) ?? segs[0];
    return r6(k.from + sg.at + c - sg.from);
  };
  return {
    params: { clip, segs: segs.map(({ at, from }) => ({ at: r6(at), from })), cam: cam.map((kk) => ({ ...kk, to: kk.to ?? kk.at })), caps },
    cuts: segs.slice(1).map((x) => r6(k.from + x.at)),
    ui: ui.map(filmOf),
    alive: [[k.from, k.to, FROZEN]],
    ...extra,
  };
}
const P = (n) => r6(n * PULSE); // n pulses, in seconds

const REELS = {
  id: 'reels', W: 1080, H: 1920, FPS: 30, length: 58, endBar: 40, track: MUSIC.reels,
  acts: [
    { id: 'hook', bar: 9, module: 'demo', copy: 'job', // the hook: the pain line is up on frame 0; the Write tab is clicked
      declare: (k) => reelsDemo(k, { clip: 'v3-write', segs: [{ at: 0, from: 3.4 }],
        cam: [{ at: 3.4, ...RP.paper }, { at: 4.0, to: 4.8, ...RP.tabs }],
        caps: [{ key: 'head', at: -1 }], ui: [WR.writeTab] }) },
    { id: 'say', bar: 10.5, module: 'demo', // the request, typed
      declare: (k) => reelsDemo(k, { clip: 'v3-write', segs: [{ at: 0, from: 6.95 }],
        cam: [{ at: 6.95, ...RP.composer }], caps: [{ key: 'rhead', at: 0.1 }] }) },
    { id: 'pick', bar: 12, module: 'demo', // + Reference → Price Ceiling → the card → Use as reference (a montage of Take A's picking)
      declare: (k) => reelsDemo(k, { clip: 'v3-write',
        segs: [{ at: 0, from: 10.3 }, { at: P(5), from: 13.0 }, { at: P(9), from: 15.3 }, { at: P(12), from: 16.0 }],
        cam: [{ at: 10.3, ...RP.composer }, { at: 10.7, to: 10.9, ...RP.dialog }, { at: 12.95, ...RP.rail }, { at: 15.25, ...RP.card }, { at: 16.0, ...RP.cardFoot }],
        caps: [{ key: 'rhead', at: 0.1 }], ui: [WR.addRef, WR.addRef + 0.15, WR.topic, WR.card, WR.use] }) },
    { id: 'send', bar: 14, module: 'demo', copy: 'plan', // v3: the plan card (Write 1 new MC · Go · about N), then Go and the Studio's first step; the lift lands on the next act's first frame
      declare: (k) => reelsDemo(k, { clip: 'v3-write',
        segs: [{ at: 0, from: r6(WR.readLands - 0.2) }, { at: P(9), from: r6(WR.go - 0.35) }],
        cam: [{ at: r6(WR.readLands - 0.2), ...RP.plan }, { at: r6(WR.go - 0.35), ...RP.go }, { at: r6(WR.go + 0.4), to: r6(WR.go + 1.0), ...RP.steps }],
        caps: [{ key: 'head', at: 0.1 }], ui: [WR.readLands, WR.go] }) },
    { id: 'draft', bar: 16, module: 'demo', // THE LIFT: the draft, then Accept
      declare: (k) => reelsDemo(k, { clip: 'v3-write', segs: [{ at: 0, from: WR.reply }],
        cam: [{ at: WR.reply, ...RP.ghost }],
        caps: [{ key: 'head', at: 0.1, out: P(14) }, { key: 'head2', at: P(15) }], ui: [WR.accept] }) },
    { id: 'change', bar: 20, module: 'demo', // v3: "make Q2 harder" in the same chat → the plan under the box → only the changes → Accept
      declare: (k) => reelsDemo(k, { clip: 'v3-write', segs: [{ at: 0, from: 37.2 }],
        cam: [{ at: 37.2, ...RP.composer }, { at: r6(WR.modifyLands + 0.05), to: r6(WR.modifyLands + 0.75), ...RP.diff }],
        caps: [{ key: 'head', at: 0.1, out: r6(WR.modifyLands - 37.2 - 0.1) }, { key: 'head2', at: r6(WR.modifyLands - 37.2 + 0.25) }],
        ui: [WR.composer2, WR.send2, WR.modifyLands, WR.accept2] }) },
    { id: 'long', bar: 25, module: 'demo', // v3 Take B, straight: the same chat, the LQ request, the card and its marking scheme
      declare: (k) => reelsDemo(k, { clip: 'v3-long', segs: [{ at: 0, from: 0 }],
        cam: [{ at: 0, ...RP.longPanel }, { at: r6(LG.box - 0.5), to: r6(LG.box), ...RP.composer }, { at: r6(LG.send + 0.3), to: r6(LG.send + 0.9), ...RP.longPanel }, { at: r6(LG.accept + 0.2), to: r6(LG.end), ...RP.longPanel, zoom: 1.56 }],
        caps: [{ key: 'same', at: 0.1, out: r6(LG.reply - 0.1) }, { key: 'head', at: r6(LG.reply + 0.25) }],
        ui: [LG.box, LG.send, LG.call1Lands, LG.reply, LG.scheme, LG.accept] }) },
    { id: 'export', bar: 34, module: 'demo', // Take C: Export → .docx → Export .docx
      declare: (k) => reelsDemo(k, { clip: 'v3-export', segs: [{ at: 0, from: 0 }],
        cam: [{ at: 0, ...RP.export }, { at: 0.8, to: 1.3, ...RP.exportDialog }],
        caps: [{ key: 'head', at: 0.1 }], ui: [EX.exportBtn, EX.docx, EX.go, EX.closed] }) },
    { id: 'done', bar: 36, module: 'pages', params: { pages: ['v3-export-page-1'] }, // THE SECOND LIFT: the Word file
      declare: (k) => ({ alive: [[k.from, k.to, FROZEN]] }) },
    { id: 'end', bar: 38, module: 'end', // the end line, the same words as the hero's end card
      declare: (k) => ({ alive: [[r6(k.from + 0.3), k.to, FROZEN]] }) },
  ],
  cues: (k) => [
    { id: 'hook.hit', t: 0, kind: 'accent', grid: false, note: 'the kit’s hit on frame 0: the pain line lands (its sound is chosen with the track)' },
    { id: 'draft.lift', t: k.liftT, kind: 'accent', sfx: 'impact', note: 'THE LIFT: the draft lands as the music lifts' },
    { id: 'draft.accept', t: r6(k.liftT + WR.accept - WR.reply), kind: 'click', grid: false, note: 'Accept on the draft' },
    { id: 'change.reply', t: r6(k.at.change + WR.modifyLands - 37.2), kind: 'accent', grid: false, note: 'the proposal lands: only the changes' },
    { id: 'change.accept', t: r6(k.at.change + WR.accept2 - 37.2), kind: 'click', grid: false, note: 'Accept on the proposal' },
    { id: 'long.reply', t: r6(k.at.long + LG.reply), kind: 'accent', grid: false, note: 'the long question lands, with its marking scheme' },
    { id: 'long.accept', t: r6(k.at.long + LG.accept), kind: 'click', grid: false, note: 'Accept on the long question' },
    { id: 'done.in', t: k.at.done, kind: 'accent', sfx: 'bloom', note: 'THE SECOND LIFT: the finished quiz, the Word file' },
    { id: 'end.in', t: k.at.end, kind: 'accent', note: 'the end line (its own chime sounds)' },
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
    const k = { from, to, liftT, p: (n) => r6(from + n * PULSE), bar: g.bar, snap: g.snap };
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

  const CUES = def.cues({ liftT, at: startOf, bar: g.bar }).sort((x, y) => x.t - y.t);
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

// Every on-screen string, en + zh (FILM.md §3). A line never ends in , . ， 。 ; ； (the doctor enforces it); "AI" stays English inside the
// Chinese; no web address, no model name. "\n" forces a line break. Keys per act id; an act's `copy` field points at another act's lines. The
// Chinese uses the app's own terms: Write = 擬題, Export = 匯出, Accept = 接受, Past papers = 歷屆試題. The last answers (u-yk0v): end card A, the
// trial line kept without its number.
export const COPY = {
  chapters: {},
  job: { head: { en: 'Monday’s quiz needs one more question', zh: '星期一的小測，還欠一條題目' } },
  open: { head: { en: 'Open ✦ Write', zh: '打開 ✦ 擬題' } },
  say: { head: { en: 'Say what you need, in plain words', zh: '用日常說話講出你的需要' }, rhead: { en: 'Say what you need', zh: '講出你的需要' } }, // rhead: the Reels' shorter caption
  pick: { head: { en: 'Pick a past paper question to write like', zh: '選一條歷屆試題作參考' }, rhead: { en: 'Pick a past paper question', zh: '選一條歷屆試題' } },
  plan: { head: { en: 'It shows the plan and the cost first', zh: '先列出計劃和所需點數' } }, // v3: the chat reads the request; the plan card waits for Go
  send: { head: { en: 'It follows real HKDSE questions', zh: '參照真實的 HKDSE 題目' } },
  draft: {
    head: { en: 'A full draft, in HKDSE style', zh: '一條完整、HKDSE 風格的題目' },
    head2: { en: 'HKDSE format is built in', zh: '已內置 HKDSE 格式' },
  },
  accept: { head: { en: 'Nothing changes until you accept', zh: '接受之前不會改動任何內容' } },
  change: {
    head: { en: 'Not right? Ask for a change', zh: '不合心意？直接要求修改' },
    head2: { en: 'Only the changes show', zh: '只顯示改動的地方' },
  },
  long: {
    same: { en: 'Same chat: it knows it’s a long question', zh: '同一個對話，自動分辨長題目' }, // v3: Auto reads LQ from the words
    head: { en: 'Long questions come with a marking scheme', zh: '長題目連評卷參考一併擬好' },
    head2: { en: 'Written like real HKDSE long questions', zh: '參照真實的 HKDSE 長題目' },
  },
  export: { head: { en: 'Export to Word', zh: '匯出成 Word' } },
  done: { head: { en: 'Monday’s quiz, done', zh: '星期一的小測，完成' } },
  title: { name: { en: 'Econ Studio 1.0', zh: '經濟備課室 1.0' } },
  end: {
    ai: { en: 'AI is now in the editor', zh: 'AI 現已加入編輯器' },
    trial: { en: 'New accounts get free trial credits', zh: '新帳戶可獲免費試用點數' },
  },
};
