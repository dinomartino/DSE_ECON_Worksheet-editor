import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { startMockServer } from './ai-mock-server.mjs';
import { check, configure, expect, newPage, results, startBankServer } from './studio-verify-kit.mjs';

/**
 * The Question studio's DRQ from news 時事 tab in a browser (k-1028, k-1038): a link read and one refused,
 * pasted text, a screenshot through a stand-in text reader, "What happened" and the teacher's
 * corrections, then the plan card, the DRQ card, Accept, and the same chat after a restart; at the desktop sizes in both languages. Every article is made up; the AI is
 * `ai-mock-server.mjs`; links and pictures are answered by the dev build's own stand-ins, so the
 * real reader (`src-tauri/src/news_link.rs`) is proved by its own tests and on the Mac.
 *
 *   npm run dev -- -p 3128
 *   node scripts/news-verify.mjs [--url=http://localhost:3128] [--out=/tmp/news] [--only=0…4]
 */

const opt = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3128');
const OUT = opt('out', '/tmp/news');
const ONLY = opt('only', undefined);
const MOCK_PORT = 8841 + 2 * Number(ONLY ?? 0);
const BANK_PORT = MOCK_PORT + 1;
configure({ mock: `http://localhost:${MOCK_PORT}`, bank: `http://localhost:${BANK_PORT}/` });
mkdirSync(OUT, { recursive: true });

const LINK = 'https://news.example.com/ferry';
const BODY = 'The Harbour Ferry Company said on Monday that its adult fare would rise by 20% to $6 from December. About 40,000 people take the ferry each day. The company expects to lose about 5% of its riders. ';
const LINKS = {
  [LINK]: { html: `<title>Ferry fares to rise | Made-up Daily</title><meta property="og:site_name" content="Made-up Daily"><meta property="article:published_time" content="2026-11-02"><article><h1>Ferry fares to rise</h1><p>${BODY}</p><p>Fuel and wages cost more than last year, it said. <img src="https://tracker.example.com/x.png"><b onclick="x()">Riders</b> were not asked.</p></article>` },
  'https://news.example.com/members': { fail: 'refused' },
};
const box = (y) => [[0, y], [300, y], [300, y + 20], [0, y + 20]];
const OCR = { pages: [{ width: 800, height: 400, ms: 1, lines: [{ text: '2026年11月3日', score: 0.7, box: box(0) }, { text: '渡輪公司下月加價兩成', score: 0.8, box: box(40) }] }] };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const RUNS = [
  [1440, 900, 'en', 'en'],
  [1366, 768, 'zh-HK', 'zh'],
  [1920, 1080, 'en', 'bilingual'],
  [1024, 700, 'zh-HK', 'bilingual'],
  [1024, 700, 'en', 'en'],
];

const bank = await startBankServer(BANK_PORT);
const mock = await startMockServer(MOCK_PORT);
const browser = await chromium.launch({ channel: 'chrome' });

