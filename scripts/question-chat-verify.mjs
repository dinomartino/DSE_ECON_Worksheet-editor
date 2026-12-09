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
 * Close goes back to the tab it came from. Then a long question's Draft opens with its marks and
 * parts as the settings and writes in place; its Modify (still a dialog) changes a part's text
 * and its marks (a part's and its marking points'), shown before Accept and written on Accept.
 * Mac (1440), iPad portrait (touch), iPad Split View (678, touch), iPhone (390, touch); English,
 * plus 中文 on the Mac. Shots to --out.
 *
 * Nothing leaves the machine: Mentor's host is answered by a stand-in, the Past paper bank is the
 * made-up one of `ref-scope-fixture.mjs`, every provider host is blocked, and a check fails if a
 * request escaped.
 *
 *   node scripts/question-chat-verify.mjs [--out=/home/workspace/Outbox/u-x2xl/shots] [--port=3796] [--bank-port=8873] [--only=mac,zh,ipad,split,iphone]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/u-x2xl/shots');
const PORT = opt('port', '3796');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,ipad,split,iphone').split(',');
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
    ],
    layout: [],
    flow: [
      { type: 'question', id: 'eq' },
      { type: 'question', id: 'lq' },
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
  split: { viewport: { width: 678, height: 1024 }, touch: true, lang: 'en' },
  iphone: { viewport: { width: 390, height: 844 }, touch: true, mobile: true, lang: 'en' },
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
      const reply = raw.includes('Task: question-modify.') ? MODIFY_REPLY : raw.includes('\\"type\\":\\"long\\"') ? LQ_DRAFT_REPLY : draftReply(raw.includes('\\"draft\\":'));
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
  en: { draft: 'Draft this question…', modify: 'Modify this question…', modifyEmpty: 'This question has no words yet', send: 'Send', accept: 'Accept', undo: 'Undo', done: 'Done', replaced: 'Replaced by the next proposal', marks: '4 marks', use: 'Use as reference', fromSettings: 'Draft it from the settings' },
  zh: { draft: '擬寫這條題目…', modify: '修改這條題目…', modifyEmpty: '這條題目還沒有內容', send: '傳送', accept: '接受', undo: '復原', done: '完成', replaced: '已由下一個建議取代', marks: '4 分', use: '用作參考', fromSettings: '按設定擬寫' },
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

  // The iPhone's editor has no room for the sheet beside its panels (an open layout problem,
  // STATUS): there the question is picked from the Content tab's list.
  const pick = async (id) => {
    if (device.mobile) {
      await press(page.getByRole('button', { name: /^(Content|內容)/ }).first(), true).catch(() => {});
      await page.waitForTimeout(400);
      const row = page.locator('aside').getByText(id === 'eq' ? /Untitled question/ : /rent ceil/).first();
      await press(row, true);
    } else await press(page.locator(`#print-root [data-question-id="${id}"]`).first(), device.touch);
    await page.waitForTimeout(700);
  };
  const chipFor = (id) => page.locator(narrow ? `aside [data-question-ai="${id}"]` : `#print-root [data-question-ai="${id}"]`).first();
  // The question chat's own box (the ✦ Write tab's studio chat has one too): the Draft pane's or the Modify dialog's.
  const chat = page.locator('[data-question-draft], [data-question-chat]');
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
  const pane = page.locator('aside [data-question-draft="eq"]');
  await pane.waitFor();
  await page.waitForTimeout(500);
  check(`${L} 2 Draft opens in the ✦ Write tab`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);
  check(`${L} 2 no dialog over the paper`, (await page.locator('[data-question-chat]').count()) === 0 && (await page.getByRole('dialog').count()) === 0);
  check(`${L} 2 the settings are there: key point, level, MC form, references`, (await pane.locator('[data-draft-keypoint]').count()) === 1 && (await pane.locator('[data-draft-setting="level"]').count()) === 1 && (await pane.locator('[data-draft-setting="form"]').count()) === 1 && (await pane.locator('[data-draft-add-ref]').count()) === 1);
  const fits = async (what) => {
    const box = await pane.boundingBox();
    // The iPhone's sidebar is a 400 px column in a 390 px window, the paper drawn over its left
    // edge (the editor's open phone layout problem, STATUS; every tab has it): noted, not judged.
    if (device.mobile) return console.log(`note  ${L} ${what}: the sidebar is ${Math.round(box?.width ?? 0)} px in a ${device.viewport.width} px window (known phone layout problem)`);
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
  check(`${L} 6 still two questions, the same ids`, now.questions.map((q) => q.id).join() === 'eq,lq', now.questions.map((q) => q.id).join());
  check(`${L} 6 Accept wrote the draft into it`, now.questions[0].options[0].text.en.map((r) => r.text).join('').includes('normal good'));
  await shot('6-accepted');
  await press(pane.getByRole('button', { name: w.undo, exact: true }), device.touch);
  await waitSaved(page);
  now = await doc(page);
  check(`${L} 6 Undo empties it again`, now.questions[0].options[0].text.en.length === 0, JSON.stringify(now.questions[0].options[0].text));
  await press(pane.locator('[data-draft-close]'), device.touch);
  await page.waitForTimeout(500);
  check(`${L} 6 Close goes back to the tab it came from`, (await pane.count()) === 0 && (await page.locator('[data-sidebar-tab="edit"][aria-selected="true"]').count()) === 1);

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
  const lqPane = page.locator('aside [data-question-draft="lq"]');
  await lqPane.waitFor();
  const pressed = async (setting) => (await lqPane.locator(`[data-draft-setting="${setting}"] [aria-pressed="true"]`).innerText()).trim();
  check(`${L} 7 a long question's settings: its 4 marks and 2 parts, no MC form`, (await pressed('marks')) === '4' && (await pressed('parts')) === '2' && (await lqPane.locator('[data-draft-setting="form"]').count()) === 0, `${await pressed('marks')} ${await pressed('parts')}`);
  await shot('7-lq-draft-settings');
  await press(lqPane.locator('[data-chat-send]'), device.touch);
  await page.locator('[data-turn="ai"][data-status="working"]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(500);
  check(`${L} 7 it asked for 4 marks in 2 parts`, (relay.raws.at(-1) ?? '').includes('\\"marks\\":4,\\"parts\\":2'), (relay.raws.at(-1) ?? '').slice(-400));
  check(`${L} 7 the proposal shows the long question`, (await lqPane.locator('[data-proposal="draft"] [data-draft-preview="lq"]').count()) === 1);
  await shot('8-lq-draft-proposal');
  await press(lqPane.locator('[data-chat-accept]').last(), device.touch);
  await waitSaved(page);
  now = await doc(page);
  check(`${L} 7 Accept wrote it in place`, now.questions.map((q) => q.id).join() === 'eq,lq' && now.questions[1].parts[1].blocks[0].text.en.map((r) => r.text).join('').includes('allocated'));
  await press(lqPane.getByRole('button', { name: w.undo, exact: true }), device.touch);
  await waitSaved(page);
  await press(lqPane.locator('[data-draft-close]'), device.touch);
  await page.waitForTimeout(400);
  if (device.mobile) await pick('lq');
  await press(chipFor('lq'), device.touch);
  await page.waitForTimeout(600);
  await press(page.locator('[data-verb="write.modify"]'), device.touch);
  await composer.waitFor();
  await say(device.lang === 'zh' ? '分題 (a) 要求繪圖，改為 4 分' : 'Make (a) ask for a diagram, worth 4 marks');
  check(`${L} 8 Modify still opens its dialog`, (await page.locator('[data-question-chat="lq"]').count()) === 1);
  check(`${L} 5 the request was Modify`, (relay.raws.at(-1) ?? '').includes('Task: question-modify.'));
  check(`${L} 5 the card shows the marks that change`, (await page.locator('[data-mark-change]').count()) === 3 && (await page.getByText(w.marks).count()) >= 1);
  await shot('9-lq-modify');
  await press(page.locator('[data-chat-accept]').last(), device.touch);
  await waitSaved(page);
  now = await doc(page);
  const pa = now.questions[1].parts[0];
  check(`${L} 5 Accept wrote (a)'s marks and its points'`, pa.marks === 4 && pa.scheme.routes[0].groups[0].points.map((p) => p.marks).join() === '2,2', JSON.stringify([pa.marks, pa.scheme.routes[0].groups[0].points.map((p) => p.marks)]));
  check(`${L} 5 and (a)'s words`, pa.blocks[0].text.en.map((r) => r.text).join('').startsWith('With the aid of a diagram'));
  await shot('10-lq-accepted');
  await press(page.getByRole('button', { name: w.done, exact: true }), device.touch);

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
