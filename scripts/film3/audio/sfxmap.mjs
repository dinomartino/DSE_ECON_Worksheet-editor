// Event → kit sound, and which events get to sound at all (FILM.md §6). Pure data.
// The kit is synthesised (audio/kit/): soft, warm, tonal, in the music's key (C minor). The music is the
// star: a sound marks only what carries meaning (the lift, a reply arriving, an accept, the end card),
// at most one per beat, 8 to 14 LU under the music's own loudness at that moment (SOUNDS rel_lu).
//
// Three kinds of event reach the map:
//   a CUE (source 'cue', an `id` from timeline.mjs)   CUES[id]: a sound, or null = silent by design
//   a clip event (a click you see in the footage)      MAP[kind]: tick
//   a scene event (kind or `sfx` = whoosh, chime …)    MAP[kind]
// A cue whose id is not in CUES falls back to its `sfx` / `kind` through MAP (so a new cue with
// `sfx: 'impact'` still sounds) and is listed as "unmapped" in sfx-events.json.
//
// CUES[id] = { sound, prio, variant?, degree?, gain_db?, dip? }  or  { hero: …, reels: … } for a cue that sounds
//   different in the two cuts (a cut missing from the object is silent)
//   prio     who wins when two sounds fall inside one beat (RULES.minGap): the higher
//   variant  the kit file of the sound ('lift' | 'title' for the bloom, 'soft' for the hit)
//   degree   0 | 1 | 2 = the root, third or fifth of the chord under the event (plip, pitched); when the music does not play
//            that tone on the beat (harmony.json `pcs`), the nearest other chord tone it does play
//   gain_db  a person's nudge on top of the sound's rel_lu (negative = softer)
//   dip      { depth (dB, ≤ 3), ramp (s) }: mix.mjs lowers the music by `depth` over the whole bar before the cue (a
//            flat shelf, its `ramp`-long slope in ending on that bar line, back to full on the cue's sample) so a lift reads bigger
//
// SOUNDS[sound]
//   rel_lu  target loudness against the music: the sound's loudest momentary loudness sits this many LU from the
//           music's momentary loudness at the event (loudness-aware: it follows the music up through the lifts and
//           down in the quiet bars, clamped by LEVEL). A tick is a few ms long, so its number is far lower
//   pick    which file of the sound plays: 'chord' (the chord under the event, harmony.json), 'degree' (a chord
//           tone, the cue's `degree`), 'cycle' (variants in turn), 'cue' (the cue's `variant`) or a variant id
//   panX    events carrying x (frame px of a 2880 wide clip) pan by position, ±panX

const tick = { sound: 'tick', prio: 4 };
export const MAP = {
  click: tick, dblclick: tick, toggle: tick, drag: tick, 'drag-start': tick, tick,
  pop: { sound: 'plip', prio: 6 }, drop: { sound: 'plip', prio: 6 }, shimmer: { sound: 'plip', prio: 5 }, swell: { sound: 'plip', prio: 5 },
  'drag-end': { sound: 'plip', prio: 3 }, // a release: only when no click owns the beat
  pencil: { sound: 'glint', prio: 5 }, 'draw-on': { sound: 'glint', prio: 5 }, draw: { sound: 'glint', prio: 5 }, stroke: { sound: 'glint', prio: 5 },
  whoosh: { sound: 'air', prio: 2, size: 'm' }, 'whoosh-m': { sound: 'air', prio: 2, size: 'm' }, 'whoosh-l': { sound: 'air', prio: 2, size: 'm' },
  'whoosh-s': { sound: 'air', prio: 2, size: 's' }, 'whoosh-small': { sound: 'air', prio: 2, size: 's' }, air: { sound: 'air', prio: 2, size: 's' },
  impact: { sound: 'bloom', prio: 10, variant: 'lift' }, hit: { sound: 'hit', prio: 9 }, bloom: { sound: 'bloom', prio: 10, variant: 'lift' },
  chime: { sound: 'bell', prio: 9 }, end: { sound: 'bell', prio: 9 }, bell: { sound: 'bell', prio: 9 },
  chapter: { sound: 'chapter', prio: 8 },
  // Silent: the music carries typing, paper and page moves; the bloom carries its own build.
  key: null, type: null, typing: null, paper: null, page: null, turn: null, shutter: null, snap: null,
  riser: null, sparkle: null, accent: null, breath: null, clip: null, paragraph: null, 'missing-clip': null,
};

