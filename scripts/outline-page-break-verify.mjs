import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright-core';

/**
 * Browser proof of the page break rows in the Content list (k-0818, user u-2169): every page
 * break the teacher inserted shows in the Content sidebar as a "Page break" row, in its place
 * (after the last item of one page, above the tab of the page it opens); none for a question's
 * own Start on a new page. Its chip selects the break on the page and scrolls to its marker (the
 * sidebar then shows the break's panel, as for a question row), Delete/Backspace removes it,
 * the row's × removes it in one step, and one Undo brings it back each time.
 * Mac (1440), iPad (1180 and 820, touch) and iPhone (393, touch), each in English and 中文.
 * No AI and no network beyond the dev server.
 *
 *   node scripts/outline-page-break-verify.mjs [--port=3189] [--out=/tmp/outline-page-break]
 *     [--only=mac,mac-zh,ipad,ipad-zh,ipad820,ipad820-zh,iphone,iphone-zh] [--engine=chromium|webkit]
 *
 * Needs a dev server of this checkout on `--port` (`npx next dev -p 3189`).
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/tmp/outline-page-break');
const URL_BASE = opt('url', `http://localhost:${opt('port', '3189')}`);
const ENGINE = opt('engine', 'chromium');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Content list page break verify';
const DOC_ID = 'outline-page-break-verify';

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

const SIZES = {
  mac: { viewport: { width: 1440, height: 900 }, touch: false },
  ipad: { viewport: { width: 1180, height: 820 }, touch: true },
  ipad820: { viewport: { width: 820, height: 1180 }, touch: true },
  iphone: { viewport: { width: 393, height: 852 }, touch: true, mobile: true },
};
const DEVICES = Object.fromEntries(
  Object.entries(SIZES).flatMap(([name, size]) => [
    [name, { ...size, lang: 'en' }],
    [`${name}-zh`, { ...size, lang: 'zh' }],
  ]),
);
const ONLY = opt('only', Object.keys(DEVICES).join(',')).split(',');
const WORDS = {
  en: { row: 'Page break', content: 'Content', tab: (n) => new RegExp(`^page ${n}\\b`, 'i') },
  zh: { row: '分頁', content: '內容', tab: (n) => new RegExp(`^第 ${n} 頁`) },
};

async function open(device) {
  const doc = paper();
  const context = await browser.newContext({
    viewport: device.viewport,
    hasTouch: device.touch,
    isMobile: Boolean(device.mobile),
    deviceScaleFactor: 2,
  });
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

/** The Content list's break rows, in DOM order, with what sits around them. */
const rows = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-outline-page-break]')].map((el) => {
      const select = el.querySelector('[data-outline-page-break-select]');
      const remove = el.querySelector('[data-outline-page-break-remove]');
      const box = (node) => {
        const r = node?.getBoundingClientRect();
        return r && { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, left: Math.round(r.left), right: Math.round(r.right) };
      };
      // The tab of the page it opens is the next thing in the list.
      const tab = el.nextElementSibling?.innerText?.replace(/\s+/g, ' ').trim() ?? '';
      return {
        id: el.getAttribute('data-outline-page-break'),
        label: select?.innerText.trim(),
        selected: select?.getAttribute('aria-pressed') === 'true',
        tab,
        select: box(select),
        remove: box(remove),
      };
    }),
  );
/** The page's markers, as the page shows them. */
const markers = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-page-break-marker]')].map((el) => ({
      id: el.getAttribute('data-page-break-marker'),
      selected: el.querySelector('[data-page-break-select]')?.getAttribute('aria-pressed') === 'true',
    })),
  );
/** Every flow id the Content list names, in order: question rows by their number, break rows by id. */
const listOrder = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-outline-page-break], li')]
      .filter((el) => el.closest('[role="tabpanel"], aside'))
      .map((el) => el.getAttribute('data-outline-page-break') ?? el.innerText.match(/^\s*(\d+)\b/)?.[1])
      .filter(Boolean),
  );
const questionCount = (page) => page.evaluate(() => new Set([...document.querySelectorAll('#print-root [data-question-id]')].map((el) => el.getAttribute('data-question-id'))).size);
const ids = (list) => list.map((r) => r.id).join(',');
const markerInView = (page, id) =>
  page.evaluate((id) => {
    const el = document.querySelector(`[data-page-break-marker="${id}"]`);
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < window.innerHeight;
  }, id);

async function press(locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}
const undo = (page) => page.keyboard.press('ControlOrMeta+z');
const toContent = async (page, w, touch) => {
  await press(page.getByRole('tab', { name: new RegExp(`^${w.content}`) }).first(), touch);
  await page.waitForTimeout(300);
};

