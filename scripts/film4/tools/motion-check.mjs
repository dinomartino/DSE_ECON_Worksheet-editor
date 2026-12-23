#!/usr/bin/env node
// Does the motion of a rendered video run as planned? It reads every frame (grey, a quarter of the size) and reports
//   frozen   nothing visible changes for longer than --frozen seconds (1.6), outside a `still` range of timeline.mjs. A frame is
//            compared with the one the stretch began on, so a slow drift counts as change and a moving point does too
//   spikes   one frame changes far more than the frames around it (a pop, a half-drawn frame), away from an act line, a declared cut
//            and a press (a press may change the app at once)
//   stutter  a frame (or two) that repeats the one before it while everything around it moves
//   flashes  up to 0.15 s of black or of blank paper between two normal pictures
//   empty    more than --empty seconds (0.5) with nothing on the frame at all
// Exit 1 when it finds any of them.
//   node scripts/film4/tools/motion-check.mjs <video> [--cut=hero|reels] [--from=<film s of its first frame>] [--json=<file>]
import { writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CUTS } from '../timeline.mjs';
import { eachFrame, parseFlags, probe } from './common.mjs';

const LEVEL = 10; // a pixel changed when its grey moved by more than this (of 255): over the encoder's noise, under any drawn edge
const PIXELS = 10; // this many of them (at a quarter size: about 160 px of the frame) are a visible change

/**
 * One pass over a video. Per frame: `mad` (mean grey difference to the frame before), `luma` (mean), `spread` (how far the grey
 * values reach: near 0 = an empty frame). `frozen`: stretches [from, to] of frames in which nothing visibly differs from the first.
 */