const accept = { sound: 'tick', prio: 7, gain_db: -2 }; // Accept is clicked: a soft tick that wins its beat from the footage's own click
const reply = (degree) => ({ sound: 'plip', prio: 6, degree }); // the answer lands: a soft pitched arrival
/** The cues of timeline.mjs. null = silent by design (the music's own bar line marks a cut). */
export const CUES = {
  'hook.hit': { reels: { sound: 'hit', prio: 9, variant: 'soft' } }, // frame 0 of the Reels cut: the pain line lands
  'cold.in': null,
  'build.in': { hero: { sound: 'plip', prio: 6, degree: 2 } }, // the dot lands in the page
  'ask.in': { hero: { sound: 'glint', prio: 7 } }, // the dot becomes ✦
  'breath.in': null, // silent: the lift's riser (inside the bloom file) starts by itself one bar before r1.lift
  'r1.lift': { sound: 'bloom', prio: 10, variant: 'lift', dip: { depth: 3, ramp: 0.3 } }, // THE LIFT: a one-bar riser into the bar line, the hit, the pad
  'r1.accept': accept,
  'r2.in': null, 'r3.in': null, 'r4.in': null, 'r5.in': null,
  'r2.close': null, // a camera cut on the beat before the question is written (the hero): the click that follows has its tick
  'r2.reply': reply(0), 'r3.reply': reply(1), 'r4.reply': reply(2), 'r5.reply': reply(0),
  'r2.accept': accept, 'r3.accept': accept, 'r4.accept': accept, 'r5.accept': accept,
  'title.in': { sound: 'bloom', prio: 10, variant: 'title' }, // the second lift: the title card
  'end.in': { hero: { sound: 'chapter', prio: 8, gain_db: -1 }, reels: { sound: 'bell', prio: 9 } }, // the Word file lands / the end line
  'end.less': { hero: { sound: 'plip', prio: 6, degree: 0 } },
  'end.more': { hero: { sound: 'plip', prio: 6, degree: 2 } }, // a fifth above "less": the pair rises
  'end.ai': { hero: { sound: 'bell', prio: 9 } }, // AI is now in the editor
  'end.trial': { hero: { sound: 'plip', prio: 5, degree: 1, gain_db: -3 } }, // the quietest sound of the film; the bell of end.ai owns its window while that cue is under 1.2 s away
};

export const SOUNDS = {
  tick: { rel_lu: -19, pick: 'cycle', panX: 0.2 },
  plip: { rel_lu: -12, pick: 'degree' },
  air: { rel_lu: -17 },
  glint: { rel_lu: -12, pick: 'chord' },
  chapter: { rel_lu: -11, pick: 'chord' },
  hit: { rel_lu: -10, pick: 'cue' },
  bloom: { rel_lu: -8, pick: 'cue' },
  bell: { rel_lu: -11, pick: 'chord', duck: 'bell' },
};

/** A small dip of the music under a sound that must sit just above it (mix.mjs): dB, then seconds. */
export const DUCKS = {
  bell: { depth: 1, pre: 0.02, hold: 0.3, release: 0.8 },
};

