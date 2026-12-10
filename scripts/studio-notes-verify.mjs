import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { reply } from './ai-mock-server.mjs';
import { startBankServer } from './studio-verify-kit.mjs';

/**
 * "Use my notes" in the ✦ Write tab's studio chat (k-0819, u-prf5), in a browser, against a
 * stand-in DSEcon Mentor (nothing leaves the machine; every provider host is blocked). The
 * stand-in answers like `ai-mock-server.mjs` (the studio's pick, write and solve), wrapped as
 * Mentor's `/ai/generate` reply.
 *
 *   on   `/ai/credits` says `grounding: { status: "on" }`: the switch shows in the 擬題 / Write
 *        composer beside Send, on, the same switch as Draft this question (k-0812); 44 px tall on
 *        touch; on the iPhone it and Send stay in view with the keyboard up. A request sent with
 *        it on: the drafting request (`studio.write`) carries `grounding: { query, keyPoints }`,
 *        the pick and the solve carry none, and the reply says "Grounded in your notes (3)".
 *        Switched off: the next request carries no `grounding` at all and no line shows.
 *   none `/ai/credits` has no `grounding` (every teacher today): no switch, nothing sent.
 *   desk `desktop_only`: no switch.
 *
 * Mac (1440) in English and 中文, iPad (1024, touch), Split View (678, touch), iPhone (390,
 * touch). Shots to --out.
 *
 *   npx next dev -p 3819
 *   node scripts/studio-notes-verify.mjs [--url=http://localhost:3819] [--out=/home/workspace/Outbox/k-0819/shots] [--bank-port=8819] [--only=mac,zh,ipad,split,iphone,none,desk]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3819');
const OUT = opt('out', '/home/workspace/Outbox/k-0819/shots');
const BANK_PORT = Number(opt('bank-port', '8819'));
const BANK = `http://localhost:${BANK_PORT}/`;
const ONLY = opt('only', 'mac,zh,ipad,split,iphone,none,desk').split(',');
mkdirSync(OUT, { recursive: true });

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TOKEN = 'dsm_studio_notes_verify_0123456789';
const MENTOR = 'dseconmentor.com';
const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope.aliyuncs.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`];
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// ---- a paper "Quiz: Topic A" with one tagged question (as in the user's screenshot) ----

const runs = (text) => (text ? [{ text }] : []);
const bi = (en, zh) => ({ en: runs(en), zh: runs(zh) });
const NOW = '2026-12-10T00:00:00.000Z';
const Q = {
  id: 'sn-q1',
  type: 'mcq',
  blocks: [{ kind: 'paragraph', id: 'sn-q1-b', text: bi('Which of the following is a free good?', '以下哪項是免費物品？') }],
  marks: 1,
  options: [['Sea water in the ocean', '海洋中的海水'], ['A free newspaper', '免費報章'], ['Public library books', '公共圖書館的書'], ['Free school lunch', '免費學校午餐']].map(([en, zh], i) => ({ id: `sn-q1-o${i}`, text: bi(en, zh) })),
  answerIndex: 0,
  tags: ['A.scarcity'],
};
const PAPER = {
  schemaVersion: 1,
  id: 'sn-paper',
  name: 'Quiz: Topic A',
  title: bi('Quiz: Topic A', '小測：課題 A'),
  instructions: bi('Answer ALL questions.', '回答全部問題。'),
  fonts: { latin: 'Times New Roman', eastAsia: 'PMingLiU' },
  pageSetup: { paper: 'A4', orientation: 'portrait', margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
  header: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  footer: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  questions: [Q],
  layout: [],
  flow: [{ type: 'question', id: Q.id }],
  createdAt: NOW,
  updatedAt: NOW,
};

const credits = (grounding) => ({
  status: 'on',
  balance: 0,
  unlimited: true,
  model: 'gemini-4-hydrogen',
  rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 },
  estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 },
  extraPct: 10,
  buyUrl: `https://${MENTOR}/account#ai-credits`,
  pricingUrl: `https://${MENTOR}/pricing#ai-credits`,
  ...(grounding ? { grounding: { status: grounding } } : {}),
});

/** The Gemini request Mentor relays, as the OpenAI-style body `ai-mock-server.mjs` answers. */
function openAiBody(request) {
  const text = (parts) => (Array.isArray(parts) ? parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('') : '');
  const system = text(request?.systemInstruction?.parts);
  const turns = (Array.isArray(request?.contents) ? request.contents : []).map((c) => ({ role: c.role === 'model' ? 'assistant' : 'user', content: text(c.parts) }));
  return { messages: [{ role: 'system', content: system }, ...turns] };
}

