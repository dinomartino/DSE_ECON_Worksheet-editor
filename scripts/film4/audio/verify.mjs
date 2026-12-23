#!/usr/bin/env node
// Checks the built mix of each cut with numbers (nobody listens here): format and length (the mix lasts the cut's DURATION to the
// sample), loudness and true peak against the cut's target, clipping, DC, the fades (the last sample is exactly 0), that the stem
// holds every sound on its cue to the SAMPLE and at its planned level (a matched filter of the kit file against the stem), that the
// mix = gain x (shaped music + stem) to the 24-bit rounding wherever the limiter has nothing to do, each sound's loudness and peak
// against the music as it is heard at that moment (dips and ducks included), the first lift's step, the key, and the space between
// sounds. Writes verify[-reels].json beside the mix. Exit 1 when a check fails.
//   node scripts/film4/audio/verify.mjs [--cut=hero|reels] [--dir=<audio dir>]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CUTS, BAR, PULSE } from '../timeline.mjs';
import { AUDIO, KIT_DIR } from '../paths.mjs';
import { CUT_AUDIO, RULES, LEVEL } from './sfxmap.mjs';
import { integrated, kPower, momentary, SR } from './kit/dsp.mjs';
import { readWav } from './wav.mjs';
import { assemble, measure, readMusic } from './mix.mjs';
import { chordAt } from './sfx.mjs';
import { cli, cutIds, outputs } from './cli.mjs';

const HARMONY = JSON.parse(readFileSync(new URL('./kit/harmony.json', import.meta.url), 'utf8'));
const TP_MAX = -1;
const PITCHED = ['plip', 'glint', 'bell'];
const UNDER = [8, 14]; // LU: how far under the music a pitched sound sits
const fix = (x, n = 2) => (Number.isFinite(x) ? x.toFixed(n) : 'n/a');
const dbOf = (x) => 20 * Math.log10(Math.max(x, 1e-12));
const ms = (samples) => fix((samples / SR) * 1000, 3);

/** K-weighted mean power of the 10 ms hops [t0, t1) as LUFS (ungated: the short-term / bar windows of the lift). */
function lufsOver(pw, t0, t1) {
  const j0 = Math.max(0, Math.round(t0 * 100)), j1 = Math.min(pw.length, Math.round(t1 * 100));
  let e = 0;
  for (let j = j0; j < j1; j++) e += pw[j];
  return -0.691 + 10 * Math.log10(e / Math.max(1, j1 - j0) + 1e-12);
}
const peakOver = (ch, a, b) => {
  let m = 0;
  for (const c of ch) for (let i = Math.max(0, a); i < Math.min(c.length, b); i++) m = Math.max(m, Math.abs(c[i]));
  return m;
};

/**
 * Where a sound sits in the stem and how loud: the stem around its cue, less every other sound that rings there (each at the place
 * and level the report gives it), against the kit file's first 120 ms from its onset. { lag (samples), ncc (1 = identical), gain (dB) }.
 */
function find(v, placed, kit, stem) {
  const LAG = 24, ref = kit(v.file), M = Math.min(ref.n - v.anchor_n, Math.round(0.12 * SR)), a = v.cue_n - LAG, n = M + 2 * LAG;
  const sig = stem.ch.map((c) => Float64Array.from({ length: n }, (_, i) => c[a + i] ?? 0));
  for (const u of placed) {
    if (u === v || u.start_n >= a + n || u.start_n + Math.round(u.len * SR) <= a) continue;
    const w = kit(u.file), g = 10 ** (u.gain_db / 20);
    for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) sig[c][i] -= g * (w.ch[c][a + i - u.start_n] ?? 0);
  }
  let er = 0, best = -Infinity, lag = 0, es = 0;
  for (let i = 0; i < M; i++) er += ref.ch[0][v.anchor_n + i] ** 2 + ref.ch[1][v.anchor_n + i] ** 2;
  for (let l = -LAG; l <= LAG; l++) {
    let x = 0, e = 0;
    for (let i = 0; i < M; i++) {
      for (let c = 0; c < 2; c++) {
        const s = sig[c][LAG + l + i];
        x += ref.ch[c][v.anchor_n + i] * s;
        e += s * s;
      }
    }
    if (x > best) { best = x; lag = l; es = e; }
  }
  return { lag, ncc: best / Math.sqrt(er * es + 1e-30), gain: dbOf(best / er) };
}

