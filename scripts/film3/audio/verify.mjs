#!/usr/bin/env node
// Checks the built mix of every cut (--cut for one), with numbers (nobody listens here): the format and length (the
// mix lasts the cut's DURATION to the sample), loudness and true peak (ebur128) against the cut's target, clipping, DC,
// the fade-out (the last sample is exactly 0), that every sound lands on its cue to the SAMPLE (a matched filter
// of the kit file against the stem, and the mix = gain x (shaped music + stem) to the 24-bit rounding, so the mix
// carries the stem where the stem has it), each sound's loudness and peak against the music's at that moment,
// the lift's step (the dip in the bar before it, measured), that every kit file is in the music's key, and the
// space between sounds. Writes verify[-reels].json beside the mix. Exit 1 when any check fails.
//   node scripts/film3/audio/verify.mjs [--cut=hero|reels] [--dir=<audio dir>]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CUTS, BAR } from '../timeline.mjs';
import { AUDIO, KIT_DIR } from '../paths.mjs';
import { CUT_AUDIO, RULES, LEVEL } from './sfxmap.mjs';
import { integrated, kPower, momentary, onsetIndex } from './kit/dsp.mjs';
import { readWav } from './wav.mjs';
import { assemble, measure, readMusic } from './mix.mjs';
import { chordAt } from './sfx.mjs';
import { cli, cutIds, outputs } from './cli.mjs';

const SR = 48000;
const HARMONY = JSON.parse(readFileSync(new URL('./kit/harmony.json', import.meta.url), 'utf8'));
const TP_MAX = -1;
const fix = (x, n = 2) => (Number.isFinite(x) ? x.toFixed(n) : 'n/a');
const dbOf = (x) => 20 * Math.log10(Math.max(x, 1e-12));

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

/** Lag (samples) at which a kit file's first `len` s from its anchor best matches `sig` around `cueN`; ncc = how well (1 = identical). */
function matchLag(ref, anchorN, sig, cueN, maxLag = 24, len = 0.12) {
  const M = Math.min(ref.n - anchorN, Math.round(len * SR));
  let er = 0;
  for (let i = 0; i < M; i++) er += ref.ch[0][anchorN + i] ** 2 + ref.ch[1][anchorN + i] ** 2;
  let best = -Infinity, lag = 0, es = 0;
  for (let l = -maxLag; l <= maxLag; l++) {
    let c = 0, e = 0;
    for (let i = 0; i < M; i++) {
      const k = cueN + l + i;
      if (k < 0 || k >= sig.n) continue;
      c += ref.ch[0][anchorN + i] * sig.ch[0][k] + ref.ch[1][anchorN + i] * sig.ch[1][k];
      e += sig.ch[0][k] ** 2 + sig.ch[1][k] ** 2;
    }
    if (c > best) { best = c; lag = l; es = e; }
  }
  return { lag, ncc: best / Math.sqrt(er * es + 1e-30) };
}

