// The kit's parameters: five instruments, pure data, read by gen.mjs. Every pitch is C natural minor (Digital Clouds,
// harmony.json: the progression is Eb / Ab / Cm with Gm and Bb in the middle, all inside C D Eb F G Ab Bb). Never C# (the track's
// A-flat-major colour) and never a leading tone. Chords are the six triads harmony.json can name; a variant is picked by the
// chord under its cue. Times in s, levels in dB, frequencies in Hz. Every sound goes through the same ROOM, so they read as one
// instrument in one space; `wet` is the reverb's share of the sound's energy (≤ 0.25). Every pitch is C3 or higher and HIGHPASS
// cuts the rest: the track's kick and sub own what is below.

/** The one shared room: a short warm space (RT60 0.6 s low, 0.3 s above 2.5 kHz). */
export const ROOM = { rt: 0.6, rtHigh: 0.3, split: 2500, preDelay: 0.012, length: 1.0, early: [[7, 0.5], [13, 0.35], [21, 0.25]], seed: 7 };

/** Every sound is peak-normalised to this before the mix (sfxmap.mjs sets the levels). */
export const PEAK_DBFS = -3;

/** Every sound goes through a high-pass at this (Hz, 2nd order): the track's kick and sub own what is below. */
export const HIGHPASS = 90;

export const KIT = {
  // A tiny soft click: a few ms of band-passed noise (2.5 ms rise) + a faint high sine in key. Real presses only.
  tick: {
    wet: 0.08,
    variants: [{ id: 'a', body: 'G6', seed: 1 }, { id: 'b', body: 'Eb6', seed: 2 }, { id: 'c', body: 'C7', seed: 3 }],
    noise: { ms: 8, band: [1400, 4200], q: 0.8, attack: 0.0025, decay: 0.0015 }, body: { level: -12, decay: 0.025 }, thump: { hz: 196, level: -9, decay: 0.012 },
    fade: [0.002, 0.015],
  },
  // A rounded drop: sine + a little triangle, sliding down 2 semitones into the note in 30 ms,
  // soft 5 ms attack, ~0.5 s ring. One file per note of the scale, C5 to C6.
  plip: {
    wet: 0.18,
    notes: ['C5', 'D5', 'Eb5', 'F5', 'G5', 'Ab5', 'Bb5', 'C6'],
    attack: 0.005, glide: { semis: 2, dur: 0.03 }, decay: 0.16, length: 0.6, triangle: 0.1, octave: -16, lowpass: 4000,
    fade: [0.005, 0.03],
  },
  // A soft rising shimmer: the chord under the cue as a quick arpeggio (root, third, fifth,
  // then the octave, 60 ms apart), each note gliding up from 25 cents flat, with an airy breath.
  glint: {
    wet: 0.22,
    chords: { Cm: ['C5', 'Eb5', 'G5', 'C6'], Fm: ['F5', 'Ab5', 'C6', 'F6'], Gm: ['G4', 'Bb4', 'D5', 'G5'], Eb: ['Eb5', 'G5', 'Bb5', 'Eb6'], Ab: ['Ab4', 'C5', 'Eb5', 'Ab5'], Bb: ['Bb4', 'D5', 'F5', 'Bb5'] },
    step: 0.06, levels: [0, -2, -4, -8], attack: 0.012, decay: 0.32, length: 1.3, flat: 25, glideDur: 0.08, partial2: -18,
    breath: { band: [2500, 5500], level: -30, dur: 0.35 }, lowpass: 6500,
    fade: [0.004, 0.08],
  },
  // The two lifts: a lead-in over one bar (a Cm7 swell with a rising filtered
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
  // partial: the root and fifth of the chord under the cue. The name.
  bell: {
    wet: 0.2,
    variants: [
      { id: 'Cm', notes: [['C5', 0], ['G5', -9]] }, { id: 'Fm', notes: [['F5', 0], ['C6', -9]] }, { id: 'Gm', notes: [['G4', 0], ['D5', -9]] },
      { id: 'Eb', notes: [['Eb5', 0], ['Bb5', -9]] }, { id: 'Ab', notes: [['Ab4', 0], ['Eb5', -9]] }, { id: 'Bb', notes: [['Bb4', 0], ['F5', -9]] },
    ],
    attack: 0.004, index: [2.2, 0.4], indexDecay: 0.5, decay: [0.25, 1.6], fastShare: 0.35, shimmer: { ratio: 3.01, level: -24, decay: 0.3 }, length: 3.4, lowpass: 6000,
    fade: [0.004, 0.3],
  },
};
