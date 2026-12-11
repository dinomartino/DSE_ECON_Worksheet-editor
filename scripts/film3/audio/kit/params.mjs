// The SFX kit's parameters (FILM.md §6): pure data, read by gen.mjs. Every pitch is C natural minor
// (Digital Clouds, harmony.json: C minor; the progression is Eb / Ab / Cm with Gm and Bb in the middle,
// all inside C D Eb F G Ab Bb) and mostly the C minor pentatonic C Eb F G Bb, which sits on every chord
// of the track. Never C# (the track's A-flat-major colour) and never a leading tone. Chords are the six
// triads harmony.json can name; a variant is picked by the chord under its event. Times in s, levels in
// dB, frequencies in Hz. Every sound goes through the same ROOM, so they read as one instrument in one
// space; `wet` is the reverb's share of the sound's energy (≤ 0.25). Nothing sits below 110 Hz (every
// pitch is C3 or higher, and HIGHPASS cuts the rest): the track's kick and sub own that.

/** The one shared room: a short warm space (RT60 0.6 s low, 0.3 s above 2.5 kHz). */
export const ROOM = { rt: 0.6, rtHigh: 0.3, split: 2500, preDelay: 0.012, length: 1.0, early: [[7, 0.5], [13, 0.35], [21, 0.25]], seed: 7 };

/** Every sound is peak-normalised to this before the mix (sfxmap.mjs sets the levels). */
export const PEAK_DBFS = -3;

/** Every sound goes through a high-pass at this (Hz, 2nd order): the track's kick and sub own what is below. */
export const HIGHPASS = 90;

/** The key the kit is in (check.py reads it beside harmony.json's own scale). */
export const KEY = { tonic: 'C', mode: 'minor', scale: ['C', 'D', 'Eb', 'F', 'G', 'Ab', 'Bb'], pentatonic: ['C', 'Eb', 'F', 'G', 'Bb'] };

/** The triads harmony.json names (root, third, fifth), all diatonic to C minor. */
export const CHORDS = { Cm: ['C', 'Eb', 'G'], Fm: ['F', 'Ab', 'C'], Gm: ['G', 'Bb', 'D'], Eb: ['Eb', 'G', 'Bb'], Ab: ['Ab', 'C', 'Eb'], Bb: ['Bb', 'D', 'F'] };

