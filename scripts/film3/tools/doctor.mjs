#!/usr/bin/env node
// Film 3's health check: npm run film3:doctor. Exit 1 on errors, 0 on warnings only. Both cuts (the
// 16:9 hero and the 9:16 Reels cut) are checked unless --cut=<id> picks one.
//   1 timeline  scenes tile 0..DURATION; every cut on the pulse grid (±1 frame); cues sorted,
//               in range, unique; transitions fit inside their neighbours; the snapped bars vs the
//               storyboard's target seconds
//   2 copy      every COPY line: no line-end , . ， 。 ; ；  (user rule, FILM.md §3); no web address
//   3 assets    every registry file exists (clips: every frame); the grid copy is current
//   4 audio     the music master exists and lasts at least DURATION (a PLACEHOLDER track only warns)
//   5 stage     (Chrome) clip windows inside their clips; text fits its box and the cut's safe area
//               (hero: title-safe; Reels: Instagram's overlay-free zone); no missing files or page
//               errors; type rules on the RENDERED lines (no line ends in punctuation after wrapping;
//               headline/statement sizes are presets; a headline is fully visible ≥ 2.0 s); the hero's
//               camera shot budget (lib/camera.js)
// --skip-stage runs 1-4 only.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as TL from '../timeline.mjs';
import { ASSETS as REGISTRY, asset } from '../assets.mjs';
import { ASSETS, MUSIC_FILE, MUSIC_GRID, FILM3_DIR } from '../paths.mjs';
import { ASSETS as V1_ASSETS } from '../../film/paths.mjs';
import { PRESET_SIZES } from '../stage/lib/type.js';
import { PORTRAIT } from '../stage/lib/layout.js';

const FLAGS = { cut: '<hero|reels> one cut only (default both)', 'skip-stage': 'checks 1-4 only (no browser)', step: 'text sampling step in s (0.2)', help: 'this text' };
const args = {};
for (const a of process.argv.slice(2)) {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
  if (!m || !(m[1] in FLAGS)) {
    console.error(`doctor: unknown argument ${a} (--help)`);
    process.exit(2);
  }
  args[m[1]] = m[2] ?? true;
}
if (args.help) {
  console.log('npm run film3:doctor [-- flags]\n' + Object.entries(FLAGS).map(([k, v]) => `  --${k.padEnd(11)} ${v}`).join('\n'));
  process.exit(0);
}
const CUTS = args.cut ? [TL.CUTS[args.cut]] : Object.values(TL.CUTS);
if (CUTS.some((c) => !c)) {
  console.error(`doctor: unknown cut "${args.cut}" (${Object.keys(TL.CUTS).join(', ')})`);
  process.exit(2);
}

const found = { error: 0, warn: 0 };
const say = (level, msg) => {
  if (level !== 'ok') found[level]++;
  console.log(`  ${{ ok: 'ok   ', warn: 'WARN ', error: 'ERROR' }[level]} ${msg}`);
};
const head = (name) => console.log(`\n${name}`);
/** Where text may sit: the hero's title-safe area; the Reels' zone clear of Instagram's overlays. */
const safeOf = (CUT) => (CUT.id === 'hero'
  ? { x0: 96, x1: CUT.W - 96, y0: 72, y1: CUT.H - 72 }
  : { x0: PORTRAIT.safe.side, x1: PORTRAIT.safe.rightFrom, y0: PORTRAIT.safe.top, y1: CUT.H - PORTRAIT.safe.bottom });

