import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { startMockServer } from './ai-mock-server.mjs';
import { check, configure, expect, newPage, results } from './studio-verify-kit.mjs';
import { seed, startBank } from './ref-scope-fixture.mjs';

/**
 * The ✦ Write panel's reference picker lists the open paper's topic scope first (k-0768,
 * u-wtop), in a browser: the paper's topics under "In this paper's topics" (本試卷課題), Not
 * yet on those no question in the paper is tagged with, every other topic under "Other
 * topics"; a paper on all topics keeps the old list. Both sides (Past papers, My questions),
 * MacBook, iPad (full and Split View) and iPhone widths, English and 中文.
 *
 * The Past paper bank is invented here from the editor's own 72 MCQ topics
 * (`src/model/mcqTopics.ts`), so the rail is as long as the real one. The AI is the mock.
 *
 *   npm run dev -- -p 3292
 *   node scripts/ref-scope-verify.mjs [--url=http://localhost:3292] [--out=/tmp/ref-scope] [--before]
 *
 * `--before` only takes the pictures (an older build has no headings to check).
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3292');
const OUT = opt('out', '/tmp/ref-scope');
const BEFORE = args.includes('--before');
const MOCK_PORT = Number(opt('mock-port', '8861'));
const BANK_PORT = Number(opt('bank-port', '8862'));
const BANK = `http://localhost:${BANK_PORT}/`;
mkdirSync(OUT, { recursive: true });
configure({ mock: `http://localhost:${MOCK_PORT}`, bank: BANK });

// ---- helpers ----

const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png`, animations: 'disabled' });
const picker = (page) => page.locator('[data-reference-picker]');
async function openPicker(page, name) {
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 30_000 });
  await page.waitForTimeout(800);
  const tab = page.locator('[data-sidebar-tab="write"]');
  if (!(await tab.isVisible())) {
    // Narrow windows fold the sidebar into a strip (u-tctp): its Show arrow opens it over the page.
    const toggle = page.locator('[data-side-panel-place="strip"] > div > button').first();
    if (await toggle.count()) await toggle.click();
  }
  await tab.click();
  await page.locator('[data-write-panel]').waitFor();
  await page.locator('[data-write-panel] [data-start-pick], [data-write-panel] [data-add-reference]').first().click();
  await picker(page).waitFor();
}
const pastRail = (page) => page.locator('[data-reference-rail] [data-pastpaper-topics]');
const firstIds = (page, scope) => page.locator(`${scope} [data-pastpaper-paper-topics] [data-pastpaper-topic]`).evaluateAll((els) => els.map((e) => e.dataset.pastpaperTopic));
async function railOpen(page, scope) {
  // Phone width: the rail is one bar; open its list.
  const bar = page.locator(`${scope} [data-pastpaper-topic-bar]`);
  if (await bar.isVisible()) await bar.click();
}

const VIEWS = [
  { key: 'mac', viewport: { width: 1440, height: 900 } },
  { key: 'ipad', viewport: { width: 1180, height: 820 } },
  { key: 'ipad-820', viewport: { width: 820, height: 1180 } },
  { key: 'ipad-split', viewport: { width: 678, height: 820 } },
  { key: 'iphone', viewport: { width: 393, height: 852 } },
];

const bank = await startBank(BANK_PORT, BANK);
const mock = await startMockServer(MOCK_PORT);
const browser = await chromium.launch({ channel: 'chrome' });
const IN_SCOPE = ['elasticity', 'price-ceiling', 'price-floor', 'quota', 'per-unit-tax', 'per-unit-subsidy', 'fiscal-monetary-policies', 'principles-of-taxation', 'progressive-regressive-proportional-tax', 'tax', 'tax-base-tax-net-effects-of-tax-changes'];

try {
  for (const ui of BEFORE ? ['en'] : ['en', 'zh-HK']) {
    for (const view of VIEWS) {
      const tag = `${view.key}-${ui === 'en' ? 'en' : 'zh'}`;
      const { context, page, errors } = await newPage(browser, { ui, seed, viewport: view.viewport, bank: BANK });
      await check(`${tag}: Past papers rail on a scoped paper`, async () => {
        await openPicker(page, /Test 3 · Paper 1|測驗三 · 卷一/);
        await pastRail(page).waitFor();
        await railOpen(page, '[data-reference-rail]');
        await page.waitForTimeout(300);
        await shot(page, `${BEFORE ? 'before' : 'after'}-past-${tag}`);
        if (BEFORE) return;
        const ids = await firstIds(page, '[data-reference-rail]');
        expect(JSON.stringify(ids) === JSON.stringify(IN_SCOPE), `first topics ${ids.join(',')}`);
        const gaps = await page.locator('[data-reference-rail] [data-pastpaper-paper-topics] [data-topic-gap]').count();
        expect(gaps === 5, `${gaps} Not yet (want the 5 intervention topics)`);
        await page.locator('[data-reference-rail] [data-pastpaper-paper-topics] [data-pastpaper-topic="quota"]').click();
        // The topic's file is fetched: wait for its questions, not the ones shown before.
        const opened = await page.locator('[data-reference-card]', { hasText: /Quota|配額/ }).first().waitFor({ timeout: 15_000 }).then(() => true, () => false);
        expect(opened, 'the Quota topic did not open');
        await shot(page, `after-past-${tag}-picked`);
        return `${ids.length} first, ${gaps} Not yet; tapping Quota opens its questions`;
      });
      if (view.key === 'mac' || view.key === 'iphone') {
        await check(`${tag}: My questions rail on a scoped paper`, async () => {
          await page.keyboard.press('Escape');
          await picker(page).waitFor({ state: 'detached' }).catch(() => {});
          await page.locator('[data-write-panel] [data-start-pick], [data-write-panel] [data-add-reference]').first().click();
          await picker(page).waitFor();
          await page.locator('[data-picker-source="mine"]').click();
          await page.locator('[data-my-rail] [data-pastpaper-topics]').waitFor();
          await page.waitForTimeout(1200);
          await railOpen(page, '[data-my-rail]');
          await page.waitForTimeout(300);
          await shot(page, `${BEFORE ? 'before' : 'after'}-mine-${tag}`);
          if (BEFORE) return;
          const ids = await firstIds(page, '[data-my-rail]');
          expect(ids.includes('@mcq:elasticity') && ids.includes('@mcq:price-ceiling') && ids.includes('@mcq:quota'), `first topics ${ids.join(',')}`);
          expect(!ids.some((id) => /trade|money|factors|scarcity/.test(id)), `out-of-scope topic first: ${ids.join(',')}`);
          return ids.join(', ');
        });
      }
      if (!BEFORE && view.key === 'mac') {
        await check(`${tag}: a paper on all topics keeps the old list`, async () => {
          await page.keyboard.press('Escape');
          await openPicker(page, /Mock 2026 · Paper 1|模擬試 2026 · 卷一/);
          await pastRail(page).waitFor();
          const headings = await page.locator('[data-reference-rail] [data-pastpaper-paper-topics]').count();
          expect(headings === 0, 'scope headings on an all-topics paper');
          await shot(page, `after-past-${tag}-all-topics`);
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
