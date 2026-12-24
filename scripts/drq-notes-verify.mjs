import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright-core';
import { reply } from './ai-mock-server.mjs';
import { startBankServer } from './studio-verify-kit.mjs';

/**
 * "Use my notes" for a DRQ (k-1077) in a browser, against a stand-in DSEcon Mentor as
 * `studio-notes-verify.mjs` has it (nothing leaves the machine, no real AI, no real notes).
 *
 *   chat  the plan, the write and a change each carry `grounding` and the notes rule, and their
 *         reply says so; the cost falls when the switch goes off, and then no request says
 *         anything of notes. Then what could break it: the switch moved while a call runs, notes that
 *         can't be had, a DRQ reopened from storage, an account signed out.
 *   news  the switch stands beside "Plan the DRQ"; reading the news never uses notes, its plan does.
 *   none  an account Mentor offers no notes (every other teacher): no switch, nothing sent.
 *
 *   npx next dev -p 3177
 *   node scripts/drq-notes-verify.mjs [--url=http://localhost:3177] [--out=/tmp/drq-notes] [--only=chat-mac,…] [--webkit]
 */

const opt = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3177');
const OUT = opt('out', '/tmp/drq-notes');
const BANK_PORT = Number(opt('bank-port', '8977'));
const BANK = `http://localhost:${BANK_PORT}/`;
mkdirSync(OUT, { recursive: true });

const MAC = { width: 1440, height: 900 };
const LAPTOP = { width: 1366, height: 768 };
const RUNS = {
  'chat-mac': { kind: 'chat', viewport: MAC, ui: 'en', notes: true },
  'chat-laptop': { kind: 'chat', viewport: LAPTOP, ui: 'zh-HK', notes: true },
  'news-mac': { kind: 'news', viewport: MAC, ui: 'zh-HK', notes: true },
  'news-laptop': { kind: 'news', viewport: LAPTOP, ui: 'en', notes: true },
  'none-laptop': { kind: 'none', viewport: LAPTOP, ui: 'en', notes: false },
};
const ONLY = opt('only', Object.keys(RUNS).join(',')).split(',');

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TOKEN = 'dsm_drq_notes_verify_0123456789';
const MENTOR = 'dseconmentor.com';
const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`];
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
const RULE = 'The notes are never evidence';

let failures = 0;
let passed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (ok) passed += 1;
  else failures += 1;
};

const bi = (en, zh) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const NOW = '2026-12-24T00:00:00.000Z';
const PAPER = {
  schemaVersion: 1, id: 'drq-notes', name: 'DRQ notes',
  title: bi('DRQ notes', '資料回應題筆記'), instructions: bi('Answer ALL questions.', '回答全部問題。'),
  fonts: { latin: 'Times New Roman', eastAsia: 'PMingLiU' },
  pageSetup: { paper: 'A4', orientation: 'portrait', margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
  header: { enabled: true, rule: false, showOnFirstPage: true, bands: [] }, footer: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  questions: [{ id: 'lq1', type: 'structured', blocks: [{ kind: 'paragraph', id: 'lq1-b', text: bi('A town sets a rent ceiling on flats.', '某市鎮為住宅單位設定租金上限。') }], parts: [{ id: 'lq1-a', blocks: [{ kind: 'paragraph', id: 'lq1-ab', text: bi('Explain why a shortage arises.', '解釋為何會出現短缺。') }], marks: 3, answerSpace: 4 }] }],
  layout: [], flow: [{ type: 'question', id: 'lq1' }], createdAt: NOW, updatedAt: NOW,
};
const credits = (notes) => ({
  status: 'on', balance: 900, unlimited: false, model: 'gemini-4-hydrogen',
  rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 },
  estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 }, extraPct: 10,
  buyUrl: `https://${MENTOR}/account#ai-credits`, pricingUrl: `https://${MENTOR}/pricing#ai-credits`,
  ...(notes ? { grounding: { status: 'on' } } : {}),
});
const LINK = 'https://news.example.com/ferry';
const LINKS = { [LINK]: { html: '<title>Ferry fares to rise | Made-up Daily</title><meta property="og:site_name" content="Made-up Daily"><meta property="article:published_time" content="2026-11-02"><article><h1>Ferry fares to rise</h1><p>The Harbour Ferry Company said on Monday that its adult fare would rise by 20% to $6 from December. About 40,000 people take the ferry each day. The company expects to lose about 5% of its riders.</p><p>Fuel and wages cost more than last year, the company said. Riders were not asked for their views before the decision was made.</p></article>' } };

