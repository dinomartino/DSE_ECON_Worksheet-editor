import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of k-0964 C: an AI change of a draft, reviewed in the ✦ Write panel (Mac size,
 * English and 中文, and a small laptop). A paper chat is seeded with three changed drafts:
 *
 * 1. #1 "rethink option D": only D (and its explanation line) changed. The review shows D struck
 *    and marked, "Unchanged: the stem · options A–C · key A", and Keep / Undo / Try again.
 * 2. #2 the same ask, but the stem moved too: the review names it as not asked.
 * 3. Keep on #1 closes its review, version 2 stays; Undo on #2 shows version 1, version 2 stays
 *    in the list; Try again on #3 sends the same change, from version 1, with "only" (options, D).
 *
 * Nothing leaves the machine: Mentor's host is answered here, every provider host is blocked.
 *
 *   node scripts/draft-review-verify.mjs [--out=/home/workspace/Outbox/k-0964/verify-c] [--port=3964] [--only=mac,zh,laptop]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0964/verify-c');
const PORT = opt('port', '3964');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,laptop').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Draft review verify';
const TOKEN = 'dsm_draft_review_verify_0123456789ab';
const MENTOR = 'dseconmentor.com';
const DOC_ID = 'draft-review-verify';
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


/** The ✦ Write panel's saved chat for the paper: three drafts, each changed by "rethink option D". */
const ASK = 'rethink option D: something like the definition, but actually wrong';
const bi = (en, zh) => ({ en, zh });
const MCQ = {
  kind: 'mcq',
  stem: bi('Used plastic bottles collected for recycling are', '收集作回收的膠樽是'),
  statements: [],
  options: [bi('economic goods because people are willing to incur a cost to collect them.', '經濟物品，因為人們願意付出成本收集它們。'), bi('free goods because they are discarded free of charge.', '免費物品，因為它們被免費丟棄。'), bi('public goods if the recycling bins are provided by the government.', '公共物品，如果回收箱由政府提供。'), bi('producer goods only if they are sold at a positive price.', '生產物品，但只限以正價格出售時。')],
  answerIndex: 0,
  explanation: bi('People give up time to collect them, so they are scarce. Option D is wrong because whether a good is a producer good depends on whether it is used to assist production.', '人們要花時間收集，所以它們是稀少的。D 錯，因為一件物品是否生產物品，取決於它是否用作協助生產。'),
};
const NEW_D = bi('producer goods because they directly satisfy human wants.', '生產物品，因為它們直接滿足人類的慾望。');
const NEW_EXPLANATION = bi('People give up time to collect them, so they are scarce. Option D is wrong because goods that directly satisfy human wants are consumer goods, whereas producer goods are used to assist production.', '人們要花時間收集，所以它們是稀少的。D 錯，因為直接滿足人類慾望的是消費物品，生產物品則用作協助生產。');
const CHECKS = ['shape', 'copy', 'glossary', 'key'].map((id) => ({ id, state: id === 'key' ? 'pass' : 'pass', findings: [] }));
const REQ = { keyPoint: 'A.scarcity', points: [], examples: [], count: 1, level: 'same', shape: 'any', sides: ['en', 'zh'], note: '' };
function changedDraft(id, no, over) {
  const v1 = { id: `${id}-v1`, draft: MCQ, angle: '', status: 'ok', checks: CHECKS, attempt: 1, version: 1, made: { by: 'ai', how: 'write', at: '2026-12-18T09:00:00.000Z' } };
  const v2 = { id: `${id}-v2`, draft: { ...MCQ, options: [...MCQ.options.slice(0, 3), NEW_D], explanation: NEW_EXPLANATION, ...over }, angle: '', status: 'ok', checks: CHECKS, attempt: 1, version: 2, made: { by: 'ai', how: 'change', said: ASK.slice(0, 40), at: '2026-12-18T09:05:00.000Z', from: 1, ask: { kind: 'change', text: ASK, parts: ['options'], options: [3] } } };
  return { id, no, entry: { draft: v2, request: REQ }, older: [v1], state: 'open', turnId: 'a1' };
}
const CHATS = [
  {
    v: 1,
    id: 'review-chat',
    createdAt: '2026-12-18T09:00:00.000Z',
    updatedAt: '2026-12-18T09:05:00.000Z',
    refs: [],
    turns: [{ id: 'u1', role: 'user', text: 'Write an MC about economic goods', refs: [] }, { id: 'a1', role: 'ai', steps: [], notes: [], draftIds: ['dr1', 'dr2', 'dr3'] }],
    drafts: [changedDraft('dr1', 1, {}), changedDraft('dr2', 2, { stem: bi('In Hong Kong, used plastic bottles collected for recycling are', '在香港，收集作回收的膠樽是') }), changedDraft('dr3', 3, {})],
    picks: [{ code: 'A.scarcity', reason: '' }],
    settings: { count: 3, level: 'same', language: 'both' },
    lastText: 'Write an MC about economic goods',
    paper: DOC_ID,
  },
];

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
  en: { title: 'Changed option D and the explanation.', unchanged: 'Unchanged: the stem · options A–C · key A', notAsked: 'Also changed, though you did not ask: the stem.' },
  zh: { title: '已修改選項 D及解釋。', unchanged: '未改：題幹 · 選項 A–C · 答案 A', notAsked: '另外也改了（你沒有要求）：題幹。' },
};

