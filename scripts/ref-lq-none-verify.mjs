import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { startMockServer } from './ai-mock-server.mjs';
import { check, configure, expect, newPage, results } from './studio-verify-kit.mjs';
import { seed as baseSeed, startBank } from './ref-scope-fixture.mjs';

/**
 * A tab with no questions of its kind marks every in-scope topic Not yet (未有) in the
 * reference picker (k-0967, u-2zcd; k-0882 made it so for an empty paper, but counted every
 * question, so the LQ tab of an MC-only paper marked nothing, and a topic named by its letter
 * alone never). Two papers scoped to elasticity, government intervention and fiscal policy:
 * "Test 3 · Paper 1" (three MC on elasticity and fiscal policy, no long question) and a new
 * empty "Test 5 · Paper 2". Past papers LQ tab: every in-scope topic Not yet on both; MC tab:
 * every one on the empty paper, only the intervention topics on Test 3. My questions LQ tab on
 * Test 3: the 題庫's intervention LQ (from Test 4) Not yet. A third paper, "Test 6 · Paper 1", holds one
 * MC and one long question with no topic tag: they clear no badge on either tab (k-1066, u-uu0y, u-j4hq).
 * A fourth, "Test 7 · Paper 2", is scoped to all of A and B: Interest and Types of Expansion, topics
 * with no key point, lose the badge only on the tab with a question filed under them (u-j4hq). MacBook and a narrow window; English and 中文.
 *
 *   npm run dev -- -p 3294
 *   node scripts/ref-lq-none-verify.mjs [--url=http://localhost:3294] [--out=/tmp/ref-lq-none] [--before] [--ui=en|zh-HK]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3294');
const OUT = opt('out', '/tmp/ref-lq-none');
/** One language only, to run the two side by side (each with its own --mock-port and --bank-port). */
const UIS = opt('ui') ? [opt('ui')] : ['en', 'zh-HK'];
const BEFORE = args.includes('--before');
const MOCK_PORT = Number(opt('mock-port', '8873'));
const BANK_PORT = Number(opt('bank-port', '8874'));
const BANK = `http://localhost:${BANK_PORT}/`;
mkdirSync(OUT, { recursive: true });
configure({ mock: `http://localhost:${MOCK_PORT}`, bank: BANK });

const only = (questions) => ({ questions, flow: questions.map((q) => ({ type: 'question', id: q.id })) });
const words = (id, en, zh) => [{ kind: 'paragraph', id, text: { en: [{ text: en }], zh: [{ text: zh }] } }];
/** A long question, one part per tag list. */
const long = (id, partTags) => ({
  id,
  type: 'structured',
  blocks: words(`${id}-s`, 'Read the case below.', '細閱以下個案。'),
  parts: partTags.map((tags, i) => ({ id: `${id}-p${i}`, tags, blocks: words(`${id}-b${i}`, 'Explain ONE reason.', '解釋一個原因。'), marks: 2 })),
});
// The empty paper: Test 3's setup and scope, no questions.
const test3 = JSON.parse(baseSeed['econ-worksheet:rs-scoped']);
const EMPTY = { ...test3, id: 'rs-empty', name: 'Test 5 · Paper 2', title: { en: [{ text: 'Test 5 · Paper 2' }], zh: [{ text: '測驗五 · 卷二' }] }, questions: [], flow: [] };
// One MC and one long question, no topic tag (k-1066).
const UNTAGGED = { ...test3, id: 'rs-untagged', name: 'Test 6 · Paper 1', title: { en: [{ text: 'Test 6 · Paper 1' }], zh: [{ text: '測驗六 · 卷一' }] }, ...only([{ ...test3.questions[0], tags: [] }, long('rs-untagged-lq', [[]])]) };
// All of A and B: MC on Positive & Normative and Types of Expansion, a long question on Positive & Normative (a) and Interest (b).
const LETTERS = { ...test3, id: 'rs-letters', name: 'Test 7 · Paper 2', title: { en: [{ text: 'Test 7 · Paper 2' }], zh: [{ text: '測驗七 · 卷二' }] }, topicScope: ['A', 'B'], ...only([{ ...test3.questions[0], tags: ['A.positive-normative'] }, { ...test3.questions[1], tags: ['B', '@mcq:types-of-expansion'] }, long('rs-letters-lq', [['A.positive-normative'], ['A', '@lq:interest']])]) };
const index = JSON.parse(baseSeed['econ-worksheet-index']);
const seed = {
  ...baseSeed,
  'econ-worksheet-index': JSON.stringify([...index, ...[EMPTY, UNTAGGED, LETTERS].map((doc) => ({ id: doc.id, title: doc.name, updatedAt: doc.updatedAt }))]),
  [`econ-worksheet:${UNTAGGED.id}`]: JSON.stringify(UNTAGGED),
  [`econ-worksheet:${LETTERS.id}`]: JSON.stringify(LETTERS),
  [`econ-worksheet:${EMPTY.id}`]: JSON.stringify(EMPTY),
};
const INTERVENTION = ['price-ceiling', 'price-floor', 'quota', 'per-unit-tax', 'per-unit-subsidy'];

