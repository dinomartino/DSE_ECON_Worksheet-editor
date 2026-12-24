import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

/**
 * By year → LQ in the Past paper bank (k-0830): whole data-response questions, taken whole or by
 * part. In a real browser on the made-up pack, served as `public/pastpaper-bank/` (gitignored):
 *   ln -sfn ../src/test/pastpaper-lq public/pastpaper-bank
 *   node scripts/pastpaper-whole-verify.mjs <out-dir> [--port=3000] [--only=1440|1366-zh|1024-zh]
 *
 * The switch in By year; the year list holding every year with a long question (u-lqct), as the
 * bank's list has them; the card's Sources, marks and
 * scheme; ticking parts; Add to a New Paper 2 with every Source; the 題庫 tab's part ticks and
 * "parts in this paper"; By topic as it was. Desktop sizes only (AGENTS.md § Devices).
 */
const args = process.argv.slice(2);
const OUT = args.find((a) => !a.startsWith('--')) ?? '/tmp/pastpaper-whole-verify';
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const URL = `http://localhost:${opt('port', '3000')}`;
const only = opt('only', '');
mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (ok, what, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok || !detail ? '' : `  (${detail})`}`);
  if (!ok) failures += 1;
};
const browser = await chromium.launch({ channel: 'chrome' });
const TAG = 'DSE2091/P2/Q12';
// Every year with a long question, from the bank's own list (excerpts and whole questions): HKDSE, HKCEE, HKALE, newest first.
const { lq } = await (await fetch(`${URL}/pastpaper-bank/manifest.json`)).json();
const EXAMS = ['DSE', 'CE', 'AL'];
const rank = (year) => EXAMS.indexOf(/^[A-Z]+/.exec(year)[0]) * 10_000 - Number(/\d+$/.exec(year)[0]);
const LQ_YEARS = [...new Set([...lq.search.questions, ...lq.whole.questions].map((q) => q.source.split('/')[0]))].sort((a, b) => rank(a) - rank(b));

async function walk({ width, height, zh }) {
  const name = `${width}${zh ? '-zh' : ''}`;
  if (only && only !== name) return;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((zhUi) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: '/pastpaper-bank/' }));
    localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: zhUi ? 'zh-HK' : 'en', paper: zhUi ? 'zh' : 'en' }));
  }, zh);
  await page.goto(URL);
  await page.getByRole('button', { name: zh ? /歷屆試題庫/ : /Past paper bank 歷屆試題庫/ }).first().click({ timeout: 90_000 });
  const screen = page.locator('[data-pastpaper-screen]');
  await screen.locator('[data-pastpaper-view="year"]').click({ timeout: 30_000 });
  const years = screen.locator('[data-pastpaper-years]');
  await years.waitFor();
  const kind = screen.locator('[data-pastpaper-kind-switch]');
  check(await kind.isVisible(), `[${name}] By year shows the MC | LQ switch`);
  const mcYears = await years.locator('[data-pastpaper-year]').count();
  await kind.locator('[data-pastpaper-kind="lq"]').click();
  const card = screen.locator(`article[data-pastpaper-card="${TAG}"]:not([data-pastpaper-index-card])`);
  // The year's other long questions stand above the DRQ, and a paper is drawn only near the screen: go to it.
  // (At once: its placeholder becomes the card as it is reached.)
  await screen.locator(`[data-pastpaper-card="${TAG}"]`).first().evaluate((el) => el.scrollIntoView(), undefined, { timeout: 30_000 });
  await card.waitFor({ timeout: 30_000 });
  await card.evaluate((el) => el.scrollIntoView());
  await page.waitForTimeout(700);
  const listed = await years.locator('[data-pastpaper-year]').evaluateAll((all) => all.map((el) => el.getAttribute('data-pastpaper-year')));
  check(mcYears > 1 && listed.join() === LQ_YEARS.join(), `[${name}] LQ by year lists every year with a long question (${LQ_YEARS.length})`, `${listed.join()}, the bank has ${LQ_YEARS.join()}`);
  check(await screen.locator('[data-pastpaper-whole-note]').isVisible(), `[${name}] a line says where the other long questions are`);
  const bar = await card.locator('[data-pastpaper-card-bar]').innerText();
  check(bar.includes(zh ? 'DRQ · 資料 A 至 C' : 'DRQ · Sources A to C') && bar.includes(zh ? '18 分' : '18 marks'), `[${name}] the card says DRQ, its Sources and its marks`, bar);
  const paper = () => card.locator('[data-pastpaper-sheet] > div > div').evaluate((el) => el.shadowRoot?.textContent ?? '');
  check((await paper()).includes(zh ? '資料A：碼頭鎮的遊客人數' : 'Source A: Visitors to Pier Town') && (await paper()).includes(zh ? '討論該鎮應否開設夜市' : 'discuss whether the town should open'), `[${name}] the Sources and the last part are drawn`);
  const spill = await card.locator('[data-pastpaper-sheet] > div > div').evaluate((el) => {
    const sheet = el.shadowRoot.querySelector('.sheet');
    return sheet.scrollWidth - sheet.clientWidth;
  });
  check(spill <= 1, `[${name}] no Source spills out of the paper`, String(spill));
  await page.screenshot({ path: `${OUT}/${name}-01-year.png` });
  await card.locator('[data-pastpaper-scheme-button]').click();
  await page.waitForTimeout(500);
  check((await paper()).includes(zh ? '更多賣家競爭' : 'More sellers compete'), `[${name}] the marking scheme opens under each part`);
  await page.screenshot({ path: `${OUT}/${name}-02-scheme.png` });
  await card.locator('[data-pastpaper-scheme-button]').click();

  // Parts: one tick picks it alone; the card's own box is the whole question.
  const box = card.locator('input[type="checkbox"]').first();
  const chip = (letter) => card.locator(`[data-pastpaper-part="${letter}"]`);
  const pressed = async () => (await card.locator('[data-pastpaper-part][aria-pressed="true"]').evaluateAll((all) => all.map((el) => el.dataset.pastpaperPart))).join('');
  check((await pressed()) === '', `[${name}] nothing ticked at first`);
  await box.check();
  check((await pressed()) === 'abc', `[${name}] the card's box takes every part`, await pressed());
  await chip('b').click();
  check((await pressed()) === 'ac' && (await box.isChecked()), `[${name}] unticking (b) leaves (a) and (c)`, await pressed());
  check((await card.locator('[data-pastpaper-part-chips]').innerText()).includes(zh ? '3 個分題中的 2 個' : '2 of 3 parts'), `[${name}] it says 2 of 3 parts`);
  await page.screenshot({ path: `${OUT}/${name}-03-parts.png` });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(overflow <= 1, `[${name}] nothing spills sideways`, String(overflow));

  // Into a New Paper 2.
  const tray = page.locator('[role="region"]');
  await tray.locator('select').last().selectOption('new:paper2');
  await tray.getByRole('button', { name: zh ? '加入' : 'Add', exact: true }).click();
  await page.locator('[data-page-index]').first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(2500);
  const saved = await page.evaluate(() =>
    Object.keys(localStorage).filter((k) => k.startsWith('econ-worksheet:')).map((k) => JSON.parse(localStorage.getItem(k) ?? '{}')).flatMap((d) => d.questions ?? []));
  const q = saved.find((x) => x.lineage?.rootId === `pp:${TAG}`);
  check(q?.parts.map((p) => p.rootId.at(-1)).join('') === 'ac', `[${name}] the paper holds (a) and (c)`, JSON.stringify(q?.parts?.map((p) => p.rootId)));
  check(q?.blocks.filter((b) => b.kind === 'source').length === 3, `[${name}] with all three Sources`);
  await page.screenshot({ path: `${OUT}/${name}-04-paper.png` });

  // The editor's 題庫 tab.
  await page.getByRole('tab', { name: /題庫/ }).click();
  await page.getByRole('radio', { name: zh ? '歷屆試題' : 'Past papers' }).click();
  const tab = page.locator('[data-pastpaper-tab]');
  const mine = tab.locator(`[data-pastpaper-card="${TAG}"]:not([data-pastpaper-index-card])`);
  await mine.waitFor({ timeout: 20_000 });
  check((await mine.locator('[data-drq-parts-held]').innerText()).includes(zh ? '3 個分題中的 2 個' : '2 of 3 parts in this paper'), `[${name}] the tab says how much is in this paper`, await mine.innerText());
  // Two actions side by side (k-1078, u-055m): the whole DRQ, or the parts ticked; one here already can't be.
  check((await mine.locator('[data-drq-insert-whole]').innerText()) === (zh ? '插入整條 DRQ' : 'Insert whole DRQ') && !(await mine.locator('[data-drq-insert-parts]').count()), `[${name}] the whole is offered, and no part is ticked at first`);
  check((await mine.locator('[data-pastpaper-part]:disabled').count()) === 2, `[${name}] (a) and (c) are here, so they can't be ticked`);
  await mine.locator('[data-pastpaper-part="b"]').click();
  check((await mine.locator('[data-drq-parts-with]').getAttribute('data-drq-parts-with')) === 'C', `[${name}] (b) comes with Source C alone`);
  await page.screenshot({ path: `${OUT}/${name}-05-tab.png` });
  await mine.getByRole('button', { name: zh ? '插入(b)' : 'Insert (b)', exact: true }).dblclick();
  await page.waitForTimeout(1500);
  const alone = await page.evaluate(() =>
    Object.keys(localStorage).filter((k) => k.startsWith('econ-worksheet:')).map((k) => JSON.parse(localStorage.getItem(k) ?? '{}')).flatMap((d) => d.questions ?? []).filter((x) => x.parts?.length === 1));
  check(alone.length === 1 && alone[0].blocks.filter((b) => b.kind === 'source').map((b) => b.label.en[0].text.slice(0, 8)).join() === 'Source C', `[${name}] (b) went in once, its Source still called C`);
  check((await mine.locator('[data-pastpaper-card-bar]').innerText()).includes(zh ? '已在此試卷' : 'In this paper'), `[${name}] (b) goes in alone and reads In this paper`);
  await tab.locator('[data-pastpaper-view="topic"]').click();
  await page.waitForTimeout(600);
  check((await tab.locator('[data-pastpaper-card]').count()) > 0 && !(await tab.locator('[data-pastpaper-part-chips]').count()), `[${name}] By topic shows excerpts, with no part ticks`);
  check(errors.length === 0, `[${name}] no page errors`, errors.join(' | '));
  await context.close();
}

await Promise.all([walk({ width: 1440, height: 900, zh: false }), walk({ width: 1366, height: 768, zh: true }), walk({ width: 1024, height: 700, zh: true })]);
await browser.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
