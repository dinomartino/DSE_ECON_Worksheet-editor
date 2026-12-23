import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { NEWS_CREDIT, startMockServer } from './ai-mock-server.mjs';
import { check, configure, expect, newPage, results, startBankServer } from './studio-verify-kit.mjs';

/**
 * A data-response question in the ✦ Write chat (k-1029): "Write a DRQ…" is read as a DRQ plan,
 * Go plans it, the plan card is edited, Write writes it, a change in words touches only what it names (k-1037), the DRQ card shows the question, its
 * marking scheme and Sources & facts with every warning, Accept puts it on the paper as one undo
 * step with the AI-made label, and the .docx holds it. On the paper it is still changed in words (k-1058): the new
 * version waits on its card, Put it in changes only what it touched (one ⌘Z), after reopening too, and a changed
 * news figure is marked in its Source's credit. English and 中文 at the four desktop sizes.
 * Nothing real is reached: the AI is `ai-mock-server.mjs` with the made-up ferry DRQ.
 *
 *   npm run build && python3 -m http.server 3429 -d out     (a dev server is slow with several browsers)
 *   node scripts/drq-chat-verify.mjs [--url=http://localhost:3429] [--out=/tmp/drq-chat] [--mock-port=8871] [--bank-port=8872] [--widths=1920,1024]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3429');
const OUT = opt('out', '/tmp/drq-chat');
const MOCK_PORT = Number(opt('mock-port', '8871'));
const BANK_PORT = Number(opt('bank-port', '8872'));
configure({ mock: `http://localhost:${MOCK_PORT}`, bank: `http://localhost:${BANK_PORT}/` });
mkdirSync(OUT, { recursive: true });
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const FERRY = JSON.parse(readFileSync(new URL('../src/test/fixtures/drq-ferry.json', import.meta.url), 'utf8'));

/** What the mock's change makes of (c) (`ai-mock-server.mjs:drqEditReply`). */
const CHANGED_C = 'Explain why villagers still take the ferry.';

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
  { width: 1024, height: 700 },
].filter((s) => opt('widths', '') === '' || opt('widths', '').split(',').includes(String(s.width)));

