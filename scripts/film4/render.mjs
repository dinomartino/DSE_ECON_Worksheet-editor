#!/usr/bin/env node
// Renders the stage to video, or to single pictures. Chrome workers take the film a few seconds at a time (never across an act line):
// film.seek(t) → a sharp screenshot → a lossless piece in $FILM_OUT/build/pieces/. The pieces are then joined, encoded once and given
// the cut's own mix (audio/mix.mjs), or the plain music while there is no mix.
//
// A finished piece is kept and used again as long as nothing it is made of has changed: its act's module, the library, the engine, the
// act's own lines in timeline.mjs, the stills it uses, the size and the frame rate. So after a fix only the acts it touches are drawn
// again, and a render that was stopped goes on where it was.
//
//   node scripts/film4/render.mjs --cut=hero|reels               the whole cut, full size, 60 fps → $FILM_OUT/econ-studio-<cut>.mp4
//   … --preview                                                  half size, 30 fps
//   … --act=<id> | --from=<s> --to=<s>                           a part of it → $FILM_OUT/renders/
//   … --at=<s,s,…> | --stills=<step s>                           PNG frames → $FILM_OUT/stills/
//   … --workers=<n> --out=<file> --fresh
//
// A whole cut at full size is refused while an act is a placeholder, or without a mix of the right length (--allow-placeholders).
// It is a heavy job: run it through nice, one at a time.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as TL from './timeline.mjs';
import { outputs } from './audio/cli.mjs';
import { ASSETS, BUILD, FILM_DIR, MUSIC_FILE, OUT, ensureDirs } from './paths.mjs';
import { STILLS } from './stage/stills.js';
import { launch, openStage, parseFlags, probe, shoot } from './tools/common.mjs';
import { isPlaceholder } from './tools/rules.mjs';
import { serve } from './tools/serve.mjs';

const FLAGS = {
  cut: '<hero|reels> the 16:9 hero (default) or the 9:16 Reels cut',
  preview: 'half size, 30 fps',
  final: 'full size, 60 fps (the default; kept so older commands still work)',
  act: '<id> one act only', scene: '<id> the same',
  from: '<s> start, film seconds', to: '<s> end, film seconds',
  at: '<s,s,…> PNG frames at these times instead of a video',
  stills: '<step s> a PNG frame every step instead of a video',
  workers: '<n> Chrome workers (default 2)',
  fresh: 'draw every piece again',
  'allow-placeholders': 'a whole cut at full size although an act is a placeholder or the mix is missing',
  out: '<file> where the video goes',
  keep: 'keep the PNG frames of earlier runs',
  w: '<px> width', h: '<px> height', fps: '<n> frame rate',
};
const PIECE = 4; // s: the length of a piece at most
const VERSION = 1; // raise it when the way a piece is drawn or stored changes

