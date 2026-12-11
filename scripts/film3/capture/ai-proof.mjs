// k-0860 stage 1: proof that the film's virtual-time capture can record the 1.0 ✦ Write chat on Zo,
// with a stand-in for Mentor's AI that answers on a FRAME count, so the thinking time is composed
// (n frames of the app's own working state) instead of left to the network. Rough footage, not a
// shipped clip. Made-up content only; nothing leaves the machine: Mentor's host is answered here,
// every provider host is blocked, and a request that escapes fails the run.
//
//   node scripts/film3/capture/ai-proof.mjs [--out=/tmp/k0860-work/capture/ai-proof] [--dpr=2]
//        [--port=3860] [--think=1.5] [--twice] [--no-video]
//
//   --think=S   seconds of the app's "working" state before the stand-in answers (frame-gated)
//   --twice     record the clip a second time and compare every frame's bytes (determinism)
//   Needs out/ (npm run build, a develop build: AI is visible), Chrome at /opt/google/chrome/chrome
//   (CHROME=… to override) and ffmpeg. Writes only under --out.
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

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = path.resolve(opt('out', '/tmp/k0860-work/capture/ai-proof'));
const DPR = Number(opt('dpr', '2'));
const PORT = Number(opt('port', '3860'));
const THINK = Number(opt('think', '1.5'));
const log = (m) => console.log(m);

/** The film's "now": Tuesday 29 September 2026, 10:24 in Hong Kong (as film v1/v2). */
const EPOCH = Date.UTC(2026, 8, 29, 2, 24, 0);
const MENTOR = 'dseconmentor.com';
const BANK_HOST = 'bank.test';
const TOKEN = 'dsm_film_proof_0123456789abcdef';
const DOC_ID = 'film-proof';
const TITLE = 'S4 Elasticity quiz';
const APP_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`, 'raw.githubusercontent.com', 'cdn.jsdelivr.net'];

// ---- the made-up paper: one finished MC, one empty MC to draft ----------------------------------
const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const empty = () => ({ en: [], zh: [] });
const base = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'src/test/corpus/v4-answer-blocks.json'), 'utf8'));
function paper() {
  return {
    ...base(),
    id: DOC_ID,
    name: TITLE,
    title: t(TITLE, 'S4 彈性小測'),
    questions: [
      {
        id: 'q1', type: 'mcq', marks: 1,
        blocks: [{ kind: 'paragraph', id: 'q1b', text: t('A taxi company raises its fares by 6% and the number of trips falls by 3%. The price elasticity of demand for its trips is', '一間的士公司把車資提高 6%，載客次數減少 3%。其載客服務的需求價格彈性為') }],
        options: ['0.5', '2', '3', '9'].map((x, i) => ({ id: `q1o${i}`, text: t(x) })),
        answerIndex: 0,
      },
      {
        id: 'q2', type: 'mcq', marks: 1,
        blocks: [{ kind: 'paragraph', id: 'q2b', text: empty() }],
        options: ['a', 'b', 'c', 'd'].map((id) => ({ id: `q2${id}`, text: empty() })),
        answerIndex: 0,
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'q1' }, { type: 'question', id: 'q2' }],
  };
}

/** What the stand-in AI writes for the empty question (an invented MC, both languages). */
const DRAFT = JSON.stringify({
  stem: { en: 'Which of the following will increase the demand for rice in Hong Kong?', zh: '下列哪項會令香港的白米需求增加？' },
  statements: [],
  options: [
    { en: 'A rise in household income, if rice is a normal good.', zh: '若白米是正常物品，家庭收入上升。' },
    { en: 'A fall in the price of rice.', zh: '白米價格下跌。' },
    { en: 'A rise in the cost of producing rice.', zh: '生產白米的成本上升。' },
    { en: 'A subsidy to rice farmers.', zh: '政府資助米農。' },
  ],
  answer: 0,
  explanation: { en: 'Rice is a normal good: a rise in income raises its demand.', zh: '白米是正常物品：收入上升令其需求增加。' },
  parts: [],
  summary: { en: 'Wrote a question on what shifts demand.', zh: '擬寫了一條關於需求移動因素的題目。' },
});
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
const CREDITS = { status: 'on', balance: 8787, model: 'gemini-4-hydrogen', rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 }, estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 }, extraPct: 10, buyUrl: `https://${MENTOR}/account#ai-credits`, pricingUrl: `https://${MENTOR}/pricing#ai-credits` };

