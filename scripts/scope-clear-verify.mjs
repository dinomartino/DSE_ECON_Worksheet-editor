import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of the topic picker's Clear all and Only this topic (k-0766): on a paper on
 * all topics, Setup → Paper plan → Topics → Choose…; Clear all unticks everything, says "Pick
 * at least one topic", keeps Done shut and stores nothing (the paper stays on all topics);
 * ticking one topic stores it; a topic row's Only keeps just that topic; All topics ticks
 * everything again. Then New worksheet: Clear all blocks Create until a topic is ticked.
 * Mac (1440), 中文 Mac, iPad portrait (touch), iPad Split View (678, touch), iPhone (390,
 * touch). No AI is called; every provider host is blocked.
 *
 *   node scripts/scope-clear-verify.mjs [--out=/home/workspace/Outbox/k-0766/after] [--port=3766] [--only=mac,zh,ipad,split,iphone] [--before]
 *
 * `--before` only takes the open picker's picture (the build before Clear all existed).
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const BEFORE = args.includes('--before');
const OUT = opt('out', `/home/workspace/Outbox/k-0766/${BEFORE ? 'before' : 'after'}`);
const PORT = opt('port', '3766');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,ipad,split,iphone').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// --- the paper: all topics ------------------------------------------------------------------------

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
const questions = [mc('q1', 'The price elasticity of demand for salt is low because', '食鹽的需求價格彈性低，因為', ['C.ped'])];
const PAPER = {
  ...base,
  id: 'scope-quiz',
  name: 'S4 Quiz on elasticity',
  title: t('S4 Quiz on elasticity'),
  questions,
  layout: [],
  flow: questions.map((q) => ({ type: 'question', id: q.id })),
  paperSet: undefined,
  coverageReports: undefined,
  topicScope: undefined,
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
  en: { plan: 'Paper plan', topics: 'Topics', all: 'All topics', none: 'No topics picked', pickOne: 'Pick at least one topic', newWorksheet: 'New worksheet', create: 'Create worksheet', name: 'Name' },
  zh: { plan: '試卷規劃', topics: '課題範圍', all: '全部課題', none: '未選擇課題', pickOne: '請至少選擇一個課題', newWorksheet: '新增工作紙', create: '建立工作紙', name: '名稱' },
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

const stored = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').topicScope ?? null, `econ-worksheet:${PAPER.id}`);
// The editor autosaves 1.2 s after the last change: wait for the paper to say `want`.
async function storedAs(page, want) {
  const deadline = Date.now() + 5000;
  let got;
  while (Date.now() < deadline) {
    got = JSON.stringify(await stored(page));
    if (got === want) return got;
    await page.waitForTimeout(200);
  }
  return got;
}
const ticked = (scope) => scope.locator('[data-scope-topic] > div input[type="checkbox"]:checked').count();

async function run(name) {
  const device = DEVICES[name];
  const w = WORDS[device.lang];
  const L = `[${name}]`;
  const { context, page, errors, leaks } = await open(device);
  const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });

  await press(page.getByRole('button', { name: /S4 Quiz on elasticity/ }).first(), device.touch);
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);

  // 1. ⌘K Topics → Setup → Paper plan → Choose…: every topic ticked, All topics pressed.
  await palette(page, w.topics);
  const dialog = page.getByRole('dialog').first();
  await dialog.waitFor();
  const scope = dialog.locator('[data-topic-scope]').first();
  await press(scope.locator('[data-scope-toggle]'), device.touch);
  await page.waitForTimeout(400);
  check(`${L} 1 the picker opens with all 12 topics ticked`, (await ticked(scope)) === 12);
  await scope.locator('[data-scope-picker]').scrollIntoViewIfNeeded();
  await shot('1-picker');
  if (BEFORE) {
    await context.close();
    return;
  }

  // 2. Clear all: nothing ticked, the hint, Done shut, nothing stored.
  const clear = scope.locator('[data-quick="none"]');
  check(`${L} 2 Clear all sits with the quick picks`, (await clear.count()) === 1 && (await fits(clear, device)));
  await press(clear, device.touch);
  await page.waitForTimeout(500);
  check(`${L} 2 Clear all unticks every topic`, (await ticked(scope)) === 0);
  check(`${L} 2 it says to pick at least one topic`, ((await scope.locator('[data-scope-empty]').textContent()) ?? '').includes(w.pickOne));
  check(`${L} 2 the summary says no topics picked`, ((await scope.locator('[data-scope-summary]').textContent()) ?? '').includes(w.none));
  check(`${L} 2 Done is shut while nothing is ticked`, await scope.locator('[data-scope-toggle]').isDisabled());
  check(`${L} 2 no preset is pressed`, (await scope.locator('[data-quick][aria-pressed="true"]').count()) === 0);
  check(`${L} 2 Clear all is off once cleared`, await clear.isDisabled());
  await page.waitForTimeout(1600);
  check(`${L} 2 the paper keeps all topics (nothing stored)`, (await stored(page)) === null, JSON.stringify(await stored(page)));
  await scope.locator('[data-scope-picker]').scrollIntoViewIfNeeded();
  await shot('2-cleared');

  // 3. Tick C back: stored, Done open again.
  await press(scope.locator('[data-scope-topic="C"] > div input[type="checkbox"]'), device.touch);
  await page.waitForTimeout(800);
  const c = await storedAs(page, '["C"]');
  check(`${L} 3 ticking C stores C`, c === '["C"]', c);
  check(`${L} 3 the hint is gone and Done is open`, (await scope.locator('[data-scope-empty]').count()) === 0 && !(await scope.locator('[data-scope-toggle]').isDisabled()));
  await press(scope.locator('[data-quick="all"]'), device.touch);
  await page.waitForTimeout(600);
  const all = await storedAs(page, 'null');
  check(`${L} 3 All topics ticks everything again`, (await ticked(scope)) === 12 && all === 'null', `${await ticked(scope)} ticked, stored ${all}`);

  // 4. Only this topic on E: hover shows it on a Mac, a small button on touch.
  const row = scope.locator('[data-scope-topic="E"]');
  const only = row.locator('[data-only]');
  await row.scrollIntoViewIfNeeded();
  if (!device.touch) await row.hover();
  await page.waitForTimeout(250);
  check(`${L} 4 the row offers Only this topic`, (await only.count()) === 1 && (await only.isVisible()) && (await fits(only, device)));
  check(`${L} 4 Only's button is reachable (≥ 32 px tall${device.touch ? ', 40 on touch' : ''})`, ((await only.boundingBox())?.height ?? 0) >= (device.touch ? 39 : 31), JSON.stringify(await only.boundingBox()));
  await shot('4-only-offered');
  await press(only, device.touch);
  await page.waitForTimeout(800);
  const e = await storedAs(page, '["E"]');
  check(`${L} 4 Only keeps E alone`, e === '["E"]' && (await ticked(scope)) === 1, e);
  check(`${L} 4 the summary reads E`, ((await scope.locator('[data-scope-summary]').textContent()) ?? '').trim() === 'E');
  await scope.locator('[data-scope-picker]').scrollIntoViewIfNeeded();
  await shot('4-only-e');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  if (await dialog.isVisible().catch(() => false)) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }

  // 5. New worksheet: Clear all blocks Create until a topic is ticked.
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await press(page.getByRole('button', { name: w.newWorksheet }).first(), device.touch);
  const form = page.getByRole('dialog').first();
  await form.waitFor();
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('econ-worksheet-index') ?? '[]').length);
  await form.getByLabel(w.name, { exact: false }).first().fill('Topic C quiz');
  const field = form.locator('[data-topic-scope]').first();
  await press(field.locator('[data-scope-toggle]'), device.touch);
  await press(field.locator('[data-quick="none"]'), device.touch);
  await page.waitForTimeout(300);
  await press(form.getByRole('button', { name: w.create }).first(), device.touch);
  await page.waitForTimeout(800);
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('econ-worksheet-index') ?? '[]').length);
  check(`${L} 5 Create does nothing while no topic is ticked`, after === before && (await form.isVisible()), `${before} → ${after}`);
  check(`${L} 5 and the field says to pick one`, (await field.locator('[data-scope-empty]').isVisible()));
  await shot('5-new-empty');
  await press(field.locator('[data-scope-topic="C"] [data-only]'), device.touch);
  await page.waitForTimeout(300);
  await press(form.getByRole('button', { name: w.create }).first(), device.touch);
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  const made = await page.evaluate(() => {
    const index = JSON.parse(localStorage.getItem('econ-worksheet-index') ?? '[]');
    const row = index.find((r) => String(r.title ?? r.name ?? '').includes('Topic C quiz'));
    return row ? JSON.parse(localStorage.getItem(`econ-worksheet:${row.id}`) ?? '{}').topicScope ?? null : 'missing';
  });
  check(`${L} 5 with C ticked, the new paper is made on C`, JSON.stringify(made) === '["C"]', JSON.stringify(made));

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing left the machine`, leaks.length === 0, leaks.join(' '));
  await context.close();
}

for (const name of ONLY) await run(name);
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
