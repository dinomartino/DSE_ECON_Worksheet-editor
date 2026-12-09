import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of ✦ Draft an LQ (k-0797): a selected question's ✦ AI chip opens the ✦ AI menu
 * with Draft an LQ…; the dialog asks what to test and a total (no topic picker); the three steps
 * run against a faked Mentor relay (the studio's key-point pick, then one write); the real long
 * questions it was written like come from the Past paper bank (the made-up pack,
 * `src/test/pastpaper-lq/`, served by a stand-in host) **and** the teacher's own saved paper;
 * the question shows as its Teacher version with the marking scheme; nothing changes until Add;
 * Add is one commit (AI-made, tagged with the key point) and Undo takes it out. Mac (1440),
 * 中文 on the Mac, iPad portrait (touch), iPad Split View (678, touch), iPhone (390, touch).
 *
 * Nothing leaves the machine: Mentor's host and the bank's are answered by stand-ins, every
 * provider host is blocked, and a check fails if a request escaped.
 *
 *   node scripts/lq-draft-verify.mjs [--out=/home/workspace/Outbox/k-0797/shots] [--port=3797] [--only=mac,zh,ipad,split,iphone]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0797/shots');
const PORT = opt('port', '3797');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,ipad,split,iphone').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'LQ draft verify';
const OWN_TITLE = 'Mock 2026 own';
const TOKEN = 'dsm_lq_draft_verify_0123456789abcdef';
const MENTOR = 'dseconmentor.com';
const BANK_HOST = 'bank.test';
const PACK_DIR = new URL('../src/test/pastpaper-lq/', import.meta.url).pathname;
const DOC_ID = 'lq-draft-verify';
const OWN_ID = 'lq-draft-own';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// --- the papers ----------------------------------------------------------------------------------

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const base = () => JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
const schemeOf = (points) => ({ routes: [{ id: 'r', groups: [{ id: 'g', points: points.map(([en, zh, marks], i) => ({ id: `p${i}`, text: t(en, zh), marks })) }] }] });

/** The open paper: one long question with dotted answer space (an LQ worksheet). */
function paper() {
  return {
    ...base(),
    id: DOC_ID,
    questions: [
      {
        id: 'lq',
        type: 'structured',
        blocks: [{ kind: 'paragraph', id: 'lq0', text: t('The government sets a rent ceiling below the equilibrium rent for flats.', '政府為住宅單位設定低於均衡租金的租金上限。') }],
        parts: [{ id: 'pa', blocks: [{ kind: 'paragraph', id: 'pa0', text: t('Explain why a shortage of flats arises.', '解釋為何會出現住宅單位短缺。') }], marks: 2, answerSpace: 5 }],
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'lq' }],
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
        parts: [
          { id: 'oa', blocks: [{ kind: 'paragraph', id: 'oa0', text: t('Explain one gain from this trade for Hong Kong.', '解釋香港從這項貿易得到的一項好處。') }], marks: 2, scheme: schemeOf([['Specialise in the good with lower opportunity cost', '專門生產機會成本較低的物品', 1], ['Consume beyond the PPC', '可在生產可能曲線以外消費', 1]]) },
        ],
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'own1' }],
  };
}

// --- the fake Mentor relay: the pick, then the write ---------------------------------------------

