import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright-core';

/**
 * Browser proof of k-0977 (user u-8k20): a question keeps its words with its writing room.
 *
 *  A. The user's steps: an AI-made, selected part-less question (two paragraphs, like their Q8)
 *     after a filler that leaves it the foot of sheet 1, its Answer lines raised one ▲ at a time
 *     from 1 to 14. At every step: it is drawn in one piece (it fits a sheet), the sheet it is on
 *     never goes back, nothing on any sheet is drawn below its text column (the AI-made row once
 *     shifted the probe's measurements by a node, k-0977), Preview mode puts it on the same sheet,
 *     and the page rail has one card per sheet. It must move to sheet 2 at some step.
 *  B. An LQ with (a) and (b), (b) over (i) and (ii), after fillers of several heights: no piece
 *     ends with words that have no lines under them, and no piece after the first starts with a
 *     dotted line (each part's words travel with its lines).
 *
 * Chromium and WebKit (the desktop app's engine), 1512×949 like the user's Mac, the interface and
 * the paper in English and in 中文.
 *
 *   node scripts/keep-with-lines-verify.mjs [--out=/tmp/k0977] [--port=3977] [--engines=chromium,webkit] [--langs=en,zh]
 *
 * Starts `next dev` itself when the URL is not serving.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/tmp/k0977');
const PORT = opt('port', '3977');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ENGINES = opt('engines', 'chromium,webkit').split(',');
const LANGS = opt('langs', 'en,zh').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const DOC_ID = 'keep-with-lines';
const TITLE = 'Keep with lines verify';
const ANSWER_LINES = { en: 'Answer lines', zh: '答題線' };

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const t = (en, zh) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const para = (id, en, zh) => ({ kind: 'paragraph', id, text: t(en, zh) });
const base = () => JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
const filler = (lines) => ({ id: 'fill', type: 'structured', blocks: [para('f0', 'Filler question.', '填充題目。')], parts: [], marks: 2, answerSpace: lines });

function doc(questions) {
  const d = { ...base(), id: DOC_ID, questions, layout: [], flow: questions.map((q) => ({ type: 'question', id: q.id })) };
  delete d.cover;
  return d;
}

/** The user's Q8: AI-made, two paragraphs, no parts. */
const q8 = (lines) => ({
  id: 'q8',
  type: 'structured',
  aiMade: true,
  blocks: [
    para('q8a', 'Miss Chan is a secondary school teacher who regularly uses an iPad to prepare teaching materials and conduct lessons at school. After work, she uses the same iPad at home to watch online videos for her own leisure.', '陳老師是一名中學教師，經常使用 iPad 預備教材及在學校上課。下班後，她在家中用同一部 iPad 觀看網上影片作消閒。'),
    para('q8b', 'Explain whether the iPad is a consumer good or a capital good when Miss Chan uses it to watch online videos at home.', '試解釋當陳老師在家中用 iPad 觀看網上影片時，該 iPad 是消費品還是資本品。'),
  ],
  parts: [],
  marks: 2,
  answerSpace: lines,
});

const part = (id, en, lines, extra = {}) => ({ id, blocks: [para(`${id}-t`, en, `${en}（中）`)], marks: 2, ...(lines ? { answerSpace: lines } : {}), ...extra });
const lq = {
  id: 'lq',
  type: 'structured',
  blocks: [para('lq0', 'Study the market for rice in Hong Kong.', '細閱香港的米市場。')],
  parts: [
    part('a', 'Explain ONE reason for the rise in the price of rice.', 6),
    { id: 'b', blocks: [para('b-t', 'With the aid of a diagram:', '試以圖解：')], subParts: [part('i', 'Show the change in consumer surplus.', 5), part('ii', 'Explain the change in total revenue.', 5)] },
  ],
};

const serving = (b) => fetch(b).then((r) => r.ok).catch(() => false);
let server;
if (!(await serving(URL_BASE))) {
  console.log(`dev server not running at ${URL_BASE} — starting one`);
  server = spawn('npx', ['next', 'dev', '-p', PORT], { stdio: 'ignore', detached: true });
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline && !(await serving(URL_BASE))) await new Promise((r) => setTimeout(r, 500));
}
const stopServer = () => {
  if (!server) return;
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill();
  }
};

async function open(browser, d, lang) {
  const context = await browser.newContext({ viewport: { width: 1512, height: 949 }, deviceScaleFactor: 2 });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(
    ([version, w, title, language]) => {
      if (localStorage.getItem('econ-worksheet-index')) return;
      localStorage.setItem('econ-worksheet-last-seen-version', version);
      localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: language === 'zh' ? 'zh-HK' : 'en', paper: language }));
      localStorage.setItem('econ-worksheet-index', JSON.stringify([{ id: w.id, title, updatedAt: w.updatedAt }]));
      localStorage.setItem(`econ-worksheet:${w.id}`, JSON.stringify(w));
    },
    [APP_VERSION, d, TITLE, lang],
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(3000);
  return { context, page, errors };
}

/** Each piece of a question the sheets draw: its sheet, dotted lines, and what it starts and ends with. */
const pieces = (page, id) =>
  page.evaluate((qid) => {
    const isLine = (el) => Boolean(el.querySelector('div[style*="dotted"]'));
    return [...document.querySelectorAll(`#print-root [data-page-index] [data-question-id="${qid}"]`)].map((n) => {
      const views = [...n.children].filter((c) => !c.hasAttribute('data-item-chrome') && c.getBoundingClientRect().height > 0);
      return {
        sheet: Number(n.closest('[data-page-index]').getAttribute('data-page-index')),
        lines: n.querySelectorAll('div[style*="dotted"]').length,
        startsWithLine: views.length > 0 && isLine(views[0]),
        endsWithLine: views.length > 0 && isLine(views[views.length - 1]),
      };
    });
  }, id);

