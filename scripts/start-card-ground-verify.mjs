import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';
import { chromium } from 'playwright-core';

/**
 * Browser proof of k-0953 (user u-iwod): the start screen's card draws a diagram the way the
 * page does, its white ground clear, so the paper's watermark shows through it. Seeds one
 * paper (two MC questions, Q2 with a flow chart, a diagonal watermark on every page), then
 * shoots the start screen's card and the open paper's first sheet, and checks in the card's
 * shadow root that the diagram's picture carries no white fill.
 *
 *   node scripts/start-card-ground-verify.mjs [--out=/tmp/start-card-ground] [--port=3000] [--scale=2] [--before]
 *
 * `--before` only takes the pictures (the build before the fix, whose check would fail).
 * Needs a dev server on the port and Chrome (set CHROME on Linux).
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const BEFORE = args.includes('--before');
const OUT = opt('out', `/tmp/start-card-ground/${BEFORE ? 'before' : 'after'}`);
const URL_BASE = `http://localhost:${opt('port', '3000')}`;
mkdirSync(OUT, { recursive: true });

const root = fileURLToPath(new URL('..', import.meta.url));
const jiti = createJiti(import.meta.url, { alias: { '@': `${root}src` } });
const { createDiagramBlock, createMcqQuestion, createParagraphBlock, createWorksheet } = await jiti.import(
  '@/model/factories',
);
const { bi } = await jiti.import('@/model/text');
const { serializeWorksheet } = await jiti.import('@/model/migrations');

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

/** A diagonal grey "DSEconMentor" on a transparent PNG, drawn by the browser's canvas. */
async function watermarkPng() {
  const page = await browser.newPage();
  const src = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 900;
    const g = canvas.getContext('2d');
    g.translate(450, 450);
    g.rotate(-Math.PI / 4);
    g.font = 'bold 150px serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#808080';
    g.fillText('DSEconMentor', 0, 0);
    return canvas.toDataURL('image/png');
  });
  await page.close();
  return src;
}

function paper(mark) {
  const worksheet = createWorksheet();
  worksheet.title = bi('Quiz 2', '測驗二');
  const q1 = createMcqQuestion();
  q1.blocks = [createParagraphBlock(bi('In a firm, the main function of entrepreneurship is', ''))];
  q1.options.forEach((option, i) => {
    option.text = bi(['to pay profits tax.', 'to make routine business decisions.', 'to bear business risks.', 'to provide technical skills.'][i], '');
  });
  const q2 = createMcqQuestion();
  q2.blocks = [
    createParagraphBlock(bi('Refer to the following diagram.', '')),
    createDiagramBlock('flow'),
    createParagraphBlock(bi('What do X and Y stand for respectively?', '')),
  ];
  q2.options.forEach((option, i) => {
    option.text = bi(['raw materials; producer goods', 'raw materials; consumer goods', 'consumer goods; services', 'services; producer goods'][i], '');
  });
  worksheet.questions = [q1, q2];
  worksheet.watermark = { src: mark, widthPx: 900, heightPx: 900, on: true, opacity: 0.35, fit: 'margins' };
  return serializeWorksheet(worksheet);
}

const PAPER = paper(await watermarkPng());

const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: Number(opt('scale', '2')) });
context.setDefaultTimeout(30_000);
await context.route(
  (url) => url.hostname !== 'localhost',
  (route) => route.fulfill({ status: 599, body: 'blocked' }),
);
await context.addInitScript(
  ([version, index, key, body]) => {
    if (!localStorage.getItem('econ-worksheet-index')) {
      localStorage.setItem('econ-worksheet-last-seen-version', version);
      localStorage.setItem('econ-worksheet-index', index);
      localStorage.setItem(key, body);
    }
  },
  [
    APP_VERSION,
    JSON.stringify([{ id: PAPER.id, title: 'Quiz 2', updatedAt: PAPER.updatedAt }]),
    `econ-worksheet:${PAPER.id}`,
    JSON.stringify(PAPER),
  ],
);
const page = await context.newPage();
await page.goto(URL_BASE, { waitUntil: 'networkidle' });

// The card: a shadow root holding the page, its watermark layer and the diagram picture.
await page.waitForFunction(() =>
  [...document.querySelectorAll('span[inert]')].some((host) =>
    [...host.querySelectorAll('*')].some((el) => el.shadowRoot?.querySelector('img[src^="data:image/svg"]')),
  ),
);
const facts = await page.evaluate(() => {
  const roots = [...document.querySelectorAll('*')].map((el) => el.shadowRoot).filter(Boolean);
  const shadow = roots.find((r) => r.querySelector('img[src^="data:image/svg"]'));
  shadow.host.closest('span[inert]').setAttribute('data-proof-card', '');
  const svg = decodeURIComponent(shadow.querySelector('img[src^="data:image/svg"]').getAttribute('src').split(',')[1]);
  return { watermark: Boolean(shadow.querySelector('[data-watermark] img')), whiteFill: svg.includes('fill="#fff"') };
});
await page.locator('[data-proof-card]').screenshot({ path: `${OUT}/card.png` });
console.log(`saved ${OUT}/card.png`);
if (!BEFORE) {
  check('the card draws the watermark', facts.watermark);
  check('the card draws the diagram with no white under it', !facts.whiteFill);
}

// The page: the same paper open, its first sheet.
await page.locator('span[inert]').first().click({ force: true });
const sheet = page.locator('#print-root [data-page-index="0"] .paper');
await sheet.waitFor();
await page.waitForTimeout(800);
await sheet.screenshot({ path: `${OUT}/page.png` });
console.log(`saved ${OUT}/page.png`);
const pageWhite = await sheet.evaluate((el) =>
  [...el.querySelectorAll('svg')].some((svg) => svg.outerHTML.includes('fill="#fff"') && svg.querySelector('text')),
);
if (!BEFORE) check('the page draws the diagram with no white under it', !pageWhite);

await browser.close();
if (failures) {
  console.log(`${failures} check(s) failed`);
  process.exit(1);
}