async function verifyCut(cutId, dir, music, mp) {
  const cut = CUTS[cutId], ca = CUT_AUDIO[cutId], f = outputs(cutId, dir);
  const need = [f.sfx, f.sfxEvents, f.mix, f.mixReport];
  const missing = need.filter((p) => !existsSync(p));
  if (missing.length) throw new Error(`${cutId}: missing ${missing.join(', ')} (run sfx.mjs and mix.mjs first)`);
  const N = Math.round(cut.DURATION * SR);
  const sr = JSON.parse(readFileSync(f.sfxEvents, 'utf8')), mr = JSON.parse(readFileSync(f.mixReport, 'utf8'));
  const sfx = readWav(f.sfx), mixw = readWav(f.mix);
  const catalog = JSON.parse(readFileSync(resolve(KIT_DIR, 'catalog.json'), 'utf8')).files;
  const checks = [];
  const check = (ok, name, detail, warn = false) => checks.push({ ok: !!ok, warn, name, detail }); // a warn only prints
  const out = { cut: cutId, target: ca.target };

  // 1. format and length
  check(mixw.sr === SR && mixw.ch.length === 2 && sfx.sr === SR, 'format', `mix ${mixw.sr} Hz x ${mixw.ch.length}, sfx ${sfx.sr} Hz`);
  const dur = mixw.n / SR;
  check(mixw.n === N && sfx.n === N, 'duration', `mix ${mixw.n} samples = ${dur.toFixed(6)} s, sfx ${sfx.n}; the cut's DURATION ${cut.DURATION} s = ${N} samples`);
  out.duration = { mixSamples: mixw.n, sfxSamples: sfx.n, expected: N, seconds: dur, cutDuration: cut.DURATION };

  // 2. loudness, true peak, clipping, DC
  const m = measure(f.mix), mixPw = kPower(mixw.ch), own = integrated(mixPw); // ffmpeg prints one decimal; the second reading is this tool's own BS.1770 gating
  const sp = Math.max(...mixw.ch.map((c) => c.reduce((a, v) => Math.max(a, Math.abs(v)), 0)));
  const over = mixw.ch.reduce((n, c) => n + c.reduce((k, v) => k + (Math.abs(v) >= 0.9999 ? 1 : 0), 0), 0);
  check(Math.abs(own - ca.target) <= 0.2 && Math.abs(m.lufs - ca.target) <= 0.2, 'loudness', `${fix(own)} LUFS integrated by this tool's BS.1770 gating (ffmpeg ebur128: ${fix(m.lufs, 1)}); target ${ca.target}, ±0.2 here, ±0.7 in the brief; LRA ${fix(m.lra, 1)} LU`);
  check(m.tp <= TP_MAX, 'true peak', `${fix(m.tp)} dBTP (limit ${TP_MAX}); sample peak ${fix(dbOf(sp))} dBFS`);
  check(over === 0 && sp <= 10 ** (TP_MAX / 20), 'no clipping', `${over} samples at full scale, sample peak ${fix(sp, 4)} (limit ${fix(10 ** (TP_MAX / 20), 4)})`);
  const dc = mixw.ch.map((c) => c.reduce((a, v) => a + v, 0) / c.length);
  check(dc.every((v) => Math.abs(v) < 1e-3), 'no DC offset', `mean L ${dc[0].toExponential(2)}, R ${dc[1].toExponential(2)} (limit 1e-3)`);
  out.loudness = { lufs: own, ffmpegLufs: m.lufs, lra: m.lra, tp: m.tp, samplePeak: sp, dc };

  // 3. the fades: the last sample is exactly 0; the Reels cut starts from 0 too
  const lastL = mixw.ch[0][mixw.n - 1], lastR = mixw.ch[1][mixw.n - 1], tail2 = peakOver(mixw.ch, mixw.n - 96, mixw.n), tail100 = peakOver(mixw.ch, mixw.n - 4800, mixw.n);
  check(lastL === 0 && lastR === 0 && tail2 <= 1e-5, 'fade-out ends in silence', `last sample ${lastL} / ${lastR}, last 2 ms peak ${fix(dbOf(tail2), 1)} dBFS, last 100 ms peak ${fix(dbOf(tail100), 1)} dBFS; the fade runs ${mr.fade.outFrom} s to ${mr.fade.outTo} s (${mr.fade.outBars} bars)`);
  if (ca.fadeIn > 0) check(Math.abs(mixw.ch[0][0]) <= 1e-4 && Math.abs(mixw.ch[1][0]) <= 1e-4, 'fade-in starts from zero', `first sample ${mixw.ch[0][0]} / ${mixw.ch[1][0]}`);

  // 4. the mix is gain x (shaped music + stem) wherever the limiter has nothing to do, so the sounds sit in the mix where the stem has them
  const placed = sr.placed;
  const A = assemble(cutId, { sfx, placed, music });
  const g = 10 ** (mr.gainDb / 20), ceiling = 10 ** (mr.iterations[mr.iterations.length - 1].limit / 20);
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
  check(rmsErr < 2e-6, 'mix = gain x (music + sfx)', `outside the limiter's reach the mix differs from ${fix(mr.gainDb)} dB x (shaped music + stem) by ${rmsErr.toExponential(1)} rms (the 24-bit rounding is about 1e-7), so every sound sits in the mix on the stem's sample (the alimiter delay is ${mr.limiterDelay} samples, measured)`);
  check(nZone <= N * 0.02 && reduction <= 1.5, 'limiter barely acts', `the limiter (ceiling ${fix(dbOf(ceiling), 1)} dBFS) reaches ${(nZone / SR * 1000).toFixed(0)} ms of ${(N / SR).toFixed(1)} s (${fix((100 * nZone) / N, 2)} %), at most ${fix(reduction, 2)} dB of gain reduction`);
  out.assembly = { rmsErr, limiterZoneSamples: nZone, maxReductionDb: reduction, gainDb: mr.gainDb, limiterDelay: mr.limiterDelay };

  // 5. every sound on its cue sample
  const sp2 = kPower(sfx.ch), cache = new Map(), rows = [];
  let maxLag = 0, maxOnset = 0, worstNcc = 1, minMargin = Infinity, notInKey = 0, chordTones = 0, chordN = 0, drift = 0;
  const scale = new Set(HARMONY.scale);
  for (const v of placed) {
    const file = catalog.find((c) => c.name === v.file);
    if (!cache.has(v.file)) cache.set(v.file, readWav(resolve(KIT_DIR, `${v.file}.wav`)));
    const ref = cache.get(v.file);
    const cueN = Math.round(v.event_t * SR);
    const { lag, ncc } = matchLag(ref, file.anchor_n, sfx, cueN);
    const on = onsetIndex(sfx.ch, cueN / SR);
    const cueT = v.cue ? cut.CUES.find((c) => c.id === v.cue)?.t : undefined;
    if (cueT !== undefined) drift = Math.max(drift, Math.abs(cueT - v.event_t));
    maxLag = Math.max(maxLag, Math.abs(lag + (cueN - v.cue_n)));
    if (v.start_n >= 0 && v.sound !== 'air') maxOnset = Math.max(maxOnset, Math.abs(on - cueN)); // a whoosh is anchored on the peak of its sweep, a sound cut by the cut's first sample has no onset to read
    worstNcc = Math.min(worstNcc, ncc);
    // loudness against the music: the sound's loudest 400 ms in the stem against the music's own there
    let best = -Infinity, bj = 0;
    for (let j = Math.max(0, Math.round((v.event_t - file.anchor_s) * 100)); j < Math.min(sp2.length, Math.round((v.event_t - file.anchor_s + v.len) * 100)); j++) {
      const x = momentary(sp2, j);
      if (x > best) { best = x; bj = j; }
    }
    const lu = best - momentary(mp, bj + Math.round(cut.offset * 100));
    const peak = peakOver(sfx.ch, cueN - 480, cueN + Math.round(Math.min(v.len, 0.5) * SR));
    const musicPk = peakOver(music.ch, Math.round((v.event_t - 0.1 + cut.offset) * SR), Math.round((v.event_t + 0.4 + cut.offset) * SR));
    const margin = dbOf(musicPk) - dbOf(peak);
    minMargin = Math.min(minMargin, margin);
    const inKey = file.notes.every((n) => scale.has(n.replace(/\d+$/, '')));
    if (!inKey) notInKey++;
    const ch = chordAt(v.event_t, cut.offset);
    if (['plip', 'glint', 'bell', 'chapter'].includes(v.sound)) {
      chordN++;
      if (ch.tones.includes(file.notes[0].replace(/\d+$/, ''))) chordTones++;
    }
    rows.push({ t: v.event_t, sound: v.sound, file: v.file, chord: ch.chord, cue: v.cue, gain_db: v.gain_db, lu, margin, lag, ncc, notes: file.notes.join(' '), inKey, what: v.what });
  }
  check(maxLag === 0 && worstNcc > 0.98, 'every sound on its cue sample', `${placed.length} sounds: largest lag of a kit file in the stem ${maxLag} samples (${(maxLag / 48).toFixed(3)} ms), worst match ${worstNcc.toFixed(4)}; the 25 % onset read off the stem is within ${maxOnset} samples of the cue (${(maxOnset / 48).toFixed(3)} ms; a tonal attack crosses 25 % within a cycle of the sample, so this one is for the eye)`);
  check(drift <= 1.5e-6, 'sounds follow the timeline', `${placed.filter((v) => v.cue).length} cue sounds: largest difference to timeline.mjs cue times ${(drift * 1e6).toFixed(2)} us`);
  check(minMargin >= LEVEL.peakMargin - 1, 'no sound louder than the music', `smallest peak margin under the music's loudest sample around a sound: ${fix(minMargin, 1)} dB (the plan keeps ${LEVEL.peakMargin} dB; this reads the stem, so a second sound's tail in the window may lower it by up to 1 dB)`);
  check(notInKey === 0, 'every sound in key', `${placed.length - notInKey} of ${placed.length} sounds use only notes of ${HARMONY.key.tonic} ${HARMONY.key.mode} (${HARMONY.scale.join(' ')}); ${chordTones} of ${chordN} pitched arrivals sit on a tone of the chord under them`);
  let gap = Infinity;
  const sorted = [...placed].sort((a, b) => a.event_t - b.event_t);
  for (let i = 1; i < sorted.length; i++) gap = Math.min(gap, sorted[i].event_t - sorted[i - 1].event_t);
  check(gap >= RULES.minGap - 1e-3, 'one sound per beat', `closest two sounds are ${fix(gap, 3)} s apart (minimum ${RULES.minGap} s)`);
  check(sr.unmappedCues.length === 0, 'every cue is mapped', sr.unmappedCues.length ? `cues without an entry in sfxmap CUES (they fall back to their sfx/kind; add them there, null = silent by design): ${sr.unmappedCues.join(', ')}` : `${cut.CUES.length} cues, none unmapped`, true);
  out.sounds = rows;

  // 6. the lift: the dip in the bar before it and the step it makes
  const steps = [];
  const bare = assemble(cutId, { sfx: null, placed, music }); // the shaped music alone, no stem
  for (const v of placed.filter((x) => x.dip)) {
    const T = v.event_t, win = (pw, a, b) => lufsOver(pw, a, b);
    const mixS3 = win(mixPw, T, T + 3) - win(mixPw, T - 3, T), mixBar = win(mixPw, T, T + BAR) - win(mixPw, T - BAR, T);
    const musS3 = win(mp, T + cut.offset, T + 3 + cut.offset) - win(mp, T - 3 + cut.offset, T + cut.offset), musBar = win(mp, T + cut.offset, T + BAR + cut.offset) - win(mp, T - BAR + cut.offset, T + cut.offset);
    // the dip itself: shaped music against the master over the flat part of the shelf
    const a = Math.round((T - BAR + 0.02) * SR), b = Math.round((T - 0.02) * SR), off = Math.round(cut.offset * SR);
    let e1 = 0, e0 = 0;
    for (let i = a; i < b; i++) { e1 += bare.L[i] ** 2 + bare.R[i] ** 2; e0 += music.ch[0][i + off] ** 2 + music.ch[1][i + off] ** 2; }
    const depth = 10 * Math.log10(e1 / e0);
    steps.push({ cue: v.cue, t: T, dipDb: depth, mix: { s3: mixS3, bar: mixBar }, music: { s3: musS3, bar: musBar } });
    check(Math.abs(depth + v.dip.depth) <= 0.1 && mixBar >= 4.5 && mixBar <= 8 && mixS3 >= 4.5 && mixS3 <= 8, `lift ${v.cue}: dip and step`, `dip ${fix(depth)} dB over the bar before it (set ${-v.dip.depth}); the lift reads +${fix(mixBar, 1)} dB bar to bar and +${fix(mixS3, 1)} dB over 3 s windows in the mix (the music alone: +${fix(musBar, 1)} and +${fix(musS3, 1)}); asked for about +6`);
  }
  if (!steps.length) check(true, 'lift step', 'this cut has no dip cue');
  out.lift = steps;
  out.checks = checks;
  out.stats = { voices: placed.length, bySound: sr.bySound, silent: sr.silent.length, sfxPeakDbfs: sr.peakDbfs };
  return { out, rows, checks, mr, sr };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = cli('node scripts/film3/audio/verify.mjs', 'numbers for the built mix of every cut (loudness, true peak, cue sync, fades, levels, key, the lift step); exit 1 on a failure', {
    cut: '<hero|reels> one cut only (default every cut)',
    dir: '<dir> folder with sfx*.wav, sfx-events*.json, mix*.wav (default $FILM_OUT/audio)',
  });
  const ids = cutIds(a, 'verify'), dir = a.dir ? resolve(a.dir) : AUDIO;
  const music = readMusic(), mp = kPower(music.ch);
  let bad = false;
  for (const id of ids) {
    const { out, rows, checks, mr } = await verifyCut(id, dir, music, mp);
    console.log(`\n== ${id}: ${fix(out.loudness.lufs)} LUFS (target ${out.target}), ${out.loudness.tp} dBTP, LRA ${out.loudness.lra} LU, ${out.duration.seconds.toFixed(4)} s, gain ${mr.gainDb} dB, ${rows.length} sounds`);
    console.log('       t  sound    file          chord  gain    LU  margin  lag  what');
    for (const r of rows) console.log(`${r.t.toFixed(3).padStart(8)}  ${r.sound.padEnd(8)} ${r.file.padEnd(13)} ${r.chord.padEnd(5)} ${fix(r.gain_db, 1).padStart(5)} ${(r.lu >= 0 ? '+' : '') + fix(r.lu, 1).padStart(5)} ${fix(r.margin, 1).padStart(6)} ${String(r.lag).padStart(4)}  ${r.what.slice(0, 44)}`);
    for (const c of checks) console.log(`${c.ok ? 'ok  ' : c.warn ? 'warn' : 'FAIL'} ${c.name.padEnd(30)} ${c.detail}`);
    writeFileSync(outputs(id, dir).verifyReport, `${JSON.stringify(out, null, 1)}\n`);
    if (checks.some((c) => !c.ok && !c.warn)) bad = true;
  }
  if (bad) {
    console.error('\nverify: a check failed');
    process.exit(1);
  }
  console.log('\nverify: all checks pass');
}