// ---- 1. timeline -----------------------------------------------------------------------
function timeline(CUT) {
  head(`1. timeline (${CUT.id}: ${CUT.W}×${CUT.H}, ${CUT.FPS} fps)`);
  const FRAME = 1 / CUT.FPS;
  let n = 0;
  const bad = (m) => (n++, say('error', m));
  const off = (t) => Math.abs(CUT.snap(t) - t);
  let at = 0;
  CUT.SCENES.forEach((s, i) => {
    if (Math.abs(s.from - at) > 1e-6) bad(`scene ${s.id} starts at ${s.from} s, the previous ends at ${at} s`);
    if (s.to <= s.from) bad(`scene ${s.id} is empty`);
    if (i > 0 && off(s.from) > FRAME + 1e-6) bad(`cut into ${s.id} at ${s.from.toFixed(3)} s is ${(off(s.from) * 1000).toFixed(0)} ms off the pulse grid`);
    const half = CUT.halfIn(s);
    if (i > 0 && (half > (s.to - s.from) / 2 || half > (CUT.SCENES[i - 1].to - CUT.SCENES[i - 1].from) / 2)) bad(`the transition into ${s.id} is longer than a neighbour can hold`);
    if (!['cut', 'match', 'push', 'iris', 'axis'].includes(s.in?.type ?? 'cut')) bad(`scene ${s.id}: unknown transition ${s.in.type}`);
    for (const c of s.cuts ?? []) {
      if (!(c > s.from && c < s.to)) bad(`scene ${s.id}: declared cut ${c} s is outside ${s.from.toFixed(3)}..${s.to.toFixed(3)}`);
      else if (off(c) > FRAME + 1e-6) bad(`scene ${s.id}: declared cut ${c.toFixed(3)} s is off the pulse grid`);
    }
    for (const u of s.ui ?? []) if (!(u > s.from - half && u < s.to)) bad(`scene ${s.id}: footage UI change ${u} s is outside the act`);
    for (const [a, b] of s.holds ?? []) if (!(a < b && a >= s.from - half && b <= s.to + 1e-6)) bad(`scene ${s.id}: hold ${a}..${b} is empty or outside the scene`);
    for (const [a, b] of s.alive ?? []) if (!(a < b && a >= s.from - half && b <= s.to + 1e-6)) bad(`scene ${s.id}: alive ${a}..${b} is empty or outside the scene`);
    for (const [a, b] of s.moves ?? []) if (!(a < b && a >= s.from - half && b <= s.to + 1e-6)) bad(`scene ${s.id}: move ${a}..${b} is empty or outside the scene`);
    at = s.to;
  });
  if (Math.abs(at - CUT.DURATION) > 1e-6) bad(`scenes end at ${at} s, DURATION is ${CUT.DURATION} s`);
  const ids = new Set();
  const scenes = new Set(CUT.SCENES.map((s) => s.id));
  CUT.CUES.forEach((c, i) => {
    if (ids.has(c.id)) bad(`cue id ${c.id} is used twice`);
    ids.add(c.id);
    if (!scenes.has(String(c.id).split('.')[0])) bad(`cue ${c.id}: not <scene>.<name> of the ${CUT.id} cut`);
    if (!(c.t >= 0 && c.t <= CUT.DURATION)) bad(`cue ${c.id} at ${c.t} s is outside 0..${CUT.DURATION}`);
    if (i && c.t < CUT.CUES[i - 1].t - 1e-6) bad(`cue ${c.id} comes before ${CUT.CUES[i - 1].id}`);
    if (c.grid !== false && off(c.t) > FRAME + 1e-6) say('warn', `cue ${c.id} at ${c.t.toFixed(3)} s is off the pulse grid`);
  });
  for (const s of CUT.SCENES) {
    if (!existsSync(resolve(FILM3_DIR, 'stage/scenes', `${s.module}.js`))) bad(`scene ${s.id}: stage/scenes/${s.module}.js does not exist`);
  }
  if (!n) {
    const drift = Math.abs(CUT.DURATION - CUT.length);
    say('ok', `${CUT.SCENES.length} scenes tile 0..${CUT.DURATION.toFixed(2)} s (nominal ${CUT.length} s, ${drift.toFixed(2)} s apart), cuts on the ${(TL.PULSE * 1000).toFixed(1)} ms pulse; ${CUT.CUES.length} cues sorted and unique; acts on bars ${CUT.SCENES.map((s) => `${s.id} ${s.bars[0]}`).join(', ')}, ends on bar ${CUT.END_BAR}`);
    if (drift > 1) say('warn', `the ${CUT.id} cut lasts ${CUT.DURATION.toFixed(2)} s, ${drift.toFixed(1)} s from its nominal ${CUT.length} s (the bars decide, see timeline.mjs)`);
  }
  const stubs = CUT.SCENES.filter((s) => s.module === 'stub').map((s) => s.id);
  if (stubs.length) say('warn', `${stubs.length} acts are stubs (scenes/stub.js: copy on cream, no footage or choreography yet): ${stubs.join(', ')}`);
}

