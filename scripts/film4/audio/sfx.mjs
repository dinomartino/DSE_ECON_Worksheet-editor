#!/usr/bin/env node
// Lays the synthesised kit (audio/kit/) on each cut's cues → $FILM_OUT/audio/sfx.wav (the hero) and sfx-reels.wav (the Reels):
// 48 kHz stereo, float32, sounds only (mix.mjs puts them over the music), and sfx-events[-reels].json beside them: every sound that
// plays (time, kit file, what it marks, level, the sample it lands on) and every cue left silent, with why. The cues are read
// straight from timeline.mjs, so there is nothing to fetch and nothing to go stale. Deterministic. A sound's ANCHOR sample (its
// onset, kit/gen.mjs) is put on the sample of its cue's time, so the two agree to the sample. Which cues sound, and how: sfxmap.mjs.
//   node scripts/film4/audio/sfx.mjs [--cut=hero|reels] [--dir=<dir>]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BAR, CUTS } from '../timeline.mjs';
import { AUDIO, KIT_DIR, MUSIC_FILE } from '../paths.mjs';
import { SOUNDS, RULES, LEVEL, CUES, specOf } from './sfxmap.mjs';
import { ensureKit } from './kit/gen.mjs';
import { kPower, momentary, PCS, SR } from './kit/dsp.mjs';
import { readWav, writeWav } from './wav.mjs';
import { cli, cutIds, outputs } from './cli.mjs';

const db = (x) => 10 ** (x / 20);
const HARMONY = JSON.parse(readFileSync(new URL('./kit/harmony.json', import.meta.url), 'utf8'));
const REPEAT = 1.5; // s: a note picked by degree is not the one sounded under this long ago, when another chord tone is played
const HEARD = 0.35; // a chord tone counts as played on a beat when its chroma is at least this share of the beat's strongest note

/** The chord sounding at film time t of a cut (harmony.json, one per beat, in track time). */
export function chordAt(t, offset) {
  const tt = t + offset;
  let c = HARMONY.chords[0];
  for (const x of HARMONY.chords) if (x.t <= tt + 0.02) c = x;
  return c;
}

/**
 * What the music does around film time t of a cut: momentary loudness (LUFS, 400 ms) and the loudest sample over [t0, t1] (dBFS).
 * null when the master is missing.
 */
export function musicProbe(offset, file = MUSIC_FILE) {
  if (!existsSync(file)) return null;
  const w = readWav(file), pw = kPower(w.ch), hop = SR / 100, pk = new Float32Array(Math.floor(w.n / hop));
  for (let j = 0; j < pk.length; j++) {
    let m = 0;
    for (const c of w.ch) for (let i = j * hop; i < (j + 1) * hop; i++) m = Math.max(m, Math.abs(c[i]));
    pk[j] = m;
  }
  const at = (t) => Math.round((t + offset) * 100);
  return {
    lufs: (t) => momentary(pw, at(t)),
    peakDb: (t0, t1) => {
      let m = 1e-9;
      for (let j = Math.max(0, at(t0)); j <= Math.min(pk.length - 1, at(t1)); j++) m = Math.max(m, pk[j]);
      return 20 * Math.log10(m);
    },
  };
}

/** Cues → the ones that sound ({ cue, sound, prio, … }), the silent ones with why, and the ids sfxmap.mjs does not list. */
export function select(cues, cutId) {
  const silent = [], cands = [], unmapped = [];
  const leave = (cue, why) => silent.push({ t: +cue.t.toFixed(4), cue: cue.id, why });
  for (const cue of [...cues].sort((a, b) => a.t - b.t)) {
    if (!(cue.id in CUES)) unmapped.push(cue.id);
    const spec = specOf(cue, cutId);
    if (spec) cands.push({ cue, ...spec });
    else leave(cue, cue.id in CUES ? 'by design' : `${cue.kind}: silent, and not in sfxmap.mjs`);
  }
  // One sound per beat: the highest priority first, then the earlier one; a big sound owns a window around it.
  const kept = [];
  for (const c of [...cands].sort((a, b) => b.prio - a.prio || a.cue.t - b.cue.t)) {
    const near = kept.find((k) => Math.abs(k.cue.t - c.cue.t) < RULES.minGap);
    const owner = c.inside ? null : kept.find((k) => RULES.owns[k.sound] && k.prio > c.prio && c.cue.t >= k.cue.t + RULES.owns[k.sound][0] && c.cue.t <= k.cue.t + RULES.owns[k.sound][1]);
    if (owner ?? near) leave(c.cue, `${(owner ?? near).sound} ${(owner ?? near).cue.id} at ${(owner ?? near).cue.t.toFixed(2)} s owns the ${owner ? 'window' : 'beat'}`);
    else kept.push(c);
  }
  return { kept: kept.sort((a, b) => a.cue.t - b.cue.t), silent: silent.sort((a, b) => a.t - b.t), unmapped };
}