function verifyCut(cutId, dir, mp) {
  const cut = CUTS[cutId], ca = CUT_AUDIO[cutId], f = outputs(cutId, dir), music = readMusic();
  const missing = [f.sfx, f.sfxEvents, f.mix, f.mixReport].filter((p) => !existsSync(p));
  if (missing.length) throw new Error(`${cutId}: missing ${missing.join(', ')} (run sfx.mjs and mix.mjs first)`);
  const N = Math.round(cut.DURATION * SR);
  const sr = JSON.parse(readFileSync(f.sfxEvents, 'utf8')), mr = JSON.parse(readFileSync(f.mixReport, 'utf8')), { placed } = sr;
  const sfx = readWav(f.sfx), mixw = readWav(f.mix);
  const catalog = new Map(JSON.parse(readFileSync(resolve(KIT_DIR, 'catalog.json'), 'utf8')).files.map((x) => [x.name, x]));
  const wavs = new Map(), kit = (name) => wavs.get(name) ?? wavs.set(name, readWav(resolve(KIT_DIR, `${name}.wav`))).get(name);
  const checks = [], out = { cut: cutId, target: ca.target };
  const check = (ok, name, detail, warn = false) => checks.push({ ok: !!ok, warn, name, detail }); // a warn only prints

  // 1. format and length
  check(mixw.sr === SR && mixw.ch.length === 2 && sfx.sr === SR, 'format', `mix ${mixw.sr} Hz x ${mixw.ch.length}, sfx ${sfx.sr} Hz`);
  check(mixw.n === N && sfx.n === N, 'duration', `mix ${mixw.n} samples = ${(mixw.n / SR).toFixed(6)} s, sfx ${sfx.n}; the cut's DURATION ${cut.DURATION} s = ${N} samples`);
  out.duration = { mixSamples: mixw.n, sfxSamples: sfx.n, expected: N, seconds: mixw.n / SR };

  // 2. loudness, true peak, clipping, DC
  const m = measure(f.mix), mixPw = kPower(mixw.ch), own = integrated(mixPw); // ffmpeg prints one decimal; the second reading is this tool's own BS.1770 gating
  const sp = Math.max(...mixw.ch.map((c) => c.reduce((a, v) => Math.max(a, Math.abs(v)), 0)));
  const over = mixw.ch.reduce((n, c) => n + c.reduce((k, v) => k + (Math.abs(v) >= 0.9999 ? 1 : 0), 0), 0);
  check(Math.abs(own - ca.target) <= 0.2 && Math.abs(m.lufs - ca.target) <= 0.2, 'loudness', `${fix(own)} LUFS integrated by this tool's BS.1770 gating (ffmpeg ebur128: ${fix(m.lufs, 1)}); target ${ca.target} ± 0.2; LRA ${fix(m.lra, 1)} LU`);
  check(m.tp <= TP_MAX, 'true peak', `${fix(m.tp)} dBTP (limit ${TP_MAX}); sample peak ${fix(dbOf(sp))} dBFS`);
  check(over === 0 && sp <= 10 ** (TP_MAX / 20), 'no clipping', `${over} samples at full scale, sample peak ${fix(sp, 4)} (limit ${fix(10 ** (TP_MAX / 20), 4)})`);
  const dc = mixw.ch.map((c) => c.reduce((a, v) => a + v, 0) / c.length);
  check(dc.every((v) => Math.abs(v) < 1e-3), 'no DC offset', `mean L ${dc[0].toExponential(2)}, R ${dc[1].toExponential(2)} (limit 1e-3)`);
  out.loudness = { lufs: own, ffmpegLufs: m.lufs, lra: m.lra, tp: m.tp, samplePeak: sp, dc };

  // 3. the fades: both ends are silence
  const ends = [mixw.ch[0].at(-1), mixw.ch[1].at(-1)], tail2 = peakOver(mixw.ch, mixw.n - 96, mixw.n), tail100 = peakOver(mixw.ch, mixw.n - 4800, mixw.n);
  check(ends.every((v) => v === 0) && tail2 <= 1e-5, 'fade-out ends in silence', `last sample ${ends.join(' / ')}, last 2 ms peak ${fix(dbOf(tail2), 1)} dBFS, last 100 ms peak ${fix(dbOf(tail100), 1)} dBFS; the fade runs ${mr.fade.outFrom} s to ${mr.fade.outTo} s (${mr.fade.outBars} bars)`);
  check(mixw.ch.every((c) => Math.abs(c[0]) <= 1e-4), 'fade-in starts from zero', `first sample ${mixw.ch[0][0]} / ${mixw.ch[1][0]}, then ${mr.fade.inMs} ms`);

  // 4. the mix is gain x (shaped music + stem) wherever the limiter has nothing to do, so the sounds sit in the mix where the stem has them
  const A = assemble(cutId, { sfx, placed });
  const g = 10 ** (mr.gainDb / 20), ceiling = 10 ** (mr.limitDb / 20);
  const zone = new Uint8Array(N); // the limiter's reach: 12 ms before a sample over its ceiling (look-ahead) to 250 ms after (release)
  let until = 0;
  for (let i = 0; i < N; i++) {
    if (Math.max(Math.abs(g * A.L[i]), Math.abs(g * A.R[i])) > ceiling) {
      for (let k = Math.max(until, i - 576); k < Math.min(N, i + 12000); k++) zone[k] = 1;
      until = Math.min(N, i + 12000);
    }
  }
  let sq = 0, nOut = 0, nZone = 0, reduction = 0;
  for (let i = 0; i < N; i++) {
    if (!zone[i]) {
      sq += (mixw.ch[0][i] - g * A.L[i]) ** 2 + (mixw.ch[1][i] - g * A.R[i]) ** 2;
      nOut += 2;
    } else {
      nZone++;
      for (let c = 0; c < 2; c++) {
        const want = Math.abs(g * (c ? A.R[i] : A.L[i]));
        if (want > 0.2) reduction = Math.max(reduction, -dbOf(Math.abs(mixw.ch[c][i]) / want));
      }
    }
  }
  const rmsErr = Math.sqrt(sq / Math.max(1, nOut));
  check(rmsErr < 2e-6, 'mix = gain x (music + sfx)', `outside the limiter's reach the mix differs from ${fix(mr.gainDb)} dB x (shaped music + stem) by ${rmsErr.toExponential(1)} rms (the 24-bit rounding is about 1e-7), so every sound sits in the mix on the stem's sample (the alimiter's delay is ${mr.limiterDelay} samples, measured)`);
  check(nZone <= N * 0.02 && reduction <= 1.5, 'limiter barely acts', `the limiter (ceiling ${fix(mr.limitDb, 1)} dBFS) reaches ${((nZone / SR) * 1000).toFixed(0)} ms of ${(N / SR).toFixed(1)} s (${fix((100 * nZone) / N, 2)} %), at most ${fix(reduction, 2)} dB of gain reduction`);
  out.assembly = { rmsErr, limiterZoneSamples: nZone, maxReductionDb: reduction, gainDb: mr.gainDb, limiterDelay: mr.limiterDelay };

  // 5. every sound: its place, its level, its note
  const bare = assemble(cutId, { placed, fades: false }), heard = [bare.L, bare.R], heardPw = kPower(heard); // the music as it plays under the sounds
  const rows = [];
  let drift = 0, notInKey = 0, chordTones = 0;
  for (const v of placed) {
    const file = catalog.get(v.file), at = find(v, placed, kit, sfx), cue = cut.CUES.find((c) => c.id === v.cue);
    drift = Math.max(drift, Math.abs(cue.t - v.event_t), Math.abs(Math.round(cue.t * SR) - v.cue_n) / SR);
    const lu = file.lufs + at.gain - momentary(heardPw, Math.round((v.event_t - file.anchor_s + file.loudest_s) * 100));
    const margin = dbOf(peakOver(heard, v.cue_n - 4800, v.cue_n + 19200)) - dbOf(peakOver(sfx.ch, v.cue_n - 480, v.cue_n + Math.round(Math.min(v.len, 0.5) * SR)));
    if (!file.notes.every((n) => HARMONY.scale.includes(n.replace(/\d+$/, '')))) notInKey++;
    const ch = chordAt(v.event_t, cut.offset);
    if (PITCHED.includes(v.sound) && ch.tones.includes(file.notes[0].replace(/\d+$/, ''))) chordTones++;
    const off = (((v.event_t + cut.offset - HARMONY.chords[0].t) / (PULSE / 2) + 0.5) % 1 + 1) % 1 - 0.5; // from the nearest sixteenth of the track
    rows.push({ t: v.event_t, cue: v.cue, sound: v.sound, file: v.file, chord: ch.chord, gain_db: v.gain_db, capped: v.capped, lu, margin, offGridMs: off * (PULSE / 2) * 1000, ...at });
  }
  const pitched = rows.filter((r) => PITCHED.includes(r.sound)), lag = Math.max(0, ...rows.map((r) => Math.abs(r.lag))), ncc = Math.min(1, ...rows.map((r) => r.ncc));
  const level = Math.max(0, ...rows.map((r) => Math.abs(r.gain - r.gain_db))), margin = Math.min(...rows.map((r) => r.margin));
  check(lag === 0 && ncc > 0.98, 'every sound on its cue sample', `${rows.length} sounds: largest lag of a kit file's onset in the stem ${lag} samples (${ms(lag)} ms), worst match ${ncc.toFixed(4)}`);
  check(level <= 0.1, 'every sound at its level', `largest difference between a sound's level in the stem and its planned gain ${fix(level, 3)} dB`);
  check(drift <= 1.5e-6, 'sounds follow the timeline', `largest difference to timeline.mjs ${(drift * 1e6).toFixed(2)} us (more: the stem is older than the timeline, run sfx.mjs and mix.mjs again)`);
  const tooLoud = pitched.filter((r) => r.lu > -UNDER[0]), tooSoft = pitched.filter((r) => r.lu < -UNDER[1] - 2);
  check(!tooLoud.length, 'sounds sit under the music', `pitched sounds are ${fix(-Math.max(...pitched.map((r) => r.lu)), 1)} to ${fix(-Math.min(...pitched.map((r) => r.lu)), 1)} LU under the music as it plays there (${UNDER[0]} to ${UNDER[1]} asked for)${tooLoud.length ? `; too loud: ${tooLoud.map((r) => r.cue).join(', ')}` : ''}`);
  check(!tooSoft.length, 'sounds can be heard', tooSoft.length ? `more than ${UNDER[1] + 2} LU under the music: ${tooSoft.map((r) => `${r.cue} (${fix(-r.lu, 1)})`).join(', ')}` : 'none is lost under the music', true);
  check(margin >= LEVEL.peakMargin - 1, 'no sound louder than the music', `smallest peak margin under the music's loudest sample around a sound: ${fix(margin, 1)} dB (the plan keeps ${LEVEL.peakMargin} dB; this reads the stem, so a second sound's tail in the window may lower it by up to 1 dB)`);
  check(notInKey === 0, 'every sound in key', `${rows.length - notInKey} of ${rows.length} sounds use only notes of ${HARMONY.key.tonic} ${HARMONY.key.mode} (${HARMONY.scale.join(' ')}); ${chordTones} of ${pitched.length} pitched sounds sit on a tone of the chord under them`);
  const gap = Math.min(...placed.slice(1).map((v, i) => v.event_t - placed[i].event_t));
  check(gap >= RULES.minGap - 1e-3, 'one sound per beat', `closest two sounds are ${fix(gap, 3)} s apart (minimum ${RULES.minGap} s)`);
  const loose = rows.filter((r) => Math.abs(r.offGridMs) > 12);
  check(!loose.length, 'sounds on the sixteenths', loose.length ? `off the track's sixteenth-note grid: ${loose.map((r) => `${r.cue} ${r.offGridMs > 0 ? '+' : ''}${r.offGridMs.toFixed(0)} ms`).join(', ')} (put the beat on a whole or half pulse in timeline.mjs)` : 'every sound is within 12 ms of a whole or half pulse', true);
  check(!sr.unmapped.length, 'every cue is mapped', sr.unmapped.length ? `not in sfxmap.mjs CUES: ${sr.unmapped.join(', ')}` : `${cut.CUES.length} cues, none unmapped`, true);
  out.sounds = rows;

  // 6. the first lift: the dip in the bar before it and the step it makes
  out.lift = placed.filter((x) => x.dip).map((v) => {
    const T = v.event_t, off = Math.round(cut.offset * SR), step = (pw, t, w) => lufsOver(pw, t, t + w) - lufsOver(pw, t - w, t);
    const inMix = { s3: step(mixPw, T, 3), bar: step(mixPw, T, BAR) }, inMusic = { s3: step(mp, T + cut.offset, 3), bar: step(mp, T + cut.offset, BAR) };
    // the dip itself: shaped music against the master over the flat part of the shelf
    let e1 = 0, e0 = 0;
    for (let i = Math.round((T - BAR + 0.02) * SR); i < Math.round((T - 0.02) * SR); i++) { e1 += bare.L[i] ** 2 + bare.R[i] ** 2; e0 += music.ch[0][i + off] ** 2 + music.ch[1][i + off] ** 2; }
    const depth = 10 * Math.log10(e1 / e0);
    check(Math.abs(depth + v.dip.depth) <= 0.1 && inMix.bar >= 4.5 && inMix.bar <= 8 && inMix.s3 >= 4.5 && inMix.s3 <= 8, `lift ${v.cue}: dip and step`, `dip ${fix(depth)} dB over the bar before it (set ${-v.dip.depth}); the lift reads +${fix(inMix.bar, 1)} dB bar to bar and +${fix(inMix.s3, 1)} dB over 3 s windows in the mix (the music alone: +${fix(inMusic.bar, 1)} and +${fix(inMusic.s3, 1)}); about +6 is asked for`);
    return { cue: v.cue, t: T, dipDb: depth, mix: inMix, music: inMusic };
  });
  out.checks = checks;
  out.stats = { voices: rows.length, bySound: sr.bySound, silent: sr.silent.length, sfxPeakDbfs: sr.peakDbfs };
  return { out, rows, checks, mr };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = cli('node scripts/film4/audio/verify.mjs', 'numbers for the built mix of each cut (loudness, true peak, cue sync, fades, levels, key, the lift); exit 1 on a failure', {
    cut: '<hero|reels> one cut only',
    dir: '<dir> the folder with sfx*.wav, sfx-events*.json, mix*.wav (default $FILM_OUT/audio)',
  });
  const dir = a.dir ? resolve(a.dir) : AUDIO, mp = kPower(readMusic().ch);
  let bad = false;
  for (const id of cutIds(a, 'verify')) {
    const { out, rows, checks, mr } = verifyCut(id, dir, mp);
    console.log(`\n== ${id}: ${fix(out.loudness.lufs)} LUFS (target ${out.target}), ${out.loudness.tp} dBTP, LRA ${out.loudness.lra} LU, ${out.duration.seconds.toFixed(4)} s, gain ${mr.gainDb} dB, ${rows.length} sounds`);
    console.log('       t  sound  file         chord  gain     LU  margin  lag  cue');
    for (const r of rows) console.log(`${r.t.toFixed(3).padStart(8)}  ${r.sound.padEnd(6)} ${r.file.padEnd(12)} ${r.chord.padEnd(5)} ${fix(r.gain_db, 1).padStart(5)} ${fix(r.lu, 1).padStart(6)} ${fix(r.margin, 1).padStart(6)}${r.capped ? '*' : ' '} ${String(r.lag).padStart(3)}  ${r.cue}`);
    for (const c of checks) console.log(`${c.ok ? 'ok  ' : c.warn ? 'warn' : 'FAIL'} ${c.name.padEnd(30)} ${c.detail}`);
    writeFileSync(outputs(id, dir).verifyReport, `${JSON.stringify(out, null, 1)}\n`);
    if (checks.some((c) => !c.ok && !c.warn)) bad = true;
  }
  console.log(bad ? '\nverify: a check failed' : '\nverify: all checks pass');
  if (bad) process.exit(1);
}
