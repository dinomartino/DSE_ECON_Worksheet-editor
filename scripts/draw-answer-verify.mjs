import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of ✦ Draw the answer on the diagram (k-0654): a part's answer says the demand
 * curve shifts right, the (faked) Mentor relay replies with three steps, the proposal dialog shows
 * them, Accept draws them in red on the question's diagram (Teacher version and Marking scheme,
 * never Student), one Undo takes them away, and the diagram editor's own button opens the same
 * dialog. English, then 中文. With --release, a second server built with
 * NEXT_PUBLIC_RELEASE_BUILD=1 must show neither button.
 *
 * Nothing leaves the machine: Mentor's host is answered by a stand-in, every provider host is
 * blocked, and a check fails if a request escaped.
 *
 *   node scripts/draw-answer-verify.mjs [--out=/home/workspace/Outbox/k-0654/shots] [--port=3654] [--release]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0654/shots');
const PORT = opt('port', '3654');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const RELEASE = args.includes('--release');
const RELEASE_PORT = opt('release-port', '3655');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Draw answer verify';
const TOKEN = 'dsm_draw_answer_verify_0123456789abcdef';
const MENTOR = 'dseconmentor.com';
const RED = /#c00000/i;

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// --- the paper -------------------------------------------------------------------------------

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const sub = (base, n) => [{ text: base }, { text: n, vertAlign: 'subscript' }];
function diagramBlock() {
  return {
    kind: 'diagram',
    id: 'dq1',
    diagram: {
      x: { title: t('Quantity', '數量') },
      y: { title: t('Price', '價格') },
      curves: [
        { id: 'cD', points: [{ x: 0.08, y: 0.88 }, { x: 0.86, y: 0.12 }], shape: 'straight', label: t('D'), labelAt: 'end' },
        { id: 'cS', points: [{ x: 0.08, y: 0.12 }, { x: 0.86, y: 0.88 }], shape: 'straight', label: t('S'), labelAt: 'end' },
      ],
      points: [
        {
          id: 'p0',
          at: { x: 0.47, y: 0.5 },
          labelSide: 'right',
          dot: true,
          dropTo: ['x', 'y'],
          xTickLabel: { en: sub('Q', '0'), zh: sub('Q', '0') },
          yTickLabel: { en: sub('P', '0'), zh: sub('P', '0') },
          anchor: { cross: ['cD', 'cS'] },
        },
      ],
      labels: [],
      arrows: [],
      showOrigin: true,
      templateId: 'supply-demand',
    },
    widthPx: 320,
    heightPx: 275,
    altText: t('Supply and demand', '供應與需求'),
  };
}

function paper() {
  const base = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
  const doc = {
    ...base,
    id: 'draw-answer-verify',
    questions: [
      {
        id: 'dq',
        type: 'structured',
        blocks: [{ kind: 'paragraph', id: 'dq0', text: t('Study the figure below.', '細閱下圖。') }, diagramBlock()],
        parts: [
          {
            id: 'dqa',
            blocks: [{ kind: 'paragraph', id: 'dqa0', text: t('Explain the effect of an increase in income on the market.', '解釋收入增加對市場的影響。') }],
            marks: 4,
            answer: t(
              'An increase in income raises demand, so the demand curve shifts to the right from D to D1. At the new equilibrium E1, the price rises to P1 and the quantity rises to Q1.',
              '收入增加令需求上升，需求曲線由 D 右移至 D1。在新均衡點 E1，價格上升至 P1，交易量增加至 Q1。',
            ),
          },
        ],
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'dq' }],
  };
  return doc;
}

// --- the fake Mentor relay ----------------------------------------------------------------------

const NO_ROLES = { demand: '', supply: '', shifted: '', mr: '', mc: '', control: '', world: '', raised: '' };
const step = (o) => ({ op: '', curve: '', dir: '', size: '', label: '', labelZh: '', a: '', b: '', xTick: '', yTick: '', kind: '', side: '', of: '', preset: '', roles: NO_ROLES, axes: [], from: [], ...o });
const REPLY = JSON.stringify({
  steps: [
    step({ op: 'shift', curve: 'D', dir: 'right', size: 'medium', label: 'D_1', from: ['a1'] }),
    step({ op: 'meet', label: 'E_1', a: 'D_1', b: 'S', xTick: 'Q_1', yTick: 'P_1', from: ['a2'] }),
    step({ op: 'change', a: 'P_0', b: 'P_1', axes: ['x', 'y'], from: ['a2'] }),
  ],
  skipped: [],
});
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

