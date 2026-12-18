import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of k-0970 (u-yz6u, u-5btv, u-uepu): an LQ draft's layout in the ✦ Write chat.
 *
 * 1. The export's request ("… in the first subpart … the second question …") asks the writer for
 *    two parts, and its reply, an empty (a) over (i) and (ii) as the export's was, is shown as
 *    (a) and (b) on the card.
 * 2. "swap (a) and (b)": made on this computer (no write request), the reply shows the layout
 *    before and after, the card the new order.
 * 3. "make (b) 3 marks": goes to the writer with the layout it must end with (layoutTarget) and
 *    the new total; the reply shows before and after.
 *
 * The AI is a stand-in on the page's own routes (the intent read answers "change the draft"),
 * every provider host is blocked. Mac 1440 EN and 中文, narrow desktop 1024 EN. Shots to --out.
 *
 *   node scripts/lq-layout-verify.mjs [--out=/home/workspace/Outbox/k-0970/verify] [--port=3970] [--only=mac,zh,narrow]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0970/verify');
const PORT = opt('port', '3970');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,narrow').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'LQ layout verify';
const TOKEN = 'dsm_lq_layout_verify_0123456789abcdef';
const MENTOR = 'dseconmentor.com';
const DOC_ID = 'lq-layout-verify';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const base = () => JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
function paper() {
  return {
    ...base(),
    id: DOC_ID,
    questions: [
      {
        id: 'lq',
        type: 'structured',
        blocks: [{ kind: 'paragraph', id: 'l0', text: t('The government sets a rent ceiling below the equilibrium rent for flats.', '政府為住宅單位設定低於均衡租金的租金上限。') }],
        parts: [{ id: 'la', blocks: [{ kind: 'paragraph', id: 'la0', text: t('Explain why a shortage of flats arises.', '解釋為何會出現住宅單位短缺。') }], marks: 3 }],
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'lq' }],
  };
}

// --- the stand-in AI ------------------------------------------------------------------------------

const REQUEST =
  'Mimic this kind of question to create a new long question and asking about the difference between private limited company and partnership. And in the first subpart, we should ask student to define legal entity. Yeah, and the second question then asks about the difference between them, like maybe an advantage and disadvantage of why someone would want to set up a private limited company instead of a partnership.';
const bi = (en, zh = '') => ({ en, zh });
const pt = (en, marks) => ({ text: bi(en), marks, alternatives: [] });
const sch = (...points) => ({ groups: [{ heading: bi(''), each: 0, take: 0, max: 0, points }] });
const DEFINE = { text: bi("Define 'legal entity'."), marks: 2, scheme: sch(pt('A firm with its own legal identity, separate from its owners', 2)) };
const COMPARE = { text: bi('Give ONE advantage and ONE disadvantage of setting up a private limited company instead of a partnership.'), marks: 2, scheme: sch(pt('Limited liability', 1), pt('Higher profits tax', 1)) };
const STEM = bi('Mr. Lee and his business partner jointly operate a specialty coffee shop in Hong Kong in the form of a private limited company.');
/** The export's reply: one part with no words over (i) and (ii). */
const WRAPPED = { stem: STEM, parts: [{ text: bi(''), marks: 0, scheme: { groups: [] }, subParts: [DEFINE, COMPARE] }] };
/** "make (b) 3 marks" after the swap: (a) compare 2, (b) define 3. */
const REMARKED = { stem: STEM, parts: [{ ...COMPARE, subParts: [] }, { ...DEFINE, marks: 3, scheme: sch(pt('Its own legal identity', 1), pt('Separate from its owners', 1), pt('Can own property and sue in its own name', 1)) , subParts: [] }] };
const TOPIC_PICK = JSON.stringify({ picks: [{ topic: 'ownership-of-firms', reason: 'Forms of ownership.', reasonZh: '廠商的所有權。' }] });