// ---- a hold the recording opens on a frame: the request counts as "in flight" only after it ------
function makeHold() {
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

async function openApp(browser, url, hold, relay) {
  const ctx = await browser.newContext({ ...CONTEXT, colorScheme: 'light', reducedMotion: 'no-preference', deviceScaleFactor: DPR, acceptDownloads: true });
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
  const doc = paper();
  await ctx.addInitScript(
    ([version, id, title, body, token, bank]) => {
      if (!localStorage.getItem('econ-worksheet-index')) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'en', paper: 'both' }));
        localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: bank }));
        localStorage.setItem('econ-worksheet-index', JSON.stringify([{ id, title, updatedAt: '2026-09-28T09:00:00.000Z' }]));
        localStorage.setItem(`econ-worksheet:${id}`, body);
        localStorage.setItem('econgen.secret.ai:mentor', token);
        localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
      }
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, DOC_ID, TITLE, JSON.stringify(doc), TOKEN, `https://${BANK_HOST}/pastpaper-bank/`],
  );
  await ctx.route((u) => u.hostname === BANK_HOST, (route) => route.fulfill({ status: 404, headers: CORS, body: 'not found' }));
  await ctx.route((u) => u.hostname === MENTOR, async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace('/api/app/v1', '');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (req.headers()['authorization'] !== `Bearer ${TOKEN}`) return route.fulfill(json({ error: 'unauthorized' }, 401));
    if (p === '/ai/credits') return route.fulfill(json(CREDITS));
    if (p === '/ai/generate') {
      const raw = req.postData() ?? '{}';
      let body = {};
      try { body = JSON.parse(raw); } catch { /* keep {} */ }
      relay.generates.push({ feature: body.feature, stream: Boolean(body.stream), bytes: raw.length });
      relay.raws.push(raw);
      await hold.park(); // answered on the recording's frame, not the network's
      const response = { candidates: [{ content: { role: 'model', parts: [{ text: DRAFT }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 6200, candidatesTokenCount: 900 } };
      const receipt = { requestId: `req_${relay.generates.length}`, model: 'gemini-4-hydrogen', charged: 12, balance: 8775, estimated: false };
      if (body.stream) return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: `data: ${JSON.stringify(response)}\n\nevent: mentor\ndata: ${JSON.stringify(receipt)}\n\n` });
      return route.fulfill(json({ response, mentor: receipt }));
    }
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
  return { ctx, page, net, cdp };
}

async function freeze(page, seconds = 0.6) {
  await page.evaluate(() => {
    window.__vt.auto(false);
    window.__vt.startWall();
  });
  for (let i = 0; i < Math.round(seconds * 60); i++) await page.evaluate(() => window.__vt.frame(1000 / 60));
}

/** One take of the clip. Returns what happened, for the report. */
async function take(browser, url, dir, name) {
  const hold = makeHold();
  const relay = { generates: [], raws: [], other: [], leaks: [], errors: [] };
  const s = await openApp(browser, url, hold, relay);
  const { page } = s;
  // Off camera, the clock following real time: open the paper and let it settle.
  await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  await page.mouse.move(760, 640);
  await freeze(page, 0.6);

  const r = new Recorder({ ...s, dir, name, dpr: DPR, log });
  r.mouse = { x: 760, y: 640 };
  const q2 = page.locator('#print-root [data-question-id="q2"]').first();
  const chip = page.locator('#print-root [data-question-ai="q2"]').first();
  const writeRow = page.locator('[data-verb="write.chat"]').first();
  const pane = page.locator('aside [data-write-panel]:has([data-question-draft="q2"])');
  const marks = {};
  const t0 = Date.now();

  await r.hold(0.4);
  await r.click(q2, { fx: 0.5, fy: 0.5, dur: 0.6, label: 'select the empty question' });
  await r.hold(0.5);
  marks.chipVisible = (await chip.count()) === 1;
  await r.click(chip, { dur: 0.5, label: '✦ AI' });
  await r.hold(0.6);
  marks.menuHasWriteRow = (await writeRow.count()) === 1;
  await r.click(writeRow, { dur: 0.45, label: 'Write with AI…' });
  await r.hold(0.7);
  marks.paneOpen = (await pane.count()) === 1;
  await r.click(pane.locator('[data-chat-input]'), { dur: 0.5, label: 'composer' });
  await r.type('A harder one, on what shifts the demand for rice', { cps: 22 });
  await r.hold(0.35);
  marks.sendAt = r.frames;
  await r.click(pane.locator('[data-chat-send]'), { dur: 0.45, label: 'Send' });
  // The app's own working state, THINK seconds of it; then the answer lands inside one frame.
  await r.hold(THINK);
  marks.heldRequests = hold.count;
  marks.workingShown = (await page.locator('[data-turn="ai"][data-status="working"]').count()) > 0;
  marks.releaseAt = r.frames;
  hold.release();
  // The answer lands INSIDE one frame: wait (real time, no virtual time passing) until the app has drawn
  // it, so the landing frame is the same every take. Polling with evaluate, not waitFor (rAF is virtual).
  const drawn = () => page.evaluate(() => !document.querySelector('[data-turn="ai"][data-status="working"]') && Boolean(document.querySelector('[data-proposal="draft"] [data-draft-preview="mc"]')));
  for (let i = 0; i < 400 && !(await drawn()); i++) await new Promise((res) => setTimeout(res, 25));
  // Zero virtual time: the animations the answer started are put on the virtual clock before the frame.
  await page.evaluate(() => window.__vt.frame(0));
  await r.frame();
  marks.workingGone = (await page.locator('[data-turn="ai"][data-status="working"]').count()) === 0;
  marks.proposalShown = (await pane.locator('[data-proposal="draft"] [data-draft-preview="mc"]').count()) === 1;
  await r.hold(1.2);
  await r.click(pane.locator('[data-chat-accept]').last(), { dur: 0.5, label: 'Accept' });
  await r.hold(1.4);
  marks.questionFilled = await page.evaluate((id) => {
    try { return JSON.parse(localStorage.getItem(`econ-worksheet:${id}`) ?? '{}').questions?.[1]?.options?.[0]?.text?.en?.length > 0; } catch { return false; }
  }, DOC_ID);
  const meta = await r.finish({ about: 'k-0860 proof: ✦ Write drafts the empty MC; Accept writes it' });
  await s.ctx.close();
  const seconds = (Date.now() - t0) / 1000;
  return { meta, relay, marks, seconds };
}

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// ---- main ---------------------------------------------------------------------------------------
if (!fs.existsSync(path.join(ROOT, 'out/index.html'))) {
  console.error('ai-proof: out/ is missing, run npm run build first');
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });
const server = await serveStatic(path.join(ROOT, 'out'), PORT);
const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome', args: [`--force-device-scale-factor=${DPR}`] });
const report = { dpr: DPR, think: THINK, appVersion: APP_VERSION, takes: [] };
let failed = false;
try {
  for (const name of args.includes('--twice') ? ['take1', 'take2'] : ['take1']) {
    const dir = path.join(OUT, name);
    fs.rmSync(dir, { recursive: true, force: true });
    const res = await take(browser, server.url, dir, name);
    const { meta, relay, marks, seconds } = res;
    // The clip's own metadata in the store's format (<path>.json beside <path>/NNNNN.jpg): film 3's
    // stage reads it (fps, frames, events, the take's `marks` = the frame numbers of its moments).
    fs.writeFileSync(`${dir}.json`, `${JSON.stringify({ ...meta, marks }, null, 1)}\n`);
    log(`${name}: ${meta.frames} frames (${meta.duration}s) in ${seconds.toFixed(0)}s = ${(seconds / meta.frames).toFixed(2)} s/frame`);
    log(`  marks ${JSON.stringify(marks)}`);
    log(`  AI calls ${relay.generates.length} ${JSON.stringify(relay.generates)}; leaks ${relay.leaks.length}; other ${relay.other.length}; page errors ${relay.errors.length}`);
    if (relay.leaks.length || relay.other.length || relay.errors.length || relay.generates.length !== 1) failed = true;
    if (!(marks.chipVisible && marks.menuHasWriteRow && marks.paneOpen && marks.workingShown && marks.workingGone && marks.proposalShown && marks.questionFilled)) failed = true;
    report.takes.push({ name, frames: meta.frames, duration: meta.duration, seconds, marks, relay: { generates: relay.generates, leaks: relay.leaks, other: relay.other, errors: relay.errors }, events: meta.events.length });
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
log(failed ? 'ai-proof: FAILED (see marks above)' : 'ai-proof: ok');
process.exit(failed ? 1 : 0);
