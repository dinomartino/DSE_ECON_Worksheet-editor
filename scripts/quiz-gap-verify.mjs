import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { startMockServer } from './ai-mock-server.mjs';
import { check, configure, expect, newPage, results, startBankServer } from './studio-verify-kit.mjs';

/**
 * The ✦ Write opener on a topic quiz vs a spread paper (k-0920, u-w6pn), in a browser, at Mac
 * and Windows window sizes, English and 中文 interface: a paper on topic B alone offers a B key
 * point it lacks (B outlined, green, never A), and its ✦ request names that key point; a spread
 * paper still offers its first empty topic (C, outlined orange). Desktop only (u-vhnt).
 *
 *   npx next dev -p 3247
 *   node scripts/quiz-gap-verify.mjs [--url=http://localhost:3247] [--out=/tmp/quiz-gap] [--mock-port=8841] [--bank-port=8842]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3247');
const OUT = opt('out', '/tmp/quiz-gap');
const MOCK_PORT = Number(opt('mock-port', '8841'));
const BANK_PORT = Number(opt('bank-port', '8842'));
mkdirSync(OUT, { recursive: true });
configure({ mock: `http://localhost:${MOCK_PORT}`, bank: `http://localhost:${BANK_PORT}/` });
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const runs = (text) => (text ? [{ text }] : []);
const bi = (en, zh) => ({ en: runs(en), zh: runs(zh) });
let seq = 0;
const nid = () => `qg-${(seq += 1)}`;
const mcq = (tags, stem) => ({
  id: nid(),
  type: 'mcq',
  blocks: [{ kind: 'paragraph', id: nid(), text: bi(stem, stem) }],
  marks: 1,
  options: ['A', 'B', 'C', 'D'].map((o) => ({ id: nid(), text: bi(`Option ${o}`, `選項 ${o}`) })),
  answerIndex: 0,
  tags,
});
const NOW = '2026-12-15T00:00:00.000Z';
const paperOf = (id, name, questions) => ({
  schemaVersion: 1,
  id,
  name,
  title: bi(name, name),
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
});
// The user's case: every question on B (Firms and Production), no B.production-types.
const QUIZ = paperOf('qg-quiz', 'Topic B quiz', [
  mcq(['B.ownership'], 'A sole proprietor has unlimited liability.'),
  mcq(['B.factors'], 'Which is a factor of production?'),
  mcq(['B.costs'], 'Average cost falls when output rises because of'),
  mcq(['B.division-of-labour'], 'Division of labour raises productivity because'),
  mcq(['B.costs'], 'In the short run, a firm’s fixed cost'),
]);
const SPREAD = paperOf('qg-spread', 'Mixed test', [
  mcq(['A.scarcity'], 'Which of the following is a free good?'),
  mcq(['B.ownership'], 'A partnership differs from a sole proprietorship in'),
  mcq(['D.structure'], 'A monopolist sets'),
  mcq(['E.equity'], 'Which policy narrows income inequality?'),
  mcq(['F.national-income'], 'Which is included in GDP?'),
]);
const seed = {
  'econ-worksheet-last-seen-version': VERSION,
  'econ-worksheet-index': JSON.stringify([QUIZ, SPREAD].map((p) => ({ id: p.id, title: p.name, updatedAt: NOW }))),
  ...Object.fromEntries([QUIZ, SPREAD].map((p) => [`econ-worksheet:${p.id}`, JSON.stringify(p)])),
};

const SIZES = [
  ['mac', { width: 1440, height: 900 }],
  ['win', { width: 1366, height: 768 }],
  ['win-hd', { width: 1920, height: 1080 }],
];

async function opener(page, name) {
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 30_000 });
  await page.waitForTimeout(800);
  await page.locator('[data-sidebar-tab="write"]').click();
  await page.locator('[data-write-opener]').waitFor();
}
const cellClass = (page, code) => page.locator(`[data-write-coverage] [data-topic="${code}"]`).getAttribute('class');

const bankServer = await startBankServer(BANK_PORT);
const mockServer = await startMockServer(MOCK_PORT);
const browser = await chromium.launch({ channel: 'chrome' });
const allErrors = [];
try {
  for (const [size, viewport] of SIZES) {
    for (const ui of ['en', 'zh-HK']) {
      const tag = `${size} ${ui}`;
      const { context, page, errors, leaks } = await newPage(browser, { ui, seed, viewport });

      await check(`${tag}: a B-only paper offers B · Types/stages of production, never A`, async () => {
        await opener(page, /Topic B quiz/);
        const gap = page.locator('[data-write-gap]');
        expect((await gap.getAttribute('data-write-gap')) === 'B.production-types', await gap.getAttribute('data-write-gap'));
        expect((await gap.getAttribute('data-write-gap-kind')) === 'keyPoint', 'kind');
        const line = await gap.innerText();
        expect(!/Basic Economic Concepts|基本經濟概念/.test(line), `offers A: ${line}`);
        expect(/border-dashed/.test(await cellClass(page, 'B')) && /bg-ok-soft/.test(await cellClass(page, 'B')), 'B not outlined green');
        expect(!/border-dashed/.test(await cellClass(page, 'A')), 'A still outlined');
        const go = page.locator('[data-write-gap-go]');
        expect(await go.isVisible(), 'no ✦ button');
        const box = await page.locator('[data-write-opener]').boundingBox();
        const goBox = await go.boundingBox();
        expect(goBox.x + goBox.width <= box.x + box.width + 1, 'button overflows the opener');
        await page.screenshot({ path: `${OUT}/${size}-${ui}-quiz.png` });
        return line;
      });

      await check(`${tag}: its ✦ request names the key point`, async () => {
        await page.locator('[data-write-gap-go]').click();
        const log = page.locator('[data-write-panel] [role="log"]');
        await page.waitForFunction(() => !document.querySelector('[data-write-opener]'), null, { timeout: 10_000 });
        await page.waitForTimeout(500);
        const text = await log.innerText();
        expect(/B · (Types\/stages of production|生產的種類\/階段)/.test(text), text.slice(0, 200));
        await page.screenshot({ path: `${OUT}/${size}-${ui}-quiz-sent.png` });
        return text.split('\n').find((l) => /B · /.test(l));
      });
      await context.close();

      const second = await newPage(browser, { ui, seed, viewport });
      await check(`${tag}: a spread paper still offers its first empty topic, C`, async () => {
        await opener(second.page, /Mixed test/);
        const gap = second.page.locator('[data-write-gap]');
        expect((await gap.getAttribute('data-write-gap')) === 'C', await gap.getAttribute('data-write-gap'));
        expect((await gap.getAttribute('data-write-gap-kind')) === 'topic', 'kind');
        expect(/bg-warn-soft/.test(await cellClass(second.page, 'C')), 'C not orange');
        await second.page.screenshot({ path: `${OUT}/${size}-${ui}-spread.png` });
        return gap.innerText();
      });
      allErrors.push(...errors, ...second.errors, ...leaks.map((l) => `leak ${l}`), ...second.leaks.map((l) => `leak ${l}`));
      await second.context.close();
    }
  }
  await check('no page errors, nothing sent outside the mock', async () => {
    expect(allErrors.length === 0, allErrors.join(' | '));
  });
} finally {
  await browser.close();
  bankServer.close();
  mockServer.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed · pictures in ${OUT}`);
process.exit(failed.length ? 1 : 0);
