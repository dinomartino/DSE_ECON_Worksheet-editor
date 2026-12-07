import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
import { startMockServer } from './ai-mock-server.mjs';
import { check, configure, expect, newPage, results } from './studio-verify-kit.mjs';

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
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

// ---- the bank: every MCQ topic, three questions each ----

const source = readFileSync(new URL('../src/model/mcqTopics.ts', import.meta.url), 'utf8');
const TOPICS = [...source.matchAll(/\{ key: '([^']+)', en: '([^']*)', zh: '([^']*)', edb: \[([^\]]*)\] \}/g)].map(([, id, en, zh, edb], i) => ({
  id,
  title: { en, zh },
  file: `topics/${id}.json`,
  questions: 3,
  order: i,
  syllabus: [...edb.matchAll(/'([^']+)'/g)].map((m) => m[1]),
}));
const runs = (text) => (text ? [{ text }] : []);
const bi = (en, zh) => ({ en: runs(en), zh: runs(zh) });
const question = (topic, n, tag) => ({
  id: `pp-${topic.id}-${n}`,
  type: 'mcq',
  blocks: [{ kind: 'paragraph', id: `pp-${topic.id}-${n}-b`, text: bi(`${topic.title.en}: which of the following is correct? (${n})`, `${topic.title.zh}：以下哪項正確？（${n}）`) }],
  marks: 1,
  options: ['A', 'B', 'C', 'D'].map((l, i) => ({ id: `pp-${topic.id}-${n}-o${i}`, text: bi(`Statement ${l}`, `陳述 ${l}`) })),
  answerIndex: 0,
  tags: [...topic.syllabus.filter((c) => c.includes('.')), tag],
  lineage: { rootId: `pp:${tag}` },
});
const topicDoc = (topic, i) => {
  const questions = [1, 2, 3].map((n) => question(topic, n, `DSE${2012 + ((i + n) % 13)}/P1/Q${(i % 40) + n}`));
  return { v: 3, id: `pp-bank-${topic.id}`, kind: 'bank', name: topic.title.en, title: bi(topic.title.en, topic.title.zh), questions, layout: [], flow: questions.map((q) => ({ type: 'question', id: q.id })), createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
};
const DOCS = new Map(TOPICS.map((t, i) => [t.id, topicDoc(t, i)]));
const plain = (q, side) => [q.blocks[0].text[side], ...q.options.map((o) => o.text[side])].map((r) => r.map((x) => x.text).join('')).join(' ');
const MANIFEST = {
  version: 1,
  enabled: true,
  questions: TOPICS.length * 3,
  topics: TOPICS,
  search: { version: 1, questions: [...DOCS.entries()].flatMap(([id, d]) => d.questions.map((q) => ({ topic: id, source: q.tags.at(-1), en: plain(q, 'en'), zh: plain(q, 'zh'), pictures: 0 }))) },
};
function startBank(port) {
  const server = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const path = new URL(req.url, BANK).pathname;
    if (path === '/manifest.json') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(MANIFEST));
    const topic = path.match(/^\/topics\/(.+)\.json$/);
    if (topic && DOCS.has(topic[1])) return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(DOCS.get(topic[1])));
    res.writeHead(404).end('not found');
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

// ---- the teacher's papers: one scoped to elasticity, government intervention and fiscal policy ----

let seq = 0;
const nid = (p = 'rs') => `${p}-${(seq += 1)}`;
const mcq = (tags, en, zh) => ({
  id: nid('q'),
  type: 'mcq',
  blocks: [{ kind: 'paragraph', id: nid(), text: bi(en, zh) }],
  marks: 1,
  options: ['A', 'B', 'C', 'D'].map((l) => ({ id: nid(), text: bi(`Option ${l}`, `選項 ${l}`) })),
  answerIndex: 0,
  tags,
});
const NOW = '2026-12-07T00:00:00.000Z';
const paperDoc = (id, name, zh, questions, extra = {}) => ({
  schemaVersion: 1,
  id,
  name,
  title: bi(name, zh),
  instructions: bi('Answer ALL questions.', '回答全部問題。'),
  fonts: { latin: 'Times New Roman', eastAsia: 'PMingLiU' },
  pageSetup: { paper: 'A4', orientation: 'portrait', margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
  header: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  footer: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  questions,
  layout: [],
  flow: questions.map((q) => ({ type: 'question', id: q.id })),
  createdAt: NOW,
  updatedAt: NOW,
  ...extra,
});
const SCOPE = ['C.ped', 'C.intervention', 'I.fiscal'];
const SCOPED = paperDoc(
  'rs-scoped',
  'Test 3 · Paper 1',
  '測驗三 · 卷一',
  [
    mcq(['C.ped'], 'A 10% rise in price lowers quantity demanded by 5%. Demand is', '價格上升 10%，需求量下跌 5%。需求'),
    mcq(['C.ped'], 'Which makes demand more price elastic?', '以下哪項令需求更富價格彈性？'),
    mcq(['I.fiscal'], 'Which tax is progressive?', '以下哪項稅屬累進稅？'),
  ],
  { topicScope: SCOPE },
);
const ALL = paperDoc('rs-all', 'Mock 2026 · Paper 1', '模擬試 2026 · 卷一', [mcq(['A.scarcity'], 'Which of the following is a free good?', '以下哪項是免費物品？')]);
const QUIZ = paperDoc('rs-quiz', 'Quiz bank', '小測題庫', [
  mcq(['C.intervention', '@mcq:price-ceiling'], 'A price ceiling below equilibrium leads to', '低於均衡價格的價格上限會導致'),
  mcq(['C.intervention', '@mcq:quota'], 'A quota on imports will', '進口配額會'),
  mcq(['J.trade'], 'Hong Kong exports more when', '香港出口增加，當'),
  mcq(['H.money'], 'Which is a function of money?', '以下哪項是貨幣的功能？'),
  mcq(['B.factors'], 'Which is a factor of production?', '以下哪項是生產要素？'),
]);
const DOCS_SEED = [SCOPED, ALL, QUIZ];
const seed = {
  'econ-worksheet-last-seen-version': VERSION,
  'econ-worksheet-index': JSON.stringify(DOCS_SEED.map((d) => ({ id: d.id, title: d.name, updatedAt: d.updatedAt }))),
  ...Object.fromEntries(DOCS_SEED.map((d) => [`econ-worksheet:${d.id}`, JSON.stringify(d)])),
};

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
    // Narrow windows fold the sidebar behind a button.
    const toggle = page.locator('[data-sidebar-toggle], [data-inspector-toggle], button[aria-controls="inspector"]').first();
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
  { key: 'ipad-split', viewport: { width: 678, height: 820 } },
  { key: 'iphone', viewport: { width: 390, height: 844 } },
];

const bank = await startBank(BANK_PORT);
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
