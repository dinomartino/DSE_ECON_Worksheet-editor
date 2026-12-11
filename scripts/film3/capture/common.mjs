// k-0860 stage 2: the shared harness of film 3's zero-credit AI captures (one job per feature clip:
// capture/ai-*.mjs). A job records the REAL app (a develop build in out/) in virtual time while a stand-in
// answers for Mentor's AI on a FRAME count, so the thinking time is composed (n frames of the app's own
// working state) instead of left to the network. Made-up content only; no credit is spent: Mentor's host is
// answered here, every provider host is blocked, and a request that escapes fails the run.
//
// The one change to the app's pixels: its ✦ AI menu footer names the model behind DSEcon Mentor (a third-party
// model name, which the film never shows); openApp() replaces that label with "default model" as it is drawn.
//
// capture/ai-proof.mjs (the first take, R1) keeps its own copy of this code: the approved clip came from it
// and must stay reproducible byte for byte. A new job imports this file:
//
//   import { runJob } from './common.mjs';
//   await runJob({
//     id: 'ai-write-lq',                  // the registry id (assets.mjs) and the default output folder name
//     title: 'S5 Market structure test',  // the made-up paper's name, as the start screen lists it
//     paper: () => ({ …a full document… }),   // the stored document (src/model/types.ts), id = DOC_ID
//     answer: (body, n) => ({ text: JSON.stringify({ … }), charged: 14 }),   // the stand-in: `body` = the app's
//                                          // request ({ feature, stream, … }), n = which call (0, 1, …)
//     async setup(env) {},                // OFF camera, after the paper opened (optional)
//     async record(env) {},               // ON camera: the choreography (env.r is the Recorder)
//     check: (env) => true,               // the job's own pass test over env.marks / env.relay
//   });
//
//   node scripts/film3/capture/ai-<job>.mjs [--out=/tmp/k0860-work/capture/<id>] [--dpr=2] [--port=<n>]
//        [--think=1.5] [--twice] [--no-video]
//
// `env` = { page, r, hold, relay, marks, dpr, think, ctx, land(drawn), rect(name, locator), at(name) }:
//   land(drawn)   release the held request, wait (real time, no virtual time passing) until `drawn(page)` is true
//                 (the app has drawn the answer), then one zero-time frame so the landing frame is the same every take
//   rect(n, loc)  record a UI box (CSS px in the 1440×900 viewport, measured NOW) in marks.rects[n] with its clip
//                 second, for the scenes' cameras: { t, x, y, w, h }
//   at(name)      marks[name] = the clip second now (r.frames / 60): the moments the scenes anchor to
// The clip's metadata is written beside the frames as <out>/<take>.json = { ...recorder meta, marks }.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { CONTEXT, CURSOR_SCRIPT } from '../../demo/flow.mjs';
import { Recorder, trackNetwork } from '../../film/capture/recorder.mjs';
import { serveStatic } from '../../film/capture/server.mjs';
import { virtualTimeScript } from '../../film/capture/vtime.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** The film's "now": Tuesday 29 September 2026, 10:24 in Hong Kong (as film v1/v2/ai-proof). */
export const EPOCH = Date.UTC(2026, 8, 29, 2, 24, 0);
export const MENTOR = 'dseconmentor.com';
export const BANK_HOST = 'bank.test';
export const TOKEN = 'dsm_film_proof_0123456789abcdef';
export const DOC_ID = 'film-proof';
/** A neutral stand-in model name: the app may show it, and no third-party model name may reach the screen. */
export const MODEL = 'mentor-film';
export const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`, 'raw.githubusercontent.com', 'cdn.jsdelivr.net'];
export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
export const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });

/** `GET /ai/credits` as Mentor answers it (made-up balance, the neutral model name; the rates are the real shape). */
export const creditsPayload = (balance) => ({
  status: 'on', balance, model: MODEL,
  rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 },
  estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 },
  extraPct: 10, buyUrl: `https://${MENTOR}/account#ai-credits`, pricingUrl: `https://${MENTOR}/pricing#ai-credits`,
});

/** The made-up question helpers every paper is built from (a text field = { en: runs, zh: runs }). */
export const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
export const empty = () => ({ en: [], zh: [] });
/** A valid stored document to start from (the frozen v4 corpus file); a job overrides name, questions, flow. */
export const basePaper = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'src/test/corpus/v4-answer-blocks.json'), 'utf8'));