export const KIT = {
  // A tiny soft click: a few ms of band-passed noise (2.5 ms rise) + a faint high sine in key. Real clicks only.
  tick: {
    wet: 0.08,
    variants: [{ id: 'a', body: 'G6', seed: 1 }, { id: 'b', body: 'Eb6', seed: 2 }, { id: 'c', body: 'C7', seed: 3 }],
    noise: { ms: 8, band: [1400, 4200], q: 0.8, attack: 0.0025, decay: 0.0015 }, body: { level: -12, decay: 0.025 }, thump: { hz: 196, level: -9, decay: 0.012 },
    fade: [0.002, 0.015],
  },
  // A rounded drop: sine + a little triangle, sliding down 2 semitones into the note in 30 ms,
  // soft 5 ms attack, ~0.5 s ring. One file per scale degree (register C5..Bb5).
  plip: {
    wet: 0.18,
    notes: ['C5', 'D5', 'Eb5', 'F5', 'G5', 'Ab5', 'Bb5'],
    attack: 0.005, glide: { semis: 2, dur: 0.03 }, decay: 0.16, length: 0.6, triangle: 0.1, octave: -16, lowpass: 4000,
    fade: [0.005, 0.03],
  },
  // A gentle swish: band-passed noise whose centre sweeps up, rising slowly and falling faster;
  // the event lands on its peak + anchor. Sizes s (short cut) and m (a camera travel).
  air: {
    wet: 0.12,
    variants: [
      { id: 's', length: 0.28, peakAt: 0.6, sweep: [500, 1500], seed: 11 },
      { id: 'm', length: 0.45, peakAt: 0.55, sweep: [350, 1200], seed: 12 },
    ],
    q: 0.9, body: { lowpass: 900, level: -8 }, lowpass: 5000, pan: [-0.25, 0.25], anchor: -0.03,
    fade: [0.02, 0.06],
  },
  // A soft rising shimmer: the chord under the event as a quick arpeggio (root, third, fifth,
  // then the octave, 60 ms apart), each note gliding up from 25 cents flat, with an airy breath.
  glint: {
    wet: 0.22,
    chords: { Cm: ['C5', 'Eb5', 'G5', 'C6'], Fm: ['F5', 'Ab5', 'C6', 'F6'], Gm: ['G4', 'Bb4', 'D5', 'G5'], Eb: ['Eb5', 'G5', 'Bb5', 'Eb6'], Ab: ['Ab4', 'C5', 'Eb5', 'Ab5'], Bb: ['Bb4', 'D5', 'F5', 'Bb5'] },
    step: 0.06, levels: [0, -2, -4, -8], attack: 0.012, decay: 0.32, length: 1.3, flat: 25, glideDur: 0.08, partial2: -18,
    breath: { band: [2500, 5500], level: -30, dur: 0.35 }, lowpass: 6500,
    fade: [0.004, 0.08],
  },
  // A short hit (cue hook.hit, the first frame of the Reels cut): a soft round thump (G3 gliding to C3
  // in 45 ms, 0.2 s of decay), a tap of band-passed noise on top of it and a faint C5 ping. No sub.
  hit: {
    wet: 0.14,
    thump: { from: 196, to: 'C3', glide: 0.045, attack: 0.003, decay: 0.16, octave: -9 },
    tap: { band: [1100, 5200], q: 0.8, ms: 14, attack: 0.001, decay: 0.006, level: -9 },
    ping: { note: 'C5', level: -17, decay: 0.12 },
    length: 0.5,
    fade: [0.002, 0.12],
  },
  // The lifts (cues r1.lift and title.in): a lead-in over one bar (a Cm7 swell with a rising filtered
  // noise, cut 20 ms before the hit) → a round thump (G3 → C3 in 70 ms, an octave above it) with a
  // soft felt tap and a short crash of filtered noise → an in-key pad after (Cm add9 / Eb add6). The two
  // variants share the notes C Eb G Bb, which every chord of this track holds; `title` is the bigger one.
  bloom: {
    wet: 0.22,
    variants: [
      {
        id: 'lift',
        swell: { length: 1.86, notes: ['C3', 'G3', 'Eb4', 'Bb4'], curve: 2.6, level: 0, noise: -20, noiseSweep: [250, 5200], lowpass: 3000, gap: 0.02 },
        thump: { from: 196, to: 'C3', glide: 0.07, attack: 0.003, decay: 0.30, octave: -8, felt: { lowpass: 350, level: -16, dur: 0.03 } },
        crash: { band: [1500, 6000], level: -17, attack: 0.004, decay: 0.45 },
        pad: { notes: ['C4', 'G4', 'Bb4', 'Eb5', 'G5'], levels: [0, -3, -3, -6, -10], attack: 0.25, decay: 1.4, length: 3.2, detune: 4, level: -7, lowpass: 4500, trem: { hz: 5, depth: 0.08 } },
      },
      {
        id: 'title',
        swell: { length: 1.86, notes: ['C3', 'G3', 'Eb4', 'Bb4', 'G4'], curve: 2.3, level: 1, noise: -18, noiseSweep: [250, 6000], lowpass: 3600, gap: 0.02 },
        thump: { from: 196, to: 'C3', glide: 0.07, attack: 0.003, decay: 0.34, octave: -7, felt: { lowpass: 380, level: -15, dur: 0.03 } },
        crash: { band: [1600, 6500], level: -15, attack: 0.004, decay: 0.55 },
        pad: { notes: ['Eb4', 'G4', 'Bb4', 'C5', 'Eb5', 'G5'], levels: [0, -2, -3, -5, -8, -11], attack: 0.3, decay: 1.8, length: 3.6, detune: 4, level: -7, lowpass: 5000, trem: { hz: 5, depth: 0.08 } },
      },
    ],
    fade: [0.05, 0.4],
  },
  // A warm FM bell (carrier:modulator 1:1, index falling 2.2 → 0.4) + a quiet inharmonic shimmer
  // partial: the root and fifth of the chord under the event (the end card's line, the last stab).
  bell: {
    wet: 0.2,
    variants: [
      { id: 'Cm', notes: [['C5', 0], ['G5', -9]] }, { id: 'Fm', notes: [['F5', 0], ['C6', -9]] }, { id: 'Gm', notes: [['G4', 0], ['D5', -9]] },
      { id: 'Eb', notes: [['Eb5', 0], ['Bb5', -9]] }, { id: 'Ab', notes: [['Ab4', 0], ['Eb5', -9]] }, { id: 'Bb', notes: [['Bb4', 0], ['F5', -9]] },
    ],
    attack: 0.004, index: [2.2, 0.4], indexDecay: 0.5, decay: [0.25, 1.6], fastShare: 0.35, shimmer: { ratio: 3.01, level: -24, decay: 0.3 }, length: 3.4, lowpass: 6000,
    fade: [0.004, 0.3],
  },
  // A soft felt-piano dyad (root + fifth + octave), low, slow to speak: a page landing.
  chapter: {
    wet: 0.18,
    chords: { Cm: ['C3', 'G3', 'C4'], Fm: ['F3', 'C4', 'F4'], Gm: ['G3', 'D4', 'G4'], Eb: ['Eb3', 'Bb3', 'Eb4'], Ab: ['Ab3', 'Eb4', 'Ab4'], Bb: ['Bb3', 'F4', 'Bb4'] },
    levels: [0, -4, -7], partials: 8, rolloff: 1.6, decay: 1.8, inharm: 0.0004, attack: 0.008, hammer: { lowpass: 1200, level: -26, dur: 0.008 }, length: 2.6, lowpass: 3500,
    fade: [0.008, 0.25],
  },
};

/** The reel (audio/kit/reel.mp3): every kit file in this order, 0.6 s apart. */
export const REEL_GAP = 0.6;
