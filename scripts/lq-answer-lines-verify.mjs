import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of k-0969 (u-n9ez): an LQ the ✦ Write chat drafts gets dotted answer lines
 * under each part, scaled to its marks (`generate/recipe.ts:answerSpaceFor`, 4 marks → 8 lines,
 * 2 → 5), on a classroom worksheet too (before, only a Question-Answer Book got them).
 *
 * A classroom worksheet with one MC question; ✦ Write → ⚙ LQ → a request → Go; the dashed draft on
 * the page already shows the lines; Accept stores `answerSpace` 8 and 5 on the two parts; the
 * page draws 13 dotted rows for the question; Chrome's print PDF (the @media print path) and
 * the exported .docx (Export… → .docx, `w:u w:val="dotted"` rows) carry them too.
 *
 * Paper in English and in 中文 (interface 中文 for the second), Mac 1440×900 and a narrow
 * 1024×700 window. Nothing leaves the machine: Mentor's host is answered by a stand-in, the Past
 * paper bank is the made-up pack in `src/test/pastpaper-lq/`, every provider host is blocked.
 *
 *   node scripts/lq-answer-lines-verify.mjs [--out=/tmp/k0969] [--port=3969] [--only=en,zh,narrow]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome, pdftoppm, unzip.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/tmp/k0969');
const PORT = opt('port', '3969');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'en,zh,narrow').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Answer lines verify';
const TOKEN = 'dsm_answer_lines_verify_0123456789abcdef';
const MENTOR = 'dseconmentor.com';
const BANK_HOST = 'bank.test';
const PACK_DIR = new URL('../src/test/pastpaper-lq/', import.meta.url).pathname;
const DOC_ID = 'answer-lines-verify';
/** `answerSpaceFor`: round(1.5 × marks) + 2. */
const LINES = (marks) => Math.round(marks * 1.5) + 2;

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
const LONG = JSON.stringify({
  stem: { en: 'Country A and Country B produce rice and cloth.', zh: '甲國及乙國生產米及布。' },
  parts: [
    { text: { en: 'Which country has a comparative advantage in cloth? Explain.', zh: '哪個國家在生產布方面有比較優勢？試解釋。' }, marks: 4, scheme: lqScheme(lqPoint('Cost of cloth in A: 2 rice', '甲國布的成本：2 單位米', 1), lqPoint('Cost of cloth in B: 1 rice', '乙國布的成本：1 單位米', 1), lqPoint('B has the lower cost', '乙國成本較低', 2)), subParts: [] },
    { text: { en: 'Explain ONE gain from trade for Country A.', zh: '解釋甲國從貿易中得到的一項好處。' }, marks: 2, scheme: lqScheme(lqPoint('Consumes beyond its PPF', '消費可超越其生產可能曲線', 2)), subParts: [] },
  ],
});
/** The chat's first read of the message (`plan/readMain.ts`): a new long question. */
const INTENT = JSON.stringify({ kind: 'new', targets: [], like: 0, count: 1, qkind: 'lq', how: 'change', parts: [], others: [] });
const reply = (body, raw) => {
  if (raw.includes('Task: chat-intent-read.')) return INTENT;
  return body.feature === 'studio.pick' ? (raw.includes('Task: long-question-topic-pick.') ? TOPIC_PICK : PICK) : LONG;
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
  server = spawn('npx', ['next', 'dev', '-p', PORT], { stdio: 'ignore', detached: true });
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
const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

const DEVICES = {
  en: { viewport: { width: 1440, height: 900 }, ui: 'en', paper: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, ui: 'zh-HK', paper: 'zh' },
  narrow: { viewport: { width: 1024, height: 700 }, ui: 'en', paper: 'en' },
};

async function open(device) {
  const doc = paper();
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, acceptDownloads: true });
  context.setDefaultTimeout(20_000);
  const index = JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]);
  await context.addInitScript(
    ([version, idx, key, body, ui, paperLang, token, bank]) => {
      if (!localStorage.getItem('econ-worksheet-index')) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: paperLang }));
        localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: bank }));
        localStorage.setItem('econ-worksheet-index', idx);
        localStorage.setItem(key, body);
        localStorage.setItem('econgen.secret.ai:mentor', token);
        localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
      }
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, index, `econ-worksheet:${doc.id}`, JSON.stringify(doc), device.ui, device.paper, TOKEN, `https://${BANK_HOST}/pastpaper-bank/`],
  );
  const relay = { generates: [], leaks: [] };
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
      relay.generates.push(body.feature);
      if (process.env.K0969_DEBUG) console.log("relay:", body.feature, raw.match(/Task: [a-z-]+/)?.[0] ?? raw.slice(0, 160));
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
/** Dotted answer rows drawn on the page inside `selector` (the AnswerSpaceView rows). */
const dottedRows = (page, selector) =>
  page.evaluate((sel) => [...document.querySelectorAll(sel)].reduce((n, el) => n + [...el.querySelectorAll('div')].filter((d) => d.style.borderBottom.includes('dotted')).length, 0), selector);

