import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { startMockServer } from './ai-mock-server.mjs';
import { check, configure, expect, newPage, results, startBankServer } from './studio-verify-kit.mjs';

/**
 * Past chats in the ✦ Write panel (k-0817): a paper with three saved chats opens on the newest;
 * "Past chats" lists them (newest first, the open one marked), a click reopens one, the control is
 * off while a run goes, delete asks first and lands on the paper's newest. Checked on a Mac
 * (EN and 中文), a small Windows laptop (1366×768) and a narrow desktop window (1024×700): rows and buttons at least 44 px, nothing
 * wider than the window. Also Delete all chats for this paper (confirm, count, blank chat after)
 * and Settings → AI → Delete all chat history on this computer (both saved lists and the
 * picture store emptied, the panel left on a blank chat). The AI is the mock; nothing real is reached.
 *
 *   npm run dev -- -p 3217
 *   node scripts/past-chats-verify.mjs [--url=http://localhost:3217] [--out=/tmp/past-chats]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3217');
const OUT = opt('out', '/tmp/past-chats');
const MOCK_PORT = Number(opt('mock-port', '8841'));
const BANK_PORT = Number(opt('bank-port', '8842'));
const MOCK = `http://localhost:${MOCK_PORT}`;
const BANK = `http://localhost:${BANK_PORT}/`;
mkdirSync(OUT, { recursive: true });
configure({ mock: MOCK, bank: BANK });
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

// ---- an invented Paper 1 with six tagged MC questions (topics A, B, D, E, F: no C) ----

const runs = (text) => (text ? [{ text }] : []);
const bi = (en, zh) => ({ en: runs(en), zh: runs(zh) });
let seq = 0;
const nid = () => `pv-${(seq += 1)}`;
const mcq = (tag, en, zh, options, key) => ({
  id: nid(),
  type: 'mcq',
  blocks: [{ kind: 'paragraph', id: nid(), text: bi(en, zh) }],
  marks: 1,
  options: options.map(([oe, oz]) => ({ id: nid(), text: bi(oe, oz) })),
  answerIndex: key,
  tags: [tag],
});
const QUESTIONS = [
  mcq('A.scarcity', 'Which of the following is a free good?', '以下哪項是免費物品？', [['Sea water in the ocean', '海洋中的海水'], ['A free newspaper', '免費報章'], ['Public library books', '公共圖書館的書'], ['Free school lunch', '免費學校午餐']], 0),
  mcq('B.firms', 'A sole proprietorship differs from a partnership in that the owner', '獨資企業與合夥企業的分別在於東主', [['has unlimited liability.', '負無限債務責任。'], ['bears all the profit and loss alone.', '獨自承擔所有盈虧。'], ['must register with the government.', '必須向政府登記。'], ['can raise capital by issuing shares.', '可發行股票集資。']], 1),
  mcq('D.gdp', 'Which of the following is included in Hong Kong’s GDP?', '以下哪項計算在香港的本地生產總值內？', [['Pocket money from parents', '父母給的零用錢'], ['A new flat built this year', '今年興建的新樓宇'], ['Buying second-hand cars', '購買二手汽車'], ['Old age allowance', '高齡津貼']], 1),
  mcq('E.money', 'If the required reserve ratio is 20%, the maximum banking multiplier is', '若法定儲備比率為 20%，最大的銀行體系貨幣乘數為', [['2', '2'], ['4', '4'], ['5', '5'], ['20', '20']], 2),
  mcq('F.trade', 'If a country’s currency depreciates, its exports will become', '若一國貨幣貶值，其出口貨品會變得', [['more expensive to foreigners.', '對外國人來說更貴。'], ['cheaper to foreigners.', '對外國人來說更便宜。'], ['less competitive.', '更缺乏競爭力。'], ['unchanged in price abroad.', '在外國的價格不變。']], 1),
  mcq('A.ppc', 'A point inside a production possibility frontier shows that', '生產可能曲線以內的一點表示', [['resources are not fully employed.', '資源沒有被全面使用。'], ['the economy grows.', '經濟增長。'], ['output is unattainable.', '產量無法達到。'], ['opportunity cost is zero.', '機會成本為零。']], 0),
];
const NOW = '2026-11-23T00:00:00.000Z';
const PAPER = {
  schemaVersion: 1,
  id: 'pv-paper',
  name: 'Mock 2026 · Paper 1',
  title: bi('Mock 2026 · Paper 1', '模擬試 2026 · 卷一'),
  instructions: bi('Answer ALL questions.', '回答全部問題。'),
  fonts: { latin: 'Times New Roman', eastAsia: 'PMingLiU' },
  pageSetup: { paper: 'A4', orientation: 'portrait', margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
  header: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  footer: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  questions: QUESTIONS,
  layout: [],
  flow: QUESTIONS.map((q) => ({ type: 'question', id: q.id })),
  createdAt: NOW,
  updatedAt: NOW,
};
const seed = {
  'econ-worksheet-last-seen-version': VERSION,
  'econ-worksheet-index': JSON.stringify([{ id: PAPER.id, title: PAPER.name, updatedAt: NOW }]),
  [`econ-worksheet:${PAPER.id}`]: JSON.stringify(PAPER),
};

// ---- helpers ----

const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });
/** Wait, and on a timeout keep a picture of what the page showed. */
const waitOr = (page, locator, name, timeout = 20_000) =>
  locator.waitFor({ timeout }).catch(async (e) => {
    await shot(page, `debug-${name}`);
    throw new Error(`${name}: ${e.message.split('\n')[0]}`);
  });
