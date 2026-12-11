import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { MOCK_MODEL, startMockServer } from './ai-mock-server.mjs';

/**
 * ✦ Regenerate explanation (k-0801) in a browser, on the MacBook (English and 中文), iPad,
 * iPad Split View and iPhone sizes: a question's ✦ Write chat (its ✦ AI chip → Write with AI…, k-0827 step 5) has a
 * New explanation button after Easier in its quick row (absent on a question with no
 * explanation; the ✦ AI menu has no such row any more); pressing it switches to the teacher version and
 * shows a card per text with the old words out and the new ones in, writing nothing; Accept
 * all (or a card's Accept) writes them in one commit; one ⌘Z puts the old ones back; the stem,
 * options and key never change. The AI is `ai-mock-server.mjs`; nothing real is reached.
 *
 *   npm run dev -- -p 3271
 *   node scripts/regen-explanation-verify.mjs [--url=http://localhost:3271] [--out=/tmp/regen] [--mock-port=8871]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3271');
const OUT = opt('out', '/tmp/regen');
const MOCK_PORT = Number(opt('mock-port', '8871'));
const MOCK = `http://localhost:${MOCK_PORT}`;
mkdirSync(OUT, { recursive: true });

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const corpus = JSON.parse(readFileSync(join(ROOT, 'src/test/corpus/v1-published.json'), 'utf8'));
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const PROVIDER_HOSTS = ['generativelanguage.googleapis.com', 'api.anthropic.com', 'api.openai.com', 'api.deepseek.com', 'dashscope.aliyuncs.com', 'open.bigmodel.cn'];

const t = (en, zh) => ({ en: [{ text: en }], zh: zh ? [{ text: zh }] : [] });
const mcq = (id, stem, options, answerIndex, extra = {}) => ({
  id,
  type: 'mcq',
  marks: 1,
  blocks: [{ kind: 'paragraph', id: `${id}-stem`, text: t(...stem) }],
  options: options.map((o, n) => ({ id: `${id}-o${n}`, text: t(...o.text), ...(o.rationale ? { rationale: t(...o.rationale) } : {}) })),
  answerIndex,
  ...extra,
});

/** rq1: edited by hand (the key moved to street lighting) with an old explanation and option A's rationale; rq2: none yet. */
function fixture() {
  const doc = structuredClone(corpus);
  doc.id = 'regen-verify';
  doc.title = { en: [{ text: 'Regenerate verify' }], zh: [] };
  doc.questions = [
    mcq('rq1', ['Which of the following is a public good?', '下列哪項是公共財品？'], [
      { text: ['Bread', '麵包'], rationale: ['Old: bread is a free good.', '舊：麵包是免費物品。'] },
      { text: ['Street lighting', '街燈'] },
      { text: ['A bus ride', '乘搭巴士'] },
      { text: ['Petrol', '汽油'] },
    ], 1, { explanation: t('Old: bread is shared by everyone.', '舊：麵包由所有人共用。') }),
    mcq('rq2', ['Which of the following is a free good?', '下列哪項是免費物品？'], [
      { text: ['Sunlight', '陽光'] },
      { text: ['Bread', '麵包'] },
      { text: ['Water from a tap', '自來水'] },
      { text: ['Bus ride', '乘搭巴士'] },
    ], 0),
  ];
  const layout = doc.flow.filter((item) => item.type !== 'question');
  doc.flow = [layout[0], { type: 'question', id: 'rq1' }, { type: 'question', id: 'rq2' }, ...layout.slice(1)];
  return doc;
}
const DOC = fixture();

const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, touch: false, ui: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, touch: false, ui: 'zh-HK' },
  ipad: { viewport: { width: 1024, height: 1366 }, touch: true, ui: 'en' },
  split: { viewport: { width: 678, height: 1024 }, touch: true, ui: 'en' },
  iphone: { viewport: { width: 390, height: 844 }, touch: true, mobile: true, ui: 'en' },
};
const WORDS = {
  en: { row: 'New explanation', none: 'No explanation yet', head: 'new explanations', kicker: 'New explanation', acceptAll: /^Accept all \(2\)$/, content: /^Content/ },
  'zh-HK': { row: '重寫解釋', none: '還沒有解釋', head: '段新的解釋', kicker: '新的解釋', acceptAll: /^全部接受（2）$/, content: /^內容/ },
};

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
};

