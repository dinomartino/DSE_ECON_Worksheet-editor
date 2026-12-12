#!/usr/bin/env node
// Checks a FINISHED video of film 3 with numbers (nobody watches here): that it decodes end to end, its streams
// (H.264 yuv420p at the cut's size and frame rate, AAC stereo 48 kHz), its length, that sound and picture start and end
// together (within 50 ms), that there is no black gap (blackdetect: 0.3 s or more; a fade to black that runs to the very
// end, up to 1 s, is the film's ending and is allowed), and its loudness and true peak (ebur128) against the cut's
// target (audio/sfxmap.mjs CUT_AUDIO: hero -16 LUFS, Reels -15). Exit 1 when any check fails.
//
//   node scripts/film3/tools/output-check.mjs <video.mp4> [--cut=hero|reels] [--json=<file>]
//
// The cut is read from the video's shape when --cut is not given (portrait = reels). Heavy: it decodes the video twice
// (nice -n 10 it on Zo).
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { CUTS } from '../timeline.mjs';
import { CUT_AUDIO } from '../audio/sfxmap.mjs';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
if (!file) {
  console.error('usage: node scripts/film3/tools/output-check.mjs <video.mp4> [--cut=hero|reels] [--json=<file>]');
  process.exit(2);
}

const run = (cmd, argv) => spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 1 << 28 });
const probe = JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]).stdout || '{}');
const v = (probe.streams ?? []).find((s) => s.codec_type === 'video');
const a = (probe.streams ?? []).find((s) => s.codec_type === 'audio');
const cutId = flag('cut') ?? (v && v.height > v.width ? 'reels' : 'hero');
const cut = CUTS[cutId];
if (!cut) {
  console.error(`unknown cut "${cutId}" (${Object.keys(CUTS).join(', ')})`);
  process.exit(2);
}
const target = CUT_AUDIO[cutId].target;

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
};
const num = (x) => Number(x);
const fix = (x, n = 3) => (Number.isFinite(x) ? x.toFixed(n) : 'n/a');
const frac = (s) => { const [p, q] = String(s ?? '0/1').split('/').map(Number); return q ? p / q : p; };

console.log(`${file}: cut ${cutId}, expect ${cut.W}×${cut.H} at ${cut.FPS} fps, ${cut.DURATION.toFixed(3)} s, loudness ${target} LUFS`);
check('streams', v && a, `${v ? 'video' : 'NO video'}, ${a ? 'audio' : 'NO audio'}`);
if (v && a) {
  check('video codec', v.codec_name === 'h264' && v.pix_fmt === 'yuv420p', `${v.codec_name} ${v.profile ?? ''} ${v.pix_fmt}`);
  check('video size', v.width === cut.W && v.height === cut.H, `${v.width}×${v.height}`);
  check('frame rate', Math.abs(frac(v.avg_frame_rate) - cut.FPS) < 0.01, `${fix(frac(v.avg_frame_rate), 3)} fps`);
  check('audio codec', a.codec_name === 'aac' && num(a.channels) === 2 && num(a.sample_rate) === 48000, `${a.codec_name} ${a.channels} ch ${a.sample_rate} Hz`);
  const vd = num(v.duration ?? probe.format.duration), ad = num(a.duration ?? probe.format.duration);
  check('video length', Math.abs(vd - cut.DURATION) <= 1 / cut.FPS + 0.02, `${fix(vd)} s (cut ${fix(cut.DURATION)} s)`);
  check('audio length', Math.abs(ad - cut.DURATION) <= 0.05, `${fix(ad)} s`);
  check('A/V start together', Math.abs(num(v.start_time) - num(a.start_time)) <= 0.05, `video ${fix(num(v.start_time))} s, audio ${fix(num(a.start_time))} s`);
  check('A/V end together', Math.abs((num(v.start_time) + vd) - (num(a.start_time) + ad)) <= 0.05, `video ends ${fix(num(v.start_time) + vd)} s, audio ${fix(num(a.start_time) + ad)} s`);
  const frames = num(v.nb_frames);
  if (Number.isFinite(frames)) check('frame count', Math.abs(frames - Math.round(cut.DURATION * cut.FPS)) <= 1, `${frames} frames (cut ${Math.round(cut.DURATION * cut.FPS)})`);
  console.log(`size ${(num(probe.format.size) / 1e6).toFixed(1)} MB, ${(num(probe.format.bit_rate) / 1e6).toFixed(2)} Mbit/s (video ${(num(v.bit_rate) / 1e6).toFixed(2)}, audio ${(num(a.bit_rate) / 1e3).toFixed(0)} kbit/s)`);
}

// Decodes end to end with no error, and no black gap (one pass: blackdetect logs at info level).
const dec = run('ffmpeg', ['-v', 'info', '-nostats', '-i', file, '-vf', 'blackdetect=d=0.3:pix_th=0.1', '-an', '-f', 'null', '-']);
const decodeErrors = dec.stderr.split('\n').filter((l) => /error|invalid data|corrupt|non-monotonic|missing reference/i.test(l) && !/blackdetect/.test(l));
check('decodes', dec.status === 0 && decodeErrors.length === 0, decodeErrors.slice(0, 3).join(' | '));
const black = [...dec.stderr.matchAll(/black_start:([\d.]+) black_end:([\d.]+) black_duration:([\d.]+)/g)].map((m) => ({ start: num(m[1]), end: num(m[2]), dur: num(m[3]) }));
const vEnd = v ? num(v.duration ?? probe.format.duration) : cut.DURATION;
const gaps = black.filter((b) => !(b.end >= vEnd - 0.1 && b.dur <= 1.0)); // a fade to black that runs to the end is the ending
check('no black gap (0.3 s+)', gaps.length === 0, gaps.length ? gaps.map((b) => `${fix(b.start, 2)}–${fix(b.end, 2)} s`).join(', ') : black.length ? `only the ending fade ${black.map((b) => `${fix(b.start, 2)}–${fix(b.end, 2)} s`).join(', ')}` : '');

// Loudness and true peak of the audio as encoded.
const loud = run('ffmpeg', ['-nostats', '-i', file, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-']).stderr;
const summary = loud.slice(loud.lastIndexOf('Summary:'));
const lufs = num(/I:\s+(-?[\d.]+) LUFS/.exec(summary)?.[1]);
const tp = num(/Peak:\s+(-?[\d.]+) dBFS/.exec(summary)?.[1]);
check('integrated loudness', Math.abs(lufs - target) <= 1.0, `${fix(lufs, 1)} LUFS (target ${target} ± 1)`);
check('true peak', tp <= -1.0, `${fix(tp, 1)} dBTP (limit −1.0)`);

const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} FAILED` : 'all checks passed');
if (flag('json')) writeFileSync(flag('json'), `${JSON.stringify({ file, cut: cutId, results, black }, null, 1)}\n`);
process.exit(failed.length ? 1 : 0);
