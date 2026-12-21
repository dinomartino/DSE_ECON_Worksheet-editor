import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';
import { chromium } from 'playwright-core';

/**
 * Browser proof of k-0982 (user u-arb9): the start screen's card draws page 1's header and
 * footer where the page draws them. Seeds two papers, the user's case (three centred header
 * rows over a watermark, the default page-number footer) and a Chinese-only one (a ruled
 * two-zone header, a "P.1" footer beside a right-hand note), then for each shoots the card
 * and the open paper's first sheet, and checks that the card's header and footer say what
 * the sheet's say and sit at the same height on the page.
 *
 *   node scripts/start-card-header-verify.mjs [--out=/tmp/start-card-header] [--port=3000] [--scale=2] [--before]
 *
 * `--before` only takes the pictures (the build before the fix, whose checks would fail).
 * Needs a dev server on the port and Chrome (set CHROME on Linux).
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const BEFORE = args.includes('--before');
const OUT = opt('out', `/tmp/start-card-header/${BEFORE ? 'before' : 'after'}`);
const URL_BASE = `http://localhost:${opt('port', '3000')}`;
mkdirSync(OUT, { recursive: true });

const root = fileURLToPath(new URL('..', import.meta.url));
const jiti = createJiti(import.meta.url, { alias: { '@': `${root}src` } });
const { createMcqQuestion, createParagraphBlock, createWorksheet } = await jiti.import('@/model/factories');
const { createBand, createTextField } = await jiti.import('@/model/bands');
const { createPageNumberField } = await jiti.import('@/model/page');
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

const STEMS = [
  ['Scarcity implies that', '稀少性意味着'],
  ['Which of the following is a normative statement?', '下列哪項是規範性陳述？'],
  ['Mr Chan is planning to visit Taiwan. Which of the following would increase his cost?', '陳先生計劃到台灣旅行。下列哪項會增加他的成本？'],
];
const OPTIONS = [
  ['all goods in a society are economic goods.', '社會上所有物品都是經濟物品。'],
  ['human wants are unlimited.', '人的欲望是無窮的。'],
  ['people have to pay for what they want.', '人們要為想要的東西付款。'],
  ['non-price competition must exist.', '必定存在非價格競爭。'],
];

function questions(side) {
  return STEMS.map((stem) => {
    const q = createMcqQuestion();
    q.blocks = [createParagraphBlock(side === 'en' ? bi(stem[0], '') : bi('', stem[1]))];
    q.options.forEach((option, i) => {
      option.text = side === 'en' ? bi(OPTIONS[i][0], '') : bi('', OPTIONS[i][1]);
    });
    return q;
  });
}

/** The user's case: three centred header rows, the default footer, a watermark. */
function english(mark) {
  const worksheet = createWorksheet();
  worksheet.title = bi('Quiz: Topic A', '');
  worksheet.instructions = bi('Answer ALL questions.', '');
  worksheet.questions = questions('en');
  worksheet.header = {
    enabled: true,
    rule: false,
    showOnFirstPage: true,
    bands: ['DSEconMentor', 'Quiz 1', 'Topic A'].map((text) => createBand({ center: [createTextField(bi(text, ''))] })),
  };
  worksheet.watermark = { src: mark, widthPx: 900, heightPx: 900, on: true, opacity: 0.35, fit: 'margins' };
  return { body: serializeWorksheet(worksheet), title: 'Quiz: Topic A', header: 'DSEconMentorQuiz 1Topic A', footer: '1' };
}

/** A Chinese-only paper: a ruled two-zone header, "P.1" with a note in the footer. */
function chinese() {
  const worksheet = createWorksheet();
  worksheet.title = bi('', '中五經濟 統一測驗');
  worksheet.instructions = bi('', '回答全部問題。');
  worksheet.questions = questions('zh');
  worksheet.header = {
    enabled: true,
    rule: true,
    showOnFirstPage: true,
    bands: [createBand({ left: [createTextField(bi('', '中五經濟科'))], right: [createTextField(bi('', '統一測驗'))] })],
  };
  worksheet.footer = {
    enabled: true,
    rule: true,
    showOnFirstPage: true,
    bands: [createBand({ center: [createPageNumberField('pDot')], right: [createTextField(bi('', '保密'))] })],
  };
  return { body: serializeWorksheet(worksheet), title: '中五經濟 統一測驗', header: '中五經濟科統一測驗', footer: 'P.1保密' };
}

const PAPERS = [english(await watermarkPng()), chinese()];