/** A fresh browser with the paper seeded, signed in on Mentor credits, the relay faked. */
async function open(base, lang) {
  const zh = lang === 'zh';
  const doc = paper();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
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
      const usage = { promptTokenCount: 1500, candidatesTokenCount: 400 };
      const response = { candidates: [{ content: { role: 'model', parts: [{ text: REPLY }] }, finishReason: 'STOP' }], usageMetadata: usage };
      const receipt = { requestId: `req_${relay.generates.length}`, model: 'gemini-4-hydrogen', charged: 12, balance: 8775, estimated: false };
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
  return { context, page, errors, relay, zh };
}

const WORDS = {
  en: { teacher: 'Teacher', student: 'Student', key: 'Marking scheme', stem: 'Study the figure below.', draw: '✦ Draw on the diagram', fromAnswer: '✦ Draw from the answer', accept: 'Accept', discard: 'Discard', show: 'Show on the page', answer: 'Answer' },
  zh: { teacher: '教師版', student: '學生版', key: '評卷參考', stem: 'Study the figure below.', draw: '✦ 在圖表上繪製', fromAnswer: '✦ 按答案繪圖', accept: '接受', discard: '捨棄', show: '在頁面上顯示', answer: '答案' },
};

/** Switch the page's view by its radio and wait. */
async function view(page, name) {
  await page.getByRole('radio', { name, exact: true }).first().click();
  await page.waitForTimeout(2000);
}

/** The question's diagram on the page (the first one): its SVG markup. */
const pageSvg = (page) => page.locator('#print-root [data-figure-block] svg').first().evaluate((el) => el.outerHTML);
const pageHasRed = async (page) => RED.test(await pageSvg(page));