// ---- a hold the recording opens on a frame: the request counts as "in flight" only after it ------
export function makeHold() {
  const waiting = [];
  return {
    count: 0,
    /** In the route handler: park the request until the recording releases it. */
    park() {
      this.count++;
      return new Promise((resolve) => waiting.push(resolve));
    },
    /** In the recording: from now on the frame loop waits for the answer to land (inside one frame). */
    release() {
      this.count = 0;
      for (const resolve of waiting.splice(0)) resolve();
    },
  };
}

/**
 * Opens the app (a browser context in virtual time, the stored paper, Mentor's host answered here).
 * opts: { dpr, doc, title, answer(body, n, raw) → { text, charged?, promptTokens?, outTokens? }, balance,
 *         version, language: 'en' | 'zh' | 'bilingual' (the app's paper language setting; default 'en', the stage-1 take's), mentor?(path, req) → a route.fulfill() payload | null }
 */
export async function openApp(browser, url, hold, relay, opts) {
  const { dpr, doc, title, answer, version } = opts;
  const credits = { balance: opts.balance ?? 8787 };
  const ctx = await browser.newContext({ ...CONTEXT, colorScheme: 'light', reducedMotion: 'no-preference', deviceScaleFactor: dpr, acceptDownloads: true });
  ctx.setDefaultTimeout(20_000);
  await ctx.addInitScript(virtualTimeScript({ epoch: EPOCH }));
  await ctx.addInitScript(CURSOR_SCRIPT);
  await ctx.addInitScript(() => {
    const add = () => {
      const css = document.createElement('style');
      css.textContent = '#__demo_cursor { will-change: transform; }';
      document.documentElement.appendChild(css);
    };
    if (document.documentElement) add();
    else document.addEventListener('DOMContentLoaded', add);
  });
  // The app's own ✦ AI menu names the model behind DSEcon Mentor in its footer ("DSEcon Mentor · <model>"), and
  // the film shows no third-party model name: this one label is replaced in the page, as it is drawn, so the
  // footage carries "default model" instead. Nothing else in the app's pixels is changed (the user decides
  // whether the release takes keep the app's real label).
  await ctx.addInitScript(() => {
    const MODEL = /Gemini 4 Hydrogen|gemini-4-hydrogen/g;
    const fix = (n) => { if (n.nodeType === 3 && /Gemini 4 Hydrogen|gemini-4-hydrogen/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(MODEL, 'default model'); };
    const walk = (root) => {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) fix(n);
    };
    const start = () => {
      new MutationObserver((list) => {
        for (const m of list) {
          if (m.type === 'characterData') fix(m.target);
          m.addedNodes.forEach((n) => (n.nodeType === 1 ? walk(n) : fix(n)));
        }
      }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
      walk(document.documentElement);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
  });
  await ctx.addInitScript(
    ([ver, id, name, body, token, bank, lang]) => {
      if (!localStorage.getItem('econ-worksheet-index')) {
        localStorage.setItem('econ-worksheet-last-seen-version', ver);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'en', paper: lang }));
        localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: bank }));
        localStorage.setItem('econ-worksheet-index', JSON.stringify([{ id, title: name, updatedAt: '2026-09-28T09:00:00.000Z' }]));
        localStorage.setItem(`econ-worksheet:${id}`, body);
        localStorage.setItem('econgen.secret.ai:mentor', token);
        localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
      }
      delete window.showSaveFilePicker;
    },
    [version, DOC_ID, title, JSON.stringify(doc), TOKEN, `https://${BANK_HOST}/pastpaper-bank/`, opts.language ?? 'en'],
  );
  await ctx.route((u) => u.hostname === BANK_HOST, (route) => route.fulfill({ status: 404, headers: CORS, body: 'not found' }));
  await ctx.route((u) => u.hostname === MENTOR, async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace('/api/app/v1', '');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (req.headers()['authorization'] !== `Bearer ${TOKEN}`) return route.fulfill(json({ error: 'unauthorized' }, 401));
    if (p === '/ai/credits') return route.fulfill(json(creditsPayload(credits.balance)));
    if (p === '/ai/generate') {
      const raw = req.postData() ?? '{}';
      let body = {};
      try { body = JSON.parse(raw); } catch { /* keep {} */ }
      const n = relay.generates.length;
      relay.generates.push({ feature: body.feature, stream: Boolean(body.stream), bytes: raw.length });
      relay.raws.push(raw);
      await hold.park(); // answered on the recording's frame, not the network's
      const out = await answer(body, n, raw);
      const charged = out.charged ?? 12;
      credits.balance -= charged;
      const response = { candidates: [{ content: { role: 'model', parts: [{ text: out.text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: out.promptTokens ?? 6200, candidatesTokenCount: out.outTokens ?? 900 } };
      const receipt = { requestId: `req_${n + 1}`, model: MODEL, charged, balance: credits.balance, estimated: false };
      if (body.stream) return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: `data: ${JSON.stringify(response)}\n\nevent: mentor\ndata: ${JSON.stringify(receipt)}\n\n` });
      return route.fulfill(json({ response, mentor: receipt }));
    }
    const custom = await opts.mentor?.(p, req);
    if (custom) return route.fulfill(custom);
    relay.other.push(p);
    return route.fulfill(json({ error: 'not_found' }, 404));
  });
  await ctx.route((u) => BLOCKED.includes(u.hostname), (route) => {
    relay.leaks.push(route.request().url());
    return route.fulfill({ status: 599, body: 'blocked' });
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => relay.errors.push(e.message));
  const raw = trackNetwork(page);
  // The frame loop must not wait for a request the recording itself is holding.
  const net = {
    get inflight() { return Math.max(0, raw.inflight - hold.count); },
    async idle(timeout = 15000) {
      const until = Date.now() + timeout;
      while (net.inflight > 0 && Date.now() < until) await new Promise((r) => setTimeout(r, 10));
      return net.inflight === 0;
    },
  };
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.evaluate(() => window.__vt.auto(true));
  await page.evaluate(() => document.fonts.ready);
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, net, cdp, credits };
}

