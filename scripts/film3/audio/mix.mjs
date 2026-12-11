#!/usr/bin/env node
// Music + sfx → $FILM_OUT/audio/mix.wav (the hero) and mix-reels.wav (the Reels cut): 48 kHz stereo, 24-bit, each
// mastered to its own integrated loudness (sfxmap CUT_AUDIO: -16 and -15 LUFS) and <= -1 dBTP. Each cut plays
// its own window of the music master (music.mjs offset). Order: the music (a window from the cut's offset,
// shaped by the gain envelope below) + sfx.wav, the fade-out (a raised cosine over CUT_AUDIO fadeBars bars that
// reaches exact digital silence on the cut's last sample), then gain + ffmpeg alimiter iterated against
// ebur128 until both numbers hold (ffmpeg's loudnorm falls back to dynamic mode; not used).
//
// The music's gain envelope (dB, ≤ 0), read from sfx-events.json beside sfx.wav:
//   dip   the bar before a lift cue (sfxmap CUES `dip`): a flat shelf of `depth` dB (≤ 3) over the whole bar, from its
//         bar line to the cue, with a `ramp`-long slope in that ends on that bar line (so the bar's first beat is at
//         depth too) and a 6 ms slope out that ends 2 ms before the cue: full level on the cue's own sample, so the
//         lift reads that much bigger and the bloom's riser has the room
//   duck  a small dip under a sound that must sit just above the music (the bell, sfxmap DUCKS)
// The Reels cut also fades the music in over a few ms (it starts inside the track).
//   node scripts/film3/audio/mix.mjs [--cut=hero|reels] [--dir=<dir>] [--sfx=<wav>] [--out=<wav>] [--duration=<s>]
//                                    [--fade=<bars>] [--target=<LUFS>] [--tp=<dBTP>]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CUTS, BAR } from '../timeline.mjs';
import { AUDIO, MUSIC_FILE } from '../paths.mjs';
import { CUT_AUDIO, DUCKS } from './sfxmap.mjs';
import { readWav, writeWav } from './wav.mjs';
import { cli, cutIds, outputs } from './cli.mjs';

const SR = 48000;
const LIM_ATTACK = 5; // ms: the alimiter's look-ahead
const DIP_OUT = [0.008, 0.002]; // s before the lift cue: the dip starts to lift, and is gone

/** Music gain envelope in dB (≤ 0), one value per ms: the minimum of every dip and duck. */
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
 * The samples ffmpeg's alimiter delays its output by. Measured, not assumed: an impulse goes through the same chain and
 * the delay is where it comes out (ffmpeg 5 delays by attack x rate - 1 samples, one less than the look-ahead's length;
 * a mix that dropped one sample too many would sit every sound 21 us early).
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

/** The music master, decoded once per process (101 s of float32 stereo). */
let decoded = null;
export function readMusic(file = MUSIC_FILE) {
  if (decoded?.file !== file) {
    if (!existsSync(file)) throw new Error(`music master missing: ${file}`);
    const w = readWav(file);
    if (w.sr !== SR) throw new Error(`music is ${w.sr} Hz`);
    decoded = { file, w };
  }
  return decoded.w;
}

/**
 * The mix of a cut before the limiter, as Float32 L/R of round(duration · 48000) samples: the cut's window of the music
 * (from its offset) under the gain envelope of `placed` (dips, ducks) and, on the Reels cut, a short fade-in, plus the sfx stem
 * (null = music only), all under the fade-out of `fadeBars` bars that reaches exactly 0 on the last sample.
 */
export function assemble(cutId, { sfx = null, placed = [], duration, fadeBars, fadeIn, music = readMusic() } = {}) {
  const cut = CUTS[cutId], ca = CUT_AUDIO[cutId];
  duration ??= cut.DURATION;
  fadeBars ??= ca.fadeBars;
  fadeIn ??= ca.fadeIn;
  const N = Math.round(duration * SR);
  if (sfx && sfx.n !== N) throw new Error(`the ${cutId} sfx stem has ${sfx.n} samples, the mix ${N} (rebuild the sfx with the same --duration)`);
  const { env, ducks, dips } = gainEnvelope(placed, duration);
  const off = Math.round(cut.offset * SR), nin = Math.round(fadeIn * SR), nf = Math.min(N, Math.round(fadeBars * BAR * SR));
  const L = new Float32Array(N), R = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const x = (i / SR) * 1000, k = Math.min(env.length - 2, Math.floor(x));
    const g = 10 ** ((env[k] + (env[k + 1] - env[k]) * (x - k)) / 20) * (i < nin ? 0.5 - 0.5 * Math.cos((Math.PI * i) / nin) : 1);
    const s = i + off;
    L[i] = s < music.n ? music.ch[0][s] * g : 0;
    R[i] = s < music.n ? music.ch[1][s] * g : 0;
    if (sfx) {
      L[i] += sfx.ch[0][i];
      R[i] += sfx.ch[1][i];
    }
  }
  // the fade-out reaches exactly 0 on the last sample: 0.5 + 0.5 cos(pi (i + 1) / nf) at i = nf - 1
  for (let i = 0; i < nf; i++) {
    const f = 0.5 + 0.5 * Math.cos((Math.PI * (i + 1)) / nf);
    L[N - nf + i] *= f;
    R[N - nf + i] *= f;
  }
  return { L, R, N, nf, nin, ducks, dips };
}

