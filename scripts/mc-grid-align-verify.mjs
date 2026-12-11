import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { convertToPdf, ensureLoProfile } from './soffice.mjs';

/**
 * Prove in a real browser that the MC answer key's Grid lines its letters up down each column
 * whatever the question number's width (u-94pv): "1. C", "12. C" and "101. C" put the letter at
 * the same x, in the plain grid (ten to a row) and with % correct (five to a row), in an English,
 * a 中文 and a bilingual paper:
 *
 *  - screen: the Marking scheme view, each key cell's first letter measured in the DOM;
 *  - print PDF: Chrome's print of that view, every letter's x read back with pdftotext;
 *  - Word: the Answer key `.docx` the real Export dialog writes, printed by LibreOffice, read the
 *    same way.
 *
 * In every one the letters fall on exactly as many x positions as the grid has columns, and
 * every "n." reads as one word beside its letter (a wrapped "100." would not). A paper of 105
 * MC questions, built here, so one-, two- and three-digit numbers all print; once more at 12 pt.
 *
 *   node scripts/mc-grid-align-verify.mjs [--out=/tmp/mc-grid-align] [--port=3645] [--url=…]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome, LibreOffice and poppler.
 * The IR rule is `src/render/answerKey.test.ts` ("lines the letters up down each column").
 * Copy for Word copies one question, never the answer key, so the grid never reaches it.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const OUT = opt('out', '/tmp/mc-grid-align');
const PORT = opt('port', '3645');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'MC grid alignment';
const COUNT = 105;

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// --- the paper -----------------------------------------------------------------------------

let nextId = 0;
const id = () => `g${String(nextId++).padStart(8, '0')}`;
const empty = () => ({ en: [], zh: [] });
const questions = Array.from({ length: COUNT }, (_, index) => ({
  id: id(),
  type: 'mcq',
  blocks: [{ kind: 'paragraph', id: id(), text: { en: [{ text: `Question ${index + 1}` }], zh: [{ text: `第 ${index + 1} 題` }] } }],
  marks: 1,
  options: Array.from({ length: 4 }, () => ({ id: id(), text: empty() })),
  // Every letter, the narrow and the wide, so a column holds an I-wide and a W-wide key both.
  answerIndex: (index * 7) % 4,
}));
const STAMP = '2026-11-30T12:00:00.000Z';
const base = {
  schemaVersion: 4,
  id: 'mcGridAlign1',
  title: { en: [{ text: TITLE }], zh: [{ text: TITLE }] },
  instructions: { en: [{ text: 'Answer ALL questions.' }], zh: [{ text: '回答全部問題。' }] },
  fonts: { latin: 'Times New Roman', eastAsia: 'PMingLiU' },
  pageSetup: { paper: 'A4', orientation: 'portrait', margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
  header: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  footer: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  questions,
  layout: [],
  flow: questions.map((q) => ({ type: 'question', id: q.id })),
  createdAt: STAMP,
  updatedAt: STAMP,
};
const PERCENTS = [5, 65, 100, 38];
const withPercent = {
  ...base,
  examResults: { mcPercent: Object.fromEntries(questions.map((q, index) => [q.id, PERCENTS[index % PERCENTS.length]])) },
};

const SCENARIOS = [
  { tag: 'en', ui: 'en', paper: 'en', doc: base, perRow: 10 },
  { tag: 'zh', ui: 'zh-HK', paper: 'zh', doc: base, perRow: 10 },
  { tag: 'bilingual', ui: 'en', paper: 'bilingual', doc: base, perRow: 10 },
  // The largest body size a teacher is likely to set: "100." must still fit on one line.
  { tag: 'en-12pt', ui: 'en', paper: 'en', doc: { ...base, baseFontSize: 12 }, perRow: 10 },
  { tag: 'en-pct', ui: 'en', paper: 'en', doc: withPercent, perRow: 5 },
  { tag: 'zh-pct', ui: 'zh-HK', paper: 'zh', doc: withPercent, perRow: 5 },
];

const WORDS = {
  en: {
    markingScheme: 'Marking scheme', exportButton: /Export…/, what: 'What to export', key: 'Answer key', language: 'Language',
    exportDocx: /^Export \.docx/, langTitle: { en: 'English only', zh: '中文 only', bilingual: 'Bilingual' },
  },
  'zh-HK': {
    markingScheme: '評卷參考', exportButton: /匯出…/, what: '匯出內容', key: '評卷參考', language: '語言',
    exportDocx: /^匯出 \.docx/, langTitle: { en: '只顯示英文', zh: '只顯示中文', bilingual: '中英對照' },
  },
};

// --- the dev server --------------------------------------------------------------------------

const serving = () => fetch(URL_BASE).then((r) => r.ok).catch(() => false);
let devServer;
const stopServer = () => {
  if (devServer?.pid) {
    try {
      process.kill(-devServer.pid, 'SIGTERM');
    } catch {
      devServer.kill();
    }
  }
};
if (!(await serving())) {
  console.log(`dev server not running at ${URL_BASE} — starting one`);
  devServer = spawn('npx', ['next', 'dev', '-p', PORT], { stdio: 'ignore', detached: true });
  const deadline = Date.now() + 120_000;
  let up = false;
  while (Date.now() < deadline && !up) {
    up = await serving();
    if (!up) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!up) {
    console.error('dev server did not come up within 120s');
    stopServer();
    process.exit(1);
  }
}

// --- reading letters back ------------------------------------------------------------------

/** Every word of a PDF with its page and box (points). */
function pdfWords(pdf) {
  const xml = spawnSync('pdftotext', ['-bbox', pdf, '-'], { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout;
  const words = [];
  let page = 0;
  for (const m of xml.matchAll(/<page [^>]*>|<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)) {
    if (m[0].startsWith('<page')) page += 1;
    else words.push({ page, x: +m[1], y: +m[2], xMax: +m[3], text: m[5] });
  }
  return words;
}

/** The grid's keys in a PDF: each letter word straight after a "n." word on its line. */
function pdfKeys(pdf) {
  const words = pdfWords(pdf);
  const keys = [];
  words.forEach((word, index) => {
    const before = words[index - 1];
    if (!/^[A-D—]$/.test(word.text) || !before || !/^\d+\.$/.test(before.text)) return;
    if (before.page !== word.page || Math.abs(before.y - word.y) > 2) return;
    keys.push({ number: Number(before.text.slice(0, -1)), x: word.x, numberRight: before.xMax });
  });
  return keys;
}

/**
 * Letters line up when every key of the same column (question n, n + perRow, …) starts at
 * one x. Returns the worst spread over the columns, and how many keys were found.
 */
function columnSpread(keys, perRow) {
  const columns = new Map();
  for (const key of keys) {
    const column = (key.number - 1) % perRow;
    columns.set(column, [...(columns.get(column) ?? []), key.x]);
  }
  let worst = 0;
  for (const xs of columns.values()) worst = Math.max(worst, Math.max(...xs) - Math.min(...xs));
  return { worst, found: keys.length, columns: columns.size };
}

// --- the browser ----------------------------------------------------------------------------

const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });
const profile = ensureLoProfile();

