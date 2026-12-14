import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright-core';

/**
 * Browser proof that Export → PDF prints the paper as Preview shows it, with no editing state
 * (k-0892, user u-0eo5: a question the pointer rested on came out in the PDF inside the editor's
 * grey hover box).
 *
 * Per language (EN: English interface + English paper; 中文: 中文 interface + 中文 paper), at a
 * desktop window (1440×900; the editor is desktop-only, u-vhnt):
 *   1. open a paper, click into question 2's text (selected, caret in it), rest the pointer on it;
 *   2. Export → PDF from the keyboard (⌘K, "PDF", the dialog's own button by Enter), so the
 *      pointer never moves off the question;
 *   3. at the moment the engine is asked to print (`window.print`, stubbed so the page holds),
 *      put the pointer back on question 2 and check the printed sheets (`#print-root`): no element
 *      hovered, focused or marked selected, no caret, every question box without fill, outline or
 *      ring in print media;
 *   4. the printed sheets, in print media, against Preview's sheets in print media: the same pixels.
 *      Preview is a fresh one (the paper opened anew, Preview switched on before anything is
 *      touched), so the reference itself carries no editing state. Chromium also writes both
 *      as PDFs (`page.pdf`), rasterised and compared page by page.
 * The same for the paper's answer key (Export → Answer key → PDF, against the Marking scheme
 * view in Preview).
 *
 *   node scripts/pdf-export-state-verify.mjs [--url=http://localhost:3192] [--out=/tmp/k0892/after]
 *        [--engine=chromium,webkit] [--only=en,zh] [--what=paper,key] [--seed=src/test/corpus/v1-mcq.json]
 *
 * Exit 1 on any failure. No AI is called; network beyond the dev server is refused.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const URL_BASE = opt('url', 'http://localhost:3192');
const OUT = opt('out', '/tmp/k0892/after');
const ENGINES = opt('engine', 'chromium,webkit').split(',');
const ONLY = opt('only', 'en,zh').split(',');
const SEED = opt('seed', 'src/test/corpus/v1-mcq.json');
const WHAT = opt('what', 'paper,key').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const PAPER = JSON.parse(readFileSync(SEED, 'utf8'));
const titleOf = (side) => (typeof PAPER.title === 'string' ? PAPER.title : (PAPER.title[side] ?? PAPER.title.en).map((r) => r.text).join(''));

const WORDS = {
  en: { ui: 'en', palette: 'Export a PDF or print', print: 'Print to PDF…', preview: 'Preview', key: 'Answer key', scheme: 'Marking scheme' },
  zh: { ui: 'zh-HK', palette: '匯出 PDF 或列印', print: '列印為 PDF…', preview: '預覽', key: '評卷參考', scheme: '評卷參考' },
};

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

/** What the printed sheets hold at print time: any interaction state, and each question box's paint. */
function printState() {
  const root = document.getElementById('print-root');
  if (!root) return { missing: true };
  const all = [...root.querySelectorAll('*')];
  const describe = (el) => `${el.tagName.toLowerCase()}${el.dataset.questionId ? `[q=${el.dataset.questionId}]` : ''}`;
  const boxes = [...root.querySelectorAll('[data-question-id]')].map((el) => {
    const style = getComputedStyle(el);
    return {
      id: el.dataset.questionId,
      background: style.backgroundColor,
      outline: style.outlineStyle === 'none' ? 'none' : `${style.outlineStyle} ${style.outlineWidth}`,
      shadow: style.boxShadow,
    };
  });
  const selection = window.getSelection();
  return {
    hovered: all.filter((el) => el.matches(':hover')).map(describe),
    focused: all.filter((el) => el.matches(':focus')).map(describe),
    current: all.filter((el) => el.getAttribute('aria-current') === 'true').map(describe),
    caret: Boolean(selection && selection.rangeCount > 0 && root.contains(selection.anchorNode)),
    boxes,
    sheets: root.querySelectorAll('[data-page-index] > .paper').length,
  };
}

const clear = (value) => value === 'rgba(0, 0, 0, 0)' || value === 'transparent';