const PICK = JSON.stringify({ concept: { en: 'comparative advantage and gains from trade', zh: '比較優勢與貿易得益' }, picks: [{ code: 'J.trade', reason: 'It asks about gains from trade.', reasonZh: '題目關於貿易得益。' }] });
const pt = (en, zh, marks) => ({ text: { en, zh }, marks, alternatives: [] });
const sch = (...points) => ({ groups: [{ heading: { en: '', zh: '' }, each: 0, take: 0, max: 0, points }] });
const DRAFT = JSON.stringify({
  stem: {
    en: 'Country A and Country B can each produce rice and cloth. Their outputs per worker per day are shown below.\n| | Rice (kg) | Cloth (m) |\n| Country A | 40 | 20 |\n| Country B | 30 | 30 |',
    zh: '甲國和乙國都可生產白米和布料。每名工人每日的產量如下。\n| | 白米（公斤） | 布料（米） |\n| 甲國 | 40 | 20 |\n| 乙國 | 30 | 30 |',
  },
  parts: [
    { text: { en: 'Which country has an absolute advantage in producing rice? Explain.', zh: '哪個國家在生產白米方面有絕對優勢？試解釋。' }, marks: 2, scheme: sch(pt('Country A', '甲國', 1), pt('Each worker produces more rice (40 kg > 30 kg)', '每名工人生產較多白米（40 公斤 > 30 公斤）', 1)), subParts: [] },
    {
      text: { en: 'Refer to the table.', zh: '參考上表。' },
      marks: 0,
      scheme: { groups: [] },
      subParts: [
        { text: { en: 'Calculate the opportunity cost of 1 m of cloth in each country.', zh: '計算每個國家生產 1 米布料的機會成本。' }, marks: 2, scheme: sch(pt('A: 2 kg of rice', '甲國：2 公斤白米', 1), pt('B: 1 kg of rice', '乙國：1 公斤白米', 1)) },
        { text: { en: 'Explain which country should export cloth.', zh: '解釋哪個國家應出口布料。' }, marks: 2, scheme: sch(pt('Country B', '乙國', 1), pt('Its opportunity cost of cloth is lower', '它生產布料的機會成本較低', 1)) },
      ],
    },
  ],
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
  ipad: { viewport: { width: 1024, height: 1366 }, touch: true, lang: 'en' },
  split: { viewport: { width: 678, height: 1024 }, touch: true, lang: 'en' },
  iphone: { viewport: { width: 390, height: 844 }, touch: true, mobile: true, lang: 'en' },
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
  const relay = { generates: [], other: [], leaks: [], bank: [] };
  await context.route((url) => url.hostname === BANK_HOST, (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/pastpaper-bank\//, '');
    relay.bank.push(path);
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
      const reply = raw.includes('Task: long-question-draft.') ? DRAFT : PICK;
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
  en: { row: 'Draft an LQ…', ask: 'What should it test?', draft: 'Draft', add: 'Add to paper', undo: 'Undo', done: 'Done', yours: 'Yours', pastPaper: 'Past paper' },
  zh: { row: '草擬 LQ…', ask: '題目要考核甚麼？', draft: '草擬', add: '加入試卷', undo: '復原', done: '完成', yours: '你的', pastPaper: '歷屆試題' },
};

const storedDoc = (page) => page.evaluate((id) => JSON.parse(localStorage.getItem(`econ-worksheet:${id}`) ?? '{}'), DOC_ID);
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

  // 1. Select the long question and open its ✦ AI menu (on the iPhone, from the Content list:
  // its editor's sheet has no room beside the panels, a known open problem in STATUS).
  if (device.mobile) {
    await press(page.getByRole('button', { name: /^Content/ }).first(), true).catch(() => {});
    await page.waitForTimeout(400);
    await press(page.locator('aside').getByText(/rent ceiling/).first(), true);
  } else await press(page.locator('#print-root [data-question-id="lq"]').first(), device.touch);
  await page.waitForTimeout(700);
  const narrow = device.viewport.width < 800;
  const chip = page.locator(narrow ? 'aside [data-question-ai="lq"]' : '#print-root [data-question-ai="lq"]').first();
  await press(chip, device.touch);
  await page.waitForTimeout(700);
  const row = page.locator('[data-verb="create.lqDraft"]');
  check(`${L} 1 the ✦ AI menu lists "${w.row}"`, (await row.count()) === 1 && (await row.innerText()).includes(w.row), String(await row.count()));
  await shot('1-menu');

  // 2. The ask: what to test, a total; no topic picker.
  await press(row, device.touch);
  const ask = page.getByTestId('lq-draft-ask');
  await ask.waitFor();
  check(`${L} 2 the dialog asks "${w.ask}"`, (await ask.getByText(w.ask).count()) === 1);
  check(`${L} 2 no topic picker`, (await ask.locator('select').count()) === 0);
  await page.locator('[data-testid="lq-draft-ask"] textarea').fill(device.lang === 'zh' ? '比較優勢與貿易得益，包括計算機會成本' : 'Comparative advantage and gains from trade, with an opportunity cost calculation');
  await press(page.locator('[data-marks="6"]'), device.touch);
  await page.waitForTimeout(300);
  const askBox = await page.getByRole('dialog').last().boundingBox();
  check(`${L} 2 the dialog fits the screen`, Boolean(askBox) && askBox.x >= 0 && askBox.x + askBox.width <= device.viewport.width + 1, JSON.stringify(askBox));
  await shot('2-ask');

  // 3. Draft: the pick, then one write with real LQ from the bank and from the teacher's paper.
  const before = JSON.stringify(await storedDoc(page));
  await press(page.locator('[data-lq-draft-run]'), device.touch);
  const review = page.getByTestId('lq-draft-review');
  await review.waitFor({ timeout: 45_000 });
  await page.waitForTimeout(1200);
  const features = relay.generates.map((g) => g.feature);
  check(`${L} 3 two AI calls: the pick, then the write`, features.join(',') === 'studio.pick,studio.write', features.join(','));
  const write = relay.generates.find((g) => g.raw.includes('Task: long-question-draft.'))?.raw ?? '';
  check(`${L} 3 the write carries a bank LQ on trade`, write.includes('DSE2091/P2/Q7'), write.slice(0, 200));
  check(`${L} 3 …and the teacher's own LQ`, write.includes('Hong Kong imports rice from Thailand'));
  check(`${L} 3 the bank was read from its stand-in host`, relay.bank.includes('manifest.json') && relay.bank.some((p) => p.startsWith('lq/')), relay.bank.join(' '));
  check(`${L} 3 the key point the AI picked is shown`, (await review.locator('[data-pick="J.trade"]').count()) === 1);
  check(`${L} 3 the real LQ it was written like: bank and yours`, (await review.locator('[data-lq-example="bank"]').count()) >= 1 && (await review.locator('[data-lq-example="mine"]').count()) === 1);
  check(`${L} 3 the question shows as it prints, scheme included`, (await review.locator('[data-lq-draft-sheet]').count()) === 1);
  check(`${L} 3 no notes on a clean draft`, (await review.locator('[data-lq-notes]').count()) === 0);
  check(`${L} 3 nothing written before Add`, JSON.stringify(await storedDoc(page)) === before);
  const box = await page.getByRole('dialog').last().boundingBox();
  check(`${L} 3 the review fits the screen`, Boolean(box) && box.x >= 0 && box.x + box.width <= device.viewport.width + 1, JSON.stringify(box));
  await shot('3-review');
  await shot('3-review-full', { fullPage: true });

  // 4. Add: one commit, AI-made, tagged; Undo takes it out.
  await press(page.locator('[data-lq-draft-add]'), device.touch);
  await waitSaved(page);
  const added = await storedDoc(page);
  const fresh = added.questions?.find((q) => q.id !== 'lq');
  check(`${L} 4 Add puts one long question in the paper`, added.questions?.length === 2 && fresh?.type === 'structured', String(added.questions?.length));
  check(`${L} 4 it is AI-made and tagged with the key point`, fresh?.aiMade === true && JSON.stringify(fresh?.tags) === '["J.trade"]', JSON.stringify(fresh?.tags));
  check(`${L} 4 parts, sub-parts, marks and schemes as drafted`, fresh?.parts?.length === 2 && fresh.parts[1].subParts?.length === 2 && Boolean(fresh.parts[0].scheme), JSON.stringify(fresh?.parts?.map((p) => p.marks)));
  check(`${L} 4 dotted answer space under each part (an LQ worksheet)`, fresh?.parts?.[0]?.answerSpace > 0);
  await shot('4-added');
  await press(page.getByTestId('lq-draft-review').locator('..').locator('..').getByRole('button', { name: w.undo, exact: true }).first(), device.touch).catch(async () => {
    await press(page.getByRole('button', { name: w.undo, exact: true }).first(), device.touch);
  });
  await waitSaved(page);
  check(`${L} 4 Undo takes it out`, (await storedDoc(page)).questions?.length === 1);
  await press(page.getByRole('button', { name: w.done, exact: true }).last(), device.touch).catch(() => page.keyboard.press('Escape'));
  await page.waitForTimeout(400);

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing escaped to a real AI or bank host`, relay.leaks.length === 0 && relay.other.length === 0, [...relay.leaks, ...relay.other].join(' '));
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