// ---- 2. copy ---------------------------------------------------------------------------
function copy() {
  head('2. copy');
  let n = 0;
  const scenes = new Set(Object.values(TL.CUTS).flatMap((c) => c.SCENES.map((s) => s.id)));
  const axisActs = Object.values(TL.CUTS).flatMap((c) => c.SCENES).filter((s) => s.in?.type === 'axis').map((s) => s.id);
  for (const id of axisActs) if (!TL.COPY.chapters?.[id]) { n++; say('error', `COPY.chapters.${id} is missing (the axis chapter into ${id})`); }
  for (const [scene, entries] of Object.entries(TL.COPY)) {
    const chapters = scene === 'chapters';
    if (!chapters && !scenes.has(scene)) { n++; say('error', `COPY.${scene}: no such scene`); }
    for (const [key, pair] of Object.entries(entries)) {
      if (chapters && !axisActs.includes(key)) say('warn', `COPY.chapters.${key}: ${key} does not open with an axis chapter`);
      if (chapters && !pair.en && !pair.zh) continue; // an unlabelled chapter is allowed
      for (const lang of ['en', 'zh']) {
        if (typeof pair[lang] !== 'string' || !pair[lang].trim()) {
          n++;
          say('error', `COPY.${scene}.${key}.${lang} is missing`);
          continue;
        }
        for (const line of pair[lang].split('\n')) {
          if (/[,.，。;；]\s*$/u.test(line)) { n++; say('error', `COPY.${scene}.${key}.${lang}: "${line}" ends in punctuation`); }
          if (line !== line.trim()) { n++; say('error', `COPY.${scene}.${key}.${lang}: "${line}" has outer spaces`); }
          // The user's rule (u-67h2): no web address, no "link in bio" on screen. Version numbers (1.0) are fine.
          if (/https?:|www\.|\.(com|net|org|io|hk)\b|link in bio|連結在簡介|簡介連結/iu.test(line)) { n++; say('error', `COPY.${scene}.${key}.${lang}: "${line}" shows a web address or "link in bio"`); }
        }
      }
    }
  }
  // Every key a scene shows must exist (scenes read ctx.copy[key] from their act's params).
  for (const CUT of Object.values(TL.CUTS)) {
    for (const s of CUT.SCENES) {
      for (const k of s.params?.keys ?? []) if (!TL.COPY[s.copy ?? s.id]?.[k]) { n++; say('error', `${CUT.id}/${s.id}: params.keys names COPY.${s.copy ?? s.id}.${k}, which does not exist`); }
    }
  }
  const count = Object.values(TL.COPY).reduce((s, e) => s + Object.keys(e).length, 0);
  if (!n) say('ok', `${count} en+zh pairs, no line ends in punctuation, no web address`);
}

