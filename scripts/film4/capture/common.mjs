// k-1060 (film 4): the harness of the film's captures. It opens the REAL app (a release-flag build in out/) in Chrome with
// a made-up paper, answers DSEcon Mentor's AI in the browser's route (capture/ai-relay.mjs: a stand-in, a recorded real answer,
// or one live call to the DEV Mentor on this machine), and takes pictures of the app's own states.
//
// New in film 4: states, not clips. Film 1 to 3 recorded the app frame by frame; the pictures were small and the motion was
// whatever the app did. Film 4 takes one sharp still per state (one per keystroke for typing) with the boxes of what is in it
// (`rects`, measured in the page), and the film's own motion masks, moves and scales those real pixels (stage/lib/still.js).
//
// What is changed in the page, and nothing else: the label that names the model behind DSEcon Mentor is replaced as it is
// drawn (the film shows no model name), and HKEAA's marking scheme is taken out of the picker's past paper sheets (the user's
// decision in k-0860). The AI's own marking scheme stays, with the app's own "not HKEAA's" note.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { CONTEXT } from '../../demo/flow.mjs';
import { serveStatic } from '../../film/capture/server.mjs';
import { ASSETS } from '../paths.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
/** The app in the pictures: a build's out/ and package.json. This worktree's by default; FILM_APP=<worktree> takes another's. */
export const APP = path.resolve(process.env.FILM_APP ?? ROOT);
export const STILLS = path.join(ASSETS, 'stills');

/** The film's "now": Tuesday 29 September 2026, 10:24 in Hong Kong. */
export const EPOCH = Date.UTC(2026, 8, 29, 2, 24, 0);
export const MENTOR = 'dseconmentor.com';
export const BANK_HOST = 'bank.test';
export const TOKEN = 'dsm_film_proof_0123456789abcdef';
export const DOC_ID = 'film-proof';
/** A neutral stand-in model name: the app may show it, and no third-party model name may reach the screen. */
export const MODEL = 'mentor-film';
export const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`, 'raw.githubusercontent.com', 'cdn.jsdelivr.net'];
/**
 * What the pictures never show, checked on the page's visible text at every still: a model or company name, a web address or
 * e-mail, the developer build's own words, and what only preview builds have (Twin set, DRQ in the chat).
 */
export const FORBIDDEN = /gemini|hydrogen|helium|google|openai|gpt-?\d|claude|deepseek|qwen|https?:|www\.|\.com\b|@[a-z]+\.|trial kit|\bdevelop\b|twin set|\bDRQ from news\b/i;
export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
export const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });

export const creditsPayload = (balance) => ({
  status: 'on', balance, model: MODEL,
  rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 },
  estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 },
  extraPct: 10, buyUrl: `https://${MENTOR}/account#ai-credits`, pricingUrl: `https://${MENTOR}/pricing#ai-credits`,
});

/** A text field in both languages. */
export const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
/** A valid stored document to start from (the frozen v4 corpus file); the job overrides name, questions and flow. */
export const basePaper = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'src/test/corpus/v4-answer-blocks.json'), 'utf8'));

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function pollUntil(test, limitMs, stepMs = 40) {
  for (let ms = 0; ms < limitMs; ms += stepMs) {
    if (await test()) return true;
    await sleep(stepMs);
  }
  return Boolean(await test());
}

/** Every AI call is parked until releaseOne(), so each of the app's working states can be pictured before its answer lands. */
export function makeHold() {
  const waiting = [];
  return {
    park: () => new Promise((resolve) => waiting.push(resolve)),
    parked: () => waiting.length,
    releaseOne() {
      const resolve = waiting.shift();
      if (!resolve) return false;
      resolve();
      return true;
    },
  };
}

/** Serves the app and starts Chrome. Resolves { url, browser, version, close }. */
export async function startApp(port) {
  if (!fs.existsSync(path.join(APP, 'out/index.html'))) throw new Error(`${path.join(APP, 'out')} is missing: run the release-flag build there first`);
  const server = await serveStatic(path.join(APP, 'out'), port);
  const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome', args: ['--hide-scrollbars'] });
  const version = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')).version;
  return { url: server.url, browser, version, close: async () => { await browser.close(); await server.close(); } };
}

/**
 * Opens the app. opts: { dpr, viewport, doc, title, ai (makeAi()), bank (folder of the public past paper bank), seed (localStorage
 * of an earlier phase), relay, hold, uiLang }.
 */
