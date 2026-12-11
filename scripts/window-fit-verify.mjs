import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright-core';

/**
 * Browser proof that the app fills the window exactly and the window itself never scrolls
 * (u-jngs): only the paper area and the sidebar scroll inside themselves.
 *
 * The bug: on the Mac the whole window scrolled past the end of the app, leaving an empty strip
 * under the editor with only the zoom control at the bottom. The shell (`EditorHost.tsx`) clips
 * with `overflow: hidden` but was not a containing block, so an `absolute` element with no
 * positioned ancestor (the question chat's screen-reader "You:" label, `sr-only`) escaped the clip
 * and lay at its unscrolled place far down a long chat, stretching the document below the window.
 *
 * Per device it checks, on the start screen, in the editor, with the ✦ Write tab's Modify chat
 * grown well past the window's height, and after Accept: the document is no taller than the
 * window, scrolling it (programmatically and with the wheel/trackpad) leaves it at 0, the shell's
 * top and bottom are the window's, and the shell itself is not scrolled. A failure lists any
 * `absolute` element that escaped.
 * Mac (1440) EN and 中文, iPad portrait (touch), iPad Split View (678, touch), iPhone (390, touch).
 * WebKit by default (the desktop app's engine); --engine=chromium for Chrome.
 *
 * Nothing leaves the machine: Mentor's host is answered by a stand-in and every provider host is
 * blocked.
 *
 *   node scripts/window-fit-verify.mjs [--out=/home/workspace/Outbox/u-jngs/shots] [--port=3817] [--engine=webkit|chromium] [--only=mac,zh,ipad,ipad-1180,ipad-820,split,iphone,iphone-zh]
 *
 * Starts `next dev` itself when the URL is not serving.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/u-jngs/shots');
const PORT = opt('port', '3817');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ENGINE = opt('engine', 'webkit');
const ONLY = opt('only', 'mac,zh,ipad,ipad-1180,ipad-820,split,iphone,iphone-zh').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Window fit verify';
const TOKEN = 'dsm_window_fit_verify_0123456789';
const MENTOR = 'dseconmentor.com';
const DOC_ID = 'window-fit-verify';
/** Follow-ups sent in the Modify chat: enough for its turns to run well past the tallest window. */
const TURNS = 8;

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// --- the paper: two MC questions with words -------------------------------------------------------

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
function paper() {
  const base = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
  const mc = (id, stem, options) => ({
    id,
    type: 'mcq',
    marks: 1,
    blocks: [{ kind: 'paragraph', id: `${id}0`, text: t(...stem) }],
    options: options.map((o, i) => ({ id: `${id}${'abcd'[i]}`, text: t(...o) })),
    answerIndex: 0,
  });
  return {
    ...base,
    id: DOC_ID,
    questions: [
      mc('q1', ['Which of the following is a free good?', '下列哪項是免費物品？'], [['Air on a mountain', '山上的空氣'], ['Tap water', '自來水'], ['A public park', '公園'], ['A textbook', '課本']]),
      mc('q2', ['Chloe has three options for her Saturday afternoons. Which factor would LEAST likely affect her cost-benefit analysis?', '小欣星期六下午有三個選擇。下列哪項最不可能影響她的成本效益分析？'], [['The hourly wage rises.', '時薪上升。'], ['The rescue centre moves far away.', '動物救援中心遷往偏遠地方。'], ['A new coach joins the class.', '新教練加入訓練班。'], ['A service certificate is offered.', '提供服務證書。']]),
    ],
    layout: [],
    flow: [
      { type: 'question', id: 'q1' },
      { type: 'question', id: 'q2' },
    ],
  };
}

// --- the stand-in Mentor relay ----------------------------------------------------------------------

const modifyReply = (n) =>
  JSON.stringify({
    fields: [{ id: 'stem1', en: `Which of the following factors would LEAST likely affect her choice? (try ${n})`, zh: `下列哪項因素最不可能影響她的選擇？（第 ${n} 次）` }],
    answer: '',
    marks: [],
    summary: { en: `Reworded the stem, try ${n}.`, zh: `改寫了題幹，第 ${n} 次。` },
  });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
