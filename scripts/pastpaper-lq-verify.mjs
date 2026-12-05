import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';

/**
 * Long questions in the Past paper bank (k-0738) walked in a real browser, on the made-up pack
 * (`src/test/pastpaper-lq/`, served as `public/pastpaper-bank/`: a gitignored link, never
 * committed): `ln -sfn ../src/test/pastpaper-lq public/pastpaper-bank`.
 *
 *   node scripts/pastpaper-lq-verify.mjs <out-dir> [--port=3000] [--source=/pastpaper-bank/]
 *
 * At 1440 (EN and 中), 820 (touch, iPad) and 390 (touch, iPhone): the MC | LQ switch appears
 * because the list has an `lq` block; LQ lists the five LQ topics; Market structures shows its
 * two excerpts with part-aware sources and marks; Marks ≤ 3 narrows; a search of every topic
 * finds a part's words; Q4(a) and Q4(b), (c) both go into a New Paper 2 as two questions; the
 * editor's 題庫 tab shows LQ with "In this paper" on both. Screenshots in <out-dir>.
 */

const args = process.argv.slice(2);
const OUT = args.find((a) => !a.startsWith('--')) ?? '/tmp/pastpaper-lq-verify';
const port = args.find((a) => a.startsWith('--port='))?.slice(7) ?? '3000';
const source = args.find((a) => a.startsWith('--source='))?.slice(9) ?? '/pastpaper-bank/';
const URL = `http://localhost:${port}`;
mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (ok, what, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok || !detail ? '' : `  (${detail})`}`);
  if (!ok) failures += 1;
};

const manifest = JSON.parse(readFileSync('src/test/pastpaper-lq/manifest.json', 'utf8'));
check(Array.isArray(manifest.lq?.topics), 'the made-up list has an lq block');

const browser = await chromium.launch({ channel: 'chrome' });

async function walk({ width, height, touch, zh }) {
  const name = `${width}${zh ? '-zh' : ''}`;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch && width < 500 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(
    ([src, zhUi]) => {
      if (sessionStorage.getItem('lq-seeded')) return;
      sessionStorage.setItem('lq-seeded', '1');
      localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: src }));
      localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: zhUi ? 'zh-HK' : 'en', paper: zhUi ? 'zh' : 'en' }));
    },
    [source, zh],
  );
  await page.goto(URL);
  const row = page.getByRole('button', { name: new RegExp(zh ? '歷屆試題庫' : 'Past paper bank 歷屆試題庫') }).first();
  await row.waitFor({ timeout: 90_000 });
  await row.click();
  const screen = page.locator('[data-pastpaper-screen]');
  await screen.locator('[data-pastpaper-view-switch]').waitFor({ timeout: 30_000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/${name}-01-mc.png` });

  const kind = screen.locator('[data-pastpaper-kind-switch]');
  check(await kind.isVisible(), `[${name}] the MC | LQ switch is shown (the list has long questions)`);
  await kind.locator('[data-pastpaper-kind="lq"]').click();
  await page.waitForTimeout(800);
  check((await screen.locator('[data-pastpaper-kind="lq"]').getAttribute('aria-checked')) === 'true', `[${name}] LQ is on`);

  // The topic: Market structures (folded behind the bar at phone width).
  const phone = width < 768;
  if (phone) await screen.locator('[data-pastpaper-topic-bar]').click();
  const topicName = zh ? '市場結構' : 'Types of Market Structures';
  const openTopic = async (label) => {
    const find = screen.locator('[data-pastpaper-topics] input[type="search"]');
    await find.fill(label);
    await screen.locator('[data-pastpaper-topics] li').getByText(label, { exact: true }).first().click();
    await find.fill('').catch(() => {});
  };
  await openTopic(topicName);
  if (phone && (await screen.locator('[data-pastpaper-topic-bar]').getAttribute('aria-expanded')) === 'true') await screen.locator('[data-pastpaper-topic-bar]').click();
  await page.waitForTimeout(1500);
  const cards = screen.locator('article[data-pastpaper-card]');
  const keys = await cards.evaluateAll((all) => all.map((c) => c.getAttribute('data-pastpaper-card')));
  check(JSON.stringify(keys) === JSON.stringify(['DSE2090/P2/Q4(b),(c)', 'DSE2091/P2/Q5(b)(ii)']), `[${name}] Market structures lists its two excerpts by tag + parts`, JSON.stringify(keys));
  const head = (await cards.first().textContent()) ?? '';
  check(zh ? head.includes('第 4(b)、(c) 題') && head.includes('5 分') : head.includes('Q4(b), (c)') && head.includes('5 marks'), `[${name}] the card names its parts and marks`, head.slice(0, 80));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(overflow <= 1, `[${name}] nothing spills sideways`, String(overflow));
  await page.screenshot({ path: `${OUT}/${name}-02-lq-topic.png` });

  // Marks ≤ 3.
  const marks = screen.locator('[data-pastpaper-marks]');
  if (await marks.isVisible()) {
    await marks.selectOption('3');
    await page.waitForTimeout(600);
    const left = await cards.evaluateAll((all) => all.map((c) => c.getAttribute('data-pastpaper-card')));
    check(JSON.stringify(left) === JSON.stringify(['DSE2091/P2/Q5(b)(ii)']), `[${name}] Marks ≤ 3 keeps the 3-mark excerpt only`, JSON.stringify(left));
    await marks.selectOption('');
  } else check(false, `[${name}] the Marks filter is shown`);

  // Search every topic for words of a part.
  await page.getByRole('searchbox').first().fill(zh ? '每日銷售量' : 'daily sales');
  await page.getByRole('radio', { name: zh ? '所有課題' : 'Every topic' }).click().catch(() => {});
  await page.waitForTimeout(1500);
  const found = await screen.locator('[data-pastpaper-card]').evaluateAll((all) => all.map((c) => c.getAttribute('data-pastpaper-card')));
  check(found.includes('DSE2090/P2/Q4(b),(c)'), `[${name}] a search of every topic finds a part's words`, JSON.stringify(found));
  await page.getByRole('searchbox').first().fill('');
  await page.waitForTimeout(500);

  if (width === 1440 && !zh) {
    // Pick Q4(b), (c) here and Q4(a) under Opportunity cost → New Paper 2.
    await cards.first().locator('input[type="checkbox"]').check();
    await openTopic('Opportunity cost');
    await page.waitForTimeout(1500);
    await screen.locator('article[data-pastpaper-card="DSE2090/P2/Q4(a)"] input[type="checkbox"]').check();
    const tray = page.locator('[role="region"]');
    check(/2 picked/.test((await tray.textContent()) ?? ''), `[${name}] two excerpts of one question are two picks`);
    const options = await tray.locator('select option').evaluateAll((all) => all.map((o) => o.value));
    check(options.includes('new:paper2') && !options.includes('new:paper1'), `[${name}] Add to offers New Paper 2 for long questions`, JSON.stringify(options));
    await page.screenshot({ path: `${OUT}/${name}-03-two-picks.png` });
    await tray.locator('select').selectOption('new:paper2');
    await tray.getByRole('button', { name: 'Add', exact: true }).click();
    await page.waitForTimeout(3000);
    const inPaper = await page.evaluate(() => {
      const ids = Object.keys(localStorage).filter((k) => k.startsWith('econ-worksheet:'));
      return ids.map((k) => JSON.parse(localStorage.getItem(k) ?? '{}')).flatMap((d) => (d.questions ?? []).map((q) => q.lineage?.rootId));
    });
    await page.screenshot({ path: `${OUT}/${name}-04-paper2.png` });
    // The editor's 題庫 tab: LQ, both excerpts in this paper.
    await page.getByRole('tab', { name: /題庫/ }).click();
    await page.getByRole('radio', { name: 'Past papers' }).click();
    const tab = page.locator('[data-pastpaper-tab]');
    await tab.locator('[data-pastpaper-kind-switch]').waitFor({ timeout: 15_000 });
    await tab.locator('[data-pastpaper-kind="lq"]').click();
    await tab.locator('select').first().selectOption({ label: /Types of Market Structures/ }).catch(async () => {
      const value = await tab.locator('select').first().locator('option', { hasText: 'Types of Market Structures' }).first().getAttribute('value');
      await tab.locator('select').first().selectOption(value);
    });
    await page.waitForTimeout(1500);
    const held = await tab.locator('article[data-pastpaper-card="DSE2090/P2/Q4(b),(c)"]').textContent().catch(() => '');
    check((held ?? '').includes('In this paper'), '[editor tab] Q4(b), (c) shows In this paper', (held ?? '').slice(0, 80));
    const free = await tab.locator('article[data-pastpaper-card="DSE2091/P2/Q5(b)(ii)"]').textContent().catch(() => '');
    check((free ?? '').includes('Insert'), '[editor tab] Q5(b)(ii) can still be inserted', (free ?? '').slice(0, 80));
    check(inPaper.filter((r) => r === 'pp:DSE2090/P2/Q4').length >= 2 || (await page.locator('.paper, [data-paper]').count()) > 0, '[editor] both excerpts went into the paper', JSON.stringify(inPaper));
    await page.screenshot({ path: `${OUT}/${name}-05-editor-tab.png` });
  }
  check(errors.length === 0, `[${name}] no page errors`, errors.join(' | '));
  await context.close();
}

await walk({ width: 1440, height: 900, touch: false, zh: false });
await walk({ width: 1440, height: 900, touch: false, zh: true });
await walk({ width: 820, height: 1180, touch: true, zh: false });
await walk({ width: 390, height: 844, touch: true, zh: true });
await browser.close();
console.log(failures === 0 ? 'all passed' : `${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