// ---- 3. assets -------------------------------------------------------------------------
const clipMeta = {};
function assets() {
  head('3. assets');
  let missing = 0;
  for (const id of Object.keys(REGISTRY)) {
    const a = asset(id);
    const store = a.store === 'v1' ? V1_ASSETS : ASSETS;
    const file = resolve(store, a.kind === 'clip' ? `${a.path}.json` : a.path);
    if (!existsSync(file)) {
      missing++;
      say('error', `${id}: missing ${file}${a.capture ? ` (${a.capture})` : ''}`);
      continue;
    }
    if (a.kind !== 'clip') continue;
    const meta = JSON.parse(readFileSync(file, 'utf8'));
    const dir = resolve(store, a.path);
    const frames = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.jpg')).length : 0;
    const want = meta.frames ?? Math.round(meta.duration * meta.fps);
    if (frames < want) { missing++; say('error', `${id}: ${frames} of ${want} frames in ${dir}`); }
    clipMeta[id] = { duration: meta.duration ?? meta.frames / meta.fps, fps: meta.fps ?? 60 };
    // The moments in assets.mjs name this take's frames: a re-captured take must keep them true.
    const M = a.moments;
    if (M && meta.marks?.releaseAt != null && Math.abs(M.reply - meta.marks.releaseAt / meta.fps) > 1 / meta.fps) {
      missing++;
      say('error', `${id}: assets.mjs says the reply lands at ${M.reply.toFixed(3)} s, the take's marks say frame ${meta.marks.releaseAt}`);
    }
    if (M && Math.abs(M.end - clipMeta[id].duration) > 1.5 / meta.fps) say('warn', `${id}: assets.mjs moments.end ${M.end.toFixed(3)} s, the clip lasts ${clipMeta[id].duration.toFixed(3)} s`);
  }
  if (!missing) say('ok', `${Object.keys(REGISTRY).length} registry assets present (store ${ASSETS})`);
  const standIn = Object.keys(REGISTRY).filter((id) => asset(id).standIn);
  if (standIn.length) say('warn', `${standIn.length} stand-in takes (made-up content, a stand-in AI, no credit spent): ${standIn.join(', ')}. render.mjs refuses a FINAL video until stage 3 replaces them (k-0827, k-0859)`);
  if (TL.MUSIC.placeholder) say('warn', `the music is a placeholder (${TL.MUSIC.title}): the grid, offsets and lift bar in music.mjs are stand-ins until the track is picked`);
  if (!existsSync(MUSIC_GRID)) say(TL.MUSIC.placeholder ? 'warn' : 'error', `the verified grid ${MUSIC_GRID} is missing`);
  else {
    const g = JSON.parse(readFileSync(MUSIC_GRID, 'utf8'));
    if (Math.abs(g.beat_s - TL.GRID.beat) > 1e-9 || Math.abs(g.first_downbeat_s - TL.GRID.firstDownbeat) > 1e-9) {
      say('error', `beatgrid.${TL.MUSIC.slug}.json is out of date with ${MUSIC_GRID}: node scripts/film3/tools/beatgrid.mjs`);
    } else say('ok', `beat grid current (${TL.MUSIC.grid})`);
  }
}

// ---- 4. audio --------------------------------------------------------------------------
function audio() {
  head('4. audio');
  if (!existsSync(MUSIC_FILE)) return say(TL.MUSIC.placeholder ? 'warn' : 'error', `music master missing: ${MUSIC_FILE}${TL.MUSIC.placeholder ? ' (placeholder: renders are silent)' : ''}`);
  const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=sample_rate', '-of', 'json', MUSIC_FILE], { encoding: 'utf8' });
  const j = JSON.parse(probe);
  const dur = Number(j.format.duration);
  const sr = Number(j.streams?.[0]?.sample_rate);
  for (const CUT of CUTS) {
    const need = CUT.DURATION + CUT.offset;
    if (dur + 1e-3 < need) say('error', `${TL.MUSIC.audio} lasts ${dur.toFixed(2)} s; the ${CUT.id} cut needs ${need.toFixed(2)} s`);
    else say('ok', `${TL.MUSIC.audio}: ${dur.toFixed(2)} s at ${sr} Hz covers the ${CUT.id} cut's ${CUT.DURATION.toFixed(2)} s from ${CUT.offset} s`);
  }
  if (sr !== 48000) say('warn', `${TL.MUSIC.audio} is ${sr} Hz, the film is mastered at 48 kHz`);
}

// ---- 5. stage --------------------------------------------------------------------------
async function stage(CUT) {
  const { serve } = await import('./serve.mjs');
  const { launch, openStage } = await import('../../film/tools/chrome.mjs');
  const server = await serve();
  const browser = await launch();
  try {
    const { context, page, logs } = await openStage(browser, server.url, { w: Math.round(CUT.W / 3), h: Math.round(CUT.H / 3), fps: 30, shutter: 1, extra: `&cut=${CUT.id}` });
    head(`5a. clip windows (${CUT.id})`);
    const placements = await page.evaluate(() => window.film.placements());
    let bad = 0;
    for (const p of placements) {
      const meta = clipMeta[p.clip];
      if (!meta) continue;
      const end = p.from + p.rate * Math.max(0, p.dur);
      if (p.from < -1 / meta.fps || end > meta.duration + 1 / meta.fps) {
        bad++;
        say('error', `${p.scene}: clip ${p.clip} plays ${p.from.toFixed(2)}..${end.toFixed(2)} s; it has 0..${meta.duration.toFixed(2)} s`);
      }
    }
    if (!bad) say('ok', `${placements.length} clip placements inside their clips`);
    const noClip = await page.evaluate(() => window.film.missing());
    if (noClip.length) say('warn', `${CUT.id}: clips missing from the store draw as labelled panels: ${noClip.join(', ')}`);
    await textFit(page, CUT);
    await shotBudget(page, CUT);
    const errs = [...new Set(logs)];
    if (errs.length) say('error', `page messages:\n        ${errs.slice(0, 10).join('\n        ')}`);
    if (server.missing.size) say('error', `the stage asked for missing files: ${[...server.missing].join(', ')}`);
    await context.close();
  } finally {
    await browser.close();
    await server.close();
  }
}

