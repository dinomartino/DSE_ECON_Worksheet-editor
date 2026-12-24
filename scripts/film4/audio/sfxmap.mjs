// Cue → sound: which of the film's moments get to sound, and how. Pure data.
//
// The sounds are synthesised (audio/kit/): soft, warm, tonal, in the music's key (C minor). The music is the star. A sound marks
// only what carries meaning, at most one per beat, and sits 8 to 14 LU under the music at that moment.
//
// Everything that sounds hangs on a CUE of timeline.mjs (`<act>.<name>`; both cuts share the ids). The scene poses the picture from
// the same number, so sound and picture can't drift. CUES lists every cue; null = silent by design. A cue that is missing here
// falls back to its kind (FALLBACK) and is reported as unmapped.
//
// One family of moments, one sound:
//   tick    the point presses something that matters: the ✦ tab, Use as reference, Go, Accept, Export. Never every press
//   plip    something lands: a question is counted, the ceiling drops, the chip, a step, a card, marks adding up
//   glint   a line is drawn or shifts (the two lines cross, demand moves out): the chord as a quick arpeggio
//   bloom   the two lifts: a one-bar riser into the bar line, the hit, the pad
//   bell    the name
//
// A spec: { sound, prio, note | degree?, variant?, gain_db?, dip?, duck?, inside? }, or { hero: …, reels: … } when the cuts differ (a
// cut that is missing from the object is silent)
//   prio     who wins when two sounds fall inside one beat (RULES.minGap): the higher
//   note     plip: exactly this note of the kit ('D5'), for a figure that has to rise
//   degree   plip: 0 | 1 | 2 = the root, third or fifth of the chord under the cue; when the music doesn't play that tone on the
//            beat (harmony.json `pcs`), the nearest other chord tone it does play
//   variant  bloom: 'lift' | 'title'; glint and bell: this voicing of the kit ('Cm') instead of the chord under the cue
//   gain_db  a nudge on top of the sound's rel_lu (negative = softer)
//   dip      { depth (dB, ≤ 3), ramp (s) }: mix.mjs lowers the music by `depth` over the whole bar before the cue, so the lift
//            reads bigger and the riser has room
//   duck     a small dip of the music under this one sound (DUCKS), where SOUNDS gives its kind none
//   inside   true: part of the lead-in to a big sound, so it may play inside that sound's window (RULES.owns)

const press = { sound: 'tick', prio: 4 };
const title = { sound: 'bloom', prio: 10, variant: 'title' };
const drawn = { sound: 'glint', prio: 5 };
const lands = (degree) => ({ sound: 'plip', prio: 6, degree });
const note = (n, more = {}) => ({ sound: 'plip', prio: 6, note: n, ...more });
/**
 * The quiz counts up one ladder, C E♭ G B♭ C, a note for each question that is there. In the gap it stops after three, and the two
 * missing questions are two beats of silence. Question 4 adds its note when it is accepted, question 5 when it is on the paper.
 */
const QUESTION = { 1: 'C5', 2: 'Eb5', 3: 'G5', 4: 'Bb5', 5: 'C6' };
const counted = (n) => ({ hero: note(QUESTION[n], { gain_db: -2 }) }); // the Reels count in half beats: too quick for a sound each
/** The three steps climb the chord of A flat, under the riser: they lead into the first lift. */
const step = (n) => note(n, { inside: true, gain_db: -2 });

