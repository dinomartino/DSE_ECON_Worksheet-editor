#!/usr/bin/env node
// Music + sfx → $FILM_OUT/audio/mix.wav (the hero) and mix-reels.wav (the Reels): 48 kHz stereo, 24-bit, each mastered to its own
// integrated loudness (sfxmap.mjs CUT_AUDIO: -16 and -15 LUFS) and ≤ -1 dBTP. Each cut plays its own window of the music master
// (music.mjs `offset`). Order: the music, shaped by the gain envelope below, + sfx.wav; the fade-out (a raised cosine that reaches
// exact digital silence on the cut's last sample); then gain + ffmpeg's alimiter, iterated against ebur128 until both numbers hold
// (ffmpeg's loudnorm falls back to dynamic mode; not used).
//
// The music's gain envelope (dB, ≤ 0), read from sfx-events.json beside sfx.wav:
//   dip   the bar before a lift cue (sfxmap CUES `dip`): a flat shelf of `depth` dB (≤ 3) over the whole bar, from its bar line to the
//         cue, with a `ramp`-long slope in that ends on that bar line (so the bar's first beat is at depth too) and a 6 ms slope out
//         that ends 2 ms before the cue: full level on the cue's own sample, so the lift reads bigger and the riser has room
//   duck  a small dip under a sound that needs a little room (the bell; the title in the Reels: sfxmap DUCKS)
//   node scripts/film4/audio/mix.mjs [--cut=hero|reels] [--dir=<dir>]
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CUTS, BAR } from '../timeline.mjs';
import { AUDIO, MUSIC_FILE } from '../paths.mjs';
import { CUT_AUDIO, DUCKS } from './sfxmap.mjs';
import { SR } from './kit/dsp.mjs';
import { readWav, writeWav } from './wav.mjs';
import { cli, cutIds, outputs } from './cli.mjs';

const TP_MAX = -1; // dBTP
const LIM_ATTACK = 5; // ms: the alimiter's look-ahead
const DIP_OUT = [0.008, 0.002]; // s before the lift cue: the dip starts to lift, and is gone

/** The music's gain envelope in dB (≤ 0), one value per ms: the minimum of every dip and duck. */
export function gainEnvelope(placed, duration) {
  const n = Math.ceil(duration * 1000) + 2;
  const env = new Float32Array(n);
  const ducks = [], dips = [];
  for (const v of placed) {
    const d = v.duck && DUCKS[v.duck];
    if (d) {
      // full depth on [a, b]; linear in dB over `pre` before and `release` after
      const a = v.event_t, b = v.event_t + d.hold;
      for (let i = Math.max(0, Math.floor((a - d.pre) * 1000)); i < Math.min(n, Math.ceil((b + d.release) * 1000)); i++) {
        const t = i / 1000, k = t < a ? 1 - (a - t) / d.pre : t > b ? 1 - (t - b) / d.release : 1;
        env[i] = Math.min(env[i], -d.depth * Math.max(0, k));
      }
      ducks.push({ kind: v.duck, t: v.event_t, ...d });
    }
    if (v.dip) {
      const { depth, ramp } = v.dip, end = v.event_t, line = end - BAR, [out0, out1] = DIP_OUT;
      for (let i = Math.max(0, Math.floor((line - ramp) * 1000)); i <= Math.min(n - 1, Math.ceil(end * 1000)); i++) {
        const t = i / 1000;
        const k = t < line - ramp ? 0 : t < line ? 0.5 - 0.5 * Math.cos((Math.PI * (t - line + ramp)) / ramp) : t < end - out0 ? 1 : Math.max(0, (end - out1 - t) / (out0 - out1));
        env[i] = Math.min(env[i], -depth * k);
      }
      dips.push({ cue: v.cue, from: +line.toFixed(4), to: +end.toFixed(4), ramp, depth });
    }
  }
  return { env, ducks, dips };
}