async function run([width, height, ui, paper], index) {
  const en = ui === 'en';
  const tag = `${width}-${en ? 'en' : 'zh'}-${paper}`;
  const { context, page, leaks, errors } = await newPage(browser, { ui, paper, viewport: { width, height } });
  await context.addInitScript(([links, ocr]) => {
    window.__ECON_FAKE_LINKS__ = links;
    window.__ECON_FAKE_OCR__ = ocr;
  }, [LINKS, OCR]);
  const fetched = [];
  page.on('request', (r) => r.url().includes('example.com') && fetched.push(r.url()));
  const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
  try {
    await check(`${tag}: the tab opens, with no chat controls`, async () => {
      await page.goto(APP, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      // A dev server takes its time over the first load.
      await page.getByRole('button', { name: /擬題工作室/ }).first().click({ timeout: 60_000 });
      await page.locator('[data-studio-tab="news"]').click({ timeout: 60_000 });
      await page.locator('[data-news]').waitFor();
      expect((await page.locator('[data-new-chat]').count()) === 0, 'New chat shows here');
      expect(await page.locator('[data-news-read]').isDisabled(), 'it offers to read nothing');
      await shot('1-empty');
    });
    if (!results.at(-1).ok) return;
    await check(`${tag}: a refused link says to paste`, async () => {
      await page.locator('[data-news-link]').fill('https://news.example.com/members');
      await page.locator('[data-news-read-link]').click();
      await page.locator('[data-news-problem="refused"]').waitFor();
      expect((await page.locator('[data-news-source]').count()) === 0, 'a source was added');
    });
    await check(`${tag}: a link becomes a source, and nothing on the page loads`, async () => {
      await page.locator('[data-news-link]').fill(LINK);
      await page.locator('[data-news-link]').press('Enter');
      await page.locator('[data-news-source="S1"]').waitFor();
      expect((await page.locator('[data-news-outlet]').inputValue()) === 'Made-up Daily', 'no outlet');
      expect((await page.locator('[data-news-date]').inputValue()) === '2026-11-02', 'no date');
      expect((await page.locator('[data-news-text]').inputValue()).includes('Riders were not asked'), 'no text');
      expect((await page.locator('[data-news-link]').inputValue()) === '', 'the link box keeps the link');
      expect(fetched.length === 0, `fetched ${fetched.join(', ')}`);
    });
    if (index !== 0) {
      await check(`${tag}: a screenshot is read into words to check`, async () => {
        await page.locator('[data-news-file]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
        const s = page.locator('[data-news-source="S2"]');
        await s.waitFor();
        expect((await s.locator('[data-news-text]').inputValue()).includes('渡輪公司'), 'no words');
        expect((await s.locator('[data-news-date]').inputValue()) === '2026-11-03', 'no date');
      });
    }
    await check(`${tag}: What happened: facts with their origin; the made-up figure is stopped`, async () => {
      await page.locator('[data-news-read]').click();
      await page.locator('[data-news-fact="F1"]').waitFor();
      const states = await page.locator('[data-news-fact]').evaluateAll((all) => all.map((x) => `${x.dataset.newsFact} ${x.dataset.state}`));
      expect(states.join() === 'F1 clear,F3 blocked,F2 unclear', states.join());
      expect((await page.locator('[data-news-fact="F1"]').textContent()).includes('S1 · Made-up Daily, 2026-11-02'), 'no origin');
      expect((await page.locator('[data-news-fact="F3"] [data-news-problems]').textContent()).includes('75'), 'the figure is not named');
      expect((await page.locator('[data-news-facts="1"]').count()) === 1, 'the count is wrong');
      await shot('2-read');
    });
    await check(`${tag}: the teacher corrects a fact, a concept and adds one`, async () => {
      for (const area of await page.locator('[data-news-fact="F3"] textarea').all()) await area.fill((await area.inputValue()).replace('75', '20'));
      await page.locator('[data-news-fact="F3"][data-state="clear"]').waitFor();
      await page.locator('[data-news-fact="F2"] [data-news-toggle]').click();
      await page.locator('[data-news-facts="3"]').waitFor();
      // "Fuel costs rose by 20%": the number is in the article, but its sentence is about the fare.
      const quoted = await page.locator('[data-news-fact="F3"] [data-news-quotes]').textContent();
      expect(quoted.includes('adult fare would rise by 20%'), `the sentence is not shown: ${quoted}`);
      await page.locator('[data-news-concepts] [data-news-key-point]').last().selectOption('C.market-supply');
      await page.locator('[data-news-concept="C.market-supply"]').waitFor();
      await page.locator('main').last().evaluate((el) => el.scrollTo(0, el.scrollHeight));
      await shot('3-corrected');
    });
    // Words of the article that no fact and no made-up DRQ has.
    const kept = () => page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
    const clean = async () => expect(!/Fuel and wages cost|Riders were not asked|expects to lose|example\.com/.test(await kept()), 'the article is in storage');
    await check(`${tag}: nothing is cut off, stored, or sent to a real provider`, async () => {
      const wide = await page.evaluate(() => [...document.querySelectorAll('[data-news], [data-news] *, [data-studio-screen] header')].filter((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflowX !== 'visible' && !['INPUT', 'SELECT'].includes(x.tagName)).map((x) => x.className));
      expect(wide.length === 0, `too wide: ${wide.join(' | ')}`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the window scrolls sideways');
      // What happened is kept as a topic in our own words (k-1078), never the article's.
      await clean();
      expect(leaks.length === 0 && fetched.length === 0, `reached ${[...leaks, ...fetched].join(', ')}`);
      expect(errors.length === 0, errors.join(' | '));
    });
    const fits = async (selector) => {
      const over = await page.locator(selector).first().evaluate((el) => Math.max(el.scrollWidth - el.clientWidth, document.documentElement.scrollWidth - innerWidth));
      expect(over <= 1, `${selector} is ${over}px too wide`);
    };
    const plan = page.locator('[data-drq-plan]').first();
    const card = page.locator('[data-drq-draft]').first();
    let broken = false;
    const step = (name, fn) =>
      check(`${tag}: ${name}`, async () => {
        if (broken) throw new Error('not reached: an earlier step failed');
        try {
          await fn();
        } catch (e) {
          broken = true;
          await shot('debug').catch(() => {});
          throw e;
        }
      });
    await step('Plan the DRQ opens a new worksheet with the plan card, from the facts alone', async () => {
      const asked = page.waitForRequest((r) => (r.postData() ?? '').includes('Task: drq-plan.'), { timeout: 60_000 });
      // No paper is the first choice (k-1078); this run takes a new worksheet, the last step the tab.
      expect((await page.locator('[data-news-paper]').inputValue()) === 'here', 'it does not start on No paper');
      await page.locator('[data-news-paper]').selectOption('');
      await page.locator('[data-news-go]').click();
      const body = (await asked).postData();
      expect(!/Riders were not asked|Fuel and wages cost|example\.com/.test(body), 'the article was sent');
      expect(body.includes('Made-up Daily, 2026-11-02'), 'no outlet and date');
      await plan.waitFor({ timeout: 60_000 });
      await plan.locator('[data-drq-news] summary').click();
      await fits('[data-drq-plan]');
      await shot('4-plan');
    });
    await step('Write gives the DRQ card, compared with the open article', async () => {
      await plan.locator('[data-drq-write]').click();
      await card.waitFor({ timeout: 60_000 });
      await page.waitForTimeout(500);
      expect((await card.locator('[data-drq-compare]').count()) === 0, 'it asks for an article that is open');
      await fits('[data-drq-draft]');
      await shot('5-card');
      await clean();
    });
    await step('after a restart the chat works, says what it could not check, and checks it once the article is back', async () => {
      await page.waitForTimeout(1500);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: /DRQ from news|時事資料回應題/ }).first().click({ timeout: 60_000 });
      await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
      const write = page.locator('[data-sidebar-tab="write"]');
      if (!(await write.isVisible())) await page.getByRole('button', { name: en ? /Show sidebar/ : /顯示側欄/ }).first().click();
      if (!(await card.isVisible())) await write.click();
      await card.waitFor({ timeout: 60_000 });
      await card.locator('[data-drq-again]').click();
      const again = card.locator('[data-drq-compare]');
      await again.waitFor({ timeout: 60_000 });
      await again.scrollIntoViewIfNeeded();
      await fits('[data-drq-draft]');
      await shot('6-again');
      await again.locator('textarea').fill(`${BODY} Fuel and wages cost more than last year.`);
      await again.locator('[data-drq-compare-go]').click();
      await again.waitFor({ state: 'detached' });
      await clean();
    });
    await step('Accept puts it in the paper, and one undo takes it out', async () => {
      const count = () => page.evaluate(() => Math.max(0, ...Object.keys(localStorage).filter((k) => /^econ-worksheet:/.test(k)).map((k) => JSON.parse(localStorage.getItem(k)).questions?.length ?? 0)));
      const until = async (n) => {
        for (let i = 0; i < 80 && (await count()) !== n; i += 1) await page.waitForTimeout(250);
        expect((await count()) === n, `${await count()} questions, not ${n}`);
      };
      await card.locator('[data-drq-accept]').click();
      await until(1);
      const made = await page.evaluate(() => Object.keys(localStorage).filter((k) => /^econ-worksheet:/.test(k)).flatMap((k) => JSON.parse(localStorage.getItem(k)).questions).some((q) => q.aiMade));
      expect(made, 'it is not marked AI-made');
      await shot('7-accepted');
      await clean();
      await page.locator('body').press('Control+z');
      await until(0);
      expect(errors.length === 0 && leaks.length === 0, [...errors, ...leaks].join(' | '));
    });
    await step('the topic opens again without its article, and a new figure asks for it', async () => {
      await page.goto(APP, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await page.getByRole('button', { name: /擬題工作室/ }).first().click({ timeout: 60_000 });
      await page.locator('[data-studio-tab="news"]').click({ timeout: 60_000 });
      await page.locator('[data-topics-menu]').click();
      expect((await page.locator('[data-topic]').count()) === 1, 'not one topic');
      await shot('8-topics');
      await page.locator('[data-topic] button').first().click();
      await page.locator('[data-news-textless]').first().waitFor();
      await page.locator('[data-news-facts="3"]').waitFor();
      const area = page.locator('[data-news-fact="F1"] textarea').first();
      await area.fill((await area.inputValue()).replace('20', '30'));
      await page.locator('[data-news-fact="F1"][data-state="blocked"]').waitFor();
      await fits('[data-news]');
      await shot('9-reopened');
      await clean();
    });
    await step('with no paper: planned and written in the tab, kept in 題庫, and there again after a restart', async () => {
      const kept = () => page.evaluate(() => Object.keys(localStorage).filter((k) => /^econ-worksheet:/.test(k)).map((k) => JSON.parse(localStorage.getItem(k))).filter((d) => d.kind === 'bank').flatMap((d) => d.questions).length);
      await page.locator('[data-new-topic]').click();
      await page.locator('[data-news-describe] textarea').fill('A ferry fare rise from $20 to $25');
      await page.locator('[data-news-describe-go]').click();
      await plan.locator('[data-drq-write]').click();
      await card.waitFor({ timeout: 60_000 });
      await fits('[data-topic-drq]');
      await card.locator('[data-drq-keep]').click();
      await card.locator('[data-drq-show-bank]').waitFor();
      expect((await kept()) === 1, 'it is not in the bank once');
      await shot('10-no-paper');
      await page.goto(APP, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await page.getByRole('button', { name: /擬題工作室/ }).first().click({ timeout: 60_000 });
      await page.locator('[data-studio-tab="news"]').click({ timeout: 60_000 });
      await page.locator('[data-topics-menu]').click();
      expect((await page.locator('[data-topic]').count()) === 2, 'not two topics');
      await page.locator('[data-topic] button').first().click();
      await card.locator('[data-drq-show-bank]').waitFor({ timeout: 60_000 });
      await clean();
      expect(errors.length === 0 && leaks.length === 0, [...errors, ...leaks].join(' | '));
    });
  } finally {
    await context.close();
  }
}

try {
  for (const [i, r] of RUNS.entries()) if (ONLY === undefined || ONLY === String(i)) await run(r, i);
} finally {
  await browser.close();
  bank.close();
  mock.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed; screenshots in ${OUT}`);
process.exit(failed ? 1 : 0);
