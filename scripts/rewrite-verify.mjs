import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of ✦ Rewrite selected questions and the one ✦ AI door (k-0687, renamed k-0808):
 * selecting a question shows its ✦ AI chip; the chip opens the ✦ AI menu scoped to that question
 * with Modify this question… highlighted and no Rewrite row (one question: Modify carries its two
 * modes, k-0808); ⌘A selects both questions (the page's own multi-select) and the toolbar's ✦ AI offers
 * Rewrite selected questions… for both; since k-0827 step 4 that opens the ✦ Write chat (no
 * dialog) with both questions as chips, Reword as a quick button and the box for Change the focus;
 * the (faked) Mentor relay replies; one card per question, the original above its rewrite (one
 * sidebar column), the MC key the AI now reads and the long question's answer that no longer fits
 * flagged; nothing changes until Accept; Accept is one undo step, Accept all writes both; ✕ stays
 * in the tab and the run stays in the timeline without buttons; the toolbar's ✦ AI on the whole paper shows Rewrite greyed
 * with its reason on the row. Mac (1440), iPad portrait (touch, a hardware keyboard's ⌘A), iPad
 * 1180 and 820, iPad Split View (678, touch), iPhone (393, touch, ⌘A from a hardware keyboard);
 * English, plus 中文 on the Mac and the iPhone.
 *
 * Nothing leaves the machine: Mentor's host is answered by a stand-in, every provider host is
 * blocked, and a check fails if a request escaped.
 *
 *   node scripts/rewrite-verify.mjs [--out=/home/workspace/Outbox/k-0687/shots] [--port=3687] [--only=mac,ipad,split,iphone,zh]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0687/shots');
const PORT = opt('port', '3687');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,ipad,ipad-1180,ipad-820,split,iphone,iphone-zh').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Rewrite verify';
const TOKEN = 'dsm_rewrite_verify_0123456789abcdef';
const MENTOR = 'dseconmentor.com';
const DOC_ID = 'rewrite-verify';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// --- the paper: an MC question and a long question, English and 中文 ----------------------------

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
function paper() {
  const base = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
  const option = (id, en, zh) => ({ id, text: t(en, zh) });
  return {
    ...base,
    id: DOC_ID,
    questions: [
      {
        id: 'mq',
        type: 'mcq',
        blocks: [{ kind: 'paragraph', id: 'mq0', text: t('Which of the following will increase the demand for rice in Hong Kong?', '下列哪項會令香港的白米需求增加？') }],
        options: [
          option('oa', 'A rise in household income, if rice is a normal good.', '若白米是正常物品，家庭收入上升。'),
          option('ob', 'A fall in the price of rice.', '白米價格下跌。'),
          option('oc', 'A rise in the cost of producing rice.', '生產白米的成本上升。'),
          option('od', 'A subsidy to rice farmers.', '政府資助米農。'),
        ],
        answerIndex: 0,
      },
      {
        id: 'lq',
        type: 'structured',
        blocks: [{ kind: 'paragraph', id: 'lq0', text: t('The government sets a rent ceiling below the equilibrium rent for flats.', '政府為住宅單位設定低於均衡租金的租金上限。') }],
        parts: [
          { id: 'pa', blocks: [{ kind: 'paragraph', id: 'pa0', text: t('Explain why a shortage of flats arises.', '解釋為何會出現住宅單位短缺。') }], marks: 2, answer: t('At the ceiling, quantity demanded exceeds quantity supplied.', '在租金上限下，需求量大於供應量。') },
          { id: 'pb', blocks: [{ kind: 'paragraph', id: 'pb0', text: t('With the aid of a diagram, explain the deadweight loss.', '試以圖解釋效率損失。') }], marks: 4 },
        ],
      },
    ],
    layout: [],
    flow: [
      { type: 'question', id: 'mq' },
      { type: 'question', id: 'lq' },
    ],
  };
}

// --- the fake Mentor relay: answers each question by what it sends -----------------------------

const MC_REPLY = JSON.stringify({
  fields: [
    { id: 'stem1', en: 'Which of the following will increase the supply of rice in Hong Kong?', zh: '下列哪項會令香港的白米供應增加？' },
    { id: 'A', en: 'A rise in the price of fertiliser.', zh: '肥料價格上升。' },
    { id: 'C', en: 'A fall in the cost of producing rice.', zh: '生產白米的成本下降。' },
  ],
  answer: 'C',
  keyFits: 'none',
  keyWhy: { en: '', zh: '' },
  summary: { en: 'Now tests what shifts supply, with the options turned to costs.', zh: '改為考核令供應移動的因素，選項改為成本。' },
});
const LQ_REPLY = JSON.stringify({
  fields: [
    { id: 'stem1', en: 'The government sets a minimum wage above the equilibrium wage for cleaners.', zh: '政府為清潔工人設定高於均衡工資的最低工資。' },
    { id: 'p1', en: 'Explain why a surplus of cleaners arises.', zh: '解釋為何會出現清潔工人過剩。' },
  ],
  answer: '',
  keyFits: 'no',
  keyWhy: { en: 'The answer explains a shortage of flats, not a surplus of labour.', zh: '答案解釋的是住宅單位短缺，而非勞工過剩。' },
  summary: { en: 'Now about a price floor in a labour market.', zh: '改為考核勞工市場的價格下限。' },
});

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
const CREDITS = { status: 'on', balance: 8787, model: 'gemini-4-hydrogen', rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 }, estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 }, extraPct: 10, buyUrl: `https://${MENTOR}/account#ai-credits`, pricingUrl: `https://${MENTOR}/pricing#ai-credits` };
const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`];

// --- the dev server ------------------------------------------------------------------------------

const serving = (base) => fetch(base).then((r) => r.ok).catch(() => false);
const servers = [];
async function ensureServer(base, port) {
  if (await serving(base)) return;
  console.log(`dev server not running at ${base} — starting one`);
  const proc = spawn('npx', ['next', 'dev', '-p', port], { stdio: 'ignore', detached: true });
  servers.push(proc);
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline && !(await serving(base))) await new Promise((r) => setTimeout(r, 500));
  if (!(await serving(base))) {
    console.error(`dev server did not come up at ${base}`);
    stopServers();
    process.exit(1);
  }
}
function stopServers() {
  for (const proc of servers) {
    try {
      process.kill(-proc.pid, 'SIGTERM');
    } catch {
      proc.kill();
    }
  }
}

await ensureServer(URL_BASE, PORT);
const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'zh' },
  ipad: { viewport: { width: 1024, height: 1366 }, touch: true, lang: 'en' },
  'ipad-1180': { viewport: { width: 1180, height: 820 }, touch: true, lang: 'en' },
  'ipad-820': { viewport: { width: 820, height: 1180 }, touch: true, lang: 'en' },
  split: { viewport: { width: 678, height: 1024 }, touch: true, lang: 'en' },
  iphone: { viewport: { width: 393, height: 852 }, touch: true, mobile: true, lang: 'en' },
  'iphone-zh': { viewport: { width: 393, height: 852 }, touch: true, mobile: true, lang: 'zh' },
};

async function open(device) {
  const zh = device.lang === 'zh';
  const doc = paper();
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, hasTouch: device.touch, isMobile: Boolean(device.mobile) });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(
    ([version, index, key, body, ui, token]) => {
      if (!localStorage.getItem(key)) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'both' }));
        localStorage.setItem('econ-worksheet-index', index);
        localStorage.setItem(key, body);
        localStorage.setItem('econgen.secret.ai:mentor', token);
        localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
      }
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]), `econ-worksheet:${doc.id}`, JSON.stringify(doc), zh ? 'zh-HK' : 'en', TOKEN],
  );
  const relay = { generates: [], other: [], leaks: [] };
  await context.route((url) => url.hostname === MENTOR, (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/app/v1', '');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (req.headers()['authorization'] !== `Bearer ${TOKEN}`) return route.fulfill(json({ error: 'unauthorized' }, 401));
    if (path === '/ai/credits') return route.fulfill(json(CREDITS));
    if (path === '/ai/generate') {
      const raw = req.postData() ?? '{}';
      let body = {};
      try {
        body = JSON.parse(raw);
      } catch {}
      relay.generates.push(body);
      const reply = raw.includes('rent ceiling') ? LQ_REPLY : MC_REPLY;
      const response = { candidates: [{ content: { role: 'model', parts: [{ text: reply }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 4200, candidatesTokenCount: 600 } };
      const receipt = { requestId: `req_${relay.generates.length}`, model: 'gemini-4-hydrogen', charged: 9, balance: 8778, estimated: false };
      if (body.stream) return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: `data: ${JSON.stringify(response)}\n\nevent: mentor\ndata: ${JSON.stringify(receipt)}\n\n` });
      return route.fulfill(json({ response, mentor: receipt }));
    }
    relay.other.push(path);
    return route.fulfill(json({ error: 'not_found' }, 404));
  });
  await context.route((url) => BLOCKED.includes(url.hostname), (route) => {
    relay.leaks.push(route.request().url());
    return route.fulfill({ status: 599, body: 'blocked' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  return { context, page, errors, relay };
}

const WORDS = {
  en: { rewrite: 'Rewrite selected questions…', reword: 'Reword', focusLabel: 'What should it focus on?', run: 'Rewrite', accept: 'Accept', undo: 'Undo', done: 'Done', reason: 'Select two or more questions on the page first', many: 'Rewrite 2 questions', original: 'Original', rewritten: 'Rewritten', answerWarn: 'The answer or marking scheme may no longer fit', keyWarn: 'The AI reads C as the answer now' },
  zh: { rewrite: '改寫所選題目…', reword: '換個說法', focusLabel: '要考核甚麼？', run: '改寫', accept: '接受', undo: '復原', done: '完成', reason: '請先在頁面上選取兩條或以上題目', many: '改寫 2 條題目', original: '原題', rewritten: '改寫後', answerWarn: '答案或評分準則可能已不適用', keyWarn: 'AI 認為答案現在是 C' },
};

const stored = (page) => page.evaluate((id) => localStorage.getItem(`econ-worksheet:${id}`), DOC_ID);
const stemOf = (page, qi) => page.evaluate(([id, i]) => JSON.parse(localStorage.getItem(`econ-worksheet:${id}`) ?? '{}').questions?.[i]?.blocks?.[0]?.text?.en?.map((r) => r.text).join(''), [DOC_ID, qi]);
const waitSaved = (page) => page.waitForTimeout(2500);

async function press(locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}

async function run(name) {
  const device = DEVICES[name];
  const w = WORDS[device.lang];
  const L = `[${name}]`;
  const { context, page, errors, relay } = await open(device);
  const shot = (step, opts = {}) => page.screenshot({ path: join(OUT, `${name}-${step}.png`), ...opts });

  // 1. Select the MC question: its ✦ AI chip appears at its corner.
  // A narrow window folds the sidebar into a strip (u-tctp), its Show arrow opening it over the page.
  const showSidebar = async () => {
    const strip = page.locator('[data-side-panel-place="strip"] > div > button').first();
    if (await strip.isVisible().catch(() => false)) {
      await press(strip, device.touch);
      await page.waitForTimeout(400);
    }
  };
  // The iPhone draws the sheet at about a third of its size: there the question is picked from the
  // Content tab's list. In Split View it is tapped on the page, then the sidebar opened to its panel.
  const pick = async (id, words) => {
    if (device.mobile) {
      await showSidebar();
      await press(page.locator('[data-sidebar-tab="content"]').first(), true);
      await page.waitForTimeout(400);
      await press(page.locator('aside').getByText(words).first(), true);
    } else {
      await press(page.locator(`#print-root [data-question-id="${id}"]`).first(), device.touch);
      if (device.viewport.width < 800) await showSidebar();
    }
  };
  await pick('mq', /Which of the following will increase|下列哪項會令香港的白米需求增加/);
  await page.waitForTimeout(700);
  // On a narrow screen the sheet draws far zoomed out; the question's panel carries the same door at full size.
  const narrow = device.viewport.width < 800;
  const chipFor = (id) => page.locator(narrow ? `aside [data-question-ai="${id}"]` : `#print-root [data-question-ai="${id}"]`).first();
  const chip = chipFor('mq');
  check(`${L} 1 the selected question shows its ✦ AI ${narrow ? 'button in its panel' : 'chip'}`, (await chip.count()) === 1 && (await chip.isVisible()));
  check(`${L} 1 the question's panel has its ✦ AI button too`, (await page.locator('aside [data-question-ai="mq"]').count()) === 1);
  await shot('1-question-chip');

  // 2. The chip opens the ✦ AI menu for this question: Modify highlighted, no Rewrite row (k-0808).
  await press(chip, device.touch);
  await page.waitForTimeout(700);
  const menu = page.getByRole('dialog', { name: /AI/ });
  const modifyRow = page.locator('[data-verb="write.modify"]');
  check(`${L} 2 one question: no Rewrite row`, (await page.locator('[data-verb="write.rewrite"]').count()) === 0);
  check(`${L} 2 Modify this question… is highlighted (preselected)`, ((await modifyRow.getAttribute('class')) ?? '').includes('bg-surface-hover'));
  const box = await menu.first().boundingBox();
  check(`${L} 2 the menu fits the screen`, Boolean(box) && box.x >= 0 && box.x + box.width <= device.viewport.width + 1, JSON.stringify(box));
  await shot('2-menu-one-question');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  // On touch the menu waits for a tap outside it: the sidebar's Edit tab keeps the selection.
  if (await menu.first().isVisible().catch(() => false)) {
    await press(page.locator('[data-sidebar-tab="edit"]').first(), device.touch);
    await page.waitForTimeout(400);
  }

  // 3-6. Several questions: ⌘A selects both (the page's multi-select); the toolbar's ✦ AI offers Rewrite selected questions….
  const door = page.locator('[data-ai-door]');
  // On the iPhone too (a hardware keyboard's ⌘A): skipped while its editor had no room for the
  // sheet beside the panels, run since u-tctp floats the sidebar over the page.
  {
    // ⌘A belongs to a field while one has focus (a tap leaves it in the panel): the page's own ⌘A needs it free.
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await page.keyboard.press('ControlOrMeta+a');
    await page.waitForTimeout(700);
    await press(door.first(), device.touch);
    await page.waitForTimeout(700);
    const row = page.locator('[data-verb="write.rewrite"]');
    check(`${L} 3 two questions: "${w.rewrite}" is offered and runnable`, (await row.count()) === 1 && (await row.innerText()).includes(w.rewrite) && (await row.locator('[data-reason]').count()) === 0, (await row.count()) ? await row.innerText() : 'absent');
    check(`${L} 3 Draft and Modify are greyed for two`, (await page.locator('[data-verb="write.modify"] [data-reason]').count()) === 1);
    await shot('3-menu-two-questions');

    // 4. The ✦ Write chat with both questions as its target (k-0827 step 4: no dialog).
    await press(row, device.touch);
    const chat = page.locator('aside [data-write-panel]:has([data-rewrite-target])');
    await chat.waitFor();
    await page.waitForTimeout(500);
    check(`${L} 4 it opens the ✦ Write tab, no dialog`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1 && (await page.getByRole('dialog').count()) === 0);
    check(`${L} 4 both questions are the chat's chips`, (await chat.locator('[data-rewrite-chip="mq"]').count()) === 1 && (await chat.locator('[data-rewrite-chip="lq"]').count()) === 1);
    check(`${L} 4 Reword is a quick button, the box asks "${w.focusLabel}"`, (await chat.locator('button[data-quick="reword"]').count()) === 1 && (await chat.locator(`[data-chat-input][aria-label="${w.focusLabel}"]`).count()) === 1);
    check(`${L} 4 the caret waits in the box`, await chat.locator('[data-chat-input]').evaluate((el) => el === document.activeElement));
    if (device.touch) {
      const small = await chat.locator('[data-quick], [data-rewrite-close], [data-chat-send]').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => `${el.textContent?.trim()} ${Math.round(el.getBoundingClientRect().height)}`));
      check(`${L} 4 its controls are 44 px tall on touch`, small.length === 0, small.join(', '));
    }
    await chat.locator('[data-chat-input]').fill(device.lang === 'zh' ? '改考供應而非需求' : 'supply instead of demand');
    await page.waitForTimeout(300);
    await shot('4-ask');

    // 5. Send (Change the focus): one card per question, each original above its rewrite; the warnings; nothing written yet.
    const before = await stored(page);
    await press(chat.locator('[data-chat-send]'), device.touch);
    const review = chat.locator('[data-rewrite-thread][data-rewrite-current]');
    await review.locator('[data-rewrite-entry="lq"]').waitFor({ timeout: 30_000 });
    await page.waitForTimeout(800);
    check(`${L} 5 two AI calls tagged rewrite`, relay.generates.length === 2 && relay.generates.every((g) => g.feature === 'rewrite'), `${relay.generates.length}`);
    check(`${L} 5 the request shows as the teacher's turn`, (await review.locator('[data-rewrite-request="focus"]').count()) === 1);
    check(`${L} 5 both questions have a card`, (await review.locator('[data-rewrite-entry="mq"]').count()) === 1 && (await review.locator('[data-rewrite-entry="lq"]').count()) === 1);
    check(`${L} 5 the key that moved is flagged`, (await review.getByText(w.keyWarn, { exact: false }).count()) === 1);
    check(`${L} 5 the long question's answer that no longer fits is flagged`, (await review.getByText(w.answerWarn, { exact: false }).count()) === 1);
    const cols = await review.locator('[data-rewrite-entry="mq"] [data-column]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.x), Math.round(r.y)]));
    // The sidebar is one column at every width (k-0827 step 4; side by side was the dialog's, ≥ 640 px).
    check(`${L} 5 original above rewrite in the sidebar`, cols.length === 2 && cols[0][1] < cols[1][1], JSON.stringify(cols));
    {
      const card = await review.locator('[data-rewrite-entry="mq"]').boundingBox();
      const aside = await page.locator('aside').first().boundingBox();
      check(`${L} 5 the cards fit the sidebar`, Boolean(card && aside) && card.x >= aside.x - 1 && card.x + card.width <= aside.x + aside.width + 1, `${JSON.stringify(card)} in ${JSON.stringify(aside)}`);
    }
    check(`${L} 5 Accept all is offered for the two`, (await review.locator('[data-rewrite-accept-all]').count()) === 1);
    check(`${L} 5 nothing changed before Accept`, (await stored(page)) === before);
    await shot('5-review');

    // 6. Accept one: one undo step; then Accept all; ✕ ends it, the run kept in the timeline.
    await press(review.locator('[data-rewrite-entry="mq"]').getByRole('button', { name: w.accept, exact: true }), device.touch);
    await waitSaved(page);
    check(`${L} 6 Accept writes the rewrite`, (await stemOf(page, 0))?.includes('supply of rice'), await stemOf(page, 0));
    await shot('6-accepted');
    await press(review.locator('[data-rewrite-entry="mq"]').getByRole('button', { name: w.undo, exact: true }), device.touch);
    await waitSaved(page);
    check(`${L} 6 Undo puts the original back`, (await stemOf(page, 0))?.includes('demand for rice'), await stemOf(page, 0));
    const history = await page.evaluate(() => document.querySelectorAll('[data-rewrite-entry][data-status="accepted"]').length);
    await press(review.locator('[data-rewrite-accept-all]'), device.touch);
    await waitSaved(page);
    check(`${L} 6 Accept all writes both`, (await stemOf(page, 0))?.includes('supply of rice') && (await review.locator('[data-rewrite-entry][data-status="accepted"]').count()) === history + 2, await stemOf(page, 0));
    for (const close of await page.locator('[data-notice] button[aria-label="Dismiss notification"], [data-notice] button[aria-label="關閉通知"]').all()) await close.click({ timeout: 2000 }).catch(() => {});
    await press(chat.locator('[data-rewrite-close]'), device.touch);
    await page.waitForTimeout(500);
    check(`${L} 6 ✕ stays in the ✦ Write tab, the chip back to ＋ New`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1 && (await page.locator('aside [data-rewrite-target]').count()) === 0 && (await page.locator('aside [data-chat-target]').count()) === 1);
    check(`${L} 6 the run stays in the timeline, its buttons gone`, (await page.locator('aside [data-rewrite-thread]').count()) === 1 && (await page.locator('aside [data-rewrite-thread] [data-rewrite-accept], aside [data-rewrite-accept-all]').count()) === 0);
    await shot('6-closed');
  }

  // Clear the selection: the question panel's close button, beside its ✦ AI button (on the Edit tab:
  // since k-0827 step 4 the rewrite's ✕ leaves the sidebar on ✦ Write).
  if (await page.locator('[data-sidebar-tab="edit"]').first().isVisible().catch(() => false)) {
    await press(page.locator('[data-sidebar-tab="edit"]').first(), device.touch);
    await page.waitForTimeout(400);
  }
  await press(page.locator('aside [data-question-ai] + button').first(), device.touch).catch(() => {});
  // ⌘A's selection of both questions (step 3) clears with Escape.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  if ((await door.count()) && (await door.first().isVisible())) {
    await press(door.first(), device.touch);
    await page.waitForTimeout(700);
    const reason = page.locator('[data-verb="write.rewrite"] [data-reason]');
    const scoped = await page.locator('[data-verb="write.rewrite"]').count();
    check(`${L} 7 the toolbar's ✦ AI lists ${w.rewrite} (scope: what is selected)`, scoped === 1);
    check(`${L} 7 on the whole paper it is greyed with "${w.reason}" on the row`, (await reason.count()) === 1 && (await reason.innerText()).includes(w.reason), String(await reason.count()));
    await shot('7-toolbar-menu');
    await page.keyboard.press('Escape');
  } else {
    check(`${L} 7 the toolbar's ✦ AI button is on screen`, false, 'not visible at this width');
  }

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing escaped to a real AI host`, relay.leaks.length === 0 && relay.other.length === 0, [...relay.leaks, ...relay.other].join(' '));
  await context.close();
}

try {
  for (const name of ONLY) await run(name);
} finally {
  await browser.close();
  stopServers();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