function reply(raw) {
  const text = raw.replace(/\\"/g, '"');
  if (text.includes('Task: long-question-topic-pick.')) return TOPIC_PICK;
  if (text.includes('Task: chat-intent-read.')) {
    // The draft is named by its number like any question: the entry marked "draft".
    const no = Number(text.match(/"no":\s*(\d+)[^{}]*"draft":\s*true/)?.[1] ?? text.match(/"draft":\s*true[^{}]*"no":\s*(\d+)/)?.[1] ?? 2);
    return JSON.stringify({ kind: 'change', targets: [no], like: 0, count: 0, qkind: 'auto', how: 'change', parts: [], others: [] });
  }
  if (text.includes('Task: long-question-draft.')) return JSON.stringify(text.includes('"change":') ? REMARKED : WRAPPED);
  return '{}';
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
const CREDITS = { status: 'on', balance: 8787, model: 'gemini-4-hydrogen', rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 }, estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 }, extraPct: 10, buyUrl: `https://${MENTOR}/account#ai-credits`, pricingUrl: `https://${MENTOR}/pricing#ai-credits` };
const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`, 'raw.githubusercontent.com', 'cdn.jsdelivr.net'];

// --- the dev server ------------------------------------------------------------------------------

const serving = (b) => fetch(b).then((r) => r.ok).catch(() => false);
let server;
if (!(await serving(URL_BASE))) {
  console.log(`dev server not running at ${URL_BASE} — starting one`);
  server = spawn('npx', ['next', 'dev', '-p', PORT], { stdio: 'ignore', detached: true });
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline && !(await serving(URL_BASE))) await new Promise((r) => setTimeout(r, 500));
}
const stop = () => {
  if (!server) return;
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill();
  }
};
const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, lang: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, lang: 'zh' },
  narrow: { viewport: { width: 1024, height: 700 }, lang: 'en' },
};

const press = async (locator) => {
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  await locator.click();
};

async function run(name) {
  const device = DEVICES[name];
  const zh = device.lang === 'zh';
  const L = `[${name}]`;
  const doc = paper();
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2 });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(
    ([version, idx, key, body, ui, token]) => {
      if (!localStorage.getItem('econ-worksheet-index')) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'en' }));
        localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: 'https://bank.test/pastpaper-bank/' }));
        localStorage.setItem('econ-worksheet-index', idx);
        localStorage.setItem(key, body);
        localStorage.setItem('econgen.secret.ai:mentor', token);
        localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
      }
    },
    [APP_VERSION, JSON.stringify([{ id: DOC_ID, title: TITLE, updatedAt: doc.updatedAt }]), `econ-worksheet:${DOC_ID}`, JSON.stringify(doc), zh ? 'zh-HK' : 'en', TOKEN],
  );
  const relay = { writes: [], all: [], leaks: [] };
  await context.route((url) => url.hostname === MENTOR, (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/app/v1', '');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (path === '/ai/credits') return route.fulfill(json(CREDITS));
    if (path === '/ai/generate') {
      const raw = req.postData() ?? '{}';
      relay.all.push(raw);
      if (raw.includes('long-question-draft')) relay.writes.push(raw.replace(/\\"/g, '"'));
      const response = { candidates: [{ content: { role: 'model', parts: [{ text: reply(raw) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 4000, candidatesTokenCount: 700 } };
      const receipt = { requestId: `req_${relay.all.length}`, model: 'gemini-4-hydrogen', charged: 12, balance: 8775, estimated: false };
      if (raw.includes('"stream":true')) return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: `data: ${JSON.stringify(response)}\n\nevent: mentor\ndata: ${JSON.stringify(receipt)}\n\n` });
      return route.fulfill(json({ response, mentor: receipt }));
    }
    return route.fulfill(json({ error: 'not_found' }, 404));
  });
  // No Past paper bank: the request is written from the syllabus alone.
  await context.route((url) => url.hostname === 'bank.test', (route) => route.fulfill({ status: 404, headers: CORS, body: 'not found' }));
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
  const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });

  const writeTab = page.locator('[data-sidebar-tab="write"]').first();
  if ((await writeTab.getAttribute('aria-selected')) !== 'true') await press(writeTab);
  const panel = page.locator('aside [data-write-panel]');
  const composer = panel.locator('[data-chat-composer]');
  await composer.waitFor();
  await press(composer.locator('[data-chat-settings]'));
  const pop = page.locator('[data-chat-settings-pop]');
  await pop.waitFor();
  await press(pop.locator('[data-chat-kind-option="lq"]'));
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);

  /** Sends words; a plan card waiting for Go is pressed. */
  const say = async (words) => {
    await composer.locator('[data-chat-input]').fill(words);
    await press(composer.locator('[data-chat-send]'));
    await page.waitForTimeout(1500);
    const go = panel.locator('[data-plan-go]').last();
    if ((await go.count()) && (await go.isEnabled().catch(() => false))) {
      await press(go);
      await page.waitForTimeout(1500);
    }
  };
  const card = panel.locator('[data-long-draft]').first();
  /** The LQ draft as the chat saved it (the card's letters are drawn, not text). */
  const saved = () => page.evaluate(() => (JSON.parse(localStorage.getItem('econgen.paperChats.v1') ?? '[]').flatMap?.((c) => c.longDrafts ?? []) ?? [])[0]?.draft);

  // 1. The export's request.
  await say(REQUEST);
  await card.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  const first = relay.writes[0] ?? '';
  check(`${L} 1 the write asks for two parts`, /"numberOfParts":\s*2/.test(first), first.match(/"numberOfParts":[^,]*/)?.[0]);
  const d1 = await saved();
  check(`${L} 1 the draft is (a) and (b), no (i)/(ii)`, d1?.parts?.length === 2 && d1.parts.every((p) => !p.subParts.length), JSON.stringify(d1?.parts?.map((p) => [p.marks, p.subParts.length])));
  check(`${L} 1 no "no lead-in" note`, (await card.locator('[data-long-note="empty"]').count()) === 0);
  await card.scrollIntoViewIfNeeded();
  await shot('1-two-parts');

  // 2. swap (a) and (b): made here.
  const writes2 = relay.writes.length;
  await say('swap (a) and (b)');
  await panel.locator('[data-layout-change]').first().waitFor({ timeout: 20_000 }).catch(() => {});
  check(`${L} 2 no write request for the swap`, relay.writes.length === writes2, String(relay.writes.length - writes2));
  const lines2 = await panel.locator('[data-layout-change]').last().innerText().catch(() => '');
  check(`${L} 2 the reply shows the layout before and after`, zh ? /之前的版面/.test(lines2) && /現在的版面/.test(lines2) : /Layout before/.test(lines2) && /Layout now/.test(lines2), lines2);
  const d2 = await saved();
  check(`${L} 2 the draft has the new order: (a) Give…, (b) Define…, 2 marks each`, /^Give ONE/.test(d2?.parts?.[0]?.text?.en ?? '') && /^Define/.test(d2?.parts?.[1]?.text?.en ?? '') && d2.parts.every((p) => p.marks === 2), JSON.stringify(d2?.parts?.map((p) => p.text.en.slice(0, 12))));
  await panel.locator('[data-chat-ai]').last().scrollIntoViewIfNeeded().catch(() => {});
  await shot('2-swap-before-after');

  // 3. make (b) 3 marks: the writer, told the layout it ends with.
  const writes3 = relay.writes.length;
  await say('make (b) 3 marks');
  await page.waitForTimeout(2500);
  const third = relay.writes[writes3] ?? '';
  check(`${L} 3 one write request with the layout target and a total of 5`, relay.writes.length === writes3 + 1 && /"layoutTarget":\["\(a\) 2 marks","\(b\) 3 marks"\]/.test(third) && /"totalMarks":\s*5/.test(third), third.match(/"layoutTarget":[^\]]*\]/)?.[0]);
  const lines3 = await panel.locator('[data-layout-change]').last().innerText().catch(() => '');
  check(`${L} 3 before and after again: (b) 2 → 3`, /3/.test(lines3) && lines3 !== lines2, lines3);
  await panel.locator('[data-chat-ai]').last().scrollIntoViewIfNeeded().catch(() => {});
  await shot('3-marks-before-after');

  // The lines fit the sidebar.
  const box = await panel.locator('[data-layout-change]').last().boundingBox();
  const aside = await page.locator('aside').first().boundingBox();
  check(`${L} the before/after lines fit the sidebar`, Boolean(box && aside) && box.x >= aside.x - 1 && box.x + box.width <= aside.x + aside.width + 1, JSON.stringify({ box, aside }));
  check(`${L} nothing left the machine`, relay.leaks.length === 0, relay.leaks.join(', '));
  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  await context.close();
}

try {
  for (const name of ONLY) await run(name);
} finally {
  await browser.close();
  stop();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
