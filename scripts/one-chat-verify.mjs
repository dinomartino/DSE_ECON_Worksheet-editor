import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of the one ✦ Write chat (k-0827, u-3s85 + u-nv71), step by step as it is built.
 *
 * Step 1, references: an empty long question's Draft this question opens in the ✦ Write tab;
 * its Add a reference picker has an MC | LQ switch and a This paper side. An LQ from the Past
 * paper bank, a long question of this paper (the one being drafted listed but not pickable) and
 * one of the teacher's own LQ are added (three, the most), shown as LQ badges, and the Draft
 * request carries all three with their parts and marking schemes. The paper's chat in ✦ Write
 * offers This paper too, with the MC | LQ switch.
 *
 * Step 2, LQ in the paper's chat (k-0797's Draft an LQ dialog gone): the composer's first chip
 * says what it works on; ⚙ → LQ with a total; a request runs the pick and one LQ write, shown as
 * a card in the reply (where it would go, the question as it prints) and a dashed LQ on the
 * page; Accept adds one AI-made, tagged long question with its schemes. The ✦ AI menu's Draft
 * an LQ… opens this chat on LQ, with no dialog.
 *
 * Step 3, one question in the same chat (the separate Draft / Modify pane gone): Draft this
 * question opens the paper's chat (its where bar, one composer) with the question as the first
 * chip and the caret in the box; Draft's settings are in ⚙ (an LQ's marks and parts), inside the
 * window, 44 px on touch. After Accept it goes on as Modify: Reword · Change the focus · Harder ·
 * Easier above the box, no references or ⚙. Another question selected on the page is a dashed
 * chip, and its tap makes it the target while the first one's turns stay above without buttons
 * (Mac and iPad: a narrow window selects through the Content tab). ✕ stays in the tab, the chip
 * back to ＋ New, the question's turns still in the timeline.
 *
 * Step 4, several questions (✦ Rewrite selected questions' dialog gone): ⌘A and the toolbar's ✦ AI →
 * Rewrite selected questions… open this chat with the questions as chips (inside the sidebar,
 * 44 px on touch); Reword sends one call per question and shows one card each with Accept all
 * under them; Accept all rewrites them; ✕ goes back to ＋ New, the run kept without buttons.
 *
 * Mac (1440) EN and 中文, iPad landscape (1180) and portrait (820), Split View (678) and iPhone
 * (393) EN and 中文, all but the Mac by touch. Shots to --out.
 *
 * Nothing leaves the machine: Mentor's host is answered by a stand-in, the Past paper bank is the
 * made-up pack in `src/test/pastpaper-lq/`, every provider host is blocked, and a check fails if
 * a request escaped.
 *
 *   node scripts/one-chat-verify.mjs [--out=/home/workspace/Outbox/k-0827/step4] [--port=3827] [--only=mac,zh,ipad,ipadp,split,iphone,iphonezh]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0827/step4');
const PORT = opt('port', '3827');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,ipad,ipadp,split,iphone,iphonezh').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'One chat verify';
const OWN_TITLE = 'Mock 2026 own';
const TOKEN = 'dsm_one_chat_verify_0123456789abcdef';
const MENTOR = 'dseconmentor.com';
const BANK_HOST = 'bank.test';
const PACK_DIR = new URL('../src/test/pastpaper-lq/', import.meta.url).pathname;
const DOC_ID = 'one-chat-verify';
const OWN_ID = 'one-chat-own';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// --- the papers ----------------------------------------------------------------------------------

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const empty = () => ({ en: [], zh: [] });
const base = () => JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
const schemeOf = (points) => ({ routes: [{ id: 'r', groups: [{ id: 'g', points: points.map(([en, zh, marks], i) => ({ id: `p${i}`, text: t(en, zh), marks })) }] }] });

/** The open paper: an MC question, a long question with a scheme, and an empty long question to draft. */
function paper() {
  return {
    ...base(),
    id: DOC_ID,
    questions: [
      {
        id: 'mc1',
        type: 'mcq',
        marks: 1,
        blocks: [{ kind: 'paragraph', id: 'm0', text: t('Which of the following is a free good?', '下列哪項是免費物品？') }],
        options: ['Air on a mountain', 'Tap water', 'A public park', 'A textbook'].map((en, i) => ({ id: `mo${i}`, text: t(en) })),
        answerIndex: 0,
      },
      {
        id: 'lq',
        type: 'structured',
        tags: ['C.intervention'],
        blocks: [{ kind: 'paragraph', id: 'l0', text: t('The government sets a rent ceiling below the equilibrium rent for flats.', '政府為住宅單位設定低於均衡租金的租金上限。') }],
        parts: [{ id: 'la', blocks: [{ kind: 'paragraph', id: 'la0', text: t('Explain why a shortage of flats arises.', '解釋為何會出現住宅單位短缺。') }], marks: 3, scheme: schemeOf([['Quantity demanded rises', '需求量上升', 1], ['Quantity supplied falls', '供應量下降', 1], ['Qd > Qs at the ceiling', '在上限租金下需求量大於供應量', 1]]) }],
      },
      { id: 'eq', type: 'structured', blocks: [{ kind: 'paragraph', id: 'e0', text: empty() }], parts: [{ id: 'ea', blocks: [{ kind: 'paragraph', id: 'ea0', text: empty() }], marks: 4 }] },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'mc1' }, { type: 'question', id: 'lq' }, { type: 'question', id: 'eq' }],
  };
}