async function run(name) {
  const device = DEVICES[name];
  const L = `[${name}]`;
  const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });
  const { context, page, errors, relay } = await open(device);
  try {
    check(`${L} the classroom worksheet starts with no answer lines`, (await dottedRows(page, '#print-root .paper')) === 0);

    // ✦ Write → ⚙ LQ → a request.
    const writeTab = page.locator('[data-sidebar-tab="write"]').first();
    if (!(await writeTab.isVisible().catch(() => false))) await press(page.locator('[data-show-sidebar], [aria-label="Show sidebar"], [aria-label="顯示側欄"]').first()).catch(() => {});
    await press(page.locator('[data-sidebar-tab="write"]').first());
    await page.waitForTimeout(600);
    const panel = page.locator('aside [data-write-panel]');
    const composer = panel.locator('[data-chat-composer]');
    await composer.waitFor();
    await press(composer.locator('[data-chat-settings]'));
    const pop = page.locator('[data-chat-settings-pop]');
    await pop.waitFor();
    await press(pop.locator('[data-chat-kind-option="lq"]'));
    await pop.locator('[data-chat-marks]').waitFor();
    await press(pop.locator('[data-chat-marks-option="6"]'));
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(300);
    await composer.locator('[data-chat-input]').fill(device.paper === 'zh' ? '一條關於比較優勢的長題目' : 'A long question on comparative advantage');
    await press(composer.locator('[data-chat-send]'));
    // The chat reads the message first and shows its plan: Go writes it.
    const go = panel.locator('[data-plan-go]').last();
    await go.waitFor({ timeout: 30_000 });
    await press(go);
    const card = panel.locator('[data-long-draft]').first();
    await card.waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1200);

    // The dashed draft on the page is drawn as Accept will put it in: its lines too.
    const ghostRows = await dottedRows(page, '#print-root [data-ai-ghost]');
    check(`${L} the dashed LQ on the page shows ${LINES(4)} + ${LINES(2)} answer lines`, ghostRows === LINES(4) + LINES(2), String(ghostRows));
    await page.locator('#print-root [data-ai-ghost]').first().scrollIntoViewIfNeeded();
    await shot('1-draft-on-page');

    // Accept: the parts store the lines, the page draws them.
    await press(card.locator('[data-long-accept]'));
    await page.waitForTimeout(2500);
    const doc = await storedDoc(page);
    const made = (doc.questions ?? []).find((q) => q.type === 'structured' && q.aiMade);
    check(`${L} Accept stores answer space ${LINES(4)} and ${LINES(2)} on the 4- and 2-mark parts`, JSON.stringify(made?.parts?.map((p) => [p.marks, p.answerSpace])) === JSON.stringify([[4, LINES(4)], [2, LINES(2)]]), JSON.stringify(made?.parts?.map((p) => [p.marks, p.answerSpace])));
    const qSel = `#print-root [data-question-id="${made?.id}"]`;
    const rows = await dottedRows(page, qSel);
    check(`${L} the page draws ${LINES(4) + LINES(2)} dotted rows for the question`, rows === LINES(4) + LINES(2), String(rows));
    await page.locator(qSel).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await shot('2-accepted');

    if (name !== 'narrow') {
      // Chrome's print PDF (the @media print path): the rows print, the chrome does not.
      await page.keyboard.press('Escape').catch(() => {});
      await page.emulateMedia({ media: 'print' });
      const printed = await dottedRows(page, '#print-root .paper');
      check(`${L} print media keeps the ${LINES(4) + LINES(2)} rows`, printed === LINES(4) + LINES(2), String(printed));
      await page.pdf({ path: join(OUT, `${name}-print.pdf`), printBackground: true, preferCSSPageSize: true });
      await page.emulateMedia({ media: 'screen' });
      const ppm = spawnSync('pdftoppm', ['-r', '80', '-png', '-f', '1', '-l', '2', join(OUT, `${name}-print.pdf`), join(OUT, `${name}-print`)]);
      check(`${L} the print PDF renders`, ppm.status === 0, ppm.stderr?.toString());

      // Export… → .docx → the question paper in this paper's language: dotted rows in the Word file.
      await page.getByRole('button', { name: device.ui === 'en' ? /Export…/ : /匯出…/ }).first().click();
      await page.waitForTimeout(700);
      const dialog = page.getByRole('dialog');
      const [dl] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: device.ui === 'en' ? /^Export \.docx/ : /\.docx/ }).last().click()]);
      const file = join(OUT, `${name}.docx`);
      await dl.saveAs(file);
      await page.keyboard.press('Escape').catch(() => {});
      const xml = spawnSync('unzip', ['-p', file, 'word/document.xml'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout ?? '';
      const dotted = (xml.match(/<w:u w:val="dotted"\/><\/w:rPr><w:tab\/>/g) ?? []).length;
      check(`${L} the .docx has ${LINES(4) + LINES(2)} dotted answer rows`, dotted === LINES(4) + LINES(2), String(dotted));
      const lo = spawnSync('which', ['soffice']).status === 0 ? 'soffice' : existsSync('/usr/bin/libreoffice') ? 'libreoffice' : '';
      if (lo) {
        const tmp = mkdtempSync(join(tmpdir(), 'k0969-lo-'));
        spawnSync(lo, [`-env:UserInstallation=file://${tmp}/profile`, '--headless', '--convert-to', 'pdf', '--outdir', OUT, file], { stdio: 'ignore' });
        spawnSync('pdftoppm', ['-r', '80', '-png', join(OUT, `${name}.pdf`), join(OUT, `${name}-docx`)]);
        rmSync(tmp, { recursive: true, force: true });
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
