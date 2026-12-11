import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of notes grounding on the editor's side (k-0806, CONTRACT v1.10 §3b), against a
 * stand-in Mentor (nothing leaves the machine; every provider host is blocked):
 *
 *   off  `/ai/credits` has no `grounding` (every teacher today): Draft this question sends no
 *        `grounding`, calls no `/ai/ground`, shows no "Grounded in your notes" and Settings has no
 *        grounding line.
 *   on   `/ai/credits` says `grounding: { status: "on" }`: the same Draft sends
 *        `grounding: { query, keyPoints? }`, the receipt's `grounding: { status: "used", passages: 3 }`
 *        shows "Grounded in your notes (3)" on the reply, and Settings → AI says the notes are used.
 *   desk `desktop_only`: nothing is sent; Settings says the desktop app only.
 *
 *
 * "Use my notes" (k-0812; u-3mwo, u-swv3): the switch beside Draft in the ✦ Write tab's message box
 * and beside Draft in Draft an LQ (the same stored value) shows only with `on` (none with off or
 * `desktop_only`), never in Settings; starts on, on a fresh device and on one with a notes setting
 * saved without a value; when the teacher turns it off the same Draft sends no `grounding` and
 * shows no line, Draft an LQ shows it off too, and it is still off after a reload. It sits on
 * the button's row with ≥ 8 px to spare, 44 px tall on touch, and on the iPhone both stay in
 * view with the keyboard up (the page ~336 px shorter).
 *
 * The real gate (SUPER_ADMIN, the desktop app's Origin) is Mentor's; this checks only that the
 * editor follows `/ai/credits`. Mac (1440) in English and 中文, iPad (1024), Split View (678) and
 * iPhone (390), touch. Shots to --out.
 *
 *   node scripts/grounding-verify.mjs [--out=/home/workspace/Outbox/k-0812/shots] [--port=3806] [--only=mac,zh,ipad,ipad-1180,ipad-820,split,iphone,iphone-zh]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0812/shots');
const PORT = opt('port', '3806');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,ipad,ipad-1180,ipad-820,split,iphone,iphone-zh').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Grounding verify';
const TOKEN = 'dsm_grounding_verify_0123456789';
const MENTOR = 'dseconmentor.com';
const DOC_ID = 'grounding-verify';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const empty = () => ({ en: [], zh: [] });
function paper() {
  const base = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
  return {
    ...base,
    id: DOC_ID,
    questions: [
      {
        id: 'eq',
        type: 'mcq',
        marks: 1,
        tags: ['C.ped'],
        blocks: [{ kind: 'paragraph', id: 'eq0', text: empty() }],
        options: ['oa', 'ob', 'oc', 'od'].map((id) => ({ id, text: empty() })),
        answerIndex: 0,
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'eq' }],
  };
}

const DRAFT = JSON.stringify({
  stem: { en: 'The price of a good rises by 10% and its quantity demanded falls by 20%. The demand for the good is', zh: '某物品價格上升 10%，其需求量下跌 20%。該物品的需求' },
  statements: [],
  options: [
    { en: 'elastic.', zh: '富彈性。' },
    { en: 'inelastic.', zh: '缺乏彈性。' },
    { en: 'unitarily elastic.', zh: '具單一彈性。' },
    { en: 'perfectly inelastic.', zh: '完全缺乏彈性。' },
  ],
  answer: 0,
  explanation: { en: 'The percentage change in quantity demanded is larger than that in price.', zh: '需求量的百分比變動大於價格的百分比變動。' },
  parts: [],
  summary: { en: 'Wrote a question on price elasticity of demand.', zh: '擬寫了一條關於需求價格彈性的題目。' },
});

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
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
const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`];

const serving = (base) => fetch(base).then((r) => r.ok).catch(() => false);
const servers = [];
async function ensureServer(base, port) {
  if (await serving(base)) return;
  console.log(`dev server not running at ${base} — starting one`);
  const proc = spawn('npx', ['next', 'dev', '-p', port], { stdio: 'ignore', detached: true });
  servers.push(proc);
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline && !(await serving(base))) await new Promise((r) => setTimeout(r, 500));
  if (!(await serving(base))) {
    console.error(`dev server did not come up at ${base}`);
    stopServers();
    process.exit(1);
  }
}
function stopServers() {
  for (const proc of servers) {
    try {
      process.kill(-proc.pid, 'SIGTERM');
    } catch {
      proc.kill();
    }
  }
}

await ensureServer(URL_BASE, PORT);
const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'zh' },
  ipad: { viewport: { width: 1024, height: 1366 }, touch: true, lang: 'en' },
  'ipad-1180': { viewport: { width: 1180, height: 820 }, touch: true, lang: 'en' },
  'ipad-820': { viewport: { width: 820, height: 1180 }, touch: true, lang: 'en' },
  split: { viewport: { width: 678, height: 1024 }, touch: true, lang: 'en' },
  iphone: { viewport: { width: 393, height: 852 }, touch: true, mobile: true, lang: 'en' },
  'iphone-zh': { viewport: { width: 393, height: 852 }, touch: true, mobile: true, lang: 'zh' },
};
const WORDS = {
  en: { draft: 'Draft this question…', grounded: 'Grounded in your notes (3)', on: 'Your teaching notes on DSEcon Mentor guide', desk: 'works in the desktop app only', toggle: 'Use my notes', send: 'Draft' },
  zh: { draft: '擬寫這條題目…', grounded: '已參考你的筆記（3）', on: '你在 DSEcon Mentor 上的教學筆記會用於', desk: '只限桌面版', toggle: '使用我的筆記', send: '擬寫' },
};

async function open(device, grounding, notesSeed = null) {
  const doc = paper();
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, hasTouch: device.touch, isMobile: Boolean(device.mobile) });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(
    ([version, index, key, body, ui, token, notesSeed]) => {
      if (!localStorage.getItem(key)) {
        if (notesSeed) localStorage.setItem('econgen.settings.notes', notesSeed);
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'both' }));
        localStorage.setItem('econ-worksheet-index', index);
        localStorage.setItem(key, body);
        localStorage.setItem('econgen.secret.ai:mentor', token);
        localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
      }
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]), `econ-worksheet:${doc.id}`, JSON.stringify(doc), device.lang === 'zh' ? 'zh-HK' : 'en', TOKEN, notesSeed],
  );
  const relay = { generates: [], raws: [], grounds: 0, other: [], leaks: [] };
  await context.route((url) => url.hostname === MENTOR, (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/app/v1', '');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (req.headers()['authorization'] !== `Bearer ${TOKEN}`) return route.fulfill(json({ error: 'unauthorized' }, 401));
    if (path === '/ai/credits') return route.fulfill(json(credits(grounding)));
    if (path === '/ai/ground') {
      relay.grounds += 1;
      return route.fulfill(json({ error: 'not_found' }, 404));
    }
    if (path === '/ai/generate') {
      const raw = req.postData() ?? '{}';
      let body = {};
      try {
        body = JSON.parse(raw);
      } catch {}
      relay.generates.push(body);
      relay.raws.push(raw);
      const response = { candidates: [{ content: { role: 'model', parts: [{ text: DRAFT }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 4200, candidatesTokenCount: 600 } };
      // Mentor answers a grounding request it honours with counts only (the stand-in never sees notes).
      const used = grounding === 'on' && body.grounding ? { grounding: { status: 'used', passages: 3, topics: ['Topic C'], keyPoints: ['C.ped'] } } : body.grounding ? { grounding: { status: 'off', passages: 0 } } : {};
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
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  return { context, page, errors, relay };
}

async function press(locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}

async function openDraft(page, device) {
  const narrow = device.viewport.width < 800;
  if (narrow) {
    // A narrow window folds the sidebar to a strip (k-0824): open it, then pick from the Content list.
    const strip = page.locator('[data-side-panel-place="strip"] > div > button').first();
    if (await strip.isVisible().catch(() => false)) {
      await press(strip, true);
      await page.waitForTimeout(400);
    }
    await press(page.locator('[data-sidebar-tab="content"]').first(), true);
    await page.waitForTimeout(400);
    await press(page.locator('aside').getByText(/^Untitled question|^未命名題目/).filter({ visible: true }).first(), true);
    await page.waitForTimeout(400);
    const edit = page.locator('[data-sidebar-tab="edit"]').first();
    if ((await edit.getAttribute('aria-selected')) !== 'true') await press(edit, true);
  } else await press(page.locator('#print-root [data-question-id="eq"]').first(), device.touch);
  await page.waitForTimeout(700);
  await press(page.locator(narrow ? 'aside [data-question-ai="eq"]' : '#print-root [data-question-ai="eq"]').first(), device.touch);
  await page.waitForTimeout(700);
  await press(page.locator('[data-verb="write.chat"]'), device.touch);
  // The ✦ Write chat with the question as its target (k-0827 step 3: no pane of its own).
  const pane = page.locator('aside [data-write-panel]:has([data-question-draft="eq"])');
  await pane.waitFor();
  return pane;
}

/** Two boxes side by side on one row, `gap` px apart at least. */
const besideOk = (a, b, gap = 8) => Boolean(a && b) && a.x + a.width + gap <= b.x && Math.abs(a.y + a.height / 2 - (b.y + b.height / 2)) <= 6;
const fmt = (b) => (b ? `${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.width)}×${Math.round(b.height)}` : 'none');

/**
 * `flip`: the teacher turns "Use my notes" off before drafting (only offered with `on`).
 * `seed`: this device already has a notes setting saved without a value (an existing device).
 */
async function run(name, grounding, flip = false, seed = null) {
  const device = DEVICES[name];
  const w = WORDS[device.lang];
  const tag = `${grounding ?? 'off'}${flip ? '-switched-off' : ''}${seed ? '-existing' : ''}`;
  const L = `[${name} ${tag}]`;
  const { context, page, errors, relay } = await open(device, grounding, seed);
  const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${tag}-${step}.png`) });

  // Draft this question from the empty question's ✦ AI, from the ✦ Write tab's settings.
  const pane = await openDraft(page, device);
  const send = pane.locator('[data-chat-send]');
  const toggle = pane.locator('[data-notes-toggle]');
  await page.waitForTimeout(800);
  if (grounding === 'on') {
    check(`${L} "${w.toggle}" shows in the message box, on`, (await toggle.count()) === 1 && (await toggle.getAttribute('data-notes-toggle')) === 'on' && (await toggle.innerText()).includes(w.toggle), await toggle.innerText().catch(() => ''));
    check(`${L} it is not on the credits line any more`, (await pane.locator('[data-chat-ai-status] [data-notes-toggle]').count()) === 0);
    const sw = await toggle.locator('[role="switch"]').isChecked().catch(() => null);
    check(`${L} the switch reads checked`, sw === true, String(sw));
    const box = await toggle.boundingBox();
    const sendBox = await send.boundingBox();
    check(`${L} beside ${w.send}, on its row, not crowding it (≥ 8 px)`, besideOk(box, sendBox), `${fmt(box)} | ${fmt(sendBox)}`);
    if (device.touch) check(`${L} touch target ≥ 44 px`, (box?.height ?? 0) >= 44, String(box?.height));
    const paneBox = await pane.boundingBox();
    if (!device.mobile) check(`${L} the switch fits in the pane`, box !== null && paneBox !== null && box.x >= paneBox.x && box.x + box.width <= paneBox.x + paneBox.width + 1, `${fmt(box)} in ${fmt(paneBox)}`);
    await send.scrollIntoViewIfNeeded();
    await shot('0-toggle');
    if (device.mobile) {
      // The iPhone keyboard up: the box focused and the page ~336 px shorter (what iOS leaves visible).
      await press(pane.locator('[data-chat-input]'), true);
      const full = device.viewport;
      await page.setViewportSize({ width: full.width, height: full.height - 336 });
      await page.waitForTimeout(600);
      await send.scrollIntoViewIfNeeded();
      const kb = await toggle.boundingBox();
      const kbSend = await send.boundingBox();
      const inView = (b) => Boolean(b) && b.y >= 0 && b.y + b.height <= full.height - 336 + 1;
      check(`${L} keyboard up: switch and ${w.send} both in view, side by side`, inView(kb) && inView(kbSend) && besideOk(kb, kbSend), `${fmt(kb)} | ${fmt(kbSend)}`);
      await shot('0-keyboard');
      await page.setViewportSize(full);
      await page.waitForTimeout(400);
    }
    if (flip) {
      await press(toggle, device.touch);
      await page.waitForTimeout(300);
      check(`${L} tapped: the switch is off`, (await toggle.getAttribute('data-notes-toggle')) === 'off');
      await shot('0-toggle-off');
    }
  } else {
    check(`${L} no "${w.toggle}" switch (not offered)`, (await page.locator('[data-notes-toggle]').count()) === 0);
  }
  await press(send, device.touch);
  await page.locator('[data-turn="ai"][data-status="working"]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(600);
  check(`${L} one AI call`, relay.generates.length === 1, String(relay.generates.length));
  const sent = relay.generates[0] ?? {};
  const line = pane.locator('[data-grounded]');
  if (grounding === 'on' && !flip) {
    check(`${L} the request carried grounding with the key point`, typeof sent.grounding?.query === 'string' && sent.grounding.query.length > 0 && JSON.stringify(sent.grounding.keyPoints) === '["C.ped"]', JSON.stringify(sent.grounding));
    check(`${L} "${w.grounded}" shows on the reply`, (await line.count()) === 1 && (await line.innerText()).includes(w.grounded), await line.innerText().catch(() => ''));
    await line.scrollIntoViewIfNeeded();
  } else {
    check(`${L} no grounding field at all`, !('grounding' in sent) && !(relay.raws[0] ?? '').includes('grounding'));
    check(`${L} no grounded line`, (await line.count()) === 0);
  }
  check(`${L} the proposal shows`, (await pane.locator('[data-proposal="draft"]').count()) === 1);
  await shot('1-draft');

  if (flip) {
    // Remembered on this device: still off after a reload.
    await page.reload({ waitUntil: 'networkidle' });
    await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
    const title = page.getByRole('button', { name: new RegExp(TITLE) }).first();
    if (await title.count()) await title.click();
    await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
    await page.waitForTimeout(1500);
    const again = await openDraft(page, device);
    await page.waitForTimeout(800);
    check(`${L} after a reload the switch is still off`, (await again.locator('[data-notes-toggle]').getAttribute('data-notes-toggle').catch(() => null)) === 'off');
  }

  // Draft an LQ: the same switch (one stored value) beside its Draft button.
  await page.keyboard.press('Escape').catch(() => {});
  const narrow = device.viewport.width < 800;
  if (device.mobile) {
    await press(page.getByRole('button', { name: /^(Content|內容)/ }).first(), true).catch(() => {});
    await page.waitForTimeout(400);
    await press(page.locator('aside').getByText(/Untitled question|未命名題目/).first(), true).catch(() => {});
  } else await press(page.locator('#print-root [data-question-id="eq"]').first(), device.touch).catch(() => {});
  await page.waitForTimeout(500);
  // k-0827 step 5: Draft an LQ… is no ✦ AI menu row any more: ⌘K finds it (the page's selection does not matter to it).
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('[data-command-palette]').waitFor();
  await page.keyboard.type(device.lang === 'zh' ? '草擬 LQ' : 'Draft an LQ');
  await page.waitForTimeout(500);
  const lqCommand = page.locator('[data-command="more:lqDraft"]');
  check(`${L} ⌘K finds Draft an LQ…`, (await lqCommand.count()) === 1);
  await lqCommand.click();
  await page.waitForTimeout(600);
  if (narrow) {
    const strip = page.locator('[data-side-panel-place="strip"] > div > button').first();
    if (await strip.isVisible().catch(() => false)) await press(strip, device.touch);
  }
  // k-0827: Draft an LQ is the ✦ Write chat with ⚙ on LQ (no dialog): the same switch beside its Send.
  // Since k-0827 step 3 the question's own composer is already there: wait for its chip to give way to ＋ New.
  await page.locator('aside [data-question-target]').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
  const composer = page.locator('aside [data-write-panel] [data-chat-composer]');
  const opened = await composer.waitFor({ timeout: 8000 }).then(() => true, () => false);
  const summary = opened ? await composer.locator('[data-chat-settings-summary]').innerText().catch(() => '') : '';
  const asked = opened && summary.startsWith('LQ');
  check(`${L} Draft an LQ opens the ✦ Write chat on LQ`, asked, summary);
  check(`${L} Draft an LQ: no dialog`, (await page.getByRole('dialog').count()) === 0);
  if (asked) {
    const lqToggle = composer.locator('[data-notes-toggle]');
    if (grounding === 'on') {
      const want = flip ? 'off' : 'on';
      check(`${L} Draft an LQ: the switch shows, ${want} (the same setting)`, (await lqToggle.count()) === 1 && (await lqToggle.getAttribute('data-notes-toggle')) === want);
      const tb = await lqToggle.boundingBox();
      const send = await composer.locator('[data-chat-send]').boundingBox();
      check(`${L} Draft an LQ: just before Send, not crowding it`, besideOk(tb, send, 4), `${fmt(tb)} | ${fmt(send)}`);
      if (device.touch) check(`${L} Draft an LQ: touch target ≥ 44 px`, (tb?.height ?? 0) >= 44, String(tb?.height));
      const cb = await composer.boundingBox();
      check(`${L} Draft an LQ: the switch is inside the composer`, Boolean(tb && cb) && tb.x >= cb.x && tb.x + tb.width <= cb.x + cb.width + 1, `${fmt(tb)} in ${fmt(cb)}`);
    } else check(`${L} Draft an LQ: no switch`, (await lqToggle.count()) === 0);
    await shot('2-lq');
  }

  // Settings → AI: the account card names the notes when Mentor offers them, but has no switch (u-swv3).
  await page.keyboard.press('Escape').catch(() => {});
  await page.keyboard.press('Control+Comma');
  const account = page.locator('[data-mentor-account]');
  await account.waitFor().catch(() => {});
  await page.locator('[role="dialog"] button', { hasText: /^AI$/ }).first().click().catch(() => {});
  await page.waitForTimeout(500);
  const note = account.locator('[data-mentor-grounding]');
  check(`${L} Settings: no "${w.toggle}" switch`, (await account.count()) === 1 && (await page.locator('[role="dialog"] [data-notes-toggle]').count()) === 0);
  if (grounding === 'on') check(`${L} Settings: the notes line says where the switch is`, (await note.count()) === 1 && (await note.innerText()).includes(w.on) && (await note.innerText()).includes(w.toggle), await note.innerText().catch(() => ''));
  else if (grounding === 'desktop_only') check(`${L} Settings: desktop app only`, (await note.count()) === 1 && (await note.innerText()).includes(w.desk), await note.innerText().catch(() => ''));
  else check(`${L} Settings: no grounding line`, (await note.count()) === 0);
  if ((await note.count()) === 1) await note.scrollIntoViewIfNeeded();
  await shot('3-settings');

  check(`${L} no /ai/ground call from Draft`, relay.grounds === 0, String(relay.grounds));
  check(`${L} nothing escaped to a provider`, relay.leaks.length === 0, relay.leaks.join(', '));
  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  await context.close();
}

try {
  for (const name of ONLY) {
    for (const grounding of name === 'mac' ? [undefined, 'on', 'desktop_only'] : ['on']) await run(name, grounding);
    await run(name, 'on', true);
    // An existing device: a notes setting saved with no value still starts on.
    if (name === 'mac') await run(name, 'on', false, JSON.stringify({ v: 1 }));
  }
} finally {
  await browser.close();
  stopServers();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
