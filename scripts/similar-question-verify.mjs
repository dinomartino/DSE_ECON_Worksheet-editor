import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { chromium, webkit } from 'playwright-core';

/**
 * Browser proof of k-1088 (u-1gbd): the question a near-copy note names opens beside the draft.
 *
 * ✦ Write drafts long questions that copy the made-up Past paper bank (`src/test/pastpaper-lq/`): one with a
 * table (DSE2091/P2/Q7), one filed under two topics (DSE2090/P2/Q4), one like the teacher's own in another
 * paper, and an MC. The name in the note opens the question with its marking scheme beside the draft (one
 * under the other in a narrow window), by keyboard, click and touch; Esc, ✕ and the scrim go back to the
 * same place, and neither the paper nor the draft has changed. The bank out of reach is said in words.
 * English and 中文. Nothing leaves the machine: a stand-in answers for Mentor, provider hosts are blocked.
 *
 *   node scripts/similar-question-verify.mjs [--out=/tmp/k1088] [--port=3988] [--only=en,zh,small,stacked,offline,mc] [--webkit]
 *
 * Starts `next dev` itself when the URL is not serving.
 */


const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/tmp/k1088');
const PORT = opt('port', '3988');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'en,zh,small,stacked,offline,mc').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Similar question verify';
const TOKEN = 'dsm_similar_verify_0123456789abcdef';
const MENTOR = 'dseconmentor.com';
const BANK_HOST = 'bank.test';
const PACK_DIR = new URL('../src/test/pastpaper-lq/', import.meta.url).pathname;
const DOC_ID = 'similar-verify';
const OWN_ID = 'similar-own';
const OWN_TITLE = 'Uniform test 2025';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const base = () => JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));

/** A classroom worksheet: no cover, no booklet furniture, no answer space anywhere; one MC question. */
function paper() {
  const doc = {
    ...base(),
    id: DOC_ID,
    questions: [
      {
        id: 'mc1',
        type: 'mcq',
        marks: 1,
        blocks: [{ kind: 'paragraph', id: 'm0', text: t('Which of the following is a free good?', '下列哪項是免費物品？') }],
        options: [['Air on a mountain', '山上的空氣'], ['Tap water', '自來水'], ['A public park', '公園'], ['A textbook', '課本']].map(([en, zh], i) => ({ id: `mo${i}`, text: t(en, zh) })),
        answerIndex: 0,
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'mc1' }],
  };
  delete doc.cover;
  return doc;
}

// --- the stand-in Mentor relay ---------------------------------------------------------------------

