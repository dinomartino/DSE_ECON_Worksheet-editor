import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { startBank } from './ref-scope-fixture.mjs';

/**
 * Browser proof of ✦ Draft this question / ✦ Modify this question (u-x2xl, u-qjry, u-cq0j): an
 * empty MC question's ✦ AI chip opens the menu with Draft this question… highlighted and Modify
 * greyed with its reason on the row; Draft opens no dialog but the sidebar's ✦ Write tab, its
 * settings filled in from the question (u-cq0j); a level is changed and a past paper question
 * added as a reference through the tab's own picker; Draft with an empty box sends them and brings
 * a proposal card (the whole question) while nothing changes; a follow-up refines it (the first
 * marked replaced); Accept writes the same question in place as one undo step, Undo puts it back;
 * ✕ ends it and stays in the ✦ Write tab (k-0827 step 3: the question is the one chat's target,
 * its settings in ⚙; before, a pane of its own whose Close went back to the tab it came from). Then a long question's Draft opens with its marks and
 * parts as the settings and writes in place; its Modify opens in the same ✦ Write tab (k-0808,
 * no dialog) and changes a part's text and its marks (a part's and its marking points'), shown
 * before Accept and written on Accept; its quick Reword goes as Rewrite's request, its card shows
 * Before / After and the number and answer warnings, nothing written before Accept, Undo. Then
 * an MC question with words: its ✦ AI shows Modify highlighted and no Rewrite row (k-0808), and
 * Change the focus asks what to test instead, sends it, and flags the key the AI now reads.
 * Mac (1440), iPad portrait (touch), iPad Split View (678, touch), iPhone (390, touch); English,
 * plus 中文 on the Mac. Shots to --out.
 *
 * Nothing leaves the machine: Mentor's host is answered by a stand-in, the Past paper bank is the
 * made-up one of `ref-scope-fixture.mjs`, every provider host is blocked, and a check fails if a
 * request escaped.
 *
 *   node scripts/question-chat-verify.mjs [--out=/home/workspace/Outbox/u-x2xl/shots] [--port=3796] [--bank-port=8873] [--only=mac,zh,ipad,ipad-1180,ipad-820,split,iphone,iphone-zh]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/u-x2xl/shots');
const PORT = opt('port', '3796');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,ipad,ipad-1180,ipad-820,split,iphone,iphone-zh').split(',');
const BANK_PORT = Number(opt('bank-port', '8873'));
const BANK = `http://localhost:${BANK_PORT}/`;
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Question chat verify';
const TOKEN = 'dsm_question_chat_verify_0123456789';
const MENTOR = 'dseconmentor.com';
const DOC_ID = 'question-chat-verify';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// --- the paper: an empty MC question and a long question with marks and a scheme ----------------

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const empty = () => ({ en: [], zh: [] });
function paper() {
  const base = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
  return {
    ...base,
    id: DOC_ID,
    questions: [
      {
        id: 'eq',
        type: 'mcq',
        marks: 1,
        blocks: [{ kind: 'paragraph', id: 'eq0', text: empty() }],
        options: ['oa', 'ob', 'oc', 'od'].map((id) => ({ id, text: empty() })),
        answerIndex: 0,
      },
      {
        id: 'lq',
        type: 'structured',
        blocks: [{ kind: 'paragraph', id: 'lq0', text: t('The government sets a rent ceiling below the equilibrium rent for flats.', '政府為住宅單位設定低於均衡租金的租金上限。') }],
        parts: [
          {
            id: 'pa',
            blocks: [{ kind: 'paragraph', id: 'pa0', text: t('Explain why a shortage of flats arises.', '解釋為何會出現住宅單位短缺。') }],
            marks: 2,
            answer: t('At the ceiling, quantity demanded exceeds quantity supplied.', '在租金上限下，需求量大於供應量。'),
            scheme: { routes: [{ id: 'r1', groups: [{ id: 'g1', points: [{ id: 'k1', text: t('Qd > Qs at the ceiling', '在上限下需求量大於供應量'), marks: 1 }, { id: 'k2', text: t('Shortage', '短缺'), marks: 1 }] }] }] },
          },
          { id: 'pb', blocks: [{ kind: 'paragraph', id: 'pb0', text: t('Explain ONE effect on landlords.', '解釋對業主的一項影響。') }], marks: 2 },
        ],
      },
      {
        id: 'fq',
        type: 'mcq',
        marks: 1,
        blocks: [{ kind: 'paragraph', id: 'fq0', text: t('Which of the following is a free good?', '下列哪項是免費物品？') }],
        options: [
          { id: 'fa', text: t('Air on a mountain', '山上的空氣') },
          { id: 'fb', text: t('Tap water', '自來水') },
          { id: 'fc', text: t('A public park', '公園') },
          { id: 'fd', text: t('A textbook', '課本') },
        ],
        answerIndex: 0,
      },
    ],
    layout: [],
    flow: [
      { type: 'question', id: 'eq' },
      { type: 'question', id: 'lq' },
      { type: 'question', id: 'fq' },
    ],
  };
}

// --- the fake Mentor relay: answers each request by its task --------------------------------------

const draftReply = (refined) =>
  JSON.stringify({
    stem: { en: 'Which of the following will increase the demand for rice in Hong Kong?', zh: '下列哪項會令香港的白米需求增加？' },
    statements: [],
    options: [
      { en: refined ? 'A rise in household income, if rice is a normal good.' : 'A rise in household income.', zh: refined ? '若白米是正常物品，家庭收入上升。' : '家庭收入上升。' },
      { en: 'A fall in the price of rice.', zh: '白米價格下跌。' },
      { en: 'A rise in the cost of producing rice.', zh: '生產白米的成本上升。' },
      { en: 'A subsidy to rice farmers.', zh: '政府資助米農。' },
    ],
    answer: 0,
    explanation: { en: 'Rice is a normal good: a rise in income raises its demand.', zh: '白米是正常物品：收入上升令其需求增加。' },
    parts: [],
    summary: refined ? { en: 'Option A now says rice is a normal good.', zh: '選項 A 現在註明白米是正常物品。' } : { en: 'Wrote a question on what shifts demand.', zh: '擬寫了一條關於需求移動因素的題目。' },
  });
const LQ_DRAFT_REPLY = JSON.stringify({
  stem: { en: 'The government sets a rent ceiling on flats in a city.', zh: '政府為某城市的住宅單位設定租金上限。' },
  statements: [],
  options: [],
  answer: 0,
  explanation: { en: '', zh: '' },
  parts: [
    { stem: { en: 'Explain why a shortage of flats arises.', zh: '解釋為何會出現住宅單位短缺。' }, marks: 2, answer: { en: 'Qd exceeds Qs at the ceiling.', zh: '在上限下需求量大於供應量。' }, points: [{ text: { en: 'Qd > Qs', zh: '需求量大於供應量' }, marks: 1 }, { text: { en: 'Shortage', zh: '短缺' }, marks: 1 }] },
    { stem: { en: 'Explain ONE way flats may then be allocated.', zh: '解釋其後分配住宅單位的一個方法。' }, marks: 2, answer: { en: 'First come, first served.', zh: '先到先得。' }, points: [{ text: { en: 'A non-price method, explained', zh: '解釋一個非價格方法' }, marks: 2 }] },
  ],
  summary: { en: 'Wrote a rent ceiling question in two parts.', zh: '擬寫了兩個分題的租金上限題目。' },
});
const MODIFY_REPLY = JSON.stringify({
  fields: [{ id: 'p1', en: 'With the aid of a diagram, explain why a shortage of flats arises.', zh: '試以圖解釋為何會出現住宅單位短缺。' }],
  answer: '',
  marks: [{ id: 'm1', marks: 4 }, { id: 'm2', marks: 2 }, { id: 'm3', marks: 2 }],
  summary: { en: 'Part (a) now asks for a diagram and is worth 4 marks.', zh: '分題 (a) 現在要求繪圖，佔 4 分。' },
});

// Modify's quick actions (k-0808) go as Rewrite question's request (`Task: question-rewrite.`).
const REWORD_REPLY = JSON.stringify({
  fields: [{ id: 'p1', en: 'With the aid of a diagram, explain why 2 kinds of flats fall short.', zh: '試以圖解釋為何兩類住宅單位會出現短缺。' }],
  answer: '',
  keyFits: 'no',
  keyWhy: { en: 'The marking points speak of one market.', zh: '評分要點只談及一個市場。' },
  summary: { en: 'Reworded part (a).', zh: '改寫了分題 (a) 的說法。' },
});
const FOCUS_REPLY = JSON.stringify({
  fields: [
    { id: 'stem1', en: 'Which of the following is a public good?', zh: '下列哪項是公共物品？' },
    { id: 'C', en: 'A lighthouse', zh: '燈塔' },
  ],
  answer: 'C',
  keyFits: 'none',
  keyWhy: { en: '', zh: '' },
  summary: { en: 'Now tests public goods.', zh: '改為考核公共物品。' },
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
const bank = await startBank(BANK_PORT, BANK);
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
    ([version, index, key, body, ui, token, bank]) => {
      if (!localStorage.getItem(key)) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'both' }));
        localStorage.setItem('econ-worksheet-index', index);
        localStorage.setItem(key, body);
        localStorage.setItem('econgen.secret.ai:mentor', token);
        localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
        localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: bank }));
      }
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]), `econ-worksheet:${doc.id}`, JSON.stringify(doc), zh ? 'zh-HK' : 'en', TOKEN, BANK],
  );
  const relay = { generates: [], raws: [], other: [], leaks: [] };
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
      relay.raws.push(raw);
      const reply = raw.includes('Task: question-rewrite.')
        ? raw.includes('\\"task\\":\\"focus\\"')
          ? FOCUS_REPLY
          : REWORD_REPLY
        : raw.includes('Task: question-modify.')
          ? MODIFY_REPLY
          : raw.includes('\\"type\\":\\"long\\"')
            ? LQ_DRAFT_REPLY
            : draftReply(raw.includes('\\"draft\\":'));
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
  en: { draft: 'Draft this question…', modify: 'Modify this question…', modifyEmpty: 'This question has no words yet', send: 'Send', accept: 'Accept', undo: 'Undo', done: 'Done', replaced: 'Replaced by the next proposal', marks: '4 marks', use: 'Use as reference', fromSettings: 'Draft it from the settings', focusAsk: 'What should it test instead?', keyWarn: 'The AI reads C as the answer now, not A', answerWarn: 'The answer or marking scheme may no longer fit', numbersWarn: 'a number changed', before: 'Before', after: 'After' },
  zh: { draft: '擬寫這條題目…', modify: '修改這條題目…', modifyEmpty: '這條題目還沒有內容', send: '傳送', accept: '接受', undo: '復原', done: '完成', replaced: '已由下一個建議取代', marks: '4 分', use: '用作參考', fromSettings: '按設定擬寫', focusAsk: '要改為考核甚麼？', keyWarn: 'AI 認為答案現在是 C，而非 A', answerWarn: '答案或評分準則可能已不適用', numbersWarn: '數字有改動', before: '原文', after: '修改後' },
};

const doc = (page) => page.evaluate((id) => JSON.parse(localStorage.getItem(`econ-worksheet:${id}`) ?? '{}'), DOC_ID);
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
  const narrow = device.viewport.width < 800;

  // A narrow window (Split View, iPhone) draws the sheet far zoomed out and folds the sidebar into
  // a strip (u-tctp): a person opens the sidebar from the strip's Show arrow and picks the question
  // from the Content tab's list, where its ✦ AI is the panel's full-size button.
  const pick = async (id) => {
    if (narrow) {
      await page.keyboard.press('Escape').catch(() => {});
      const strip = page.locator('[data-side-panel-place="strip"] > div > button').first();
      if (await strip.isVisible().catch(() => false)) {
        await press(strip, device.touch);
        await page.waitForTimeout(400);
      }
      await press(page.locator('[data-sidebar-tab="content"]').first(), device.touch);
      await page.waitForTimeout(400);
      const row = page.locator('aside').getByText(id === 'eq' ? /Untitled question|未命名題目/ : id === 'fq' ? /free good|免費物品/ : /rent ceil|租金上限/).first();
      await press(row, device.touch);
      await page.waitForTimeout(400);
      // The question already selected: the list stays on Content, so its own tab is tapped for its panel.
      const edit = page.locator('[data-sidebar-tab="edit"]').first();
      if ((await edit.getAttribute('aria-selected')) !== 'true') await press(edit, device.touch);
    } else await press(page.locator(`#print-root [data-question-id="${id}"]`).first(), device.touch);
    await page.waitForTimeout(700);
  };
  const chipFor = (id) => page.locator(narrow ? `aside [data-question-ai="${id}"]` : `#print-root [data-question-ai="${id}"]`).first();
  // The ✦ Write chat while a question is its target (k-0827 step 3: one chat, no pane of its own).
  const chat = page.locator('aside [data-write-panel]:has([data-question-chat])');
  const panelOn = (attr, id) => page.locator(`aside [data-write-panel]:has([${attr}="${id}"])`);
  // Draft's settings are in ⚙ since k-0827 step 3: open it to read or change them, Esc to close.
  const openSettings = async (on) => {
    if (await page.locator('[data-chat-settings-pop]').count()) return;
    await press(on.locator('[data-chat-settings]'), device.touch);
    await page.locator('[data-chat-settings-pop]').waitFor();
  };
  const closeSettings = async () => {
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(250);
  };
  const composer = chat.locator('[data-chat-input]');
  const say = async (text) => {
    await composer.fill(text);
    await press(chat.locator('[data-chat-send]'), device.touch);
    await page.locator('[data-turn="ai"][data-status="working"]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(500);
  };

  // 1. The empty MC question's ✦ AI: Draft highlighted, Modify greyed with its reason on the row.
  await pick('eq');
  const chip = chipFor('eq');
  check(`${L} 1 the empty question shows its ✦ AI`, (await chip.count()) === 1 && (await chip.isVisible()));
  await press(chip, device.touch);
  await page.waitForTimeout(700);
  const draftRow = page.locator('[data-verb="write.draft"]');
  const modifyRow = page.locator('[data-verb="write.modify"]');
  check(`${L} 1 "${w.draft}" is there and highlighted`, (await draftRow.count()) === 1 && ((await draftRow.getAttribute('class')) ?? '').includes('bg-surface-hover'));
  check(`${L} 1 "${w.modify}" is greyed, its reason on the row`, (await modifyRow.locator('[data-reason]').count()) === 1 && (await modifyRow.innerText()).includes(w.modifyEmpty));
  const menuBox = await page.getByRole('dialog').first().boundingBox();
  check(`${L} 1 the menu fits the screen`, Boolean(menuBox) && menuBox.x >= 0 && menuBox.x + menuBox.width <= device.viewport.width + 1, JSON.stringify(menuBox));
  await shot('1-menu-empty-question');

  // 2. Draft: no dialog; the sidebar's ✦ Write tab opens with this question's settings (u-cq0j).
  await press(draftRow, device.touch);
  const pane = panelOn('data-question-draft', 'eq');
  await pane.waitFor();
  await page.waitForTimeout(500);
  check(`${L} 2 Draft opens in the ✦ Write tab`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);
  // The pane carries `data-question-chat` too (k-0808): no dialog means no dialog role.
  check(`${L} 2 no dialog over the paper`, (await page.getByRole('dialog').count()) === 0);
  await openSettings(pane);
  check(`${L} 2 the settings are there: key point, level, MC form, references`, (await pane.locator('[data-draft-keypoint]').count()) === 1 && (await pane.locator('[data-draft-setting="level"]').count()) === 1 && (await pane.locator('[data-draft-setting="form"]').count()) === 1 && (await pane.locator('[data-draft-add-ref]').count()) === 1);
  const fits = async (what) => {
    const box = await pane.boundingBox();
    // Judged on the iPhone too: since u-tctp its sidebar opens over the page at the window's width
    // less 24 px (it was a 400 px column in a 390 px window, only noted then).
    check(`${L} ${what} fits the window`, Boolean(box) && box.x >= -1 && box.x + box.width <= device.viewport.width + 1 && box.y + box.height <= device.viewport.height + 1, JSON.stringify(box));
  };
  await fits('2 the Draft pane');
  if (device.touch) {
    const small = await pane.locator('[data-draft-setting] button, [data-draft-add-ref], [data-draft-close], [data-chat-send]').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => `${el.textContent?.trim()} ${Math.round(el.getBoundingClientRect().height)}`));
    check(`${L} 2 its controls are 44 px tall on touch`, small.length === 0, small.join(', '));
  }
  await shot('2-draft-settings');

  // 3. Change the level and add a past paper question as a reference, through the tab's own picker.
  await press(pane.locator('[data-draft-setting="level"] button').nth(2), device.touch);
  check(`${L} 3 Harder is chosen`, (await pane.locator('[data-draft-setting="level"] button').nth(2).getAttribute('aria-pressed')) === 'true');
  await closeSettings();
  await press(pane.locator('[data-draft-add-ref]'), device.touch);
  await page.locator('[data-reference-picker]').waitFor();
  const card = page.locator('[data-reference-card]').first();
  if (!(await card.waitFor({ timeout: 8_000 }).then(() => true, () => false))) {
    await press(page.locator('[data-reference-rail] [data-pastpaper-topic]:not([data-pastpaper-topic=""])').first(), device.touch);
    await card.waitFor({ timeout: 15_000 });
  }
  const refLabel = (await card.getAttribute('data-reference-card')) ?? '';
  await press(card, device.touch);
  await press(page.locator('[data-reference-picker]').getByRole('button', { name: w.use }), device.touch);
  await page.locator('[data-reference-picker]').waitFor({ state: 'detached' });
  check(`${L} 3 the reference is in the settings`, (await pane.locator('[data-draft-refs="1"]').count()) === 1, refLabel);
  await shot('3-reference-added');

  // 4. Draft with an empty box: the settings go with the request; a proposal; nothing written yet.
  const before = JSON.stringify((await doc(page)).questions);
  await press(pane.locator('[data-chat-send]'), device.touch);
  await page.locator('[data-turn="ai"][data-status="working"]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(500);
  check(`${L} 4 one AI call, tagged rewrite`, relay.generates.length === 1 && relay.generates[0].feature === 'rewrite', `${relay.generates.length} ${relay.generates[0]?.feature}`);
  const raw = relay.raws[0] ?? '';
  check(`${L} 4 it carried the settings: Harder and the reference`, raw.includes('\\"level\\":\\"harder\\"') && raw.includes(refLabel), raw.slice(0, 300));
  check(`${L} 4 the empty box reads "${w.fromSettings}"`, (await pane.getByText(w.fromSettings).count()) === 1);
  check(`${L} 4 the proposal shows the whole question in the tab`, (await pane.locator('[data-proposal="draft"] [data-draft-preview="mc"]').count()) === 1);
  check(`${L} 4 nothing changed before Accept`, JSON.stringify((await doc(page)).questions) === before);
  await fits('4 the pane with a proposal');
  await shot('4-draft-proposal');

  // 5. A follow-up refines it; the first proposal is marked replaced.
  await say(device.lang === 'zh' ? '選項 A 註明白米是正常物品' : 'Say in A that rice is a normal good');
  check(`${L} 5 the follow-up sent the waiting draft`, relay.generates.length === 2 && (relay.raws[1] ?? '').includes('\\"draft\\":'));
  check(`${L} 5 the first proposal reads "${w.replaced}"`, (await pane.getByText(w.replaced, { exact: true }).count()) === 1);
  await shot('5-follow-up');

  // 6. Accept writes this question in place (no new question); Undo puts it back; Close goes back to the Edit tab.
  await press(pane.locator('[data-chat-accept]').last(), device.touch);
  await waitSaved(page);
  let now = await doc(page);
  check(`${L} 6 still three questions, the same ids`, now.questions.map((q) => q.id).join() === 'eq,lq,fq', now.questions.map((q) => q.id).join());
  check(`${L} 6 Accept wrote the draft into it`, now.questions[0].options[0].text.en.map((r) => r.text).join('').includes('normal good'));
  await shot('6-accepted');
  await press(pane.getByRole('button', { name: w.undo, exact: true }), device.touch);
  await waitSaved(page);
  now = await doc(page);
  check(`${L} 6 Undo empties it again`, now.questions[0].options[0].text.en.length === 0, JSON.stringify(now.questions[0].options[0].text));
  await press(pane.locator('[data-draft-close]'), device.touch);
  await page.waitForTimeout(500);
  // k-0827 step 3: ✕ gives the chip back to ＋ New in the same chat, so the tab stays (was: back to the tab it came from).
  check(`${L} 6 ✕ ends the question chat and stays in the ✦ Write tab`, (await pane.count()) === 0 && (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);

  // 5. The long question: Modify changes part (a)'s words and its marks. On the iPhone the
  // editor is left scrolled sideways once a question's panel opens (pre-existing, STATUS): the
  // page is opened afresh (the paper is saved) to reach the Content list again.
  if (device.mobile) {
    await page.reload({ waitUntil: 'networkidle' });
    await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
    // Saved since, the index carries the paper's own title.
    await page.getByRole('button', { name: new RegExp(`${TITLE}|LQ practice`) }).first().click();
    await page.waitForSelector('#print-root .paper', { state: 'attached', timeout: 60_000 });
    await page.waitForTimeout(1500);
  }
  await pick('lq');
  await press(chipFor('lq'), device.touch);
  await page.waitForTimeout(600);
  await press(page.locator('[data-verb="write.draft"]'), device.touch);
  const lqPane = panelOn('data-question-draft', 'lq');
  await lqPane.waitFor();
  await openSettings(lqPane);
  const pressed = async (setting) => (await lqPane.locator(`[data-draft-setting="${setting}"] [aria-pressed="true"]`).innerText()).trim();
  check(`${L} 7 a long question's settings: its 4 marks and 2 parts, no MC form`, (await pressed('marks')) === '4' && (await pressed('parts')) === '2' && (await lqPane.locator('[data-draft-setting="form"]').count()) === 0, `${await pressed('marks')} ${await pressed('parts')}`);
  await shot('7-lq-draft-settings');
  await closeSettings();
  await press(lqPane.locator('[data-chat-send]'), device.touch);
  await page.locator('[data-turn="ai"][data-status="working"]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(500);
  check(`${L} 7 it asked for 4 marks in 2 parts`, (relay.raws.at(-1) ?? '').includes('\\"marks\\":4,\\"parts\\":2'), (relay.raws.at(-1) ?? '').slice(-400));
  check(`${L} 7 the proposal shows the long question`, (await lqPane.locator('[data-proposal="draft"] [data-draft-preview="lq"]').count()) === 1);
  await shot('8-lq-draft-proposal');
  await press(lqPane.locator('[data-chat-accept]').last(), device.touch);
  await waitSaved(page);
  now = await doc(page);
  check(`${L} 7 Accept wrote it in place`, now.questions.map((q) => q.id).join() === 'eq,lq,fq' && now.questions[1].parts[1].blocks[0].text.en.map((r) => r.text).join('').includes('allocated'));
  await press(lqPane.getByRole('button', { name: w.undo, exact: true }), device.touch);
  await waitSaved(page);
  await press(lqPane.locator('[data-draft-close]'), device.touch);
  await page.waitForTimeout(400);
  // The chat's ✕ leaves the sidebar on ✦ Write (k-0827 step 3): narrow widths pick the question again for its panel's ✦ AI.
  if (narrow) await pick('lq');
  await press(chipFor('lq'), device.touch);
  await page.waitForTimeout(600);
  await press(page.locator('[data-verb="write.modify"]'), device.touch);
  // 8. Modify opens in the ✦ Write tab too (k-0808): no dialog, its quick actions over the box.
  const modPane = panelOn('data-question-chat', 'lq');
  await modPane.waitFor();
  await page.waitForTimeout(400);
  check(`${L} 8 Modify opens in the ✦ Write tab`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);
  check(`${L} 8 no dialog over the paper`, (await page.getByRole('dialog').count()) === 0);
  check(`${L} 8 Change the focus and Reword are offered`, (await modPane.locator('button[data-quick="focus"]').count()) === 1 && (await modPane.locator('button[data-quick="reword"]').count()) === 1);
  check(`${L} 8 no Draft settings in Modify`, (await modPane.locator('[data-draft-settings], [data-chat-settings]').count()) === 0);
  if (device.touch) {
    const small = await modPane.locator('[data-quick], [data-draft-close], [data-chat-send]').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => `${el.textContent?.trim()} ${Math.round(el.getBoundingClientRect().height)}`));
    check(`${L} 8 its controls are 44 px tall on touch`, small.length === 0, small.join(', '));
  }
  const fitsPane = async (what, el) => {
    const box = await el.boundingBox();
    check(`${L} ${what} fits the window`, Boolean(box) && box.x >= -1 && box.x + box.width <= device.viewport.width + 1 && box.y + box.height <= device.viewport.height + 1, JSON.stringify(box));
  };
  await fitsPane('8 the Modify pane', modPane);
  await shot('9-lq-modify-pane');
  await say(device.lang === 'zh' ? '分題 (a) 要求繪圖，改為 4 分' : 'Make (a) ask for a diagram, worth 4 marks');
  check(`${L} 8 the request was Modify`, (relay.raws.at(-1) ?? '').includes('Task: question-modify.'));
  check(`${L} 8 the card shows the marks that change`, (await modPane.locator('[data-mark-change]').count()) === 3 && (await modPane.getByText(w.marks).count()) >= 1);
  await shot('10-lq-modify');
  await press(modPane.locator('[data-chat-accept]').last(), device.touch);
  await waitSaved(page);
  now = await doc(page);
  const pa = now.questions[1].parts[0];
  check(`${L} 8 Accept wrote (a)'s marks and its points'`, pa.marks === 4 && pa.scheme.routes[0].groups[0].points.map((p) => p.marks).join() === '2,2', JSON.stringify([pa.marks, pa.scheme.routes[0].groups[0].points.map((p) => p.marks)]));
  check(`${L} 8 and (a)'s words`, pa.blocks[0].text.en.map((r) => r.text).join('').startsWith('With the aid of a diagram'));
  await shot('11-lq-accepted');

  // 9. Reword (k-0808): sent at once as Rewrite's request; Before / After, the warnings; nothing written before Accept.
  const beforeReword = JSON.stringify((await doc(page)).questions);
  await press(modPane.locator('button[data-quick="reword"]'), device.touch);
  await page.locator('[data-turn="ai"][data-status="working"]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(500);
  const rewordRaw = relay.raws.at(-1) ?? '';
  check(`${L} 9 Reword went as Rewrite's request, task reword, tagged rewrite`, rewordRaw.includes('Task: question-rewrite.') && rewordRaw.includes('\\"task\\":\\"reword\\"') && relay.generates.at(-1)?.feature === 'rewrite', rewordRaw.slice(0, 200));
  check(`${L} 9 the answer and scheme went read-only`, rewordRaw.includes('\\"key\\":['), rewordRaw.slice(-300));
  check(`${L} 9 the bubble names Reword`, (await modPane.locator('[data-turn="teacher"] [data-quick="reword"]').count()) === 1);
  const rewordCard = modPane.locator('[data-proposal="modify"]').last();
  check(`${L} 9 the card shows ${w.before} / ${w.after}`, (await rewordCard.locator('[data-before-after]').count()) >= 1 && (await rewordCard.getByText(w.before, { exact: true }).count()) >= 1 && (await rewordCard.getByText(w.after, { exact: true }).count()) >= 1);
  check(`${L} 9 the number and answer warnings show`, (await rewordCard.locator('[data-warning="numbers"]').count()) === 1 && (await rewordCard.getByText(w.numbersWarn, { exact: false }).count()) === 1 && (await rewordCard.getByText(w.answerWarn, { exact: false }).count()) === 1);
  check(`${L} 9 nothing changed before Accept`, JSON.stringify((await doc(page)).questions) === beforeReword);
  await fitsPane('9 the pane with a Reword card', modPane);
  await shot('12-lq-reword');
  await press(rewordCard.locator('[data-chat-accept]'), device.touch);
  await waitSaved(page);
  now = await doc(page);
  check(`${L} 9 Accept wrote the reworded (a), marks kept`, now.questions[1].parts[0].blocks[0].text.en.map((r) => r.text).join('').includes('2 kinds of flats') && now.questions[1].parts[0].marks === 4);
  await press(rewordCard.getByRole('button', { name: w.undo, exact: true }), device.touch);
  await waitSaved(page);
  check(`${L} 9 Undo puts it back`, JSON.stringify((await doc(page)).questions) === beforeReword);
  // 9b. A proposal the question moved on from (k-0808 after k-0809): Reword again, then undo step 8's
  // accept with ⌘Z (an edit under the waiting proposal): the card says so, no Accept; Re-run brings a fresh one.
  await press(modPane.locator('button[data-quick="reword"]'), device.touch);
  await page.locator('[data-turn="ai"][data-status="working"]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(400);
  const waitingCard = modPane.locator('[data-proposal="modify"]').last();
  check(`${L} 9b a second Reword waits with its Accept`, (await waitingCard.locator('[data-chat-accept]').count()) === 1);
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForTimeout(800);
  check(`${L} 9b the undo took (a) back to before Modify`, (await doc(page)).questions[1].parts[0].marks === 2 || (await waitSaved(page), (await doc(page)).questions[1].parts[0].marks === 2));
  check(`${L} 9b the card says the question changed, Re-run and Discard, no Accept`, (await waitingCard.locator('[data-proposal-changed]').count()) === 1 && (await waitingCard.locator('[data-chat-accept]').count()) === 0 && (await waitingCard.locator('[data-chat-rerun]').count()) === 1);
  await shot('12b-changed-since');
  const callsBefore = relay.generates.length;
  await press(waitingCard.locator('[data-chat-rerun]'), device.touch);
  await page.locator('[data-turn="ai"][data-status="working"]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(500);
  check(`${L} 9b Re-run asked again, and the new card can be accepted`, relay.generates.length === callsBefore + 1 && (await modPane.locator('[data-proposal="modify"]').last().locator('[data-chat-accept]').count()) === 1);
  await press(modPane.locator('[data-proposal="modify"]').last().locator('[data-chat-discard]'), device.touch);
  await press(modPane.locator('[data-draft-close]'), device.touch);
  await page.waitForTimeout(400);
  check(`${L} 9 ✕ ends the question chat and stays in the ✦ Write tab`, (await modPane.count()) === 0 && (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);

  // 10. An MC question with words: Modify highlighted, no Rewrite row; Change the focus asks, sends, flags the key.
  if (device.mobile) {
    await page.reload({ waitUntil: 'networkidle' });
    await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
    await page.getByRole('button', { name: new RegExp(`${TITLE}|LQ practice`) }).first().click();
    await page.waitForSelector('#print-root .paper', { state: 'attached', timeout: 60_000 });
    await page.waitForTimeout(1500);
  }
  await pick('fq');
  await shot('13-mc-picked');
  await press(chipFor('fq'), device.touch);
  await page.waitForTimeout(600);
  const fqModify = page.locator('[data-verb="write.modify"]');
  check(`${L} 10 one question: "${w.modify}" highlighted, no Rewrite row`, ((await fqModify.getAttribute('class')) ?? '').includes('bg-surface-hover') && (await page.locator('[data-verb="write.rewrite"]').count()) === 0);
  await shot('13b-mc-menu');
  await press(fqModify, device.touch);
  const fqPane = panelOn('data-question-chat', 'fq');
  await fqPane.waitFor();
  await press(fqPane.locator('button[data-quick="focus"]'), device.touch);
  await fqPane.locator('[data-quick-asking="focus"]').waitFor();
  check(`${L} 10 Change the focus asks "${w.focusAsk}"`, (await fqPane.getByText(w.focusAsk, { exact: false }).count()) === 1);
  check(`${L} 10 the box waits for an answer`, await fqPane.locator('[data-chat-send]').isDisabled());
  await shot('14-mc-focus-ask');
  const beforeFocus = JSON.stringify((await doc(page)).questions);
  await fqPane.locator('[data-chat-input]').fill(device.lang === 'zh' ? '改考公共物品' : 'public goods instead');
  await press(fqPane.locator('[data-chat-send]'), device.touch);
  await page.locator('[data-turn="ai"][data-status="working"]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(500);
  const focusRaw = relay.raws.at(-1) ?? '';
  check(`${L} 10 it went as Rewrite's request with the new focus`, focusRaw.includes('\\"task\\":\\"focus\\"') && focusRaw.includes(device.lang === 'zh' ? '改考公共物品' : 'public goods instead'), focusRaw.slice(0, 300));
  const focusCard = fqPane.locator('[data-proposal="modify"]').last();
  check(`${L} 10 the card flags the key the AI now reads, and the key is not moved`, (await focusCard.locator('[data-warning="key"]').count()) === 1 && (await focusCard.getByText(w.keyWarn, { exact: false }).count()) === 1 && (await focusCard.locator('[data-answer-move]').count()) === 0);
  check(`${L} 10 nothing changed before Accept`, JSON.stringify((await doc(page)).questions) === beforeFocus);
  await fitsPane('10 the pane with a Change the focus card', fqPane);
  await shot('15-mc-focus-card');
  await press(focusCard.locator('[data-chat-discard]'), device.touch);
  await waitSaved(page);
  check(`${L} 10 Discard writes nothing`, JSON.stringify((await doc(page)).questions) === beforeFocus);
  await press(fqPane.locator('[data-draft-close]'), device.touch);
  await page.waitForTimeout(300);

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing escaped to a real AI host`, relay.leaks.length === 0 && relay.other.length === 0, [...relay.leaks, ...relay.other].join(' '));
  await context.close();
}

try {
  for (const name of ONLY) await run(name);
} finally {
  await browser.close();
  bank.close();
  stopServers();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
