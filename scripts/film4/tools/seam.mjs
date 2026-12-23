#!/usr/bin/env node
// Is each act handed over cleanly? Two acts meet at a hard line, and what travels across it is drawn at the same place on both sides,
// so the last frame of one act and the first frame of the next should be nearly the same picture. The two music lifts are the film's
// only real cuts: there the picture must change.
//
//   node scripts/film4/tools/seam.mjs [--cut=hero|reels] [--act=<id>]     from the stage itself, full size (no video needed)
//        For every line it draws the two frames either side and lists the parts that differ, except the point, and except what was
//        already moving or goes on moving. Pictures: $FILM_OUT/seams/<cut>.png, one row a line: before, after, what differs.
//   node scripts/film4/tools/seam.mjs <video> [--cut=…] [--from=<film s>]  from a rendered video: how much each frame changes at a line
//
// Exit 1 when a hand-over isn't clean, or a lift changes nothing.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CUTS } from '../timeline.mjs';
import { OUT } from '../paths.mjs';
import { launch, openStage, parseFlags, probe, readRgb, shoot } from './common.mjs';
import { frameStats } from './motion-check.mjs';

const CELL = 24; // px: the frame is compared in squares of this size
const DIFF = 24; // a pixel differs when a channel is off by more than this (of 255)
const CLEAN = 0.0015; // share of the frame that may differ at a clean hand-over (about 56 × 56 px of a hero frame)

/** The squares in which two pictures differ: { cols, rows, count: Uint16Array (differing pixels per square), share }. */
export function compare(a, b, { cell = CELL, diff = DIFF } = {}) {
  const { w, h } = a, cols = Math.ceil(w / cell), rows = Math.ceil(h / cell), count = new Uint16Array(cols * rows);
  let total = 0;
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / cell) * cols;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      if (Math.abs(a.data[i] - b.data[i]) > diff || Math.abs(a.data[i + 1] - b.data[i + 1]) > diff || Math.abs(a.data[i + 2] - b.data[i + 2]) > diff) {
        count[row + Math.floor(x / cell)]++;
        total++;
      }
    }
  }
  return { cols, rows, cell, count, share: total / (w * h) };
}

/** Neighbouring squares that differ, joined into boxes { x, y, w, h, px } (px = differing pixels), largest first. */
export function regions({ cols, rows, cell, count }, { min = 4 } = {}) {
  const seen = new Uint8Array(count.length), out = [];
  for (let s = 0; s < count.length; s++) {
    if (seen[s] || count[s] < min) continue;
    const todo = [s];
    seen[s] = 1;
    let x0 = cols, y0 = rows, x1 = 0, y1 = 0, px = 0;
    while (todo.length) {
      const k = todo.pop(), cx = k % cols, cy = Math.floor(k / cols);
      px += count[k];
      x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy, n = ny * cols + nx;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || seen[n] || count[n] < min) continue;
        seen[n] = 1;
        todo.push(n);
      }
    }
    out.push({ x: x0 * cell, y: y0 * cell, w: (x1 - x0 + 1) * cell, h: (y1 - y0 + 1) * cell, px });
  }
  return out.sort((a, b) => b.px - a.px);
}

/** Differing pixels of a comparison inside a box. */
const inside = (c, r) => {
  let n = 0;
  for (let y = Math.floor(r.y / c.cell); y < Math.ceil((r.y + r.h) / c.cell) && y < c.rows; y++) for (let x = Math.floor(r.x / c.cell); x < Math.ceil((r.x + r.w) / c.cell) && x < c.cols; x++) n += c.count[y * c.cols + x];
  return n;
};

/**
 * The verdict on one line from four frames (two before, two after) and where the point is on each side.
 * { ok, note, share, parts: [{ x, y, w, h, px, why }] }: `why` says why a part doesn't count.
 */
export function judge([a0, a1, b0, b1], { lift = false, points = [] } = {}) {
  const line = compare(a1, b0), before = compare(a0, a1), after = compare(b0, b1), area = a1.w * a1.h;
  if (lift) return { ok: line.share > 0.03, share: line.share, parts: [], note: line.share > 0.03 ? `a lift: ${(100 * line.share).toFixed(0)} % of the frame changes` : `a lift, but only ${(100 * line.share).toFixed(1)} % of the frame changes` };
  const parts = regions(line).map((r) => {
    const near = points.some((p) => p && r.x < p.x + 110 && r.x + r.w > p.x - 110 && r.y < p.y + 110 && r.y + r.h > p.y - 110 && r.w <= 240 && r.h <= 240);
    const moving = Math.max(inside(before, r), inside(after, r)) > 0.4 * r.px;
    return { ...r, why: near ? 'the point' : moving ? 'already moving' : null };
  });
  const left = parts.filter((r) => !r.why).reduce((s, r) => s + r.px, 0) / area;
  return { ok: left <= CLEAN, share: line.share, left, parts, note: left <= CLEAN ? `clean (${(100 * left).toFixed(2)} % differs)` : `NOT clean: ${(100 * left).toFixed(2)} % of the frame differs` };
}

