#!/usr/bin/env node
// Renders the film 3 stage to video (FILM.md §7). N Chrome workers each render a contiguous frame
// range: film.seek(t) → CDP screenshot (PNG) → their own lossless ffmpeg segment; segments are
// concatenated and encoded once, muxed with the cut's own mix ($FILM_OUT/audio/mix.wav for the hero, mix-reels.wav for the
// Reels: music + sfx, audio/mix.mjs) when it exists, else the music master (MUSIC.audio). The stage is DOM/SVG: no GPU needed, no score gate.
//
//   node scripts/film3/render.mjs --preview              half size, 30 fps
//   node scripts/film3/render.mjs --final                full size (hero 1920×1080 60 fps; the default)
//   … --cut=reels                                        the 9:16 Reels cut (1080×1920 30 fps, 48.4 s) instead of the hero
//   … --from=<s> --to=<s> | --scene=<id>                 a range (writes renders/)
//   … --stills=<step s> | --at=<s,s,…>                    PNG frames → $FILM_OUT/stills/
//   … --workers=N --out=<file> --events-only --keep
//
// A FINAL video is refused while a registered clip is missing from the footage store, or while any registered
// clip is a STAND-IN take (assets.mjs `standIn`: made-up content, a stand-in AI, no real run): nothing can reach a
// release by accident, and the release takes wait for k-0827 and k-0859. --allow-placeholders overrides both
// (previews and stills are never refused: clips that are missing draw as labelled panels).
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as TL from './timeline.mjs';
import { ASSETS } from './assets.mjs';
import { outputs } from './audio/cli.mjs';
import { OUT, BUILD, MUSIC_FILE, ensureDirs } from './paths.mjs';
import { serve } from './tools/serve.mjs';
import { launch, openStage } from '../film/tools/chrome.mjs';

export const RENDER_FLAGS = {
  cut: '<hero|reels> the 16:9 hero (default) or the 9:16 Reels cut',
  preview: 'half size, 30 fps',
  final: 'full size (hero 1920×1080 60 fps; the default)',
  'allow-placeholders': 'let a FINAL video render with clips missing or stand-in takes',
  from: '<s> start of a range, film seconds',
  to: '<s> end of a range, film seconds',
  scene: '<id> one scene\'s window (transitions included)',
  stills: '<step s> PNG frames every step instead of a video',
  at: '<s,s,...> PNG frames at these times',
  keep: 'keep stills and segments from earlier runs',
  workers: '<n> Chrome workers',
  w: '<px> width', h: '<px> height', fps: '<n> frame rate',
  out: '<file> the video path',
  'events-only': 'write the cut\'s build/events.json (events-reels.json for the Reels) and stop',
  help: 'this text',
};

export const usage = (cmd, flags) => `${cmd} [flags]\n${Object.entries(flags).map(([k, v]) => `  --${k.padEnd(12)} ${v}`).join('\n')}`;

/** --name[=value] flags; anything unknown throws (a typo must not start a full render). */
export function parseArgs(argv, known = RENDER_FLAGS) {
  const o = {};
  for (const a of argv) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    if (!m || !(m[1] in known)) throw new Error(`unknown argument ${a} (--help lists the flags)`);
    o[m[1]] = m[2] ?? true;
  }
  return o;
}

const tc = (t) => {
  const m = Math.floor(t / 60);
  return `${String(m).padStart(2, '0')}m${(t - m * 60).toFixed(3).padStart(6, '0')}s`;
};