const bi = (en, zh) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const NOW = '2026-12-23T00:00:00.000Z';
const PAPER = {
  schemaVersion: 1,
  id: 'drq-verify',
  name: 'DRQ verify',
  title: bi('DRQ verify', '資料回應題測試'),
  instructions: bi('Answer ALL questions.', '回答全部問題。'),
  fonts: { latin: 'Times New Roman', eastAsia: 'PMingLiU' },
  pageSetup: { paper: 'A4', orientation: 'portrait', margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
  header: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  footer: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  questions: [
    {
      id: 'lq1',
      type: 'structured',
      blocks: [{ kind: 'paragraph', id: 'lq1-b', text: bi('A town sets a rent ceiling on flats.', '某市鎮為住宅單位設定租金上限。') }],
      parts: [{ id: 'lq1-a', blocks: [{ kind: 'paragraph', id: 'lq1-ab', text: bi('Explain why a shortage arises.', '解釋為何會出現短缺。') }], marks: 3, answerSpace: 4 }],
    },
  ],
  layout: [],
  flow: [{ type: 'question', id: 'lq1' }],
  createdAt: NOW,
  updatedAt: NOW,
};
const seed = {
  'econ-worksheet-last-seen-version': VERSION,
  'econ-worksheet-index': JSON.stringify([{ id: PAPER.id, title: PAPER.name, updatedAt: NOW }]),
  [`econ-worksheet:${PAPER.id}`]: JSON.stringify(PAPER),
};

const stored = (page) => page.evaluate((id) => JSON.parse(localStorage.getItem(`econ-worksheet:${id}`) ?? '{}').questions ?? [], PAPER.id);
async function savedCount(page, n) {
  for (let i = 0; i < 120; i += 1) {
    if ((await stored(page)).length === n) return;
    await page.waitForTimeout(250);
  }
  throw new Error(`the paper holds ${(await stored(page)).length} questions, not ${n}`);
}
/** Nothing in the panel is cut off or scrolls sideways. */
async function fits(page, selector) {
  const over = await page.locator(selector).first().evaluate((el) => ({ card: el.scrollWidth - el.clientWidth, page: document.documentElement.scrollWidth - window.innerWidth }));
  expect(over.card <= 1 && over.page <= 1, `${selector} is ${over.card}px too wide, the page ${over.page}px`);
}

async function run(browser, viewport, ui) {
  const en = ui === 'en';
  const tag = `${viewport.width}-${en ? 'en' : 'zh'}`;
  const full = viewport.width === 1440;
  const { context, page, leaks, errors } = await newPage(browser, { ui, viewport, seed, paper: 'bilingual' });
  // Chrome's save picker would take the .docx out of Playwright's reach: a plain download instead.
  await context.addInitScript(() => {
    delete window.showSaveFilePicker;
  });
  context.setDefaultTimeout(60_000); // the machine is often shared
  const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
  // A step that fails leaves the later ones nothing to act on: they say so at once.
  let broken = false;
  const step = (name, fn) =>
    check(`${tag}: ${name}`, async () => {
      if (broken) throw new Error('not reached: an earlier step failed');
      try {
        return await fn();
      } catch (e) {
        broken = true;
        await shot('debug').catch(() => {});
        throw e;
      }
    });
  const plan = page.locator('[data-drq-plan]').first();
  const card = page.locator('[data-drq-draft]').first();
  try {
    await step('"Write a DRQ" is read as a DRQ and planned', async () => {
      await page.goto(APP, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /DRQ verify/ }).first().click();
      await page.waitForSelector('#print-root .paper', { timeout: 30_000 });
      const tab = page.locator('[data-sidebar-tab="write"]');
      if (!(await tab.isVisible())) await page.getByRole('button', { name: en ? /Show sidebar/ : /顯示側欄/ }).first().click();
      await tab.click();
      const input = page.locator('[data-write-panel] [data-chat-input]');
      // At one size it is described, not named: the AI reader says it is a DRQ (k-1037), so its card waits for Go.
      const described = viewport.width === 1366;
      if (described) await input.fill(en ? 'Write a question with four sources on a ferry fare rise, then an essay on two policies' : '用四項資料出一條題，關於渡輪加價，最後比較兩項策略');
      else await input.fill(en ? 'Write a new DRQ on a ferry fare rise' : '出一條新的 DRQ，關於渡輪加價');
      await page.locator('[data-write-panel] [data-chat-send]').click();
      const go = page.locator('[data-plan-go]');
      await go.or(plan).first().waitFor();
      if (described) await go.waitFor();
      if (await go.isVisible()) {
        expect((await page.locator('[data-plan-kind-option="drq"]').getAttribute('aria-pressed')) === 'true', 'DRQ is not the picked kind');
        await shot('1-read');
        await go.click();
      }
      await plan.waitFor();
    });

    await step('the plan card: sources, parts, key points, marks; an edit is kept', async () => {
      expect((await plan.locator('[data-drq-row^="source:"]').count()) === FERRY.plan.sources.length, 'a source is missing');
      await fits(page, '[data-drq-plan]');
      await shot('2-plan');
      const row = plan.locator('[data-drq-row="parts:0"]');
      await row.locator('button').first().click();
      const marks = row.locator('[data-drq-field="marks"]');
      const was = Number(await plan.locator('[data-drq-total]').getAttribute('data-drq-total'));
      const before = Number(await marks.inputValue());
      await marks.fill(String(before + 1));
      await marks.press('Enter');
      await plan.locator(`[data-drq-total="${was + 1}"]`).waitFor();
      await fits(page, '[data-drq-plan]');
      await shot('3-plan-edit');
      await marks.fill(String(before));
      await marks.press('Enter');
      await plan.locator(`[data-drq-total="${was}"]`).waitFor();
      await row.locator('[data-drq-row-done]').click();
    });

    await step('Write gives the DRQ card: question, marking scheme, Sources & facts, warnings', async () => {
      await plan.locator('[data-drq-write]').click();
      await card.waitFor({ timeout: 30_000 });
      await card.scrollIntoViewIfNeeded();
      await page.waitForTimeout(600);
      await shot('4-card');
      for (const t of ['scheme', 'facts', 'print']) {
        await card.locator(`[data-drq-tab="${t}"]`).click();
        await page.waitForTimeout(300);
        await fits(page, '[data-drq-draft]');
        if (t !== 'print') await shot(`5-${t}`);
        if (t === 'facts') expect((await card.locator('[data-drq-source]').count()) === FERRY.draft.sources.length, 'Sources & facts misses a source');
      }
    });

    await step('a change in words touches what it names, and says what else moved (k-1037)', async () => {
      const input = page.locator('[data-write-panel] [data-chat-input]');
      await input.fill(en ? 'Make (c) of Q2 plainer' : '把 Q2 的 (c) 改寫得淺白一點');
      await page.locator('[data-write-panel] [data-chat-send]').click();
      const go = page.locator('[data-plan-go]');
      const said = page.locator('[data-drq-places]').last();
      await go.or(said).first().waitFor();
      if (await go.isVisible()) await go.click();
      await said.waitFor();
      expect((await said.getAttribute('data-drq-places')) === '1' && (await said.getAttribute('data-drq-also')) === '1', await said.innerText());
      await said.scrollIntoViewIfNeeded();
      await shot('5-changed');
      return said.innerText();
    });

    await step('a warning reads in the interface language alone (k-1037)', async () => {
      const notes = await card.locator('[data-drq-note]').allInnerTexts();
      expect(notes.length > 0, 'no warning to read');
      for (const n of notes) expect(/[\u4e00-\u9fff]/.test(n) === !en, n);
      return notes[0];
    });

    await step('Accept puts it on the paper as one undo step, with the AI-made label', async () => {
      await card.locator('[data-drq-accept]').click();
      await savedCount(page, 2);
      await page.locator('[data-testid="ai-made-chip"]').first().waitFor();
      await page.waitForTimeout(500);
      await shot('6-accepted');
      await page.locator('#print-root').hover();
      await page.keyboard.press('Control+z');
      await savedCount(page, 1);
      await card.locator('[data-drq-accept]').waitFor();
      await card.locator('[data-drq-accept]').click();
      await savedCount(page, 2);
    });

    const ask = async (words, n) => {
      const input = page.locator('[data-write-panel] [data-chat-input]');
      await input.fill(words);
      await page.locator('[data-write-panel] [data-chat-send]').click();
      const go = page.locator('[data-plan-go]');
      const version = card.locator(`[data-drq-version="${n}"]`);
      await go.or(version).first().waitFor();
      if (await go.isVisible()) await go.click();
      await version.waitFor();
      await page.waitForTimeout(500);
    };
    const drqNow = async (p = page) => (await stored(p)).find((q) => q.id !== 'lq1');
    const becomes = async (test, what, p = page) => {
      for (let i = 0; i < 80; i += 1) {
        if (test(JSON.stringify(await drqNow(p)))) return;
        await p.waitForTimeout(250);
      }
      throw new Error(`the paper never had ${what}`);
    };

    await step('on the paper, its card says any part can be changed by typing, and Change… names the question (k-1058)', async () => {
      const help = card.locator('[data-drq-change-help]');
      await help.scrollIntoViewIfNeeded();
      const words = await help.innerText();
      expect(/\(d\)/.test(words) && (en ? /line chart/ : /折線圖/).test(words), words);
      await card.locator('[data-drq-change]').click();
      const chip = page.locator('[data-draft-chip]');
      expect((en ? /Q2/ : /第 2 題/).test(await chip.innerText()), await chip.innerText());
      await fits(page, '[data-drq-draft]');
      await shot('7-change-help');
      return words;
    });

    await step('two changes on the paper wait on the card, then go in as one ⌘Z; the rest is untouched (k-1058)', async () => {
      const was = await drqNow();
      await ask(en ? 'Turn Source B of Q2 into a line chart' : '把 Q2 的資料B改為折線圖', 3);
      await ask(en ? 'Make (d) of Q2 plainer' : '把 Q2 的 (d) 改寫得淺白一點', 4);
      expect(JSON.stringify(await drqNow()) === JSON.stringify(was), 'the paper changed before Put it in');
      const put = card.locator('[data-drq-put-in]');
      await put.scrollIntoViewIfNeeded();
      expect(await card.locator('[data-drq-undo-change]').isVisible(), 'no Undo this change');
      expect((await page.locator('[data-chat-now]').getAttribute('data-chat-now')) === 'wait', 'the Now line says nothing waits');
      expect((await card.locator('[data-drq-note="nearCopy"]').count()) === 0, 'it is called a copy of itself');
      await fits(page, '[data-drq-draft]');
      await shot('8-waits');
      await put.click();
      await becomes((q) => q.includes('more elastic demand') && q.includes('"kind":"line"'), 'the change');
      const now = await drqNow();
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      expect([0, 1, 2, 4].every((i) => same({ ...now.parts[i], answerSpace: 0 }, { ...was.parts[i], answerSpace: 0 })), 'another part changed');
      expect(now.blocks.every((b, i) => i === 2 || same(b, was.blocks[i])), 'another Source changed');
      await put.waitFor({ state: 'detached' });
      await card.locator('[data-drq-jump]').click();
      await page.waitForTimeout(900);
      await shot('9-put-in');
      await page.locator('#print-root').hover();
      await page.keyboard.press('Control+z');
      await becomes((q) => !q.includes('more elastic demand') && !q.includes('"kind":"line"'), 'the change undone');
      await put.waitFor();
      await put.click();
      await becomes((q) => q.includes('more elastic demand'), 'the change again');
    });

    if (full) {
      await step('closed and opened again, a DRQ from the news: a changed figure is marked in its credit (k-1058)', async () => {
        await page.waitForTimeout(1500);
        const state = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith('econ-worksheet') || k === 'econgen.paperChats.v1')));
        // The same DRQ as if it had come from a report: its fare a confirmed fact, its table credited to the paper.
        const chats = JSON.parse(state['econgen.paperChats.v1']);
        const drq = chats.flatMap((c) => c.turns).find((t) => t.drq).drq;
        drq.news = [{ text: 'The adult ferry fare was $20 in 2023 and $25 in 2024.', outlet: 'Harbour Daily', date: '2024-05-01' }];
        for (const v of drq.versions) for (const d of [v.draft, v.paper?.base].filter(Boolean)) {
          d.facts[0] = { ...d.facts[0], origin: 'article', from: 'Harbour Daily, 1 May 2024' };
          d.sources[0].credit = NEWS_CREDIT;
        }
        state['econgen.paperChats.v1'] = JSON.stringify(chats);
        const doc = JSON.parse(state[`econ-worksheet:${PAPER.id}`]);
        doc.questions[1].blocks[1].footnote = { en: [{ text: NEWS_CREDIT.en }], zh: [{ text: NEWS_CREDIT.zh }] };
        state[`econ-worksheet:${PAPER.id}`] = JSON.stringify(doc);
        const again = await newPage(browser, { ui, viewport, seed: state, paper: 'bilingual' });
        try {
          const p = again.page;
          await p.goto(APP, { waitUntil: 'networkidle' });
          await p.getByRole('button', { name: /DRQ verify/ }).first().click();
          await p.waitForSelector('#print-root .paper', { timeout: 30_000 });
          await p.locator('[data-sidebar-tab="write"]').click();
          const c = p.locator('[data-drq-draft]').first();
          await c.locator('[data-drq-change]').click();
          await p.locator('[data-write-panel] [data-chat-input]').fill(en ? 'Make the 2024 fare in Source A of Q2 $30' : '把 Q2 資料A的2024年票價改為$30');
          await p.locator('[data-write-panel] [data-chat-send]').click();
          const go = p.locator('[data-plan-go]');
          const put = c.locator('[data-drq-put-in]');
          await go.or(put).first().waitFor();
          if (await go.isVisible()) await go.click();
          await put.waitFor();
          await c.locator('[data-drq-note="changed"]').waitFor();
          await c.scrollIntoViewIfNeeded();
          await p.waitForTimeout(500);
          await p.screenshot({ path: `${OUT}/${tag}-10-news-changed.png` });
          await put.click();
          await becomes((q) => q.includes('figures changed for this exercise') && q.includes('數字經改動') && q.includes('= 50%'), 'the marked credit', p);
          await c.locator('[data-drq-jump]').click();
          await p.waitForTimeout(900);
          await p.screenshot({ path: `${OUT}/${tag}-11-news-page.png` });
          expect(again.leaks.length === 0 && again.errors.length === 0, [...again.leaks, ...again.errors].join(' | '));
        } finally {
          await again.context.close();
        }
      });
      await step('the .docx holds every part and no editor chrome', async () => {
        await page.getByRole('button', { name: en ? /Export…/ : /匯出…/ }).first().click();
        await page.waitForTimeout(700);
        const download = page.waitForEvent('download');
        await page.getByRole('dialog').getByRole('button', { name: en ? /^Export \.docx/ : /匯出 \.docx/ }).last().click();
        const file = join(OUT, `${tag}.docx`);
        await (await download).saveAs(file);
        const xml = spawnSync('unzip', ['-p', file, 'word/document.xml'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout ?? '';
        const text = xml.replace(/<[^>]+>/g, '').replaceAll('&apos;', "'").replaceAll('&amp;', '&');
        // (c) as the change left it: the version on the card is the one that is accepted.
        const parts = FERRY.draft.parts.map((p, i) => (i === 2 ? CHANGED_C : i === 3 ? 'Explain which of the two has the more elastic demand.' : p.text.en));
        for (const p of parts) expect(text.includes(p.slice(0, 30)), `the .docx misses "${p.slice(0, 40)}"`);
        for (const chrome of ['AI-made', 'Sources & facts', 'Try again', 'Put it in', '資料與事實']) expect(!text.includes(chrome), `the .docx holds "${chrome}"`);
        return `${text.length} characters`;
      });
    }
    await step('nothing reached a real AI provider; no page errors', async () => {
      expect(leaks.length === 0, `reached ${leaks.join(', ')}`);
      expect(errors.length === 0, errors.join(' | '));
    });
  } finally {
    await context.close();
  }
}

const bankServer = await startBankServer(BANK_PORT);
const mockServer = await startMockServer(MOCK_PORT);
const browser = await chromium.launch({ channel: 'chrome' });
const jobs = SIZES.flatMap((v) => ['en', 'zh-HK'].map((ui) => [v, ui]));
try {
  // The first one alone (the dev server compiles), the rest two at a time.
  await run(browser, ...jobs.shift());
  await Promise.all([0, 1].map(async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await run(browser, ...j); }));
} finally {
  await browser.close();
  bankServer.close();
  mockServer.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed; screenshots in ${OUT}`);
process.exit(failed ? 1 : 0);