async function open(device) {
  const zh = device.lang === 'zh';
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2 });
  context.setDefaultTimeout(20_000);
  const doc = paper();
  const index = JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]);
  await context.addInitScript(
    ([version, idx, key, body, ui, token, chats]) => {
      if (!localStorage.getItem('econ-worksheet-index')) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'both' }));
        localStorage.setItem('econ-worksheet-index', idx);
        localStorage.setItem(key, body);
        localStorage.setItem('econgen.secret.ai:mentor', token);
        localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
        localStorage.setItem('econgen.paperChats.v1', chats);
      }
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, index, `econ-worksheet:${doc.id}`, JSON.stringify(doc), zh ? 'zh-HK' : 'en', TOKEN, JSON.stringify(CHATS)],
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
      relay.generates.push({ feature: body.feature, modify: raw.includes('Task: question-modify.'), raw });
      const reply = '{}';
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
    const tab = page.locator('[data-sidebar-tab="write"]').first();
    await tab.click();
    await panel.waitFor();
    const row = (no) => panel.locator(`[data-write-draft="${no}"]`);
    const review = (no) => row(no).locator('[data-change-review]');
    await review(1).waitFor();
    await page.waitForTimeout(600);
    const chat = () => page.evaluate(() => JSON.parse(localStorage.getItem('econgen.paperChats.v1') ?? '[]')[0]);

    // 1-2. The reviews.
    const one = await review(1).innerText();
    check(`${L} #1 names what changed`, one.includes(w.title), one.slice(0, 200));
    check(`${L} #1 strikes the old D and marks the new`, (await review(1).locator('del').count()) > 0 && (await review(1).locator('ins').count()) > 0);
    check(`${L} #1 lists what stayed`, one.includes(w.unchanged), one);
    check(`${L} #1 has no not-asked line`, (await review(1).locator('[data-review-not-asked]').count()) === 0);
    const two = await review(2).innerText();
    check(`${L} #2 names the stem as not asked`, two.includes(w.notAsked), two);
    await review(1).scrollIntoViewIfNeeded();
    await shot('1-reviews');
    await review(2).scrollIntoViewIfNeeded();
    await shot('2-not-asked');

    // 3. Keep / Undo / Try again.
    await review(1).locator('[data-review-keep]').click();
    await page.waitForTimeout(500);
    check(`${L} Keep closes #1's review`, (await review(1).count()) === 0);
    let saved = await chat();
    check(`${L} Keep leaves version 2 shown`, saved.drafts[0].entry.draft.version === 2 && saved.drafts[0].entry.draft.made.reviewed === true, JSON.stringify(saved.drafts[0].entry.draft.made));
    await review(2).locator('[data-review-undo]').click();
    await page.waitForTimeout(500);
    saved = await chat();
    check(`${L} Undo shows #2's version 1, version 2 kept`, saved.drafts[1].entry.draft.version === 1 && saved.drafts[1].older.some((v) => v.version === 2), JSON.stringify(saved.drafts[1].entry.draft.made));
    check(`${L} Undo closes #2's review`, (await review(2).count()) === 0);
    const before = relay.generates.length;
    await review(3).locator('[data-review-again]').click();
    const deadline = Date.now() + 15000;
    while (relay.generates.length === before && Date.now() < deadline) await page.waitForTimeout(250);
    const sent = relay.generates.slice(before).find((g) => g.raw.includes('rethink option D'));
    check(`${L} Try again sends the same change with "only"`, Boolean(sent && sent.raw.includes('\\"only\\":{\\"parts\\":[\\"options\\"],\\"options\\":[\\"D\\"]}') && sent.raw.includes('rethink option D')), sent ? sent.raw.slice(0, 300) : 'no write');
    check(`${L} Try again works from version 1`, Boolean(sent && sent.raw.includes('only if they are sold at a positive price')), '');
    await idle(page);
    await shot('3-after');

    check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
    // The question bank's hosts are blocked too (the change reads the bank for its copy check); only an AI host is a leak.
    const aiLeaks = relay.leaks.filter((u) => !/raw\.githubusercontent\.com|cdn\.jsdelivr\.net/.test(u));
    check(`${L} nothing escaped to a real AI host`, aiLeaks.length === 0 && relay.other.length === 0, [...aiLeaks, ...relay.other].join(' '));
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
