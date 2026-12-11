import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { startMockServer } from './ai-mock-server.mjs';
import { seed as baseSeed, startBank } from './ref-scope-fixture.mjs';
import { check, configure, expect, newPage, results } from './studio-verify-kit.mjs';

/**
 * My questions files long questions under our LQ topics (k-0841, u-y58u), in a browser.
 *
 * A saved paper of made-up long questions, tagged the ways real papers are:
 *   - a part with a shared EDB code and `@lq:tax` (this build's tag)         → Tax
 *   - a part with a code only Government Intervention has (`C.intervention`) → Government Intervention
 *   - a part with an older `@mcq:opportunity-cost` tag beside `A.scarcity`   → Opportunity cost
 *   - a part with `C.ped` only (an older key-point tag)                      → Elasticity
 *   - a part with `E.efficiency` only (shared by two LQ topics)              → still to pick (General)
 *
 * Every width (MacBook 1440, iPad 1180 and 820, iPad Split View 678, iPhone 393), English and 中文
 * (the paper's language too: topic names follow the paper, k-0500):
 * ✦ Write → reference picker → My questions → LQ lists those topics by name in the interface
 * paper's language, each with its question, no MCQ-only topic (Per-unit tax) on the LQ side, and the
 * MC side still lists the MC questions by the MCQ topics. Picking Tax shows that one question.
 * Pictures go to --out.
 *
 *   npx next dev -p 3841
 *   node scripts/lq-topics-verify.mjs [--url=http://localhost:3841] [--out=/tmp/lq-topics]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3841');
const OUT = opt('out', '/tmp/lq-topics');
const MOCK_PORT = Number(opt('mock-port', '8881'));
const BANK_PORT = Number(opt('bank-port', '8882'));
const BANK = `http://localhost:${BANK_PORT}/`;
mkdirSync(OUT, { recursive: true });
configure({ mock: `http://localhost:${MOCK_PORT}`, bank: BANK });

const VIEWS = [
  { key: 'mac', viewport: { width: 1440, height: 900 } },
  { key: 'ipad', viewport: { width: 1180, height: 820 } },
  { key: 'ipad-portrait', viewport: { width: 820, height: 1180 } },
  { key: 'ipad-split', viewport: { width: 678, height: 820 } },
  { key: 'iphone', viewport: { width: 393, height: 852 }, phone: true },
];

// ---- the teacher's long questions ----

let seq = 0;
// Ids of their own: the base fixture's MC questions are q-1, q-2… (one id = one question in the bank).
const nid = (p = 'lt') => `lt-${p}-${(seq += 1)}`;
const runs = (text) => (text ? [{ text }] : []);
const bi = (en, zh) => ({ en: runs(en), zh: runs(zh) });
const para = (en, zh) => ({ kind: 'paragraph', id: nid(), text: bi(en, zh) });
const part = (tags, en, zh, extra = {}) => ({ id: nid('p'), blocks: [para(en, zh)], marks: 4, tags, ...extra });
const long = (stemEn, stemZh, parts) => ({ id: nid('q'), type: 'structured', blocks: [para(stemEn, stemZh)], parts });
const NOW = '2026-12-10T00:00:00.000Z';
const LONGS = [
  long('The government raises the salaries tax allowance.', '政府提高薪俸稅免稅額。', [part(['I.fiscal', '@lq:tax'], 'Is salaries tax progressive? Explain.', '薪俸稅是否累進稅？試解釋。')]),
  long('The government sets a maximum rent.', '政府設定最高租金。', [part(['C.intervention'], 'Explain the effect on the rental market.', '試解釋對租務市場的影響。')]),
  long('Ann quits her job to study full time.', '安娜辭職全職讀書。', [part(['A.scarcity', '@mcq:opportunity-cost'], 'What is the cost of her studies?', '她讀書的成本是甚麼？')]),
  long('The price of bus fares rises by 10%.', '巴士車費上升 10%。', [part(['C.ped'], 'Calculate the price elasticity of demand.', '計算需求的價格彈性。')]),
  long('Factories pollute a river.', '工廠污染河流。', [part(['E.efficiency'], 'Is the output efficient? Explain.', '產量是否有效率？試解釋。')]),
];
const LQ_PAPER = {
  schemaVersion: 1,
  id: 'lt-long',
  name: 'Long questions 2026',
  title: bi('Long questions 2026', '長題目 2026'),
  instructions: bi('Answer ALL questions.', '回答全部問題。'),
  fonts: { latin: 'Times New Roman', eastAsia: 'PMingLiU' },
  pageSetup: { paper: 'A4', orientation: 'portrait', margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
  header: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  footer: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  questions: LONGS,
  layout: [],
  flow: LONGS.map((q) => ({ type: 'question', id: q.id })),
  createdAt: NOW,
  updatedAt: NOW,
};
const index = JSON.parse(baseSeed['econ-worksheet-index']);
const seed = {
  ...baseSeed,
  'econ-worksheet-index': JSON.stringify([...index, { id: LQ_PAPER.id, title: LQ_PAPER.name, updatedAt: NOW }]),
  [`econ-worksheet:${LQ_PAPER.id}`]: JSON.stringify(LQ_PAPER),
};

// What My questions' LQ rail must say, per language (our LQ topics, `src/model/lqTopics.ts`).
const WANT = {
  '@lq:tax': { en: 'Tax', zh: '稅項' },
  '@lq:government-intervention': { en: 'Government Intervention', zh: '政府干預' },
  '@lq:opportunity-cost': { en: 'Opportunity cost', zh: '機會成本' },
  '@lq:elasticity': { en: 'Elasticity', zh: '彈性' },
};

const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png`, animations: 'disabled' });

async function openPicker(page) {
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Test 3 · Paper 1|測驗三 · 卷一/ }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 30_000 });
  await page.waitForTimeout(800);
  const tab = page.locator('[data-sidebar-tab="write"]');
  if (!(await tab.isVisible())) {
    // u-tctp folds the sidebar into a strip below the page column: tap its Show arrow (k-0833).
    const toggle = page.locator('[data-side-panel-place="strip"] > div > button').first();
    if (await toggle.count()) await toggle.click();
  }
  await tab.click();
  await page.locator('[data-write-panel]').waitFor();
  await page.locator('[data-write-panel] [data-start-pick], [data-write-panel] [data-add-reference]').first().click();
  await page.locator('[data-reference-picker]').waitFor();
}

/** The rail's topic entries: id and visible name, in order (the phone's rail is a bar: opened first). */
async function railTopics(page) {
  const bar = page.locator('[data-my-rail] [data-pastpaper-topic-bar]');
  if ((await bar.isVisible()) && (await bar.getAttribute('aria-expanded')) !== 'true') {
    await bar.click();
    await page.waitForTimeout(300);
  }
  // Topics outside the paper's scope sit folded under their sections (k-0768): open them all.
  const openAll = page.locator('[data-my-rail]').getByRole('button', { name: /^(Open all|全部展開)$/ });
  if (await openAll.isVisible().catch(() => false)) {
    await openAll.click();
    await page.waitForTimeout(300);
  }
  return page.locator('[data-my-rail] [data-pastpaper-topic]').evaluateAll((els) =>
    els.map((el) => ({ id: el.getAttribute('data-pastpaper-topic'), text: el.textContent.replace(/\s+/g, ' ').trim() })),
  );
}