const round = (x) => Math.round(x * 1e6) / 1e6;
const tc = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}m${(t % 60).toFixed(3).padStart(6, '0')}s`;

export function plan(o) {
  const cut = o.cut ?? 'hero', CUT = TL.CUTS[cut];
  if (!CUT) throw new Error(`unknown cut "${cut}" (${Object.keys(TL.CUTS).join(', ')})`);
  const preview = Boolean(o.preview), w = Number(o.w ?? CUT.W / (preview ? 2 : 1)), h = Number(o.h ?? CUT.H / (preview ? 2 : 1)), fps = Number(o.fps ?? (preview ? 30 : CUT.FPS));
  const act = o.act ?? o.scene, prefix = cut === 'hero' ? '' : `${cut}-`;
  let from = 0, to = CUT.DURATION, label = `${prefix}film`;
  if (act) {
    ({ from, to } = CUT.sceneWindow(act));
    label = `${prefix}act-${act}`;
  }
  if (o.from != null || o.to != null) {
    from = Number(o.from ?? 0);
    to = Math.min(CUT.DURATION, Number(o.to ?? CUT.DURATION));
    label = `${prefix}${from}-${round(to)}`;
  }
  if (!(to > from)) throw new Error(`nothing between ${from} and ${to} s`);
  const whole = from === 0 && to === CUT.DURATION, mode = preview ? 'preview' : 'final';
  const out = o.out ? resolve(o.out) : whole ? resolve(OUT, `econ-studio-${cut}${preview ? '-preview' : ''}.mp4`) : resolve(OUT, 'renders', `${mode}-${label}.mp4`);
  // Frames of the act that holds them: an act's first frame is the first one at or after its line.
  const first = (t) => Math.ceil(t * fps - 1e-6), last = Math.round(CUT.DURATION * fps);
  const f0 = act ? first(from) : Math.round(from * fps), f1 = act ? (to === CUT.DURATION ? last : first(to)) : Math.round(to * fps);
  const pieces = CUT.SCENES.flatMap((s, i) => {
    const a = first(s.from), b = i + 1 < CUT.SCENES.length ? first(CUT.SCENES[i + 1].from) : last, n = Math.max(1, Math.ceil((b - a) / (PIECE * fps)));
    return Array.from({ length: n }, (_, k) => ({ act: s, a: a + Math.floor(((b - a) * k) / n), b: a + Math.floor(((b - a) * (k + 1)) / n) }));
  }).map((p) => ({ ...p, a: Math.max(p.a, f0), b: Math.min(p.b, f1) })).filter((p) => p.b > p.a);
  return { cut, CUT, preview, mode, w, h, fps, from: f0 / fps, to: f1 / fps, f0, f1, label, prefix, whole, out, pieces, workers: Math.max(1, Number(o.workers ?? 2)) };
}

// ---- what a piece is made of -----------------------------------------------------------------------------------------------------------
const sha = (...parts) => { const x = createHash('sha1'); for (const p of parts) x.update(typeof p === 'string' ? p : JSON.stringify(p)).update('\0'); return x.digest('hex').slice(0, 12); };
const read = (...p) => readFileSync(resolve(FILM_DIR, ...p), 'utf8');
/** The library and the shared set: a change here draws everything again. */
const shared = () => {
  const lib = readdirSync(resolve(FILM_DIR, 'stage/lib')).filter((f) => f.endsWith('.js')).sort();
  const sets = readdirSync(resolve(FILM_DIR, 'stage/scenes')).filter((f) => f.startsWith('_')).sort();
  const fonts = readdirSync(resolve(FILM_DIR, 'stage/fonts')).sort().map((f) => [f, statSync(resolve(FILM_DIR, 'stage/fonts', f)).size]);
  return { text: [read('stage/engine.js'), read('stage/index.html'), ...lib.map((f) => f + read('stage/lib', f)), ...sets.map((f) => f + read('stage/scenes', f))].join('\n'), fonts };
};
/** The stills an act can use: every id its source (or the shared set's) names, whole or by its beginning ("say-"). Rather too many than one too few. */
export function stillsNamedIn(source) {
  const names = new Set([...source.matchAll(/['"`]([a-z][\w-]{2,})/gi)].map((m) => m[1]));
  return Object.keys(STILLS).filter((id) => [...names].some((n) => id.startsWith(n))).sort();
}
function keysOf(P, browser) {
  const base = shared(), acts = new Map();
  return (piece) => {
    const s = piece.act;
    if (!acts.has(s.id)) {
      const src = read('stage/scenes', `${s.module}.js`), used = stillsNamedIn(src + read('stage/scenes/_set.js'));
      const files = used.map((id) => { const f = resolve(ASSETS, 'stills', `${id}.png`), st = existsSync(f) ? statSync(f) : null; return [id, STILLS[id], st?.size ?? 0, Math.round(st?.mtimeMs ?? 0)]; });
      acts.set(s.id, { used, key: sha(String(VERSION), browser, base.text, base.fonts, src, files, s, s.words.map((w) => TL.COPY[w.key]), TL.PULSE, [P.cut, P.CUT.W, P.CUT.H, P.w, P.h, P.fps]) });
    }
    const { key, used } = acts.get(s.id);
    return { file: resolve(BUILD, 'pieces', `${P.cut}-${P.w}x${P.h}-${P.fps}`, `${String(piece.a).padStart(5, '0')}-${String(piece.b).padStart(5, '0')}-${s.id}-${key}.mkv`), used };
  };
}

function ffmpeg(args, { stdin = false } = {}) {
  const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: [stdin ? 'pipe' : 'ignore', 'inherit', 'inherit'] });
  const done = new Promise((ok, fail) => { p.on('error', fail); p.on('exit', (code) => (code === 0 ? ok() : fail(new Error(`ffmpeg stopped with ${code}: ${args.join(' ').slice(0, 400)}`)))); });
  done.catch(() => {});
  return { p, done };
}

/** Workers over a list: each opens the stage once and takes the next job; a job that fails is tried once more in a new browser. */
async function work(P, url, jobs, each, report) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(P.workers, jobs.length) }, async () => {
    let tab = null;
    const open = async () => {
      const browser = await launch(), stage = await openStage(browser, url, { cut: P.cut, w: P.w, h: P.h, fps: P.fps });
      return { browser, ...stage, cdp: await stage.context.newCDPSession(stage.page) };
    };
    const close = async () => { report.logs.push(...(tab?.logs ?? [])); await tab?.browser.close().catch(() => {}); tab = null; };
    try {
      while (next < jobs.length) {
        const job = jobs[next++];
        for (let go = 1; ; go++) {
          try {
            tab ??= await open();
            await each(job, tab);
            break;
          } catch (e) {
            await close();
            if (go > 1 || /no still|no words|is not a function|no beat|SyntaxError|ReferenceError|TypeError/.test(String(e))) throw e;
            console.warn(`  once more: ${String(e.message ?? e).split('\n')[0]}`);
          }
        }
      }
    } finally { await close(); }
  }));
}

