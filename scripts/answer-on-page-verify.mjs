import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

/**
 * Prove in a real browser (k-0638) that an answer is edited on the page exactly as the
 * question's content is, in the Teacher and the Marking scheme views alike:
 *  - the Marking scheme view gives the answer text the page's format bar, and Bold sticks;
 *  - an answer table's cell gets the format bar and the table tools, an answer diagram the
 *    figure tools; the table's words and rules print in the answer colour;
 *  - an empty answer draws no line on the Teacher page (as it prints, u-mezw); its panel
 *    row draws the line and opens it, and typing there saves;
 *  - in the Student view, the panel's answer row turns the page to Teacher and shows it.
 *
 *   node scripts/answer-on-page-verify.mjs [--url=http://localhost:3000] [--out=/tmp/answer-on-page-verify]
 *
 * Seeds the frozen v4 corpus (`src/test/corpus/v4-answer-blocks.json`) plus one unanswered
 * part. English at 1440, then 中文 at 1280 (the editor is desktop only). Needs a running dev
 * server and Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const URL_BASE = opt('url', 'http://localhost:3000');
const OUT = opt('out', '/tmp/answer-on-page-verify');
mkdirSync(OUT, { recursive: true });

const corpus = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const BLUE = 'rgb(74, 48, 194)';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

try {
  for (const [label, size, zh] of [
    ['en-mac', { width: 1440, height: 900 }, false],
    // The editor is a desktop app: 中文 at a laptop width, still the mouse.
    ['zh-laptop', { width: 1280, height: 800 }, true],
  ]) {
    const doc = structuredClone(corpus);
    // One part with no answer yet: its line on the Teacher page is where the answer is typed.
    doc.questions.find((q) => q.id === 'ab014').parts.push({
      id: 'zz1',
      blocks: [{ kind: 'paragraph', id: 'zz2', text: { en: [{ text: 'Explain the change.' }], zh: [{ text: '解釋變化。' }] } }],
      marks: 2,
    });
    const key = `econ-worksheet:${doc.id}`;
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: 2 });
    await context.addInitScript(
      ([version, index, k, body, ui, paper]) => {
        if (!localStorage.getItem(k)) {
          localStorage.setItem('econ-worksheet-last-seen-version', version);
          localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper }));
          localStorage.setItem('econ-worksheet-index', index);
          localStorage.setItem(k, body);
        }
      },
      [APP_VERSION, JSON.stringify([{ id: doc.id, title: 'Answer on page verify', updatedAt: doc.updatedAt }]), key, JSON.stringify(doc), zh ? 'zh-HK' : 'en', zh ? 'zh' : 'en'],
    );
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(URL_BASE, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Answer on page verify/ }).first().click();
    await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
    await page.waitForTimeout(1500);
    const go = async (locator) => locator.click();
    const words = zh
      ? { teacher: '教師版', student: '學生版', key: '評卷參考', answerBar: '答案', bold: '粗體', tableTools: '表格工具', figureTools: '圖形工具', answer: '供應下降。', cell: '徵稅前' }
      : { teacher: 'Teacher', student: 'Student', key: 'Marking scheme', answerBar: 'Answer', bold: 'Bold', tableTools: 'Table tools', figureTools: 'Figure tools', answer: 'Supply falls.', cell: 'Before' };
    const stored = async () => JSON.parse(await page.evaluate((k) => localStorage.getItem(k), key));
    const part = (worksheet, id) => worksheet.questions.find((q) => q.id === 'ab014').parts.find((p) => p.id === id);
    const formatBar = () => page.locator('[role="toolbar"]').filter({ has: page.getByRole('button', { name: words.bold }) });

    // 1. The Marking scheme view: the answer text takes the format bar; Bold sticks.
    await go(page.getByText(words.key, { exact: true }).first());
    await page.waitForTimeout(1500);
    await go(page.locator('#print-root').getByText(words.answer).first());
    await page.waitForTimeout(700);
    const bar = formatBar();
    check(`${label}: the key's answer text has the format bar`, (await bar.count()) > 0 && (await bar.first().innerText()).includes(words.answerBar));
    await page.screenshot({ path: `${OUT}/${label}-key-answer-bar.png` });
    if ((await bar.count()) > 0) {
      await bar.first().getByRole('button', { name: words.bold }).click();
      // Past autosave's 1.2 s debounce.
      await page.waitForTimeout(2000);
      const runs = part(await stored(), 'ab016').answer[zh ? 'zh' : 'en'];
      check(`${label}: Bold on the answer is saved`, runs.length > 0 && runs.every((run) => run.bold === true), JSON.stringify(runs));
    }
    await page.keyboard.press('Escape');

    // 2. An answer table's cell: format bar + table tools; words and rules in the answer colour.
    const cell = page.locator('#print-root td').filter({ hasText: words.cell }).first();
    await cell.scrollIntoViewIfNeeded();
    const colours = await cell.evaluate((td) => ({ text: getComputedStyle(td).color, rule: getComputedStyle(td).borderTopColor }));
    check(`${label}: the answer table's words print in the answer colour`, colours.text === BLUE, colours.text);
    check(`${label}: the answer table's rules print in the answer colour`, colours.rule === BLUE, colours.rule);
    await go(page.locator('#print-root').getByText(words.cell, { exact: true }).first());
    await page.waitForTimeout(700);
    check(`${label}: an answer cell gets the format bar`, (await formatBar().count()) > 0);
    check(`${label}: an answer cell gets the table tools`, (await page.getByRole('toolbar', { name: words.tableTools }).count()) > 0);
    await page.screenshot({ path: `${OUT}/${label}-key-table.png` });
    await page.keyboard.press('Escape');

    // 3. An answer diagram: selected with the figure tools, as on the paper.
    const figure = page.locator('#print-root [data-figure-block="ab026"]').first();
    if ((await figure.count()) > 0) {
      await figure.scrollIntoViewIfNeeded();
      await go(figure);
      await page.waitForTimeout(700);
      check(`${label}: an answer diagram gets the figure tools`, (await page.getByRole('toolbar', { name: words.figureTools }).count()) > 0);
      await page.screenshot({ path: `${OUT}/${label}-key-figure.png` });
    } else {
      check(`${label}: an answer diagram is selectable in the key`, false, 'no [data-figure-block="ab026"]');
    }

    // 4. The Teacher page: the unanswered part prints nothing, so it draws no line (u-mezw);
    //    its panel row draws the line and opens it, and typing there saves.
    await go(page.getByText(words.teacher, { exact: true }).first());
    await page.waitForTimeout(1200);
    const line = page.locator('#print-root [data-page-target="partAnswer:zz1"]').first();
    check(`${label}: an empty answer draws no line on the Teacher page, as it prints`, (await line.count()) === 0);
    await go(page.locator('#print-root').getByText(zh ? '解釋變化。' : 'Explain the change.').first());
    await page.waitForTimeout(800);
    await page.keyboard.press('Escape');
    const emptyRow = page.locator('[data-edit-target="partAnswer:zz1"] > button').filter({ hasText: '¶' }).first();
    if ((await emptyRow.count()) > 0) {
      await emptyRow.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await go(emptyRow);
      await page.waitForTimeout(1200);
      check(`${label}: its panel row draws the line to type in`, (await line.count()) > 0);
      await page.keyboard.type(zh ? '需求上升。' : 'Demand rises.');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(2000);
      const typed = part(await stored(), 'zz1').answer;
      check(`${label}: typing on that line saves the answer`, JSON.stringify(typed ?? {}).includes(zh ? '需求上升' : 'Demand rises'), JSON.stringify(typed));
      await page.screenshot({ path: `${OUT}/${label}-teacher-typed.png` });
    } else {
      check(`${label}: the empty answer has a panel row`, false);
    }

    // 5. The Student view: the panel's answer row turns the page to Teacher.
    if (!zh) {
      await go(page.getByText(words.student, { exact: true }).first());
      await page.waitForTimeout(800);
      await go(page.locator('#print-root').getByText('The government imposes a per-unit tax.').first());
      await page.waitForTimeout(800);
      await page.keyboard.press('Escape');
      // Part (d), open in the panel since its answer was typed above.
      // The answer's own row (the part's header row carries the same key).
      const row = page.locator('[data-edit-target="partAnswer:zz1"] > button[title="Show on the page"]').filter({ hasText: 'Demand rises.' }).first();
      check(`${label}: the panel shows the answer text as a page address`, (await row.count()) > 0);
      if ((await row.count()) > 0) {
        // Centred, clear of the panel's sticky "You are editing" strip.
        await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${OUT}/${label}-panel.png` });
        await go(row);
        await page.waitForTimeout(1200);
        const shown = page.locator('#print-root [data-page-target="partAnswer:zz1"]').first();
        await page.screenshot({ path: `${OUT}/${label}-panel-shown.png` });
        const box = (await shown.count()) > 0 ? await shown.boundingBox() : null;
        const visible = box !== null && box.y >= 0 && box.y < size.height;
        check(`${label}: the row turns the page to Teacher and shows the answer`, visible, JSON.stringify(box));
      }
    }

    check(`${label}: no page errors (${errors.join(' | ')})`, errors.length === 0);
    await context.close();
  }
} finally {
  await browser.close();
}

console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