export async function frameStats(video, o = {}) {
  const mad = [], luma = [], spread = [], frozen = [];
  let prev = null, ref = null, refAt = 0;
  const { w, h, n } = await eachFrame(video, (f, i) => {
    let sum = 0, d = 0, changed = 0, lo = 255, hi = 0;
    for (let k = 0; k < f.length; k++) {
      const v = f[k];
      sum += v;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
      if (prev) {
        d += Math.abs(v - prev[k]);
        if (Math.abs(v - ref[k]) > LEVEL) changed++;
      }
    }
    mad.push(prev ? d / f.length : 0);
    luma.push(sum / f.length);
    spread.push(hi - lo);
    if (!ref) { ref = f; refAt = i; } else if (changed >= PIXELS) {
      if (i - 1 > refAt) frozen.push([refAt, i - 1]);
      ref = f;
      refAt = i;
    }
    prev = f;
  }, o);
  if (n - 1 > refAt) frozen.push([refAt, n - 1]);
  return { mad, luma, spread, frozen, w, h, n };
}

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/** What frameStats saw, against a cut's plan (film seconds). `from` = the film time of the video's first frame. */
export function analyse({ mad, luma, spread, frozen }, { fps, from = 0, scenes = [], limits = {} }) {
  const { frozenS = 1.6, emptyS = 0.5, spike = 5, spikeMin = 3 } = limits;
  const t = (i) => from + i / fps, r3 = (x) => +x.toFixed(3);
  const lines = scenes.slice(1).map((s) => s.from), cuts = scenes.flatMap((s) => s.cuts ?? []), presses = scenes.flatMap((s) => s.ui ?? []);
  const still = scenes.flatMap((s) => s.holds ?? []);
  const near = (list, i, before, after) => list.some((x) => t(i) >= x - before / fps && t(i) <= x + after / fps);
  const planned = (i) => near(lines, i, 1.5, 1.5) || near(cuts, i, 1.5, 1.5) || near(presses, i, 2, 4);
  const sceneAt = (x) => scenes.find((s) => x >= s.from - 1e-6 && x < s.to)?.id ?? '';
  const at = (i) => { const s = scenes.find((y) => t(i) >= y.from - 1e-6 && t(i) < y.to); return s ? `${s.id} p${((t(i) - s.from) / ((s.to - s.from) / s.pulses)).toFixed(1)}` : ''; };

  const stuck = frozen.map(([a, b]) => ({ t: r3(t(a)), seconds: r3((b - a + 1) / fps), at: at(a) }))
    .filter((x) => x.seconds > frozenS && !still.some(([a, b]) => x.t >= a - 0.1 && x.t + x.seconds <= b + 0.1));

  const spikes = [];
  for (let i = 1; i < mad.length; i++) {
    if (mad[i] <= spikeMin || planned(i)) continue;
    const local = Math.max(0.3, median([...mad.slice(Math.max(1, i - 6), i), ...mad.slice(i + 1, i + 7)]));
    if (mad[i] > spike * local) spikes.push({ t: r3(t(i)), frame: i, change: r3(mad[i]), around: r3(local), at: at(i) });
  }

  // A repeated frame inside a move: (almost) no change here, real change right before and right after.
  const stutter = [];
  for (let i = 2; i < mad.length - 1; i++) {
    let j = i;
    while (j < mad.length - 1 && j - i < 2 && mad[j] < 0.02) j++;
    if (j === i) continue;
    const sides = Math.min(mad[i - 1], mad[j]);
    if (sides > 0.35 && !near(lines, i, 2, 2) && !near(presses, i, 2, 2) && Math.min(mad[i - 2] ?? 0, mad[j + 1] ?? 0) > 0.15) stutter.push({ t: r3(t(i)), frames: j - i, around: r3(sides), at: at(i) });
    i = j;
  }

  const kind = luma.map((l, i) => (l < 10 ? 'black' : spread[i] < 6 ? 'empty' : ''));
  const flashes = [], empty = [];
  for (let i = 0; i < kind.length;) {
    if (!kind[i]) { i++; continue; }
    let j = i;
    while (j < kind.length && kind[j] === kind[i]) j++;
    const secs = (j - i) / fps, item = { t: r3(t(i)), seconds: r3(secs), what: kind[i], at: at(i) };
    if (secs <= 0.15 && i > 0 && j < kind.length) flashes.push(item);
    else if (kind[i] === 'black' || secs > emptyS) empty.push(item);
    i = j;
  }
  const s = mad.slice(1).sort((a, b) => a - b), q = (p) => r3(s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0);
  return {
    frames: mad.length, fps, from, to: r3(t(mad.length)), change: { median: q(0.5), p95: q(0.95), max: q(1) },
    longestStill: frozen.map(([a, b]) => ({ t: r3(t(a)), seconds: r3((b - a + 1) / fps), at: sceneAt(t(a)) })).sort((x, y) => y.seconds - x.seconds).slice(0, 5),
    frozen: stuck, spikes, stutter, flashes, empty,
  };
}
export const problems = (r) => r.frozen.length + r.spikes.length + r.stutter.length + r.flashes.length + r.empty.length;

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { o, pos } = parseFlags('node scripts/film4/tools/motion-check.mjs', 'frozen stretches, one-frame spikes, stutters, flashes and empty frames of a rendered video', {
    cut: '<hero|reels> the cut the video is of (default: from its shape)',
    from: '<s> film time of the video\'s first frame (a partial render; default 0)',
    frozen: '<s> longest allowed stretch with no visible change (default 1.6)',
    empty: '<s> longest allowed empty frame (default 0.5)',
    spike: '<x> a frame that changes this many times more than its neighbours (default 5)',
    json: '<file> the whole report as JSON',
  });
  const video = resolve(pos[0]), v = probe(video), cut = CUTS[o.cut ?? (v.h > v.w ? 'reels' : 'hero')];
  if (!cut) {
    console.error(`motion-check: unknown cut "${o.cut}" (${Object.keys(CUTS).join(', ')})`);
    process.exit(2);
  }
  const r = analyse(await frameStats(video), { fps: v.fps, from: Number(o.from ?? 0), scenes: cut.SCENES, limits: { frozenS: Number(o.frozen ?? 1.6), emptyS: Number(o.empty ?? 0.5), spike: Number(o.spike ?? 5) } });
  console.log(`${basename(video)} (${cut.id}): ${r.frames} frames at ${v.fps} fps, film ${r.from}..${r.to} s; change per frame: median ${r.change.median}, p95 ${r.change.p95}, largest ${r.change.max}`);
  console.log(`  longest stretches with no visible change: ${r.longestStill.map((x) => `${x.seconds} s at ${x.t} s (${x.at})`).join(', ') || 'none'}`);
  for (const [k, what] of [['frozen', 'frozen'], ['spikes', 'one-frame spikes'], ['stutter', 'repeated frames inside a move'], ['flashes', 'flashes'], ['empty', 'empty or black']]) {
    console.log(`  ${r[k].length ? 'FAIL' : 'ok  '} ${what}: ${r[k].length}`);
    for (const x of r[k].slice(0, 12)) console.log(`         ${Object.entries(x).map(([a, b]) => `${a} ${b}`).join(', ')}`);
  }
  if (o.json) writeFileSync(resolve(o.json), `${JSON.stringify({ video, cut: cut.id, ...r }, null, 1)}\n`);
  process.exit(problems(r) ? 1 : 0);
}