export function plan(args) {
  const cutId = args.cut === true ? '' : args.cut ?? 'hero';
  const CUT = TL.CUTS[cutId];
  if (!CUT) throw new Error(`unknown cut "${cutId}" (${Object.keys(TL.CUTS).join(', ')})`);
  const preview = !!args.preview && !args.final;
  const w = Number(args.w ?? (preview ? CUT.W / 2 : CUT.W));
  const h = Number(args.h ?? (preview ? CUT.H / 2 : CUT.H));
  const fps = Number(args.fps ?? (preview ? Math.min(30, CUT.FPS) : CUT.FPS));
  const prefix = cutId === 'hero' ? '' : `${cutId}-`; // the hero keeps film 2's names, the others carry their cut
  let from = 0, to = CUT.DURATION, label = `${prefix}film`;
  if (args.scene) {
    ({ start: from, end: to } = CUT.sceneWindow(args.scene));
    label = `${prefix}scene-${args.scene}`;
  }
  if (args.from != null || args.to != null) {
    from = Number(args.from ?? 0);
    to = Math.min(CUT.DURATION, Number(args.to ?? CUT.DURATION));
    if (!(to > from)) throw new Error(`empty range ${from}..${to}`);
    label = `${prefix}s${from}-${to}`;
  }
  const full = from === 0 && to === CUT.DURATION;
  const mode = preview ? 'preview' : 'final';
  const out = args.out
    ? resolve(args.out)
    : full ? resolve(OUT, `econ-studio-${cutId === 'hero' ? 'film' : cutId}${preview ? '-preview' : ''}.mp4`) : resolve(OUT, 'renders', `${mode}-${label}.mp4`);
  const workers = Number(args.workers ?? Math.max(1, Math.min(6, cpus().length - 2)));
  return { cut: cutId, CUT, preview, mode, w, h, fps, from, to, label, prefix, full, out, workers };
}

function ffmpeg(args, { stdin = false } = {}) {
  const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: [stdin ? 'pipe' : 'ignore', 'inherit', 'inherit'] });
  const done = new Promise((ok, fail) => p.on('exit', (code) => (code === 0 ? ok() : fail(new Error(`ffmpeg exited ${code}: ${args.join(' ')}`)))));
  done.catch(() => {});
  return { p, done };
}

function split(a, b, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const s = a + Math.floor(((b - a) * i) / n);
    const e = a + Math.floor(((b - a) * (i + 1)) / n);
    if (e > s) out.push([s, e]);
  }
  return out;
}

async function capture(cdp) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, fromSurface: true, captureBeyondViewport: false });
  return Buffer.from(data, 'base64');
}

/** The audio input for [from, from + dur) of cut `P.CUT`: the cut's own mix (the hero's audio/mix.wav, the Reels'
 *  audio/mix-reels.wav: music + sfx, mastered, film time) when built (`npm run film3:audio`), else the music master
 *  from the cut's offset (no sfx), else silence. */
function audioArgs(P, from, dur) {
  const mix = outputs(P.cut).mix;
  if (existsSync(mix)) return { inputs: ['-ss', from.toFixed(6), '-t', dur.toFixed(6), '-i', mix], map: ['-map', '1:a:0'], used: mix };
  if (!existsSync(MUSIC_FILE)) {
    return { inputs: ['-f', 'lavfi', '-t', dur.toFixed(6), '-i', 'anullsrc=r=48000:cl=stereo'], map: ['-map', '1:a:0'], used: 'silent' };
  }
  const at = (from + P.CUT.offset).toFixed(6);
  return { inputs: ['-ss', at, '-t', dur.toFixed(6), '-i', MUSIC_FILE], map: ['-map', '1:a:0'], used: MUSIC_FILE };
}