export const CUES = {
  // the gap: three questions are counted, two are missing, the shortage is measured; the app's mark draws itself in the gap; ✦ Write is pressed
  'gap.in': null,
  'gap.say-short': null,
  'gap.one': counted(1),
  'gap.two': counted(2),
  'gap.three': counted(3),
  'gap.four': null, // missing
  'gap.five': null, // missing
  'gap.arrow': lands(1),
  // the hero's two lines cross where the music's A flat and C cover the chord's own glint (it starts on A flat 4): F minor's starts on
  // F 5, above them, and the music plays its three notes on that beat too
  'gap.cross': { hero: { ...drawn, variant: 'Fm' }, reels: drawn },
  'gap.say-open': null,
  'gap.star': null, // the glint is still ringing
  'gap.press1': press,

  // ask: the request is typed (the music carries typing), a past paper question is picked
  'ask.in': null,
  'ask.say-say': null,
  'ask.ceiling': lands(2),
  'ask.table': lands(1),
  'ask.press1': null, // opens the picker
  'ask.say-pick': null,
  'ask.press2': null, // ticks the card
  'ask.press3': press, // Use as reference
  'ask.chip': lands(2),

  // run: Send, the plan, Go, three steps
  'run.in': null,
  'run.press1': null, // Send, a beat after the chip
  'run.press2': press, // Go
  'run.say-check': null,
  'run.step1': step('C5'),
  'run.step2': step('Eb5'),
  'run.step3': step('Ab5'),

  // draft: THE FIRST LIFT, then Accept and the frame closing into the page: question 4 is in
  'draft.in': { sound: 'bloom', prio: 10, variant: 'lift', dip: { depth: 3, ramp: 0.3 } },
  'draft.say-draft': null,
  'draft.full': null, // the pad is still opening
  'draft.say-accept': null,
  'draft.press1': press, // Accept
  'draft.close': note(QUESTION[4]),

  // change: demand shifts, only the changes show, Accept
  'change.in': null,
  'change.say-harder': null,
  'change.press1': null, // Send
  'change.points': null,
  'change.shift': drawn,
  'change.only': lands(2),
  'change.say-only': null,
  'change.press2': press, // Accept

  // long: 4 + 2 + 2 climb B flat; the third lands on the track's own hit (bar 28); the scheme counts to the same note
  'long.in': null,
  'long.say-long': null,
  'long.press1': null, // Send
  'long.say-marks': null,
  'long.a': note('D5'),
  'long.b': note('F5'),
  'long.c': note('Bb5'),
  'long.say-scheme': null,
  'long.scheme': null,
  'long.eight': note('Bb5'),
  'long.press2': press, // Accept

  // finish: the breakdown stays almost empty; question 5 is in; the teacher presses Checked, then Both and Export
  'finish.in': null,
  'finish.say-format': null,
  'finish.five': note(QUESTION[5]),
  'finish.say-yours': null,
  'finish.press1': press, // Checked
  'finish.say-export': null,
  'finish.press2': press, // Checked, the other question
  'finish.press3': null, // Both, a beat before Export
  'finish.press4': press, // Export
  'finish.square': null, // inside the riser

  // done: THE SECOND LIFT, the gap closes, the mark, the name
  'done.in': { hero: title, reels: { ...title, gain_db: -1, duck: 'title' } }, // the Reels mix is 1 dB louder: here the sum is made to fit, so its limiter stays idle
  'done.say-done': null,
  'done.closed': lands(0), // when the pad has opened (hero)
  'done.key': { ...lands(2), prio: 5 }, // the answer key lies beside the paper (hero)
  'done.mark': null, // the bell follows on the next beat
  // the Reels name comes while the second lift is still full: its bell plays C and G, the two notes the music itself plays strongest
  // there, and not the low A flat of the chord's own bell, which the bass and the pad cover
  'done.say-name': { hero: { sound: 'bell', prio: 9 }, reels: { sound: 'bell', prio: 9, variant: 'Cm', gain_db: 1.5 } },
  'done.say-line': null,
  'done.facts': { hero: { ...lands(1), prio: 5, gain_db: -3 } }, // the quietest sound of the film; in the Reels the bell is still ringing
  'done.say-facts': null,
  'done.say-get': null,
};

/** What a cue that is not in CUES does, by its kind (timeline.mjs). */
export const FALLBACK = { lift: { sound: 'bloom', prio: 10, variant: 'lift' }, click: press, beat: lands(1), act: null, words: null };

/**
 * The sounds.
 *   rel_lu  loudness against the music: the sound's loudest momentary loudness sits this many LU from the music's own at the cue
 *           (it follows the music up through the lifts and down in the quiet bars, clamped by LEVEL). A tick lasts a few ms, so
 *           its number is far lower
 *   pick    which kit file plays: 'cycle' (variants in turn), 'note' (the cue's note or degree), 'chord' (the cue's variant, or
 *           the chord under the cue, harmony.json), 'variant' (the cue's)
 *   duck    a small dip of the music under it (DUCKS)
 */
export const SOUNDS = {
  tick: { rel_lu: -20, pick: 'cycle' },
  plip: { rel_lu: -12, pick: 'note' },
  glint: { rel_lu: -12, pick: 'chord' },
  bloom: { rel_lu: -8, pick: 'variant' },
  bell: { rel_lu: -11, pick: 'chord', duck: 'bell' },
};

/** The music under a sound that needs a little room (mix.mjs): dB, then seconds. */
export const DUCKS = {
  bell: { depth: 1, pre: 0.02, hold: 0.3, release: 0.8 },
  title: { depth: 0.7, pre: 0.004, hold: 0.8, release: 0.6 },
};

/**
 * The music's momentary loudness is read over 400 ms centred at the cue (a floor keeps a sound under near-silence from
 * vanishing); the gain that follows is clamped. A sound's own peak also stays `peakMargin` dB under the music's loudest sample
 * around it: no sample of the kit is ever louder than the music's hits.
 */
export const LEVEL = { musicFloor: -30, minGain: -40, maxGain: 0, peakMargin: 6, peakWindow: [-0.1, 0.4] };

export const RULES = {
  minGap: 0.46, // s: at most one sound per beat (0.465 s at 129 BPM), the higher prio wins
  // A big sound owns a window: no lower-priority sound inside [t + a, t + b], unless its spec says `inside`.
  owns: { bloom: [-1.9, 1.5], bell: [-0.5, 1.2] },
};

/**
 * What a cut's start and end sound like (mix.mjs): the loudness target, the fade-out (a raised cosine over `fadeBars` bars that ends
 * exactly at the cut's DURATION) and a few ms of fade-in (both cuts start inside the track). `suffix` names the cut's files.
 */
export const CUT_AUDIO = {
  hero: { suffix: '', target: -16, fadeBars: 2, fadeIn: 0.004 },
  reels: { suffix: '-reels', target: -15, fadeBars: 1.5, fadeIn: 0.004 },
};

/** The spec of a cue in a cut, or null when it makes no sound. */
export function specOf(cue, cutId) {
  if (!(cue.id in CUES)) return FALLBACK[cue.kind] ?? null;
  const c = CUES[cue.id];
  return !c || 'sound' in c ? c : c[cutId] ?? null;
}
