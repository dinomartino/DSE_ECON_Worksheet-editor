import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright-core';

/**
 * Browser proof of the visible page break (k-0818, user u-1vqe): every page break the teacher
 * inserted shows as a "Page break" marker in the gap above the sheet it opens; clicking (or
 * tapping) it selects the break, Delete/Backspace removes it, the × removes it in one step,
 * and one Undo brings it back each time. The marker is editing chrome: none in Print preview,
 * hidden when printing, no layout shift, and not drawn for a question's own Start on a new page.
 * Mac (1440), 中文 Mac, iPad (1024, touch), Split View (678, touch), iPhone (390, touch).
 * No AI and no network beyond the dev server.
 *
 *   node scripts/page-break-marker-verify.mjs [--port=3188] [--out=/tmp/page-break-marker]
 *     [--only=mac,zh,ipad,split,iphone] [--engine=chromium|webkit]
 *
 * Needs a dev server of this checkout on `--port` (`npx next dev -p 3188`).
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/tmp/page-break-marker');
const URL_BASE = opt('url', `http://localhost:${opt('port', '3188')}`);
const ONLY = opt('only', 'mac,zh,ipad,split,iphone').split(',');
const ENGINE = opt('engine', 'chromium');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Page break marker verify';
const DOC_ID = 'page-break-marker-verify';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// --- the paper: q1 | break b1 | q2 | break b2 | break b3 (an empty page) | q4 | q3 (starts a new page itself)

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
function paper() {
  const base = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
  const mc = (id, stem, extra = {}) => ({
    id,
    type: 'mcq',
    marks: 1,
    blocks: [{ kind: 'paragraph', id: `${id}0`, text: t(...stem) }],
    options: ['Demand rises', 'Supply rises', 'Price falls', 'Output falls'].map((o, i) => ({ id: `${id}${'abcd'[i]}`, text: t(o, ['需求上升', '供應上升', '價格下跌', '產量下跌'][i]) })),
    answerIndex: 0,
    ...extra,
  });
  return {
    ...base,
    id: DOC_ID,
    questions: [
      mc('q1', ['Which of the following is a free good?', '下列哪項是免費物品？']),
      mc('q2', ['Which would shift the demand curve for umbrellas?', '下列哪項會令雨傘的需求曲線移動？']),
      mc('q4', ['Which of the following is a public good?', '下列哪項是公共物品？']),
      mc('q3', ['This question starts on a new page by its own setting.', '此題按其設定由新一頁開始。'], { startOnNewPage: true }),
    ],
    layout: [
      { kind: 'pageBreak', id: 'b1' },
      { kind: 'pageBreak', id: 'b2' },
      { kind: 'pageBreak', id: 'b3' },
    ],
    flow: [
      { type: 'question', id: 'q1' },
      { type: 'layout', id: 'b1' },
      { type: 'question', id: 'q2' },
      { type: 'layout', id: 'b2' },
      { type: 'layout', id: 'b3' },
      { type: 'question', id: 'q4' },
      { type: 'question', id: 'q3' },
    ],
  };
}

const browser = ENGINE === 'webkit' ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'zh' },
  ipad: { viewport: { width: 1024, height: 1366 }, touch: true, lang: 'en' },
  split: { viewport: { width: 678, height: 1024 }, touch: true, lang: 'en' },
  iphone: { viewport: { width: 390, height: 844 }, touch: true, mobile: true, lang: 'en' },
};
const WORDS = {
  en: { marker: 'Page break', remove: 'Remove page break', preview: 'Preview' },
  zh: { marker: '分頁', remove: '移除分頁', preview: '預覽' },
};

async function open(device) {
  const doc = paper();
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, hasTouch: device.touch, ...(ENGINE === 'chromium' && device.mobile ? { isMobile: true } : {}) });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(
    ([version, index, key, body, ui]) => {
      if (!localStorage.getItem(key)) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'en' }));
        localStorage.setItem('econ-worksheet-index', index);
        localStorage.setItem(key, body);
      }
    },
    [APP_VERSION, JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]), `econ-worksheet:${doc.id}`, JSON.stringify(doc), device.lang === 'zh' ? 'zh-HK' : 'en'],
  );
  const leaks = [];
  await context.route((url) => !['localhost', '127.0.0.1'].includes(url.hostname), (route) => {
    leaks.push(route.request().url());
    return route.fulfill({ status: 599, body: 'blocked' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL_BASE, { waitUntil: 'networkidle', timeout: 180_000 });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  return { context, page, errors, leaks };
}

/** Every marker on the page, in DOM order, with where it sits against the sheets. */
const markers = (page) =>
  page.evaluate(() => {
    const sheets = [...document.querySelectorAll('#print-root > [data-page-index]')].filter((el) => el.getAttribute('data-page-index') !== '-1');
    return [...document.querySelectorAll('[data-page-break-marker]')].map((el) => {
      const holder = el.closest('[data-page-index]');
      const index = Number(holder?.getAttribute('data-page-index'));
      const box = el.getBoundingClientRect();
      const sheet = holder?.querySelector('.paper')?.getBoundingClientRect();
      const before = sheets[index - 1]?.querySelector('.paper')?.getBoundingClientRect();
      const line = el.querySelector('span[aria-hidden]')?.getBoundingClientRect();
      const select = el.querySelector('[data-page-break-select]')?.getBoundingClientRect();
      const remove = el.querySelector('[data-page-break-remove]')?.getBoundingClientRect();
      return {
        id: el.getAttribute('data-page-break-marker'),
        page: index,
        selected: el.querySelector('[data-page-break-select]')?.getAttribute('aria-pressed') === 'true',
        // The line lies in the gap: below the sheet before (when there is one), above its own.
        inGap: Boolean(sheet && line && line.top >= (before ? before.bottom - 0.5 : -1e9) && line.bottom <= sheet.top + 0.5),
        visible: getComputedStyle(el).display !== 'none' && box.height > 0,
        select: select && { w: select.width, h: select.height },
        remove: remove && { w: remove.width, h: remove.height },
        printHidden: el.hasAttribute('data-print-hide'),
      };
    });
  });

