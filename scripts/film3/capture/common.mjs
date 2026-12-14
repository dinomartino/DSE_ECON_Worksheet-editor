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
//        [--think=1.5] [--twice] [--no-video] [--ai=stand-in|live|replay] [--again] [--max-calls=4]
//        [--max-credits=60] [--budget=400] [--fixture=<file>] [--show-balance=N]
//        [--paper=<paper-final.json>] [--balance=N] [--bank=<dir>] [--dry-frames]   (v2: see the options' comment in runJob)
//
// Stage 3 (k-0860): the answers come from `--ai=`: the job's own made-up `answer()` (stand-in, the default, no
// credit), the DEV Mentor on this machine (live: paid in dev credits, ledgered, saved to <out>/fixture.json), or a
// saved live take (replay: capture/fixtures/<id>.json, free; `--show-balance=N` makes the credits chip start at N and the
// fixture's balances follow by the same difference, for takes recorded out of order on one account). See capture/ai-relay.mjs. `FILM_APP=<worktree>`
// records the out/ of another worktree's build (the final takes: a release-flag build of develop) instead of this
// one's; its package.json version is the app version the take starts with.
//
// `env` = { page, r, hold, relay, marks, dpr, think, ctx, ai, land(drawn), rect(name, locator), at(name) }:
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
import { makeAi, pollUntil } from './ai-relay.mjs';
import { ASSETS } from '../paths.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
/** The app under recording: a build's out/ and package.json. This worktree's by default; FILM_APP=<worktree> records another's. */
export const APP = path.resolve(process.env.FILM_APP ?? ROOT);