async function textFit(page, CUT) {
  const SAFE = safeOf(CUT);
  head(`5b. text fit (${CUT.id}: x ${SAFE.x0}..${SAFE.x1}, y ${SAFE.y0}..${SAFE.y1})`);
  const step = Number(args.step ?? 0.2);
  const blocks = new Map();
  for (let t = 0; t < CUT.DURATION; t += step) {
    const at = Math.round(t * 1000) / 1000;
    await page.evaluate((x) => window.film.seek(x), at);
    for (const b of await page.evaluate(() => window.film.text())) {
      const key = `${b.scene}|${b.en}|${b.zh}|${b.maxWidth}`;
      const rec = blocks.get(key) ?? blocks.set(key, { ...b, shown: [] }).get(key);
      if (b.revealed) rec.shown.push({ t: at, ...b });
    }
  }
  let bad = 0;
  const q = (b) => JSON.stringify((b.en || b.zh).replace(/\n/g, ' / '));
  for (const b of blocks.values()) {
    if (!b.fits) {
      bad++;
      say('error', `${b.scene}: ${q(b)} overflows ${Math.round(b.maxWidth)} px × ${b.maxLines} lines even at 80%`);
      continue;
    }
    if (!b.shown.length) continue;
    const s = b.shown[Math.floor(b.shown.length / 2)];
    const { l, t, r, b: bottom } = s.box;
    const out = [];
    if (Math.max(...s.widths) > b.maxWidth + 1) out.push(`${Math.round(Math.max(...s.widths))} px wide in a ${Math.round(b.maxWidth)} px box`);
    if (l < SAFE.x0 - 1 || r > SAFE.x1 + 1) out.push(`x ${Math.round(l)}..${Math.round(r)} outside the safe area`);
    if (t < SAFE.y0 - 1 || bottom > SAFE.y1 + 1) out.push(`y ${Math.round(t)}..${Math.round(bottom)} outside the safe area`);
    const cardEnd = PORTRAIT.card.y + PORTRAIT.card.h;
    if (CUT.id === 'reels' && b.preset === 'caption' && t < cardEnd) out.push(`the caption starts at y ${Math.round(t)}, over the card (which ends at y ${cardEnd})`);
    if (out.length) { bad++; say('error', `${b.scene}: ${q(b)} at ${s.t} s: ${out.join('; ')}`); }
  }
  const hidden = [...blocks.values()].filter((b) => !b.shown.length).map((b) => `${b.scene}: ${q(b)}`);
  const shrunk = [...blocks.values()].filter((b) => b.fits && b.scale < 1 - 1e-6);
  if (!bad) say('ok', `${blocks.size - hidden.length} text blocks inside their boxes and the safe area${shrunk.length ? `; ${shrunk.length} shrunk to fit` : ''}`);
  if (shrunk.length) console.log(`        shrunk: ${shrunk.map((b) => `${q(b)} ${Math.round(b.scale * 100)}%`).join(', ')}`);
  if (hidden.length) say('warn', `never fully revealed (fit only): ${hidden.join(', ')}`);
  typeRules([...blocks.values()], step);
}