const CREDITS = { status: 'on', balance: 8787, model: 'gemini-4-hydrogen', rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 }, estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 }, extraPct: 10, buyUrl: `https://${MENTOR}/account/ai` };
const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`];

// --- the dev server ---------------------------------------------------------------------------------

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
const browser = ENGINE === 'chromium' ? await chromium.launch({ executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' }) : await webkit.launch();

const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'zh' },
  ipad: { viewport: { width: 1024, height: 1366 }, touch: true, lang: 'en' },
  'ipad-1180': { viewport: { width: 1180, height: 820 }, touch: true, lang: 'en' },
  'ipad-820': { viewport: { width: 820, height: 1180 }, touch: true, lang: 'en' },
  split: { viewport: { width: 678, height: 1024 }, touch: true, lang: 'en' },
  // WebKit takes no isMobile; the iPhone is its size and touch there.
  iphone: { viewport: { width: 393, height: 852 }, touch: true, mobile: true, lang: 'en' },
  'iphone-zh': { viewport: { width: 393, height: 852 }, touch: true, mobile: true, lang: 'zh' },
};

async function open(device) {
  const doc = paper();
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, hasTouch: device.touch, ...(ENGINE === 'chromium' && device.mobile ? { isMobile: true } : {}) });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(
    ([version, index, key, body, ui, token]) => {
      if (!localStorage.getItem(key)) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'en' }));
        localStorage.setItem('econ-worksheet-index', index);
        localStorage.setItem(key, body);
        localStorage.setItem('econgen.secret.ai:mentor', token);
        localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
      }
    },
    [APP_VERSION, JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]), `econ-worksheet:${doc.id}`, JSON.stringify(doc), device.lang === 'zh' ? 'zh-HK' : 'en', TOKEN],
  );
  const relay = { generates: 0, leaks: [] };
  await context.route((url) => url.hostname === MENTOR, (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/app/v1', '');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (req.headers()['authorization'] !== `Bearer ${TOKEN}`) return route.fulfill(json({ error: 'unauthorized' }, 401));
    if (path === '/ai/credits') return route.fulfill(json(CREDITS));
    if (path === '/ai/generate') {
      relay.generates += 1;
      let body = {};
      try {
        body = JSON.parse(req.postData() ?? '{}');
      } catch {}
      const response = { candidates: [{ content: { role: 'model', parts: [{ text: modifyReply(relay.generates) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 4200, candidatesTokenCount: 600 } };
      const receipt = { requestId: `req_${relay.generates}`, model: 'gemini-4-hydrogen', charged: 9, balance: 8778, estimated: false };
      if (body.stream) return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: `data: ${JSON.stringify(response)}\n\nevent: mentor\ndata: ${JSON.stringify(receipt)}\n\n` });
      return route.fulfill(json({ response, mentor: receipt }));
    }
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
  return { context, page, errors, relay };
}

/** The window-fit facts, read in the page: document height, how far it scrolls, the shell's box, any escaped `absolute` element. */
const facts = (page) =>
  page.evaluate(() => {
    const se = document.scrollingElement ?? document.documentElement;
    // `data-app-shell` marks it; a build before u-jngs has no mark, and there it is the body's one tall div.
    const shell = document.querySelector('[data-app-shell]') ?? [...document.querySelectorAll('body > div')].find((d) => d.getBoundingClientRect().height > 0);
    // Scrolled as far as the window goes (the user's view in the report): the shell's box is read there.
    window.scrollTo(0, 100_000);
    const scrolledTo = Math.round(se.scrollTop);
    const box = shell?.getBoundingClientRect();
    window.scrollTo(0, 0);
    const escaped = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el.closest('#launch-splash, nextjs-portal')) continue;
      if (getComputedStyle(el).position !== 'absolute') continue;
      const holder = el.offsetParent;
      if (holder && holder !== document.body && holder !== document.documentElement) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom > window.innerHeight + 0.5) escaped.push(`<${el.tagName.toLowerCase()} class="${String(el.className).slice(0, 40)}">${(el.textContent ?? '').slice(0, 20)}</> at ${Math.round(r.top)}`);
    }
    return { inner: window.innerHeight, height: se.scrollHeight, scrolledTo, top: box ? box.top : NaN, bottom: box ? box.bottom : NaN, shellScrolled: shell ? Math.round(shell.scrollTop) : NaN, escaped };
  });

async function fits(page, L, where, wheelAt) {
  if (wheelAt) {
    const box = await wheelAt.boundingBox().catch(() => null);
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height - 8);
      await page.mouse.wheel(0, 4000);
      await page.waitForTimeout(400);
    }
  }
  const afterWheel = await page.evaluate(() => Math.round((document.scrollingElement ?? document.documentElement).scrollTop));
  const f = await facts(page);
  const why = `document ${f.height} px in a ${f.inner} px window, scrolls to ${f.scrolledTo}${f.escaped.length ? `; escaped: ${f.escaped.slice(0, 3).join(', ')}` : ''}`;
  check(`${L} ${where}: the document can't be scrolled`, f.height <= f.inner && f.scrolledTo === 0 && afterWheel === 0, `${why}; after the wheel ${afterWheel}`);
  check(`${L} ${where}: the shell fills the window exactly`, Math.abs(f.top) < 0.5 && Math.abs(f.bottom - f.inner) < 0.5, `shell ${f.top}–${f.bottom}, window ${f.inner}`);
  // The overflow the shell now clips must not have moved into the shell itself.
  check(`${L} ${where}: the shell itself is not scrolled`, f.shellScrolled === 0, `shell scrollTop ${f.shellScrolled}`);
}