const mock = await startMockServer(MOCK_PORT);
const browser = await chromium.launch({ channel: 'chrome' });

async function open(device) {
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, hasTouch: device.touch, isMobile: Boolean(device.mobile) });
  context.setDefaultTimeout(20_000);
  const ai = { v: 1, provider: 'custom', models: { custom: MOCK_MODEL }, baseUrls: { custom: `${MOCK}/v1` } };
  await context.addInitScript(
    ([aiJson, ui, index, key, body, version]) => {
      if (sessionStorage.getItem('regen-seeded')) return;
      sessionStorage.setItem('regen-seeded', '1');
      localStorage.clear();
      localStorage.setItem('econ-worksheet-last-seen-version', version);
      localStorage.setItem('econ-worksheet-index', index);
      localStorage.setItem(key, body);
      localStorage.setItem('econgen.settings.ai', aiJson);
      sessionStorage.setItem('econgen.secret.ai:custom', 'sk-mock-verify-0000');
      localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'both' }));
      localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: 'http://localhost:1/' }));
    },
    [JSON.stringify(ai), device.ui, JSON.stringify([{ id: DOC.id, title: 'Regenerate verify', updatedAt: DOC.updatedAt }]), `econ-worksheet:${DOC.id}`, JSON.stringify(DOC), VERSION],
  );
  const leaks = [];
  await context.route((url) => PROVIDER_HOSTS.includes(url.hostname), (r) => {
    leaks.push(r.request().url());
    return r.fulfill({ status: 599, body: 'blocked' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.getByRole('button', { name: /Regenerate verify/ }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  return { context, page, errors, leaks };
}

async function press(locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}

const pageText = (page) => page.locator('#print-root').innerText();

try {
  for (const [name, device] of Object.entries(DEVICES)) {
    const w = WORDS[device.ui];
    const L = `[${name}]`;
    const narrow = device.viewport.width < 800;
    const { context, page, errors, leaks } = await open(device);
    const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });
    const openSidebar = async () => {
      const strip = page.locator('[data-side-panel-place="strip"] > div > button').first();
      if (await strip.isVisible().catch(() => false)) {
        await press(strip, device.touch);
        await page.waitForTimeout(400);
      }
    };
    const pick = async (id) => {
      if (narrow) {
        // The sidebar folds to a strip on a narrow window (k-0824): open it, then the Content list.
        await openSidebar();
        await press(page.locator('[data-sidebar-tab="content"]').first(), true);
        await page.waitForTimeout(400);
        // The list shortens long names in the middle (k-0762): match the start.
        await press(page.locator('aside').getByText(id === 'rq1' ? /^Which of the following is a pu|^下列哪項是公/ : /^Which of the following is a fr|^下列哪項是免/).filter({ visible: true }).first(), true);
      } else await press(page.locator(`#print-root [data-question-id="${id}"]`).first(), device.touch);
      await page.waitForTimeout(700);
    };
    const chipFor = (id) => page.locator(narrow ? `aside [data-question-ai="${id}"]` : `#print-root [data-question-ai="${id}"]`).first();
    // k-0827 step 5: no ✦ AI menu row any more. The chip's Write with AI… opens the ✦ Write chat on the question; New explanation is a button in its quick row.
    const openChat = async (id) => {
      await pick(id);
      await press(chipFor(id), device.touch);
      await page.waitForTimeout(600);
      await press(page.locator('[data-verb="write.chat"]'), device.touch);
      await page.waitForTimeout(700);
      if (narrow) await openSidebar();
      const chat = page.locator(`aside [data-write-panel]:has([data-question-target="${id}"])`);
      await chat.waitFor();
      return chat;
    };

    try {
    // 1. No explanation yet: the chat's quick row has no New explanation (it was a greyed menu row with its reason).
    const chat2 = await openChat('rq2');
    const quick2 = await chat2.locator('[data-quick]').evaluateAll((els) => els.map((el) => el.getAttribute('data-quick')));
    check(`${L} 1 a question with no explanation: the quick row has no New explanation`, quick2.length > 0 && !quick2.includes('explanation'), quick2.join());
    check(`${L} 1 and the ✦ AI menu has no Regenerate explanation row`, (await page.locator('[data-verb="write.explanation"]').count()) === 0);
    await shot('1-no-button');
    await press(chat2.locator('[data-draft-close]'), device.touch);
    await page.waitForTimeout(300);

    // 2. The edited question: New explanation in the quick row, after Easier, runnable.
    const before = await pageText(page);
    const chat = await openChat('rq1');
    const order = await chat.locator('[data-quick]').evaluateAll((els) => els.map((el) => el.getAttribute('data-quick')));
    check(`${L} 2 New explanation is in the chat's quick row, after Easier`, order.includes('explanation') && order.indexOf('explanation') > order.indexOf('easier'), order.join(', '));
    const row = chat.locator('[data-quick="explanation"]');
    check(`${L} 2 its label`, (await row.innerText()).includes(w.row) && (await row.isEnabled()), await row.innerText());
    const quickBox = await chat.locator('[data-quick-actions]').boundingBox();
    const asideBox = await page.locator('aside').first().boundingBox();
    check(`${L} 2 the quick row fits the sidebar`, Boolean(quickBox && asideBox) && quickBox.x >= asideBox.x - 1 && quickBox.x + quickBox.width <= asideBox.x + asideBox.width + 1, JSON.stringify(quickBox));
    if (device.touch) check(`${L} 2 the button is a 44 px target`, ((await row.boundingBox())?.height ?? 0) >= 43.5);
    if (!device.touch) await row.hover();
    await page.waitForTimeout(250);
    await shot('2-quick-row');

    // 3. Run: teacher version, cards with old out / new in, nothing written yet.
    await press(row, device.touch);
    const bar = page.getByRole('status', { name: 'AI' });
    await bar.getByText(w.head).first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(700);
    const card = page.locator('[role="dialog"]').filter({ has: page.locator('[data-diff]') });
    await card.first().waitFor();
    const body = (await card.first().textContent()) ?? '';
    check(`${L} 3 the card shows the new explanation against the old`, body.includes(w.kicker) && (await card.locator('[data-diff-op="del"]').count()) > 0 && (await card.locator('[data-diff-op="ins"]').count()) > 0, body.slice(0, 120));
    check(`${L} 3 both languages compared`, (await card.locator('[data-diff]').count()) === 2);
    const text3 = await pageText(page);
    check(`${L} 3 the teacher version shows, still with the old explanation`, text3.includes('Old: bread is shared by everyone.') && !text3.includes('Correct: street lighting'));
    const cardBox = await card.first().boundingBox();
    check(`${L} 3 the card fits the screen`, Boolean(cardBox) && cardBox.x >= 0 && cardBox.x + cardBox.width <= device.viewport.width + 1, JSON.stringify(cardBox));
    await shot('3-card');

    // 4. Accept all: one commit; stem, options and key unchanged.
    await press(bar.getByRole('button', { name: w.acceptAll }), device.touch);
    await page.waitForTimeout(700);
    const text4 = await pageText(page);
    check(`${L} 4 Accept all writes both texts`, text4.includes('Correct: street lighting is non-rival') && text4.includes('Incorrect: option A') && !text4.includes('Old: bread'));
    check(`${L} 4 the question's words stay`, ['Which of the following is a public good?', 'Street lighting', 'A bus ride', 'Petrol'].every((s) => text4.includes(s)));
    await shot('4-accepted');

    // 5. One ⌘Z puts both back.
    await page.locator('body').click({ position: { x: 2, y: 2 } }).catch(() => {});
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForTimeout(600);
    const text5 = await pageText(page);
    check(`${L} 5 one ⌘Z restores the old explanation and rationale`, text5.includes('Old: bread is shared by everyone.') && text5.includes('Old: bread is a free good.') && !text5.includes('Correct: street lighting'));
    check(`${L} 5 the student page is as before`, before.includes('Which of the following is a public good?'));

    } catch (error) {
      await shot('error').catch(() => {});
      check(`${L} ran to the end`, false, String(error.message).split('\n').slice(0, 3).join(' / '));
    }
    check(`${L} no real provider reached`, leaks.length === 0, leaks.join(', '));
    check(`${L} no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  }
} finally {
  await browser.close();
  mock.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed; screenshots in ${OUT}`);
process.exit(failed.length ? 1 : 0);