/** Builds one cut's mix; returns the report (also written beside the mix as mix-report[-suffix].json). */
export function mix({ cutId = 'hero', dir = AUDIO, sfxFile, out, duration, fadeBars, fadeIn, target, tpMax = -1, music = MUSIC_FILE }) {
  const cut = CUTS[cutId], ca = CUT_AUDIO[cutId], o = outputs(cutId, dir);
  sfxFile ??= o.sfx;
  out ??= o.mix;
  duration ??= cut.DURATION;
  fadeBars ??= ca.fadeBars;
  fadeIn ??= ca.fadeIn;
  target ??= ca.target;
  mkdirSync(dirname(out), { recursive: true });
  const sfx = existsSync(sfxFile) ? readWav(sfxFile) : null;
  const evFile = resolve(dirname(sfxFile), `sfx-events${ca.suffix}.json`);
  const placed = sfx && existsSync(evFile) ? JSON.parse(readFileSync(evFile, 'utf8')).placed : [];
  const { L, R, N, nf, ducks, dips } = assemble(cutId, { sfx, placed, duration, fadeBars, fadeIn, music: readMusic(music) });
  const pre = `${out}.pre.wav`;
  writeWav(pre, [L, R], SR);
  const first = measure(pre), delay = limiterDelay(out);
  let gain = target - first.lufs, limit = tpMax - 0.3, last = null;
  const iterations = [];
  for (let it = 0; it < 8; it++) {
    encode(pre, out, gain, limit, delay);
    last = measure(out);
    iterations.push({ gain: +gain.toFixed(2), limit: +limit.toFixed(2), ...last });
    const dl = target - last.lufs;
    const ok = Math.abs(dl) <= 0.1 && last.tp <= tpMax;
    if (ok) break;
    if (last.tp > tpMax) limit -= last.tp - tpMax + 0.1;
    if (Math.abs(dl) > 0.05) gain += dl;
  }
  rmSync(pre, { force: true });
  const report = {
    cut: cutId, out, duration, samples: N, offset: cut.offset, premix: first, final: last, target, tpMax,
    passed: Math.abs(last.lufs - target) <= 0.1 && last.tp <= tpMax, sfx: !!sfx, gainDb: iterations[iterations.length - 1].gain, limiterDelay: delay,
    fade: { outBars: fadeBars, outFrom: +((N - nf) / SR).toFixed(4), outTo: +(N / SR).toFixed(4), inMs: +(fadeIn * 1000).toFixed(1) }, dips, ducks, iterations,
  };
  writeFileSync(resolve(dirname(out), `mix-report${ca.suffix}.json`), `${JSON.stringify(report, null, 1)}\n`);
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = cli('node scripts/film3/audio/mix.mjs', 'music + sfx → mix.wav (hero, -16 LUFS) and mix-reels.wav (Reels, -15 LUFS), each <= -1 dBTP; no --cut builds every cut', {
    cut: '<hero|reels> one cut only (default every cut)',
    dir: '<dir> folder with the sfx stems and where the mixes go (default $FILM_OUT/audio)',
    sfx: '<wav> sfx stem of the one cut (default <dir>/sfx[-reels].wav; music only if missing)',
    out: '<wav> output of the one cut (default <dir>/mix[-reels].wav)',
    duration: '<s> length of the one cut (default its DURATION)',
    fade: '<bars> fade-out length (default the cut’s: 2 hero, 1.5 Reels)',
    target: '<LUFS> integrated loudness (default the cut’s: -16 hero, -15 Reels)',
    tp: '<dBTP> true-peak ceiling (default -1)',
  });
  const ids = cutIds(a, 'mix');
  if ((a.sfx || a.out || a.duration || a.target) && ids.length !== 1) {
    console.error('mix: --sfx, --out, --duration and --target need --cut=<one cut>');
    process.exit(2);
  }
  let bad = false;
  for (const id of ids) {
    const r = mix({
      cutId: id, dir: a.dir ? resolve(a.dir) : AUDIO, sfxFile: a.sfx && resolve(a.sfx), out: a.out && resolve(a.out),
      duration: a.duration && Number(a.duration), fadeBars: a.fade && Number(a.fade), target: a.target && Number(a.target), tpMax: Number(a.tp ?? -1),
    });
    console.log(`mix ${id}: ${r.final.lufs} LUFS, ${r.final.tp} dBTP, LRA ${r.final.lra} (premix ${r.premix.lufs} LUFS, ${r.iterations.length} passes, ${r.dips.length} dip, ${r.ducks.length} ducks) → ${r.out}`);
    if (!r.passed) {
      console.error(`mix ${id}: target not met`);
      bad = true;
    }
  }
  if (bad) process.exit(1);
}