const ghosts = (page) => page.locator('#print-root [data-ai-ghost]');
const ready = (page) => page.locator('#print-root [data-ai-ghost-status="ok"], #print-root [data-ai-ghost-status="look"]');
const questionCount = (page) => page.evaluate((id) => JSON.parse(localStorage.getItem(`econ-worksheet:${id}`) ?? '{}').questions?.length ?? 0, PAPER.id);

async function openPaper(page, name = /Mock 2026 · Paper 1/) {
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 30_000 });
  await page.waitForTimeout(1200);
}
const openWrite = async (page) => {
  await page.locator('[data-sidebar-tab="write"]').click();
  await page.locator('[data-write-panel]').waitFor();
};
/** The ⚙ options' "How many" buttons (1, 3, 5), pressed state included. */
const countButtons = (page) => page.locator('[data-write-panel] [data-chat-settings-pop] button[aria-pressed]');
/** Pick how many questions a request writes, in the panel's ⚙ options; returns the pressed count before. */
async function chooseCount(page, n) {
  await page.locator('[data-write-panel] [data-chat-settings]').click();
  await page.locator('[data-write-panel] [data-chat-settings-pop]').waitFor();
  const before = await countButtons(page).evaluateAll((els) => els.find((el) => /^[0-9]+$/.test(el.textContent.trim()) && el.getAttribute('aria-pressed') === 'true')?.textContent.trim());
  await countButtons(page).getByText(String(n), { exact: true }).click();
  await page.keyboard.press('Escape');
  await page.locator('[data-write-panel] [data-chat-settings-pop]').waitFor({ state: 'detached', timeout: 2000 });
  return before;
}
/** Saved: the autosave has written the paper (it waits a moment after an edit). */
const saved = async (page, n) => {
  for (let i = 0; i < 40; i += 1) {
    if ((await questionCount(page)) === n) return true;
    await page.waitForTimeout(250);
  }
  return false;
};

// ---- the run ----

const chatOf = (id, at, text) => ({
  v: 1, id, createdAt: at, updatedAt: at, refs: [], paper: PAPER.id, settings: {}, drafts: [],
  turns: [{ id: `${id}-u`, role: 'user', text, refs: [] }],
});
const CHATS = [
  chatOf('c3', '2026-12-03T09:00:00.000Z', 'Write 3 MC on price elasticity of demand'),
  chatOf('c2', '2026-12-02T09:00:00.000Z', 'Harder ones on unit tax'),
  chatOf('c1', '2026-12-01T09:00:00.000Z', 'A very long first request about the circular flow of income and the role of the government, with figures and a diagram for the key'),
];
const seeded = { ...seed, 'econgen.paperChats.v1': JSON.stringify(CHATS) };

const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, ui: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, ui: 'zh-HK' },
  laptop: { viewport: { width: 1366, height: 768 }, ui: 'en' },
  narrow: { viewport: { width: 1024, height: 700 }, ui: 'en' },
};

const bankServer = await startBankServer(BANK_PORT);
const mockServer = await startMockServer(MOCK_PORT);
const browser = await chromium.launch({ channel: 'chrome' });