const shot = (page, name) => page.screenshot({ path: `${OUT}/${BEFORE ? 'before' : 'after'}-${name}.png`, animations: 'disabled' });
const picker = (page) => page.locator('[data-reference-picker]');
async function openPicker(page, name) {
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 30_000 });
  await page.waitForTimeout(800);
  const tab = page.locator('[data-sidebar-tab="write"]');
  if (!(await tab.isVisible())) {
    const show = page.getByRole('button', { name: /^(Show sidebar|顯示側欄)$/ }).locator('visible=true').first();
    if (await show.count()) await show.click();
    await page.waitForTimeout(400);
  }
  await tab.click();
  await page.locator('[data-write-panel]').waitFor();
  await page.locator('[data-write-panel] [data-start-pick], [data-write-panel] [data-add-reference]').first().click();
  await picker(page).waitFor();
}
async function railOpen(page, scope) {
  const bar = page.locator(`${scope} [data-pastpaper-topic-bar]`);
  if (!(await bar.isVisible())) return;
  if ((await bar.getAttribute('aria-expanded')) !== 'true') await bar.click();
  await page.waitForTimeout(300);
}
/** The rows under "In this paper's topics", each with whether it carries Not yet. */
const rows = (page, scope) =>
  page
    .locator(`${scope} [data-pastpaper-paper-topics] [data-pastpaper-topic]`)
    .evaluateAll((els) => els.map((row) => ({ id: row.dataset.pastpaperTopic, gap: !!row.querySelector('[data-topic-gap]') })));
async function kind(page, k) {
  await picker(page).locator(`[data-picker-kind="${k}"]`).click();
  await page.waitForTimeout(600);
}
const said = (list) => `${list.filter((r) => r.gap).length}/${list.length} Not yet; without: ${list.filter((r) => !r.gap).map((r) => r.id).join(', ') || 'none'}`;

/** The topics without Not yet, sorted. */
const covered = (list) => list.filter((r) => !r.gap).map((r) => r.id).sort().join(',');

const VIEWS = [
  { key: 'mac', viewport: { width: 1440, height: 900 } },
  { key: 'narrow-1024', viewport: { width: 1024, height: 700 } },
];
const PAPERS = [
  { key: 'mc-only', name: /Test 3 · Paper 1|測驗三 · 卷一/ },
  { key: 'empty', name: /Test 5 · Paper 2|測驗五 · 卷二/ },
  { key: 'untagged', name: /Test 6 · Paper 1|測驗六 · 卷一/ },
  { key: 'letters', name: /Test 7 · Paper 2|測驗七 · 卷二/ },
];

const bank = await startBank(BANK_PORT, BANK);
const mock = await startMockServer(MOCK_PORT);
const browser = await chromium.launch({ channel: 'chrome' });

try {
  for (const ui of UIS) {
    const lang = ui === 'en' ? 'en' : 'zh';
    for (const view of VIEWS) {
      for (const paper of PAPERS) {
        const tag = `${paper.key}-${view.key}-${lang}`;
        const { context, page, errors } = await newPage(browser, { ui, seed, viewport: view.viewport, bank: BANK });
        await check(`${tag}: Past papers, LQ tab: ${paper.key === 'letters' ? 'Interest covered, Types of Expansion Not yet' : 'every topic Not yet'}`, async () => {
          await openPicker(page, paper.name);
          await picker(page).locator('[data-picker-source="past"]').click();
          await kind(page, 'lq');
          await page.locator('[data-reference-rail] [data-pastpaper-topic^="lq:"]').first().waitFor({ state: 'attached', timeout: 15_000 });
          await railOpen(page, '[data-reference-rail]');
          await shot(page, `past-lq-${tag}`);
          const list = await rows(page, '[data-reference-rail]');
          if (BEFORE) return said(list);
          if (paper.key === 'letters') expect(covered(list) === 'lq:interest,lq:positive-normative-statements', said(list));
          else expect(list.length > 0 && list.every((r) => r.gap), said(list));
          return said(list);
        });
        await check(`${tag}: Past papers, MC tab still counts its MC`, async () => {
          await kind(page, 'mc');
          await page.locator('[data-reference-rail] [data-pastpaper-topics]').waitFor();
          await railOpen(page, '[data-reference-rail]');
          await shot(page, `past-mc-${tag}`);
          const list = await rows(page, '[data-reference-rail]');
          if (BEFORE) return said(list);
          if (paper.key === 'letters') expect(covered(list) === 'positive-normative-statements,types-of-expansion', said(list));
          else if (paper.key !== 'mc-only') expect(list.length > 0 && list.every((r) => r.gap), said(list));
          else {
            const gaps = list.filter((r) => r.gap).map((r) => r.id);
            expect(JSON.stringify(gaps) === JSON.stringify(INTERVENTION), said(list));
          }
          return said(list);
        });
        if (paper.key === 'mc-only') {
          await check(`${tag}: My questions, LQ tab: the 題庫's LQ Not yet`, async () => {
            await kind(page, 'lq');
            await picker(page).locator('[data-picker-source="mine"]').click();
            await page.locator('[data-my-rail] [data-pastpaper-topics]').waitFor();
            await page.waitForTimeout(1200);
            await railOpen(page, '[data-my-rail]');
            await shot(page, `mine-lq-${tag}`);
            const list = await rows(page, '[data-my-rail]');
            if (BEFORE) return said(list);
            expect(list.length > 0 && list.every((r) => r.gap), said(list));
            return said(list);
          });
        }
        await check(`${tag}: no page errors`, async () => expect(errors.length === 0, errors.join(' | ')));
        await context.close();
      }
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