const TOPIC_PICK = JSON.stringify({ picks: [{ topic: 'in-trade', reason: 'It asks about trade.', reasonZh: '題目關於貿易。' }] });
const PICK = JSON.stringify({ concept: { en: 'gains from trade', zh: '貿易得益' }, picks: [{ code: 'J.trade', reason: 'It asks about trade.', reasonZh: '題目關於貿易。' }] });
const lqPoint = (en, zh, marks) => ({ text: { en, zh }, marks, alternatives: [] });
const lqScheme = (...points) => ({ groups: [{ heading: { en: '', zh: '' }, each: 0, take: 0, max: 0, points }] });
const part = (en, zh, marks, ...points) => ({ text: { en, zh }, marks, scheme: lqScheme(...points), subParts: [] });
const LONGS = {
  // DSE2091/P2/Q7 with other figures: a table in the stem.
  trade: {
    stem: { en: 'Country P and Country Q each use half of their resources for rice and half for cloth. Their output is shown below.\n| | Rice (units) | Cloth (units) |\n| Country P | 80 | 20 |\n| Country Q | 50 | 50 |', zh: '甲國和乙國各用一半資源生產米，一半生產布。它們的產量如下：\n| | 米（單位） | 布（單位） |\n| 甲國 | 80 | 20 |\n| 乙國 | 50 | 50 |' },
    parts: [
      part('Explain whether Country Q will export cloth.', '解釋乙國是否會出口布。', 3, lqPoint('Q gives up 1 rice for a cloth, P gives up 4', '乙國每單位布的成本為 1 單位米，甲國為 4 單位米', 2), lqPoint('Q has the lower cost, so it exports cloth', '乙國成本較低，因此出口布', 1)),
      part('They trade at the ratio below. Calculate Country Q’s gain per unit of cloth exported.\n| Exchange ratio | 1 cloth : 2 rice |', '它們按下列比率貿易。計算乙國每出口一單位布的貿易得益。\n| 交換比率 | 1 布 : 2 米 |', 2, lqPoint('2 − 1 = 1 unit of rice', '2 − 1 = 1 單位米', 2)),
    ],
  },
  // DSE2090/P2/Q4(b), (c): a question the bank files under two topics.
  bakery: {
    stem: { en: 'Kwan runs a small bakery in a housing estate. Suppose three new bakeries open in the estate.', zh: '阿君在一個屋邨經營一間小麵包店。假設屋邨內新開了三間麵包店。' },
    parts: [
      part('State one change Kwan may see in her daily sales.', '指出阿君的每日銷售量可能出現的一項變化。', 1, lqPoint('They fall', '下跌', 1)),
      part('Identify the market structure of bakeries in the estate. Give TWO reasons.', '指出屋邨內麵包店的市場結構。舉出兩個理由。', 4, lqPoint('Monopolistic competition', '壟斷性競爭', 2), lqPoint('Many sellers; differentiated goods', '有很多賣家；產品有差異', 2)),
    ],
  },
  // The teacher's own question in another paper (`ownPaper`).
  lighthouse: {
    stem: { en: 'A lighthouse on a rocky headland guides fishing boats and container ships past the reef every night of the year.', zh: '岩岸岬角上的一座燈塔每晚引導漁船和貨櫃船安全駛過暗礁。' },
    parts: [part('Explain whether the light from the lighthouse is a public good.', '解釋燈塔的燈光是否公共財貨。', 4, lqPoint('Non-rival and non-excludable', '非競爭性及非排他性', 4))],
  },
};
/** DSE2090/P1/Q1 word for word: an MC the near-copy check warns about. */
const MC = JSON.stringify({ questions: [{ stem: { en: 'Mei has one free evening. Which of the following is the cost of her going to the cinema?', zh: '阿美有一個空閒的晚上。下列哪項是她去看電影的成本？' }, statements: [], options: [['The ticket price only', '只有戲票價錢'], ['The most valued other use of that evening', '那個晚上價值最高的其他用途'], ['Every other use of that evening', '那個晚上所有其他用途'], ['Nothing, as the evening is free', '沒有，因為那個晚上是空閒的']].map(([en, zh]) => ({ en, zh })), answer: 1, explanation: { en: 'The cost is the highest-valued option forgone.', zh: '成本是所放棄的價值最高的選擇。' }, angle: 'cinema' }] });