const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, touch: false, ui: 'en', grounding: 'on', send: true },
  zh: { viewport: { width: 1440, height: 900 }, touch: false, ui: 'zh-HK', grounding: 'on' },
  ipad: { viewport: { width: 1024, height: 1366 }, touch: true, ui: 'zh-HK', grounding: 'on', send: true },
  split: { viewport: { width: 678, height: 1024 }, touch: true, ui: 'en', grounding: 'on' },
  iphone: { viewport: { width: 390, height: 844 }, touch: true, mobile: true, ui: 'zh-HK', grounding: 'on' },
  none: { viewport: { width: 1440, height: 900 }, touch: false, ui: 'en', grounding: null, send: true },
  desk: { viewport: { width: 1440, height: 900 }, touch: false, ui: 'en', grounding: 'desktop_only' },
};
const WORDS = {
  en: { toggle: 'Use my notes', grounded: 'Grounded in your notes (3)' },
  'zh-HK': { toggle: '使用我的筆記', grounded: '已參考你的筆記（3）' },
};

async function open(browser, device) {
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, hasTouch: device.touch, isMobile: Boolean(device.mobile) });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(
    ([version, paper, ui, token, bank]) => {
      if (sessionStorage.getItem('sn-seeded')) return;
      sessionStorage.setItem('sn-seeded', '1');
      localStorage.clear();
      localStorage.setItem('econ-worksheet-last-seen-version', version);
      localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'en' }));
      localStorage.setItem('econ-worksheet-index', JSON.stringify([{ id: paper.id, title: paper.name, updatedAt: paper.updatedAt }]));
      localStorage.setItem(`econ-worksheet:${paper.id}`, JSON.stringify(paper));
      localStorage.setItem('econgen.secret.ai:mentor', token);
      localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
      localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: bank }));
      delete window.showSaveFilePicker;
    },
    [VERSION, PAPER, device.ui, TOKEN, BANK],
  );
  const relay = { generates: [], raws: [], other: [], leaks: [] };
  await context.route((url) => url.hostname === MENTOR, (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/app/v1', '');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (req.headers()['authorization'] !== `Bearer ${TOKEN}`) return route.fulfill(json({ error: 'unauthorized' }, 401));
    if (path === '/ai/credits') return route.fulfill(json(credits(device.grounding)));
    if (path === '/ai/generate') {
      const raw = req.postData() ?? '{}';
      let body = {};
      try {
        body = JSON.parse(raw);
      } catch {}
      relay.generates.push(body);
      relay.raws.push(raw);
      const out = reply(openAiBody(body.request));
      const text = out.choices?.[0]?.message?.content ?? '';
      const response = { candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 4200, candidatesTokenCount: 600 } };
      // Mentor answers a grounding request it honours with counts only (the stand-in never sees notes).
      const used = device.grounding === 'on' && body.grounding ? { grounding: { status: 'used', passages: 3, topics: ['Topic C'], keyPoints: ['C.ped'] } } : body.grounding ? { grounding: { status: 'off', passages: 0 } } : {};
      const receipt = { requestId: `req_${relay.generates.length}`, model: 'gemini-4-hydrogen', charged: 9, balance: 0, estimated: false, ...used };
      if (body.stream) return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: `data: ${JSON.stringify(response)}\n\nevent: mentor\ndata: ${JSON.stringify(receipt)}\n\n` });
      return route.fulfill(json({ response, mentor: receipt }));
    }
    relay.other.push(path);
    return route.fulfill(json({ error: 'not_found' }, 404));
  });
  await context.route((url) => BLOCKED.includes(url.hostname), (route) => {
    relay.leaks.push(route.request().url());
    return route.fulfill({ status: 599, body: 'blocked' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.getByRole('button', { name: /Quiz: Topic A/ }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  return { context, page, errors, relay };
}

async function press(locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}

async function openWrite(page, device) {
  if (device.mobile) {
    await press(page.getByRole('button', { name: /^(Content|內容)/ }).first(), true).catch(() => {});
    await page.waitForTimeout(500);
  }
  await press(page.locator('[data-sidebar-tab="write"]').first(), device.touch);
  const panel = page.locator('[data-write-panel]');
  await panel.waitFor();
  await page.waitForTimeout(800);
  return panel;
}

/** Two boxes side by side on one row, `gap` px apart at least. */
const besideOk = (a, b, gap = 8) => Boolean(a && b) && a.x + a.width + gap <= b.x && Math.abs(a.y + a.height / 2 - (b.y + b.height / 2)) <= 6;
const fmt = (b) => (b ? `${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.width)}×${Math.round(b.height)}` : 'none');
const features = (relay) => relay.generates.map((g) => `${g.feature}${g.grounding ? '+notes' : ''}`).join(' ');

async function send(page, panel, device, text) {
  const box = panel.locator('[data-chat-input]');
  await press(box, device.touch);
  await box.fill(text);
  await press(panel.locator('[data-chat-send]'), device.touch);
  await panel.locator('[data-chat-send]').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(800);
}

async function run(browser, name) {
  const device = DEVICES[name];
  const w = WORDS[device.ui];
  const L = `[${name}]`;
  const { context, page, errors, relay } = await open(browser, device);
  const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });
  const panel = await openWrite(page, device);
  const composerSend = panel.locator('[data-chat-send]');
  const toggle = panel.locator('[data-notes-toggle]');

  if (device.grounding === 'on') {
    check(`${L} "${w.toggle}" shows in the composer, on`, (await toggle.count()) === 1 && (await toggle.getAttribute('data-notes-toggle')) === 'on' && (await toggle.innerText()).includes(w.toggle), await toggle.innerText().catch(() => ''));
    check(`${L} the switch reads checked`, (await toggle.locator('[role="switch"]').isChecked().catch(() => null)) === true);
    const box = await toggle.boundingBox();
    const sendBox = await composerSend.boundingBox();
    check(`${L} beside Send, on its row (≥ 8 px)`, besideOk(box, sendBox), `${fmt(box)} | ${fmt(sendBox)}`);
    const settings = await panel.locator('[data-chat-settings]').boundingBox();
    check(`${L} does not overlap the ⚙ summary`, Boolean(settings && box) && settings.x + settings.width <= box.x, `${fmt(settings)} | ${fmt(box)}`);
    const one = async (sel) => (await panel.locator(sel).evaluate((el) => el.getClientRects().length === 1 && el.getBoundingClientRect().height <= 34 && [...el.querySelectorAll('span')].every((s) => s.getClientRects().length <= 1)).catch(() => false));
    // The ⚙ summary: one line ("…") below 640 px; from 640 px it shows whole and may wrap (u-nrvk, scripts/summary-line-verify.mjs).
    const whole = async () => (await panel.locator('[data-chat-settings-summary]').evaluate((el) => el.scrollWidth <= el.clientWidth + 1).catch(() => false));
    if (device.viewport.width < 640) check(`${L} "+ Reference" and the ⚙ summary stay on one line each`, (await one('[data-add-reference]')) && (await one('[data-chat-settings]')), `${fmt(await panel.locator('[data-add-reference]').boundingBox())} | ${fmt(settings)}`);
    else check(`${L} "+ Reference" stays on one line, the ⚙ summary shows whole`, (await one('[data-add-reference]')) && (await whole()), `${fmt(await panel.locator('[data-add-reference]').boundingBox())} | ${fmt(settings)}`);
    if (device.touch) check(`${L} touch target ≥ 44 px`, (box?.height ?? 0) >= 44, String(box?.height));
    const panelBox = await panel.boundingBox();
    check(`${L} the switch fits in the panel`, Boolean(box && panelBox) && box.x >= panelBox.x && box.x + box.width <= panelBox.x + panelBox.width + 1, `${fmt(box)} in ${fmt(panelBox)}`);
    await shot('0-toggle');
    if (device.mobile) {
      // The iPhone keyboard up: the box focused and the page ~336 px shorter (what iOS leaves visible).
      await press(panel.locator('[data-chat-input]'), true);
      const full = device.viewport;
      await page.setViewportSize({ width: full.width, height: full.height - 336 });
      await page.waitForTimeout(600);
      await composerSend.scrollIntoViewIfNeeded();
      const kb = await toggle.boundingBox();
      const kbSend = await composerSend.boundingBox();
      const inView = (b) => Boolean(b) && b.y >= 0 && b.y + b.height <= full.height - 336 + 1;
      check(`${L} keyboard up: switch and Send both in view, side by side`, inView(kb) && inView(kbSend) && besideOk(kb, kbSend), `${fmt(kb)} | ${fmt(kbSend)}`);
      await shot('0-keyboard');
      await page.setViewportSize(full);
      await page.waitForTimeout(400);
    }
  } else {
    check(`${L} no "Use my notes" switch (not offered)`, (await page.locator('[data-notes-toggle]').count()) === 0);
    await shot('0-no-toggle');
  }

  if (device.send) {
    await send(page, panel, device, 'Write 1 MC on price elasticity of demand');
    const writes = relay.generates.filter((g) => g.feature === 'studio.write');
    const others = relay.generates.filter((g) => g.feature !== 'studio.write');
    const line = panel.locator('[data-grounded]');
    check(`${L} a draft was written`, writes.length >= 1, features(relay));
    if (device.grounding === 'on') {
      check(`${L} the drafting request carried grounding with C.ped`, writes.length >= 1 && writes.every((g) => typeof g.grounding?.query === 'string' && g.grounding.query.length > 0 && JSON.stringify(g.grounding.keyPoints) === '["C.ped"]'), JSON.stringify(writes.map((g) => g.grounding)));
      check(`${L} the pick and the solve carried none`, others.length >= 1 && others.every((g) => !('grounding' in g)), features(relay));
      check(`${L} "${w.grounded}" shows on the reply`, (await line.count()) === 1 && (await line.innerText()).includes(w.grounded), await line.innerText().catch(() => ''));
      await line.scrollIntoViewIfNeeded().catch(() => {});
      await shot('1-grounded');

      // Switched off: the next request carries nothing.
      await press(toggle, device.touch);
      await page.waitForTimeout(300);
      check(`${L} tapped: the switch is off`, (await toggle.getAttribute('data-notes-toggle')) === 'off');
      const before = relay.generates.length;
      await send(page, panel, device, 'Write 1 more MC on the price elasticity of demand for taxi rides');
      const after = relay.generates.slice(before);
      check(`${L} off: a new request went out`, after.length >= 1, String(after.length));
      check(`${L} off: no request carried grounding`, after.every((g, i) => !('grounding' in g) && !relay.raws[before + i].includes('"grounding"')), features({ generates: after }));
      check(`${L} off: one grounded line only (the first reply's)`, (await line.count()) === 1, String(await line.count()));
      await shot('2-off');
    } else {
      check(`${L} no request carried grounding`, relay.raws.every((r) => !r.includes('"grounding"')), features(relay));
      check(`${L} no grounded line`, (await panel.locator('[data-grounded]').count()) === 0);
      await shot('1-plain');
    }
  }
  check(`${L} nothing leaked`, relay.leaks.length === 0, relay.leaks.join(', '));
  check(`${L} no page errors`, errors.length === 0, errors.join(' | ').slice(0, 300));
  await context.close();
}

const bankServer = await startBankServer(BANK_PORT);
const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });
try {
  for (const name of Object.keys(DEVICES)) if (ONLY.includes(name)) await run(browser, name);
} finally {
  await browser.close();
  bankServer.close();
}
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
