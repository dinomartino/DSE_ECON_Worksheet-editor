import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

/**
 * Prove in a real browser (u-mezw) that answer editing shows what prints: an answer or a
 * marking point with no words takes no room and shows no 「加入英文」/"Add English" on the
 * Teacher and Marking scheme pages, so the page and the Preview are the same height; and
 * that such a line still comes back to type in, from its panel row and from Enter.
 *
 *   node scripts/answer-empty-lines-verify.mjs [--url=http://localhost:3000] [--out=/tmp/answer-empty-lines-verify] [--shots-only]
 *
 * Seeds the frozen v4 corpus (`src/test/corpus/v4-answer-blocks.json`) plus two parts: (d)
 * with no answer, (e) with a scheme holding an empty heading, a point with words, an empty
 * point and a point in Chinese only. English and 中文 papers at 1440. `--shots-only` takes
 * the screenshots without the checks (for a build from before the change). Needs a running
 * dev server and Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const URL_BASE = opt('url', 'http://localhost:3000');
const OUT = opt('out', '/tmp/answer-empty-lines-verify');
const SHOTS_ONLY = args.includes('--shots-only');
mkdirSync(OUT, { recursive: true });

const corpus = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const bi = (en, zh) => ({ en: en ? [{ text: en }] : [], zh: zh ? [{ text: zh }] : [] });

let failures = 0;
const check = (name, ok, detail = '') => {
  if (SHOTS_ONLY) return;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

try {
  for (const [label, paper] of [
    ['en', 'en'],
    ['zh', 'zh'],
  ]) {
    const doc = structuredClone(corpus);
    const question = doc.questions.find((q) => q.id === 'ab014');
    question.parts.push(
      { id: 'blank', blocks: [{ kind: 'paragraph', id: 'bq', text: bi('Explain the change.', '解釋變化。') }], marks: 2 },
      {
        id: 'schemed',
        blocks: [{ kind: 'paragraph', id: 'sq', text: bi('Explain why the price rises.', '解釋價格上升的原因。') }],
        marks: 3,
        answer: bi('Demand rises.', '需求上升。'),
        scheme: {
          routes: [
            {
              id: 'r',
              groups: [
                {
                  id: 'g',
                  heading: bi('', ''),
                  points: [
                    { id: 'p1', text: bi('Price rises.', '價格上升。'), marks: 1 },
                    { id: 'p2', text: bi('', ''), marks: 1 },
                    { id: 'p3', text: paper === 'en' ? bi('', '數量上升。') : bi('Quantity rises.', ''), marks: 1 },
                  ],
                },
              ],
            },
          ],
        },
      },
    );
    const key = `econ-worksheet:${doc.id}`;
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    await context.addInitScript(
      ([version, index, k, body, ui, lang]) => {
        if (!localStorage.getItem(k)) {
          localStorage.setItem('econ-worksheet-last-seen-version', version);
          localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: lang }));
          localStorage.setItem('econ-worksheet-index', index);
          localStorage.setItem(k, body);
        }
      },
      [APP_VERSION, JSON.stringify([{ id: doc.id, title: 'Empty lines verify', updatedAt: doc.updatedAt }]), key, JSON.stringify(doc), 'en', paper],
    );
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(URL_BASE, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Empty lines verify/ }).first().click();
    await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
    await page.waitForTimeout(1500);
    const stored = async () => JSON.parse(await page.evaluate((k) => localStorage.getItem(k), key));
    const part = (worksheet, id) => worksheet.questions.find((q) => q.id === 'ab014').parts.find((p) => p.id === id);
    const prompts = /Add English|Add 中文|Click to add|加入英文|加入中文/;

    /** The question's height on the page (every sheet it spans) and the page's own text. */
    const measure = () =>
      page.evaluate(() => {
        const boxes = [...document.querySelectorAll('#print-root [data-question-id="ab014"]')];
        const text = document.querySelector('#print-root')?.innerText ?? '';
        const lines = [...document.querySelectorAll('#print-root p')].reduce((sum, p) => sum + p.getBoundingClientRect().height, 0);
        return { question: boxes.reduce((sum, el) => sum + el.getBoundingClientRect().height, 0), lines, text };
      });
    const mode = (name) => page.getByRole('radio', { name, exact: true }).or(page.getByRole('button', { name, exact: true })).first().click();
    /** The part (d)–(e) region, for the before/after picture. */
    const shoot = async (file) => {
      const anchor = page.locator('#print-root').getByText(paper === 'en' ? 'Explain the change.' : '解釋變化。').first();
      await anchor.scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      const box = await anchor.boundingBox();
      if (!box) return page.screenshot({ path: file });
      const sheet = await page.locator('#print-root .paper').first().boundingBox();
      await page.screenshot({
        path: file,
        clip: { x: sheet?.x ?? 0, y: Math.max(0, box.y - 40), width: sheet?.width ?? 900, height: 330 },
      });
    };

    // 1. The Teacher page against its Preview.
    await page.getByText('Teacher', { exact: true }).first().click();
    await page.waitForTimeout(1200);
    const edit = await measure();
    await shoot(`${OUT}/${label}-teacher-edit.png`);
    await mode('Preview');
    await page.waitForTimeout(1200);
    const preview = await measure();
    await shoot(`${OUT}/${label}-teacher-preview.png`);
    await mode('Edit');
    await page.waitForTimeout(800);
    check(`${label}: Teacher page and Preview give the question the same height`, Math.abs(edit.question - preview.question) < 1, `${edit.question} vs ${preview.question}`);
    check(`${label}: Teacher page and Preview give the lines the same height`, Math.abs(edit.lines - preview.lines) < 1, `${edit.lines} vs ${preview.lines}`);
    check(`${label}: no "Add English"/「加入英文」 on the Teacher page's answers`, !prompts.test(edit.text.slice(edit.text.indexOf(paper === 'en' ? 'Explain the change.' : '解釋變化。'))), '');

    // 2. The Marking scheme page against its Preview.
    await page.getByText('Marking scheme', { exact: true }).first().click();
    await page.waitForTimeout(1500);
    const keyEdit = await measure();
    await mode('Preview');
    await page.waitForTimeout(1200);
    const keyPreview = await measure();
    await mode('Edit');
    await page.waitForTimeout(800);
    check(`${label}: Marking scheme page and Preview give the lines the same height`, Math.abs(keyEdit.lines - keyPreview.lines) < 1, `${keyEdit.lines} vs ${keyPreview.lines}`);
    check(`${label}: no prompt on the Marking scheme page`, !prompts.test(keyEdit.text));
    await page.getByText('Teacher', { exact: true }).first().click();
    await page.waitForTimeout(1200);

    if (SHOTS_ONLY) {
      await context.close();
      continue;
    }

    // 3. The empty answer's panel row draws its line and opens it to type in.
    await page.locator('#print-root').getByText(paper === 'en' ? 'Explain the change.' : '解釋變化。').first().click();
    await page.waitForTimeout(800);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    // Part (d) opens in the panel with the click above; its answer's own row is the ¶ one
    // (the part's header row carries the same key and title).
    const show = () => page.locator('[data-edit-target="partAnswer:blank"] > button[title="Show on the page"]').filter({ hasText: '¶' }).first();
    const row = show();
    check(`${label}: the empty answer has a panel row`, (await row.count()) > 0);
    if ((await row.count()) > 0) {
      await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await row.click();
      await page.waitForTimeout(1200);
      const line = page.locator('#print-root [data-page-target="partAnswer:blank"]');
      check(`${label}: the row draws the answer's line`, (await line.count()) > 0);
      await page.screenshot({ path: `${OUT}/${label}-row-opens-line.png` });
      await page.keyboard.type(paper === 'en' ? 'Supply falls.' : '供應下降。');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(2000);
      const typed = part(await stored(), 'blank').answer;
      check(`${label}: typing there saves the answer`, JSON.stringify(typed ?? {}).includes(paper === 'en' ? 'Supply falls' : '供應下降'), JSON.stringify(typed));
    }

    // 4. Enter after a point draws the new point's line, with the caret in it.
    const point = page.locator('#print-root').getByText(paper === 'en' ? 'Price rises.' : '價格上升。', { exact: true }).first();
    await point.click();
    await page.waitForTimeout(500);
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    await page.keyboard.type(paper === 'en' ? 'Output falls.' : '產量下降。');
    await page.screenshot({ path: `${OUT}/${label}-enter-new-point.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(2000);
    const points = part(await stored(), 'schemed').scheme.routes[0].groups[0].points;
    check(
      `${label}: Enter makes a point typed in on the page`,
      points.length === 4 && JSON.stringify(points[1].text).includes(paper === 'en' ? 'Output falls' : '產量下降'),
      JSON.stringify(points.map((p) => p.text)),
    );

    check(`${label}: no page errors (${errors.join(' | ')})`, errors.length === 0);
    await context.close();
  }
} finally {
  await browser.close();
}

if (!SHOTS_ONLY) console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