/** Another paper of the teacher's, holding the long question `lighthouse` copies. */
function ownPaper() {
  const { stem, parts } = LONGS.lighthouse;
  const doc = {
    ...base(),
    id: OWN_ID,
    title: t(OWN_TITLE),
    name: OWN_TITLE,
    questions: [{ id: 'own-lq', type: 'structured', blocks: [{ kind: 'paragraph', id: 'o0', text: t(stem.en, stem.zh) }], parts: [{ id: 'op1', blocks: [{ kind: 'paragraph', id: 'o1', text: t(parts[0].text.en, parts[0].text.zh) }], marks: 5, subParts: [] }] }],
    layout: [],
    flow: [{ type: 'question', id: 'own-lq' }],
  };
  delete doc.cover;
  return doc;
}
/** The chat's first read of the message (`plan/readMain.ts`): a new long question. */
const INTENT = (qkind) => JSON.stringify({ kind: 'new', targets: [], like: 0, count: 1, qkind, how: 'change', parts: [], others: [] });
let writing = 'trade';
const reply = (body, raw) => {
  if (raw.includes('Task: chat-intent-read.')) return INTENT(writing === 'mc' ? 'mc' : 'lq');
  if (raw.includes('Task: long-question-topic-pick.')) return TOPIC_PICK;
  if (raw.includes('Task: long-question-draft.')) return JSON.stringify(LONGS[writing]);
  if (raw.includes('Task: question-studio-write.')) return MC;
  if (raw.includes('Task: question-studio-solve.')) return JSON.stringify({ answers: [] });
  return PICK;
};

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
const CREDITS = { status: 'on', balance: 8787, model: 'gemini-4-hydrogen', rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 }, estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 }, extraPct: 10, buyUrl: `https://${MENTOR}/account#ai-credits`, pricingUrl: `https://${MENTOR}/pricing#ai-credits` };
const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`, 'raw.githubusercontent.com', 'cdn.jsdelivr.net'];

// --- the dev server --------------------------------------------------------------------------------

const serving = (b) => fetch(b).then((r) => r.ok).catch(() => false);
let server;
if (!(await serving(URL_BASE))) {
  console.log(`dev server not running at ${URL_BASE} — starting one`);
  server = spawn('node', ['node_modules/next/dist/bin/next', 'dev', '-p', PORT], { stdio: 'ignore', detached: true });
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline && !(await serving(URL_BASE))) await new Promise((r) => setTimeout(r, 500));
}
const stopServer = () => {
  if (!server) return;
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill();
  }
};
const browser = args.includes('--webkit') ? await webkit.launch() : await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

const DEVICES = {
  en: { viewport: { width: 1440, height: 900 }, ui: 'en', paper: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, ui: 'zh-HK', paper: 'zh' },
  small: { viewport: { width: 1024, height: 700 }, ui: 'en', paper: 'en' },
  stacked: { viewport: { width: 700, height: 900 }, ui: 'en', paper: 'en', touch: true },
  offline: { viewport: { width: 1440, height: 900 }, ui: 'zh-HK', paper: 'zh', offline: true },
  mc: { viewport: { width: 1440, height: 900 }, ui: 'en', paper: 'en' },
};

async function open(device) {
  const doc = paper();
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, hasTouch: Boolean(device.touch) });
  context.setDefaultTimeout(20_000);
  const index = JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }, { id: OWN_ID, title: OWN_TITLE, updatedAt: doc.updatedAt }]);
  await context.addInitScript(
    ([version, idx, key, body, ui, paperLang, token, bank, ownKey, own]) => {
      if (!localStorage.getItem('econ-worksheet-index')) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: paperLang }));
        localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: bank }));
        localStorage.setItem('econ-worksheet-index', idx);
        localStorage.setItem(key, body);
        localStorage.setItem(ownKey, own);
        localStorage.setItem('econgen.secret.ai:mentor', token);
        localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
      }
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, index, `econ-worksheet:${doc.id}`, JSON.stringify(doc), device.ui, device.paper, TOKEN, `https://${BANK_HOST}/pastpaper-bank/`, `econ-worksheet:${OWN_ID}`, JSON.stringify(ownPaper())],
  );
  const relay = { generates: [], leaks: [] };
  await context.route((url) => url.hostname === BANK_HOST, (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/pastpaper-bank\//, '');
    // The list is read, a topic can't be: the connection went in between.
    if (device.offline && path !== 'manifest.json') return route.abort('internetdisconnected');
    const file = normalize(join(PACK_DIR, path));
    if (!file.startsWith(PACK_DIR) || !existsSync(file)) return route.fulfill({ status: 404, headers: CORS, body: 'not found' });
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: readFileSync(file, 'utf8') });
  });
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
      relay.generates.push(body.feature);
      const response = { candidates: [{ content: { role: 'model', parts: [{ text: reply(body, raw) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 6200, candidatesTokenCount: 900 } };
      const receipt = { requestId: `req_${relay.generates.length}`, model: 'gemini-4-hydrogen', charged: 12, balance: 8775, estimated: false };
      if (body.stream) return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: `data: ${JSON.stringify(response)}\n\nevent: mentor\ndata: ${JSON.stringify(receipt)}\n\n` });
      return route.fulfill(json({ response, mentor: receipt }));
    }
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

const press = async (locator) => {
  await locator.scrollIntoViewIfNeeded();
  await locator.click();
};
const storedDoc = (page) => page.evaluate((id) => JSON.parse(localStorage.getItem(`econ-worksheet:${id}`) ?? '{}'), DOC_ID);
/** What a sheet inside `selector` prints: its words (in its shadow root) and whether it draws a table. */
const printed = (page, selector) =>
  page.evaluate((sel) => {
    const roots = [...document.querySelectorAll(`${sel} [data-pastpaper-sheet] div`)].map((d) => d.shadowRoot).filter(Boolean);
    return { sheets: roots.length, text: roots.map((r) => r.querySelector('.sheet')?.textContent ?? '').join(' ').replace(/\s+/g, ' '), tables: roots.reduce((n, r) => n + r.querySelectorAll('table').length, 0) };
  }, selector);
const ORIGINAL = '[data-similar-pane="original"]';
const DRAFT = '[data-similar-pane="draft"]';

async function run(name) {
  const device = DEVICES[name];
  const L = `[${name}]`;
  const zh = device.paper === 'zh';
  const mc = name === 'mc';
  const { context, page, errors, relay } = await open(device);
  const shot = (step) => page.screenshot({ path: join(OUT, `${args.includes('--webkit') ? 'wk-' : ''}${name}-${step}.png`) });
  const dialog = page.locator('[data-similar-dialog] [role="dialog"]');
  try {
    const showSidebar = page.locator('[data-show-sidebar], [aria-label="Show sidebar"], [aria-label="顯示側欄"]').first();
    if (!(await page.locator('[data-sidebar-tab="write"]').first().isVisible().catch(() => false))) await press(showSidebar);
    await press(page.locator('[data-sidebar-tab="write"]').first());
    const panel = page.locator('aside [data-write-panel]');
    const composer = panel.locator('[data-chat-composer]');
    await composer.waitFor();
    const made = mc ? '[data-write-draft]' : '[data-long-draft]';
    const ask = async (what, words) => {
      writing = what;
      const before = await panel.locator(made).count();
      await composer.locator('[data-chat-input]').fill(words);
      await press(composer.locator('[data-chat-send]'));
      const go = panel.locator('[data-plan-go]').last();
      await go.waitFor({ timeout: 15_000 }).catch(() => {});
      if (await go.count()) await press(go);
      await page.waitForFunction(([sel, n]) => document.querySelectorAll(`aside [data-write-panel] ${sel}`).length > n, [made, before], { timeout: 40_000 });
      await page.waitForTimeout(800);
    };
    /** The place the teacher was: how far every scroller of the panel is scrolled. */
    const place = () => page.evaluate(() => [...document.querySelectorAll('aside *')].filter((e) => e.scrollTop > 0).map((e) => Math.round(e.scrollTop)).join(','));
    const drafts = () => page.evaluate(() => Object.keys(localStorage).filter((k) => /chat/i.test(k)).sort().map((k) => localStorage.getItem(k)).join('\n'));
    /** Opens the link, judges the window, closes it, and judges that nothing moved. */
    const compare = async (link, { by, close, step, want, draftSays, named }) => {
      await link.scrollIntoViewIfNeeded();
      await page.waitForTimeout(600);
      const was = [await place(), JSON.stringify(await storedDoc(page)), await drafts()];
      if (by === 'keyboard') {
        await link.focus();
        await page.keyboard.press('Enter');
      } else if (by === 'touch') await link.tap();
      else await link.click();
      await dialog.waitFor();
      await page.locator(`${ORIGINAL} [data-pastpaper-sheet], ${ORIGINAL} [data-similar-missing]`).first().waitFor();
      await page.waitForTimeout(900);
      await shot(step);
      if (!want) check(`${L} ${step}: says why it can't be shown`, ((await page.locator('[data-similar-missing="bankError"]').textContent().catch(() => '')) ?? '').startsWith('未能顯示這題'));
      if (want) {
        const got = await printed(page, ORIGINAL);
        check(`${L} ${step}: the real question, with its marking scheme`, got.sheets === want.sheets && want.says.every((w) => got.text.includes(w)) && got.tables >= (want.tables ?? 0), JSON.stringify(got).slice(0, 500));
        const mine = await printed(page, DRAFT);
        check(`${L} ${step}: the draft beside it, with its own`, mine.sheets === 1 && draftSays.every((w) => mine.text.includes(w)), JSON.stringify(mine).slice(0, 500));
      }
      check(`${L} ${step}: named as in the note`, (await page.locator(`${ORIGINAL} h3`).textContent()) === named, await page.locator(`${ORIGINAL} h3`).textContent());
      const [a, b] = [await page.locator(ORIGINAL).boundingBox(), await page.locator(DRAFT).boundingBox()];
      const stacked = device.viewport.width < 800;
      check(`${L} ${step}: ${stacked ? 'one under the other' : 'side by side'}`, stacked ? b.y >= a.y + a.height - 1 && Math.abs(a.x - b.x) < 2 : Math.abs(a.y - b.y) < 2 && b.x >= a.x + a.width - 1, JSON.stringify([a, b]));
      const wide = await page.evaluate(() => [...document.querySelectorAll('[data-similar-dialog] *')].filter((e) => e.scrollWidth > e.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(e).overflowX)).length);
      check(`${L} ${step}: nothing runs off sideways`, wide === 0, String(wide));
      if (stacked) {
        await page.locator(DRAFT).scrollIntoViewIfNeeded();
        await page.locator(DRAFT).evaluate((e) => e.scrollIntoView({ block: 'start' }));
        await page.waitForTimeout(300);
        await shot(`${step}-draft`);
      }
      if (close === 'esc') await page.keyboard.press('Escape');
      else if (close === 'scrim') await page.mouse.click(8, 8);
      else await dialog.getByRole('button', { name: /^(Close|關閉)/ }).first().click();
      await dialog.waitFor({ state: 'detached' });
      await page.waitForTimeout(700);
      check(`${L} ${step}: back on the name, at the same place`, (await link.evaluate((e) => document.activeElement === e)) && (await place()) === was[0], `${was[0]} → ${await place()}`);
      check(`${L} ${step}: paper and draft unchanged`, JSON.stringify(await storedDoc(page)) === was[1] && (await drafts()) === was[2]);
    };
    const linkIn = (i) => panel.locator('[data-long-draft]').nth(i).locator('[data-similar-open]');
    const noteOf = async (i) => (await panel.locator('[data-long-draft]').nth(i).locator('[data-long-note="nearCopy"]').textContent()).trim();

    if (mc) {
      await ask('mc', 'One new MC on opportunity cost');
      await press(panel.locator('[data-write-draft] button[aria-expanded]').first());
      const link = panel.locator('[data-write-details] [data-similar-open]').first();
      await link.waitFor();
      check(`${L} the finding ends with the question's name`, (await link.textContent()) === 'Compare with HKDSE 2090 Paper 1 Q1', await link.textContent());
      await compare(link, { by: 'click', close: 'esc', step: 'mc', named: 'HKDSE 2090 Paper 1 Q1', want: { sheets: 1, says: ['Mei has one free evening'] }, draftSays: ['Mei has one free evening'] });
    } else {
      await ask('trade', zh ? '出一條關於國際貿易的新長題目' : 'A new long question on international trade');
      const q7 = zh ? '香港中學文憑考試 2091 卷二 第 7 題' : 'HKDSE 2091 Paper 2 Q7';
      const note = await noteOf(0);
      check(`${L} the note names the question, no raw id`, (zh ? /^與一條真實題目非常相似：與 .+ 有 \d+% 的用字相同$/ : /^Very close to a real question: \d+% the same words as HKDSE 2091 Paper 2 Q7$/).test(note) && note.includes(q7), note);
      await linkIn(0).scrollIntoViewIfNeeded();
      await shot('note');
      if (device.offline) {
        await compare(linkIn(0), { by: 'click', close: 'button', step: 'offline', named: q7 });
      } else {
        await compare(linkIn(0), {
          by: device.touch ? 'touch' : 'keyboard',
          close: 'esc',
          step: 'table',
          named: q7,
          want: { sheets: 1, tables: 1, says: zh ? ['乙國', '絕對優勢', '不確定'] : ['absolute advantage in producing cloth', 'Uncertain: the two countries'] },
          draftSays: zh ? ['80', '乙國成本較低'] : ['80', 'Q has the lower cost'],
        });
        await ask('bakery', zh ? '再出一條關於麵包店的新長題目' : 'Another new long question, about bakeries');
        const q4 = zh ? '香港中學文憑考試 2090 卷二 第 4 題' : 'HKDSE 2090 Paper 2 Q4';
        await compare(linkIn(1), {
          by: device.touch ? 'touch' : 'click',
          close: 'button',
          step: 'parts',
          named: q4,
          want: { sheets: 2, says: zh ? ['阿君辭去文職工作', '市場結構'] : ['Kwan left an office job', 'market structure'] },
          draftSays: zh ? ['壟斷性競爭'] : ['Monopolistic competition'],
        });
        await ask('lighthouse', zh ? '再出一條關於燈塔的新長題目' : 'Another new long question, about a lighthouse');
        await page.waitForTimeout(1500);
        await compare(linkIn(2), { by: 'click', close: 'scrim', step: 'own', named: `${OWN_TITLE} · Q1`, want: { sheets: 1, says: zh ? ['燈塔'] : ['rocky headland'] }, draftSays: zh ? ['非競爭性'] : ['Non-rival'] });
      }
    }
    check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
    check(`${L} nothing left the machine`, relay.leaks.length === 0, relay.leaks.join(', '));
  } catch (e) {
    check(`${L} ran to the end`, false, e.message.split('\n')[0]);
    await shot('error').catch(() => {});
  } finally {
    await context.close();
  }
}

for (const name of ONLY) await run(name);
await browser.close();
stopServer();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