export async function render(args) {
  ensureDirs();
  const P = plan(args);
  const server = await serve();
  const size = { w: P.w, h: P.h, fps: P.fps, shutter: 1, extra: `&cut=${P.cut}` };
  const browsers = [];
  const browserFor = async () => {
    const b = await launch();
    browsers.push(b);
    return b;
  };
  const report = { ...P, started: new Date().toISOString() };
  const stats = { frames: 0, seekMs: 0, shotMs: 0 };
  const logs = [];
  try {
    {
      const { context, page, logs: l } = await openStage(await browserFor(), server.url, { ...size, w: 320, h: 180 });
      const events = await page.evaluate(() => window.film.events());
      mkdirSync(BUILD, { recursive: true });
      const eventsFile = outputs(P.cut).events; // the hero's build/events.json, the Reels' build/events-reels.json: one cut's render never overwrites the other's
      writeFileSync(eventsFile, `${JSON.stringify(events, null, 1)}\n`);
      console.log(`events: ${events.length} → ${eventsFile}`);
      report.missingClips = await page.evaluate(() => window.film.missing());
      logs.push(...l);
      await context.close();
      if (args['events-only']) return report;
    }
    // A FINAL video never carries placeholders (see the header): stills and previews may.
    if (!args.stills && !args.at && !P.preview && !args['allow-placeholders']) {
      const why = [];
      if (report.missingClips.length) why.push(`clips not captured: ${report.missingClips.join(', ')}`);
      const standIn = Object.keys(ASSETS).filter((id) => ASSETS[id].standIn);
      if (standIn.length) why.push(`stand-in takes, not the release footage: ${standIn.join(', ')} (assets.mjs)`);
      if (TL.MUSIC.placeholder) why.push(`the music is a placeholder (music.mjs: ${TL.MUSIC.title})`);
      if (why.length) throw new Error(`render: refusing a final video (${why.join('; ')}). --preview or --stills still work; --allow-placeholders overrides.`);
    }
    const t0 = performance.now();
    if (args.stills || args.at) {
      const step = Number(args.stills || 1);
      const times = args.at
        ? String(args.at).split(',').map(Number)
        : Array.from({ length: Math.floor((P.to - P.from) / step + 1e-6) + 1 }, (_, i) => P.from + i * step).filter((t) => t < P.to);
      const dir = resolve(OUT, 'stills', `${P.mode}-${args.at ? `${P.prefix}at` : P.label}`);
      if (!args.keep) rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      const chunks = split(0, times.length, Math.min(P.workers, times.length));
      await Promise.all(chunks.map(async ([a, b], wi) => {
        const { context, page, logs: l } = await openStage(wi === 0 ? browsers[0] : await browserFor(), server.url, size);
        const cdp = await context.newCDPSession(page);
        for (let i = a; i < b; i++) {
          const t = Math.round(times[i] * P.fps) / P.fps; // a still is exactly a frame of the video
          await page.evaluate((x) => window.film.seek(x), t);
          writeFileSync(resolve(dir, `t${tc(t)}.png`), await capture(cdp));
          stats.frames++;
        }
        logs.push(...l);
        await context.close();
      }));
      report.stills = dir;
      console.log(`stills: ${times.length} → ${dir}`);
    } else {
      const f0 = Math.round(P.from * P.fps), f1 = Math.round(P.to * P.fps);
      const segDir = resolve(BUILD, 'segments', `${P.mode}-${P.label}`);
      rmSync(segDir, { recursive: true, force: true });
      mkdirSync(segDir, { recursive: true });
      const ranges = split(f0, f1, Math.min(P.workers, Math.ceil((f1 - f0) / 20)));
      let lastLog = 0;
      const segs = await Promise.all(ranges.map(async ([a, b], wi) => {
        const seg = resolve(segDir, `seg-${String(wi).padStart(2, '0')}.mkv`);
        const { context, page, logs: l } = await openStage(wi === 0 ? browsers[0] : await browserFor(), server.url, size);
        const cdp = await context.newCDPSession(page);
        const ff = ffmpeg(['-f', 'image2pipe', '-c:v', 'png', '-framerate', String(P.fps), '-i', '-',
          '-c:v', 'libx264rgb', '-qp', '0', '-preset', 'ultrafast', '-r', String(P.fps), seg], { stdin: true });
        try {
          for (let fr = a; fr < b; fr++) {
            const s0 = performance.now();
            await page.evaluate((x) => window.film.seek(x), fr / P.fps);
            const s1 = performance.now();
            const png = await capture(cdp);
            stats.seekMs += s1 - s0;
            stats.shotMs += performance.now() - s1;
            if (!ff.p.stdin.write(png)) await once(ff.p.stdin, 'drain');
            stats.frames++;
            const now = performance.now();
            if (now - lastLog > 3000) {
              lastLog = now;
              process.stdout.write(`  ${stats.frames}/${f1 - f0} frames, ${(stats.frames / ((now - t0) / 1000)).toFixed(1)} fps\n`);
            }
          }
        } finally {
          ff.p.stdin.end();
        }
        await ff.done;
        logs.push(...l);
        await context.close();
        return seg;
      }));
      const list = resolve(segDir, 'list.txt');
      writeFileSync(list, segs.map((s) => `file '${s.replace(/'/g, "'\\''")}'`).join('\n') + '\n');
      const dur = (f1 - f0) / P.fps;
      const audio = audioArgs(P, P.from, dur);
      report.audio = audio.used;
      mkdirSync(resolve(P.out, '..'), { recursive: true });
      const e0 = performance.now();
      await ffmpeg([
        '-f', 'concat', '-safe', '0', '-i', list, ...audio.inputs,
        '-map', '0:v:0', ...audio.map,
        '-vf', 'scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int+full_chroma_inp,format=yuv420p,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
        '-c:v', 'libx264', '-profile:v', 'high', '-preset', P.preview ? 'medium' : 'slow', '-crf', P.preview ? '19' : '16',
        '-r', String(P.fps), '-g', String(2 * P.fps), '-x264-params', 'aq-mode=3:colorprim=bt709:transfer=bt709:colormatrix=bt709',
        '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
        '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2',
        '-t', dur.toFixed(6), '-movflags', '+faststart', P.out,
      ]).done;
      report.encodeSeconds = +((performance.now() - e0) / 1000).toFixed(1);
      if (!args.keep) rmSync(segDir, { recursive: true, force: true });
      report.output = P.out;
      console.log(`video: ${P.out} (audio: ${audio.used})`);
    }
    const secs = (performance.now() - t0) / 1000;
    report.seconds = +secs.toFixed(2);
    report.frames = stats.frames;
    if (stats.seekMs) report.perFrameMs = { seek: +(stats.seekMs / stats.frames).toFixed(1), screenshot: +(stats.shotMs / stats.frames).toFixed(1) };
    console.log(`rendered ${stats.frames} frames in ${secs.toFixed(1)} s with ${P.workers} workers` +
      (report.perFrameMs ? `; per frame: seek ${report.perFrameMs.seek} ms, screenshot ${report.perFrameMs.screenshot} ms` : ''));
  } finally {
    report.missingAssets = [...server.missing];
    report.pageLogs = [...new Set(logs)].slice(0, 50);
    await Promise.all(browsers.map((b) => b.close()));
    await server.close();
    mkdirSync(resolve(OUT, 'renders'), { recursive: true });
    const saved = { ...report };
    delete saved.CUT; // the cut object holds functions; the report is JSON
    writeFileSync(resolve(OUT, 'renders', `${P.mode}-${P.label}${args.stills || args.at ? '-stills' : ''}.json`), `${JSON.stringify(saved, null, 2)}\n`);
    if (report.missingAssets.length) console.warn(`WARNING: missing assets: ${report.missingAssets.join(', ')}`);
    if (report.pageLogs.length) console.warn(`page messages:\n  ${report.pageLogs.join('\n  ')}`);
  }
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`render: ${e.message}`);
    process.exit(2);
  }
  if (args.help) {
    console.log(usage('node scripts/film3/render.mjs', RENDER_FLAGS));
    process.exit(0);
  }
  render(args).catch((e) => {
    console.error(e.stack ?? e);
    process.exit(1);
  });
}
