import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { startMockServer } from './ai-mock-server.mjs';
import { check, configure, expect, newPage, results, startBankServer } from './studio-verify-kit.mjs';

/**
 * The Question studio's DRQ from news 時事 tab in a browser (k-1028): a link read and one refused,
 * pasted text, a screenshot through a stand-in text reader, "What happened" and the teacher's
 * corrections, at the desktop sizes in both languages. Every article is made up; the AI is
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
      await page.locator('[data-news-concepts] [data-news-key-point]').last().selectOption('C.market-supply');
      await page.locator('[data-news-concept="C.market-supply"]').waitFor();
      await page.locator('main').last().evaluate((el) => el.scrollTo(0, el.scrollHeight));
      await shot('3-corrected');
    });
    await check(`${tag}: nothing is cut off, stored, or sent to a real provider`, async () => {
      const wide = await page.evaluate(() => [...document.querySelectorAll('[data-news], [data-news] *, [data-studio-screen] header')].filter((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflowX !== 'visible' && !['INPUT', 'SELECT'].includes(x.tagName)).map((x) => x.className));
      expect(wide.length === 0, `too wide: ${wide.join(' | ')}`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the window scrolls sideways');
      const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
      expect(!/ferry|渡輪/i.test(kept), 'the article is in storage');
      expect(leaks.length === 0 && fetched.length === 0, `reached ${[...leaks, ...fetched].join(', ')}`);
      expect(errors.length === 0, errors.join(' | '));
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
