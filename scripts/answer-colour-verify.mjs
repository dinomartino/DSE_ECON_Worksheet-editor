import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

/**
 * Prove in a real browser (u-7vm4) that answers are one free list in the right panel and
 * print in the colour picked in Setup:
 *  - the panel's teacher area heads the answer "Answer": its text first (an address of text
 *    typed on the page, k-0638), then its blocks, one Add row; marking points folded under
 *    "Marking points (optional)";
 *  - Setup → Answer colour → Green turns the Teacher view's answers green, the Marking
 *    scheme view's too; the Student view still prints none.
 *
 *   node scripts/answer-colour-verify.mjs [--url=http://localhost:3000] [--out=/tmp/answer-colour-verify]
 *
 * Seeds the frozen v4 corpus (`src/test/corpus/v4-answer-blocks.json`). English at 1440
 * (mouse), then 中文 at iPhone width (390, touch). Needs a running dev server and Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const URL_BASE = opt('url', 'http://localhost:3000');
const OUT = opt('out', '/tmp/answer-colour-verify');
mkdirSync(OUT, { recursive: true });

const corpus = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

try {
  for (const [label, size, zh] of [
    ['en-mac', { width: 1440, height: 900 }, false],
    ['zh-iphone', { width: 390, height: 844 }, true],
  ]) {
    const doc = structuredClone(corpus);
    const key = `econ-worksheet:${doc.id}`;
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: 2, hasTouch: zh, isMobile: zh });
    await context.addInitScript(
      ([version, index, k, body, ui, paper]) => {
        if (!localStorage.getItem(k)) {
          localStorage.setItem('econ-worksheet-last-seen-version', version);
          localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper }));
          localStorage.setItem('econ-worksheet-index', index);
          localStorage.setItem(k, body);
        }
      },
      [APP_VERSION, JSON.stringify([{ id: doc.id, title: 'Answer colour verify', updatedAt: doc.updatedAt }]), key, JSON.stringify(doc), zh ? 'zh-HK' : 'en', zh ? 'zh' : 'en'],
    );
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(URL_BASE, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Answer colour verify/ }).first().click();
    await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
    await page.waitForTimeout(1500);
    const go = async (locator) => (zh ? locator.tap() : locator.click());
    const words = zh
      ? { teacher: '教師版', student: '學生版', key: '評卷參考', answer: '答案', points: '評分要點（可選）', setup: '設定', colour: '答案顏色', green: '綠色', stem: '政府徵收從量稅。', more: '價格由 P1 升至 P2：' }
      : { teacher: 'Teacher', student: 'Student', key: 'Marking scheme', answer: 'Answer', points: 'Marking points (optional)', setup: 'Setup', colour: 'Answer colour', green: 'Green', stem: 'The government imposes a per-unit tax.', more: 'Price rises from P1 to P2:' };
    const answerColour = () =>
      page.locator('#print-root').getByText(words.more).first().evaluate((el) => getComputedStyle(el).color);

    if (!zh) {
      await go(page.getByText(words.teacher, { exact: true }).first());
      await page.waitForTimeout(800);
      check(`${label}: answers print in the standard blue`, (await answerColour()) === 'rgb(74, 48, 194)', await answerColour());

      // The panel: open the parted question and its part (a).
      await go(page.locator('#print-root').getByText(words.stem).first());
      await page.waitForTimeout(800);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      const toggles = page.locator('button[title="Show on the page"][aria-expanded="false"]');
      if ((await page.locator('[data-panel-anchor^="teacher:"]').count()) === 0 && (await toggles.count()) > 0) {
        await go(toggles.first());
        await page.waitForTimeout(800);
      }
      const area = page.locator('[data-panel-anchor^="teacher:"]').first();
      await area.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${OUT}/${label}-panel.png` });
      const text = await area.innerText();
      check(`${label}: the panel heads the answer "${words.answer}"`, text.includes(words.answer));
      // k-0638: the answer's text is typed on the page; its row is the list's first, an address.
      const first = area.locator('[data-edit-target]').first();
      check(`${label}: the answer text is the first row`, /^(partAnswer|subPartAnswer|questionAnswer):/.test((await first.getAttribute('data-edit-target')) ?? ''));
      const fold = area.locator('[data-scheme-editor]').first();
      await fold.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${OUT}/${label}-panel-points.png` });
      check(`${label}: marking points are folded and optional`, text.includes(words.points) && (await area.locator('details[open]').count()) === 0);
    }

    // Setup → Answer colour → Green.
    await go(page.getByRole('button', { name: words.setup }).first());
    await page.waitForTimeout(800);
    const radio = page.getByRole('radio', { name: words.green });
    await radio.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/${label}-setup.png` });
    await go(radio);
    await page.waitForTimeout(400);
    check(`${label}: Green is chosen`, (await radio.getAttribute('aria-checked')) === 'true');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);

    await go(page.getByText(words.teacher, { exact: true }).first());
    await page.waitForTimeout(800);
    check(`${label}: Teacher view answers are green`, (await answerColour()) === 'rgb(46, 125, 50)', await answerColour());
    await page.locator('#print-root').getByText(words.more).first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/${label}-teacher.png` });

    await go(page.getByText(words.key, { exact: true }).first());
    await page.waitForTimeout(1500);
    check(`${label}: Marking scheme view answers are green`, (await answerColour()) === 'rgb(46, 125, 50)', await answerColour());
    await page.screenshot({ path: `${OUT}/${label}-key.png` });

    await go(page.getByText(words.student, { exact: true }).first());
    await page.waitForTimeout(800);
    check(`${label}: Student view prints no answer`, !(await page.locator('#print-root').innerText()).includes(words.more));

    const stored = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), key));
    check(`${label}: saved as answerColor 2E7D32`, stored.answerColor === '2E7D32', String(stored.answerColor));
    check(`${label}: no page errors (${errors.join(' | ')})`, errors.length === 0);
    await context.close();
  }
} finally {
  await browser.close();
}

console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