/** ebur128 summary of a file: { lufs, lra, tp }. */
export function measure(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const s = r.stderr.slice(r.stderr.lastIndexOf('Summary:'));
  const num = (re) => {
    const m = re.exec(s);
    return m ? Number(m[1]) : NaN;
  };
  return { lufs: num(/I:\s+(-?[\d.]+) LUFS/), lra: num(/LRA:\s+(-?[\d.]+) LU/), tp: num(/Peak:\s+(-?[\d.]+) dBFS/) };
}

/**
 * The samples ffmpeg's alimiter delays its output by. Measured, not assumed: an impulse goes through the same chain and the delay is
 * where it comes out (ffmpeg 5 delays by attack x rate - 1 samples, one less than the look-ahead's length; a mix that dropped one
 * sample too many would sit every sound 21 us early).
 */
let delayOf = null;
function limiterDelay(scratch) {
  if (delayOf !== null) return delayOf;
  const imp = new Float32Array(4000), src = `${scratch}.imp.wav`, dst = `${scratch}.imp-out.wav`;
  imp[1000] = 0.5;
  writeWav(src, [imp, imp], SR);
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-af', `apad=pad_len=1000,alimiter=limit=0.89:attack=${LIM_ATTACK}:release=80:level=0`, '-ar', String(SR), '-ac', '2', '-c:a', 'pcm_s24le', dst], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr}`);
  const w = readWav(dst);
  rmSync(src, { force: true });
  rmSync(dst, { force: true });
  const first = w.ch[0].findIndex((v) => Math.abs(v) > 0.25);
  if (first < 1000 || first > 1000 + LIM_ATTACK * 48 + 48) throw new Error(`alimiter: the impulse came out at sample ${first}, not near ${1000 + LIM_ATTACK * 48}`);
  return (delayOf = first - 1000);
}