const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: Number(opt('scale', '2')) });
context.setDefaultTimeout(30_000);
await context.route(
  (url) => url.hostname !== 'localhost',
  (route) => route.fulfill({ status: 599, body: 'blocked' }),
);
await context.addInitScript(
  ([version, index, docs]) => {
    if (!localStorage.getItem('econ-worksheet-index')) {
      localStorage.setItem('econ-worksheet-last-seen-version', version);
      localStorage.setItem('econ-worksheet-index', index);
      for (const [key, body] of docs) localStorage.setItem(key, body);
    }
  },
  [
    APP_VERSION,
    JSON.stringify(PAPERS.map(({ body, title }) => ({ id: body.id, title, updatedAt: body.updatedAt }))),
    PAPERS.map(({ body }) => [`econ-worksheet:${body.id}`, JSON.stringify(body)]),
  ],
);
const page = await context.newPage();
const visible = (text) => text.replace(/\s+/g, '');

for (const [index, paper] of PAPERS.entries()) {
  const name = index === 0 ? 'english' : 'chinese';
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  // The editor shows the paper in this language (Settings → Language & terms).
  await page.evaluate(
    (paperLanguage) =>
      localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'en', paper: paperLanguage })),
    index === 0 ? 'en' : 'zh',
  );
  await page.reload({ waitUntil: 'networkidle' });

  // The card: the shadow root whose page names this paper's first question.
  const stem = index === 0 ? STEMS[0][0] : STEMS[0][1];
  await page.waitForFunction(
    (text) => [...document.querySelectorAll('*')].some((el) => el.shadowRoot?.textContent?.includes(text)),
    stem,
  );
  const card = await page.evaluate(
    ({ text, title }) => {
      document.querySelectorAll('[data-proof-card],[data-proof-thumb]').forEach((el) => {
        el.removeAttribute('data-proof-card');
        el.removeAttribute('data-proof-thumb');
      });
      const shadow = [...document.querySelectorAll('*')]
        .map((el) => el.shadowRoot)
        .find((r) => r?.textContent?.includes(text));
      const thumb = shadow.host.closest('span[inert]');
      thumb.setAttribute('data-proof-thumb', '');
      // The whole card, title and all, as the user sees it.
      let box = thumb;
      while (box.parentElement && !box.textContent.includes(title)) box = box.parentElement;
      box.setAttribute('data-proof-card', '');
      const sheet = shadow.querySelector('.page').getBoundingClientRect();
      const edge = (which) => {
        const el = shadow.querySelector(`[data-page-band="${which}"]`);
        if (!el) return undefined;
        const rect = el.getBoundingClientRect();
        return {
          text: el.textContent,
          top: (rect.top - sheet.top) / sheet.height,
          bottom: (rect.bottom - sheet.top) / sheet.height,
        };
      };
      return { header: edge('header'), footer: edge('footer') };
    },
    { text: stem, title: paper.title },
  );
  await page.waitForTimeout(400);
  await page.locator('[data-proof-card]').screenshot({ path: `${OUT}/${name}-card.png` });
  console.log(`saved ${OUT}/${name}-card.png`);

  // The page: the same paper open, its first sheet.
  await page.locator('[data-proof-thumb]').click({ force: true });
  const sheet = page.locator('#print-root [data-page-index="0"] .paper');
  await sheet.waitFor();
  await page.waitForTimeout(800);
  await sheet.screenshot({ path: `${OUT}/${name}-page.png` });
  console.log(`saved ${OUT}/${name}-page.png`);
  if (BEFORE) continue;

  const onPage = await sheet.evaluate((paperEl) => {
    const box = paperEl.getBoundingClientRect();
    const edge = (which) => {
      const rows = paperEl.querySelector(`[data-band-box="${which}"] [data-band-rows]`);
      if (!rows) return undefined;
      const rect = rows.getBoundingClientRect();
      return { top: (rect.top - box.top) / box.height, bottom: (rect.bottom - box.top) / box.height };
    };
    return { header: edge('header'), footer: edge('footer') };
  });

  check(`${name}: the card draws the header`, visible(card.header?.text ?? '') === visible(paper.header), card.header?.text);
  check(`${name}: the card draws the footer`, visible(card.footer?.text ?? '') === visible(paper.footer), card.footer?.text);
  for (const which of ['header', 'footer']) {
    const a = card[which];
    const b = onPage[which];
    const near = a && b && Math.abs(a.top - b.top) < 0.012 && Math.abs(a.bottom - b.bottom) < 0.012;
    check(
      `${name}: the card's ${which} sits where the page's does`,
      Boolean(near),
      JSON.stringify({ card: a && [a.top, a.bottom], page: b && [b.top, b.bottom] }),
    );
  }
}

await browser.close();
if (failures) {
  console.log(`${failures} check(s) failed`);
  process.exit(1);
}
