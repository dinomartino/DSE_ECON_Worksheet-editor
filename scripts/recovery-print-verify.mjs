import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';
import { chromium, webkit } from 'playwright-core';

/**
 * The recovery sheet prints its code (k-0917, u-p37z: 1.0.0's Save as PDF was a blank A4 page).
 *
 * Lays the sheet (`recoveryPrint.ts`, as the app does) over a page that carries the app's built
 * CSS (`out/`, so run `npm run build` first), in English and 中文, then:
 *   - Chromium: prints it to a PDF and reads its text back (`pdftotext`): the title, what it is
 *     for, the code and the keep-it-safe line must be there, and nothing of the page behind;
 *   - WebKit (the Mac app's engine): in print media, every line of the sheet must be shown and
 *     visible, and the page behind hidden. It saves a picture of the printed page.
 * A control run with 1.0.0's sheet CSS (no visibility rule) must come out blank: the harness
 * reproduces the bug. Never a real code: a fixed made-up one.
 *
 *   node scripts/recovery-print-verify.mjs [--out=/tmp/recovery-print-verify]
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = (process.argv.find((a) => a.startsWith('--out=')) ?? '--out=/tmp/recovery-print-verify').slice(6);
mkdirSync(OUT, { recursive: true });

const jiti = createJiti(import.meta.url, { alias: { '@': `${ROOT}src` } });
const print = await jiti.import(`${ROOT}src/components/settings/sections/storageSection/recoveryPrint.ts`);
const { CLOUD_MESSAGES } = await jiti.import(`${ROOT}src/components/settings/sections/storageSection/cloud.messages.ts`);
const { resolveMessages } = await jiti.import(`${ROOT}src/i18n/catalogue.ts`);

const CHUNKS = `${ROOT}out/_next/static/chunks`;
let css;
try {
  css = readdirSync(CHUNKS)
    .filter((name) => name.endsWith('.css'))
    .map((name) => readFileSync(`${CHUNKS}/${name}`, 'utf8'))
    .join('\n');
} catch {
  console.error('No built CSS in out/: run `npm run build` first.');
  process.exit(2);
}
if (!/visibility:\s*hidden\s*!important/.test(css)) {
  console.error("The built CSS has no print hide rule; this check doesn't apply as written.");
  process.exit(2);
}

const CODE = 'TEST-ABCD-EFGH-JKLM-NPQR-STUV-WXYZ';
const C = print.RECOVERY_PRINT_CLASS;
const OLD_CSS = print.RECOVERY_PRINT_CSS.replace(`  .${C}, .${C} * { visibility: visible !important; }\n`, '');
if (OLD_CSS === print.RECOVERY_PRINT_CSS) throw new Error('Could not rebuild 1.0.0’s sheet CSS for the control run.');
const BEHIND = 'SETTINGS-DIALOG-BEHIND';

const squash = (text) => text.replace(/\s+/g, '');

async function sheetPage(browser, m, sheetCss) {
  const page = await browser.newPage();
  await page.setContent(
    `<!doctype html><html><head><style>${css}</style></head><body><div id="app"><div role="dialog"><p>${BEHIND}</p></div></div></body></html>`,
  );
  const lines = print.recoverySheetLines(CODE, { title: m.sheetPageTitle, what: m.sheetWhat, keep: m.sheetKeep });
  await page.addScriptTag({ content: `window.__mountRecoverySheet = ${print.mountRecoverySheet.toString()};` });
  await page.evaluate(([l, s, c]) => window.__mountRecoverySheet(document, l, s, c), [lines, sheetCss, C]);
  await page.evaluate(() => document.fonts.ready);
  return page;
}

const rows = [];
const fail = (row, why) => rows.push({ ...row, ok: false, why });
const pass = (row, why = '') => rows.push({ ...row, ok: true, why });

const chrome = await chromium.launch({ executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });
const safari = await webkit.launch();
try {
  for (const lang of ['en', 'zh-HK']) {
    const m = resolveMessages(CLOUD_MESSAGES, lang);
    const words = [m.sheetPageTitle, m.sheetWhat, CODE, m.sheetKeep];
    for (const [run, sheetCss] of [['fixed', print.RECOVERY_PRINT_CSS], ['1.0.0 control', OLD_CSS]]) {
      const expectBlank = run !== 'fixed';

      // Chromium: a real PDF, read back.
      {
        const row = { lang, run, engine: 'chromium pdf' };
        const page = await sheetPage(chrome, m, sheetCss);
        const file = `${OUT}/${lang}-${run.replace(/\W+/g, '-')}.pdf`;
        writeFileSync(file, await page.pdf({ format: 'A4', printBackground: true }));
        await page.close();
        const text = squash(execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' }));
        const pages = Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [file], { encoding: 'utf8' }))?.[1]);
        const missing = words.filter((w) => !text.includes(squash(w)));
        if (expectBlank) {
          if (text.length === 0) pass(row, `blank, ${pages} page(s), as 1.0.0`);
          else fail(row, `control was not blank: ${text.slice(0, 60)}`);
        } else if (missing.length > 0) fail(row, `missing: ${missing.map((w) => w.slice(0, 24)).join(' | ')}`);
        else if (text.includes(BEHIND)) fail(row, 'the page behind printed too');
        else if (pages !== 1) fail(row, `${pages} pages`);
        else pass(row, `1 page, all ${words.length} lines, ${file}`);
      }

      // WebKit: print media, what is shown.
      {
        const row = { lang, run, engine: 'webkit print' };
        const page = await sheetPage(safari, m, sheetCss);
        await page.emulateMedia({ media: 'print' });
        const seen = await page.evaluate(
          ([c, behind]) => {
            const shown = (el) => {
              const s = getComputedStyle(el);
              const r = el.getBoundingClientRect();
              return s.visibility === 'visible' && s.display !== 'none' && r.width > 0 && r.height > 0;
            };
            const sheet = document.querySelector(`.${c}`);
            const behindEl = [...document.querySelectorAll('p')].find((p) => p.textContent === behind);
            return {
              lines: [...sheet.children].map((el) => ({ text: el.textContent, shown: shown(el) })),
              behind: behindEl ? shown(behindEl) : false,
            };
          },
          [C, BEHIND],
        );
        if (!expectBlank) await page.screenshot({ path: `${OUT}/${lang}-webkit-print.png`, fullPage: true });
        await page.close();
        const hidden = seen.lines.filter((l) => !l.shown);
        if (expectBlank) {
          if (hidden.length === seen.lines.length) pass(row, 'every line hidden, as 1.0.0');
          else fail(row, 'control showed lines');
        } else if (hidden.length > 0) fail(row, `hidden: ${hidden.map((l) => l.text.slice(0, 24)).join(' | ')}`);
        else if (seen.behind) fail(row, 'the page behind is shown');
        else if (!words.every((w) => seen.lines.some((l) => l.text === w))) fail(row, 'a line is missing');
        else pass(row, `all ${seen.lines.length} lines shown, ${OUT}/${lang}-webkit-print.png`);
      }
    }
  }
} finally {
  await chrome.close();
  await safari.close();
}

for (const r of rows) console.log(`${r.ok ? 'ok  ' : 'FAIL'}  ${r.lang.padEnd(5)}  ${r.run.padEnd(13)}  ${r.engine.padEnd(12)}  ${r.why}`);
const failed = rows.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} failed.` : `\nAll ${rows.length} passed.`);
process.exit(failed ? 1 : 0);