// 5c. Type rules on what the stage drew: no RENDERED line (after wrapping) ends in , . ， 。 ; ；;
// a serif headline or statement (≥ 56 px) uses a preset size (lib/type.js); a headline stays
// fully visible ≥ 2.0 s in one run (a Reels caption ≥ 1.8 s: FILM.md §8).
function typeRules(blocks, step) {
  head('5c. type rules (rendered lines, presets, hold)');
  let n = 0;
  const q = (b) => JSON.stringify((b.en || b.zh).replace(/\n/g, ' / '));
  for (const b of blocks) {
    for (const line of b.rendered ?? []) {
      if (/[,.，。;；]\s*$/u.test(line)) { n++; say('error', `${b.scene}: ${q(b)} renders a line ending in punctuation: "${line}"`); }
    }
  }
  const heads = blocks.filter((b) => b.face !== 'sans' && b.size >= 56);
  for (const b of heads) {
    if (!PRESET_SIZES.includes(b.size)) say('warn', `${b.scene}: ${q(b)} is ${b.size} px, not a preset (HEADLINE ${PRESET_SIZES[0]} / STATEMENT ${PRESET_SIZES[1]} / CAPTION ${PRESET_SIZES[4]})`);
  }
  // The hold is the viewer's reading time, so it is measured across a cut: the same words handed from one act to
  // the next (up in full on both sides of the bar line, e.g. hero ask → breath) are one run. Different words,
  // or the same words after a gap, are separate runs.
  const lines = new Map();
  for (const b of heads) {
    if (!b.shown.length) continue;
    const key = `${b.en}|${b.zh}|${b.preset}|${b.size}`;
    const g = lines.get(key) ?? lines.set(key, { b, scenes: [], shown: [] }).get(key);
    g.scenes.push(b.scene);
    g.shown.push(...b.shown);
  }
  for (const g of lines.values()) {
    const ts = g.shown.map((s) => s.t).sort((a, c) => a - c);
    let best = 0, start = ts[0], prev = start;
    for (const x of ts.slice(1)) {
      if (x - prev > step * 1.5) { best = Math.max(best, prev - start + step); start = x; }
      prev = x;
    }
    best = Math.max(best, prev - start + step);
    const need = g.b.preset === 'caption' ? 1.8 : 2.0;
    if (best < need - 1e-6) say('warn', `${[...new Set(g.scenes)].join(' + ')}: ${q(g.b)} is fully visible for ${best.toFixed(1)} s in one run (≥ ${need.toFixed(1)} s)`);
  }
  if (!n) say('ok', `${blocks.reduce((s, b) => s + (b.rendered?.length ?? 0), 0)} rendered lines, none ends in punctuation; ${heads.length} headlines, statements and captions checked`);
}

// 5d. Shot budget (lib/camera.js shots; the hero only): every cut changes size; ≤ 35 % of the film in
// demo-card frames (MEDIUM), ≥ 25 % in CLOSE. The Reels card camera is keyframes (lib/cardcam.js).
async function shotBudget(page, CUT) {
  head(`5d. shot budget (${CUT.id}; lib/camera.js)`);
  if (CUT.id !== 'hero') return say('ok', 'the Reels card camera is keyframes (lib/cardcam.js): no shot budget');
  const { shots, problems } = await page.evaluate(() => window.film.shots());
  for (const p of problems) say('warn', p);
  if (!shots.length) return say('warn', 'no camera shots declared yet (lib/camera.js): the budget is not measured');
  const time = { wide: 0, medium: 0, close: 0 };
  for (const s of shots) {
    const cls = (z) => (z === 'narrow' ? 'medium' : z);
    const m = Math.min(Math.max(s.moveAt, s.from), s.to);
    time[cls(s.size)] += m - s.from;
    time[cls(s.to_size)] += s.to - m;
  }
  const pc = (x) => (100 * x) / CUT.DURATION;
  const msg = `CLOSE ${pc(time.close).toFixed(0)} %, MEDIUM ${pc(time.medium).toFixed(0)} %, WIDE ${pc(time.wide).toFixed(0)} % of ${CUT.DURATION.toFixed(1)} s (${shots.length} shots)`;
  say(pc(time.medium) > 35 || pc(time.close) < 25 ? 'warn' : 'ok', `${msg}; budget MEDIUM ≤ 35 %, CLOSE ≥ 25 % (only the acts built so far have shots)`);
}

const t0 = Date.now();
console.log(`film 3 doctor (${FILM3_DIR}); cuts: ${CUTS.map((c) => c.id).join(', ')}`);
for (const CUT of CUTS) timeline(CUT);
copy();
assets();
audio();
if (!args['skip-stage']) for (const CUT of CUTS) await stage(CUT);
console.log(`\ndoctor: ${found.error} errors, ${found.warn} warnings (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
process.exit(found.error ? 1 : 0);