const pcOf = (note) => note.replace(/\d+$/, '');

/** The kit file a sound plays (sfxmap SOUNDS[sound].pick); `n` = how many of this sound came before, `avoid` = the note just sounded. */
function pickFile(c, n, files, offset, avoid) {
  const own = files.filter((f) => f.sound === c.sound), pick = SOUNDS[c.sound].pick;
  const need = (f, what) => {
    if (!f) throw new Error(`sfx: ${c.cue.id}: the kit has no ${c.sound} "${what}"`);
    return f;
  };
  if (pick === 'cycle') return own[n % own.length];
  if (pick === 'variant') return need(own.find((f) => f.name === `${c.sound}-${c.variant}`), c.variant);
  const ch = chordAt(c.cue.t, offset);
  if (pick === 'chord') return need(own.find((f) => f.name === `${c.sound}-${c.variant ?? ch.chord}`), c.variant ?? ch.chord);
  if (c.note) return need(own.find((f) => f.notes[0] === c.note), c.note);
  // the cue's degree; when the music does not play that chord tone on this beat (the label is an estimate), the first of the others
  // that it does play, and not the note just sounded
  const order = [c.degree, ...ch.tones.keys()].filter((d, i, all) => all.indexOf(d) === i);
  const heard = (d) => ch.pcs[PCS.indexOf(ch.tones[d])], ok = (d) => heard(d) >= HEARD;
  const d = ok(c.degree) ? c.degree : order.find((x) => ok(x) && ch.tones[x] !== avoid) ?? order.find(ok) ?? [...order].sort((a, b) => heard(b) - heard(a))[0];
  return need(own.find((f) => pcOf(f.notes[0]) === ch.tones[d]), ch.tones[d]);
}

/**
 * Cues → voices: { cue, sound, file, event_t, cue_n (the cue's sample), start_n (the film sample of the file's sample 0, may be
 * negative), anchor_n, len (s), gain_db, music_lufs, capped, duck, dip, what }. `music` = musicProbe().
 */
export function plan(cutId, { music = musicProbe(CUTS[cutId].offset), files = ensureKit() } = {}) {
  const cut = CUTS[cutId], N = Math.round(cut.DURATION * SR);
  const { kept, silent, unmapped } = select(cut.CUES, cutId);
  // the music is lower in the bar before a lift that asks for a dip: a sound there is set against the music as it is heard
  const shelves = kept.filter((c) => c.dip).map((c) => ({ from: c.cue.t - BAR, to: c.cue.t - 0.02, depth: c.dip.depth }));
  const dipAt = (t) => shelves.find((s) => t >= s.from && t < s.to)?.depth ?? 0;
  const count = {}, voices = [];
  let last = null; // the last plip: { t, pc }
  for (const c of kept) {
    const n = (count[c.sound] = (count[c.sound] ?? -1) + 1), S = SOUNDS[c.sound], t = +c.cue.t.toFixed(6);
    const f = pickFile(c, n, files, cut.offset, last && t - last.t < REPEAT ? last.pc : null);
    if (S.pick === 'note') last = { t, pc: pcOf(f.notes[0]) };
    const loud = music ? Math.max(LEVEL.musicFloor, music.lufs(t - f.anchor_s + f.loudest_s) - dipAt(t)) : -20;
    let gain = S.rel_lu + loud - f.lufs + (c.gain_db ?? 0), capped = false;
    if (music) {
      // no sample of a sound louder than the music's own loudest sample around it, less peakMargin
      const cap = music.peakDb(t + LEVEL.peakWindow[0], t + LEVEL.peakWindow[1]) - dipAt(t) - LEVEL.peakMargin - 20 * Math.log10(f.peak);
      if (cap < gain) { gain = cap; capped = true; }
    }
    gain = Math.min(LEVEL.maxGain, Math.max(LEVEL.minGain, gain));
    const cueN = Math.round(t * SR);
    voices.push({
      cue: c.cue.id, sound: c.sound, file: f.name, event_t: t, cue_n: cueN, start_n: cueN - f.anchor_n, anchor_n: f.anchor_n, len: f.duration_s,
      gain_db: +gain.toFixed(2), music_lufs: +loud.toFixed(1), capped, duck: c.duck ?? S.duck ?? null, dip: c.dip ?? null, what: c.cue.note ?? c.cue.id,
    });
  }
  return { voices: voices.filter((v) => v.start_n + Math.round(v.len * SR) > 0 && v.start_n < N), silent, unmapped };
}