/** The sound for film seconds [from, from + dur): the cut's mix, else the music from the cut's offset, else silence. */
function soundFor(P, dur) {
  const mix = outputs(P.cut).mix, t = dur.toFixed(6);
  if (existsSync(mix)) return { inputs: ['-ss', P.from.toFixed(6), '-t', t, '-i', mix], used: mix };
  if (existsSync(MUSIC_FILE)) return { inputs: ['-ss', (P.from + P.CUT.offset).toFixed(6), '-t', t, '-i', MUSIC_FILE], used: MUSIC_FILE };
  return { inputs: ['-f', 'lavfi', '-t', t, '-i', 'anullsrc=r=48000:cl=stereo'], used: 'silence' };
}
/** Why this cut can't be a finished video yet. */
function notReady(P) {
  const why = P.CUT.SCENES.filter((s) => isPlaceholder(read('stage/scenes', `${s.module}.js`))).map((s) => `the act ${s.id} is a placeholder`), mix = outputs(P.cut).mix;
  if (!existsSync(mix)) why.push(`there is no mix (${mix})`);
  else {
    const d = Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mix], { encoding: 'utf8' }).stdout);
    if (Math.abs(d - P.CUT.DURATION) > 0.002) why.push(`the mix lasts ${d.toFixed(3)} s, the cut ${P.CUT.DURATION.toFixed(3)} s`);
  }
  return why;
}

