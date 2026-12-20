import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { convertToPdf, ensureLoProfile } from './soffice.mjs';

/**
 * The answer key's blank lines (u-a25c), in a real browser, on
 * `test-fixtures/manual/key-line-spacing-mix.json` (six MC with explanations, a long question
 * with (a), (b) (i) (ii), (c), one whose part has two headed groups):
 *
 *  - the Marking scheme view's sheets, as screenshots (`<tag>-sheet-<n>.png`);
 *  - Chrome's print of the key on as many pages as the view has sheets (`<tag>-print.pdf`);
 *  - the key `.docx` from the real Export dialog, printed by LibreOffice on as many pages
 *    (`<tag>-word.docx`, `<tag>-word.pdf`): the `.docx` breaks where the view does;
 *  - with `--toggle`, Layout → "Blank lines between answers" off takes the key back to
 *    the lines it printed before, and on again restores them.
 *
 * Run it before and after a change to compare (`--out` per run).
 *
 *   node scripts/key-blank-lines-verify.mjs [--out=/tmp/key-blank-lines] [--port=3525]
 *        [--url=http://localhost:3525] [--only=<tag substring>] [--toggle] [--no-word]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome, LibreOffice and poppler.
 * The IR rules are `src/render/answerKeyBlankLines.test.ts`.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const OUT = opt('out', '/tmp/key-blank-lines');
const PORT = opt('port', '3525');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', '');
const TOGGLE = args.includes('--toggle');
const WORD = !args.includes('--no-word');
mkdirSync(OUT, { recursive: true });

const fixture = JSON.parse(readFileSync(new URL('../test-fixtures/manual/key-line-spacing-mix.json', import.meta.url), 'utf8'));
const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Key line spacing mix';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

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

const WORDS = {
  en: {
    markingScheme: 'Marking scheme', layoutTab: 'Layout', blankLines: 'Blank lines between answers',
    exportButton: /Export…/, what: 'What to export', key: 'Answer key', language: 'Language', exportDocx: /^Export \.docx/,
    langTitle: { en: 'English only', zh: '中文 only' },
  },
  'zh-HK': {
    markingScheme: '評卷參考', layoutTab: '版面', blankLines: '答案之間留空行',
    exportButton: /匯出…/, what: '匯出內容', key: '評卷參考', language: '語言', exportDocx: /^匯出 \.docx/,
    langTitle: { en: '只顯示英文', zh: '只顯示中文' },
  },
};

const SCENARIOS = [
  { tag: 'en-classic', ui: 'en', paper: 'en', preset: 'classic' },
  { tag: 'en-hkeaa', ui: 'en', paper: 'en', preset: 'hkeaa' },
  { tag: 'zh-hkeaa', ui: 'zh-HK', paper: 'zh', preset: 'hkeaa' },
  { tag: 'en-suggested', ui: 'en', paper: 'en', preset: 'suggested' },
].filter((scenario) => scenario.tag.includes(ONLY));

const pdfPages = (pdf) => Number(/Pages:\s+(\d+)/.exec(spawnSync('pdfinfo', [pdf], { encoding: 'utf8' }).stdout)?.[1]);

const chromePath = process.env.CHROME ?? '/opt/google/chrome/chrome';
const browser = await chromium.launch({ channel: 'chrome', executablePath: chromePath });
const profile = WORD ? ensureLoProfile() : undefined;

try {
  for (const scenario of SCENARIOS) {
    const { tag, ui, paper, preset } = scenario;
    const w = WORDS[ui];
    console.log(`\n— ${tag}  (interface ${ui}, paper ${paper}, key style ${preset})`);
    const doc = { ...fixture, answerKeyLayout: { preset } };
    const KEY = `econ-worksheet:${doc.id}`;
    const context = await browser.newContext({ viewport: { width: 1512, height: 2200 }, acceptDownloads: true, deviceScaleFactor: 1 });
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
    const settle = (ms = 1400) => page.waitForTimeout(ms);

    await page.goto(URL_BASE, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
    await page.waitForSelector('#print-root .paper', { timeout: 30_000 });
    await settle(1500);
    await page.getByRole('radio', { name: w.markingScheme, exact: true }).first().click();
    await page.waitForSelector('#print-root[data-answer-key] .paper', { timeout: 30_000 });
    await settle(2500);

    const sheets = () => page.locator('#print-root[data-answer-key] .paper').count();
    /** The key's words in order, whitespace dropped: the same however the sheets cut them. */
    const lines = () =>
      page.evaluate(() => {
        const root = document.querySelector('#print-root[data-answer-key]');
        const out = [];
        for (const el of root.querySelectorAll('p, div.flex')) {
          if (el.closest('table, [data-band-box]')) continue;
          if (el.matches('div.flex') && !el.querySelector(':scope > span.min-w-0')) continue;
          out.push((el.textContent ?? '').replace(/[\s\u200b]/g, ''));
        }
        return out.join('');
      });
    // The "Click any text to type" hint would sit over the sheets in the screenshots.
    await page.getByRole('button', { name: /^(Dismiss hint|關閉提示)$/ }).first().click({ timeout: 2000 }).catch(() => {});
    const count = await sheets();
    for (let index = 0; index < Math.min(count, 4); index += 1) {
      await page.locator('#print-root[data-answer-key] .paper').nth(index).screenshot({ path: join(OUT, `${tag}-sheet-${index + 1}.png`) });
    }
    console.log(`  ${count} sheets`);

    await page.emulateMedia({ media: 'print' });
    const printed = join(OUT, `${tag}-print.pdf`);
    writeFileSync(printed, await page.pdf({ preferCSSPageSize: true, printBackground: true }));
    await page.emulateMedia({ media: null });
    check(`[${tag}] Chrome prints the key on its ${count} sheets`, pdfPages(printed) === count, `${pdfPages(printed)} pages`);
    spawnSync('pdftoppm', ['-png', '-r', '90', printed, join(OUT, `${tag}-print`)]);

    if (WORD) {
      await page.getByRole('button', { name: w.exportButton }).first().click();
      const exporter = page.getByRole('dialog');
      await exporter.getByText('.docx', { exact: true }).click();
      await exporter.getByRole('radiogroup', { name: w.what }).getByText(w.key, { exact: true }).click();
      await exporter.getByRole('radiogroup', { name: w.language }).getByTitle(w.langTitle[paper], { exact: true }).click();
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 60_000 }),
        exporter.getByRole('button', { name: w.exportDocx }).click(),
      ]);
      const docxPath = join(OUT, `${tag}-word.docx`);
      writeFileSync(docxPath, readFileSync(await download.path()));
      await exporter.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => page.keyboard.press('Escape'));
      convertToPdf(docxPath, OUT, profile);
      const pdf = join(OUT, `${tag}-word.pdf`);
      check(`[${tag}] LibreOffice prints the .docx key on the view's ${count} sheets`, pdfPages(pdf) === count, `${pdfPages(pdf)} pages`);
      spawnSync('pdftoppm', ['-png', '-r', '70', '-f', '1', '-l', '2', pdf, join(OUT, `${tag}-word`)]);
    }

    if (TOGGLE) {
      const before = await lines();
      await page.getByRole('tab', { name: w.layoutTab, exact: true }).first().click();
      const box = page.getByRole('checkbox', { name: w.blankLines });
      await box.scrollIntoViewIfNeeded().catch(() => {});
      await settle(600);
      await page.screenshot({ path: join(OUT, `${tag}-layout-tab.png`) });
      check(`[${tag}] Layout shows "${w.blankLines}", on by default`, (await box.count()) === 1 && (await box.isChecked()), String(await box.count()));
      const spacers = () => page.locator('#print-root[data-answer-key] div[aria-hidden][style^="height: 12pt"]').count();
      const on = await spacers();
      await box.click();
      await settle(2000);
      const off = await spacers();
      const offSheets = await sheets();
      await page.locator('#print-root[data-answer-key] .paper').first().screenshot({ path: join(OUT, `${tag}-off-sheet-1.png`) });
      const after = await lines();
      check(`[${tag}] switching it off removes the added blank lines (${on} → ${off}), same words`, off < on && after === before && before.length > 200, `${before.length} vs ${after.length} characters`);
      check(`[${tag}] … and the key needs no more sheets (${count} → ${offSheets})`, offSheets <= count);
      await box.click();
      await settle(2000);
      check(`[${tag}] on again restores them`, (await spacers()) === on && (await sheets()) === count);
    }
    check(`[${tag}] no page errors`, errors.length === 0, errors.join(' | '));
    await context.close();
  }
} finally {
  await browser.close();
  stopServer();
}

console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
