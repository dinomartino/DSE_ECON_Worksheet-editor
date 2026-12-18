import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of k-0970's last step (u-uepu): the layout of a long question already on the paper,
 * changed from the ✦ Write chat.
 *
 * 1. "Q1: make it (a) and (b) only" on the teacher's shape (an empty (a) over (i) Define 'legal
 *    entity' and (ii) an advantage and a disadvantage): a layout card, made on this computer (no
 *    request but the stand-in intent read), showing the layout now and after Accept; the paper
 *    unchanged until Accept; Accept gives (a) and (b), each with its marks, marking scheme and
 *    answer lines.
 * 2. "Q1: split (b) into (i) and (ii)": one split request to the AI (the stand-in), the card shows
 *    the new wording; Accept gives (b)(i) and (b)(ii), the marking points as written, the answer
 *    lines shared out with the total kept.
 *
 * The AI is a stand-in on the page's own routes, every provider host is blocked. Mac 1440 EN and
 * 中文, narrow desktop 1024 EN. Shots to --out.
 *
 *   node scripts/paper-lq-layout-verify.mjs [--out=/home/workspace/Outbox/k-0970/verify-paper] [--port=3970] [--only=mac,zh,narrow]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0970/verify-paper');
const PORT = opt('port', '3970');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,narrow').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Paper LQ layout verify';
const TOKEN = 'dsm_paper_lq_layout_verify_0123456789';
const MENTOR = 'dseconmentor.com';
const DOC_ID = 'paper-lq-layout-verify';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const point = (id, en, marks) => ({ id, text: t(en), marks });
const scheme = (id, ...points) => ({ routes: [{ id: `r${id}`, groups: [{ id: `g${id}`, points }] }] });
const base = () => JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
function paper() {
  return {
    ...base(),
    id: DOC_ID,
    questions: [
      {
        id: 'lq',
        type: 'structured',
        blocks: [{ kind: 'paragraph', id: 'l0', text: t('Mr Lee and his partner run a coffee shop as a private limited company.', '李先生與合夥人以私人有限公司形式經營一間咖啡店。') }],
        parts: [
          {
            id: 'pa',
            blocks: [{ kind: 'paragraph', id: 'pa0', text: { en: [], zh: [] } }],
            subParts: [
              { id: 's1', blocks: [{ kind: 'paragraph', id: 's10', text: t("Define 'legal entity'.", '解釋「法人」的意思。') }], marks: 2, scheme: scheme('d', point('d1', 'Its own legal identity', 1), point('d2', 'Separate from its owners', 1)), answerSpace: 3 },
              {
                id: 's2',
                blocks: [{ kind: 'paragraph', id: 's20', text: t('Explain ONE advantage and ONE disadvantage of a private limited company over a partnership.', '解釋私人有限公司相對合夥經營的一項優點和一項缺點。') }],
                marks: 4,
                scheme: scheme('e', point('e1', 'Limited liability', 1), point('e2', 'Elaboration', 1), point('e3', 'Profits tax', 1), point('e4', 'Elaboration', 1)),
                answerSpace: 6,
              },
            ],
          },
        ],
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'lq' }],
  };
}

// --- the stand-in AI ------------------------------------------------------------------------------

const SPLIT = JSON.stringify({
  lead: { en: '', zh: '' },
  tasks: [
    { text: { en: 'Explain ONE advantage of a private limited company over a partnership.', zh: '解釋私人有限公司相對合夥經營的一項優點。' }, marks: 2, points: ['p1', 'p2'], answer: { en: '', zh: '' } },
    { text: { en: 'Explain ONE disadvantage of a private limited company over a partnership.', zh: '解釋私人有限公司相對合夥經營的一項缺點。' }, marks: 2, points: ['p3', 'p4'], answer: { en: '', zh: '' } },
  ],
  summary: { en: 'Split (b).', zh: '分拆了 (b)。' },
});