const bank = await startBank(BANK_PORT, BANK);
const mock = await startMockServer(MOCK_PORT);
const browser = await chromium.launch({ channel: 'chrome' });

try {
  for (const ui of ['en', 'zh-HK']) {
    const lang = ui === 'en' ? 'en' : 'zh';
    for (const view of VIEWS) {
      const tag = `${view.key}-${lang}`;
      const { context, page, errors } = await newPage(browser, { ui, paper: lang, seed, viewport: view.viewport, bank: BANK });

      await check(`${tag}: My questions → LQ lists our LQ topics`, async () => {
        await openPicker(page);
        await page.locator('[data-picker-source="mine"]').click();
        await page.locator('[data-picker-kind="lq"]').click();
        await page.locator('[data-my-rail] [data-pastpaper-topics]').waitFor();
        await page.waitForTimeout(1000);
        await shot(page, `mine-lq-${tag}`);
        const topics = await railTopics(page);
        await shot(page, `mine-lq-${tag}-rail`);
        const ids = topics.map((t) => t.id);
        for (const [id, name] of Object.entries(WANT)) {
          let row = topics.find((t) => t.id === id);
          if (!row) {
            // A narrow rail keeps other sections folded with no Open all: find it by name, as a person would.
            const find = page.locator('[data-my-rail] input').first();
            await find.fill(name[lang]);
            await page.waitForTimeout(400);
            row = (await railTopics(page)).find((t) => t.id === id);
            await find.fill('');
          }
          expect(row, `no ${id} on the LQ rail (rail: ${ids.join(', ')})`);
          // A row reads section letter, name, an optional "Not yet" note (the paper is scoped to
          // C.intervention, k-0768), count: "ITax1", "CGovernment InterventionNot yet: …1".
          expect(new RegExp(`^[A-Z]?\\s*${name[lang]}(\\d+$|Not yet|未有)`).test(row.text), `${id} reads "${row.text}", want "${name[lang]}"`);
        }
        expect(!ids.some((id) => id?.startsWith('@mcq:')), `an MCQ topic on the LQ rail: ${ids.join(', ')}`);
        expect(!topics.some((t) => /Per-unit tax|從量稅/.test(t.text)), 'an MCQ-only topic on the LQ rail');
        // Each question's card names its LQ topic (the shared-code one: still to pick).
        if (view.phone) await page.locator('[data-my-rail] [data-pastpaper-topic=""]').first().click();
        const cards = await page.locator('[data-my-card]').evaluateAll((els) => els.map((el) => el.textContent.replace(/\s+/g, ' ')));
        const lines = { 'salaries tax|薪俸稅': '@lq:tax', 'maximum rent|最高租金': '@lq:government-intervention', 'quits her job|辭職': '@lq:opportunity-cost', 'bus fares|巴士車費': '@lq:elasticity' };
        for (const [text, id] of Object.entries(lines)) {
          const card = cards.find((c) => new RegExp(text).test(c));
          expect(card?.includes(WANT[id][lang]), `card ${text.split('|')[0]} reads "${card?.slice(0, 90)}", want ${WANT[id][lang]}`);
        }
        return topics.map((t) => t.text).join(' · ');
      });

      await check(`${tag}: picking Tax shows its one long question`, async () => {
        await railTopics(page); // the phone's rail shut when All topics was picked
        await page.locator('[data-my-rail] [data-pastpaper-topic="@lq:tax"]').first().click();
        await page.waitForTimeout(800);
        await shot(page, `mine-lq-${tag}-tax`);
        const cards = page.locator('[data-my-card]');
        expect((await cards.count()) === 1, `${await cards.count()} cards under Tax`);
        const text = await cards.first().textContent();
        expect(/salaries tax|薪俸稅/.test(text), `the card is "${text.slice(0, 60)}"`);
      });

      await check(`${tag}: My questions → MC still lists MCQ topics`, async () => {
        await page.locator('[data-picker-kind="mc"]').click();
        await page.waitForTimeout(800);
        const topics = await railTopics(page);
        await shot(page, `mine-mc-${tag}`);
        const ids = topics.map((t) => t.id);
        expect(!ids.some((id) => id?.startsWith('@lq:')), `an LQ topic on the MC rail: ${ids.join(', ')}`);
        expect(ids.includes('@mcq:price-ceiling') && ids.includes('@mcq:quota'), `MC rail: ${ids.join(', ')}`);
      });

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