/** Sheets whose drawn content runs below the text column, by how many px. */
const overflowing = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('#print-root [data-page-index]')].flatMap((sheet) => {
      const body = sheet.querySelector('.paper-region-body');
      if (!body) return [];
      const r = body.getBoundingClientRect();
      const bottom = Math.max(r.top, ...[...body.querySelectorAll('[data-question-id],[data-layout-id]')].map((k) => k.getBoundingClientRect().bottom));
      return bottom - r.bottom > 1 ? [`sheet ${sheet.getAttribute('data-page-index')} +${Math.round(bottom - r.bottom)}px`] : [];
    }),
  );
const sheetCount = (page) => page.evaluate(() => document.querySelectorAll('#print-root [data-page-index]:not([data-page-index="-1"])').length);
const railCount = (page) => page.evaluate(() => document.querySelectorAll('nav[aria-label] button[aria-current]').length);
const stored = (page, id) => page.evaluate(([d, q]) => JSON.parse(localStorage.getItem(`econ-worksheet:${d}`)).questions.find((x) => x.id === q).answerSpace, [DOC_ID, id]);

async function setPreview(page, lang, on) {
  const name = on ? { en: 'Preview', zh: '預覽' }[lang] : { en: 'Edit', zh: '編輯' }[lang];
  await page.getByRole('radio', { name, exact: true }).first().click().catch(() => page.getByRole('button', { name, exact: true }).first().click());
  await page.waitForTimeout(1500);
}

for (const engine of ENGINES) {
  const browser = engine === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });
  for (const lang of LANGS) {
    const L = `[${engine} ${lang}]`;
    try {
      // A: the user's steps on an AI-made question at the foot of sheet 1.
      {
        const { context, page, errors } = await open(browser, doc([filler(18), q8(1)]), lang);
        await page.locator('#print-root [data-question-id="q8"]').first().click({ position: { x: 60, y: 10 } });
        await page.waitForTimeout(800);
        const input = page.locator('aside label', { hasText: ANSWER_LINES[lang] }).locator('input').first();
        let last = -1;
        let first = -1;
        const seen = [];
        for (let lines = 1; lines <= 14; lines += 1) {
          if (lines > 1) {
            await input.focus();
            await page.keyboard.press('ArrowUp');
            await page.waitForTimeout(1500);
          }
          const drawn = await pieces(page, 'q8');
          const over = await overflowing(page);
          const sheets = await sheetCount(page);
          const cards = await railCount(page);
          seen.push(`${lines}:${drawn.map((p) => p.sheet).join('+')}`);
          check(`${L} A ${lines} lines: one piece`, drawn.length === 1, JSON.stringify(drawn));
          if (drawn.length) {
            check(`${L} A ${lines} lines: never back a sheet`, drawn[0].sheet >= last, `was ${last}, now ${drawn[0].sheet}`);
            if (first < 0) first = drawn[0].sheet;
            last = drawn[0].sheet;
          }
          check(`${L} A ${lines} lines: nothing below the text column`, over.length === 0, over.join(', '));
          check(`${L} A ${lines} lines: a rail card per sheet`, cards === 0 || cards === sheets, `${cards} cards, ${sheets} sheets`);
        }
        check(`${L} A stored 14 lines`, (await stored(page, 'q8')) === 14, String(await stored(page, 'q8')));
        check(`${L} A moved to the next sheet at some line`, last > first, seen.join(' '));
        const editing = (await pieces(page, 'q8')).map((p) => p.sheet);
        await page.screenshot({ path: join(OUT, `${engine}-${lang}-A-edit.png`) });
        await setPreview(page, lang, true);
        const previewed = (await pieces(page, 'q8')).map((p) => p.sheet);
        check(`${L} A Preview mode draws it on the same sheet`, JSON.stringify(previewed) === JSON.stringify(editing), `${editing} vs ${previewed}`);
        check(`${L} A Preview: nothing below the text column`, (await overflowing(page)).length === 0, (await overflowing(page)).join(', '));
        await page.locator('#print-root [data-question-id="q8"]').first().scrollIntoViewIfNeeded();
        await page.screenshot({ path: join(OUT, `${engine}-${lang}-A-preview.png`) });
        check(`${L} A no page errors`, errors.length === 0, errors.join(' | '));
        await context.close();
      }
      // B: an LQ, (a) and (b) over (i) and (ii), at several places on the sheet.
      for (const lines of [10, 16, 20, 24, 28]) {
        const { context, page, errors } = await open(browser, doc([filler(lines), lq]), lang);
        const drawn = await pieces(page, 'lq');
        const label = `${L} B filler ${lines}: ${drawn.map((p) => `s${p.sheet}/${p.lines}`).join(' ')}`;
        check(`${label} every piece ends with its lines`, drawn.every((p) => p.endsWithLine), JSON.stringify(drawn));
        check(`${label} no continuation starts with a line`, drawn.slice(1).every((p) => !p.startsWithLine), JSON.stringify(drawn));
        check(`${label} all 16 lines drawn`, drawn.reduce((n, p) => n + p.lines, 0) === 16, JSON.stringify(drawn));
        check(`${label} nothing below the text column`, (await overflowing(page)).length === 0, (await overflowing(page)).join(', '));
        if (drawn.length > 1) await page.screenshot({ path: join(OUT, `${engine}-${lang}-B-${lines}.png`) });
        check(`${label} no page errors`, errors.length === 0, errors.join(' | '));
        await context.close();
      }
    } catch (e) {
      check(`${L} ran to the end`, false, e.message.split('\n')[0]);
    }
  }
  await browser.close();
}

stopServer();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
