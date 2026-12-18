import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright-core';

/**
 * Browser proof of k-0972 (user u-n9ez): a part-less long question whose answer lines the
 * paginator splits across two sheets keeps the count the teacher set. Before, the trim in
 * `Preview.tsx` read the first piece (its stem at the foot of one sheet) as an overflow and cut
 * one line per pass until one was left, so every ▲ on Answer lines came straight back to 1.
 *
 *  A. A question with 40 lines (taller than a sheet) after a filler that leaves it the foot of
 *     sheet 1: it opens with 40 lines, drawn in pieces on more than one sheet. (Until k-0977 this
 *     was a 6-line question split stem / lines; a question that fits a sheet now moves whole.)
 *  B. Select it, ▲ three times in Answer lines: 43 stays 43.
 *  C. With room on its sheet (one piece): 1 → ▲ → 2 stays 2.
 *
 * Chromium and WebKit (the desktop app's engine), 1512×949 like the user's Mac.
 *
 *   node scripts/answer-space-split-verify.mjs [--out=/tmp/k0972] [--port=3972] [--engines=chromium,webkit]
 *
 * Starts `next dev` itself when the URL is not serving.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/tmp/k0972');
const PORT = opt('port', '3972');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ENGINES = opt('engines', 'chromium,webkit').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const DOC_ID = 'answer-space-split';
const TITLE = 'Answer space split verify';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const t = (en) => ({ en: [{ text: en }], zh: [] });
const base = () => JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
/** A filler essay of `filler` lines, then the long question with `lines` lines (no parts: its own room). */
function paper(filler, lines) {
  const doc = {
    ...base(),
    id: DOC_ID,
    questions: [
      { id: 'fill', type: 'structured', blocks: [{ kind: 'paragraph', id: 'f0', text: t('Filler question.') }], parts: [], marks: 2, answerSpace: filler },
      {
        id: 'lq',
        type: 'structured',
        blocks: [
          { kind: 'paragraph', id: 'l0', text: t('Mr Chan has received a bonus of $100,000. He is considering whether to hold it in cash or buy shares.') },
          { kind: 'paragraph', id: 'l1', text: t('Explain ONE advantage and ONE disadvantage of holding cash over holding shares.') },
        ],
        parts: [],
        marks: 4,
        answerSpace: lines,
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'fill' }, { type: 'question', id: 'lq' }],
  };
  delete doc.cover;
  return doc;
}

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

async function open(browser, doc) {
  const context = await browser.newContext({ viewport: { width: 1512, height: 949 }, deviceScaleFactor: 2 });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(
    ([version, d, title]) => {
      if (localStorage.getItem('econ-worksheet-index')) return;
      localStorage.setItem('econ-worksheet-last-seen-version', version);
      localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'en', paper: 'en' }));
      localStorage.setItem('econ-worksheet-index', JSON.stringify([{ id: d.id, title, updatedAt: d.updatedAt }]));
      localStorage.setItem(`econ-worksheet:${d.id}`, JSON.stringify(d));
    },
    [APP_VERSION, doc, TITLE],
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

const stored = (page) => page.evaluate((id) => JSON.parse(localStorage.getItem(`econ-worksheet:${id}`)).questions.find((q) => q.id === 'lq').answerSpace, DOC_ID);
/** The pieces of the question the sheets draw, each with its sheet. */
const pieces = (page) =>
  page.evaluate(() => [...document.querySelectorAll('#print-root [data-question-id="lq"]')].map((n) => n.closest('[data-page-index]')?.getAttribute('data-page-index')));
async function bump(page, times) {
  await page.locator('#print-root [data-question-id="lq"]').first().click({ position: { x: 60, y: 10 } });
  await page.waitForTimeout(800);
  const input = page.locator('aside label', { hasText: 'Answer lines' }).locator('input').first();
  await input.focus();
  for (let i = 0; i < times; i++) {
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(700);
  }
  await page.waitForTimeout(2500);
}

for (const engine of ENGINES) {
  const L = `[${engine}]`;
  const browser = engine === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });
  try {
    // A + B: split across two sheets.
    {
      const { context, page, errors } = await open(browser, paper(25, 40));
      const drawn = await pieces(page);
      check(`${L} A the question opens with its 40 lines`, (await stored(page)) === 40, String(await stored(page)));
      check(`${L} A it is drawn in pieces on more than one sheet`, drawn.length >= 2 && new Set(drawn).size === drawn.length, JSON.stringify(drawn));
      await bump(page, 3);
      check(`${L} B ▲ three times: 43 lines stay`, (await stored(page)) === 43, String(await stored(page)));
      await page.locator('#print-root [data-question-id="lq"]').last().scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(OUT, `${engine}-split.png`) });
      check(`${L} A–B no page errors`, errors.length === 0, errors.join(' | '));
      await context.close();
    }
    // C: room on its own sheet.
    {
      const { context, page, errors } = await open(browser, paper(10, 1));
      check(`${L} C one piece with room`, (await pieces(page)).length === 1);
      await bump(page, 1);
      check(`${L} C ▲ once: 2 lines stay`, (await stored(page)) === 2, String(await stored(page)));
      check(`${L} C no page errors`, errors.length === 0, errors.join(' | '));
      await context.close();
    }
  } catch (e) {
    check(`${L} ran to the end`, false, e.message.split('\n')[0]);
  } finally {
    await browser.close();
  }
}

stopServer();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
