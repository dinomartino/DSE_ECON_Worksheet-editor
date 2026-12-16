import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { startMockServer } from './ai-mock-server.mjs';
import { check, configure, expect, newPage, results } from './studio-verify-kit.mjs';
import { bankKey, seed, startBank, TOPICS } from './ref-scope-fixture.mjs';

/**
 * The reference picker's past-paper cards show the bank's answer key top right (k-0929,
 * u-ggpx), in a browser: every keyed MC card has "Answer B" / 「答案 B」 on its title row at
 * the card's right edge, with the right letter; a question with no key shows no badge; LQ
 * cards show none; My questions and This paper keep their preview's answer. MacBook
 * (1440×900), Windows laptop (1366×768), narrow desktop window (1024×700), English and 中文,
 * and the dark theme at 1440.
 *
 *   npm run dev -- -p 3293
 *   node scripts/ref-answer-verify.mjs [--url=http://localhost:3293] [--out=/tmp/ref-answer]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3293');
const OUT = opt('out', '/tmp/ref-answer');
const MOCK_PORT = Number(opt('mock-port', '8871'));
const BANK_PORT = Number(opt('bank-port', '8872'));
const BANK = `http://localhost:${BANK_PORT}/`;
mkdirSync(OUT, { recursive: true });
configure({ mock: `http://localhost:${MOCK_PORT}`, bank: BANK });

// A topic in the paper's scope (listed first) whose third question has no key.
const IN_SCOPE = ['elasticity', 'price-ceiling', 'price-floor', 'quota', 'per-unit-tax', 'per-unit-subsidy', 'fiscal-monetary-policies'];
const TOPIC = IN_SCOPE.find((id) => TOPICS.findIndex((t) => t.id === id) % 3 === 0);
const TOPIC_INDEX = TOPICS.findIndex((t) => t.id === TOPIC);
const LETTERS = 'ABCD';

const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png`, animations: 'disabled' });
const picker = (page) => page.locator('[data-reference-picker]');
async function openPicker(page) {
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Test 3 · Paper 1|測驗三 · 卷一/ }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 30_000 });
  await page.waitForTimeout(800);
  const tab = page.locator('[data-sidebar-tab="write"]');
  if (!(await tab.isVisible())) {
    const toggle = page.locator('[data-side-panel-place="strip"] > div > button').first();
    if (await toggle.count()) await toggle.click();
  }
  await tab.click();
  await page.locator('[data-write-panel]').waitFor();
  await page.locator('[data-write-panel] [data-start-pick], [data-write-panel] [data-add-reference]').first().click();
  await picker(page).waitFor();
}
async function openTopic(page) {
  const bar = page.locator('[data-reference-rail] [data-pastpaper-topic-bar]');
  if (await bar.isVisible()) await bar.click();
  await page.locator(`[data-reference-rail] [data-pastpaper-paper-topics] [data-pastpaper-topic="${TOPIC}"]`).click();
  await page.locator('[data-reference-card]').first().waitFor({ timeout: 15_000 });
  await page.waitForTimeout(600);
}

/** Each card: its title, its badge (text, box) and the card's box. */
const readCards = (page) =>
  page.locator('[data-reference-card]').evaluateAll((cards) =>
    cards.map((card) => {
      const row = card.firstElementChild;
      const title = row.firstElementChild.getBoundingClientRect();
      const badge = card.querySelector('[data-reference-answer]');
      const box = card.getBoundingClientRect();
      const b = badge?.getBoundingClientRect();
      const style = badge ? getComputedStyle(badge) : undefined;
      return {
        tag: card.dataset.referenceCard,
        label: card.getAttribute('aria-label'),
        badge: badge?.textContent ?? null,
        rightGap: b ? box.right - b.right : null,
        rowOffset: b ? Math.abs((b.top + b.bottom) / 2 - (title.top + title.bottom) / 2) : null,
        color: style?.color,
        background: style?.backgroundColor,
      };
    }),
  );

const VIEWS = [
  { key: 'mac', viewport: { width: 1440, height: 900 } },
  { key: 'laptop', viewport: { width: 1366, height: 768 } },
  { key: 'narrow', viewport: { width: 1024, height: 700 } },
];
const RUNS = [
  ...['en', 'zh-HK'].flatMap((ui) => VIEWS.map((view) => ({ ui, view }))),
  { ui: 'en', view: VIEWS[0], theme: 'dark' },
  { ui: 'zh-HK', view: VIEWS[0], theme: 'dark' },
];