/** The film's "now": Tuesday 29 September 2026, 10:24 in Hong Kong (as film v1/v2/ai-proof). */
export const EPOCH = Date.UTC(2026, 8, 29, 2, 24, 0);
export const MENTOR = 'dseconmentor.com';
export const BANK_HOST = 'bank.test';
export const TOKEN = 'dsm_film_proof_0123456789abcdef';
export const DOC_ID = 'film-proof';
/** A neutral stand-in model name: the app may show it, and no third-party model name may reach the screen. */
export const MODEL = 'mentor-film';
export const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`, 'raw.githubusercontent.com', 'cdn.jsdelivr.net'];
/**
 * What the film's pictures never show (checked on the page's visible text at the start, when each answer lands and at the
 * end of every take): a third-party model or company name, a web address or e-mail, the developer build's own words
 * ("develop", "trial kit") and the encrypted cloud (not in a release build). A hit fails the take.
 */
export const FORBIDDEN = /gemini|hydrogen|google|openai|gpt-?\d|claude|deepseek|qwen|https?:|www\.|\.com\b|@[a-z]+\.|trial kit|\bdevelop\b|\bcloud\b/i;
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
    /** True from release() to close(): a call the page makes meanwhile (the app's next step of the same answer) is not parked. */
    open: false,
    /** Step mode (v2, a flow of several calls such as the Studio's pick, write and solve): EVERY call is parked until releaseOne(). */
    steps: false,
    /** In the route handler: park the request until the recording releases it. */
    park() {
      if (this.open && !this.steps) return Promise.resolve();
      this.count++;
      return new Promise((resolve) => waiting.push(resolve));
    },
    /** How many calls are parked right now. */
    parked: () => waiting.length,
    /** Step mode: lets the oldest parked call go (the others stay). False when none is parked. */
    releaseOne() {
      const resolve = waiting.shift();
      if (!resolve) return false;
      this.count = Math.max(0, this.count - 1);
      resolve();
      return true;
    },
    /** In the recording: from now on the frame loop waits for the answer to land (inside one frame). */
    release() {
      this.count = 0;
      this.open = true;
      for (const resolve of waiting.splice(0)) resolve();
    },
    /** The answer has landed: the next call the page makes is parked again. */
    close() {
      this.open = false;
    },
  };
}

/**
 * Opens the app (a browser context in virtual time, the stored paper, Mentor's host answered here).
 * opts: { dpr, doc, title, answer(body, n, raw) → { text, charged?, promptTokens?, outTokens? }, balance,
 *         version, language: 'en' | 'zh' | 'bilingual' (the app's paper language setting; default 'en', the stage-1 take's), mentor?(path, req) → a route.fulfill() payload | null,
 *         ai (capture/ai-relay.mjs makeAi(): live and replay takes get their answers from it, `answer` is then unused) }
 */
export async function openApp(browser, url, hold, relay, opts) {
  const { dpr, doc, title, answer, version } = opts;
  const ai = opts.ai ?? { mode: 'stand-in' };
  const credits = { balance: ai.mode === 'replay' ? ai.startBalance : (opts.balance ?? 8787) };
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
  // HKEAA's marking scheme is not shown (the user's decision 4, k-0860 v2). The Past paper picker draws a long question as
  // its Teacher sheet: the exam's question with HKEAA's marking scheme under each part, in the Answer colour (#4A30C2),
  // plus the scheme's model diagram (a plain picture between two scheme lines). The sheet is drawn into an open shadow
  // root by setting `innerHTML`; that one setter is wrapped here so every past paper sheet comes out WITHOUT the scheme:
  // the elements that carry the Answer colour and a picture that follows one are removed from the sheet as it is drawn
  // (before any frame is painted). The question's own text, tables and pictures stay. Only the AI's own draft card
  // (`[data-long-draft]`, a marking scheme written by the AI and labelled so) keeps its scheme.
  // `window.__scheme` counts what was done (sheets drawn, elements removed, ink left = 0) for the job's marks.
  await ctx.addInitScript(() => {
    const desc = Object.getOwnPropertyDescriptor(ShadowRoot.prototype, 'innerHTML');
    if (!desc || !desc.set) return;
    const INK = /#4a30c2/i;
    const stats = (window.__scheme = { sheets: 0, removed: 0, inkLeft: 0, errors: 0 });
    const isSpacer = (n) => n.tagName === 'P' && !(n.textContent ?? '').trim() && !n.querySelector('img,svg,table');
    const redact = (root) => {
      if (root.host?.closest?.('[data-long-draft]')) return;
      const sheet = root.querySelector('.sheet');
      if (!sheet) return;
      stats.sheets += 1;
      let afterInk = false;
      const out = [];
      for (const c of sheet.children) {
        if (isSpacer(c)) continue;
        if (INK.test(c.outerHTML)) { out.push(c); afterInk = true; } else if (afterInk && c.querySelector('img,svg,table')) out.push(c);
        else afterInk = false;
      }
      for (const c of out) c.remove();
      stats.removed += out.length;
      stats.inkLeft += (root.innerHTML.match(/#4a30c2/gi) ?? []).length;
    };
    Object.defineProperty(ShadowRoot.prototype, 'innerHTML', {
      ...desc,
      set(value) {
        desc.set.call(this, value);
        try { redact(this); } catch { stats.errors += 1; }
      },
    });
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
  // The Past paper bank: `opts.bank` = a folder holding the PUBLIC bank's files (manifest.json, topics/, lq/; capture/fetch-bank.mjs
  // copies them); the page's `https://bank.test/pastpaper-bank/<file>` is answered from it. Without one the bank is 404 (the
  // earlier jobs never open it). What was served (and what was asked for but missing) goes to relay.bank / relay.bankMisses.
  const bankDir = opts.bank ? path.resolve(opts.bank) : null;
  await ctx.route((u) => u.hostname === BANK_HOST, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (!bankDir) return route.fulfill({ status: 404, headers: CORS, body: 'not found' });
    const rel = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/pastpaper-bank\//, '');
    const file = path.resolve(bankDir, rel);
    if (!file.startsWith(`${bankDir}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      (relay.bankMisses ??= []).push(rel);
      return route.fulfill({ status: 404, headers: CORS, body: 'not found' });
    }
    (relay.bank ??= []).push(rel);
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: fs.readFileSync(file) });
  });
  await ctx.route((u) => u.hostname === MENTOR, async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace('/api/app/v1', '');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (req.headers()['authorization'] !== `Bearer ${TOKEN}`) return route.fulfill(json({ error: 'unauthorized' }, 401));
    if (p === '/ai/credits') {
      if (ai.mode === 'stand-in') return route.fulfill(json(creditsPayload(credits.balance)));
      try { return route.fulfill(json(await ai.credits(credits.balance))); } catch (e) {
        relay.errors.push(`credits: ${String(e?.name ?? e)}`);
        return route.fulfill(json({ error: 'film_relay' }, 502));
      }
    }
    if (p === '/ai/generate') {
      const raw = req.postData() ?? '{}';
      let body = {};
      try { body = JSON.parse(raw); } catch { /* keep {} */ }
      const n = relay.generates.length;
      relay.generates.push({ feature: body.feature, stream: Boolean(body.stream), bytes: raw.length });
      relay.raws.push(raw);
      await hold.park(); // answered on the recording's frame, not the network's
      if (ai.mode !== 'stand-in') {
        // Live: the dev Mentor's real answer (one call, in real time while the page's virtual clock stands still).
        // Replay: the saved answer of the same call.
        const got = await ai.generate({ raw, headers: req.headers(), n, body });
        if (got.error) {
          relay.errors.push(got.error);
          return route.fulfill(json({ error: 'film_relay' }, 502));
        }
        if (Number.isFinite(got.balance)) credits.balance = got.balance;
        return route.fulfill({ status: got.status, headers: CORS, contentType: got.contentType, body: got.text });
      }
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
  const relay = { generates: [], raws: [], other: [], leaks: [], errors: [], bank: [], bankMisses: [] };
  // --paper=<file>: start from a paper an earlier take ended with (v2 chains its takes: <out>/paper-final.json); else the job's own.
  const doc = { ...(o.paperFile ? JSON.parse(fs.readFileSync(o.paperFile, 'utf8')) : job.paper()), id: DOC_ID, name: job.title };
  const ai = await makeAi({ ...o.ai, jobId: job.id, take: name, model: MODEL, mentorHost: MENTOR });
  const s = await openApp(browser, url, hold, relay, { dpr: o.dpr, doc, title: job.title, answer: job.answer, version: o.version, balance: o.balance ?? job.balance, language: job.language, mentor: job.mentor, ai, bank: job.bank === false ? null : (o.bank ?? job.bank) });
  const { page } = s;
  // Off camera, the clock following real time: open the paper and let it settle.
  await page.getByRole('button', { name: new RegExp(job.title) }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  const marks = { rects: {} };
  const env = { page, hold, relay, marks, dpr: o.dpr, think: o.think, ctx: s.ctx, credits: s.credits, ai, log, r: null };
  if (job.setup) await job.setup(env);
  await page.mouse.move(760, 640);
  await freeze(page, 0.6);

  const r = new Recorder({ ...s, dir, name, dpr: o.dpr, log, dryRun: Boolean(o.dryFrames) }); // --dry-frames: the whole choreography in virtual time, no screenshots (a logic check, minutes faster)
  r.mouse = { x: 760, y: 640 };
  env.r = r;
  env.at = (key) => { marks[key] = r.frames / 60; return marks[key]; };
  env.rect = async (key, locator) => {
    const b = await locator.first().boundingBox();
    if (b) marks.rects[key] = { t: r.frames / 60, x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 };
    return b;
  };
  marks.screenText = [];
  marks.bankText = [];
  env.scanText = async (where) => {
    // The app's own words are checked; a Past paper question's words are the exam's (a question may say "develop"), so the
    // reference cards' text is checked apart and only reported (marks.bankText): a person reads it.
    const found = await page.evaluate((src) => {
      const re = () => new RegExp(src, 'ig');
      const cards = [...document.querySelectorAll('[data-reference-card], [data-paper-card], [data-long-sheet]')];
      const inCards = cards.map((c) => c.innerText ?? '').join(' ').match(re()) ?? [];
      const before = cards.map((c) => c.style.display);
      cards.forEach((c) => { c.style.display = 'none'; });
      const chrome = document.body.innerText.match(re()) ?? [];
      cards.forEach((c, i) => { c.style.display = before[i]; });
      return { chrome: chrome.slice(0, 5), inCards: inCards.slice(0, 5) };
    }, FORBIDDEN.source);
    if (found.chrome.length) marks.screenText.push({ where, hit: found.chrome });
    if (found.inCards.length) marks.bankText.push({ where, hit: found.inCards });
  };
  /**
   * Step mode (v2): for a flow of SEVERAL AI calls (the Studio's pick, write, solve) every call is parked until the recording
   * lets it go, so each call's waiting is composed and each answer lands on one frame. step() records frames until a call is
   * parked, then `wait` more seconds (a number, or (feature, now) → seconds; the app's own working state), releases that one call and waits (real time, no virtual
   * time passes) until the page has drawn its answer: the NEXT call is parked, or `drawn(page)`, or `done(page)` (the run is
   * over). Then one zero-time frame. marks[`${name}Parked`/`Release`/`Lands`] = clip seconds. Returns true when the run is over.
   */
  env.step = async ({ name, wait = 1.3, drawn, done, arriveSecs = 8 }) => {
    hold.steps = true;
    let n = 0;
    while (hold.parked() === 0) {
      await r.frame();
      if (done && n % 30 === 0 && (await done(page))) return true; // the run ended without another call
      if (++n > arriveSecs * 60) throw new Error(`step ${name}: no AI call arrived within ${arriveSecs} s`);
    }
    marks[`${name}Parked`] = r.frames / 60;
    marks[`${name}Feature`] = relay.generates.at(-1)?.feature ?? null;
    // `wait` may be a function (feature, now) → seconds: the job times a call by what it is (the last call lands on the music's lift).
    const secs = typeof wait === 'function' ? wait(marks[`${name}Feature`], r.frames / 60) : wait;
    for (let i = 0, k = Math.round(secs * 60); i < k; i++) await r.frame();
    marks[`${name}Release`] = r.frames / 60;
    hold.releaseOne();
    const limit = ai.mode === 'live' ? 300_000 : ai.mode === 'replay' ? 30_000 : 10_000;
    const ok = await pollUntil(async () => hold.parked() > 0 || (drawn ? await drawn(page) : false) || (done ? await done(page) : false), limit);
    if (!ok) marks.landTimedOut = true;
    await page.evaluate(() => window.__vt.frame(0));
    await r.frame();
    marks[`${name}Lands`] = r.frames / 60;
    marks.replyAt = r.frames;
    await env.scanText(`step ${name} at ${r.frames}`);
    return done ? Boolean(await done(page)) : false;
  };
  env.land = async (drawn) => {
    marks.heldRequests = hold.count;
    marks.releaseAt = r.frames;
    hold.release();
    // The answer lands INSIDE one frame: wait (real time, no virtual time passing) until the app has drawn it,
    // so the landing frame is the same every take. Polling with evaluate, not waitFor (rAF is virtual). A live
    // answer takes the dev Mentor's real time (seconds; the page's clock stands still meanwhile), so it waits longer.
    const drawnInTime = await pollUntil(() => drawn(page), ai.mode === 'live' ? 300_000 : ai.mode === 'replay' ? 30_000 : 10_000);
    hold.close();
    if (!drawnInTime) marks.landTimedOut = true;
    // Zero virtual time: the animations the answer started are put on the virtual clock before the frame.
    await page.evaluate(() => window.__vt.frame(0));
    await r.frame();
    marks.replyAt = r.frames;
    await env.scanText(`reply at ${r.frames}`);
  };
  // A picture of the page as it is now (PNG, outside the clip): `<out>/debug-<name>.png`, for a take that fails or a step to look at.
  env.debugShot = async (n) => {
    const shot = await r.cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
    fs.writeFileSync(path.join(path.dirname(dir), `debug-${n}.png`), Buffer.from(shot.data, 'base64'));
  };
  await env.scanText('start');
  const t0 = Date.now();
  try {
    try {
      await job.record(env);
    } catch (e) {
      await env.debugShot('failure').catch(() => {});
      log(`record() failed at ${(r.frames / 60).toFixed(2)} s: ${String(e?.message ?? e).split('\n')[0]}`);
      throw e;
    }
    await env.scanText('end');
    // The paper as the take leaves it: the next take of a chain starts from it (--paper=<this file>). A stored document only.
    // The app's save-on-leave (src/components/editor/saveOnLeave.ts) writes what autosave's 1.2 s pause has not written yet: a take that ends
    // within a second of its last edit still hands the next take the paper as the teacher left it.
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const finalDoc = await page.evaluate((id) => localStorage.getItem(`econ-worksheet:${id}`), DOC_ID);
    if (finalDoc) fs.writeFileSync(path.join(path.dirname(dir), 'paper-final.json'), finalDoc);
    marks.finalBalance = s.credits.balance;
  } finally {
    // What a live take paid for is kept even when the take then fails (a broken step after the answer): the retake
    // replays it (--ai=replay --fixture=<out>/fixture.json) instead of paying again.
    if (ai.mode === 'live' && ai.state.calls.length) {
      const file = path.join(path.dirname(dir), 'fixture.json');
      const text = `${JSON.stringify(ai.fixture(), null, 1)}\n`;
      if (ai.holdsSecret(text)) throw new Error('the fixture would carry a token: not written');
      fs.writeFileSync(file, text);
      log(`fixture: ${ai.state.calls.length} answers → ${file}`);
    }
  }
  const meta = await r.finish({ about: `k-0860 ${ai.mode === 'stand-in' ? 'stage 2' : 'stage 3'}: ${job.id}${job.about ? ` · ${job.about}` : ''}` });
  await s.ctx.close();
  const aiSummary = await ai.finish();
  return { meta, relay, marks, env, ai, aiSummary, seconds: (Date.now() - t0) / 1000 };
}

/**
 * Did the take make the AI calls the job expects? Stand-in: exactly `features`, in order (none given: one or more).
 * Live: at least `features` as a subsequence of the calls (none given: one or more) and no call refused or failed.
 * Replay: exactly the calls the fixture recorded.
 */
export function callsOk({ relay, ai }, features) {
  const seen = relay.generates.map((g) => g.feature);
  if (ai?.mode === 'replay') return seen.length === ai.features.length && ai.features.every((f, i) => seen[i] === f) && ai.failed() === 0;
  if (ai?.mode === 'live') {
    if (ai.failed() > 0) return false;
    if (!features) return seen.length >= 1;
    let i = 0;
    for (const f of seen) if (f === features[i]) i++;
    return i === features.length;
  }
  return features ? seen.length === features.length && features.every((f, i) => seen[i] === f) : seen.length >= 1;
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
  const mode = opt('ai', 'stand-in');
  // v2 options: --paper=<json> start from an earlier take's paper-final.json; --balance=<n> the credits chip of a take with no live call
  // (stand-in); --bank=<dir> the Past paper bank's files (default: the store's assets/bank, see fetch-bank.mjs); --dry-frames no screenshots.
  const paperFile = opt('paper') === undefined ? undefined : path.resolve(opt('paper'));
  const balance = opt('balance') === undefined ? undefined : Number(opt('balance'));
  const storeBank = path.join(ASSETS, 'bank');
  const bank = opt('bank') !== undefined ? path.resolve(opt('bank')) : fs.existsSync(path.join(storeBank, 'manifest.json')) ? storeBank : null;
  const dryFrames = args.includes('--dry-frames');
  const ai = {
    mode,
    again: args.includes('--again'),
    maxCalls: opt('max-calls') === undefined ? undefined : Number(opt('max-calls')),
    maxCredits: opt('max-credits') === undefined ? undefined : Number(opt('max-credits')),
    budget: opt('budget') === undefined ? undefined : Number(opt('budget')),
    fixturePath: opt('fixture') === undefined ? undefined : path.resolve(opt('fixture')),
    startBalance: opt('show-balance') === undefined ? undefined : Number(opt('show-balance')),
  };
  if (mode === 'live' && args.includes('--twice')) {
    console.error(`${job.id}: --twice with --ai=live would pay twice; record once, then --ai=replay --twice`);
    process.exit(2);
  }
  const version = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')).version;
  if (!fs.existsSync(path.join(APP, 'out/index.html'))) {
    console.error(`${job.id}: ${path.join(APP, 'out')} is missing, run the build there first (AI must be visible)`);
    process.exit(1);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const server = await serveStatic(path.join(APP, 'out'), PORT);
  const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome', args: [`--force-device-scale-factor=${DPR}`] });
  const report = { id: job.id, dpr: DPR, think: THINK, appVersion: version, app: path.relative(ROOT, APP) || '.', aiMode: mode, takes: [] };
  let failed = false;
  try {
    for (const name of args.includes('--twice') ? ['take1', 'take2'] : ['take1']) {
      const dir = path.join(OUT, name);
      fs.rmSync(dir, { recursive: true, force: true });
      const res = await take(job, browser, server.url, dir, name, { dpr: DPR, think: THINK, version, log, ai, paperFile, balance, bank, dryFrames });
      const { meta, relay, marks, env, seconds, aiSummary } = res;
      fs.writeFileSync(`${dir}.json`, `${JSON.stringify({ ...meta, marks }, null, 1)}\n`);
      log(`${name}: ${meta.frames} frames (${meta.duration}s) in ${seconds.toFixed(0)}s = ${(seconds / meta.frames).toFixed(2)} s/frame`);
      log(`  marks ${JSON.stringify({ ...marks, rects: Object.keys(marks.rects) })}`);
      log(`  AI calls ${relay.generates.length} ${JSON.stringify(relay.generates)}; leaks ${relay.leaks.length}; other ${relay.other.length} ${JSON.stringify(relay.other)}; page errors ${relay.errors.length} ${JSON.stringify(relay.errors.slice(0, 3))}`);
      if (relay.bank.length || relay.bankMisses.length) log(`  Past paper bank: ${relay.bank.length} files served, ${relay.bankMisses.length} missing ${JSON.stringify(relay.bankMisses.slice(0, 5))}`);
      if (marks.bankText?.length) log(`  words a person must read (in the exam's own text, not the app's): ${JSON.stringify(marks.bankText)}`);
      if (mode !== 'stand-in') log(`  AI ${mode}: ${JSON.stringify(aiSummary)}`);
      // Spending: a stand-in answered every call, so nothing reached a provider; a live take paid only through the ledger.
      // Any leak, page error or answer that did not land is a failure.
      const ok = relay.leaks.length === 0 && relay.errors.length === 0 && !marks.landTimedOut && marks.screenText.length === 0 && (job.check ? Boolean(job.check({ ...env, marks, relay })) : true);
      if (!ok) failed = true;
      report.takes.push({ name, frames: meta.frames, duration: meta.duration, seconds, marks, relay: { generates: relay.generates, leaks: relay.leaks, other: relay.other, errors: relay.errors }, ai: aiSummary, events: meta.events.length, ok });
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