/** Voices (kit files, already faded and through the room) → stereo Float32 arrays of the cut's length. */
export function mixVoices(voices, duration, dir = KIT_DIR) {
  const N = Math.round(duration * SR), L = new Float32Array(N), R = new Float32Array(N), cache = new Map();
  for (const v of voices) {
    if (!cache.has(v.file)) cache.set(v.file, readWav(resolve(dir, `${v.file}.wav`)));
    const w = cache.get(v.file), g = db(v.gain_db), p0 = v.start_n;
    const skip = Math.max(0, -p0), nin = skip ? 12 : 0; // a sound that starts before the cut's first sample: what is before it is dropped, the rest fades in over 0.25 ms (no click)
    for (let i = skip; i < w.n && p0 + i < N; i++) {
      const k = i - skip < nin ? 0.5 - 0.5 * Math.cos((Math.PI * (i - skip)) / nin) : 1;
      L[p0 + i] += w.ch[0][i] * g * k;
      R[p0 + i] += w.ch[1][i] * g * k;
    }
  }
  return [L, R];
}

/** Builds one cut's sfx stem and its report. */
export function buildSfx(cutId, dir = AUDIO) {
  const cut = CUTS[cutId], f = outputs(cutId, dir);
  mkdirSync(dir, { recursive: true });
  const { voices, silent, unmapped } = plan(cutId);
  const [L, R] = mixVoices(voices, cut.DURATION);
  let peak = 0;
  for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  writeWav(f.sfx, [L, R], SR);
  const bySound = {};
  for (const v of voices) bySound[v.sound] = (bySound[v.sound] ?? 0) + 1;
  const report = {
    cut: cutId, duration: cut.DURATION, samples: L.length, sampleRate: SR, offset: cut.offset, cues: cut.CUES.length, voices: voices.length, bySound,
    peakDbfs: +(20 * Math.log10(peak || 1e-9)).toFixed(2), unmapped, silent, placed: voices,
  };
  writeFileSync(f.sfxEvents, `${JSON.stringify(report, null, 1)}\n`);
  return { wav: f.sfx, report };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = cli('node scripts/film4/audio/sfx.mjs', 'the cues of timeline.mjs → $FILM_OUT/audio/sfx.wav (hero) + sfx-reels.wav, with sfx-events*.json; no --cut builds both', {
    cut: '<hero|reels> one cut only',
    dir: '<dir> output directory (default $FILM_OUT/audio)',
  });
  for (const id of cutIds(a, 'sfx')) {
    const { wav, report } = buildSfx(id, a.dir ? resolve(a.dir) : AUDIO);
    console.log(`sfx ${id}: ${report.voices} sounds from ${report.cues} cues (${Object.entries(report.bySound).map(([k, n]) => `${k} ${n}`).join(', ')}), peak ${report.peakDbfs} dBFS → ${wav}`);
    if (report.unmapped.length) console.warn(`  cues with no entry in sfxmap.mjs CUES (they fall back to their kind): ${report.unmapped.join(', ')}`);
  }
}
