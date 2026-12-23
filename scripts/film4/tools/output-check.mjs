#!/usr/bin/env node
// Checks a FINISHED video with numbers: its streams (H.264 yuv420p with BT.709 tags at the cut's size and 60 fps, AAC stereo 48 kHz),
// its length and frame count, that sound and picture start and end together, that a player can start it before it is all loaded
// (faststart), that it decodes end to end, that no frame is black or empty, what its first frame is, its loudness and true peak
// (hero −16 LUFS, Reels −15, each ±0.5, never over −1 dBTP), and its size. Exit 1 when any check fails.
//
//   node scripts/film4/tools/output-check.mjs <video.mp4> [--cut=hero|reels] [--json=<file>]
// It decodes the video twice, so it takes a while: run it through nice.
import { spawnSync } from 'node:child_process';
import { closeSync, openSync, readSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CUTS } from '../timeline.mjs';
import { CUT_AUDIO } from '../audio/sfxmap.mjs';
import { parseFlags } from './common.mjs';
import { frameStats } from './motion-check.mjs';

const LUFS_TOL = 0.5, PEAK = -1, AV = 0.05;
const run = (cmd, argv) => spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 1 << 28 });

/** The top-level boxes of an MP4 in order: [{ type, at, size }]. */
export function boxes(file) {
  const fd = openSync(file, 'r'), total = statSync(file).size, out = [], b = Buffer.alloc(16);
  try {
    for (let at = 0; at + 8 <= total;) {
      readSync(fd, b, 0, 16, at);
      let size = b.readUInt32BE(0);
      const type = b.toString('latin1', 4, 8);
      if (size === 1) size = Number(b.readBigUInt64BE(8));
      if (size === 0) size = total - at;
      if (size < 8) break;
      out.push({ type, at, size });
      at += size;
    }
  } finally { closeSync(fd); }
  return out;
}

export async function check(file, cutId) {
  const results = [], add = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail }); };
  const probe = JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]).stdout || '{}');
  const v = (probe.streams ?? []).find((s) => s.codec_type === 'video'), a = (probe.streams ?? []).find((s) => s.codec_type === 'audio');
  const cut = CUTS[cutId ?? (v && v.height > v.width ? 'reels' : 'hero')];
  if (!cut) throw new Error(`unknown cut "${cutId}" (${Object.keys(CUTS).join(', ')})`);
  const target = CUT_AUDIO[cut.id].target, num = Number, fix = (x, n = 3) => (Number.isFinite(x) ? x.toFixed(n) : 'n/a');
  const frac = (s) => { const [p, q] = String(s ?? '0/1').split('/').map(Number); return q ? p / q : p; };
  add('streams', v && a, `${v ? 'video' : 'NO video'}, ${a ? 'audio' : 'NO audio'}`);
  const frames = Math.round(cut.DURATION * cut.FPS);
  if (v) {
    add('video codec', v.codec_name === 'h264' && v.pix_fmt === 'yuv420p', `${v.codec_name} ${v.profile ?? ''} ${v.pix_fmt}`);
    add('colour tags', v.color_space === 'bt709' && v.color_primaries === 'bt709' && v.color_transfer === 'bt709' && v.color_range === 'tv', `${v.color_space ?? 'none'} / ${v.color_primaries ?? 'none'} / ${v.color_transfer ?? 'none'}, range ${v.color_range ?? 'none'}`);
    add('size', v.width === cut.W && v.height === cut.H, `${v.width}×${v.height}`);
    add('frame rate', Math.abs(frac(v.avg_frame_rate) - 60) < 0.01 && Math.abs(frac(v.r_frame_rate) - 60) < 0.01, `${fix(frac(v.avg_frame_rate))} fps`);
    const vd = num(v.duration ?? probe.format.duration);
    add('length', Math.abs(vd - cut.DURATION) <= 2 / cut.FPS, `${fix(vd)} s (the plan: ${fix(cut.DURATION)} s)`);
    add('frame count', Math.abs(num(v.nb_frames) - frames) <= 1, `${v.nb_frames} (the plan: ${frames})`);
    if (a) {
      const ad = num(a.duration ?? probe.format.duration), v0 = num(v.start_time), a0 = num(a.start_time);
      add('sound codec', a.codec_name === 'aac' && num(a.channels) === 2 && num(a.sample_rate) === 48000, `${a.codec_name} ${a.channels} channels ${a.sample_rate} Hz`);
      add('sound and picture together', Math.abs(v0 - a0) <= AV && Math.abs(v0 + vd - a0 - ad) <= AV, `picture ${fix(v0)}..${fix(v0 + vd)} s, sound ${fix(a0)}..${fix(a0 + ad)} s`);
    }
  }
  const order = boxes(file).map((b) => b.type);
  add('starts before it is loaded', order.indexOf('moov') >= 0 && order.indexOf('moov') < order.indexOf('mdat'), order.join(' '));
  let first = null;
  if (v) {
    const s = await frameStats(file).catch((e) => ({ failed: e.message }));
    add('decodes end to end', !s.failed && s.n === num(v.nb_frames), s.failed ?? `${s.n} frames`);
    if (!s.failed) {
      const black = s.luma.flatMap((l, i) => (l < 10 ? [i] : [])), empty = s.spread.flatMap((x, i) => (x < 6 ? [i] : []));
      add('no black frame', !black.length, black.length ? `${black.length}, the first at ${fix(black[0] / cut.FPS, 2)} s` : '');
      add('the first frame shows something', s.spread[0] >= 60 && s.luma[0] > 40, `brightness ${fix(s.luma[0], 0)} of 255, contrast ${s.spread[0]}`);
      first = { luma: s.luma[0], spread: s.spread[0], emptyFrames: empty.length };
    }
  }
  if (a) {
    const loud = run('ffmpeg', ['-nostats', '-i', file, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-']).stderr, sum = loud.slice(loud.lastIndexOf('Summary:'));
    const lufs = num(/I:\s+(-?[\d.]+) LUFS/.exec(sum)?.[1]), tp = num(/Peak:\s+(-?[\d.]+) dBFS/.exec(sum)?.[1]);
    add('loudness', Math.abs(lufs - target) <= LUFS_TOL + 1e-9, `${fix(lufs, 1)} LUFS (${target} ± ${LUFS_TOL})`);
    add('true peak', tp <= PEAK + 1e-9, `${fix(tp, 1)} dBTP (at most ${PEAK})`);
  }
  return { file, cut: cut.id, results, first, mb: statSync(file).size / 1e6, mbits: num(probe.format?.bit_rate) / 1e6 };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { o, pos } = parseFlags('node scripts/film4/tools/output-check.mjs', 'a finished video: streams, length, faststart, black frames, first frame, loudness, size', { cut: '<hero|reels> (default: from its shape)', json: '<file> the results as JSON' });
  const r = await check(resolve(pos[0]), o.cut);
  console.log(`${r.file} (${r.cut}): ${r.mb.toFixed(1)} MB, ${r.mbits.toFixed(2)} Mbit/s`);
  for (const x of r.results) console.log(`  ${x.ok ? 'ok  ' : 'FAIL'} ${x.name}${x.detail ? `: ${x.detail}` : ''}`);
  const failed = r.results.filter((x) => !x.ok).length;
  console.log(failed ? `  ${failed} FAILED` : '  all checks passed');
  if (o.json) writeFileSync(resolve(o.json), `${JSON.stringify(r, null, 1)}\n`);
  process.exit(failed ? 1 : 0);
}
