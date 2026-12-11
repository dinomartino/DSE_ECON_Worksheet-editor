import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

/**
 * u-wcy1: one PDF holding Paper 1 and Paper 2 is offered as two papers on the import's
 * link screen. Drives the real dialog: the link screen (split, kept whole, split again),
 * the review of each paper, Save as with both papers, and the set they are saved into.
 *
 *   node scripts/bundle-import-verify.mjs --pdf="/tmp/x/Mock P1 and P2.pdf" [--answers=<pdf>] \
 *     [--out=/tmp/bundle-shots] [--zh] [--url=http://localhost:3657]
 *
 * The PDFs are any two-paper file; `src/import/fixtures/twoPapers.ts` makes invented ones.
 * Screenshots the link screen at 1440, 820 (touch) and 390 (touch) wide; exits 1 on a failed check.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const PDF = opt('pdf');
const ANSWERS = opt('answers');
const OUT = opt('out', '/tmp/bundle-shots');
const ZH = args.includes('--zh');
const URL_BASE = opt('url', 'http://localhost:3657');
if (!PDF) {
  console.error('--pdf=<two-paper pdf> is required');
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });

const W = ZH
  ? { importBtn: /匯入/, split: '會分開匯入為兩份試卷', whole: '現保留為一份試卷', keep: '保留為一份試卷', again: '分開匯入為兩份試卷', review: /檢查/, next: /下一份|下一步/, saveAs: '儲存為…', save: /^儲存 2 份試卷/ }
  : { importBtn: /^Import from Word, PDF or picture/, split: 'so it comes in as two papers', whole: 'Kept as one paper', keep: 'Keep as one paper', again: 'Import as two papers', review: /^Review/, next: /^Next/, saveAs: 'Save as…', save: /^Save 2 papers/ };

let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failed++;
};

const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const [width, touch] of [
    [1440, false],
    [820, true],
    [390, true],
  ]) {
    const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 1000 }, deviceScaleFactor: 2, hasTouch: touch, isMobile: width < 500 });
    await context.addInitScript((zh) => {
      window.localStorage.setItem('econ-worksheet-last-seen-version', '999.0.0');
      if (zh) window.localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'zh-HK', paper: 'en' }));
    }, ZH);
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log('PAGE ERR:', e.message));
    await page.goto(URL_BASE, { waitUntil: 'networkidle' });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: W.importBtn }).first().click()]);
    await chooser.setFiles(ANSWERS ? [PDF, ANSWERS] : [PDF]);
    const dialog = page.getByRole('dialog');
    await dialog.locator('[data-bundle]').waitFor({ timeout: 60_000 });
    await page.waitForTimeout(500);
    const tag = `${width}${ZH ? '-zh' : ''}`;
    check((await dialog.locator('[data-bundle]').innerText()).includes(W.split), `${tag}: the file says it comes in as two papers`);
    check((await dialog.locator('[data-paper]').count()) === 2, `${tag}: two papers to link answers to`);
    // Nothing wider than the window.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 0, `${tag}: no sideways scroll (${overflow}px)`);
    await page.screenshot({ path: `${OUT}/link-${tag}.png` });
    await dialog.locator('[data-paper]').last().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/link-papers-${tag}.png` });

    await dialog.getByRole('button', { name: W.keep, exact: true }).click();
    await page.waitForTimeout(300);
    check((await dialog.locator('[data-bundle]').innerText()).includes(W.whole), `${tag}: kept as one paper`);
    check((await dialog.locator('[data-paper]').count()) === 1, `${tag}: one paper when kept whole`);
    if (width === 1440) await page.screenshot({ path: `${OUT}/link-whole-${tag}.png` });
    await dialog.getByRole('button', { name: W.again, exact: true }).click();
    await page.waitForTimeout(300);
    check((await dialog.locator('[data-paper]').count()) === 2, `${tag}: two papers again`);

    if (width === 1440) {
      // Review each paper, then Save as both: a Paper 1 and a Paper 2, saved into one set.
      await dialog.getByRole('button', { name: W.review }).click();
      await page.waitForTimeout(1200);
      const desc = await page.locator('[role="dialog"] p, [role="dialog"] [id]').allInnerTexts();
      check(desc.some((t) => /Paper 1/.test(t) && /1/.test(t)), `${tag}: reviewing Paper 1 of the file`);
      await page.screenshot({ path: `${OUT}/review-p1-${tag}.png` });
      await dialog.getByRole('button', { name: W.next }).last().click();
      await page.waitForTimeout(1200);
      await page.screenshot({ path: `${OUT}/review-p2-${tag}.png` });
      await dialog.getByRole('button', { name: W.saveAs, exact: true }).click();
      await page.waitForTimeout(800);
      // A short invented Paper 1 is suggested as a classroom worksheet (20 MC or more makes a
      // Paper 1): pick Paper 1, as a teacher would.
      await dialog.locator('select').first().selectOption('paper1');
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${OUT}/save-as-${tag}.png` });
      await dialog.getByRole('button', { name: W.save }).last().click();
      await page.waitForTimeout(2500);
      const sets = await page.evaluate(() =>
        Object.keys(localStorage)
          .filter((k) => k.startsWith('econ-worksheet:'))
          .map((k) => JSON.parse(localStorage.getItem(k)))
          .map((w) => ({ name: w.name, set: w.paperSet?.id ?? null, setName: w.paperSet?.name ?? null, questions: w.questions?.length })),
      );
      console.log(JSON.stringify(sets));
      check(sets.length === 2 && sets[0].set && sets[0].set === sets[1].set, `${tag}: both papers saved, in one set`);
    }
    await context.close();
  }
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
