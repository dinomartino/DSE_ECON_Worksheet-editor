import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of k-0964 (the 18 Dec export: ✦ Write misread changes to a question), Mac size,
 * English and 中文, and a small laptop:
 *
 * 1. I: "make Q1 harder" from the paper chat opens Q1's Modify; its proposal waits, and the box
 *    says so with Accept (the export's same words sent twice).
 * 2. D + F: "the explanation of the distracted option dot" lights Options + D on the target chips
 *    and says Send shows a card to check first, nothing spent.
 * 3. B: "change option A and option dot" lights A and D; a tap on Explanation and on A makes it
 *    "option D and explanation"; Send runs that with no read.
 * 4. B: the stand-in AI changes the stem, A, D and the explanation; the card shows D and the
 *    explanation only and names the stem and A as left as they were; Accept writes D only.
 * 5. A: with the question chat closed, the Now line says messages change Q1 unless they say "new".
 *
 * Nothing leaves the machine: Mentor's host is answered here, every provider host is blocked.
 *
 *   node scripts/edit-targets-verify.mjs [--out=/home/workspace/Outbox/k-0964/verify] [--port=3964] [--only=mac,zh,laptop]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0964/verify');
const PORT = opt('port', '3964');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,laptop').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Edit targets verify';
const TOKEN = 'dsm_edit_targets_verify_0123456789ab';
const MENTOR = 'dseconmentor.com';
const DOC_ID = 'edit-targets-verify';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
const CREDITS = { status: 'on', balance: 8787, model: 'gemini-4-hydrogen', rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 }, estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 }, extraPct: 10, buyUrl: `https://${MENTOR}/account#ai-credits`, pricingUrl: `https://${MENTOR}/pricing#ai-credits` };
const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`, 'raw.githubusercontent.com', 'cdn.jsdelivr.net'];

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const base = () => JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
const OPTIONS = [
  ['Used plastic bottles collected for recycling', '收集作回收的膠樽'],
  ['Air in a classroom', '課室內的空氣'],
  ['Sea water', '海水'],
  ['Sunlight', '陽光'],
];
function paper() {
  return {
    ...base(),
    id: DOC_ID,
    questions: [
      {
        id: 'mc1',
        type: 'mcq',
        marks: 1,
        blocks: [{ kind: 'paragraph', id: 'm0', text: t('Which of the following is an economic good?', '下列哪項是經濟物品？') }],
        options: OPTIONS.map(([en, zh], i) => ({ id: `mo${i}`, text: t(en, zh) })),
        answerIndex: 0,
        explanation: t('People pay a cost to collect the bottles.', '人們要付出成本收集膠樽。'),
      },
      {
        id: 'mc2',
        type: 'mcq',
        marks: 1,
        blocks: [{ kind: 'paragraph', id: 'n0', text: t('Which is a public good?', '下列哪項是公共物品？') }],
        options: ['A lighthouse', 'A sandwich', 'A taxi ride', 'A cinema seat'].map((en, i) => ({ id: `no${i}`, text: t(en) })),
        answerIndex: 0,
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'mc1' }, { type: 'question', id: 'mc2' }],
  };
}

/** The stand-in AI's Modify: it changes everything, the stem and option A too (the export's complaint). */
const EVERYTHING = JSON.stringify({
  fields: [
    { id: 'stem1', en: 'Which of the following is a free good?', zh: '下列哪項是免費物品？' },
    { id: 'A', en: 'Used plastic bottles, discarded free of charge', zh: '免費丟棄的膠樽' },
    { id: 'D', en: 'A producer good used to make bottles', zh: '用來製造膠樽的生產物品' },
    { id: 'k1', en: 'D is a producer good, not a free good.', zh: 'D 是生產物品，不是免費物品。' },
  ],
  answer: 'A',
  marks: [],
  tables: [],
  diagrams: [],
  summary: { en: 'Changed the stem, A, D and the explanation.', zh: '修改了題幹、A、D 和解釋。' },
});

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
  mac: { viewport: { width: 1440, height: 900 }, lang: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, lang: 'zh' },
  laptop: { viewport: { width: 1366, height: 768 }, lang: 'en' },
};

const WORDS = {
  en: { harder: 'make Q1 harder', rethink: "Help me to rethink about the explanation of the distracted option dot for explaining wrongly of the producer good.", options: 'change option A and option dot into a producer good', now: 'Working on Q1. Messages change Q1 unless you say “new”.', confirm: 'Send shows it to check first', sure: 'option D and explanation', outside: 'Left as it was, outside what you picked', waiting: 'is waiting above' },
  zh: { harder: 'make Q1 harder', rethink: "Help me to rethink about the explanation of the distracted option dot for explaining wrongly of the producer good.", options: 'change option A and option dot into a producer good', now: '訊息會修改', confirm: '傳送後先給你確認', sure: '選項 D、解釋', outside: '不在你揀的部分，保持原樣', waiting: '的修改等你決定' },
};

async function open(device) {
  const zh = device.lang === 'zh';
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2 });
  context.setDefaultTimeout(20_000);
  const doc = paper();
  const index = JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]);
  await context.addInitScript(
    ([version, idx, key, body, ui, token]) => {
      if (!localStorage.getItem('econ-worksheet-index')) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'both' }));
        localStorage.setItem('econ-worksheet-index', idx);
        localStorage.setItem(key, body);
        localStorage.setItem('econgen.secret.ai:mentor', token);
        localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
      }
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, index, `econ-worksheet:${doc.id}`, JSON.stringify(doc), zh ? 'zh-HK' : 'en', TOKEN],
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
      relay.generates.push({ feature: body.feature, modify: raw.includes('Task: question-modify.') });
      const reply = raw.includes('Task: question-modify.') ? EVERYTHING : '{}';
      const response = { candidates: [{ content: { role: 'model', parts: [{ text: reply }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 6200, candidatesTokenCount: 900 } };
      const receipt = { requestId: `req_${relay.generates.length}`, model: 'gemini-4-hydrogen', charged: 6, balance: 8775, estimated: false };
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

const stored = (page) => page.evaluate((id) => JSON.parse(localStorage.getItem(`econ-worksheet:${id}`) ?? '{}'), DOC_ID);
const plainOf = (rt) => (rt ?? []).map((r) => r.text).join('');
const idle = async (page) => {
  await page.locator('[data-turn="ai"][data-status="working"]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(600);
};

async function run(name) {
  const device = DEVICES[name];
  const w = WORDS[device.lang];
  const L = `[${name}]`;
  const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });
  const { context, page, errors, relay } = await open(device);
  try {
    const panel = page.locator('aside [data-write-panel]');
    const box = () => panel.locator('[data-chat-input]').last();
    const type = async (text) => {
      await box().fill(text);
      await page.waitForTimeout(700);
    };
    const line = () => panel.locator('[data-plan-line]').last();
    const chips = () => panel.locator('[data-plan-chips]').last();
    const pressed = (sel) => chips().locator(`${sel}[aria-pressed="true"]`).count();

    // Open the ✦ Write tab (the sidebar shows by itself at these widths).
    const tab = page.locator('[data-sidebar-tab="write"]').first();
    await tab.click();
    await panel.waitFor();

    // 1. I: a change from the paper chat; its proposal waits and the box says so.
    await type(w.harder);
    await panel.locator('[data-chat-send]').last().click();
    await page.locator('aside [data-question-chat="mc1"]').waitFor();
    await idle(page);
    check(`${L} 1 "make Q1 harder" opened Q1's Modify and asked the AI once`, relay.generates.filter((g) => g.modify).length === 1, JSON.stringify(relay.generates));
    const waiting = panel.locator('[data-proposal-waiting]');
    check(`${L} 1 I: the box says a change is waiting, with Accept`, (await waiting.count()) === 1 && (await waiting.innerText()).includes(w.waiting) && (await waiting.locator('[data-proposal-accept]').count()) === 1, await waiting.innerText().catch(() => ''));
    await shot('1-waiting-proposal');

    // 2. D + F: "the explanation of the distracted option dot": check first, chips Options + D.
    await type(w.rethink);
    check(`${L} 2 D: the line asks to check first, nothing spent`, (await line().getAttribute('data-plan-line')) === 'confirm' && (await line().innerText()).includes(w.confirm), await line().innerText().catch(() => ''));
    check(`${L} 2 F: "option dot" lit Options and D`, (await pressed('[data-plan-chip="options"]')) === 1 && (await pressed('[data-plan-chip-option="D"]')) === 1 && (await pressed('[data-plan-chip-option="A"]')) === 0);
    const chipBox = await chips().boundingBox();
    check(`${L} 2 the chips fit the sidebar`, Boolean(chipBox) && chipBox.x >= 0 && chipBox.x + chipBox.width <= device.viewport.width + 1, JSON.stringify(chipBox));
    await shot('2-confirm-option-d');

    // 3. B: letters lit from the words; a tap changes them; the line follows.
    await type(w.options);
    check(`${L} 3 B: A and D lit from the words`, (await pressed('[data-plan-chip-option="A"]')) === 1 && (await pressed('[data-plan-chip-option="D"]')) === 1);
    await shot('3a-chips-from-words');
    await chips().locator('[data-plan-chip="explanation"]').click();
    await chips().locator('[data-plan-chip-option="A"]').click();
    await page.waitForTimeout(400);
    check(`${L} 3 B: after the taps, D and Explanation lit, A not; the chips say "tapped"`, (await chips().getAttribute('data-plan-chips')) === 'tapped' && (await pressed('[data-plan-chip-option="D"]')) === 1 && (await pressed('[data-plan-chip-option="A"]')) === 0 && (await pressed('[data-plan-chip="explanation"]')) === 1);
    check(`${L} 3 B: the line says what Send runs`, (await line().getAttribute('data-plan-line')) === 'sure' && (await line().innerText()).includes(w.sure), await line().innerText().catch(() => ''));
    await shot('3b-chips-tapped');

    // 4. Send: no read, one Modify; the card shows D and the explanation, names what it left.
    const before = relay.generates.length;
    await panel.locator('[data-chat-send]').last().click();
    await idle(page);
    check(`${L} 4 Send ran Modify with no read`, relay.generates.length === before + 1 && relay.generates.at(-1).modify, JSON.stringify(relay.generates.slice(before)));
    const outside = panel.locator('[data-proposal-outside]').last();
    check(`${L} 4 B: the card names what it left as it was`, (await outside.count()) === 1 && (await outside.innerText()).includes(w.outside), await outside.innerText().catch(() => ''));
    await outside.scrollIntoViewIfNeeded();
    await shot('4-cut-to-the-parts');
    await panel.locator('[data-proposal-accept]').click();
    await page.waitForTimeout(2500);
    const doc = await stored(page);
    const q1 = doc.questions.find((q) => q.id === 'mc1');
    check(`${L} 4 Accept (from the box) wrote option D and the explanation`, plainOf(q1.options[3].text.en) === 'A producer good used to make bottles' && plainOf(q1.explanation?.en) === 'D is a producer good, not a free good.', JSON.stringify([q1.options[3].text.en, q1.explanation]));
    check(`${L} 4 the stem and option A are as they were`, plainOf(q1.blocks[0].text.en) === 'Which of the following is an economic good?' && plainOf(q1.options[0].text.en) === OPTIONS[0][0], JSON.stringify([q1.blocks[0].text.en, q1.options[0].text.en]));

    // 5. A: the question chat closed, the Now line names the question messages change.
    await panel.locator('[data-draft-close]').click();
    await page.waitForTimeout(600);
    const now = panel.locator('[data-chat-now]');
    const nowText = await now.innerText().catch(() => '');
    check(`${L} 5 A: the Now line says messages change Q1`, nowText.includes(w.now), nowText);
    await shot('5-now-line');

    check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
    check(`${L} nothing escaped to a real AI host`, relay.leaks.length === 0 && relay.other.length === 0, [...relay.leaks, ...relay.other].join(' '));
  } catch (error) {
    await page.screenshot({ path: join(OUT, `${name}-error.png`) }).catch(() => {});
    check(`${L} ran to the end`, false, String(error?.message ?? error).split('\n').slice(0, 10).join(' / '));
  } finally {
    await context.close().catch(() => {});
  }
}

for (const name of ONLY) await run(name);
await browser.close();
stopServers();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
