#!/usr/bin/env node
// The film's health check, both cuts unless --cut picks one. It reads the plan (timeline.mjs), the footage list and the sound, then opens
// the stage and looks at every act 15 times a second. Exit 1 on an ERROR; a WARN is something to look at.
//   1 timeline  acts tile the film and start on whole or half bars; words, presses and beats lie inside their act; the length is what
//               the brief asked for; no act is still a placeholder
//   2 copy      both languages; no end punctuation, web address, model or company name; Hong Kong Traditional Chinese; nothing unused
//   3 stills    every picture in stage/stills.js is in the store at its size; what a scene uses is listed there; what nobody uses
//   4 sound     the music covers the cut; the beat grid is the track's own; the cut's mix is as long as the cut
//   5 words     each statement stands still and whole for its reading time; never two at once (the end card's lines stay together);
//               inside the safe area; big enough on a phone; what has to be read in a picture is clear of the app's overlays
//   6 the point never jumps, and is handed from act to act at the same place
//   7 the page  no script error, no missing file
//
//   node scripts/film4/tools/doctor.mjs [--cut=hero|reels] [--act=<id>] [--skip-stage] [--json=<file>]
// The stage part needs Chrome: run it through nice (it is a heavy job on a shared server).
import { execFileSync } from 'node:child_process';
import { existsSync, openSync, readFileSync, readSync, closeSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as TL from '../timeline.mjs';
import { ASSETS as REGISTRY } from '../assets.mjs';
import { ASSETS, FILM_DIR, MUSIC_FILE, MUSIC_GRID } from '../paths.mjs';
import { STILLS } from '../stage/stills.js';
import { launch, openStage, parseFlags } from './common.mjs';
import * as R from './rules.mjs';

const { o: args } = parseFlags('node scripts/film4/tools/doctor.mjs', 'the film\'s health check: plan, copy, stills, sound, words on screen, the point', {
  cut: '<hero|reels> one cut only (default both)', act: '<id> only this act on the stage', 'skip-stage': 'no browser: checks 1 to 4 only', pages: '<n> pages at work at once (default 2)', json: '<file> everything it found, as JSON',
}, undefined, { positional: 0 });
const CUTS = args.cut ? [TL.CUTS[args.cut]] : Object.values(TL.CUTS);
if (CUTS.some((c) => !c)) {
  console.error(`doctor: unknown cut "${args.cut}" (${Object.keys(TL.CUTS).join(', ')})`);
  process.exit(2);
}

const found = { error: [], warn: [] };
const say = (level, msg) => {
  if (level === 'error' || level === 'warn') found[level].push(msg);
  console.log(`  ${{ ok: 'ok   ', info: '     ', warn: 'WARN ', error: 'ERROR' }[level]} ${msg}`);
};
const head = (name) => console.log(`\n${name}`);
const s2 = (x) => `${x.toFixed(2)} s`;
const quote = (b) => `“${(b.en || b.zh).replace(/\n/g, ' / ')}”`;

// ---- 1. timeline -------------------------------------------------------------------------------------------------------------------
/** What the brief asked for, seconds. */
const LENGTH = { hero: [60, 90], reels: [30, 60] };
const isStub = (module) => R.isPlaceholder(readFileSync(resolve(FILM_DIR, 'stage/scenes', `${module}.js`), 'utf8'));
function timeline(CUT) {
  head(`1. timeline (${CUT.id}: ${CUT.W}×${CUT.H}, ${CUT.FPS} fps)`);
  let n = 0;
  const bad = (m) => { n++; say('error', m); };
  const S = CUT.SCENES;
  if (CUT.FPS !== 60) bad(`${CUT.FPS} fps, the film is 60`);
  if (Math.abs(S[0].from) > 1e-6) bad(`the first act starts at ${s2(S[0].from)}`);
  S.forEach((s, i) => {
    if (i && Math.abs(s.from - S[i - 1].to) > 1e-6) bad(`${s.id} starts at ${s2(s.from)}, ${S[i - 1].id} ends at ${s2(S[i - 1].to)}`);
    if (!(s.to > s.from)) bad(`${s.id} is empty`);
    if (!Number.isInteger(s.bars[0] * 2)) bad(`${s.id} starts on bar ${s.bars[0]}: whole or half bars only`);
    if (Math.abs(CUT.bar(s.bars[0]) - s.from) > 1e-3) bad(`${s.id} starts at ${s2(s.from)}, bar ${s.bars[0]} of the music is at ${s2(CUT.bar(s.bars[0]))}`);
    const last = s.pulses, early = i === 0 || s.lift;
    for (const w of s.words) {
      if (!TL.COPY[w.key]) { bad(`${s.id}: no COPY for "${w.key}"`); continue; }
      if (w.in < 0 && !early) bad(`${s.id}: "${w.key}" starts at pulse ${w.in}, in an act that doesn't show it`);
      if (w.in >= last || (w.out != null && (w.out > last || w.out <= w.in))) bad(`${s.id}: "${w.key}" runs ${w.in}..${w.out}, the act has ${last} pulses`);
      const most = ((w.out ?? last) - Math.max(0, w.in)) * TL.PULSE, need = R.readingTime(TL.COPY[w.key]);
      if (most < need) bad(`${s.id}: "${w.key}" is up for ${s2(most)} at most, it takes ${s2(need)} to read`);
    }
    s.words.forEach((w, k) => { const next = s.words[k + 1]; if (next && w.out != null && next.in < w.out - 1e-9) bad(`${s.id}: "${next.key}" comes (pulse ${next.in}) before "${w.key}" has gone (${w.out})`); });
    for (const p of s.presses) if (!(p >= 0 && p < last)) bad(`${s.id}: a press at pulse ${p}, the act has ${last}`);
    for (const [k, p] of Object.entries(s.beats ?? {})) if (!(p >= 0 && p <= last)) bad(`${s.id}: the beat "${k}" at pulse ${p}, the act has ${last}`);
    for (const [a, b] of s.still ?? []) if (!(a < b && a >= 0 && b <= last)) bad(`${s.id}: the still range ${a}..${b} is outside the act`);
    const file = resolve(FILM_DIR, 'stage/scenes', `${s.module}.js`);
    if (!existsSync(file)) bad(`${s.id}: stage/scenes/${s.module}.js does not exist`);
    else if (isStub(s.module)) bad(`${s.id} is still a placeholder (stage/scenes/${s.module}.js only shows its words)`);
  });
  if (Math.abs(S.at(-1).to - CUT.DURATION) > 1e-6) bad(`the last act ends at ${s2(S.at(-1).to)}, the film at ${s2(CUT.DURATION)}`);
  const ids = new Set();
  CUT.CUES.forEach((c, i) => {
    if (ids.has(c.id)) bad(`the cue ${c.id} is there twice`);
    ids.add(c.id);
    if (!(c.t >= 0 && c.t <= CUT.DURATION)) bad(`the cue ${c.id} is at ${s2(c.t)}, outside the film`);
    if (i && c.t < CUT.CUES[i - 1].t - 1e-6) bad(`the cue ${c.id} comes before ${CUT.CUES[i - 1].id}`);
  });
  const [lo, hi] = LENGTH[CUT.id];
  if (CUT.DURATION < lo || CUT.DURATION > hi) bad(`${s2(CUT.DURATION)} long, the brief asks for ${lo} to ${hi} s`);
  if (Math.abs(CUT.DURATION - CUT.length) > 0.1) bad(`${s2(CUT.DURATION)} long, timeline.mjs says ${CUT.length} s`);
  if (!n) say('ok', `${S.length} acts tile ${s2(CUT.DURATION)} on bars ${S.map((s) => s.bars[0]).join(', ')} to ${CUT.END_BAR}; ${CUT.CUES.length} cues in order; every statement has room for its reading time`);
}

// ---- 2. copy -----------------------------------------------------------------------------------------------------------------------
function copy() {
  head('2. copy');
  let n = 0;
  const bad = (m) => { n++; say('error', m); };
  const used = new Set(Object.values(TL.CUTS).flatMap((c) => c.SCENES.flatMap((s) => s.words.map((w) => w.key))));
  for (const [key, pair] of Object.entries(TL.COPY)) {
    if (!used.has(key)) bad(`"${key}" is in no act`);
    for (const lang of ['en', 'zh']) {
      const text = pair[lang];
      if (typeof text !== 'string' || !text.trim()) { bad(`"${key}" has no ${lang}`); continue; }
      for (const line of text.split('\n')) for (const why of R.copyProblems(line)) bad(`"${key}" ${lang} “${line}” ${why}`);
    }
    if (!/\p{Script=Han}/u.test(pair.zh ?? '')) bad(`"${key}" zh “${pair.zh}” is not Chinese`);
    if (/\p{Script=Han}/u.test(pair.en ?? '')) bad(`"${key}" en “${pair.en}” has Chinese in it`);
  }
  if (!n) say('ok', `${Object.keys(TL.COPY).length} statements in English and Chinese, all used`);
}

// ---- 3. stills ---------------------------------------------------------------------------------------------------------------------
/** A PNG's size from its header. */
function pngSize(file) {
  const fd = openSync(file, 'r'), b = Buffer.alloc(24);
  try { readSync(fd, b, 0, 24, 0); } finally { closeSync(fd); }
  return b.toString('latin1', 1, 4) === 'PNG' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null;
}
function stills() {
  head('3. stills');
  let n = 0;
  for (const id of Object.keys(REGISTRY)) {
    const file = resolve(ASSETS, REGISTRY[id].path), s = STILLS[id];
    if (!existsSync(file) || !statSync(file).size) { n++; say('error', `${id}: ${file} is missing`); continue; }
    const size = pngSize(file);
    if (!size) { n++; say('error', `${id}: ${file} is not a PNG`); continue; }
    if (Math.abs(size[0] - s.w * s.dpr) > 2 || Math.abs(size[1] - s.h * s.dpr) > 2) { n++; say('error', `${id}: the picture is ${size.join('×')}, stage/stills.js says ${Math.round(s.w * s.dpr)}×${Math.round(s.h * s.dpr)}: it was taken again without register.mjs`); }
  }
  if (!n) say('ok', `${Object.keys(REGISTRY).length} stills in the store, each as big as its list says`);
  const store = resolve(ASSETS, 'stills');
  const extra = existsSync(store) ? readdirSync(store).filter((f) => f.endsWith('.png') && !REGISTRY[f.slice(0, -4)]) : [];
  if (extra.length) say('info', `in the store but not in the list: ${extra.join(', ')}`);
}

// ---- 4. sound ----------------------------------------------------------------------------------------------------------------------
const secondsOf = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }));
async function sound() {
  head('4. sound');
  if (!existsSync(MUSIC_GRID)) say('error', `the track's beat grid is missing: ${MUSIC_GRID}`);
  else {
    const g = JSON.parse(readFileSync(MUSIC_GRID, 'utf8'));
    if (Math.abs(g.beat_s - TL.GRID.beat) > 1e-9 || Math.abs(g.first_downbeat_s - TL.GRID.firstDownbeat) > 1e-9) say('error', `beatgrid.${TL.MUSIC.slug}.json is not the track's grid any more: node scripts/film4/tools/beatgrid.mjs`);
    else say('ok', `the beat grid is ${TL.MUSIC.title}'s own`);
  }
  if (!existsSync(MUSIC_FILE)) return say('error', `the music is missing: ${MUSIC_FILE}`);
  const { outputs } = await import('../audio/cli.mjs');
  const track = secondsOf(MUSIC_FILE), planAt = statSync(resolve(FILM_DIR, 'timeline.mjs')).mtimeMs;
  for (const CUT of CUTS) {
    if (track < CUT.offset + CUT.DURATION) say('error', `${CUT.id}: the track ends at ${s2(track)}, the cut needs it to ${s2(CUT.offset + CUT.DURATION)}`);
    const mix = outputs(CUT.id).mix;
    if (!existsSync(mix)) { say('warn', `${CUT.id}: no mix yet (${mix}): node scripts/film4/audio/sfx.mjs, then audio/mix.mjs`); continue; }
    const d = secondsOf(mix);
    if (Math.abs(d - CUT.DURATION) > 0.002) say('error', `${CUT.id}: the mix lasts ${d.toFixed(3)} s, the cut ${CUT.DURATION.toFixed(3)} s: build it again`);
    else if (statSync(mix).mtimeMs < planAt) say('warn', `${CUT.id}: the mix is older than timeline.mjs: build it again if a cue moved`);
    else say('ok', `${CUT.id}: the mix is as long as the cut (${s2(d)})`);
  }
}