const bank = await startBank(BANK_PORT, BANK);
const mock = await startMockServer(MOCK_PORT);
const browser = await chromium.launch({ channel: 'chrome' });
console.log(`topic ${TOPIC} (#${TOPIC_INDEX}): keys ${[1, 2, 3].map((n) => LETTERS[bankKey(TOPIC_INDEX, n)] ?? 'none').join(', ')}`);

try {
  for (const { ui, view, theme } of RUNS) {
    const zh = ui !== 'en';
    const tag = `${view.key}-${zh ? 'zh' : 'en'}${theme ? `-${theme}` : ''}`;
    const extra = theme ? { ...seed, 'econgen.settings.appearance': JSON.stringify({ v: 1, theme }) } : seed;
    const { context, page, errors } = await newPage(browser, { ui, seed: extra, viewport: view.viewport, bank: BANK });
    await check(`${tag}: past-paper MC cards show the key top right`, async () => {
      await openPicker(page);
      await page.locator('[data-picker-kind="mc"]').click();
      await page.locator('[data-picker-source="past"]').click();
      await openTopic(page);
      const cards = await readCards(page);
      expect(cards.length === 3, `${cards.length} cards`);
      const want = (letter) => (zh ? `答案 ${letter}` : `Answer ${letter}`);
      const lines = [];
      for (const card of cards) {
        const n = Number(card.tag.match(/Q(\d+)$/)[1]) - (TOPIC_INDEX % 40);
        const key = LETTERS[bankKey(TOPIC_INDEX, n)];
        if (!key) {
          expect(card.badge === null, `${card.tag} has no key but shows "${card.badge}"`);
          expect(!/answer|答案/i.test(card.label), `${card.tag} label names an answer: ${card.label}`);
          lines.push(`${card.tag} none`);
          continue;
        }
        expect(card.badge === want(key), `${card.tag}: badge "${card.badge}", want "${want(key)}"`);
        expect(card.label.includes(key) && (zh ? card.label.includes('答案') : card.label.includes('answer')), `${card.tag} label: ${card.label}`);
        expect(card.rightGap !== null && card.rightGap <= 20, `${card.tag}: badge ${card.rightGap}px from the card's right edge`);
        expect(card.rowOffset !== null && card.rowOffset <= 3, `${card.tag}: badge ${card.rowOffset}px off the title row`);
        expect(card.color !== card.background, `${card.tag}: badge text and fill are one colour`);
        lines.push(`${card.tag} ${card.badge}`);
      }
      await shot(page, `past-mc-${tag}`);
      await page.locator('[data-reference-card]').first().screenshot({ path: `${OUT}/card-${tag}.png`, animations: 'disabled' });
      return lines.join('; ');
    });
    if (view.key === 'mac') {
      await check(`${tag}: LQ cards show no answer badge`, async () => {
        await page.locator('[data-picker-kind="lq"]').click();
        await page.locator('[data-reference-card]').first().waitFor({ timeout: 15_000 });
        await page.waitForTimeout(500);
        const lq = await page.locator('[data-reference-card]').count();
        const badges = await page.locator('[data-reference-card] [data-reference-answer]').count();
        expect(lq > 0 && badges === 0, `${lq} LQ cards, ${badges} badges`);
        await shot(page, `past-lq-${tag}`);
        await page.locator('[data-picker-kind="mc"]').click();
        return `${lq} LQ cards, no badge`;
      });
      await check(`${tag}: My questions and This paper previews keep their answer`, async () => {
        await page.locator('[data-picker-source="mine"]').click();
        await page.locator('[data-my-card]').first().click();
        await page.locator('[data-my-preview] [data-reference-answer]').waitFor({ timeout: 15_000 });
        const mine = await page.locator('[data-my-preview] [data-reference-answer]').textContent();
        await shot(page, `mine-${tag}`);
        await page.locator('[data-picker-source="paper"]').click();
        await page.locator('[data-paper-card]:not([disabled])').first().click();
        await page.locator('[data-paper-preview] [data-reference-answer]').waitFor({ timeout: 15_000 });
        const own = await page.locator('[data-paper-preview] [data-reference-answer]').textContent();
        await shot(page, `paper-${tag}`);
        await page.locator('[data-picker-source="past"]').click();
        return `My questions "${mine}", This paper "${own}"`;
      });
    }
    await check(`${tag}: no page errors`, async () => expect(errors.length === 0, errors.join(' | ')));
    await context.close();
  }
} finally {
  await browser.close();
  bank.close();
  mock.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed; pictures in ${OUT}`);
process.exit(failed.length ? 1 : 0);