/** The teacher's own saved paper: a long question on trade, with a scheme. */
function ownPaper() {
  return {
    ...base(),
    id: OWN_ID,
    name: OWN_TITLE,
    questions: [
      {
        id: 'own1',
        type: 'structured',
        tags: ['J.trade'],
        blocks: [{ kind: 'paragraph', id: 'o0', text: t('Hong Kong imports rice from Thailand and exports financial services.', '香港從泰國進口白米，並出口金融服務。') }],
        parts: [{ id: 'oa', blocks: [{ kind: 'paragraph', id: 'oa0', text: t('Explain one gain from this trade for Hong Kong.', '解釋香港從這項貿易得到的一項好處。') }], marks: 2, scheme: schemeOf([['Specialise in the good with lower opportunity cost', '專門生產機會成本較低的物品', 1], ['Consume beyond the PPC', '可在生產可能曲線以外消費', 1]]) }],
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'own1' }],
  };
}

// --- the fake Mentor relay -----------------------------------------------------------------------

const LQ_DRAFT = JSON.stringify({
  stem: { en: 'The government sets a minimum wage above the equilibrium wage.', zh: '政府把最低工資定於均衡工資之上。' },
  statements: [],
  options: [],
  answer: 0,
  explanation: { en: '', zh: '' },
  parts: [
    { stem: { en: 'Explain the effect on employment.', zh: '解釋對就業的影響。' }, marks: 2, answer: { en: 'Employment falls.', zh: '就業下降。' }, points: [{ text: { en: 'Quantity of labour demanded falls', zh: '勞力需求量下降' }, marks: 2 }] },
    { stem: { en: 'Explain ONE effect on firms.', zh: '解釋對廠商的一項影響。' }, marks: 2, answer: { en: 'Costs rise.', zh: '成本上升。' }, points: [{ text: { en: 'Production costs rise', zh: '生產成本上升' }, marks: 2 }] },
  ],
  summary: { en: 'Wrote a minimum wage question like your references.', zh: '按你的參考題擬寫了最低工資題。' },
});

/** k-0827 step 2: the studio's key-point pick, and k-0797's whole-LQ write (stem, parts, schemes). */
const PICK = JSON.stringify({ concept: { en: 'gains from trade', zh: '貿易得益' }, picks: [{ code: 'J.trade', reason: 'It asks about trade.', reasonZh: '題目關於貿易。' }] });
const lqPoint = (en, zh, marks) => ({ text: { en, zh }, marks, alternatives: [] });
const lqScheme = (...points) => ({ groups: [{ heading: { en: '', zh: '' }, each: 0, take: 0, max: 0, points }] });
const LONG = JSON.stringify({
  stem: { en: 'Country A and Country B produce rice and cloth.\n| Output per worker | Rice | Cloth |\n| A | 4 | 2 |\n| B | 3 | 3 |', zh: '甲國及乙國生產米及布。\n| 每名工人產量 | 米 | 布 |\n| 甲國 | 4 | 2 |\n| 乙國 | 3 | 3 |' },
  parts: [
    { text: { en: 'Which country has a comparative advantage in cloth? Explain.', zh: '哪個國家在生產布方面有比較優勢？試解釋。' }, marks: 4, scheme: lqScheme(lqPoint('Cost of cloth in A: 2 rice', '甲國布的成本：2 單位米', 1), lqPoint('Cost of cloth in B: 1 rice', '乙國布的成本：1 單位米', 1), lqPoint('B has the lower cost', '乙國成本較低', 2)), subParts: [] },
    { text: { en: 'Explain ONE gain from trade for Country A.', zh: '解釋甲國從貿易中得到的一項好處。' }, marks: 2, scheme: lqScheme(lqPoint('Consumes beyond its PPF', '消費可超越其生產可能曲線', 2)), subParts: [] },
  ],
});

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
const CREDITS = { status: 'on', balance: 8787, model: 'gemini-4-hydrogen', rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 }, estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 }, extraPct: 10, buyUrl: `https://${MENTOR}/account#ai-credits`, pricingUrl: `https://${MENTOR}/pricing#ai-credits` };
/** Rewrite selected questions' reply (k-0827 step 4): each stem said again. */
const REWORD = JSON.stringify({ fields: [{ id: 'stem1', en: 'Reworded by the stand-in AI.', zh: '由替身 AI 改寫。' }], answer: '', keyFits: 'yes', keyWhy: { en: '', zh: '' }, summary: { en: 'Said it another way.', zh: '換了個說法。' } });

