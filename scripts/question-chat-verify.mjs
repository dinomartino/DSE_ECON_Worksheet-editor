import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of ✦ Draft this question / ✦ Modify this question (u-x2xl, u-qjry): an empty MC
 * question's ✦ AI chip opens the menu with Draft this question… highlighted and Modify greyed
 * with its reason on the row; Draft opens the chat; a message brings a proposal card (the whole
 * question) and nothing changes; a follow-up refines it (the first marked replaced); Accept writes
 * the same question in place as one undo step, Undo puts it back; then a long question's Modify
 * changes a part's text and its marks (a part's and its marking points'), shown before Accept and
 * written on Accept. Mac (1440), iPad portrait (touch), iPad Split View (678, touch), iPhone (390,
 * touch); English, plus 中文 on the Mac. Shots to --out.
 *
 * Nothing leaves the machine: Mentor's host is answered by a stand-in, every provider host is
 * blocked, and a check fails if a request escaped.
 *
 *   node scripts/question-chat-verify.mjs [--out=/home/workspace/Outbox/u-x2xl/shots] [--port=3796] [--only=mac,zh,ipad,split,iphone]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/u-x2xl/shots');
const PORT = opt('port', '3796');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,ipad,split,iphone').split(',');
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
      const reply = raw.includes('Task: question-modify.') ? MODIFY_REPLY : draftReply(raw.includes('\\"draft\\":'));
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
  en: { draft: 'Draft this question…', modify: 'Modify this question…', modifyEmpty: 'This question has no words yet', send: 'Send', accept: 'Accept', undo: 'Undo', done: 'Done', replaced: 'Replaced by the next proposal', marks: '4 marks' },
  zh: { draft: '擬寫這條題目…', modify: '修改這條題目…', modifyEmpty: '這條題目還沒有內容', send: '傳送', accept: '接受', undo: '復原', done: '完成', replaced: '已由下一個建議取代', marks: '4 分' },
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
  const composer = page.locator('[data-chat-input]');
  const say = async (text) => {
    await composer.fill(text);
    await press(page.locator('[data-chat-send]'), device.touch);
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

  // 2. Draft: the chat opens; a message brings a proposal; nothing is written yet.
  await press(draftRow, device.touch);
  await composer.waitFor();
  const dialog = page.locator('[data-question-chat="eq"]');
  check(`${L} 2 the chat opens for this question`, (await dialog.count()) === 1);
  await shot('2-chat-open');
  const before = JSON.stringify((await doc(page)).questions);
  await say(device.lang === 'zh' ? '關於白米需求移動因素的題目' : 'A question on what shifts the demand for rice');
  check(`${L} 2 one AI call, tagged rewrite`, relay.generates.length === 1 && relay.generates[0].feature === 'rewrite', `${relay.generates.length} ${relay.generates[0]?.feature}`);
  check(`${L} 2 the proposal shows the whole question`, (await page.locator('[data-proposal="draft"] [data-draft-preview="mc"]').count()) === 1);
  check(`${L} 2 nothing changed before Accept`, JSON.stringify((await doc(page)).questions) === before);
  const dbox = await page.getByRole('dialog').first().boundingBox();
  check(`${L} 2 the chat fits the screen`, Boolean(dbox) && dbox.x >= 0 && dbox.x + dbox.width <= device.viewport.width + 1 && dbox.y >= 0 && dbox.y + dbox.height <= device.viewport.height + 1, JSON.stringify(dbox));
  await shot('3-draft-proposal');

  // 3. A follow-up refines it; the first proposal is marked replaced.
  await say(device.lang === 'zh' ? '選項 A 註明白米是正常物品' : 'Say in A that rice is a normal good');
  check(`${L} 3 the follow-up sent the waiting draft`, relay.generates.length === 2);
  check(`${L} 3 the first proposal reads "${w.replaced}"`, (await page.getByText(w.replaced, { exact: true }).count()) === 1);
  await shot('4-follow-up');

  // 4. Accept writes this question in place (no new question); Undo puts it back.
  await press(page.locator('[data-chat-accept]').last(), device.touch);
  await waitSaved(page);
  let now = await doc(page);
  check(`${L} 4 still two questions, the same ids`, now.questions.map((q) => q.id).join() === 'eq,lq', now.questions.map((q) => q.id).join());
  check(`${L} 4 Accept wrote the draft into it`, now.questions[0].options[0].text.en.map((r) => r.text).join('').includes('normal good'));
  await shot('5-accepted');
  await press(page.locator('[data-question-chat]').getByRole('button', { name: w.undo, exact: true }), device.touch);
  await waitSaved(page);
  now = await doc(page);
  check(`${L} 4 Undo empties it again`, now.questions[0].options[0].text.en.length === 0, JSON.stringify(now.questions[0].options[0].text));
  await press(page.getByRole('button', { name: w.done, exact: true }), device.touch);
  await page.waitForTimeout(500);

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
  await press(page.locator('[data-verb="write.modify"]'), device.touch);
  await composer.waitFor();
  await say(device.lang === 'zh' ? '分題 (a) 要求繪圖，改為 4 分' : 'Make (a) ask for a diagram, worth 4 marks');
  check(`${L} 5 the request was Modify`, relay.generates.length === 3);
  check(`${L} 5 the card shows the marks that change`, (await page.locator('[data-mark-change]').count()) === 3 && (await page.getByText(w.marks).count()) >= 1);
  await shot('6-lq-modify');
  await press(page.locator('[data-chat-accept]').last(), device.touch);
  await waitSaved(page);
  now = await doc(page);
  const pa = now.questions[1].parts[0];
  check(`${L} 5 Accept wrote (a)'s marks and its points'`, pa.marks === 4 && pa.scheme.routes[0].groups[0].points.map((p) => p.marks).join() === '2,2', JSON.stringify([pa.marks, pa.scheme.routes[0].groups[0].points.map((p) => p.marks)]));
  check(`${L} 5 and (a)'s words`, pa.blocks[0].text.en.map((r) => r.text).join('').startsWith('With the aid of a diagram'));
  await shot('7-lq-accepted');
  await press(page.getByRole('button', { name: w.done, exact: true }), device.touch);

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
