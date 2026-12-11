import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { startMockServer } from './ai-mock-server.mjs';
import { check, configure, expect, newPage, results } from './studio-verify-kit.mjs';
import { seed, startBank } from './ref-scope-fixture.mjs';

/**
 * The reference picker's Not yet (未有) counts MC and LQ apart (k-0849, u-7cem), in a browser.
 * The paper "Test 4 · Paper 2" is scoped to elasticity, government intervention and fiscal
 * policy and holds an MC on elasticity, an MC on fiscal policy and a long question whose part
 * is on intervention. So the MC tab marks the intervention topics Not yet, and the LQ tab marks
 * the elasticity and fiscal-policy topics; neither tab's chips are the other's. Past papers
 * (歷屆試題) on every width, My questions on MacBook and iPhone; English and 中文.
 *
 *   npm run dev -- -p 3293
 *   node scripts/ref-lq-gap-verify.mjs [--url=http://localhost:3293] [--out=/tmp/ref-lq-gap] [--before]
 *
 * `--before` only takes the pictures and prints the chips it saw (an older build counts every
 * question for both tabs).
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3293');
const OUT = opt('out', '/tmp/ref-lq-gap');
const BEFORE = args.includes('--before');
const MOCK_PORT = Number(opt('mock-port', '8871'));
const BANK_PORT = Number(opt('bank-port', '8872'));
const BANK = `http://localhost:${BANK_PORT}/`;
mkdirSync(OUT, { recursive: true });
configure({ mock: `http://localhost:${MOCK_PORT}`, bank: BANK });

// The chip's titles, as `src/components/pastpapers/messages.ts` words them.
const TITLES = {
  mc: { en: 'No MC question in this paper is tagged with this topic yet.', zh: '這份試卷仍未有 MC 題標上這個課題。' },
  lq: { en: 'No LQ in this paper is tagged with this topic yet.', zh: '這份試卷仍未有 LQ 標上這個課題。' },
};
const INTERVENTION = ['price-ceiling', 'price-floor', 'quota', 'per-unit-tax', 'per-unit-subsidy'];

const shot = (page, name) => page.screenshot({ path: `${OUT}/${BEFORE ? 'before' : 'after'}-${name}.png`, animations: 'disabled' });
const picker = (page) => page.locator('[data-reference-picker]');
async function openPicker(page) {
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Test 4 · Paper 2|測驗四 · 卷二/ }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 30_000 });
  await page.waitForTimeout(800);
  const tab = page.locator('[data-sidebar-tab="write"]');
  if (!(await tab.isVisible())) {
    // Narrow windows float the sidebar behind a Show button (u-tctp).
    const show = page.getByRole('button', { name: /^(Show sidebar|顯示側欄)$/ }).locator('visible=true').first();
    if (await show.count()) await show.click();
    await page.waitForTimeout(400);
  }
  await tab.click();
  await page.locator('[data-write-panel]').waitFor();
  await page.locator('[data-write-panel] [data-start-pick], [data-write-panel] [data-add-reference]').first().click();
  await picker(page).waitFor();
}
async function railOpen(page, scope, open = true) {
  // Below md the rail is one bar whose list opens under it; it stays open across the MC | LQ switch.
  const bar = page.locator(`${scope} [data-pastpaper-topic-bar]`);
  if (!(await bar.isVisible())) return;
  if ((await bar.getAttribute('aria-expanded')) !== String(open)) await bar.click();
  await page.waitForTimeout(300);
}
const gapsIn = (page, scope) =>
  page.locator(`${scope} [data-pastpaper-paper-topics] [data-pastpaper-topic]`).evaluateAll((rows) =>
    rows.flatMap((row) => {
      const chip = row.querySelector('[data-topic-gap]');
      return chip ? [{ id: row.dataset.pastpaperTopic, title: chip.getAttribute('title') }] : [];
    }),
  );
async function kind(page, k) {
  await picker(page).locator(`[data-picker-kind="${k}"]`).click();
  await page.waitForTimeout(600);
}

const VIEWS = [
  { key: 'mac', viewport: { width: 1440, height: 900 } },
  { key: 'ipad-1180', viewport: { width: 1180, height: 820 } },
  { key: 'ipad-820', viewport: { width: 820, height: 1180 } },
  { key: 'split-678', viewport: { width: 678, height: 820 } },
  { key: 'iphone-393', viewport: { width: 393, height: 852 } },
];

const bank = await startBank(BANK_PORT, BANK);
const mock = await startMockServer(MOCK_PORT);
const browser = await chromium.launch({ channel: 'chrome' });

try {
  for (const ui of ['en', 'zh-HK']) {
    const lang = ui === 'en' ? 'en' : 'zh';
    for (const view of VIEWS) {
      const tag = `${view.key}-${lang}`;
      const { context, page, errors } = await newPage(browser, { ui, seed, viewport: view.viewport, bank: BANK });
      let mcGaps = [];
      await check(`${tag}: Past papers, MC tab`, async () => {
        await openPicker(page);
        await picker(page).locator('[data-picker-source="past"]').click();
        await kind(page, 'mc');
        await page.locator('[data-reference-rail] [data-pastpaper-topics]').waitFor();
        await railOpen(page, '[data-reference-rail]');
        await shot(page, `past-mc-${tag}`);
        mcGaps = await gapsIn(page, '[data-reference-rail]');
        if (BEFORE) return `Not yet: ${mcGaps.map((g) => g.id).join(', ') || 'none'}`;
        const ids = mcGaps.map((g) => g.id);
        expect(JSON.stringify(ids) === JSON.stringify(INTERVENTION), `MC Not yet ${ids.join(',')}`);
        expect(mcGaps.every((g) => g.title === TITLES.mc[lang]), `MC title ${mcGaps[0]?.title}`);
        return `Not yet: ${ids.join(', ')}`;
      });
      await check(`${tag}: Past papers, LQ tab`, async () => {
        // A phone's open rail list covers the switch: close it first.
        if (view.key.startsWith('iphone')) await railOpen(page, '[data-reference-rail]', false);
        await kind(page, 'lq');
        await page.locator('[data-reference-rail] [data-pastpaper-topic^="lq:"]').first().waitFor({ state: 'attached', timeout: 15_000 });
        await railOpen(page, '[data-reference-rail]');
        await shot(page, `past-lq-${tag}`);
        const lqGaps = await gapsIn(page, '[data-reference-rail]');
        const ids = lqGaps.map((g) => g.id);
        if (BEFORE) return `Not yet: ${ids.join(', ') || 'none'}`;
        expect(ids.includes('lq:elasticity'), `LQ Not yet lacks elasticity: ${ids.join(',')}`);
        expect(!ids.some((id) => INTERVENTION.includes(id.slice(3))), `LQ marks an intervention topic its LQ reached: ${ids.join(',')}`);
        const mcIds = new Set(mcGaps.map((g) => g.id));
        expect(!ids.some((id) => mcIds.has(id.slice(3))), 'a topic Not yet on both tabs');
        expect(lqGaps.every((g) => g.title === TITLES.lq[lang]), `LQ title ${lqGaps[0]?.title}`);
        return `Not yet: ${ids.join(', ')}`;
      });
      if (view.key === 'mac' || view.key.startsWith('iphone')) {
        await check(`${tag}: My questions, LQ tab and MC tab`, async () => {
          if (view.key.startsWith('iphone')) await railOpen(page, '[data-reference-rail]', false);
          await picker(page).locator('[data-picker-source="mine"]').click();
          await page.locator('[data-my-rail] [data-pastpaper-topics]').waitFor();
          await page.waitForTimeout(1200);
          await railOpen(page, '[data-my-rail]');
          await shot(page, `mine-lq-${tag}`);
          const lqGaps = await gapsIn(page, '[data-my-rail]');
          if (view.key.startsWith('iphone')) await railOpen(page, '[data-my-rail]', false);
          await kind(page, 'mc');
          await page.locator('[data-my-rail] [data-pastpaper-topics]').waitFor();
          await page.waitForTimeout(800);
          await railOpen(page, '[data-my-rail]');
          await shot(page, `mine-mc-${tag}`);
          const mcMine = await gapsIn(page, '[data-my-rail]');
          const said = `LQ Not yet: ${lqGaps.map((g) => g.id).join(', ') || 'none'}; MC Not yet: ${mcMine.map((g) => g.id).join(', ') || 'none'}`;
          if (BEFORE) return said;
          // The 題庫 LQ rail holds only the intervention LQ, which this paper's LQ reached.
          expect(lqGaps.length === 0, said);
          expect(mcMine.some((g) => g.id === '@mcq:price-ceiling') && mcMine.every((g) => g.title === TITLES.mc[lang]), said);
          return said;
        });
      }
      await check(`${tag}: no page errors`, async () => expect(errors.length === 0, errors.join(' | ')));
      await context.close();
    }
  }
} finally {
  await browser.close();
  bank.close();
  mock.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed; pictures in ${OUT}`);
process.exit(failed.length ? 1 : 0);