/** What each sound marks (the reel's legend, REEL.md). */
export const USED_FOR = {
  tick: 'a real click you see in the footage, and Accept (cue rN.accept)',
  plip: 'an arrival: the dot, a reply landing (rN.reply), the end card pair, pitched to a chord tone',
  air: 'a camera travel or a cut that lands off the music accents (s: cut, m: travel)',
  glint: 'the dot becoming ✦ (cue ask.in), the chord as a quick arpeggio',
  chapter: 'the Word file landing on the end card (hero)',
  hit: 'the Reels cut’s frame 0 (cue hook.hit): the pain line lands',
  bloom: 'the lifts (cues r1.lift, title.in): a one-bar riser, the hit, the pad',
  bell: 'AI is now in the editor (end.ai) and the Reels end line (end.in)',
};

/**
 * Loudness-aware level: music momentary loudness is read over 400 ms centred at the event (a
 * floor keeps a sound under near-silence from vanishing); the resulting gain is clamped. A sound's
 * own peak also stays `peakMargin` dB under the music's loudest sample around it (no sample of the
 * kit is ever louder than the music's hits).
 */
export const LEVEL = { musicFloor: -30, minGain: -40, maxGain: 0, peakMargin: 6, peakWindow: [-0.1, 0.4] };

export const RULES = {
  minGap: 0.46, // s: at most one sound per beat (0.465 s at 129 BPM), the higher prio wins
  // A big sound owns a window: no lower-priority sound inside [t + a, t + b].
  owns: { bloom: [-1.9, 1.5], bell: [-0.5, 1.2], chapter: [-0.5, 0.8], hit: [-0.1, 0.5] },
  // A cut that lands on a strong music accent needs no air (harmony.json accent percentile).
  accent: { sounds: ['air'], pct: 80, tol: 0.04 },
  // Typing: key events are silent; a click inside a run (keys within runGap on both sides) joins it.
  runGap: 0.4,
  doubleGap: 0.15, // s: a click this soon after a click is the second half of a double-click
  // Events that say nothing the music does not: matched on scene + label prefix, or a label part.
  // `clipsOf: <scene>` drops every click the footage placed in that scene.
  drop: [
    { labelHas: 'off frame', why: 'the viewer does not see the click' },
    { clipsOf: 'build', why: 'the build is a montage of glimpses: the footage\u2019s own clicks are not heard, the music carries it' },
  ],
};

/**
 * What a cut's end and start sound like (mix.mjs): the loudness target, the fade-out (ends exactly at the cut's
 * DURATION, a raised cosine over `fadeBars` bars) and a short fade-in where the cut starts inside the track.
 * `suffix` names the cut's files beside the hero's (sfx.wav / mix.wav).
 */
export const CUT_AUDIO = {
  hero: { suffix: '', target: -16, fadeBars: 2, fadeIn: 0 },
  reels: { suffix: '-reels', target: -15, fadeBars: 1.5, fadeIn: 0.004 },
};

/** The sound spec of cue `id` in cut `cutId`: a spec, null (silent by design) or undefined (not in CUES). */
export function cueSpec(id, cutId) {
  if (!(id in CUES)) return undefined;
  const c = CUES[id];
  if (c === null) return null;
  return 'sound' in c ? c : c[cutId] ?? null;
}

/**
 * Resolve an event to { sound, prio, size?, variant?, degree?, gain_db?, dip?, mapped } or null when it makes no
 * sound. A cue goes by its id (CUES), anything else by `sfx` ?? `kind` (MAP).
 */
export function kindOf(e, cutId = 'hero') {
  if (e.source === 'cue' && e.id) {
    const c = cueSpec(e.id, cutId);
    if (c !== undefined) return c ? { ...c, mapped: true } : null;
  }
  const k = e.sfx ?? e.kind;
  if (!k || k === 'sfx' || !(k in MAP) || !MAP[k]) return null;
  const m = MAP[k];
  return { ...m, size: m.sound === 'air' ? (e.size === 'l' ? 'm' : e.size ?? m.size) : undefined, mapped: e.source !== 'cue' };
}