export async function openApp(app, opts) {
  const { dpr, viewport, doc, title, ai, relay, hold, seed } = opts;
  const credits = { balance: ai.mode === 'stand-in' ? 487.4 : ai.startBalance };
  const ctx = await app.browser.newContext({ ...CONTEXT, viewport, colorScheme: 'light', reducedMotion: 'no-preference', deviceScaleFactor: dpr, acceptDownloads: true });
  ctx.setDefaultTimeout(20_000);
  // The date on screen is the film's, not today's; the clock itself runs normally.
  await ctx.addInitScript((epoch) => {
    const Real = Date;
    const off = epoch - Real.now();
    window.Date = class extends Real {
      constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); }
      static now() { return Real.now() + off; }
    };
  }, EPOCH);
  // The model behind DSEcon Mentor is not named in the film: that one label is replaced as it is drawn.
  await ctx.addInitScript(() => {
    const NAME = /Gemini(?: 4)? (?:Hydrogen|Helium)|gemini-(?:4-)?(?:hydrogen|helium)/g;
    const fix = (n) => { if (n.nodeType === 3 && n.nodeValue.search(NAME) >= 0) n.nodeValue = n.nodeValue.replace(NAME, 'default model'); };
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
  // HKEAA's marking scheme leaves the picker's past paper sheets as they are drawn (they sit in an open shadow root, set by
  // `innerHTML`): what carries the Answer colour, and a picture that follows it. `[data-long-draft]` (the AI's own) keeps its own.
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
    ([ver, id, name, body, token, bank, keys]) => {
      if (!localStorage.getItem('econ-worksheet-index')) {
        if (keys) for (const [k, v] of Object.entries(keys)) localStorage.setItem(k, v);
        else {
          localStorage.setItem('econ-worksheet-last-seen-version', ver);
          localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'en', paper: 'en' }));
          localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: bank }));
          localStorage.setItem('econ-worksheet-index', JSON.stringify([{ id, title: name, updatedAt: '2026-09-28T09:00:00.000Z' }]));
          localStorage.setItem(`econ-worksheet:${id}`, body);
          localStorage.setItem('econgen.secret.ai:mentor', token);
          localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
        }
      }
      delete window.showSaveFilePicker;
      delete window.showDirectoryPicker;
    },
    [app.version, DOC_ID, title, JSON.stringify(doc), TOKEN, `https://${BANK_HOST}/pastpaper-bank/`, seed ?? null],
  );
  const bankDir = opts.bank ? path.resolve(opts.bank) : null;
  await ctx.route((u) => u.hostname === BANK_HOST, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const rel = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/pastpaper-bank\//, '');
    const file = bankDir && path.resolve(bankDir, rel);
    if (!file || !file.startsWith(`${bankDir}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      relay.bankMisses.push(rel);
      return route.fulfill({ status: 404, headers: CORS, body: 'not found' });
    }
    relay.bank.push(rel);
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
      await hold.park();
      const got = ai.mode === 'stand-in' ? await opts.answer(body, n, raw) : await ai.generate({ raw, headers: req.headers(), n, body });
      if (got.error) {
        relay.errors.push(got.error);
        return route.fulfill(json({ error: 'film_relay' }, 502));
      }
      if (Number.isFinite(got.balance)) credits.balance = got.balance;
      return route.fulfill({ status: got.status, headers: CORS, contentType: got.contentType, body: got.text });
    }
    // Mentor's small reader (/ai/decide) and the notes list are not in the film's setup: the app falls back to its main reader.
    relay.other.push(`${req.method()} ${p}`);
    return route.fulfill(json({ error: 'not_found' }, 404));
  });
  await ctx.route((u) => BLOCKED.includes(u.hostname), (route) => {
    relay.leaks.push(route.request().url());
    return route.fulfill({ status: 599, body: 'blocked' });
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => relay.errors.push(e.message));
  await page.goto(app.url, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.getByRole('button', { name: new RegExp(title) }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1200);
  return { ctx, page, credits };
}

/** The app's hint "Click any text to type" and its notices are closed, as a teacher would. */
export async function dismissHint(page) {
  const hint = page.getByText('Click any text to type').first();
  if (await hint.count()) await hint.locator('xpath=ancestor::*[.//button][1]').locator('button').first().click({ timeout: 2000 }).catch(() => {});
  for (const c of await page.locator('[data-notice] button[aria-label="Dismiss notification"]').all()) await c.click({ timeout: 1500 }).catch(() => {});
  await page.waitForTimeout(250);
}
