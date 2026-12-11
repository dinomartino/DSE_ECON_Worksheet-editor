import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of the cover's own watermark tick (k-0775, user u-9mam): on a mock paper with
 * a cover and a watermark, Document setup → Cover (Cover options: **Watermark on the cover**) and
 * Page → Watermark (**Print it on the cover**) show the tick, ticked; unticking it stores `watermark.cover: false`, the cover
 * sheet loses its watermark and every body sheet keeps it; the Page tab's tick follows.
 * Mac (1440), 中文 Mac, iPad portrait (834, touch), iPhone (390, touch). No AI is called.
 *
 *   node scripts/cover-watermark-verify.mjs <seed.json> [--out=…] [--port=3176] [--only=mac,zh,ipad,iphone] [--before]
 *
 * `<seed.json>`: a saved worksheet with a cover and a watermark (`serializeWorksheet`).
 * `--before` only takes the pictures (the build before the tick existed).
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const SEED = args.find((a) => !a.startsWith('--'));
if (!SEED) {
  console.error('usage: node scripts/cover-watermark-verify.mjs <seed.json> [--out=…] [--port=…] [--before]');
  process.exit(2);
}
const BEFORE = args.includes('--before');
const OUT = opt('out', `/tmp/cover-watermark/${BEFORE ? 'before' : 'after'}`);
const URL_BASE = opt('url', `http://localhost:${opt('port', '3176')}`);
const ONLY = opt('only', 'mac,zh,ipad,iphone').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const PAPER = JSON.parse(readFileSync(SEED, 'utf8'));
const NAME = PAPER.name || 'Mock watermark';
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', 'dseconmentor.com', 'www.dseconmentor.com'];
const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'zh' },
  ipad: { viewport: { width: 834, height: 1194 }, touch: true, lang: 'en' },
  iphone: { viewport: { width: 390, height: 844 }, touch: true, mobile: true, lang: 'en' },
};
const WORDS = {
  en: { openSetup: 'Open Setup', cover: 'Cover', page: 'Page', onCover: 'Print it on the cover', coverOptions: 'Watermark on the cover' },
  zh: { openSetup: '開啟頁面設定', cover: '封面', page: '頁面', onCover: '在封面列印', coverOptions: '封面印上浮水印' },
};

const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

async function press(locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}

async function open(device) {
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, hasTouch: device.touch, isMobile: Boolean(device.mobile) });
  context.setDefaultTimeout(20_000);
  const index = [{ id: PAPER.id, title: NAME, updatedAt: PAPER.updatedAt }];
  await context.addInitScript(
    ([version, index, key, body, ui]) => {
      if (!localStorage.getItem('econ-worksheet-index')) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'en' }));
        localStorage.setItem('econ-worksheet-index', index);
        localStorage.setItem(key, body);
      }
    },
    [APP_VERSION, JSON.stringify(index), `econ-worksheet:${PAPER.id}`, JSON.stringify(PAPER), device.lang === 'zh' ? 'zh-HK' : 'en'],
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

async function openSetup(page, words) {
  await page.keyboard.press('Escape');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+K' : 'Control+K');
  await page.waitForTimeout(400);
  await page.keyboard.type(words);
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
}

const marks = (page) =>
  page.evaluate(() => {
    const cover = document.querySelector('#print-root [data-cover-page]');
    const body = [...document.querySelectorAll('#print-root [data-page-index]')].filter((el) => el.getAttribute('data-page-index') !== '-1');
    return {
      cover: cover ? cover.querySelectorAll('[data-watermark]').length : -1,
      body: body.map((el) => el.querySelectorAll('[data-watermark]').length > 0),
    };
  });

async function run(name) {
  const device = DEVICES[name];
  const w = WORDS[device.lang];
  const L = `[${name}]`;
  const { context, page, errors, leaks } = await open(device);
  const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });

  await press(page.getByRole('button', { name: new RegExp(NAME) }).first(), device.touch);
  await page.waitForSelector('#print-root [data-cover-page]', { timeout: 60_000 });
  await page.waitForTimeout(1500);

  const start = await marks(page);
  check(`${L} 0 the cover and every body sheet start with the watermark`, start.cover > 0 && start.body.length > 0 && start.body.every(Boolean), JSON.stringify(start));

  // 1. Setup → Cover: the cover options.
  await openSetup(page, w.openSetup);
  const dialog = page.getByRole('dialog').first();
  await dialog.waitFor();
  await press(dialog.getByRole('tab', { name: new RegExp(`^${w.cover}`) }), device.touch);
  await page.waitForTimeout(500);
  const coverTick = dialog.getByRole('checkbox', { name: w.coverOptions });
  const examiner = dialog.getByRole('checkbox').last();
  await (BEFORE ? examiner : coverTick).scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(300);
  await shot('1-cover-tab');
  if (BEFORE) {
    await press(dialog.getByRole('tab', { name: new RegExp(`^${w.page}`) }), device.touch);
    await page.waitForTimeout(500);
    await dialog.getByTestId('watermark-field').scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await shot('2-page-tab');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await page.locator('#print-root [data-cover-page]').scrollIntoViewIfNeeded();
    await shot('3-paper');
    await context.close();
    return;
  }
  check(`${L} 1 Cover options show the tick, ticked`, (await coverTick.count()) === 1 && (await coverTick.isChecked()));
  const box = await coverTick.boundingBox();
  check(`${L} 1 it fits the screen`, Boolean(box) && box.x >= 0 && box.x + box.width <= device.viewport.width);

  // 2. Untick it: stored as cover: false, nothing else.
  await press(coverTick, device.touch);
  await page.waitForTimeout(1500);
  check(`${L} 2 unticked`, !(await coverTick.isChecked()));
  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').watermark, `econ-worksheet:${PAPER.id}`);
  check(`${L} 2 saved with the paper as cover: false, the paper still on`, saved?.cover === false && saved?.on === true, JSON.stringify({ on: saved?.on, cover: saved?.cover }));
  await shot('2-cover-tab-off');

  // 3. Page → Watermark shows the same choice.
  await press(dialog.getByRole('tab', { name: new RegExp(`^${w.page}`) }), device.touch);
  await page.waitForTimeout(500);
  const pageTick = dialog.getByTestId('watermark-field').getByRole('checkbox', { name: w.onCover });
  await pageTick.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  check(`${L} 3 Page → Watermark has the tick, unticked`, (await pageTick.count()) === 1 && !(await pageTick.isChecked()));
  await shot('3-page-tab-off');

  // 4. The paper: no watermark on the cover, every body sheet keeps it.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  const after = await marks(page);
  check(`${L} 4 the cover sheet has no watermark`, after.cover === 0, JSON.stringify(after));
  check(`${L} 4 every body sheet keeps it`, after.body.length > 0 && after.body.every(Boolean), JSON.stringify(after));
  await page.locator('#print-root [data-cover-page]').scrollIntoViewIfNeeded();
  await shot('4-paper');

  // 5. Print (the preview's DOM with print CSS): the same.
  if (name === 'mac') {
    await page.emulateMedia({ media: 'print' });
    const printed = await marks(page);
    check(`${L} 5 print: cover without, body with`, printed.cover === 0 && printed.body.every(Boolean), JSON.stringify(printed));
    await page.pdf({ path: join(OUT, 'mac-print.pdf'), format: 'A4', printBackground: true, preferCSSPageSize: true });
    await page.emulateMedia({ media: 'screen' });
  }

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing left the machine`, leaks.length === 0, leaks.join(' '));
  await context.close();
}

for (const name of ONLY) await run(name);
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
