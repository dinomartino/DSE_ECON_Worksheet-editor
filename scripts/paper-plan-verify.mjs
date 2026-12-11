import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of Document setup's Paper plan tab (k-0760): Topics, Target and Classes left
 * the Worksheet tab for a tab of their own. On a paper with a topic scope, a target and a class:
 * the Worksheet tab no longer holds them; the Paper plan tab does, and its Topics picker opens
 * and fits the screen; ⌘K "Topics", "Target" and "Classes" open Setup on that tab at the row;
 * the toolbar summary ("Set a target in Setup") opens it too; a target typed there is saved with
 * the paper. Mac (1440), 中文 Mac, iPad portrait (touch), iPad Split View (678, touch), iPhone
 * (390, touch, full-screen dialog). No AI is called; every provider host is blocked.
 *
 *   node scripts/paper-plan-verify.mjs [--out=/home/workspace/Outbox/k-0760/after] [--port=3760] [--only=mac,zh,ipad,split,iphone] [--before]
 *
 * `--before` only takes the Worksheet tab's pictures (the build before the tab existed).
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const BEFORE = args.includes('--before');
const OUT = opt('out', `/home/workspace/Outbox/k-0760/${BEFORE ? 'before' : 'after'}`);
const PORT = opt('port', '3760');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,ipad,split,iphone').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// --- the paper: scope C–E, a target, one class -----------------------------------------------------

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const base = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
const mc = (id, en, zh, tags) => ({
  id,
  type: 'mcq',
  tags,
  blocks: [{ kind: 'paragraph', id: `${id}-s`, text: t(en, zh) }],
  options: ['A', 'B', 'C', 'D'].map((l) => ({ id: `${id}-${l}`, text: t(`Option ${l}`, `選項 ${l}`) })),
  answerIndex: 0,
});
const questions = [
  mc('q1', 'A rise in the price of rice leads to a fall in its quantity demanded. This illustrates', '白米價格上升令其需求量下降。這說明了', ['C.law-of-demand']),
  mc('q2', 'Which of the following is a trade barrier?', '下列哪項是貿易障礙？', ['J.trade']),
  mc('q3', 'The price elasticity of demand for salt is low because', '食鹽的需求價格彈性低，因為', ['C.ped']),
];
const PAPER = {
  ...base,
  id: 'plan-p1',
  name: 'S5 Uniform Test',
  title: t('S5 Uniform Test'),
  questions,
  layout: [],
  flow: questions.map((q) => ({ type: 'question', id: q.id })),
  paperSet: undefined,
  coverageReports: undefined,
  topicScope: ['C', 'D', 'E'],
  target: { marks: 40, minutes: 45 },
  classes: ['5A', '5B'],
  satOn: '2026-11-20',
  updatedAt: '2026-12-07T08:00:00.000Z',
};

const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', 'dseconmentor.com', 'www.dseconmentor.com'];

// --- the dev server ------------------------------------------------------------------------------

const serving = (b) => fetch(b).then((r) => r.ok).catch(() => false);
if (!(await serving(URL_BASE))) {
  console.log(`dev server not running at ${URL_BASE} — starting one`);
  spawn('npx', ['next', 'dev', '-p', PORT], { stdio: 'ignore', detached: true }).unref();
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline && !(await serving(URL_BASE))) await new Promise((r) => setTimeout(r, 500));
}
const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'zh' },
  ipad: { viewport: { width: 1024, height: 1366 }, touch: true, lang: 'en' },
  split: { viewport: { width: 678, height: 1024 }, touch: true, lang: 'en' },
  iphone: { viewport: { width: 390, height: 844 }, touch: true, mobile: true, lang: 'en' },
};
const WORDS = {
  en: { worksheet: 'Worksheet', plan: 'Paper plan', topics: 'Topics', target: 'Target', classes: 'Classes', openSetup: 'Open Setup', setTarget: 'Set a target in Setup', marks: 'Marks' },
  zh: { worksheet: '工作紙', plan: '試卷規劃', topics: '課題範圍', target: '目標', classes: '班別', openSetup: '開啟頁面設定', setTarget: '在頁面設定中設定目標', marks: '總分' },
};

async function press(locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}