// ---- 5 to 7. the stage -------------------------------------------------------------------------------------------------------------
/**
 * What the viewer has in front of them now. Runs in the page. In the cut's own px:
 *   words  every statement: is any of it visible, does it stand whole, its box and its lines' sizes
 *   reads  every real picture marked as to be read: its box, its scale, and the letters and buttons the capture measured in it
 *   tags   the small ink labels; pictures: the stills this act holds
 */
function look(STILLS) {
  const root = document.getElementById('film'), R0 = root.getBoundingClientRect(), K = R0.width / root.offsetWidth;
  const vis = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const box = (r) => ({ l: (r.left - R0.left) / K, t: (r.top - R0.top) / K, r: (r.right - R0.left) / K, b: (r.bottom - R0.top) / K });
  const joined = (rs) => box(rs.reduce((u, r) => ({ left: Math.min(u.left, r.left), top: Math.min(u.top, r.top), right: Math.max(u.right, r.right), bottom: Math.max(u.bottom, r.bottom) })));
  const words = [];
  for (const el of root.querySelectorAll('.tx')) {
    if (!el.fit) continue;
    const bits = [...el.querySelectorAll('.i > span')], on = vis(el) && bits.some((b) => getComputedStyle(b).visibility !== 'hidden');
    const lines = [...el.querySelectorAll('.ln')].map((ln) => ({ zh: ln.classList.contains('zh'), px: parseFloat(getComputedStyle(ln).fontSize), w: ln.querySelector('.i').offsetWidth }));
    words.push({ en: el.fit.en, zh: el.fit.zh, fits: el.fit.fits, maxWidth: el.fit.maxWidth, rendered: el.fit.rendered, on, whole: on && el.dataset.revealed === '1', lines, box: joined([...el.querySelectorAll('.i')].map((x) => x.getBoundingClientRect())) });
  }
  const NOT_TEXT = /^(paper|view|box|block|table|aside|steps|plan|sheet|ghost|card|list|tabs|cells|bubble|rows)$/;
  const reads = [];
  for (const el of root.querySelectorAll('[data-read]')) {
    if (!vis(el)) continue;
    const b = el.getBoundingClientRect(), k = b.width / K / el.offsetWidth, parts = [];
    const mask = el.firstElementChild, cut = /inset\(([\d.-]+)px ([\d.-]+)px ([\d.-]+)px ([\d.-]+)px/.exec(mask?.style.clipPath ?? '');
    const [ct, cr, cb, cl] = cut ? cut.slice(1).map(Number) : [0, 0, 0, 0];
    for (const img of el.querySelectorAll('img')) {
      const id = decodeURIComponent(img.src.split('/').at(-1)).replace(/\.png$/, ''), s = STILLS[id];
      if (!s) continue;
      const vx = s.x - parseFloat(img.style.left), vy = s.y - parseFloat(img.style.top); // the source point at the picture's corner
      for (const [name, r] of Object.entries(s.rects)) {
        if (NOT_TEXT.test(name)) continue;
        for (const q of Array.isArray(r) ? r : [r]) {
          const x = q.x - vx, y = q.y - vy;
          if (!(q.w > 0) || x + q.w < cl + 1 || y + q.h < ct + 1 || x > el.offsetWidth - cr - 1 || y > el.offsetHeight - cb - 1) continue; // outside the shown part
          const l = (b.left - R0.left) / K + x * k, t = (b.top - R0.top) / K + y * k;
          parts.push({ name, l, t, r: l + q.w * k, b: t + q.h * k, px: name === 'lines' ? (q.h / 1.2) * k : null });
        }
      }
    }
    reads.push({ what: el.dataset.read, box: box(b), k, parts });
  }
  const tags = [...root.querySelectorAll('.tag')].filter(vis).map((el) => ({ text: el.textContent, px: parseFloat(getComputedStyle(el).fontSize) }));
  const pictures = [...root.querySelectorAll('img')].map((i) => decodeURIComponent(i.src.split('/').at(-1)).replace(/\.png$/, ''));
  return { words, reads, tags, pictures: [...new Set(pictures)] };
}

const STEP = 4; // frames between two looks (60 fps: 15 a second); the ends of a statement and fast moves are then looked at frame by frame
/** Looks through one act: { looks: [{ f, words, reads, tags, point }], fine: Map(frame → point), error }. */
async function watch(page, CUT, s, i) {
  const first = Math.ceil(s.from * CUT.FPS - 1e-6), next = CUT.SCENES[i + 1], end = (next ? Math.ceil(next.from * CUT.FPS - 1e-6) : Math.round(CUT.DURATION * CUT.FPS)) - 1;
  const at = async (f, what = 'all') => page.evaluate(async ([t, w]) => {
    await window.film.seek(t);
    const point = await window.film.point();
    return w === 'point' ? { point } : { point, ...window.__look(window.__stills) };
  }, [f / CUT.FPS, what]);
  const frames = [...new Set([...Array.from({ length: Math.floor((end - first) / STEP) + 1 }, (_, k) => first + k * STEP), end - 1, end])].sort((a, b) => a - b);
  const looks = [], fine = new Map(), pictures = new Set();
  for (const f of frames) {
    const l = await at(f);
    l.pictures.forEach((p) => pictures.add(p));
    looks.push({ f, ...l });
    fine.set(f, l.point);
  }
  // A fast move is followed frame by frame: only that shows whether it runs or jumps.
  for (let k = 1; k < looks.length; k++) {
    const a = looks[k - 1], b = looks[k], d = R.moved(a.point, b.point), pop = R.seen(a.point) !== R.seen(b.point);
    if ((d != null && d > R.POINT.fast) || pop) for (let f = a.f + 1; f < b.f; f++) if (!fine.has(f)) fine.set(f, (await at(f, 'point')).point);
  }
  // The exact first and last frame of each statement's longest stand.
  const stands = [];
  const key = (w) => `${w.en}|${w.zh}`;
  for (const id of new Set(looks.flatMap((l) => l.words.map(key)))) {
    const whole = looks.map((l) => Boolean(l.words.find((w) => key(w) === id)?.whole));
    const best = R.runs(whole).sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]))[0];
    const w = looks[best ? Math.floor((best[0] + best[1]) / 2) : 0].words.find((x) => key(x) === id);
    if (!best) { stands.push({ ...w, a: null }); continue; }
    let a = looks[best[0]].f, b = looks[best[1]].f;
    const isWhole = async (f) => Boolean((await at(f)).words.find((x) => key(x) === id)?.whole);
    while (a > first && a - 1 > (looks[best[0] - 1]?.f ?? first - 1) && await isWhole(a - 1)) a--;
    while (b < end && b + 1 < (looks[best[1] + 1]?.f ?? end + 1) && await isWhole(b + 1)) b++;
    stands.push({ ...w, a, b, mid: looks[Math.floor((best[0] + best[1]) / 2)].f });
  }
  return { first, end, looks, fine, stands, pictures: [...pictures] };
}