try {
  for (const { tag, ui, paper, doc, perRow } of SCENARIOS) {
    const w = WORDS[ui];
    console.log(`\n— ${tag}  (interface ${ui}, paper ${paper}, ${perRow} to a row)`);
    const KEY = `econ-worksheet:${doc.id}`;
    const context = await browser.newContext({ viewport: { width: 1512, height: 1000 }, acceptDownloads: true, deviceScaleFactor: 2 });
    await context.addInitScript(
      ([version, language, paperLanguage, index, key, body]) => {
        if (!localStorage.getItem(key)) {
          localStorage.setItem('econ-worksheet-last-seen-version', version);
          localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: language, paper: paperLanguage }));
          localStorage.setItem('econ-worksheet-index', index);
          localStorage.setItem(key, body);
        }
        delete window.showSaveFilePicker;
      },
      [APP_VERSION, ui, paper, JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]), KEY, JSON.stringify(doc)],
    );
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(URL_BASE, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
    await page.waitForSelector('#print-root .paper', { timeout: 30_000 });
    await page.waitForTimeout(1500);
    await page.getByRole('radio', { name: w.markingScheme, exact: true }).first().click();
    await page.waitForSelector('#print-root[data-answer-key] .paper', { timeout: 30_000 });
    await page.waitForTimeout(2500);

    // Screen: each key cell's first letter, by its question's column, measured in the DOM.
    const screen = await page.evaluate(() => {
      const root = document.querySelector('#print-root[data-answer-key]');
      const keys = [];
      for (const table of root.querySelectorAll('table')) {
        for (const row of table.rows) {
          const cells = [...row.cells];
          for (let i = 0; i + 1 < cells.length; i += 2) {
            const number = /^(\d+)\.$/.exec(cells[i].textContent.trim());
            if (!number) continue;
            const walker = document.createTreeWalker(cells[i + 1], NodeFilter.SHOW_TEXT);
            let text = walker.nextNode();
            while (text && !text.textContent.trim()) text = walker.nextNode();
            if (!text) continue;
            const offset = text.textContent.search(/\S/);
            const range = document.createRange();
            range.setStart(text, offset);
            range.setEnd(text, offset + 1);
            const numberRange = document.createRange();
            numberRange.selectNodeContents(cells[i]);
            keys.push({
              number: Number(number[1]),
              x: range.getBoundingClientRect().left,
              numberRight: numberRange.getBoundingClientRect().right,
              ruleBetween: getComputedStyle(cells[i]).borderRightStyle !== 'none' || getComputedStyle(cells[i + 1]).borderLeftStyle !== 'none',
            });
          }
        }
      }
      return keys;
    });
    const spread = columnSpread(screen, perRow);
    check(`[${tag}] screen: all ${COUNT} keys found`, spread.found === COUNT, String(spread.found));
    check(`[${tag}] screen: letters sit on ${perRow} x positions, one per column (worst spread ${spread.worst.toFixed(2)}px)`, spread.columns === perRow && spread.worst < 0.5);
    check(`[${tag}] screen: no rule between a number and its letter`, screen.every((key) => !key.ruleBetween));
    const gaps = screen.map((key) => key.x - key.numberRight);
    check(
      `[${tag}] screen: the gap from number to letter is about a space (${Math.min(...gaps).toFixed(1)}–${Math.max(...gaps).toFixed(1)}px)`,
      Math.min(...gaps) > 1 && Math.max(...gaps) < 12,
    );
    // The sheets holding 1–10, 11–20 and 101–105: the first sheet, and the last.
    const sheets = page.locator('#print-root[data-answer-key] .paper');
    await sheets.first().screenshot({ path: join(OUT, `${tag}-view-1.png`) });
    const sheetCount = await sheets.count();
    if (sheetCount > 1) await sheets.nth(sheetCount - 1).screenshot({ path: join(OUT, `${tag}-view-last.png`) });

    // Print PDF: Chrome's print of the Marking scheme view.
    await page.emulateMedia({ media: 'print' });
    const printed = join(OUT, `${tag}-print.pdf`);
    writeFileSync(printed, await page.pdf({ preferCSSPageSize: true, printBackground: true }));
    await page.emulateMedia({ media: null });
    const print = columnSpread(pdfKeys(printed), perRow);
    check(`[${tag}] print: all ${COUNT} keys found`, print.found === COUNT, String(print.found));
    check(`[${tag}] print: letters sit on ${perRow} x positions (worst spread ${print.worst.toFixed(2)}pt)`, print.columns === perRow && print.worst < 0.4);
    spawnSync('pdftoppm', ['-png', '-r', '110', '-f', '1', '-l', '1', printed, join(OUT, `${tag}-print`)]);

    // Word: the Answer key .docx the Export dialog writes, printed by LibreOffice.
    await page.getByRole('button', { name: w.exportButton }).first().click();
    const exporter = page.getByRole('dialog');
    await exporter.getByText('.docx', { exact: true }).click();
    await exporter.getByRole('radiogroup', { name: w.what }).getByText(w.key, { exact: true }).click();
    await exporter.getByRole('radiogroup', { name: w.language }).getByTitle(w.langTitle[paper], { exact: true }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      exporter.getByRole('button', { name: w.exportDocx }).click(),
    ]);
    const docxPath = join(OUT, `${tag}-key.docx`);
    writeFileSync(docxPath, readFileSync(await download.path()));
    convertToPdf(docxPath, OUT, profile);
    const wordPdf = join(OUT, `${tag}-key.pdf`);
    const word = columnSpread(pdfKeys(wordPdf), perRow);
    check(`[${tag}] Word: all ${COUNT} keys found`, word.found === COUNT, String(word.found));
    check(`[${tag}] Word: letters sit on ${perRow} x positions (worst spread ${word.worst.toFixed(2)}pt)`, word.columns === perRow && word.worst < 0.4);
    spawnSync('pdftoppm', ['-png', '-r', '110', '-f', '1', '-l', '1', wordPdf, join(OUT, `${tag}-word`)]);

    check(`[${tag}] no page errors`, errors.length === 0, errors.join(' | '));
    await context.close();
  }
} finally {
  await browser.close();
  stopServer();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