function openAiBody(request) {
  const text = (parts) => (Array.isArray(parts) ? parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('') : '');
  return { messages: [{ role: 'system', content: text(request?.systemInstruction?.parts) }, ...(request?.contents ?? []).map((c) => ({ role: c.role === 'model' ? 'assistant' : 'user', content: text(c.parts) }))] };
}
const TASKS = { 'Task: drq-plan.': 'plan', 'Task: drq-write.': 'write', 'Task: drq-edit.': 'edit', 'Task: news-what-happened.': 'news' };

async function open(browser, run) {
  const context = await browser.newContext({ viewport: run.viewport, deviceScaleFactor: 2 });
  context.setDefaultTimeout(30_000);
  await context.addInitScript(([version, paper, ui, token, bank, links]) => {
    window.__ECON_FAKE_LINKS__ = links;
    if (sessionStorage.getItem('dn-seeded')) return;
    sessionStorage.setItem('dn-seeded', '1');
    localStorage.clear();
    const put = (k, v) => localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    put('econ-worksheet-last-seen-version', version);
    put('econgen.settings.language', { v: 1, ui, paper: 'bilingual' });
    put('econ-worksheet-index', [{ id: paper.id, title: paper.name, updatedAt: paper.updatedAt }]);
    put(`econ-worksheet:${paper.id}`, paper);
    put('econgen.secret.ai:mentor', token);
    put('econgen.settings.ai', { provider: 'mentor', ownProvider: 'gemini' });
    put('econgen.settings.pastPapers', { v: 1, mode: 'custom', url: bank });
  }, [VERSION, PAPER, run.ui, TOKEN, BANK, LINKS]);
  // `status`: how the notes lookup goes; `wait`: ms an answer takes; `signedIn`: the token still works.
  const relay = { sent: [], leaks: [], status: 'used', wait: 0, signedIn: true };
  await context.route((url) => url.hostname === MENTOR, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/app/v1', '');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (!relay.signedIn || req.headers()['authorization'] !== `Bearer ${TOKEN}`) return route.fulfill(json({ error: 'unauthorized' }, 401));
    if (path === '/ai/credits') return route.fulfill(json(credits(run.notes)));
    if (path !== '/ai/generate') return route.fulfill(json({ error: 'not_found' }, 404));
    const raw = req.postData() ?? '{}';
    const body = JSON.parse(raw);
    const messages = openAiBody(body.request);
    const task = Object.entries(TASKS).find(([marker]) => messages.messages[0].content.includes(marker))?.[1] ?? 'other';
    relay.sent.push({ task, raw, grounding: body.grounding, rule: messages.messages[0].content.includes(RULE) });
    if (relay.wait) await new Promise((r) => setTimeout(r, relay.wait));
    const text = reply(messages).choices[0].message.content;
    const response = { candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 4200, candidatesTokenCount: 600 } };
    const notes = body.grounding ? { grounding: { status: relay.status, passages: relay.status === 'used' ? 4 : 0, topics: [], keyPoints: [] } } : {};
    const mentor = { requestId: `r${relay.sent.length}`, model: 'gemini-4-hydrogen', charged: 9, balance: 890, estimated: false, ...notes };
    if (body.stream) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/event-stream', body: `data: ${JSON.stringify(response)}\n\nevent: mentor\ndata: ${JSON.stringify(mentor)}\n\n` });
    return route.fulfill(json({ response, mentor }));
  });
  await context.route((url) => BLOCKED.includes(url.hostname), (route) => {
    relay.leaks.push(route.request().url());
    return route.fulfill({ status: 599, body: 'blocked' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(APP, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  return { context, page, errors, relay };
}

async function openPaper(page) {
  await page.getByRole('button', { name: /DRQ notes/ }).first().click({ timeout: 60_000 });
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.locator('[data-sidebar-tab="write"]').first().click();
  await page.locator('[data-write-panel]').waitFor();
}

const noted = (r) => r !== undefined && r.grounding !== undefined && r.grounding.query.length > 0 && r.rule;
const plain = (r) => r !== undefined && !r.raw.includes('"grounding"') && !r.rule;
const show = (r) => (r ? `${r.task} grounding=${JSON.stringify(r.grounding)?.slice(0, 90)} rule=${r.rule}` : 'nothing sent');
const fits = (page, selector) => page.locator(selector).first().evaluate((el) => Math.max(el.scrollWidth - el.clientWidth, document.documentElement.scrollWidth - innerWidth) <= 1);

async function chat(browser, name, run) {
  const en = run.ui === 'en';
  const said = en ? 'Grounded in your notes (4)' : '已參考你的筆記（4）';
  const { context, page, errors, relay } = await open(browser, run);
  const L = `[${name}]`;
  const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });
  const panel = page.locator('[data-write-panel]');
  const toggle = panel.locator('[data-chat-composer] [data-notes-toggle]');
  const plan = page.locator('[data-drq-plan]').first();
  const card = page.locator('[data-drq-draft]').first();
  const last = (task) => relay.sent.filter((r) => r.task === task).at(-1);
  const turn = () => panel.locator('[data-chat-ai]').last();
  const idle = async () => {
    await panel.locator('[data-chat-stop]').waitFor({ state: 'detached' });
    await page.waitForTimeout(300);
  };
  const send = async (words) => {
    await panel.locator('[data-chat-input]').fill(words);
    await panel.locator('[data-chat-send]').click();
  };
  const cost = async (locator) => Number((await locator.innerText()).match(/\d+/)?.[0]);
  /** The words sent, Go pressed where a card asks, until version `n` is on the card. */
  const change = async (words, n) => {
    await send(words);
    const go = page.locator('[data-plan-go]');
    const version = card.locator(`[data-drq-version="${n}"]`);
    await go.or(version).first().waitFor();
    if (await go.isVisible()) await go.click();
    await version.waitFor();
    await idle();
  };
  try {
    await openPaper(page);
    if (!run.notes) {
      check(`${L} no switch for an account without notes`, (await page.locator('[data-notes-toggle]').count()) === 0);
      await send('Write a new DRQ on a ferry fare rise');
      await plan.waitFor();
      await idle();
      await plan.locator('[data-drq-write]').click();
      await card.waitFor();
      await idle();
      check(`${L} its plan and its writing say nothing of notes`, relay.sent.length >= 2 && relay.sent.every(plain) && (await page.locator('[data-grounded]').count()) === 0, relay.sent.map(show).join(' | '));
      await shot('1-card');
      return;
    }
    await toggle.waitFor();
    check(`${L} the switch is beside Send, on`, (await toggle.getAttribute('data-notes-toggle')) === 'on');
    await send(en ? 'Write a new DRQ on a ferry fare rise' : '出一條新的 DRQ，關於渡輪加價');
    await plan.waitFor();
    await idle();
    check(`${L} the plan goes with notes`, noted(last('plan')), show(last('plan')));
    check(`${L} its reply says so`, (await turn().innerText()).includes(said), await turn().innerText());
    const button = plan.locator('[data-drq-write]');
    const on = await cost(button);
    await turn().scrollIntoViewIfNeeded();
    await shot('1-plan');
    await toggle.click();
    const off = await cost(button);
    check(`${L} Write costs about 4 credits more with notes`, on - off >= 3 && on - off <= 5, `${on} with, ${off} without`);
    await button.scrollIntoViewIfNeeded();
    await shot('2-plan-off');
    await toggle.click();
    check(`${L} the panel holds it all`, await fits(page, '[data-write-panel]'));

    relay.wait = 2500;
    await button.click();
    await panel.locator('[data-chat-stop]').waitFor();
    for (let i = 0; i < 40 && !last('write'); i += 1) await page.waitForTimeout(100);
    await toggle.click();
    await card.waitFor();
    await idle();
    relay.wait = 0;
    check(`${L} switched off while it writes: that call keeps its notes and says so`, noted(last('write')) && (await turn().innerText()).includes(said), show(last('write')));
    await turn().scrollIntoViewIfNeeded();
    await shot('3-written');

    await change(en ? 'Make (c) of Q2 plainer' : '把 Q2 的 (c) 改寫得淺白一點', 2);
    check(`${L} the next change, off: nothing of notes sent or said`, plain(last('edit')) && (await turn().locator('[data-grounded]').count()) === 0, show(last('edit')));

    await toggle.click();
    await card.locator('[data-drq-accept]').click();
    await page.waitForTimeout(2500);
    const kept = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    check(`${L} nothing of the notes' rule or a passage is stored`, !kept.includes(RULE) && !kept.includes('REFERENCE NOTES'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openPaper(page);
    await card.waitFor();
    await toggle.waitFor();
    check(`${L} opened again: the DRQ, what its replies said, and the switch as left`, (await panel.locator('[data-grounded]').count()) === 2 && (await toggle.getAttribute('data-notes-toggle')) === 'on', `${await panel.locator('[data-grounded]').count()} lines`);
    await change(en ? 'Make (d) of Q2 plainer' : '把 Q2 的 (d) 改寫得淺白一點', 3);
    check(`${L} a change to the reopened DRQ on the paper goes with notes and says so`, noted(last('edit')) && (await turn().innerText()).includes(said), show(last('edit')));
    await turn().scrollIntoViewIfNeeded();
    await shot('4-changed-on-paper');

    relay.status = 'unavailable';
    await change(en ? 'Turn Source B of Q2 into a line chart' : '把 Q2 的資料B改為折線圖', 4);
    check(`${L} notes can't be had: the change is made, and nothing says notes`, (await turn().locator('[data-grounded]').count()) === 0 && (await turn().innerText()).length > 0);

    relay.signedIn = false;
    const before = relay.sent.length;
    await send(en ? 'Make (c) of Q2 plainer' : '把 Q2 的 (c) 改寫得淺白一點');
    const go = page.locator('[data-plan-go]');
    await page.waitForTimeout(1200);
    if (await go.isVisible()) await go.click();
    await idle();
    await page.waitForTimeout(1000);
    check(`${L} signed out: no request gets in, the DRQ stays, and the dead switch goes`, relay.sent.length === before && (await card.locator('[data-drq-version="4"]').count()) === 1 && (await page.locator('[data-notes-toggle]').count()) === 0, `sent ${relay.sent.length - before}, switches ${await page.locator('[data-notes-toggle]').count()}`);
    await shot('5-signed-out');
  } catch (e) {
    check(`${L} runs to the end`, false, e.message.split('\n')[0]);
    await shot('debug');
  } finally {
    check(`${L} no page errors, no other provider reached`, errors.length === 0 && relay.leaks.length === 0, [...errors, ...relay.leaks].join(' | '));
    await context.close();
  }
}

async function news(browser, name, run) {
  const said = run.ui === 'en' ? 'Grounded in your notes (4)' : '已參考你的筆記（4）';
  const { context, page, errors, relay } = await open(browser, run);
  const L = `[${name}]`;
  const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });
  try {
    await page.getByRole('button', { name: /擬題工作室/ }).first().click({ timeout: 60_000 });
    await page.locator('[data-studio-tab="news"]').click();
    await page.locator('[data-news-link]').fill(LINK);
    await page.locator('[data-news-read-link]').click();
    await page.locator('[data-news-source="S1"]').waitFor();
    await page.locator('[data-news-read]').click();
    const row = page.locator('[data-news-plan]');
    await row.waitFor();
    check(`${L} the news is read without notes`, plain(relay.sent.find((r) => r.task === 'news')), show(relay.sent.find((r) => r.task === 'news')));
    const toggle = row.locator('[data-notes-toggle="on"]');
    await toggle.waitFor();
    await row.scrollIntoViewIfNeeded();
    const cost = async () => Number(await row.locator('[data-credit-estimate]').getAttribute('data-credit-estimate'));
    const on = await cost();
    const [a, b] = [await toggle.boundingBox(), await row.locator('[data-news-go]').boundingBox()];
    check(`${L} the switch is beside Plan the DRQ, on one row`, a.x + a.width <= b.x && Math.abs(a.y + a.height / 2 - b.y - b.height / 2) <= 6 && (await fits(page, '[data-news-plan]')), JSON.stringify([a, b]));
    await shot('1-switch');
    await toggle.click();
    check(`${L} off, the plan costs less`, (await cost()) < on, `${on} with, ${await cost()} without`);
    await row.locator('[data-notes-toggle="off"]').click();
    await row.locator('[data-news-go]').click();
    const plan = page.locator('[data-drq-plan]').first();
    await plan.waitFor({ timeout: 60_000 });
    await page.waitForTimeout(800);
    const sent = relay.sent.find((r) => r.task === 'plan');
    check(`${L} the plan goes with notes, looked up by the confirmed facts`, noted(sent) && /20%|40,000/.test(sent.grounding.query), show(sent));
    check(`${L} the article itself is still never sent with it`, !/Riders were not asked|Fuel and wages cost/.test(sent.raw));
    const turn = page.locator('[data-write-panel] [data-chat-ai]').last();
    check(`${L} its reply says so`, (await turn.innerText()).includes(said), await turn.innerText());
    await turn.scrollIntoViewIfNeeded();
    await shot('2-plan');
  } catch (e) {
    check(`${L} runs to the end`, false, e.message.split('\n')[0]);
    await shot('debug');
  } finally {
    check(`${L} no page errors, no other provider reached`, errors.length === 0 && relay.leaks.length === 0, [...errors, ...relay.leaks].join(' | '));
    await context.close();
  }
}

const bankServer = await startBankServer(BANK_PORT);
// --webkit: the Mac app's engine.
const browser = process.argv.includes('--webkit') ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });
const jobs = Object.entries(RUNS).filter(([name]) => ONLY.includes(name));
const one = ([name, run]) => (run.kind === 'news' ? news : chat)(browser, name, run);
try {
  // Two at a time: the machine is often shared.
  await Promise.all([0, 1].map(async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await one(j); }));
} finally {
  await browser.close();
  bankServer.close();
}
console.log(`\n${passed}/${passed + failures} checks passed; screenshots in ${OUT}`);
process.exit(failures ? 1 : 0);