async function run(lang) {
  const w = WORDS[lang];
  const tag = lang === 'zh' ? '-zh' : '';
  const { context, page, errors, relay } = await open(URL_BASE, lang);
  const L = `[${lang}]`;
  const shot = (name) => page.screenshot({ path: join(OUT, `${name}${tag}.png`) });

  await view(page, w.teacher);
  check(`${L} before: the question's diagram has no red`, !(await pageHasRed(page)));

  // 1. Select the question, open part (a), find the button.
  await page.locator('#print-root').getByText(w.stem).first().click();
  await page.waitForTimeout(800);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const group = page.getByText(w.answer, { exact: true });
  if ((await group.count()) === 0) {
    await page.locator(`button[title="${w.show}"][aria-expanded="false"]`).first().click();
    await page.waitForTimeout(800);
  }
  const button = page.getByRole('button', { name: w.draw });
  await button.first().scrollIntoViewIfNeeded().catch(() => {});
  check(`${L} 1 the right panel shows "${w.draw}"`, (await button.count()) > 0 && (await button.first().isVisible()), String(await button.count()));
  await shot('1-panel-button');

  // 2. Click it: the proposal.
  await button.first().click();
  const dialog = page.getByTestId('draw-answer-proposal');
  await dialog.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(800);
  const dialogSvg = await dialog.locator('svg').first().evaluate((el) => el.outerHTML);
  check(`${L} 2 the dialog's diagram has red (#C00000) strokes`, RED.test(dialogSvg));
  const checks = await dialog.locator('input[type="checkbox"]').count();
  const listed = await dialog.locator('li').count();
  check(`${L} 2 the dialog lists 3 steps (${checks} checkboxes, ${listed} list items)`, checks === 3 || listed === 3, `${checks}/${listed}`);
  check(`${L} 2 one AI call, feature diagram.answer`, relay.generates.length === 1 && relay.generates[0].feature === 'diagram.answer', JSON.stringify(relay.generates.map((g) => g.feature)));
  await shot('2-proposal');

  // 3. Nothing changed before Accept; then Accept.
  check(`${L} 3 before Accept the page's diagram still has no red`, !(await pageHasRed(page)));
  await page.getByRole('button', { name: w.accept, exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.waitForTimeout(1500);
  check(`${L} 3 after Accept the Teacher page's diagram has red`, await pageHasRed(page));
  await page.locator('#print-root [data-figure-block]').first().scrollIntoViewIfNeeded();
  await shot('3-teacher-after-accept');

  await view(page, w.student);
  check(`${L} 3 the Student version's diagram has no red`, !(await pageHasRed(page)));
  await shot('3-student');

  await view(page, w.key);
  await page.waitForSelector('#print-root[data-answer-key] .paper', { timeout: 30_000 });
  const keySvgs = await page.locator('#print-root[data-answer-key] svg').evaluateAll((els) => els.map((e) => e.outerHTML));
  check(`${L} 3 the Marking scheme prints the figure with red (${keySvgs.length} figures)`, keySvgs.some((s) => RED.test(s)));
  await shot('3-marking-scheme');

  // 4. Undo once.
  await view(page, w.teacher);
  check(`${L} 4 (back on Teacher) red is still there before Undo`, await pageHasRed(page));
  await page.locator('#print-root').getByText(w.stem).first().click().catch(() => {});
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(1500);
  check(`${L} 4 one Undo removes the red`, !(await pageHasRed(page)));
  await shot('4-after-undo');

  // 5. The diagram editor's button (English run only does the clicking; 中文 checks the label).
  const figure = page.locator('#print-root [data-figure-block] button').first();
  await figure.scrollIntoViewIfNeeded();
  await figure.dblclick();
  await page.waitForTimeout(1500);
  const draw = page.getByRole('button', { name: w.fromAnswer });
  check(`${L} 5 the diagram editor's Draw toolbar shows "${w.fromAnswer}"`, (await draw.count()) > 0 && (await draw.first().isVisible()), String(await draw.count()));
  await draw.first().scrollIntoViewIfNeeded().catch(() => {});
  await shot('5-diagram-editor');
  const before = await page.evaluate(() => localStorage.getItem('econ-worksheet:draw-answer-verify'));
  await draw.first().click();
  await dialog.waitFor({ timeout: 30_000 });
  check(`${L} 5 the dialog opens from the editor, no part picker`, (await page.getByText(lang === 'zh' ? '按哪一部分的答案繪圖？' : "Which part's answer?").count()) === 0);
  await shot('5-editor-dialog');
  await page.getByRole('button', { name: w.discard, exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.waitForTimeout(1200);
  const after = await page.evaluate(() => localStorage.getItem('econ-worksheet:draw-answer-verify'));
  check(`${L} 5 Discard changes nothing (stored paper ${before === after ? 'identical' : 'differs'}, no red)`, before === after && !RED.test(after ?? ''));

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing escaped to a real AI host`, relay.leaks.length === 0 && relay.other.length === 0, [...relay.leaks, ...relay.other].join(' '));
  await context.close();
}

async function release() {
  const base = `http://localhost:${RELEASE_PORT}`;
  await ensureServer(base, RELEASE_PORT, { NEXT_PUBLIC_RELEASE_BUILD: '1' });
  const { context, page, relay } = await open(base, 'en');
  await view(page, WORDS.en.teacher);
  await page.locator('#print-root').getByText(WORDS.en.stem).first().click();
  await page.waitForTimeout(800);
  const a = await page.getByRole('button', { name: WORDS.en.draw }).count();
  const figure = page.locator('#print-root [data-figure-block] button').first();
  await figure.scrollIntoViewIfNeeded();
  await figure.dblclick();
  await page.waitForTimeout(1500);
  const b = await page.getByRole('button', { name: WORDS.en.fromAnswer }).count();
  check(`[release build] neither button appears (${a}, ${b})`, a === 0 && b === 0);
  await page.screenshot({ path: join(OUT, '7-release-build.png') });
  check('[release build] no AI call', relay.generates.length === 0);
  await context.close();
}

try {
  await run('en');
  await run('zh');
  if (RELEASE) await release();
} catch (e) {
  console.log(`FAIL  script error: ${e.message}`);
  failures += 1;
} finally {
  await browser.close();
  stopServers();
}
console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
console.log(`files in ${OUT}`);
process.exit(failures === 0 ? 0 : 1);