function reply(raw) {
  const text = raw.replace(/\\"/g, '"');
  if (text.includes('Task: chat-intent-read.')) return JSON.stringify({ kind: 'change', targets: [1], like: 0, count: 0, qkind: 'auto', how: 'change', parts: [], others: [] });
  if (text.includes('You split one part of an HKDSE Economics long question')) return SPLIT;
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
  const relay = { all: [], splits: 0, reads: 0, leaks: [] };
  await context.route((url) => url.hostname === MENTOR, (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/app/v1', '');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (path === '/ai/credits') return route.fulfill(json(CREDITS));
    if (path === '/ai/generate') {
      const raw = req.postData() ?? '{}';
      relay.all.push(raw);
      if (raw.includes('You split one part')) relay.splits += 1;
      else if (raw.includes('chat-intent-read')) relay.reads += 1;
      const response = { candidates: [{ content: { role: 'model', parts: [{ text: reply(raw) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 2000, candidatesTokenCount: 300 } };
      const receipt = { requestId: `req_${relay.all.length}`, model: 'gemini-4-hydrogen', charged: 4, balance: 8775, estimated: false };
      if (raw.includes('"stream":true')) return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: `data: ${JSON.stringify(response)}\n\nevent: mentor\ndata: ${JSON.stringify(receipt)}\n\n` });
      return route.fulfill(json({ response, mentor: receipt }));
    }
    return route.fulfill(json({ error: 'not_found' }, 404));
  });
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

  /** Sends words; a plan card waiting for Go is pressed. */
  const say = async (words) => {
    // The Accept notice (with its Undo) sits over the composer's corner: dismissed first.
    for (const x of await page.locator('[data-notice-stack] button[aria-label="Dismiss notification"], [data-notice-stack] button[aria-label="關閉通知"]').all()) await x.click().catch(() => {});
    await composer.locator('[data-chat-input]').fill(words);
    await press(composer.locator('[data-chat-send]'));
    await page.waitForTimeout(1500);
    const go = panel.locator('[data-plan-go]').last();
    if ((await go.count()) && (await go.isEnabled().catch(() => false))) {
      await press(go);
      await page.waitForTimeout(1500);
    }
  };
  /** The question as the store holds it now. */
  const stored = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').questions?.[0], `econ-worksheet:${DOC_ID}`);
  const shape = (q) => (q?.parts ?? []).map((p) => (p.subParts?.length ? `[${p.subParts.map((s) => `${s.marks}/${s.answerSpace}`).join(',')}]` : `${p.marks}/${p.answerSpace}`)).join(' ');

  // 1. make it (a) and (b) only.
  await say('Q1: make it (a) and (b) only');
  const card = panel.locator('[data-proposal="layout"]').last();
  await card.waitFor({ timeout: 30_000 });
  check(`${L} 1 no AI request but the intent read`, relay.splits === 0 && relay.all.length === relay.reads, `${relay.all.length} requests, ${relay.reads} reads`);
  const text1 = await card.innerText();
  check(`${L} 1 the card shows now and after Accept`, zh ? /現在（共 6 分）/.test(text1) && /接受後（共 6 分）/.test(text1) : /Now \(6 marks\)/.test(text1) && /After Accept \(6 marks\)/.test(text1), text1);
  check(`${L} 1 (a)(i) now, (a) and (b) after`, /\(a\)\(i\)/.test(text1) && /\(b\) 4/.test(text1), text1);
  await page.waitForTimeout(800);
  check(`${L} 1 nothing changed before Accept`, shape(await stored()) === '[2/3,4/6]', shape(await stored()));
  await card.scrollIntoViewIfNeeded();
  await shot('1-card');
  await press(card.locator('[data-chat-accept]'));
  await page.waitForTimeout(2500);
  const q1 = await stored();
  check(`${L} 1 Accept: (a) 2 marks 3 lines, (b) 4 marks 6 lines`, shape(q1) === '2/3 4/6', shape(q1));
  check(`${L} 1 the schemes moved with their parts`, q1?.parts?.[0]?.scheme?.routes?.[0]?.groups?.[0]?.id === 'gd' && q1?.parts?.[1]?.scheme?.routes?.[0]?.groups?.[0]?.id === 'ge');
  check(`${L} 1 Undo offered`, (await panel.locator('[data-proposal="layout"]').last().getByRole('button', { name: zh ? /復原/ : /Undo/ }).count()) > 0);
  await shot('1-accepted');

  // 2. split (b) into (i) and (ii).
  await say('Q1: split (b) into (i) and (ii)');
  const card2 = panel.locator('[data-proposal="layout"]').last();
  await panel.locator('[data-layout-wrote]').last().waitFor({ timeout: 30_000 });
  check(`${L} 2 one split request`, relay.splits === 1, String(relay.splits));
  const text2 = await card2.innerText();
  check(`${L} 2 the card shows the new wording`, /ONE advantage of a private limited company/.test(text2) && /\(b\)\(ii\) 2/.test(text2), text2);
  await card2.scrollIntoViewIfNeeded();
  await shot('2-split-card');
  await press(card2.locator('[data-chat-accept]'));
  await page.waitForTimeout(2500);
  const q2 = await stored();
  check(`${L} 2 Accept: (b)(i) and (b)(ii), 2 marks and 3 lines each`, shape(q2) === '2/3 [2/3,2/3]', shape(q2));
  check(`${L} 2 the marking points as written`, JSON.stringify(q2?.parts?.[1]?.subParts?.map((s) => s.scheme.routes[0].groups[0].points.map((p) => p.id))) === '[["e1","e2"],["e3","e4"]]');
  await shot('2-split-accepted');

  const box = await card2.boundingBox();
  const aside = await page.locator('aside').first().boundingBox();
  check(`${L} the card fits the sidebar`, Boolean(box && aside) && box.x >= aside.x - 1 && box.x + box.width <= aside.x + aside.width + 1, JSON.stringify({ box, aside }));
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