try {
  for (const [name, device] of Object.entries(DEVICES)) {
    const { context, page, leaks, errors } = await newPage(browser, { ui: device.ui, seed: seeded, slow: 1400 });
    await page.setViewportSize(device.viewport);
    const tag = (s) => `${name}: ${s}`;
    await openPaper(page);
    await openWrite(page).catch(async (e) => {
      await shot(page, `${name}-debug`);
      throw e;
    });
    const list = page.locator('[data-past-chats-list]');
    const button = page.locator('[data-write-past-chats]');

    await check(tag('the panel opens on the newest chat; Past chats is offered'), async () => {
      await button.waitFor({ timeout: 20_000 });
      const text = await page.locator('[data-write-panel]').innerText();
      expect(/elasticity|價格彈性/.test(text), 'newest chat not shown');
      expect((await list.count()) === 0, 'list open by itself');
      await shot(page, `${name}-1-closed`);
    });

    await check(tag('the list shows the paper\'s 3 chats newest first, the open one marked'), async () => {
      await button.click();
      await list.waitFor();
      const ids = await list.locator('[data-past-chat]').evaluateAll((els) => els.map((e) => e.dataset.pastChat));
      expect(ids.join() === 'c3,c2,c1', ids.join());
      expect((await list.locator('[data-current]').getAttribute('data-past-chat')) === 'c3', 'open one not marked');
      await shot(page, `${name}-2-list`);
    });

    await check(tag('buttons and rows are at least 44 px tall; nothing wider than the window'), async () => {
      const boxes = await page.locator('[data-write-past-chats], [data-write-new-chat], [data-past-chat] button').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
      expect(boxes.every((h) => h >= 44), `heights ${boxes.join(',')}`);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(wide <= 0, `page ${wide}px too wide`);
      const row = await list.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(row <= 0, `list ${row}px too wide`);
    });

    await check(tag('a click reopens an earlier chat and closes the list'), async () => {
      await list.locator('[data-past-chat="c2"] button').first().click();
      await list.waitFor({ state: 'detached' });
      const text = await page.locator('[data-write-panel]').innerText();
      expect(/unit tax|從量稅/.test(text) && !/elasticity/.test(text), 'did not switch');
      await shot(page, `${name}-3-reopened`);
      await button.click();
      expect((await list.locator('[data-current]').getAttribute('data-past-chat')) === 'c2', 'mark did not move');
    });

    await check(tag('delete asks first, then removes it; deleting the open chat lands on the newest left'), async () => {
      await list.locator('[data-past-chat="c2"] button[title]').last().click();
      expect((await list.locator('[data-past-chat="c2"]').count()) === 1, 'deleted without asking');
      await list.locator('[data-past-chat="c2"] button[title]').last().click();
      await page.waitForTimeout(300);
      const ids = await list.locator('[data-past-chat]').evaluateAll((els) => els.map((e) => e.dataset.pastChat));
      expect(ids.join() === 'c3,c1', ids.join());
      expect(await page.locator('[data-write-panel]').isVisible(), 'panel vanished');
      expect((await list.locator('[data-current]').getAttribute('data-past-chat')) === 'c3', 'did not land on the newest');
      await shot(page, `${name}-4-deleted`);
    });

    if (name === 'mac') {
      await check(tag('＋ New chat leaves a blank chat and the old one stays in the list; the control is disabled while a run goes'), async () => {
        await page.locator('[data-write-new-chat]').click();
        await page.locator('[data-write-opener]').waitFor();
        await page.locator('[data-write-gap-go]').click();
        await page.waitForTimeout(300);
        expect(await button.isDisabled(), 'enabled during a run');
        expect((await list.count()) === 0, 'list stayed open during a run');
        await page.locator('[data-chat-send]').waitFor({ timeout: 60_000 });
        expect(!(await button.isDisabled()), 'still disabled after the run');
      });
    }

    await check(tag('Delete all chats for this paper asks with the count, then leaves a blank chat'), async () => {
      // History is a toggle: after the ＋ New chat run above the list is closed, so open it first.
      if ((await list.count()) === 0) await button.click();
      await list.waitFor();
      const n = await list.locator('[data-past-chat]').count();
      await list.locator('[data-past-chats-delete-all]').click();
      const confirm = list.locator('[data-past-chats-confirm]');
      await confirm.waitFor();
      const text = await confirm.innerText();
      expect(text.includes(String(n)) && /undo|復原/.test(text), `${n}: ${text}`);
      const heights = await confirm.locator('button').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
      expect(heights.every((h) => h >= 44), `heights ${heights.join(',')}`);
      await shot(page, `${name}-5-delete-all-ask`);
      await confirm.locator('[data-past-chats-delete-all-go]').click();
      await page.locator('[data-write-opener]').waitFor();
      // History always shows since k-0876 step 1 (user-approved design): it stays offered on a blank chat.
      expect((await button.count()) === 1, 'History button missing on a blank chat');
      const left = await page.evaluate(() => JSON.parse(localStorage.getItem('econgen.paperChats.v1') ?? '[]').length);
      expect(left === 0, `${left} saved`);
    });

    await check(tag('Settings → AI → Delete all chat history: both lists and the picture store emptied, the panel stays on a blank chat'), async () => {
      await page.evaluate(
        ({ chats }) =>
          new Promise((resolve, reject) => {
            localStorage.setItem('econgen.studioChats.v1', JSON.stringify(chats.slice(0, 1).map((c) => ({ ...c, paper: undefined }))));
            localStorage.setItem('econgen.paperChats.v1', JSON.stringify(chats.slice(1)));
            const open = indexedDB.open('econ-studio-pictures');
            open.onupgradeneeded = () => open.result.createObjectStore('pictures', { keyPath: 'id' });
            open.onsuccess = () => {
              const tx = open.result.transaction('pictures', 'readwrite');
              tx.objectStore('pictures').put({ id: 'abc-1', dataUrl: 'data:image/png;base64,' + 'A'.repeat(600), savedAt: 1 });
              tx.oncomplete = () => {
                open.result.close();
                resolve(undefined);
              };
              tx.onerror = () => reject(tx.error);
            };
          }),
        { chats: CHATS },
      );
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('#print-root .paper', { timeout: 30_000 }).catch(() => {});
      await page.keyboard.press('Control+,');
      await page.getByRole('tab', { name: /^AI/ }).first().click().catch(() => {});
      const del = page.locator('[data-chat-history-delete]');
      await del.waitFor({ timeout: 20_000 });
      await del.scrollIntoViewIfNeeded();
      expect((await del.evaluate((e) => Math.round(e.getBoundingClientRect().height))) >= 44, 'button under 44 px');
      await del.click();
      const confirm = page.locator('[data-chat-history-confirm]');
      await confirm.waitFor();
      const text = await confirm.innerText();
      expect(/3/.test(text) && /undo|復原/.test(text), text);
      await shot(page, `${name}-6-settings-ask`);
      await page.locator('[data-chat-history-go]').click();
      await page.locator('[role="status"]').filter({ hasText: /deleted|已刪除/ }).waitFor();
      const after = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const lists = ['econgen.studioChats.v1', 'econgen.paperChats.v1'].map((k) => JSON.parse(localStorage.getItem(k) ?? '[]').length);
            const open = indexedDB.open('econ-studio-pictures');
            open.onsuccess = () => {
              const req = open.result.transaction('pictures').objectStore('pictures').count();
              req.onsuccess = () => resolve({ lists, pictures: req.result });
            };
          }),
      );
      expect(after.lists.join() === '0,0' && after.pictures === 0, JSON.stringify(after));
      await shot(page, `${name}-7-settings-done`);
      await page.getByRole('button', { name: /^(Done|完成)$/ }).click();
      await page.waitForTimeout(400);
      await openPaper(page);
      await openWrite(page);
      await page.locator('[data-write-opener]').waitFor({ timeout: 10_000 });
      // History always shows since k-0876 step 1: still there, with nothing saved to list.
      expect((await page.locator('[data-write-past-chats]').count()) === 1, 'History button missing after deleting everything');
    });

    await check(tag('nothing reached a real provider, and no errors'), async () => {
      expect(leaks.length === 0, `reached ${leaks[0]}`);
      expect(errors.length === 0, errors[0]);
    });
    await context.close();
  }
} finally {
  await browser.close();
  bankServer.close();
  mockServer.close();
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed; screenshots in ${OUT}`);
process.exit(failed ? 1 : 0);