async function press(locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}

async function run(name) {
  const device = DEVICES[name];
  const L = `[${name}]`;
  const { context, page, errors, relay } = await open(device);
  const shot = (step) => page.screenshot({ path: join(OUT, `${ENGINE}-${name}-${step}.png`) });
  const narrow = device.viewport.width < 800;

  // 1. The start screen.
  await fits(page, L, '1 start screen');

  // 2. The editor.
  await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
  await page.waitForSelector('#print-root .paper', { state: 'attached', timeout: 60_000 });
  await page.waitForTimeout(1500);
  await fits(page, L, '2 editor', page.locator('#print-root').first());
  await shot('2-editor');

  // 3. Modify the second question in the ✦ Write tab, its chat grown well past the window.
  if (narrow) {
    // A narrow window folds the sidebar to a strip (k-0824): open it, then pick from the Content list.
    const strip = page.locator('[data-side-panel-place="strip"] > div > button').first();
    if (await strip.isVisible().catch(() => false)) {
      await press(strip, true);
      await page.waitForTimeout(400);
    }
    await press(page.locator('[data-sidebar-tab="content"]').first(), true);
    await page.waitForTimeout(400);
    await press(page.locator('aside').getByText(/Saturday/).filter({ visible: true }).first(), true);
    await page.waitForTimeout(400);
    const edit = page.locator('[data-sidebar-tab="edit"]').first();
    if ((await edit.getAttribute('aria-selected')) !== 'true') await press(edit, true);
  } else await press(page.locator('#print-root [data-question-id="q2"]').first(), device.touch);
  await page.waitForTimeout(700);
  await press(page.locator(narrow ? 'aside [data-question-ai="q2"]' : '#print-root [data-question-ai="q2"]').first(), device.touch);
  await page.waitForTimeout(600);
  await press(page.locator('[data-verb="write.modify"]'), device.touch);
  // The ✦ Write chat with the question as its target (k-0827 step 3: no pane of its own).
  const pane = page.locator('aside [data-write-panel]:has([data-question-chat="q2"])');
  await pane.waitFor();
  for (let n = 1; n <= TURNS; n += 1) {
    await pane.locator('[data-chat-input]').fill(device.lang === 'zh' ? `第 ${n} 次：改寫題幹，令它更清楚，保持答案不變` : `Try ${n}: reword the stem so it reads more clearly, keep the key`);
    await press(pane.locator('[data-chat-send]'), device.touch);
    await page.locator('[data-turn="ai"][data-status="working"]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(300);
  }
  check(`${L} 3 the chat holds ${TURNS} turns`, (await pane.locator('[data-turn="teacher"]').count()) === TURNS && relay.generates === TURNS, `teacher turns ${await pane.locator('[data-turn="teacher"]').count()}, replies ${relay.generates}`);
  await fits(page, L, '3 a long Modify chat', pane);
  await shot('3-long-chat');

  // 4. Accept the last proposal (the user's state in the report).
  await press(pane.locator('[data-proposal="modify"]').last().locator('[data-chat-accept]'), device.touch);
  await page.waitForTimeout(800);
  await fits(page, L, '4 after Accept', pane);
  await shot('4-accepted');

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing escaped to a real AI host`, relay.leaks.length === 0, relay.leaks.join(' '));
  await context.close();
}

try {
  for (const name of ONLY) await run(name);
} finally {
  await browser.close();
  stopServers();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