const sheetCount = (page) => page.evaluate(() => document.querySelectorAll('#print-root > [data-page-index]:not([data-page-index="-1"])').length);
const questionCount = (page) => page.evaluate(() => new Set([...document.querySelectorAll('#print-root [data-question-id]')].map((el) => el.getAttribute('data-question-id'))).size);
const sheetTops = (page) => page.evaluate(() => [...document.querySelectorAll('#print-root .paper')].map((el) => Math.round(el.getBoundingClientRect().top)));
const ids = (list) => list.map((m) => m.id).join(',');

async function press(locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}
const undo = (page) => page.keyboard.press('ControlOrMeta+z');

async function run(name) {
  const device = DEVICES[name];
  const w = WORDS[device.lang];
  const L = `[${name}]`;
  const { context, page, errors, leaks } = await open(device);
  const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });

  await press(page.getByRole('button', { name: new RegExp(TITLE) }).first(), device.touch);
  await page.waitForSelector('#print-root [data-page-index="0"]', { timeout: 60_000 });
  await page.waitForSelector('[data-page-break-marker]', { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1500);

  // A page column too narrow to edit in (Split View with both side panels open fits the sheet to
  // a few per cent; the same for every element on the page, from before k-0818): only that the
  // markers are there is checked, and it is said, not passed silently.
  const sheetWidth = await page.evaluate(() => document.querySelector('#print-root .paper')?.getBoundingClientRect().width ?? 0);
  if (sheetWidth < 200) {
    check(`${L} markers present (b1,b2,b3)`, ids(await markers(page)) === 'b1,b2,b3', ids(await markers(page)));
    console.log(`note  ${L} the sheet is ${Math.round(sheetWidth)} px wide on screen: the page column is too narrow to edit in (not k-0818's); taps not tried`);
    await shot('1-marker');
    await context.close();
    return;
  }

  // 0. One marker per teacher break, on the sheet it opened, in the gap; none for q3's own setting.
  const start = await markers(page);
  const sheets0 = await sheetCount(page);
  const questions0 = await questionCount(page);
  check(`${L} 0 a marker for each page break, in order`, ids(start) === 'b1,b2,b3', ids(start));
  check(`${L} 0 they sit on sheets 2, 3, 4 (the empty page between two breaks marked too)`, start.map((m) => m.page).join(',') === '1,2,3', JSON.stringify(start.map((m) => m.page)));
  check(`${L} 0 q3's own "start on a new page" opens sheet 5 with no marker`, sheets0 === 5 && !start.some((m) => m.page === 4), `sheets ${sheets0}`);
  check(`${L} 0 each dashed line lies in the gap between sheets`, start.every((m) => m.inGap), JSON.stringify(start.map((m) => m.inGap)));
  check(`${L} 0 the label reads "${w.marker}"`, (await page.locator('[data-page-break-marker="b1"]').innerText()).trim() === w.marker);
  check(`${L} 0 tap targets ≥ 44 px on screen (select, ×)`, start.every((m) => m.select.h >= 43.5 && m.remove.w >= 43.5 && m.remove.h >= 43.5), JSON.stringify(start.map((m) => [m.select, m.remove])));
  check(`${L} 0 every marker is data-print-hide`, start.every((m) => m.printHidden));
  await page.locator('[data-page-break-marker="b1"]').scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const el = document.querySelector('[data-page-break-marker="b1"]');
    el?.closest('[data-page-index]')?.previousElementSibling?.scrollIntoView({ block: 'end' });
    el?.closest('main, [data-editor-scroll]')?.scrollBy?.(0, 120);
  });
  await page.locator('[data-page-break-marker="b1"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot('1-marker');

  // 1. Click/tap selects it.
  await press(page.locator('[data-page-break-marker="b1"] [data-page-break-select]'), device.touch);
  await page.waitForTimeout(300);
  const picked = await markers(page);
  check(`${L} 1 clicking the marker selects that break only`, picked.find((m) => m.id === 'b1')?.selected && picked.filter((m) => m.selected).length === 1, JSON.stringify(picked.map((m) => [m.id, m.selected])));
  await shot('2-selected');

  // 2. Delete removes it (keyboard: Mac, and an iPad's hardware keyboard), one Undo restores it.
  await page.keyboard.press(name === 'zh' ? 'Backspace' : 'Delete');
  await page.waitForTimeout(800);
  const gone = await markers(page);
  check(`${L} 2 ${name === 'zh' ? 'Backspace' : 'Delete'} removes the selected break`, ids(gone) === 'b2,b3', ids(gone));
  check(`${L} 2 the page it opened is gone, no question removed`, (await sheetCount(page)) === sheets0 - 1 && (await questionCount(page)) === questions0, `sheets ${await sheetCount(page)}`);
  await undo(page);
  await page.waitForTimeout(800);
  check(`${L} 2 one Undo brings it back`, ids(await markers(page)) === 'b1,b2,b3' && (await sheetCount(page)) === sheets0, ids(await markers(page)));

  // 3. The × removes it in one step; one Undo restores it.
  await press(page.locator('[data-page-break-marker="b2"] [data-page-break-remove]'), device.touch);
  await page.waitForTimeout(800);
  const removed = await markers(page);
  check(`${L} 3 × removes that break`, ids(removed) === 'b1,b3', ids(removed));
  check(`${L} 3 no question removed`, (await questionCount(page)) === questions0);
  await undo(page);
  await page.waitForTimeout(800);
  check(`${L} 3 one Undo brings it back`, ids(await markers(page)) === 'b1,b2,b3', ids(await markers(page)));

  // 4. The empty page between two breaks: its × removes the break that opened it.
  await press(page.locator('[data-page-break-marker="b3"] [data-page-break-remove]'), device.touch);
  await page.waitForTimeout(800);
  check(`${L} 4 × on the empty page's break removes the empty page`, ids(await markers(page)) === 'b1,b2' && (await sheetCount(page)) === sheets0 - 1, `${ids(await markers(page))} sheets ${await sheetCount(page)}`);
  await undo(page);
  await page.waitForTimeout(800);
  check(`${L} 4 one Undo brings it back`, ids(await markers(page)) === 'b1,b2,b3' && (await sheetCount(page)) === sheets0);

  // 5. Editing chrome only: hidden when printing, absent in Print preview, no layout shift.
  if (name === 'mac' || name === 'zh') {
    const tops = await sheetTops(page);
    await page.addStyleTag({ content: '[data-page-break-marker] { display: none !important; }' }).then((h) => h);
    const topsWithout = await sheetTops(page);
    await page.evaluate(() => document.querySelectorAll('style').forEach((s) => s.textContent?.includes('[data-page-break-marker] { display: none') && s.remove()));
    check(`${L} 5 the marker moves nothing on the page`, JSON.stringify(tops) === JSON.stringify(topsWithout), `${tops} vs ${topsWithout}`);
    await page.emulateMedia({ media: 'print' });
    const printed = await markers(page);
    check(`${L} 5 not shown when printing`, printed.every((m) => !m.visible), JSON.stringify(printed.map((m) => m.visible)));
    await page.emulateMedia({ media: 'screen' });
    const previewSwitch = page.getByRole('radio', { name: w.preview }).or(page.getByRole('button', { name: w.preview, exact: true })).first();
    await press(previewSwitch, false);
    await page.waitForTimeout(800);
    check(`${L} 5 none in Print preview`, (await markers(page)).length === 0, ids(await markers(page)));
    await shot('3-print-preview');
  }

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} no network beyond the dev server`, leaks.length === 0, leaks.join(' '));
  await context.close();
}

for (const name of ONLY) await run(name);
await browser.close();
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
