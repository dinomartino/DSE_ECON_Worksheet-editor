// Shared by the film's tools: flags, video probing, reading a video's frames as small grey pictures, and the headless Chrome that
// shows the stage. (The engine and these tools started as film 3's, scripts/film3 on feature/film-promo-v3-k0860.)
import { spawn, spawnSync } from 'node:child_process';
import { chromium } from 'playwright-core';

/** --name[=value] flags and positionals. An unknown flag exits 2 (a typo must not start a long job), --help prints and exits 0. */
export function parseFlags(name, summary, known, argv = process.argv.slice(2), { positional = 1 } = {}) {
  const [min, max] = Array.isArray(positional) ? positional : [positional, positional];
  const o = {}, pos = [];
  for (const a of argv) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    if (!m) pos.push(a);
    else if (m[1] === 'help' || m[1] in known) o[m[1]] = m[2] ?? true;
    else {
      console.error(`${name}: unknown argument ${a} (--help lists the flags)`);
      process.exit(2);
    }
  }
  if (o.help) {
    console.log(`${name}${max ? ' <input>' : ''} [flags]\n${summary}\n${Object.entries(known).map(([k, v]) => `  --${k.padEnd(12)} ${v}`).join('\n')}\n  --help         this text`);
    process.exit(0);
  }
  if (pos.length < min || pos.length > max) {
    console.error(`${name}: expected ${min === max ? min : `${min} to ${max}`} input, got ${pos.length} (--help)`);
    process.exit(2);
  }
  return { o, pos };
}

/** ffprobe of a file's first video stream: { w, h, fps, frames, duration }. */
export function probe(video) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate,r_frame_rate,nb_frames,duration:format=duration', '-of', 'json', video], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffprobe failed for ${video}: ${r.stderr}`);
  const j = JSON.parse(r.stdout), s = j.streams?.[0];
  if (!s) throw new Error(`${video} has no video stream`);
  const [n, d] = (s.avg_frame_rate && s.avg_frame_rate !== '0/0' ? s.avg_frame_rate : s.r_frame_rate).split('/').map(Number);
  return { w: s.width, h: s.height, fps: n / d, frames: Number(s.nb_frames) || null, duration: Number(s.duration ?? j.format?.duration) || null };
}

/**
 * Every frame of a video as a grey picture a quarter of its size, in order, none dropped or doubled: each(frame, index), where `frame`
 * is a Uint8Array of w × h. Resolves { w, h, n }.
 */
export async function eachFrame(video, each, { scale = 4, from = null, to = null } = {}) {
  const p0 = probe(video), w = Math.round(p0.w / scale / 2) * 2, h = Math.round(p0.h / scale / 2) * 2, size = w * h;
  const range = [...(from != null ? ['-ss', String(from)] : []), ...(to != null ? ['-to', String(to)] : [])];
  const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...range, '-i', video, '-vf', `scale=${w}:${h}:flags=area,format=gray`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const done = new Promise((ok, fail) => p.on('exit', (c) => (c ? fail(new Error(`ffmpeg could not decode ${video}`)) : ok())));
  done.catch(() => {});
  let frame = new Uint8Array(size), at = 0, n = 0;
  for await (const chunk of p.stdout) {
    let i = 0;
    while (i < chunk.length) {
      const take = Math.min(size - at, chunk.length - i);
      frame.set(chunk.subarray(i, i + take), at);
      at += take;
      i += take;
      if (at === size) {
        each(frame, n++);
        frame = new Uint8Array(size);
        at = 0;
      }
    }
  }
  await done;
  return { w, h, n };
}

/** A PNG (or any picture ffmpeg reads) as RGB: { w, h, data }. */
export function readRgb(buffer, w, h) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-i', '-', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { input: buffer, maxBuffer: w * h * 3 + 1024 });
  if (r.status !== 0 || r.stdout.length !== w * h * 3) throw new Error(`not a ${w}×${h} picture (${r.stdout?.length} bytes)`);
  return { w, h, data: r.stdout };
}

// ---- the stage in Chrome -----------------------------------------------------------------------------------------------------------
// The stage is DOM and SVG: it needs no GPU. The frame-rate limit is off, so a frame is ready as soon as it is painted.
const CHROME_ARGS = [
  '--force-color-profile=srgb', '--hide-scrollbars', '--mute-audio', '--disable-gpu-vsync', '--disable-frame-rate-limit',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  ...(process.env.FILM_CHROME_ARGS ?? '').split(' ').filter(Boolean),
];
export const launch = () => chromium.launch({ channel: 'chrome', headless: true, args: CHROME_ARGS });

/** Opens the stage of a cut at w × h: { context, page, logs }. `logs` collects what the page complains about. */
export async function openStage(browser, base, { cut, w, h, fps = 60 }) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, colorScheme: 'light' });
  const page = await context.newPage();
  const logs = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`page error: ${e.stack ?? e.message}`));
  await page.goto(`${base}/film/stage/index.html?cut=${cut}&w=${w}&h=${h}&fps=${fps}`);
  await page.waitForFunction(() => window.film && typeof window.film.seek === 'function', null, { timeout: 30_000 });
  await page.evaluate(() => window.film.ready());
  return { context, page, logs };
}

/** A sharp picture of the page as it is now (PNG bytes). */
export async function shoot(cdp) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, fromSurface: true, captureBeyondViewport: false });
  return Buffer.from(data, 'base64');
}
