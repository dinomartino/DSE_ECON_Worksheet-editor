import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of ✦ Make diagrams for this question (k-0764): a long question with an imported
 * picture (an invented supply-and-demand figure, drawn here), part (a) "With the aid of Figure 1"
 * and part (b) "With the aid of a diagram". ⌘K on the selected question opens the dialog; the
 * (faked) Mentor relay answers by feature (a recreate spec, steps, a scene with its answer layer);
 * three proposals show before anything changes; "Accept with its figure" writes the copy and its
 * red drawing in one undo step; the model diagram goes in (b)'s answer; the ✦ AI menu lists the
 * verb with its count. English, then 中文; the dialog at iPad, Split View and iPhone widths. With
 * --release, a second server built with NEXT_PUBLIC_RELEASE_BUILD=1 must show no ⌘K entry.
 *
 * Nothing leaves the machine: Mentor's host is answered by a stand-in, every provider host is
 * blocked, and a check fails if a request escaped.
 *
 *   node scripts/make-diagrams-verify.mjs [--out=/home/workspace/Outbox/k-0764/shots] [--port=3764] [--release]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0764/shots');
const PORT = opt('port', '3764');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const RELEASE = args.includes('--release');
const RELEASE_PORT = opt('release-port', '3765');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Make diagrams verify';
const TOKEN = 'dsm_make_diagrams_verify_0123456789';
const MENTOR = 'dseconmentor.com';
const DOC_ID = 'make-diagrams-verify';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// --- the invented picture, drawn once in the browser -------------------------------------------

const PICTURE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="270" viewBox="0 0 360 270" style="background:#fff;font:15px Times New Roman">
<path d="M40 20 V230 H330" fill="none" stroke="#000" stroke-width="1.5"/>
<text x="8" y="16">Price ($)</text><text x="300" y="255">Quantity</text><text x="28" y="248">0</text>
<line x1="70" y1="40" x2="280" y2="210" stroke="#000" stroke-width="2"/><text x="284" y="214">D</text>
<line x1="70" y1="210" x2="280" y2="40" stroke="#000" stroke-width="2"/><text x="284" y="40">S</text>
<line x1="40" y1="125" x2="175" y2="125" stroke="#000" stroke-dasharray="4 3"/><line x1="175" y1="125" x2="175" y2="230" stroke="#000" stroke-dasharray="4 3"/>
<text x="14" y="130">P<tspan font-size="10" dy="4">0</tspan></text><text x="168" y="248">Q<tspan font-size="10" dy="4">0</tspan></text><text x="182" y="120">E</text>
</svg>`;

async function picturePng(browser) {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0">${PICTURE_SVG}</body></html>`);
  const png = await page.locator('svg').screenshot();
  await page.close();
  return `data:image/png;base64,${png.toString('base64')}`;
}

// --- the paper -------------------------------------------------------------------------------

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
function paper(src) {
  const base = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
  const picture = { kind: 'image', id: 'pic1', src, widthPx: 360, heightPx: 270, naturalWidthPx: 360, naturalHeightPx: 270, altText: { en: [], zh: [] }, pictureWords: ['Price ($)', 'S', 'D', 'P0', 'E', '0', 'Q0', 'Quantity'] };
  const p = (id, en, zh) => ({ kind: 'paragraph', id, text: t(en, zh) });
  return {
    ...base,
    id: DOC_ID,
    questions: [
      {
        id: 'lq',
        type: 'structured',
        blocks: [p('lq0', 'Figure 1 shows the market for rice.', '圖 1 顯示白米市場。'), picture],
        parts: [
          {
            id: 'pa',
            blocks: [p('pa0', 'Bad weather destroys part of the rice harvest. With the aid of Figure 1, explain the effect on the equilibrium price and quantity of rice.', '惡劣天氣摧毀部分稻米收成。試以圖 1 解釋此事對白米均衡價格及數量的影響。')],
            marks: 4,
            answer: t('Supply decreases and the supply curve shifts to the left from S to S1. The new equilibrium is E1: the price rises to P1 and the quantity falls to Q1.', '供應減少，供應曲線由 S 向左移至 S1。新均衡點為 E1：價格上升至 P1，數量下跌至 Q1。'),
          },
          {
            id: 'pb',
            blocks: [p('pb0', 'The government imposes a per-unit tax on rice sellers. With the aid of a diagram, explain the effect of the tax on the price paid by buyers.', '政府向白米賣家徵收從量稅。試以圖解釋此稅對買家所付價格的影響。')],
            marks: 4,
            answer: t('The tax raises the cost of production, so the supply curve shifts upward by the amount of the tax. The price paid by buyers rises from P0 to Pb.', '稅項令生產成本上升，供應曲線按稅額向上移。買家所付價格由 P0 上升至 Pb。'),
          },
        ],
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'lq' }],
  };
}