async function sheetShots(page, dir, prefix) {
  const sheets = page.locator('#print-root [data-page-index] > .paper');
  const count = await sheets.count();
  const files = [];
  for (let i = 0; i < count; i += 1) {
    const file = join(dir, `${prefix}-${i + 1}.png`);
    await sheets.nth(i).screenshot({ path: file, animations: 'disabled' });
    files.push(file);
  }
  return files;
}

/** Differing pixels between two images (ImageMagick `compare -metric AE`); size mismatch = Infinity. */
function pixelDiff(a, b, diffFile) {
  try {
    execFileSync('compare', ['-metric', 'AE', a, b, diffFile], { stdio: ['ignore', 'ignore', 'pipe'] });
    return 0;
  } catch (error) {
    const text = String(error.stderr ?? '');
    const n = Number.parseFloat(text);
    return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
  }
}

function rasterise(pdf, prefix) {
  execFileSync('pdftoppm', ['-r', '72', '-png', pdf, prefix]);
  const dir = join(prefix, '..');
  const base = prefix.split('/').pop();
  return readdirSync(dir)
    .filter((f) => f.startsWith(`${base}-`) && f.endsWith('.png'))
    .sort()
    .map((f) => join(dir, f));
}

async function run(engineName, lang, what) {
  const words = WORDS[lang];
  const tag = `${engineName}-${lang}-${what}`;
  const dir = join(OUT, tag);
  mkdirSync(dir, { recursive: true });
  const engine = engineName === 'webkit' ? webkit : chromium;
  const browser = await engine.launch(
    engineName === 'chromium' ? { executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' } : {},
  );
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: lang === 'zh' ? 'zh-HK' : 'en-GB' });
  context.setDefaultTimeout(30_000);
  const title = titleOf('en');
  await context.addInitScript(
    ([version, index, key, body, ui, paper]) => {
      if (!localStorage.getItem('econ-worksheet-index')) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper }));
        localStorage.setItem('econ-worksheet-index', index);
        localStorage.setItem(key, body);
      }
      // The engine's print, held: the page stays as it was handed to the printer until the
      // script sends `afterprint`.
      window.__printed = 0;
      window.print = () => {
        window.__printed += 1;
      };
    },
    [
      APP_VERSION,
      JSON.stringify([{ id: PAPER.id, title, updatedAt: PAPER.updatedAt }]),
      `econ-worksheet:${PAPER.id}`,
      JSON.stringify(PAPER),
      words.ui,
      lang,
    ],
  );
  const origin = new URL(URL_BASE).host;
  await context.route((url) => url.host !== origin && !url.protocol.startsWith('data') && !url.protocol.startsWith('blob'), (route) =>
    route.fulfill({ status: 599, body: 'blocked' }),
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto(URL_BASE);
  await page.getByText(title).first().click();
  await page.waitForSelector('#print-root [data-question-id]');
  await page.waitForTimeout(1500);

  // 1. Selected, caret in its text, pointer resting on that text.
  const q2 = page.locator('#print-root [data-question-id]').nth(1);
  const stem = q2.locator('[role="textbox"]').first();
  await stem.scrollIntoViewIfNeeded();
  await stem.click();
  await page.waitForTimeout(300);
  const box = await stem.boundingBox();
  const at = { x: box.x + Math.min(box.width / 2, 60), y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.waitForTimeout(300);
  const editing = await page.evaluate(printState);
  check(`${tag}: the editor is in an editing state before export`, editing.hovered.length > 0 && editing.current.length > 0, JSON.stringify(editing));

  // 2. Export → PDF without moving the pointer.
  await page.keyboard.press('Control+k');
  await page.keyboard.type('PDF');
  await page.getByRole('option', { name: new RegExp(words.palette) }).first().waitFor();
  await page.keyboard.press('Enter');
  const printButton = page.getByRole('button', { name: words.print });
  await printButton.waitFor();
  if (what === 'key') {
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radio', { name: words.key, exact: true }).or(dialog.getByRole('button', { name: words.key, exact: true })).first().click();
    await page.waitForTimeout(300);
  }
  await printButton.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__printed > 0, undefined, { timeout: 60_000 });

  // 3. At print time, pointer back on question 2's place.
  await page.mouse.move(at.x, at.y + 1);
  await page.mouse.move(at.x, at.y);
  await page.waitForTimeout(Number(process.env.K0892_HOLD ?? 400));
  const printed = await page.evaluate(printState);
  writeFileSync(join(dir, 'print-state.json'), JSON.stringify(printed, null, 2));
  check(`${tag}: the printed sheets exist`, !printed.missing && printed.sheets > 0);
  check(`${tag}: nothing on the printed sheets is hovered`, printed.hovered?.length === 0, printed.hovered?.join(', '));
  check(`${tag}: nothing on the printed sheets has focus`, printed.focused?.length === 0, printed.focused?.join(', '));
  check(`${tag}: nothing on the printed sheets is marked selected`, printed.current?.length === 0, printed.current?.join(', '));
  check(`${tag}: no caret on the printed sheets`, printed.caret === false);
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(200);
  const inPrint = await page.evaluate(printState);
  const painted = (inPrint.boxes ?? []).filter((b) => !clear(b.background) || b.outline !== 'none' || b.shadow !== 'none');
  check(`${tag}: every question box prints without fill, outline or ring`, painted.length === 0, JSON.stringify(painted));
  const exportShots = await sheetShots(page, dir, 'export');
  let exportPdf;
  if (engineName === 'chromium') {
    exportPdf = join(dir, 'export.pdf');
    await page.pdf({ path: exportPdf, preferCSSPageSize: true, printBackground: true });
  }
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.waitForSelector('[data-print-job]', { state: 'detached', timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(800);

  // 4. Preview, fresh: the paper opened anew, Preview switched on before anything on the page
  //    is touched (the key: the Marking scheme view first); then the pointer on the same spot.
  const fresh = await context.newPage();
  fresh.on('pageerror', (error) => errors.push(error.message));
  await fresh.goto(URL_BASE);
  await fresh.getByText(title).first().click();
  await fresh.waitForSelector('#print-root [data-question-id]');
  await fresh.waitForTimeout(1500);
  if (what === 'key') {
    await fresh.getByRole('radio', { name: words.scheme, exact: true }).or(fresh.getByRole('button', { name: words.scheme, exact: true })).first().click();
    await fresh.waitForTimeout(1200);
  }
  await fresh.getByRole('radio', { name: words.preview }).or(fresh.getByRole('button', { name: words.preview, exact: true })).first().click();
  await fresh.waitForTimeout(1200);
  await fresh.mouse.move(at.x, at.y);
  await fresh.waitForTimeout(300);
  await fresh.emulateMedia({ media: 'print' });
  await fresh.waitForTimeout(200);
  const previewShots = await sheetShots(fresh, dir, 'preview');
  let previewPdf;
  if (engineName === 'chromium') {
    previewPdf = join(dir, 'preview.pdf');
    await fresh.pdf({ path: previewPdf, preferCSSPageSize: true, printBackground: true });
  }

  check(`${tag}: as many printed sheets as Preview's`, exportShots.length === previewShots.length, `${exportShots.length} vs ${previewShots.length}`);
  exportShots.forEach((file, i) => {
    if (!previewShots[i]) return;
    const diff = pixelDiff(file, previewShots[i], join(dir, `diff-sheet-${i + 1}.png`));
    check(`${tag}: printed sheet ${i + 1} = Preview's`, diff === 0, `${diff} pixels differ`);
  });
  if (exportPdf && previewPdf) {
    const a = rasterise(exportPdf, join(dir, 'export-pdf'));
    const b = rasterise(previewPdf, join(dir, 'preview-pdf'));
    check(`${tag}: PDF pages = Preview PDF pages`, a.length === b.length && a.length > 0, `${a.length} vs ${b.length}`);
    a.forEach((file, i) => {
      if (!b[i]) return;
      const diff = pixelDiff(file, b[i], join(dir, `diff-pdf-${i + 1}.png`));
      check(`${tag}: PDF page ${i + 1} = Preview's`, diff === 0, `${diff} pixels differ`);
    });
  }
  check(`${tag}: no page errors`, errors.length === 0, errors.join(' | '));
  await browser.close();
}

for (const engineName of ENGINES) {
  for (const lang of ONLY) for (const what of WHAT) await run(engineName, lang, what);
}
console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