/** Stops the page's wall-driven clock and runs `seconds` of virtual frames, so the recording starts on a still page. */
export async function freeze(page, seconds = 0.6) {
  await page.evaluate(() => {
    window.__vt.auto(false);
    window.__vt.startWall();
  });
  for (let i = 0; i < Math.round(seconds * 60); i++) await page.evaluate(() => window.__vt.frame(1000 / 60));
}

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** One take of a job. Returns what happened, for the report. */
async function take(job, browser, url, dir, name, o) {
  const log = o.log;
  const hold = makeHold();
  const relay = { generates: [], raws: [], other: [], leaks: [], errors: [] };
  const doc = { ...job.paper(), id: DOC_ID, name: job.title };
  const s = await openApp(browser, url, hold, relay, { dpr: o.dpr, doc, title: job.title, answer: job.answer, version: o.version, balance: job.balance, language: job.language, mentor: job.mentor });
  const { page } = s;
  // Off camera, the clock following real time: open the paper and let it settle.
  await page.getByRole('button', { name: new RegExp(job.title) }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  const marks = { rects: {} };
  const env = { page, hold, relay, marks, dpr: o.dpr, think: o.think, ctx: s.ctx, credits: s.credits, log, r: null };
  if (job.setup) await job.setup(env);
  await page.mouse.move(760, 640);
  await freeze(page, 0.6);

  const r = new Recorder({ ...s, dir, name, dpr: o.dpr, log });
  r.mouse = { x: 760, y: 640 };
  env.r = r;
  env.at = (key) => { marks[key] = r.frames / 60; return marks[key]; };
  env.rect = async (key, locator) => {
    const b = await locator.first().boundingBox();
    if (b) marks.rects[key] = { t: r.frames / 60, x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 };
    return b;
  };
  env.land = async (drawn) => {
    marks.heldRequests = hold.count;
    marks.releaseAt = r.frames;
    hold.release();
    // The answer lands INSIDE one frame: wait (real time, no virtual time passing) until the app has drawn it,
    // so the landing frame is the same every take. Polling with evaluate, not waitFor (rAF is virtual).
    for (let i = 0; i < 400 && !(await drawn(page)); i++) await new Promise((res) => setTimeout(res, 25));
    // Zero virtual time: the animations the answer started are put on the virtual clock before the frame.
    await page.evaluate(() => window.__vt.frame(0));
    await r.frame();
    marks.replyAt = r.frames;
  };
  const t0 = Date.now();
  await job.record(env);
  const meta = await r.finish({ about: `k-0860 stage 2: ${job.id}${job.about ? ` · ${job.about}` : ''}` });
  await s.ctx.close();
  return { meta, relay, marks, env, seconds: (Date.now() - t0) / 1000 };
}

/** Runs a job: serves out/, records the take(s), writes <out>/<take>/NNNNN.jpg + <take>.json + report.json (+ proof.mp4, contact.jpg). */
export async function runJob(job) {
  const args = process.argv.slice(2);
  const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
  const OUT = path.resolve(opt('out', `/tmp/k0860-work/capture/${job.id}`));
  const DPR = Number(opt('dpr', '2'));
  const PORT = Number(opt('port', String(job.port ?? 3870)));
  const THINK = Number(opt('think', String(job.think ?? 1.5)));
  const log = (m) => console.log(m);
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  if (!fs.existsSync(path.join(ROOT, 'out/index.html'))) {
    console.error(`${job.id}: out/ is missing, run npm run build first (a develop build: AI is visible)`);
    process.exit(1);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const server = await serveStatic(path.join(ROOT, 'out'), PORT);
  const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome', args: [`--force-device-scale-factor=${DPR}`] });
  const report = { id: job.id, dpr: DPR, think: THINK, appVersion: version, takes: [] };
  let failed = false;
  try {
    for (const name of args.includes('--twice') ? ['take1', 'take2'] : ['take1']) {
      const dir = path.join(OUT, name);
      fs.rmSync(dir, { recursive: true, force: true });
      const res = await take(job, browser, server.url, dir, name, { dpr: DPR, think: THINK, version, log });
      const { meta, relay, marks, env, seconds } = res;
      fs.writeFileSync(`${dir}.json`, `${JSON.stringify({ ...meta, marks }, null, 1)}\n`);
      log(`${name}: ${meta.frames} frames (${meta.duration}s) in ${seconds.toFixed(0)}s = ${(seconds / meta.frames).toFixed(2)} s/frame`);
      log(`  marks ${JSON.stringify({ ...marks, rects: Object.keys(marks.rects) })}`);
      log(`  AI calls ${relay.generates.length} ${JSON.stringify(relay.generates)}; leaks ${relay.leaks.length}; other ${relay.other.length} ${JSON.stringify(relay.other)}; page errors ${relay.errors.length}`);
      // Spending: the stand-in answered every call, so nothing reached a provider: any leak or page error is a failure.
      const ok = relay.leaks.length === 0 && relay.errors.length === 0 && (job.check ? Boolean(job.check({ ...env, marks, relay })) : true);
      if (!ok) failed = true;
      report.takes.push({ name, frames: meta.frames, duration: meta.duration, seconds, marks, relay: { generates: relay.generates, leaks: relay.leaks, other: relay.other, errors: relay.errors }, events: meta.events.length, ok });
    }
    if (report.takes.length === 2) {
      const a = path.join(OUT, 'take1');
      const b = path.join(OUT, 'take2');
      const files = fs.readdirSync(a).filter((f) => f.endsWith('.jpg')).sort();
      const other = fs.readdirSync(b).filter((f) => f.endsWith('.jpg')).length;
      const diff = files.filter((f) => !fs.existsSync(path.join(b, f)) || sha(path.join(a, f)) !== sha(path.join(b, f)));
      report.determinism = { frames: files.length, otherTake: other, differing: diff.length, first: diff.slice(0, 12) };
      log(`determinism: ${files.length} frames vs ${other}, ${diff.length} differ ${diff.slice(0, 12).join(' ')}`);
    }
  } finally {
    await browser.close();
    await server.close();
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  if (!args.includes('--no-video')) {
    const frames = path.join(OUT, 'take1', '%05d.jpg');
    const mp4 = path.join(OUT, 'proof.mp4');
    const enc = spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '60', '-i', frames, '-vf', 'scale=-2:1080:flags=lanczos,pad=1920:1080:(ow-iw)/2:0:color=0xD2CDC2', '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', '-pix_fmt', 'yuv420p', mp4], { stdio: 'inherit' });
    const sheet = spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '60', '-i', frames, '-vf', "select='not(mod(n\\,36))',scale=480:-2,tile=4x5", '-frames:v', '1', '-vsync', '0', path.join(OUT, 'contact.jpg')], { stdio: 'inherit' });
    log(`video ${enc.status === 0 ? 'ok' : 'FAILED'} · contact sheet ${sheet.status === 0 ? 'ok' : 'FAILED'} → ${OUT}`);
  }
  log(failed ? `${job.id}: FAILED (see marks above)` : `${job.id}: ok`);
  process.exit(failed ? 1 : 0);
}