async function stage() {
  const { serve } = await import('./serve.mjs');
  const server = await serve(), browser = await launch();
  const jobs = CUTS.flatMap((CUT) => CUT.SCENES.map((s, i) => ({ CUT, s, i })).filter((j) => !args.act || j.s.id === args.act)), logs = new Set();
  try {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(jobs.length, Number(args.pages ?? 2)) }, async () => {
      let tab = null, cut = null;
      while (next < jobs.length) {
        const j = jobs[next++];
        try {
          if (!tab || cut !== j.CUT.id) {
            await tab?.context.close();
            tab = await openStage(browser, server.url, { cut: j.CUT.id, w: j.CUT.W / 4, h: j.CUT.H / 4 });
            cut = j.CUT.id;
            await tab.page.evaluate(([src, st]) => { window.__look = new Function(`return (${src})`)(); window.__stills = st; }, [look.toString(), STILLS]);
          }
          Object.assign(j, await watch(tab.page, j.CUT, j.s, j.i));
          tab.logs.splice(0).forEach((l) => logs.add(`${j.CUT.id}/${j.s.id}: ${l}`));
        } catch (e) {
          // a broken act must not hide the others: its page is thrown away
          j.error = String(e.message ?? e).replace(/^page\.evaluate: /, '').split('\n').slice(0, 2).join(' ');
          await tab?.context.close().catch(() => {});
          tab = null;
        }
      }
      await tab?.context.close();
    }));
  } finally {
    await browser.close();
    await server.close();
  }
  for (const CUT of CUTS) report(CUT, jobs.filter((j) => j.CUT === CUT));
  head('7. the page');
  const broken = jobs.filter((j) => j.error);
  for (const j of broken) say('error', `${j.CUT.id}/${j.s.id} could not be drawn: ${j.error}`);
  const extra = [...logs].filter((l) => !/favicon/.test(l));
  for (const l of extra.slice(0, 10)) say('error', `the page complains: ${l}`);
  if (server.missing.size) say('error', `files the stage asked for and did not get: ${[...server.missing].join(', ')}`);
  if (!broken.length && !extra.length && !server.missing.size) say('ok', `${jobs.length} acts drawn, nothing missing, no script error`);
  if (!broken.length && !args.cut && !args.act) {
    const used = new Set(jobs.flatMap((j) => j.pictures)), idle = Object.keys(STILLS).filter((id) => !used.has(id));
    say('info', `${used.size} of ${Object.keys(STILLS).length} stills are used${idle.length ? `; not used: ${idle.join(', ')}` : ''}`);
  }
  return jobs;
}