async function run(name) {
  const device = DEVICES[name];
  const w = WORDS[device.lang];
  const L = `[${name}]`;
  const { context, page, errors, leaks } = await open(device);
  const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });

  await press(page.getByRole('button', { name: new RegExp(TITLE) }).first(), device.touch);
  await page.waitForSelector('#print-root [data-page-index="0"]', { timeout: 60_000 });
  // A narrow window opens the editor with the sidebar closed, the page first (u-tctp): the
  // teacher shows it from its strip, over the page.
  const strip = page.locator('[data-side-panel-place="strip"] > div > button');
  if (await strip.count()) {
    await press(strip.first(), device.touch);
    await page.waitForSelector('[data-side-panel-place="floating"]');
  }
  await page.waitForSelector('[data-outline-page-break]', { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1500);

  // 0. One row per teacher break, in its place, above the tab of the page it opens; none for q3.
  const start = await rows(page);
  const questions0 = await questionCount(page);
  check(`${L} 0 a row for each page break, in order`, ids(start) === 'b1,b2,b3', ids(start));
  check(`${L} 0 each reads "${w.row}"`, start.every((r) => r.label === w.row), JSON.stringify(start.map((r) => r.label)));
  check(
    `${L} 0 each sits above the tab of the page it opens (2, 3, 4)`,
    start.every((r, i) => w.tab(i + 2).test(r.tab)),
    JSON.stringify(start.map((r) => r.tab)),
  );
  const order = await listOrder(page);
  check(`${L} 0 in the list between the questions: 1, b1, 2, b2, b3, 3, 4`, order.join(',') === '1,b1,2,b2,b3,3,4', order.join(','));
  check(`${L} 0 q3's own "start on a new page" has no row (3 rows only)`, start.length === 3);
  check(
    `${L} 0 targets ≥ 44 px (chip, ×)`,
    start.every((r) => r.select.h >= 43.5 && r.remove.w >= 43.5 && r.remove.h >= 43.5),
    JSON.stringify(start.map((r) => [r.select, r.remove])),
  );
  const width = device.viewport.width;
  const offScreen = start.filter((r) => r.select.left < 0 || r.select.right > width);
  check(`${L} 0 the chip is on screen`, offScreen.length === 0, JSON.stringify(offScreen.map((r) => r.select)));
  await page.locator('[data-outline-page-break="b1"]').scrollIntoViewIfNeeded();
  await shot('1-list');

  // 1. The chip selects the break on the page and brings its marker into view; the sidebar
  //    shows the break's panel, as it does for a question row; back on Content the row is lit.
  await press(page.locator('[data-outline-page-break="b2"] [data-outline-page-break-select]'), device.touch);
  await page.waitForTimeout(1200);
  const picked = await markers(page);
  check(`${L} 1 the chip selects that break on the page`, picked.find((m) => m.id === 'b2')?.selected && picked.filter((m) => m.selected).length === 1, JSON.stringify(picked));
  check(`${L} 1 the page scrolled to its marker`, await markerInView(page, 'b2'));
  // The sidebar follows the selection to the element's own tab, named after it.
  const panel = await page.getByRole('tab', { selected: true }).first().innerText().catch(() => '');
  check(`${L} 1 the sidebar shows the break's panel`, panel.trim() === w.row, panel);
  await shot('2-selected-page');
  await toContent(page, w, device.touch);
  const lit = await rows(page);
  check(`${L} 1 its row shows selected`, lit.find((r) => r.id === 'b2')?.selected && lit.filter((r) => r.selected).length === 1, JSON.stringify(lit.map((r) => [r.id, r.selected])));
  await page.locator('[data-outline-page-break="b2"]').scrollIntoViewIfNeeded();
  await shot('3-selected-row');

  // 2. Delete (Backspace in 中文) removes it, one Undo brings it back.
  const key = device.lang === 'zh' ? 'Backspace' : 'Delete';
  await page.keyboard.press(key);
  await page.waitForTimeout(800);
  check(`${L} 2 ${key} removes the selected break: row and marker`, ids(await rows(page)) === 'b1,b3' && ids(await markers(page)) === 'b1,b3', `${ids(await rows(page))} / ${ids(await markers(page))}`);
  check(`${L} 2 no question removed`, (await questionCount(page)) === questions0);
  await undo(page);
  await page.waitForTimeout(800);
  check(`${L} 2 one Undo brings it back`, ids(await rows(page)) === 'b1,b2,b3' && ids(await markers(page)) === 'b1,b2,b3', ids(await rows(page)));

  // 3. The row's × removes it in one step; one Undo brings it back.
  await toContent(page, w, device.touch);
  await press(page.locator('[data-outline-page-break="b1"] [data-outline-page-break-remove]'), device.touch);
  await page.waitForTimeout(800);
  check(`${L} 3 × removes that break: row and marker`, ids(await rows(page)) === 'b2,b3' && ids(await markers(page)) === 'b2,b3', `${ids(await rows(page))} / ${ids(await markers(page))}`);
  check(`${L} 3 no question removed`, (await questionCount(page)) === questions0);
  await undo(page);
  await page.waitForTimeout(800);
  check(`${L} 3 one Undo brings it back`, ids(await rows(page)) === 'b1,b2,b3' && ids(await markers(page)) === 'b1,b2,b3', ids(await rows(page)));

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} no network beyond the dev server`, leaks.length === 0, leaks.join(' '));
  await context.close();
}

for (const name of ONLY) await run(name);
await browser.close();
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