/** Both sides of every line of a cut, drawn by the stage. */
async function fromStage(cut, only) {
  const { serve } = await import('./serve.mjs');
  const server = await serve(), browser = await launch(), rows = [];
  const dir = resolve(OUT, 'seams', cut.id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  try {
    const { context, page, logs } = await openStage(browser, server.url, { cut: cut.id, w: cut.W, h: cut.H });
    const cdp = await context.newCDPSession(page);
    for (const [i, s] of cut.SCENES.entries()) {
      if (i === 0 || (only && s.id !== only)) continue;
      const k = Math.ceil(s.from * cut.FPS - 1e-6), shots = [], points = [], png = [];
      let failed = null;
      for (const f of [k - 2, k - 1, k, k + 1]) {
        try {
          await page.evaluate((x) => window.film.seek(x), f / cut.FPS);
          points.push(await page.evaluate(() => window.film.point()));
          png.push(await shoot(cdp));
          shots.push(readRgb(png.at(-1), cut.W, cut.H));
        } catch (e) {
          failed = String(e.message ?? e).split('\n')[0];
          break;
        }
      }
      const name = `${cut.SCENES[i - 1].id} → ${s.id}`;
      if (failed) { rows.push({ name, ok: false, note: `could not be drawn: ${failed}`, parts: [] }); continue; }
      writeFileSync(resolve(dir, `${String(i).padStart(2, '0')}-${s.id}-a.png`), png[1]);
      writeFileSync(resolve(dir, `${String(i).padStart(2, '0')}-${s.id}-b.png`), png[2]);
      rows.push({ name, t: s.from, ...judge(shots, { lift: Boolean(s.lift), points: points.slice(1, 3) }) });
      sheetRow(dir, `${String(i).padStart(2, '0')}-${s.id}`, cut);
    }
    if (logs.length) console.log(`  page messages: ${[...new Set(logs)].slice(0, 5).join(' | ')}`);
  } finally {
    await browser.close();
    await server.close();
  }
  return { rows, sheet: sheet(dir, cut) };
}
const ff = (args) => spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8' });
function sheetRow(dir, name, cut) {
  const w = cut.W > cut.H ? 640 : 300;
  ff(['-i', resolve(dir, `${name}-a.png`), '-i', resolve(dir, `${name}-b.png`), '-filter_complex',
    `[0]format=gbrp,split[a][a2];[1]format=gbrp,split[b][b2];[a2][b2]blend=all_mode=difference,negate[d];[a]scale=${w}:-2[x];[b]scale=${w}:-2[y];[d]scale=${w}:-2[z];[x][y][z]hstack=3,pad=iw:ih+8:0:0:0x8C8C8C`,
    '-frames:v', '1', resolve(dir, `row-${name}.png`)]);
}
function sheet(dir, cut) {
  const out = resolve(OUT, 'seams', `${cut.id}.png`), rows = spawnSync('ls', [dir], { encoding: 'utf8' }).stdout.split('\n').filter((f) => f.startsWith('row-')).sort();
  if (!rows.length) return null;
  const args = rows.flatMap((r) => ['-i', resolve(dir, r)]);
  ff([...args, ...(rows.length > 1 ? ['-filter_complex', `vstack=${rows.length}`] : []), '-frames:v', '1', out]);
  return out;
}

/** The same question asked of a rendered video: the change at the line against the frames around it. */
async function fromVideo(cut, video, from) {
  const { fps } = probe(video), { mad } = await frameStats(video), end = from + mad.length / fps, rows = [];
  cut.SCENES.forEach((s, i) => {
    if (i === 0 || s.from < from + 2 / fps || s.from >= end - 2 / fps) return;
    const k = Math.ceil((s.from - from) * fps - 1e-6), here = Math.max(mad[k] ?? 0, mad[k + 1] ?? 0), around = Math.max(0.3, mad[k - 1] ?? 0, mad[k + 2] ?? 0);
    const near = Array.from({ length: 7 }, (_, j) => (mad[k - 3 + j] ?? 0).toFixed(2)).join(' ');
    const ok = s.lift ? (mad[k] ?? 0) > 3 : here <= Math.max(1.2, 2.5 * around);
    rows.push({ name: `${cut.SCENES[i - 1].id} → ${s.id}`, t: s.from, ok, parts: [], note: `${s.lift ? 'a lift' : 'a hand-over'}: change per frame ${near} (the line is the fourth)` });
  });
  return { rows };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { o, pos } = parseFlags('node scripts/film4/tools/seam.mjs', 'how each act is handed to the next: from the stage (no input) or from a rendered video', {
    cut: '<hero|reels> (default hero; a video: from its shape)', act: '<id> only the line into this act (stage)', from: '<s> a video: film time of its first frame (default 0)',
  }, undefined, { positional: [0, 1] });
  const video = pos[0] ? resolve(pos[0]) : null, v = video ? probe(video) : null, cut = CUTS[o.cut ?? (v && v.h > v.w ? 'reels' : 'hero')];
  if (!cut) {
    console.error(`seam: unknown cut "${o.cut}" (${Object.keys(CUTS).join(', ')})`);
    process.exit(2);
  }
  const { rows, sheet: file } = video ? await fromVideo(cut, video, Number(o.from ?? 0)) : await fromStage(cut, o.act);
  console.log(`seams of the ${cut.id} cut, from ${video ?? 'the stage'}`);
  for (const r of rows) {
    console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.name.padEnd(16)} ${r.t != null ? `${r.t.toFixed(2)} s  ` : ''}${r.note}`);
    for (const p of r.parts.filter((x) => !x.why || !r.ok).slice(0, 6)) console.log(`         ${p.why ? `(${p.why}) ` : ''}x ${p.x}..${p.x + p.w}, y ${p.y}..${p.y + p.h}: ${p.px} px`);
  }
  if (file) console.log(`  pictures: ${file}`);
  process.exit(rows.some((r) => !r.ok) ? 1 : 0);
}
