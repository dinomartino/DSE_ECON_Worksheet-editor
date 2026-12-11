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
 * offers This paper too (MC only there, no switch yet).
 *
 * Mac (1440) EN and 中文, iPad landscape (1180) and portrait (820), Split View (678) and iPhone
 * (393) EN and 中文, all but the Mac by touch. Shots to --out.
 *
 * Nothing leaves the machine: Mentor's host is answered by a stand-in, the Past paper bank is the
 * made-up pack in `src/test/pastpaper-lq/`, every provider host is blocked, and a check fails if
 * a request escaped.
 *
 *   node scripts/one-chat-verify.mjs [--out=/home/workspace/Outbox/k-0827/step1] [--port=3827] [--only=mac,zh,ipad,ipadp,split,iphone,iphonezh]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0827/step1');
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

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
const CREDITS = { status: 'on', balance: 8787, model: 'gemini-4-hydrogen', rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 }, estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 }, extraPct: 10, buyUrl: `https://${MENTOR}/account#ai-credits`, pricingUrl: `https://${MENTOR}/pricing#ai-credits` };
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
      const reply = LQ_DRAFT;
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
  const pane = page.locator('aside [data-question-draft="eq"]');
  await pane.waitFor();
  await page.waitForTimeout(500);
  check(`${L} 1 Draft opens in the ✦ Write tab`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);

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

  // 6. The paper's chat offers This paper too.
  await press(page.locator('aside [data-question-chat] [data-draft-close]'), device.touch);
  await page.waitForTimeout(400);
  if (narrow) await openSidebar();
  const writeTab = page.locator('[data-sidebar-tab="write"]').first();
  if ((await writeTab.getAttribute('aria-selected')) !== 'true') await press(writeTab, device.touch);
  // A toast ("Question 3 updated") can sit over the composer's + Reference: the opener's own button.
  await press(page.locator('aside [data-write-pick], aside [data-add-reference]').first(), device.touch);
  await picker.waitFor();
  check(`${L} 6 the paper's chat picker has This paper`, (await picker.locator('[data-picker-source="paper"]').count()) === 1);
  check(`${L} 6 and no MC | LQ switch yet (new questions are MC)`, (await picker.locator('[data-picker-kinds]').count()) === 0);
  await press(picker.locator('[data-picker-source="paper"]'), device.touch);
  await picker.locator('[data-paper-card="mc1"]').waitFor();
  await shot('6-studio-this-paper');
  await page.keyboard.press('Escape').catch(() => {});

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing escaped to a real AI host`, relay.leaks.length === 0, relay.leaks.join(', '));
  await context.close();
}

try {
  for (const name of ONLY) {
    try {
      await run(name);
    } catch (error) {
      check(`[${name}] ran to the end`, false, String(error?.message ?? error).split('\n').slice(0, 3).join(' / '));
    }
  }
} finally {
  await browser.close();
  stopServers();
}
console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