function encode(src, dst, gainDb, limitDb, delay) {
  const limit = 10 ** (limitDb / 20);
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', src,
    // alimiter delays its output (uncompensated): pad the end, drop that many samples from the start
    '-af', `volume=${gainDb.toFixed(3)}dB,apad=pad_len=${delay},alimiter=limit=${limit.toFixed(5)}:attack=${LIM_ATTACK}:release=80:level=0,atrim=start_sample=${delay},asetpts=PTS-STARTPTS`,
    '-ar', String(SR), '-ac', '2', '-c:a', 'pcm_s24le', dst], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr}`);
}

/** The music master, decoded once per process. */
let decoded = null;
export function readMusic() {
  if (!decoded) {
    if (!existsSync(MUSIC_FILE)) throw new Error(`music master missing: ${MUSIC_FILE}`);
    decoded = readWav(MUSIC_FILE);
    if (decoded.sr !== SR) throw new Error(`music is ${decoded.sr} Hz`);
  }
  return decoded;
}

/**
 * The mix of a cut before the limiter, as Float32 L/R of the cut's length: its window of the music under the gain envelope of `placed`
 * (dips, ducks) + the sfx stem (null = music only), then the cut's fades. `fades: false` leaves them out (verify.mjs weighs a sound
 * against the music it plays over; both fade together).
 */
export function assemble(cutId, { sfx = null, placed = [], fades = true } = {}) {
  const cut = CUTS[cutId], ca = CUT_AUDIO[cutId], music = readMusic();
  const N = Math.round(cut.DURATION * SR);
  if (sfx && sfx.n !== N) throw new Error(`the ${cutId} sfx stem has ${sfx.n} samples, the cut ${N}: run sfx.mjs again`);
  const { env, ducks, dips } = gainEnvelope(placed, cut.DURATION);
  const off = Math.round(cut.offset * SR), nin = fades ? Math.round(ca.fadeIn * SR) : 0, nf = fades ? Math.min(N, Math.round(ca.fadeBars * BAR * SR)) : 0;
  const L = new Float32Array(N), R = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const x = (i / SR) * 1000, k = Math.min(env.length - 2, Math.floor(x));
    const g = 10 ** ((env[k] + (env[k + 1] - env[k]) * (x - k)) / 20) * (i < nin ? 0.5 - 0.5 * Math.cos((Math.PI * i) / nin) : 1);
    const s = i + off;
    L[i] = (s < music.n ? music.ch[0][s] * g : 0) + (sfx ? sfx.ch[0][i] : 0);
    R[i] = (s < music.n ? music.ch[1][s] * g : 0) + (sfx ? sfx.ch[1][i] : 0);
  }
  // the fade-out reaches exactly 0 on the last sample: 0.5 + 0.5 cos(pi (i + 1) / nf) at i = nf - 1
  for (let i = 0; i < nf; i++) {
    const f = 0.5 + 0.5 * Math.cos((Math.PI * (i + 1)) / nf);
    L[N - nf + i] *= f;
    R[N - nf + i] *= f;
  }
  return { L, R, N, nf, ducks, dips };
}

/** Builds one cut's mix; returns the report (also written beside the mix as mix-report[-reels].json). */
export function mix(cutId, dir = AUDIO) {
  const cut = CUTS[cutId], ca = CUT_AUDIO[cutId], o = outputs(cutId, dir);
  if (!existsSync(o.sfx)) throw new Error(`${o.sfx} is missing: run sfx.mjs first`);
  const { placed } = JSON.parse(readFileSync(o.sfxEvents, 'utf8'));
  const { L, R, N, nf, ducks, dips } = assemble(cutId, { sfx: readWav(o.sfx), placed });
  const pre = `${o.mix}.pre.wav`;
  writeWav(pre, [L, R], SR);
  const first = measure(pre), delay = limiterDelay(o.mix);
  let gain = ca.target - first.lufs, limit = TP_MAX - 0.3, last = null;
  const iterations = [];
  for (let it = 0; it < 8; it++) {
    encode(pre, o.mix, gain, limit, delay);
    last = measure(o.mix);
    iterations.push({ gain: +gain.toFixed(2), limit: +limit.toFixed(2), ...last });
    const dl = ca.target - last.lufs;
    if (Math.abs(dl) <= 0.1 && last.tp <= TP_MAX) break;
    if (last.tp > TP_MAX) limit -= last.tp - TP_MAX + 0.1;
    if (Math.abs(dl) > 0.05) gain += dl;
  }
  rmSync(pre, { force: true });
  const report = {
    cut: cutId, out: o.mix, duration: cut.DURATION, samples: N, offset: cut.offset, premix: first, final: last, target: ca.target, tpMax: TP_MAX,
    passed: Math.abs(last.lufs - ca.target) <= 0.1 && last.tp <= TP_MAX, gainDb: iterations.at(-1).gain, limitDb: iterations.at(-1).limit, limiterDelay: delay,
    fade: { outBars: ca.fadeBars, outFrom: +((N - nf) / SR).toFixed(4), outTo: +(N / SR).toFixed(4), inMs: +(ca.fadeIn * 1000).toFixed(1) }, dips, ducks, iterations,
  };
  writeFileSync(o.mixReport, `${JSON.stringify(report, null, 1)}\n`);
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = cli('node scripts/film4/audio/mix.mjs', 'music + sfx → mix.wav (hero, -16 LUFS) and mix-reels.wav (Reels, -15 LUFS), each ≤ -1 dBTP; no --cut builds both', {
    cut: '<hero|reels> one cut only',
    dir: '<dir> the folder with the sfx stems, where the mixes go too (default $FILM_OUT/audio)',
  });
  let bad = false;
  for (const id of cutIds(a, 'mix')) {
    const r = mix(id, a.dir ? resolve(a.dir) : AUDIO);
    console.log(`mix ${id}: ${r.final.lufs} LUFS, ${r.final.tp} dBTP, LRA ${r.final.lra} (premix ${r.premix.lufs} LUFS, ${r.iterations.length} passes, ${r.dips.length} dip, ${r.ducks.length} duck) → ${r.out}`);
    if (!r.passed) {
      console.error(`mix ${id}: target not met`);
      bad = true;
    }
  }
  if (bad) process.exit(1);
}