const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`, 'raw.githubusercontent.com', 'cdn.jsdelivr.net'];

// --- the dev server ------------------------------------------------------------------------------

const serving = (b) => fetch(b).then((r) => r.ok).catch(() => false);
const servers = [];
async function ensureServer(b, port) {
  if (await serving(b)) return;
  console.log(`dev server not running at ${b} — starting one`);
  const proc = spawn('npx', ['next', 'dev', '-p', port], { stdio: 'ignore', detached: true });
  servers.push(proc);
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline && !(await serving(b))) await new Promise((r) => setTimeout(r, 500));
  if (!(await serving(b))) {
    console.error(`dev server did not come up at ${b}`);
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
  ipad: { viewport: { width: 1180, height: 820 }, touch: true, lang: 'en' },
  ipadp: { viewport: { width: 820, height: 1180 }, touch: true, lang: 'en' },
  split: { viewport: { width: 678, height: 1024 }, touch: true, lang: 'en' },
  iphone: { viewport: { width: 393, height: 852 }, touch: true, mobile: true, lang: 'en' },
  iphonezh: { viewport: { width: 393, height: 852 }, touch: true, mobile: true, lang: 'zh' },
};

async function open(device) {
  const zh = device.lang === 'zh';
  const doc = paper();
  const own = ownPaper();
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, hasTouch: device.touch, isMobile: Boolean(device.mobile) });
  context.setDefaultTimeout(20_000);
  const index = JSON.stringify([
    { id: doc.id, title: TITLE, updatedAt: doc.updatedAt },
    { id: own.id, title: OWN_TITLE, updatedAt: own.updatedAt },
  ]);
  await context.addInitScript(
    ([version, idx, docs, ui, token, bank]) => {
      if (!localStorage.getItem('econ-worksheet-index')) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'both' }));
        localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: bank }));
        localStorage.setItem('econ-worksheet-index', idx);
        for (const [key, body] of docs) localStorage.setItem(key, body);
        localStorage.setItem('econgen.secret.ai:mentor', token);
        localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
      }
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, index, [[`econ-worksheet:${doc.id}`, JSON.stringify(doc)], [`econ-worksheet:${own.id}`, JSON.stringify(own)]], zh ? 'zh-HK' : 'en', TOKEN, `https://${BANK_HOST}/pastpaper-bank/`],
  );
  const relay = { generates: [], other: [], leaks: [] };
  await context.route((url) => url.hostname === BANK_HOST, (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/pastpaper-bank\//, '');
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
      relay.generates.push({ feature: body.feature, raw });
      const reply = body.feature === 'studio.pick' ? PICK : raw.includes('Task: question-rewrite.') ? REWORD : raw.includes('long-question-draft') ? LONG : LQ_DRAFT;
      const response = { candidates: [{ content: { role: 'model', parts: [{ text: reply }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 6200, candidatesTokenCount: 900 } };
      const receipt = { requestId: `req_${relay.generates.length}`, model: 'gemini-4-hydrogen', charged: 12, balance: 8775, estimated: false };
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
  en: { draft: 'Draft this question…', use: 'Use as reference', paper: 'This paper', mine: 'My questions', accept: 'Accept', content: /^Content/ },
  zh: { draft: '擬寫這條題目…', use: '用作參考', paper: '這份試卷', mine: '我的題目', accept: '接受', content: /^內容/ },
};

const storedDoc = (page) => page.evaluate((id) => JSON.parse(localStorage.getItem(`econ-worksheet:${id}`) ?? '{}'), DOC_ID);

/** Toasts ("Question 3 updated") can sit over the composer's chips: close them first. */
async function closeToastsNow(page) {
  for (const close of await page.locator('[data-notice] button[aria-label="Dismiss notification"], [data-notice] button[aria-label="關閉通知"]').all()) await close.click({ timeout: 2000 }).catch(() => {});
  await page.waitForTimeout(300);
}

async function press(locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}

async function run(name) {
  const device = DEVICES[name];
  let page;
  try {
    return await steps(name, device, (p) => (page = p));
  } catch (error) {
    await page?.screenshot({ path: join(OUT, `${name}-error.png`) }).catch(() => {});
    throw error;
  }
}

async function steps(name, device, expose) {
  const w = WORDS[device.lang];
  const L = `[${name}]`;
  const { context, page, errors, relay } = await open(device);
  expose(page);
  const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });
  const narrow = device.viewport.width < 800;

  // A narrow window folds the sidebar to a strip (k-0824): open it, then pick the empty
  // question from the Content list, where its ✦ AI sits in the Question tab's header.
  const openSidebar = async () => {
    const strip = page.locator('[data-side-panel-place="strip"] > div > button').first();
    if (await strip.isVisible().catch(() => false)) {
      await press(strip, device.touch);
      await page.waitForTimeout(400);
    }
  };
  const pickEmpty = async () => {
    if (narrow) {
      await openSidebar();
      await press(page.locator('[data-sidebar-tab="content"]').first(), true);
      await page.waitForTimeout(400);
      await press(page.locator('aside [data-outline-question="eq"], aside [data-question-row="eq"]').first().or(page.locator('aside').getByText(/Untitled question|未命名題目/).first()), true);
    } else await press(page.locator('#print-root [data-question-id="eq"]').first(), device.touch);
    await page.waitForTimeout(700);
  };

  // 1. The empty long question's Draft this question opens in the ✦ Write tab.
  await pickEmpty();
  const chip = page.locator(narrow ? 'aside [data-question-ai="eq"]' : '#print-root [data-question-ai="eq"]').first();
  await press(chip, device.touch);
  await page.waitForTimeout(600);
  await press(page.locator('[data-verb="write.draft"]'), device.touch);
  // Step 3 (k-0827): the ✦ Write tab is always the paper's chat; the question is its target.
  const pane = page.locator('aside [data-write-panel]:has([data-question-draft="eq"])');
  await pane.waitFor();
  await page.waitForTimeout(500);
  check(`${L} 1 Draft opens in the ✦ Write tab`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);
  check(`${L} 1 the same chat: the paper's where bar and one composer`, (await pane.locator('[data-write-where]').count()) === 1 && (await page.locator('aside [data-chat-composer]').count()) === 1);
  const target = pane.locator('[data-chat-target][data-question-target="eq"]');
  check(`${L} 1 the first chip is the question, to draft`, (await target.count()) === 1 && (await target.getAttribute('data-target-mode')) === 'draft', await target.innerText().catch(() => ''));
  check(`${L} 1 the caret waits in the box`, await pane.locator('[data-chat-input]').evaluate((el) => el === document.activeElement));
  // Draft's settings are ⚙'s: an LQ's marks and parts, its key point, the examples tick.
  await press(pane.locator('[data-chat-settings]'), device.touch);
  const qPop = page.locator('[data-chat-settings-pop]');
  await qPop.waitFor();
  check(`${L} 1 ⚙ holds Draft's settings: level, marks, parts`, (await qPop.locator('[data-draft-setting="level"]').count()) === 1 && (await qPop.locator('[data-draft-setting="marks"]').count()) === 1 && (await qPop.locator('[data-draft-setting="parts"]').count()) === 1);
  check(`${L} 1 no MC form for an LQ`, (await qPop.locator('[data-draft-setting="form"]').count()) === 0);
  {
    const box = await qPop.boundingBox();
    const vp = page.viewportSize();
    check(`${L} 1 ⚙ stays inside the window`, Boolean(box && vp) && box.x >= 0 && box.x + box.width <= vp.width + 1 && box.y >= 0, JSON.stringify(box));
    if (device.touch) {
      const small = await qPop.locator('[data-draft-setting] button').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).length);
      check(`${L} 1 ⚙'s choices are 44 px targets`, small === 0, String(small));
    }
  }
  await press(qPop.locator('[data-draft-setting="marks"] button').filter({ hasText: /^8$/ }), device.touch);
  await shot('1-question-settings');
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);
  check(`${L} 1 ⚙ closes and its line says 8 marks`, (await qPop.count()) === 0 && /8/.test(await pane.locator('[data-chat-settings-summary]').innerText()), await pane.locator('[data-chat-settings-summary]').innerText());

  const picker = page.locator('[data-reference-picker]');
  const takePicked = async () => {
    await press(picker.getByRole('button', { name: w.use }), device.touch);
    await picker.waitFor({ state: 'detached' });
    await page.waitForTimeout(300);
  };
  const openPicker = async () => {
    await press(pane.locator('[data-draft-add-ref]'), device.touch);
    await picker.waitFor();
    await page.waitForTimeout(400);
  };

  // 2. The picker has MC | LQ and This paper; an LQ from the Past paper bank.
  await openPicker();
  check(`${L} 2 the picker has an MC | LQ switch`, (await picker.locator('[data-picker-kind="lq"]').count()) === 1);
  check(`${L} 2 and a This paper side`, (await picker.locator('[data-picker-source="paper"]').innerText()).includes(w.paper));
  await press(picker.locator('[data-picker-kind="lq"]'), device.touch);
  await press(picker.locator('[data-picker-source="past"]'), device.touch);
  const card = picker.locator('[data-reference-card]').first();
  if (!(await card.waitFor({ timeout: 8_000 }).then(() => true, () => false))) {
    await press(picker.locator('[data-reference-rail] [data-pastpaper-topic]:not([data-pastpaper-topic=""])').first(), device.touch);
    await card.waitFor({ timeout: 15_000 });
  }
  const bankLabel = (await card.getAttribute('data-reference-card')) ?? '';
  await press(card, device.touch);
  await shot('2-picker-lq-bank');
  await takePicked();
  check(`${L} 2 the bank LQ is a reference, with an LQ badge`, (await pane.locator('[data-draft-refs="1"]').count()) === 1 && (await pane.locator('[data-ref-long]').count()) === 1, bankLabel);

  // 3. This paper: the long question Q2; the one being drafted is listed but can't be picked.
  await openPicker();
  await press(picker.locator('[data-picker-source="paper"]'), device.touch);
  await picker.locator('[data-this-paper]').waitFor();
  check(`${L} 3 This paper stays on LQ and lists the paper's long questions`, (await picker.locator('[data-paper-card="lq"]').count()) === 1 && (await picker.locator('[data-paper-card="mc1"]').count()) === 0);
  check(`${L} 3 the question being drafted can't be picked`, (await picker.locator('[data-paper-card="eq"]').isDisabled()) === true);
  await press(picker.locator('[data-paper-card="lq"]'), device.touch);
  await picker.locator('[data-paper-preview] [data-reference-long]').waitFor();
  await shot('3-picker-this-paper');
  await takePicked();
  check(`${L} 3 two references now`, (await pane.locator('[data-draft-refs="2"]').count()) === 1);

  // 4. My questions, switched to LQ: the teacher's own long question.
  await openPicker();
  await press(picker.locator('[data-picker-source="mine"]'), device.touch);
  const mineCard = picker.locator('[data-my-card]').first();
  await mineCard.waitFor({ timeout: 15_000 });
  check(`${L} 4 My questions lists only the long questions`, (await picker.locator('[data-my-card]').count()) >= 1 && (await picker.locator('[data-my-list]').innerText()).includes('LQ'));
  await press(mineCard, device.touch);
  await picker.locator('[data-my-preview] [data-reference-long]').waitFor({ timeout: 15_000 });
  await takePicked();
  check(`${L} 4 three references, all long questions`, (await pane.locator('[data-draft-refs="3"]').count()) === 1 && (await pane.locator('[data-ref-long]').count()) === 3);
  await shot('4-three-references');

  // 5. Draft with an empty box: all three go with the request, with their parts and schemes.
  await press(pane.locator('[data-chat-send]'), device.touch);
  await page.locator('[data-turn="ai"][data-status="working"]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(600);
  const sent = relay.generates.at(-1)?.raw ?? '';
  check(`${L} 5 the request carries the bank LQ`, sent.includes(bankLabel.split('/')[0]) || sent.includes('DSE'), bankLabel);
  check(`${L} 5 the request carries this paper's Q2 with its scheme`, sent.includes('rent ceiling') && sent.includes('Quantity supplied falls'));
  check(`${L} 5 the request carries the teacher's own LQ with its scheme`, sent.includes('imports rice from Thailand') && sent.includes('Specialise in the good'));
  await shot('5-proposal');
  await press(pane.getByRole('button', { name: w.accept }).last(), device.touch);
  await page.waitForTimeout(2500);
  const stored = (await storedDoc(page)).questions?.find((q) => q.id === 'eq');
  check(`${L} 5 Accept writes the long question in place`, stored?.parts?.length === 2, JSON.stringify(stored?.parts?.map((p) => p.marks)));

  // 5b. Step 3: after the accept the chat goes on as Modify, with the quick buttons above the box.
  if (narrow) await openSidebar();
  const quick = pane.locator('[data-quick-actions]');
  await quick.waitFor({ timeout: 5_000 }).catch(() => {});
  const quickNames = await quick.locator('[data-quick]').evaluateAll((els) => els.map((el) => el.getAttribute('data-quick')));
  check(`${L} 5b quick buttons: Reword, Change the focus, Harder, Easier`, quickNames.join(',') === 'reword,focus,harder,easier', quickNames.join(','));
  check(`${L} 5b the chip now says Modify`, (await pane.locator('[data-question-target="eq"][data-target-mode="modify"]').count()) === 1, await pane.locator('[data-chat-target]').innerText().catch(() => ''));
  check(`${L} 5b no references or ⚙ while it modifies`, (await pane.locator('[data-draft-add-ref]').count()) === 0 && (await pane.locator('[data-chat-settings]').count()) === 0);
  {
    const row = await quick.boundingBox();
    const aside = await page.locator('aside').first().boundingBox();
    check(`${L} 5b the quick row stays inside the sidebar`, Boolean(row && aside) && row.x >= aside.x - 1 && row.x + row.width <= aside.x + aside.width + 1, `${JSON.stringify(row)} in ${JSON.stringify(aside)}`);
    if (device.touch) {
      const small = await quick.locator('[data-quick]').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).length);
      check(`${L} 5b quick buttons are 44 px targets`, small === 0, String(small));
    }
  }
  await shot('5b-modify-quick');

  // 5c. Another question selected on the page: a dashed chip, never swapped in quietly; its tap makes it the target.
  if (!narrow) {
    await press(page.locator('#print-root [data-question-id="mc1"]').first(), device.touch);
    await page.waitForTimeout(600);
    const other = pane.locator('[data-draft-other="mc1"]');
    check(`${L} 5c a dashed chip offers the selected question`, (await other.count()) === 1 && (await pane.locator('[data-question-target="eq"]').count()) === 1, await other.innerText().catch(() => ''));
    await shot('5c-other-selected');
    await press(other, device.touch);
    await page.waitForTimeout(600);
    const mcPane = page.locator('aside [data-write-panel]:has([data-question-chat="mc1"])');
    check(`${L} 5c its tap makes it the target, to modify`, (await mcPane.locator('[data-question-target="mc1"][data-target-mode="modify"]').count()) === 1);
    check(`${L} 5c the long question's part stays in the timeline above, its buttons gone`, (await mcPane.locator('[data-question-segment="eq"]').count()) === 1 && (await mcPane.locator('[data-question-segment="eq"] [data-chat-accept], [data-question-segment="eq"] [data-chat-discard]').count()) === 0);
  } else console.log(`  · ${L} 5c skipped: a narrow window selects a question through the Content tab, which leaves the ✦ Write tab`);

  // 6. ✕ gives the chip back to ＋ New in the same chat; the paper's chat offers This paper too.
  await closeToastsNow(page);
  await press(page.locator('aside [data-draft-close]'), device.touch);
  await page.waitForTimeout(400);
  if (narrow) await openSidebar();
  check(`${L} 6 ✕ stays in the ✦ Write tab`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);
  check(`${L} 6 the chip is ＋ New again, the question's turns still in the timeline`, (await page.locator('aside [data-question-target]').count()) === 0 && /New|新題目/.test(await page.locator('aside [data-chat-target]').innerText().catch(() => '')) && (await page.locator('aside [data-question-segment="eq"]').count()) === 1);
  await shot('6-back-to-new');
  const writeTab = page.locator('[data-sidebar-tab="write"]').first();
  if ((await writeTab.getAttribute('aria-selected')) !== 'true') await press(writeTab, device.touch);
  await press(page.locator('aside [data-write-pick], aside [data-add-reference]').first(), device.touch);
  await picker.waitFor();
  check(`${L} 6 the paper's chat picker has This paper`, (await picker.locator('[data-picker-source="paper"]').count()) === 1);
  // Step 2 (k-0827): the paper's chat writes MC or LQ, so its picker has the switch too.
  check(`${L} 6 and the MC | LQ switch`, (await picker.locator('[data-picker-kinds]').count()) === 1);
  await press(picker.locator('[data-picker-source="paper"]'), device.touch);
  await picker.locator('[data-paper-card="mc1"]').waitFor();
  await shot('6-studio-this-paper');
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);

  // 7. Step 2: ⚙ → LQ in the paper's chat, write one, a lqCard and a dashed LQ on the page, Accept.
  const panel = page.locator('aside [data-write-panel]');
  const composer = panel.locator('[data-chat-composer]');
  // Close the toasts left from step 5 ("Question 3 updated"): they sit over the composer's ⚙.
  const closeToasts = async () => {
    for (const close of await page.locator('[data-notice] button[aria-label="Dismiss notification"], [data-notice] button[aria-label="關閉通知"]').all()) await close.click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(300);
  };
  await closeToasts();
  check(`${L} 7 the composer's first chip says what it works on`, (await composer.locator('[data-chat-target]').count()) === 1, await composer.locator('[data-chat-target]').innerText().catch(() => ''));
  await press(composer.locator('[data-chat-settings]'), device.touch);
  const pop = page.locator('[data-chat-settings-pop]');
  await pop.waitFor();
  check(`${L} 7 ⚙ offers MC | LQ`, (await pop.locator('[data-chat-kind-option]').count()) === 2);
  await press(pop.locator('[data-chat-kind-option="lq"]'), device.touch);
  await pop.locator('[data-chat-marks]').waitFor();
  check(`${L} 7 LQ: marks instead of how many and level`, (await pop.locator('[data-chat-marks-option]').count()) === 5);
  await press(pop.locator('[data-chat-marks-option="6"]'), device.touch);
  const popBox = await pop.boundingBox();
  const vp = page.viewportSize();
  check(`${L} 7 ⚙ stays inside the window`, Boolean(popBox && vp) && popBox.x >= 0 && popBox.x + popBox.width <= vp.width + 1, JSON.stringify(popBox));
  await shot('7-settings-lq');
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);
  const summary = await composer.locator('[data-chat-settings-summary]').innerText();
  check(`${L} 7 the summary says LQ · 6 marks`, summary.startsWith('LQ') && summary.includes('6'), summary);
  const lqBefore = relay.generates.length;
  const questionsBefore = ((await storedDoc(page)).questions ?? []).length;
  await composer.locator('[data-chat-input]').fill(device.lang === 'zh' ? '一條關於比較優勢的長題目，要有表格' : 'A long question on comparative advantage with a table');
  await press(composer.locator('[data-chat-send]'), device.touch);
  const lqCard = panel.locator('[data-long-draft]').first();
  await lqCard.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(800);
  const lqSent = relay.generates.slice(lqBefore);
  check(`${L} 7 one pick, one LQ write`, lqSent.length === 2 && lqSent[0].feature === 'studio.pick' && lqSent[1].feature === 'studio.write', lqSent.map((g) => g.feature).join(','));
  check(`${L} 7 the write asks for 6 marks`, /"totalMarks":\s*6/.test(lqSent[1]?.raw.replace(/\\"/g, '"') ?? ''));
  check(`${L} 7 the reply lists its steps`, (await panel.locator('[data-chat-ai]').last().locator('[data-step]').count()) >= 3);
  check(`${L} 7 the lqCard says where it would go`, (await lqCard.locator('[data-long-number]').count()) === 1, await lqCard.locator('[data-long-number]').innerText().catch(() => ''));
  check(`${L} 7 the lqCard shows the question as it prints`, (await lqCard.locator('[data-long-sheet]').count()) === 1);
  check(`${L} 7 a dashed LQ on the page`, (await page.locator('#print-root [data-ai-ghost][data-ai-ghost-status]').count()) >= 1);
  check(`${L} 7 nothing in the paper yet`, ((await storedDoc(page)).questions ?? []).length === questionsBefore);
  const cardBox = await lqCard.boundingBox();
  const asideBox = await page.locator('aside').first().boundingBox();
  check(`${L} 7 the lqCard fits the sidebar`, Boolean(cardBox && asideBox) && cardBox.x >= asideBox.x - 1 && cardBox.x + cardBox.width <= asideBox.x + asideBox.width + 1, `${JSON.stringify(cardBox)} in ${JSON.stringify(asideBox)}`);
  if (device.touch) check(`${L} 7 Accept is a 44 px target`, ((await lqCard.locator('[data-long-accept]').boundingBox())?.height ?? 0) >= 44);
  await lqCard.scrollIntoViewIfNeeded();
  await shot('7-lq-card');
  await press(lqCard.locator('[data-long-accept]'), device.touch);
  await page.waitForTimeout(2000);
  const after = (await storedDoc(page)).questions ?? [];
  const made = after.find((q) => q.type === 'structured' && q.aiMade && (q.tags ?? []).includes('J.trade'));
  check(`${L} 7 Accept adds one AI-made long question, tagged`, after.length === questionsBefore + 1 && Boolean(made), String(after.length));
  check(`${L} 7 with both parts and their schemes`, made?.parts?.length === 2 && made.parts.every((p) => p.scheme), JSON.stringify(made?.parts?.map((p) => p.marks)));
  check(`${L} 7 the lqCard says it is in the paper`, (await panel.locator('[data-long-draft][data-state="added"]').count()) === 1);
  await shot('7-accepted');

  // 8. The ✦ AI menu's Draft an LQ… opens this chat on LQ: no dialog.
  await press(composer.locator('[data-chat-settings]'), device.touch);
  await press(page.locator('[data-chat-settings-pop] [data-chat-kind-option="mc"]'), device.touch);
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);
  // The top bar's ✦ AI door (step 5 filled the empty question, and a narrow window may hide the page's chips).
  const door = page.locator('[data-ai-door]:visible').first();
  if (await door.count()) await press(door, device.touch);
  else await press(page.locator('#print-root [data-question-ai]').first(), device.touch);
  await page.waitForTimeout(600);
  await press(page.locator('[data-verb="create.lqDraft"]'), device.touch);
  await page.waitForTimeout(1000);
  check(`${L} 8 Draft an LQ opens no dialog`, (await page.getByRole('dialog').count()) === 0);
  if (narrow) await openSidebar();
  check(`${L} 8 it opens the ✦ Write tab`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);
  const summary2 = await page.locator('aside [data-write-panel] [data-chat-settings-summary]').innerText().catch(() => '');
  check(`${L} 8 on LQ`, summary2.startsWith('LQ'), summary2);
  await shot('8-menu-row');

  // 9. Step 4: several questions (⌘A, the toolbar's ✦ AI → Rewrite selected questions…) in the same chat.
  await page.keyboard.press('Escape').catch(() => {});
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.locator('#print-root .paper').first().click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.press('ControlOrMeta+a');
  await page.waitForTimeout(700);
  const door9 = page.locator('[data-ai-door]:visible').first();
  await press(door9, device.touch);
  await page.waitForTimeout(700);
  const rewriteRow = page.locator('[data-verb="write.rewrite"]');
  const rowOk = (await rewriteRow.count()) === 1 && (await rewriteRow.locator('[data-reason]').count()) === 0;
  check(`${L} 9 ⌘A: the toolbar's ✦ AI offers Rewrite selected questions…`, rowOk, (await rewriteRow.count()) ? await rewriteRow.innerText() : 'absent');
  if (rowOk) {
    const before9 = relay.generates.length;
    await press(rewriteRow, device.touch);
    await page.waitForTimeout(800);
    if (narrow) await openSidebar();
    const rw = page.locator('aside [data-write-panel]:has([data-rewrite-target])');
    await rw.waitFor({ timeout: 8000 });
    check(`${L} 9 it opens this chat, no dialog`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1 && (await page.getByRole('dialog').count()) === 0 && (await page.locator('aside [data-chat-composer]').count()) === 1);
    const chips = await rw.locator('[data-rewrite-chip]').count();
    check(`${L} 9 the selected questions are the chips`, chips >= 2, String(chips));
    {
      const row = await rw.locator('[data-rewrite-target]').boundingBox();
      const aside = await page.locator('aside').first().boundingBox();
      check(`${L} 9 the chips wrap inside the sidebar`, Boolean(row && aside) && row.x >= aside.x - 1 && row.x + row.width <= aside.x + aside.width + 1, `${JSON.stringify(row)} in ${JSON.stringify(aside)}`);
      if (device.touch) {
        const small = await rw.locator('[data-quick], [data-rewrite-close], [data-chat-send]').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).length);
        check(`${L} 9 its controls are 44 px targets`, small === 0, String(small));
      }
    }
    await shot('9-rewrite-target');
    await press(rw.locator('button[data-quick="reword"]'), device.touch);
    const thread = rw.locator('[data-rewrite-thread][data-rewrite-current]');
    await thread.locator('[data-rewrite-accept-all]').waitFor({ timeout: 30_000 });
    await page.waitForTimeout(600);
    const asked9 = relay.generates.slice(before9);
    check(`${L} 9 one rewrite call per question`, asked9.length === chips && asked9.every((g) => g.feature === 'rewrite'), `${asked9.length} for ${chips}`);
    check(`${L} 9 one card per question, Accept all under them`, (await thread.locator('[data-rewrite-entry]').count()) === chips && (await thread.locator('[data-rewrite-accept-all]').count()) === 1);
    {
      const card = await thread.locator('[data-rewrite-entry]').first().boundingBox();
      const aside = await page.locator('aside').first().boundingBox();
      check(`${L} 9 the cards fit the sidebar`, Boolean(card && aside) && card.x >= aside.x - 1 && card.x + card.width <= aside.x + aside.width + 1, `${JSON.stringify(card)} in ${JSON.stringify(aside)}`);
    }
    await thread.locator('[data-rewrite-entry]').first().scrollIntoViewIfNeeded();
    await shot('9-rewrite-cards');
    const docBefore = JSON.stringify((await storedDoc(page)).questions);
    await press(thread.locator('[data-rewrite-accept-all]'), device.touch);
    await page.waitForTimeout(2000);
    const after9 = (await storedDoc(page)).questions ?? [];
    check(`${L} 9 Accept all rewrites them`, JSON.stringify(after9) !== docBefore && JSON.stringify(after9).includes('Reworded by the stand-in AI.'));
    await closeToastsNow(page);
    await press(rw.locator('[data-rewrite-close]'), device.touch);
    await page.waitForTimeout(500);
    if (narrow) await openSidebar();
    check(`${L} 9 ✕: back to ＋ New, the run kept in the timeline without buttons`, (await page.locator('aside [data-rewrite-target]').count()) === 0 && (await page.locator('aside [data-rewrite-thread]').count()) === 1 && (await page.locator('aside [data-rewrite-accept-all]').count()) === 0);
    await shot('9-rewrite-closed');
  }

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing escaped to a real AI host`, relay.leaks.length === 0, relay.leaks.join(', '));
  await context.close();
}

try {
  for (const name of ONLY) {
    try {
      await run(name);
    } catch (error) {
      check(`[${name}] ran to the end`, false, String(error?.message ?? error).split('\n').slice(0, 14).join(' / '));
    }
  }
} finally {
  await browser.close();
  stopServers();
}
console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