async function open(device) {
  const zh = device.lang === 'zh';
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, hasTouch: device.touch, isMobile: Boolean(device.mobile) });
  context.setDefaultTimeout(20_000);
  const index = [{ id: PAPER.id, title: PAPER.name, updatedAt: PAPER.updatedAt }];
  await context.addInitScript(
    ([version, index, key, body, ui]) => {
      if (!localStorage.getItem('econ-worksheet-index')) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'both' }));
        localStorage.setItem('econ-worksheet-index', index);
        localStorage.setItem(key, body);
      }
    },
    [APP_VERSION, JSON.stringify(index), `econ-worksheet:${PAPER.id}`, JSON.stringify(PAPER), zh ? 'zh-HK' : 'en'],
  );
  const leaks = [];
  await context.route((url) => BLOCKED.includes(url.hostname), (route) => {
    leaks.push(route.request().url());
    return route.fulfill({ status: 599, body: 'blocked' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  return { context, page, errors, leaks };
}

const fits = async (locator, device) => {
  const box = await locator.boundingBox();
  return Boolean(box) && box.x >= -1 && box.x + box.width <= device.viewport.width + 1;
};

async function palette(page, words) {
  await page.keyboard.press('Escape');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+K' : 'Control+K');
  await page.waitForTimeout(400);
  await page.keyboard.type(words);
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
}

const openTab = async (page) => (await page.locator('[role="dialog"] [data-dialog-tabs] [role="tab"][aria-selected="true"]').first().textContent()) ?? '';

async function run(name) {
  const device = DEVICES[name];
  const w = WORDS[device.lang];
  const L = `[${name}]`;
  const { context, page, errors, leaks } = await open(device);
  const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });

  await press(page.getByRole('button', { name: /S5 Uniform Test/ }).first(), device.touch);
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);

  // 1. Setup opens on the Worksheet tab.
  await palette(page, w.openSetup);
  const dialog = page.getByRole('dialog').first();
  await dialog.waitFor();
  check(`${L} 1 Setup opens on the Worksheet tab`, (await openTab(page)).startsWith(w.worksheet), await openTab(page));
  const scopeRow = dialog.locator('[data-topic-scope-setting]');
  if (BEFORE) {
    await scopeRow.scrollIntoViewIfNeeded().catch(() => {});
    await page.waitForTimeout(300);
    await shot('1-worksheet-tab');
    await context.close();
    return;
  }
  check(`${L} 1 the Worksheet tab no longer holds Topics`, (await scopeRow.count()) === 0);
  const worksheetText = (await dialog.textContent()) ?? '';
  check(`${L} 1 nor Target or Classes`, !worksheetText.includes(w.setTarget) && !(await dialog.locator('input[type="date"]').count()));
  await dialog.locator('[data-dialog-tabs] > div > div').last().evaluate((el) => {
    const pane = el.querySelector('[data-scroll-pane]') ?? el;
    pane.scrollTop = pane.scrollHeight;
  }).catch(() => {});
  await shot('1-worksheet-tab');

  // 2. The Paper plan tab: Topics with its counts, Target, Classes.
  const planTab = dialog.getByRole('tab', { name: new RegExp(w.plan) });
  check(`${L} 2 Setup has a Paper plan tab`, (await planTab.count()) === 1);
  await press(planTab, device.touch);
  await page.waitForTimeout(500);
  check(`${L} 2 it holds Topics with the counts`, (await scopeRow.count()) === 1 && (await scopeRow.locator('[data-scope-counts]').count()) === 1);
  check(`${L} 2 Target and Classes`, (await dialog.locator('input[type="date"]').count()) === 1 && ((await dialog.textContent()) ?? '').includes(w.target));
  check(`${L} 2 the classes are kept`, ((await dialog.textContent()) ?? '').includes('5A') && ((await dialog.textContent()) ?? '').includes('5B'));
  check(`${L} 2 the tab fits the screen`, await fits(scopeRow, device));
  await shot('2-plan-tab');

  // 3. The Topics picker opens inside the tab.
  await press(scopeRow.locator('[data-scope-toggle]'), device.touch);
  await page.waitForTimeout(400);
  check(`${L} 3 Choose… opens the picker`, (await scopeRow.locator('[data-scope-picker]').count()) === 1);
  check(`${L} 3 the picker fits the screen`, await fits(scopeRow.locator('[data-scope-picker]'), device));
  await shot('3-picker');

  // 4. A target typed here is saved with the paper.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  if (await dialog.isVisible().catch(() => false)) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  await palette(page, w.target);
  check(`${L} 4 ⌘K Target opens Setup on Paper plan`, (await openTab(page)).startsWith(w.plan), await openTab(page));
  const marks = page.getByRole('dialog').first().getByLabel(w.marks, { exact: true }).first();
  await marks.fill('50');
  await marks.press('Tab');
  await page.waitForTimeout(1500);
  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').target, `econ-worksheet:${PAPER.id}`);
  check(`${L} 4 the target is saved with the paper`, saved?.marks === 50 && saved?.minutes === 45, JSON.stringify(saved));

  // 5. ⌘K Topics and Classes open the same tab at their row.
  for (const [what, words] of [['Topics', w.topics], ['Classes', w.classes]]) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await palette(page, words);
    check(`${L} 5 ⌘K ${what} opens Setup on Paper plan`, (await openTab(page)).startsWith(w.plan), await openTab(page));
    check(`${L} 5 and outlines the row`, (await page.locator('[data-setting-found]').count()) === 1);
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  // 6. The toolbar summary (where the toolbar shows) opens Paper plan.
  const summary = page.locator(`button[title*="${w.setTarget}"]`).first();
  if ((await summary.count()) > 0 && (await summary.isVisible().catch(() => false))) {
    await press(summary, device.touch);
    await page.waitForTimeout(700);
    check(`${L} 6 the toolbar summary opens Setup on Paper plan`, (await openTab(page)).startsWith(w.plan), await openTab(page));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    // And the toolbar's Setup button still opens on Worksheet.
    await press(page.getByRole('button', { name: w.worksheet === '工作紙' ? '頁面設定' : 'Setup', exact: true }).first(), device.touch);
    await page.waitForTimeout(700);
    check(`${L} 6 the Setup button still opens on Worksheet`, (await openTab(page)).startsWith(w.worksheet), await openTab(page));
    await page.keyboard.press('Escape');
  } else check(`${L} 6 the toolbar summary is hidden only below 1280 (xl)`, device.viewport.width < 1280, 'not visible');

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing left the machine`, leaks.length === 0, leaks.join(' '));
  await context.close();
}

for (const name of ONLY) await run(name);
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