function report(CUT, jobs) {
  const done = jobs.filter((j) => !j.error), fps = CUT.FPS, p = (j, f) => `${j.s.id} p${((f / fps - j.s.from) / TL.PULSE).toFixed(1)}`;
  // ---- words
  head(`5. words on screen (${CUT.id})`);
  let n = 0;
  const bad = (m) => { n++; say('error', m); };
  let smallest = null;
  for (const j of done) {
    for (const w of j.stands) {
      const need = R.readingTime(w), have = w.a == null ? 0 : (w.b - w.a + 1) / fps;
      if (have < need - 1e-6) bad(`${j.s.id}: ${quote(w)} stands whole for ${s2(have)}, it takes ${s2(need)} to read (${R.wordCount(w).toFixed(1)} words)`);
      if (!w.fits || w.lines.some((l) => l.w > w.maxWidth + 1)) bad(`${j.s.id}: ${quote(w)} does not fit its ${Math.round(w.maxWidth)} px`);
      for (const line of w.rendered) if (/[,.，。;；]\s*$/u.test(line)) bad(`${j.s.id}: ${quote(w)} breaks after punctuation: “${line}”`);
      if (w.a == null) continue;
      const here = j.looks.find((l) => l.f === w.mid).words.find((x) => x.en === w.en && x.zh === w.zh);
      for (const why of R.outside(here.box, CUT.id)) bad(`${j.s.id}: ${quote(w)} ${why}`);
      for (const l of w.lines) if (!smallest || l.px < smallest.px) smallest = { px: l.px, zh: l.zh, of: quote(w) };
    }
    // two statements at once: only the end card's lines (no `out`) stand together
    const stays = new Set(j.s.words.filter((w) => w.out == null).map((w) => TL.COPY[w.key].en));
    const clash = j.looks.find((l) => { const on = l.words.filter((w) => w.on); return on.length > 1 && !on.every((w) => stays.has(w.en)); });
    if (clash) bad(`${p(j, clash.f)}: ${clash.words.filter((w) => w.on).map(quote).join(' and ')} are on screen together`);
  }
  if (smallest) {
    const pt = R.phonePt(smallest.px, CUT.W), min = R.MIN_PT[CUT.id];
    const msg = `smallest statement line: ${smallest.px} px = ${pt.toFixed(1)} pt on a phone (${smallest.zh ? 'Chinese' : 'English'} of ${smallest.of}; at least ${min} pt)`;
    if (pt < min - 1e-6) bad(msg); else say('info', msg);
  }
  const tags = done.flatMap((j) => j.looks.flatMap((l) => l.tags)).sort((a, b) => a.px - b.px)[0];
  if (tags) say('info', `smallest drawn label: ${tags.px} px = ${R.phonePt(tags.px, CUT.W).toFixed(1)} pt (“${tags.text}”)`);
  // what has to be read in a real picture, while the picture rests
  let pictures = 0;
  for (const j of done) {
    const told = new Set(), once = (level, key, m) => { if (told.has(key)) return; told.add(key); if (level === 'error') bad(m); else say(level, m); };
    for (let k = 1; k < j.looks.length; k++) for (const r of j.looks[k].reads) {
      const before = j.looks[k - 1].reads.find((x) => x.what === r.what);
      if (!before || ['l', 't', 'r', 'b'].some((e) => Math.abs(before.box[e] - r.box[e]) > 0.5)) continue;
      const at = p(j, j.looks[k].f);
      if (!told.has(`#${r.what}`)) { told.add(`#${r.what}`); pictures++; }
      const inner = r.parts.length ? r.parts : [{ ...r.box, name: 'the picture' }];
      for (const q of inner) for (const why of R.outside(q, CUT.id, { sides: false, tol: 2 })) once('error', `${r.what}|${why.slice(0, 9)}`, `${at}: “${r.what}”: ${q.name === 'lines' ? 'a line of its text' : q.name} ${why}`);
      if (inner.some((q) => q.l < 0 || q.r > CUT.W)) once('error', `${r.what}|cut`, `${at}: “${r.what}” is cut by the edge of the frame`);
      const S = R.SAFE[CUT.id], edge = Math.min(...inner.map((q) => q.l)) < S.x0 - 1 || Math.max(...inner.map((q) => q.r)) > S.x1 + 1;
      if (edge) once('warn', `${r.what}|side`, `${at}: “${r.what}” reads from x ${Math.round(Math.min(...inner.map((q) => q.l)))} to ${Math.round(Math.max(...inner.map((q) => q.r)))} (side margins ${S.x0} and ${S.x1})`);
      const px = Math.min(...r.parts.filter((q) => q.px).map((q) => q.px)), pt = R.phonePt(px, CUT.W);
      if (Number.isFinite(px)) once(pt < R.SMALL_UI_PT ? 'warn' : 'info', `${r.what}|pt`, `“${r.what}”: its smallest text is about ${pt.toFixed(1)} pt on a phone (${r.k.toFixed(2)}×)`);
      for (const w of j.looks[k].words.filter((x) => x.whole)) if (r.parts.some((q) => R.overlap(w.box, q))) once('error', `${r.what}|over|${w.en}`, `${at}: ${quote(w)} lies over the text of “${r.what}”`);
    }
  }
  if (!pictures && done.length) say('info', 'no real picture is marked as to be read (piece(…, { read })), so none was checked against the overlays');
  if (!n && done.length) say('ok', `${done.reduce((s, j) => s + j.stands.length, 0)} statements: each stands long enough, alone, inside the safe area${pictures ? `; ${pictures} real pictures to be read are clear of the overlays` : ''}`);

  // ---- the point
  head(`6. the point (${CUT.id})`);
  n = 0;
  const steps = [];
  for (const j of done) {
    const f = [...j.fine.keys()].sort((a, b) => a - b);
    for (let k = 1; k < f.length; k++) {
      const a = j.fine.get(f[k - 1]), b = j.fine.get(f[k]), gap = f[k] - f[k - 1], d = R.moved(a, b);
      if (d != null) steps.push({ j, f: f[k], px: (d / gap) * (fps / 60), gap });
      if (gap === 1 && R.seen(a) !== R.seen(b) && Math.max(a?.k ?? 0, b?.k ?? 0) > 0.6) bad(`${p(j, f[k])}: the point ${R.seen(b) ? 'is suddenly there' : 'is suddenly gone'}, at full size`);
      else if (gap === 1 && a && b && Math.abs((a.k ?? 1) - (b.k ?? 1)) > 0.5) bad(`${p(j, f[k])}: the point's size jumps from ${(a.k ?? 1).toFixed(2)} to ${(b.k ?? 1).toFixed(2)}`);
    }
  }
  steps.sort((a, b) => b.px - a.px);
  for (const x of steps.filter((y) => y.px > R.POINT.jump).slice(0, 8)) bad(`${p(x.j, x.f)}: the point jumps ${x.px.toFixed(0)} px in one frame (at most ${R.POINT.jump})`);
  const fast = steps.filter((x) => x.px > R.POINT.fast && x.px <= R.POINT.jump);
  if (fast.length) say('warn', `the point is fast (over ${R.POINT.fast} px a frame) at ${[...new Map(fast.map((x) => [p(x.j, x.f).split('.')[0], `${p(x.j, x.f)} (${x.px.toFixed(0)})`])).values()].slice(0, 8).join(', ')}`);
  if (steps.length) say('info', `fastest: ${steps.slice(0, 5).map((x) => `${x.px.toFixed(0)} px a frame at ${p(x.j, x.f)}`).join(', ')}`);
  for (const j of done) {
    const b = done.find((x) => x.i === j.i + 1);
    if (!b) continue;
    const r = R.handOver([j.fine.get(j.end - 1), j.fine.get(j.end)], b.fine.get(b.first)), line = `${j.s.id} → ${b.s.id}`;
    if (b.s.lift) say('info', `${line}: a lift, the point may start afresh (${r.note})`);
    else if (r.ok) say('ok', `${line}: ${r.note}`);
    else bad(`${line}: ${r.note}`);
  }
  if (!n && steps.length) say('ok', `the point never jumps (${steps.length} steps looked at)`);
}

const t0 = Date.now();
console.log(`film doctor (${FILM_DIR}); cuts: ${CUTS.map((c) => c.id).join(', ')}`);
for (const CUT of CUTS) timeline(CUT);
copy();
stills();
await sound();
const jobs = args['skip-stage'] ? [] : await stage();
console.log(`\ndoctor: ${found.error.length} errors, ${found.warn.length} warnings (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
if (args.json) writeFileSync(resolve(args.json), `${JSON.stringify({ cuts: CUTS.map((c) => c.id), errors: found.error, warnings: found.warn, statements: jobs.filter((j) => !j.error).flatMap((j) => j.stands.map((w) => ({ cut: j.CUT.id, act: j.s.id, en: w.en, from: w.a == null ? null : w.a / j.CUT.FPS, seconds: w.a == null ? 0 : (w.b - w.a + 1) / j.CUT.FPS, need: R.readingTime(w), box: w.box }))) }, null, 1)}\n`);
process.exit(found.error.length ? 1 : 0);
