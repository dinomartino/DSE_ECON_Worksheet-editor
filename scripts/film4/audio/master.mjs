#!/usr/bin/env node
// Makes the film's music master from any audio file (only needed when the track changes): 48 kHz stereo float32 WAV at -16 LUFS
// integrated with a true peak under -1.5 dBTP, by ffmpeg's loudnorm in two passes and LINEAR mode (one gain for the whole track, so
// the music's own dynamics are untouched; dynamic mode would squeeze them). Checks itself with ebur128 and exits 1
// when the result is off. The output is the file music.mjs names as `audio`; the beat grid is a separate step
// (tools/beatgrid.mjs). It will not overwrite a master without --force.
//   node scripts/film4/audio/master.mjs --src=<audio file> [--out=<wav>] [--target=-16] [--tp=-1.5] [--force]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MUSIC_FILE } from '../paths.mjs';
import { measure } from './mix.mjs';
import { cli } from './cli.mjs';

const RESAMPLE = 'aresample=48000:resampler=soxr:precision=28';

function ffmpeg(args) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}\n${r.stderr}`);
  return r.stderr;
}

/** The JSON block loudnorm prints at the end of its run. */
function loudnormJson(stderr) {
  const m = /\{[^{}]*"input_i"[^{}]*\}/.exec(stderr.slice(stderr.lastIndexOf('[Parsed_loudnorm')));
  if (!m) throw new Error(`no loudnorm summary in:\n${stderr.slice(-800)}`);
  return JSON.parse(m[0]);
}

/** Source file → master; returns { measured, loudnorm, result }. */
export function master({ src, out, target = -16, tp = -1.5 }) {
  mkdirSync(dirname(out), { recursive: true });
  const tmp = `${out}.dec.wav`;
  ffmpeg(['-i', src, '-af', RESAMPLE, '-ac', '2', '-c:a', 'pcm_f32le', tmp]);
  const m = loudnormJson(ffmpeg(['-i', tmp, '-af', `loudnorm=I=${target}:TP=${tp}:LRA=11:print_format=json`, '-f', 'null', '-']));
  const second = loudnormJson(ffmpeg(['-i', tmp, '-af',
    `loudnorm=I=${target}:TP=${tp}:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true:print_format=json,${RESAMPLE}`,
    '-c:a', 'pcm_f32le', '-ar', '48000', out]));
  rmSync(tmp, { force: true });
  if (second.normalization_type !== 'linear') throw new Error(`loudnorm fell back to ${second.normalization_type} mode (the track's loudness range is above 11 LU?): not a master`);
  return { measured: m, loudnorm: second, result: measure(out) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = cli('node scripts/film4/audio/master.mjs', 'any audio file → the music master (48 kHz float32 WAV, -16 LUFS, linear gain)', {
    src: '<file> the track to master (required; never modified)',
    out: '<wav> the master (default the file music.mjs names)',
    target: '<LUFS> integrated loudness (default -16)',
    tp: '<dBTP> true-peak ceiling of loudnorm (default -1.5)',
    force: 'overwrite an existing master',
  });
  if (!a.src || a.src === true) {
    console.error('master: --src=<audio file> is required');
    process.exit(2);
  }
  const out = resolve(a.out ?? MUSIC_FILE), target = Number(a.target ?? -16), tp = Number(a.tp ?? -1.5);
  if (existsSync(out) && !a.force) {
    console.error(`master: ${out} exists (--force to replace it)`);
    process.exit(1);
  }
  const r = master({ src: resolve(a.src), out, target, tp });
  console.log(`master: source ${r.measured.input_i} LUFS, ${r.measured.input_tp} dBTP, LRA ${r.measured.input_lra} LU`);
  console.log(`master: ${r.result.lufs} LUFS, ${r.result.tp} dBTP, LRA ${r.result.lra} LU (${r.loudnorm.normalization_type} mode) → ${out}`);
  if (Math.abs(r.result.lufs - target) > 0.2 || r.result.tp > tp) {
    console.error('master: off target');
    process.exit(1);
  }
}