// --- the fake Mentor relay, answering by feature ---------------------------------------------

const TEXT = (en, zh = '') => ({ en, zh });
const SPEC = {
  kind: 'curves', reason: '', placement: 'question', template: '', title: TEXT(''), xAxis: TEXT('Quantity', '數量'), yAxis: TEXT('Price ($)', '價格 ($)'),
  curves: [
    { id: 'd', role: 'demand', slope: 'normal', place: 'mid', label: 'D', shape: 'none', rise: 'rising', start: 'none', cap: 'none', through: [] },
    { id: 's', role: 'supply', slope: 'normal', place: 'mid', label: 'S', shape: 'none', rise: 'rising', start: 'none', cap: 'none', through: [] },
  ],
  shifts: [], levels: [], points: [{ a: 'd', b: 's', name: 'E', xTick: 'Q_0', yTick: 'P_0' }], gaps: [], brackets: [], bands: [], shades: [], marks: [], changeArrows: false,
};
const REPLIES = {
  'diagram.recreate': JSON.stringify({ ...SPEC, seen: ['Price ($)', 'S', 'D', 'P_0', 'E', 'Q_0', 'Quantity'], drawable: 'yes', arrows: [], what: TEXT('supply and demand with the equilibrium E', '供求圖：均衡點 E') }),
  'diagram.answer': JSON.stringify({
    steps: [
      { op: 'shift', curve: 'S', dir: 'left', size: 'medium', label: 'S_1', from: ['a1'] },
      { op: 'meet', a: 'S_1', b: 'D', label: 'E_1', xTick: 'Q_1', yTick: 'P_1', from: ['a2'] },
    ],
    skipped: [],
  }),
  'studio.diagram': JSON.stringify({"kind":"scene","reason":"","placement":"question","template":"","title":{"en":"","zh":""},"xAxis":{"en":"","zh":""},"yAxis":{"en":"","zh":""},"curves":[],"shifts":[],"levels":[],"points":[],"gaps":[],"brackets":[],"bands":[],"shades":[],"marks":[],"changeArrows":false,"asks":{"what":"none","state":"after","markets":[]},"chart":{"type":"bar","categories":[],"series":[],"yTitle":{"en":"","zh":""},"xTitle":{"en":"","zh":""}},"scene":{"type":"unitTax","market":"goods","externality":"none","demand":"normal","supply":"normal","size":"normal","labels":[],"areas":[],"points":[],"ask":"none","gap":false,"stage":"none","binds":"both","mc":"flat","given":["D","S0"],"trade":{"tot":0,"totLine":false,"grow":0,"xGood":{"en":"","zh":""},"yGood":{"en":"","zh":""},"countries":[]}},"flow":{"layout":"columns","nodes":[],"arrows":[],"key":{"dashed":{"en":"","zh":""},"solid":{"en":"","zh":""}}},"lorenz":{"panels":[],"equality":true,"grid":false,"axes":"percent"}}),
};

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
const CREDITS = { status: 'on', balance: 8787, model: 'gemini-4-hydrogen', rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 }, estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 }, extraPct: 10, buyUrl: `https://${MENTOR}/account#ai-credits`, pricingUrl: `https://${MENTOR}/pricing#ai-credits` };
const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`];

// --- the dev server ------------------------------------------------------------------------------

const serving = (base) => fetch(base).then((r) => r.ok).catch(() => false);
const servers = [];
async function ensureServer(base, port, env = {}) {
  if (await serving(base)) return;
  console.log(`dev server not running at ${base} — starting one`);
  const proc = spawn('npx', ['next', 'dev', '-p', port], { stdio: 'ignore', detached: true, env: { ...process.env, ...env } });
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
const SRC = await picturePng(browser);

/** A fresh browser with the paper seeded, signed in on Mentor credits, the relay faked. */
async function open(base, lang, viewport = { width: 1440, height: 900 }) {
  const zh = lang === 'zh';
  const doc = paper(SRC);
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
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
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]), `econ-worksheet:${doc.id}`, JSON.stringify(doc), zh ? 'zh-HK' : 'en', TOKEN],
  );
  const relay = { generates: [], other: [], leaks: [] };
  await context.route((url) => url.hostname === MENTOR, (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/app/v1', '');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (req.headers()['authorization'] !== `Bearer ${TOKEN}`) return route.fulfill(json({ error: 'unauthorized' }, 401));
    if (path === '/ai/credits') return route.fulfill(json(CREDITS));
    if (path === '/ai/generate') {
      let body = {};
      try {
        body = JSON.parse(req.postData() ?? '{}');
      } catch {}
      relay.generates.push(body);
      const reply = REPLIES[body.feature] ?? '{}';
      const response = { candidates: [{ content: { role: 'model', parts: [{ text: reply }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 21000, candidatesTokenCount: 900 } };
      const receipt = { requestId: `req_${relay.generates.length}`, model: 'gemini-4-hydrogen', charged: 12, balance: 8771, estimated: false };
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
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  return { context, page, errors, relay };
}

const WORDS = {
  en: { command: 'Make diagrams for this question', heading: 'Diagrams for Question 1', acceptWith: 'Accept with its figure', accept: 'Accept', verb: 'Make diagrams for this question', stem: 'Figure 1 shows', recreate: 'Picture → editable diagram', model: 'Model answer diagram' },
  zh: { command: '為此題製作圖表', heading: '第 1 題的圖表', acceptWith: '連同其圖表接受', accept: '接受', verb: '為此題製作圖表', stem: 'Figure 1 shows', recreate: '圖片 → 可編輯圖表', model: '參考答案圖表' },
};

const doc = (page) => page.evaluate((id) => JSON.parse(localStorage.getItem(`econ-worksheet:${id}`) ?? '{}'), DOC_ID);
const waitSaved = (page) => page.waitForTimeout(2500);

/** Selects the question (a click on its stem) and opens Make diagrams from ⌘K. */
async function openFromCommand(page, w, query) {
  await page.locator('#print-root').getByText(w.stem).first().click();
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(600);
  await page.keyboard.type(query);
  await page.waitForTimeout(600);
  const cmd = page.getByRole('option', { name: new RegExp(w.command) });
  const found = (await cmd.count()) > 0;
  if (found) await cmd.first().click();
  else await page.keyboard.press('Escape');
  return found;
}

async function run(lang) {
  const w = WORDS[lang];
  const tag = lang === 'zh' ? '-zh' : '';
  const L = `[${lang}]`;
  const { context, page, errors, relay } = await open(URL_BASE, lang);
  const shot = (name) => page.screenshot({ path: join(OUT, `${name}${tag}.png`) });
  const before = JSON.stringify(await doc(page));

  // 1. ⌘K on the selected question.
  check(`${L} 1 ⌘K lists "${w.command}" for the selected question`, await openFromCommand(page, w, lang === 'zh' ? '製作圖表' : 'make diagrams'));
  const dialog = page.getByTestId('make-diagrams');
  await dialog.waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="make-card"][data-state="ready"]').length >= 3, null, { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(500);
  const states = await page.locator('[data-testid="make-card"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-state')));
  check(`${L} 2 three proposals: the copy, the drawing on it, (b)'s model diagram`, states.join(',') === 'ready,ready,ready', states.join(','));
  check(`${L} 2 one call each, in order: recreate, then the diagram maker and the answer drawing`, relay.generates.map((g) => g.feature).join(',') === 'diagram.recreate,studio.diagram,diagram.answer' || relay.generates.map((g) => g.feature).join(',') === 'diagram.recreate,diagram.answer,studio.diagram', relay.generates.map((g) => g.feature).join(','));
  check(`${L} 2 the heading names the question`, (await page.getByText(w.heading).count()) > 0);
  check(`${L} 2 nothing changed before Accept`, JSON.stringify(await doc(page)) === before);
  await shot('1-proposals');
  await dialog.locator('[data-testid="make-card"]').nth(1).scrollIntoViewIfNeeded();
  await shot('2-proposals-scrolled');

  // 3. Accept the drawing: its copy comes with it, one undo step.
  await dialog.getByRole('button', { name: w.acceptWith, exact: true }).first().click();
  await waitSaved(page);
  const one = await doc(page);
  const stem = one.questions[0].blocks;
  check(`${L} 3 the picture's place holds a diagram with a red answer layer, the picture kept`, stem[1]?.kind === 'diagram' && stem[1].diagram.curves.some((c) => c.answer) && stem[1].fromPicture?.id === 'pic1', stem.map((b) => b.kind).join(','));
  await shot('3-accepted-pair');

  // 4. Accept (b)'s model diagram.
  const modelCard = dialog.locator('[data-testid="make-card"][data-state="ready"]');
  const accept = modelCard.getByRole('button', { name: w.accept, exact: true });
  await accept.scrollIntoViewIfNeeded();
  await accept.click();
  await waitSaved(page);
  const two = await doc(page);
  // A lone diagram is stored as answerDiagram (model/answerBlocks.ts: withAnswerBlocks).
  const answerOf = (part) => [part.answerDiagram, ...(part.answerBlocks ?? [])].filter(Boolean);
  const blocks = answerOf(two.questions[0].parts[1]);
  check(`${L} 4 (b)'s answer holds the model diagram, with its answer layer`, blocks.some((b) => b.kind === 'diagram' && b.diagram.curves.some((c) => c.answer)), JSON.stringify(blocks.map((b) => b.kind)));
  await shot('4-all-accepted');

  // 5. Close; undo twice goes back to the paper as it was.
  await page.getByRole('button', { name: lang === 'zh' ? '關閉' : 'Close', exact: true }).last().click();
  await page.waitForTimeout(500);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await waitSaved(page);
  const back = await doc(page);
  check(`${L} 5 two undos: the picture is back and (b) has no diagram`, back.questions[0].blocks[1]?.kind === 'image' && !back.questions[0].parts[1].answerDiagram && !(back.questions[0].parts[1].answerBlocks ?? []).length);
  await shot('5-undone');

  // 6. The ✦ AI menu (⌘J) for the selected question lists it with its count.
  await page.locator('#print-root').getByText(w.stem).first().click();
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+j');
  await page.waitForTimeout(1000);
  const verb = page.getByText(w.verb, { exact: false });
  check(`${L} 6 the ✦ AI menu lists "${w.verb}"`, (await verb.count()) > 0, String(await verb.count()));
  await shot('6-ai-menu');
  await page.keyboard.press('Escape');

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing escaped to a real AI host`, relay.leaks.length === 0 && relay.other.length === 0, [...relay.leaks, ...relay.other].join(' '));
  await context.close();
}

/** The dialog at iPad, iPad Split View and iPhone widths: it opens, fits, its buttons inside. */
async function widths() {
  for (const [name, viewport] of [['ipad', { width: 1024, height: 1366 }], ['splitview', { width: 678, height: 1024 }], ['phone', { width: 390, height: 844 }]]) {
    const { context, page } = await open(URL_BASE, 'en', viewport);
    // At phone width a tap on the page is blocked by the side panel (known since u-w7gs): select through ⌘K's own route.
    await openFromCommand(page, WORDS.en, 'make diagrams').catch(() => false);
    const dialog = page.getByTestId('make-diagrams');
    await dialog.waitFor({ timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const box = (await dialog.count()) ? await dialog.boundingBox() : null;
    check(`[${name}] the dialog opens and fits the width`, box !== null && box.x >= 0 && box.x + box.width <= viewport.width + 1, JSON.stringify(box));
    const buttons = await page.getByRole('button', { name: WORDS.en.acceptWith, exact: true }).first().boundingBox().catch(() => null);
    check(`[${name}] "${WORDS.en.acceptWith}" is inside the screen`, buttons === null || (buttons.x >= 0 && buttons.x + buttons.width <= viewport.width + 1), JSON.stringify(buttons));
    await page.screenshot({ path: join(OUT, `7-${name}.png`) });
    await context.close();
  }
}

async function release() {
  const base = `http://localhost:${RELEASE_PORT}`;
  // Next runs one dev server per folder: the develop one stops first.
  stopServers();
  servers.length = 0;
  await new Promise((r) => setTimeout(r, 3000));
  await ensureServer(base, RELEASE_PORT, { NEXT_PUBLIC_RELEASE_BUILD: '1' });
  const { context, page, relay } = await open(base, 'en');
  const found = await openFromCommand(page, WORDS.en, 'make diagrams');
  check('[release build] no ⌘K entry', !found);
  check('[release build] no dialog', (await page.getByTestId('make-diagrams').count()) === 0);
  check('[release build] no AI call', relay.generates.length === 0);
  await page.screenshot({ path: join(OUT, '8-release-build.png') });
  await context.close();
}

try {
  await run('en');
  await run('zh');
  await widths();
  if (RELEASE) await release();
} catch (e) {
  console.error(e);
  failures += 1;
} finally {
  await browser.close();
  stopServers();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