export async function render(o) {
  ensureDirs();
  const P = plan(o), pictures = o.at != null || o.stills != null, began = performance.now();
  const report = { cut: P.cut, mode: P.mode, label: P.label, size: `${P.w}×${P.h}`, fps: P.fps, from: P.from, to: P.to, started: new Date().toISOString(), logs: [] };
  if (P.whole && !P.preview && !pictures && !o['allow-placeholders']) {
    const why = notReady(P);
    if (why.length) throw new Error(`not a finished video yet: ${why.join('; ')}. --preview, --act and --at still work; --allow-placeholders draws it anyway`);
  }
  const server = await serve();
  try {
    if (pictures) {
      const step = Number(o.stills ?? 1), n = Math.floor((P.to - P.from) / step + 1e-6) + 1;
      const times = o.at != null ? String(o.at).split(',').map(Number) : Array.from({ length: n }, (_, i) => P.from + i * step).filter((t) => t < P.to - 1e-6);
      if (times.some((t) => !Number.isFinite(t))) throw new Error(`--at takes seconds: ${o.at}`);
      const dir = resolve(OUT, 'stills', `${P.mode}-${o.at != null ? `${P.prefix}at` : P.label}`);
      if (!o.keep) rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      await work(P, server.url, times, async (t, { page, cdp }) => {
        const at = Math.round(t * P.fps) / P.fps; // exactly a frame of the video
        await page.evaluate((x) => window.film.seek(x), at);
        writeFileSync(resolve(dir, `t${tc(at)}.png`), await shoot(cdp));
      }, report);
      report.stills = dir;
      console.log(`pictures: ${times.length} → ${dir} (${((performance.now() - began) / 1000).toFixed(1)} s)`);
      return report;
    }
    const probeBrowser = await launch(), keyOf = keysOf(P, probeBrowser.version());
    await probeBrowser.close();
    const pieces = P.pieces.map((p) => ({ ...p, ...keyOf(p) })), todo = pieces.filter((p) => o.fresh || !existsSync(p.file)), total = todo.reduce((s, p) => s + p.b - p.a, 0);
    mkdirSync(resolve(pieces[0].file, '..'), { recursive: true });
    console.log(`${P.cut} ${P.w}×${P.h} at ${P.fps} fps: ${P.f1 - P.f0} frames in ${pieces.length} pieces, ${pieces.length - todo.length} of them already drawn; ${total} frames to draw with ${P.workers} workers`);
    const t0 = performance.now();
    let drawn = 0, told = t0;
    await work(P, server.url, todo, async (piece, { page, cdp }) => {
      const part = `${piece.file}.part.mkv`, ff = ffmpeg(['-f', 'image2pipe', '-c:v', 'png', '-framerate', String(P.fps), '-i', '-', '-c:v', 'libx264rgb', '-qp', '0', '-preset', 'ultrafast', '-r', String(P.fps), part], { stdin: true });
      ff.p.stdin.on('error', () => {});
      let n = 0;
      try {
        for (let f = piece.a; f < piece.b; f++) {
          await page.evaluate((x) => window.film.seek(x), f / P.fps);
          if (f === piece.a) {
            // the act is up: does it use a still its key doesn't know? Then the piece could go stale unnoticed.
            const used = await page.evaluate(() => [...document.querySelectorAll('#film img')].map((i) => decodeURIComponent(i.src.split('/').at(-1)).replace(/\.png$/, '')));
            const hidden = used.filter((id) => !piece.used.includes(id));
            if (hidden.length) throw new Error(`the act ${piece.act.id} uses stills its source doesn't name: ${hidden.join(', ')} (render.mjs stillsNamedIn)`);
          }
          const png = await shoot(cdp);
          if (!ff.p.stdin.write(png)) await Promise.race([once(ff.p.stdin, 'drain'), ff.done]);
          n++;
          drawn++;
          const now = performance.now();
          if (now - told > 15_000) {
            told = now;
            const rate = drawn / ((now - t0) / 1000);
            console.log(`  ${drawn} of ${total} frames, ${rate.toFixed(2)} a second, about ${Math.ceil((total - drawn) / rate / 60)} min left (${piece.act.id})`);
          }
        }
      } catch (e) {
        drawn -= n;
        ff.p.stdin.destroy();
        ff.p.kill('SIGKILL');
        rmSync(part, { force: true });
        throw e;
      }
      ff.p.stdin.end();
      await ff.done;
      renameSync(part, piece.file);
      // older versions of the same stretch are of no use any more
      for (const f of readdirSync(resolve(piece.file, '..'))) if (f.startsWith(piece.file.split('/').at(-1).replace(/-[0-9a-f]{12}\.mkv$/, '-')) && resolve(piece.file, '..', f) !== piece.file) rmSync(resolve(piece.file, '..', f), { force: true });
    }, report);
    report.drawSeconds = +((performance.now() - t0) / 1000).toFixed(1);
    if (total) console.log(`drawn ${total} frames in ${report.drawSeconds} s (${(total / report.drawSeconds).toFixed(2)} a second)`);
    const list = resolve(BUILD, `list-${P.mode}-${P.label}.txt`), dur = (P.f1 - P.f0) / P.fps, sound = soundFor(P, dur), e0 = performance.now();
    writeFileSync(list, `${pieces.map((p) => `file '${p.file.replace(/'/g, "'\\''")}'`).join('\n')}\n`);
    mkdirSync(resolve(P.out, '..'), { recursive: true });
    const tmp = P.out.replace(/\.mp4$/, '.part.mp4');
    await ffmpeg([
      '-f', 'concat', '-safe', '0', '-i', list, ...sound.inputs, '-map', '0:v:0', '-map', '1:a:0',
      // frame n is at n / fps whatever the pieces' own clocks say, so joining never drops or doubles one
      '-vf', `settb=1/${P.fps},setpts=N,scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int+full_chroma_inp,format=yuv420p,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709`,
      '-c:v', 'libx264', '-profile:v', 'high', '-preset', P.preview ? 'medium' : 'slow', '-crf', P.preview ? '19' : '16', '-r', String(P.fps), '-g', String(2 * P.fps),
      '-x264-params', 'aq-mode=3:colorprim=bt709:transfer=bt709:colormatrix=bt709', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
      '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2', '-t', dur.toFixed(6), '-movflags', '+faststart', tmp,
    ]).done;
    const got = probe(tmp).frames;
    if (got !== P.f1 - P.f0) throw new Error(`${tmp} has ${got} frames, the plan has ${P.f1 - P.f0}`);
    renameSync(tmp, P.out);
    report.output = P.out;
    report.sound = sound.used;
    console.log(`video: ${P.out} (${(statSync(P.out).size / 1e6).toFixed(1)} MB, ${got} frames; sound: ${sound.used}; encoded in ${((performance.now() - e0) / 1000).toFixed(0)} s)`);
    return report;
  } finally {
    report.missing = [...server.missing];
    report.logs = [...new Set(report.logs)].slice(0, 50);
    report.seconds = +((performance.now() - began) / 1000).toFixed(1);
    await server.close();
    mkdirSync(resolve(OUT, 'renders'), { recursive: true });
    writeFileSync(resolve(OUT, 'renders', `${P.mode}-${P.label}${pictures ? '-pictures' : ''}.json`), `${JSON.stringify(report, null, 2)}\n`);
    if (report.missing.length) console.warn(`WARNING: files the stage asked for and did not get: ${report.missing.join(', ')}`);
    if (report.logs.length) console.warn(`the page says:\n  ${report.logs.join('\n  ')}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { o } = parseFlags('node scripts/film4/render.mjs', 'the stage as a video or as single pictures', FLAGS, undefined, { positional: 0 });
  render(o).catch((e) => {
    console.error(e.stack ?? e);
    process.exit(1);
  });
}
