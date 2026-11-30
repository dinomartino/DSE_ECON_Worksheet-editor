import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';

/**
 * Export for troubleshooting in a real browser (u-tu9w): a develop build with the browser
 * switch (`econgen.studioReview.web` = 1) shows it in the toolbar's File menu and in ⌘K; a few
 * edits are logged; the dialog takes a note and a screenshot; the .zip (read back here) holds
 * HOW-TO-READ, index, log, worksheet, raw.json and the screenshot, with the note, the selection,
 * the answer colour, the logged actions and no picture data. Without the switch: nowhere.
 *
 *   npm run dev -- -p 3264
 *   node scripts/dev-report-verify.mjs [--url=http://localhost:3264] [--out=/tmp/dev-report-verify]
 *
 * English at 1440 (mouse), then 中文 at iPhone width (390, touch). Seeds the v4 corpus
 * (`src/test/corpus/v4-answer-blocks.json`), which has pictures.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const URL_BASE = opt('url', 'http://localhost:3264');
const OUT = opt('out', '/tmp/dev-report-verify');
mkdirSync(OUT, { recursive: true });

const corpus = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

async function open(label, size, zh, devSwitch) {
  const doc = structuredClone(corpus);
  const key = `econ-worksheet:${doc.id}`;
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 2, hasTouch: zh, isMobile: zh, acceptDownloads: true });
  await context.addInitScript(
    ([version, index, k, body, ui, paper, dev]) => {
      // The anchor download, so the test can catch the file (no native Save As sheet).
      delete window.showSaveFilePicker;
      if (!localStorage.getItem(k)) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper }));
        localStorage.setItem('econ-worksheet-index', index);
        localStorage.setItem(k, body);
        if (dev) localStorage.setItem('econgen.studioReview.web', '1');
      }
    },
    [APP_VERSION, JSON.stringify([{ id: doc.id, title: 'Troubleshoot verify', updatedAt: doc.updatedAt }]), key, JSON.stringify(doc), zh ? 'zh-HK' : 'en', zh ? 'zh' : 'en', devSwitch],
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Troubleshoot verify/ }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1200);
  return { page, context, errors, doc, label };
}

const words = (zh) =>
  zh
    ? { menu: '檔案及匯出選項', item: '匯出以供排解問題（開發）…', teacher: '教師版', exportBtn: '匯出 .zip', command: '匯出以供排解問題' }
    : { menu: 'File and export options', item: 'Export for troubleshooting (Dev)…', teacher: 'Teacher', exportBtn: 'Export .zip', command: 'Export for troubleshooting' };

try {
  // Without the switch: not in the menu, not in ⌘K.
  {
    const { page, context } = await open('no-switch', { width: 1440, height: 900 }, false, false);
    const w = words(false);
    await page.getByRole('button', { name: w.menu }).click();
    check('no switch: the File menu has no Export for troubleshooting', (await page.getByRole('menuitem', { name: w.item }).count()) === 0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+k');
    await page.locator('[data-command-palette] input').fill('troubleshoot');
    await page.waitForTimeout(300);
    check('no switch: ⌘K does not find it', (await page.locator('[data-command-palette]').getByText(w.command).count()) === 0);
    await context.close();
  }

  for (const [label, size, zh] of [
    ['en-mac', { width: 1440, height: 900 }, false],
    ['zh-iphone', { width: 390, height: 844 }, true],
  ]) {
    const { page, context, errors, doc } = await open(label, size, zh, true);
    const w = words(zh);
    const go = async (locator) => (zh ? locator.tap() : locator.click());

    // A few things to log: the Teacher view, a question selected.
    await go(page.getByText(w.teacher, { exact: true }).first());
    await page.waitForTimeout(500);
    // The phone-width editor's side panel covers the page (known, not this tool's): no page tap there.
    if (!zh) {
      await go(page.locator('#print-root .paper [data-question-id], #print-root .paper [data-flow-id]').first());
      await page.waitForTimeout(500);
      await page.keyboard.press('Escape');
    }

    // ⌘K finds it (desktop keyboard only).
    if (!zh) {
      await page.keyboard.press('ControlOrMeta+k');
      await page.locator('[data-command-palette] input').fill('troubleshoot');
      await page.waitForTimeout(300);
      const found = page.locator('[data-command-palette]').getByText(w.command).first();
      check(`${label}: ⌘K finds Export for troubleshooting`, (await found.count()) === 1);
      await page.screenshot({ path: `${OUT}/${label}-palette.png` });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
    }

    // The File menu item opens the dialog.
    await go(page.getByRole('button', { name: w.menu }));
    const item = page.getByRole('menuitem', { name: w.item });
    check(`${label}: the File menu offers it`, (await item.count()) === 1);
    await page.screenshot({ path: `${OUT}/${label}-menu.png` });
    await go(item);
    await page.locator('[data-dev-report]').waitFor();
    const note = zh ? '答案表格沒有用答案顏色' : 'The answer table is not in the answer colour.';
    await page.locator('[data-dev-report-note]').fill(note);
    // Attach a screenshot through the field's file chooser.
    const shotPath = `${OUT}/${label}-attached.png`;
    await page.screenshot({ path: shotPath });
    await page.locator('[data-dev-report] input[type=file]').setInputFiles(shotPath);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${OUT}/${label}-dialog.png` });
    const box = await page.locator('[role=dialog]').last().boundingBox();
    check(`${label}: the dialog fits the window`, !!box && box.x >= 0 && box.x + box.width <= size.width + 1, JSON.stringify(box));

    const [download] = await Promise.all([page.waitForEvent('download'), go(page.locator('[data-dev-report-export]'))]);
    const zipPath = `${OUT}/${label}.zip`;
    await download.saveAs(zipPath);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/${label}-done.png` });
    check(`${label}: the dialog closes after saving`, (await page.locator('[data-dev-report]').count()) === 0);

    const zip = await JSZip.loadAsync(readFileSync(zipPath));
    const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
    const folder = names[0].split('/')[0];
    const read = (n) => zip.file(`${folder}/${n}`)?.async('string');
    const base = names.map((n) => n.split('/').slice(1).join('/')).sort();
    check(`${label}: zip has the files under one folder`, ['HOW-TO-READ.md', 'index.md', 'log.md', 'raw.json', 'screenshot.png', 'worksheet.json'].every((f) => base.includes(f)) && folder.startsWith('editor-troubleshoot-'), base.join(','));
    const raw = JSON.parse(await read('raw.json'));
    const index = await read('index.md');
    check(`${label}: the note leads index.md`, index.includes(note) && index.indexOf(note) < index.indexOf('## Build and device'));
    check(`${label}: the view is Teacher`, raw.state.view.mode.version === 'teacher', JSON.stringify(raw.state.view));
    check(`${label}: the log has the actions`, raw.log.entries.some((e) => e.kind === 'action' && e.name === 'setMode') && raw.log.entries.some((e) => e.kind === 'menu'), raw.log.entries.map((e) => e.name).join(','));
    check(`${label}: environment names the window and language`, raw.environment.window.width === size.width && raw.environment.uiLanguage === (zh ? 'zh-HK' : 'en') && raw.environment.channel === 'develop', JSON.stringify(raw.environment));
    check(`${label}: the page's answer colour is read`, /#?4a30c2|rgb\(74, 48, 194\)/i.test(String(raw.dom?.paperAnswerColour ?? '')), String(raw.dom?.paperAnswerColour));
    check(`${label}: the open document is the seeded one`, raw.worksheet.id === doc.id && raw.saved === 'same as worksheet', String(raw.saved));
    const all = (await Promise.all(names.filter((n) => !n.endsWith('.png')).map((n) => zip.file(n).async('string')))).join('\n');
    check(`${label}: no picture data, no secret`, !/data:image\/[a-z+]+;base64/.test(all) && !/AIza[0-9A-Za-z_-]{20,}/.test(all));
    check(`${label}: pictures named by fingerprint`, /\[picture [^\]]+ KB\]/.test(await read('worksheet.json')) || !/data:image/.test(JSON.stringify(doc)));
    check(`${label}: no page errors`, errors.length === 0, errors.join(' | '));
    writeFileSync(`${OUT}/${label}-index.md`, index);
    await context.close();
  }
} finally {
  await browser.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
