import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of ✦ Recreate as diagram (k-0670): an MC question holds an imported picture
 * (an invented supply-and-demand figure, drawn here); selecting it shows "✦ Recreate as
 * diagram" on the figure bar; the (faked) Mentor relay replies with a spec; the dialog shows
 * the picture beside the editable copy; nothing changes until Replace; Replace puts the diagram
 * in the picture's place; Restore picture puts it back; ⌘K and the ✦ AI menu offer it; a
 * picture that is not a diagram is said so plainly. English, then 中文. With --release, a
 * second server built with NEXT_PUBLIC_RELEASE_BUILD=1 must show no button.
 *
 * Nothing leaves the machine: Mentor's host is answered by a stand-in, every provider host is
 * blocked, and a check fails if a request escaped.
 *
 *   node scripts/recreate-verify.mjs [--out=/home/workspace/Outbox/k-0670/shots] [--port=3670] [--release]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0670/shots');
const PORT = opt('port', '3670');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const RELEASE = args.includes('--release');
const RELEASE_PORT = opt('release-port', '3671');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Recreate verify';
const TOKEN = 'dsm_recreate_verify_0123456789abcdef';
const MENTOR = 'dseconmentor.com';
const DOC_ID = 'recreate-verify';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// --- the invented picture, drawn once in the browser -------------------------------------------

const PICTURE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="270" viewBox="0 0 360 270" style="background:#fff;font:15px Times New Roman">
<path d="M40 20 V230 H330" fill="none" stroke="#000" stroke-width="1.5"/>
<text x="8" y="16">Price ($)</text><text x="300" y="255">Quantity</text><text x="28" y="248">0</text>
<line x1="70" y1="40" x2="280" y2="210" stroke="#000" stroke-width="2"/><text x="284" y="214">D</text>
<line x1="70" y1="210" x2="280" y2="40" stroke="#000" stroke-width="2"/><text x="284" y="40">S</text>
<line x1="40" y1="125" x2="175" y2="125" stroke="#000" stroke-dasharray="4 3"/><line x1="175" y1="125" x2="175" y2="230" stroke="#000" stroke-dasharray="4 3"/>
<text x="14" y="130">P<tspan font-size="10" dy="4">0</tspan></text><text x="168" y="248">Q<tspan font-size="10" dy="4">0</tspan></text><text x="182" y="120">E</text>
</svg>`;

async function picturePng(browser) {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0">${PICTURE_SVG}</body></html>`);
  const png = await page.locator('svg').screenshot();
  await page.close();
  return `data:image/png;base64,${png.toString('base64')}`;
}

// --- the paper -------------------------------------------------------------------------------

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
function paper(src, over = {}) {
  const base = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
  const picture = { kind: 'image', id: 'pic1', src, widthPx: 360, heightPx: 270, naturalWidthPx: 360, naturalHeightPx: 270, altText: { en: [], zh: [] }, pictureWords: ['Price ($)', 'S', 'D', 'P0', 'E', '0', 'Q0', 'Quantity'], ...over };
  const option = (id, text) => ({ id, text: t(text) });
  return {
    ...base,
    id: DOC_ID,
    questions: [
      {
        id: 'mq',
        type: 'mcq',
        blocks: [{ kind: 'paragraph', id: 'mq0', text: t('The diagram below shows the market for rice.', '下圖顯示白米市場。') }, picture],
        options: [option('oa', 'P0 rises.'), option('ob', 'Q0 falls.'), option('oc', 'E moves right.'), option('od', 'None of the above.')],
        answerIndex: 0,
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'mq' }],
  };
}

// --- the fake Mentor relay ----------------------------------------------------------------------

const TEXT = (en, zh = '') => ({ en, zh });
const SPEC = {
  kind: 'curves', reason: '', placement: 'question', template: '', title: TEXT(''), xAxis: TEXT('Quantity', '數量'), yAxis: TEXT('Price ($)', '價格 ($)'),
  curves: [
    { id: 'd', role: 'demand', slope: 'normal', place: 'mid', label: 'D', shape: 'none', rise: 'rising', start: 'none', cap: 'none', through: [] },
    { id: 's', role: 'supply', slope: 'normal', place: 'mid', label: 'S', shape: 'none', rise: 'rising', start: 'none', cap: 'none', through: [] },
  ],
  shifts: [], levels: [], points: [{ a: 'd', b: 's', name: 'E', xTick: 'Q_0', yTick: 'P_0' }], gaps: [], brackets: [], bands: [], shades: [], marks: [], changeArrows: false,
};
const DRAWN = JSON.stringify({ ...SPEC, seen: ['Price ($)', 'S', 'D', 'P_0', 'E', 'Q_0', 'Quantity'], drawable: 'yes', arrows: false, what: TEXT('supply and demand with the equilibrium E', '供求圖：均衡點 E') });
/** A money market whose four names do not fit at 120 px (the unit test's case, k-0670e). */
const MONEY_WORDS = ['Md_0', 'Md_1', 'Ms_0', 'Ms_1', 'Quantity of money demanded', 'Nominal interest rate'];
const MONEY = JSON.stringify({
  ...SPEC,
  xAxis: TEXT('Quantity of money demanded'),
  yAxis: TEXT('Nominal interest rate'),
  curves: [
    { ...SPEC.curves[0], label: 'Md_0' },
    { ...SPEC.curves[1], id: 's', role: 'vertical', label: 'Ms_0' },
  ],
  shifts: [
    { of: 'd', id: 'd1', direction: 'right', size: 'small', label: 'Md_1', through: null },
    { of: 's', id: 's1', direction: 'right', size: 'small', label: 'Ms_1', through: null },
  ],
  points: [],
  seen: MONEY_WORDS,
  drawable: 'yes',
  arrows: false,
  what: TEXT('a money market', '貨幣市場'),
});
const PHOTO = JSON.stringify({ ...SPEC, kind: 'none', curves: [], points: [], seen: [], drawable: 'photo', arrows: false, what: TEXT('a photograph of a rice shop', '米舖照片') });

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
const CREDITS = { status: 'on', balance: 8787, model: 'gemini-4-hydrogen', rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 }, estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 }, extraPct: 10, buyUrl: `https://${MENTOR}/account#ai-credits`, pricingUrl: `https://${MENTOR}/pricing#ai-credits` };
const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`];

// --- the dev server ------------------------------------------------------------------------------

const serving = (base) => fetch(base).then((r) => r.ok).catch(() => false);
const servers = [];
async function ensureServer(base, port, env = {}) {
  if (await serving(base)) return;
  console.log(`dev server not running at ${base} — starting one`);
  const proc = spawn('npx', ['next', 'dev', '-p', port], { stdio: 'ignore', detached: true, env: { ...process.env, ...env } });
  servers.push(proc);
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline && !(await serving(base))) await new Promise((r) => setTimeout(r, 500));
  if (!(await serving(base))) {
    console.error(`dev server did not come up at ${base}`);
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
const SRC = await picturePng(browser);

/** A fresh browser with the paper seeded, signed in on Mentor credits, the relay faked. */
async function open(base, lang, reply = DRAWN, viewport = { width: 1440, height: 900 }, over = {}) {
  const zh = lang === 'zh';
  const doc = paper(SRC, over);
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(
    ([version, index, key, body, ui, token]) => {
      if (!localStorage.getItem(key)) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'en' }));
        localStorage.setItem('econ-worksheet-index', index);
        localStorage.setItem(key, body);
        localStorage.setItem('econgen.secret.ai:mentor', token);
        localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
      }
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]), `econ-worksheet:${doc.id}`, JSON.stringify(doc), zh ? 'zh-HK' : 'en', TOKEN],
  );
  const relay = { generates: [], other: [], leaks: [] };
  await context.route((url) => url.hostname === MENTOR, (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/app/v1', '');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (req.headers()['authorization'] !== `Bearer ${TOKEN}`) return route.fulfill(json({ error: 'unauthorized' }, 401));
    if (path === '/ai/credits') return route.fulfill(json(CREDITS));
    if (path === '/ai/generate') {
      let body = {};
      try {
        body = JSON.parse(req.postData() ?? '{}');
      } catch {}
      relay.generates.push(body);
      const response = { candidates: [{ content: { role: 'model', parts: [{ text: reply }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 23000, candidatesTokenCount: 900 } };
      const receipt = { requestId: `req_${relay.generates.length}`, model: 'gemini-4-hydrogen', charged: 16, balance: 8771, estimated: false };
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
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  return { context, page, errors, relay };
}

const WORDS = {
  en: { screened: 'It holds only the page’s own words, such as “Go on to the next page”.', tryAnyway: 'Try anyway', recreate: '✦ Recreate as diagram', replace: 'Replace the picture', restore: 'Restore picture', discard: 'Discard', command: '✦ Recreate a picture as a diagram', verb: 'Recreate pictures as diagrams', photo: 'It is a photograph or a drawing, not a diagram.', close: 'Close', widened: 'The diagram is wider than the picture (320 px, not 120 px)' },
  zh: { screened: '它只有頁面本身的文字，例如「轉下頁」。', tryAnyway: '仍要嘗試', recreate: '✦ 重繪為圖表', replace: '取代圖片', restore: '還原圖片', discard: '捨棄', command: '✦ 把圖片重繪為圖表', verb: '把圖片重繪為圖表', photo: '這是照片或插圖，不是圖表。', close: '關閉', widened: '圖表比圖片闊（320 px，而非 120 px）' },
};

const stored = (page) => page.evaluate((id) => localStorage.getItem(`econ-worksheet:${id}`), DOC_ID);
const figureKinds = (page) => page.evaluate((id) => JSON.parse(localStorage.getItem(`econ-worksheet:${id}`) ?? '{}').questions?.[0]?.blocks?.map((b) => b.kind).join(','), DOC_ID);
const waitSaved = (page) => page.waitForTimeout(2500);

async function selectFigure(page) {
  const figure = page.locator('#print-root [data-figure-block]').first();
  await figure.scrollIntoViewIfNeeded();
  await figure.click();
  await page.waitForTimeout(800);
}

async function run(lang) {
  const w = WORDS[lang];
  const tag = lang === 'zh' ? '-zh' : '';
  const L = `[${lang}]`;
  const { context, page, errors, relay } = await open(URL_BASE, lang);
  const shot = (name) => page.screenshot({ path: join(OUT, `${name}${tag}.png`) });

  // 1. Select the picture: the figure bar offers Recreate.
  await selectFigure(page);
  const button = page.getByRole('button', { name: w.recreate });
  check(`${L} 1 the figure bar shows "${w.recreate}" on the picture`, (await button.count()) > 0 && (await button.first().isVisible()), String(await button.count()));
  await shot('1-figure-bar');

  // 2. Click: the proposal, picture beside the copy, one call with the picture.
  const before = await stored(page);
  await button.first().click();
  const dialog = page.getByTestId('recreate-proposal');
  await dialog.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(600);
  check(`${L} 2 the dialog shows the picture and the editable diagram`, (await dialog.locator('[style*="background-image"]').count()) === 1 && (await dialog.locator('svg').count()) >= 1);
  const sent = JSON.stringify(relay.generates[0] ?? {});
  check(`${L} 2 one AI call, feature diagram.recreate, the picture attached`, relay.generates.length === 1 && relay.generates[0].feature === 'diagram.recreate' && sent.includes('inlineData'), `${relay.generates.length} ${relay.generates[0]?.feature}`);
  check(`${L} 2 the PDF's words go with it`, sent.includes('pictureWords') && sent.includes('Quantity'));
  await shot('2-proposal');
  check(`${L} 2 nothing changed before Replace`, (await stored(page)) === before);

  // 3. Replace.
  await page.getByRole('button', { name: w.replace, exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await waitSaved(page);
  check(`${L} 3 Replace puts a diagram where the picture was`, (await figureKinds(page)) === 'paragraph,diagram', await figureKinds(page));
  check(`${L} 3 the page draws it as a diagram (an SVG, no picture)`, (await page.locator('#print-root [data-figure-block] svg').count()) > 0 && (await page.locator('#print-root [data-figure-block] img').count()) === 0);
  await shot('3-replaced');

  // 4. Restore picture from the diagram's figure bar.
  await selectFigure(page);
  const restore = page.getByRole('button', { name: w.restore });
  check(`${L} 4 the diagram's figure bar shows "${w.restore}"`, (await restore.count()) > 0);
  await shot('4-restore-button');
  await restore.first().click();
  await waitSaved(page);
  check(`${L} 4 Restore puts the picture back`, (await figureKinds(page)) === 'paragraph,image', await figureKinds(page));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await waitSaved(page);
  check(`${L} 4 Undo brings the diagram back`, (await figureKinds(page)) === 'paragraph,diagram', await figureKinds(page));
  await page.keyboard.press('Control+z');
  await waitSaved(page);
  check(`${L} 4 a second Undo goes back to the picture (Replace was one step)`, (await figureKinds(page)) === 'paragraph,image', await figureKinds(page));

  // 5. ⌘K finds it.
  await page.locator('#print-root').getByText('The diagram below').first().click().catch(() => {});
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(600);
  await page.keyboard.type(lang === 'zh' ? '重繪' : 'recreate');
  await page.waitForTimeout(600);
  const cmd = page.getByRole('option', { name: new RegExp(w.command.replace('✦ ', '')) });
  check(`${L} 5 ⌘K lists "${w.command}"`, (await cmd.count()) > 0, String(await cmd.count()));
  await shot('5-command');
  if ((await cmd.count()) > 0) {
    await cmd.first().click();
    const proposal = page.getByTestId('recreate-proposal');
    await proposal.waitFor({ timeout: 30_000 }).catch(() => {});
    check(`${L} 5 with one picture, ⌘K goes straight to the proposal`, (await proposal.count()) === 1);
    await page.getByRole('button', { name: w.discard, exact: true }).click().catch(() => {});
    await page.waitForTimeout(600);
  } else await page.keyboard.press('Escape');

  // 6. The ✦ AI menu offers it.
  await page.keyboard.press('Control+j');
  await page.waitForTimeout(1000);
  const verb = page.getByText(w.verb, { exact: false });
  check(`${L} 6 the ✦ AI menu lists "${w.verb}"`, (await verb.count()) > 0, String(await verb.count()));
  await shot('6-ai-menu');
  await page.keyboard.press('Escape');

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing escaped to a real AI host`, relay.leaks.length === 0 && relay.other.length === 0, [...relay.leaks, ...relay.other].join(' '));
  await context.close();

  // 7. A picture that is not a diagram: said plainly, nothing changed.
  const photo = await open(URL_BASE, lang, PHOTO);
  await selectFigure(photo.page);
  const pBefore = await stored(photo.page);
  await photo.page.getByRole('button', { name: w.recreate }).first().click();
  const notDrawn = photo.page.getByTestId('recreate-not-drawn');
  await notDrawn.waitFor({ timeout: 30_000 });
  check(`${L} 7 a photograph: "${w.photo}"`, (await notDrawn.getByText(w.photo).count()) === 1);
  await photo.page.screenshot({ path: join(OUT, `7-not-a-diagram${tag}.png`) });
  await photo.page.getByRole('button', { name: w.close, exact: true }).last().click();
  await waitSaved(photo.page);
  check(`${L} 7 nothing changed`, (await stored(photo.page)) === pBefore);
  await photo.context.close();

  // 8. A page-turn arrow (k-0670c): said before any call; Try anyway sends it.
  const furniture = await open(URL_BASE, lang, PHOTO, undefined, { pictureWords: ['Go on to the next page'], pictureLines: [], pictureSizePt: { w: 128, h: 41 } });
  await selectFigure(furniture.page);
  await furniture.page.getByRole('button', { name: w.recreate }).first().click();
  const screened = furniture.page.getByTestId('recreate-screened');
  await screened.waitFor();
  check(`${L} 8 a page-turn arrow is no diagram, said before any call`, (await screened.getByText(w.screened).count()) === 1 && furniture.relay.generates.length === 0);
  await furniture.page.screenshot({ path: join(OUT, `8-screened${tag}.png`) });
  await furniture.page.getByRole('button', { name: w.tryAnyway }).click();
  await furniture.page.getByTestId('recreate-not-drawn').waitFor();
  check(`${L} 8 Try anyway sends it`, furniture.relay.generates.length === 1);
  await furniture.context.close();

  // 9. A picture too narrow for the copy's names (k-0670e): the copy takes a wider width, says so, and Replace keeps it.
  const narrow = await open(URL_BASE, lang, MONEY, undefined, { widthPx: 120, heightPx: 90, pictureWords: MONEY_WORDS.map((t) => t.replace('_', '')), pictureLines: [] });
  await selectFigure(narrow.page);
  await narrow.page.getByRole('button', { name: w.recreate }).first().click();
  const wide = narrow.page.getByTestId('recreate-proposal');
  await wide.waitFor({ timeout: 30_000 });
  await narrow.page.waitForTimeout(600);
  check(`${L} 9 a 120 px picture's copy is drawn wider, and the dialog says so`, (await wide.getByText(w.widened, { exact: false }).count()) === 1);
  await narrow.page.screenshot({ path: join(OUT, `9-widened${tag}.png`) });
  await narrow.page.getByRole('button', { name: w.replace, exact: true }).click();
  await wide.waitFor({ state: 'detached' });
  await waitSaved(narrow.page);
  const placed = await narrow.page.evaluate((id) => JSON.parse(localStorage.getItem(`econ-worksheet:${id}`) ?? '{}').questions?.[0]?.blocks?.[1], DOC_ID);
  check(`${L} 9 Replace places it at the wider width`, placed?.kind === 'diagram' && placed?.widthPx === 320, `${placed?.kind} ${placed?.widthPx}`);
  await narrow.context.close();
}

/**
 * The proposal at iPhone width: the two figures stack, the buttons fit. Opened from ⌘K: at
 * 390 wide a tap on the page is blocked by the side panel (the phone-width editor fault known
 * since u-w7gs), which is not this feature's.
 */
async function phone() {
  const { context, page } = await open(URL_BASE, 'en', DRAWN, { width: 390, height: 844 });
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(600);
  await page.keyboard.type('recreate');
  await page.waitForTimeout(600);
  await page.keyboard.press('Enter');
  const dialog = page.getByTestId('recreate-proposal');
  await dialog.waitFor({ timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(600);
  const box = (await dialog.count()) ? await dialog.boundingBox() : null;
  check('[phone] the proposal opens and fits the screen width', box !== null && box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
  for (const name of [WORDS.en.discard, WORDS.en.replace]) {
    const b = await page.getByRole('button', { name, exact: true }).boundingBox().catch(() => null);
    check(`[phone] "${name}" is wholly inside the dialog`, b !== null && box !== null && b.x >= box.x && b.x + b.width <= box.x + box.width, JSON.stringify(b));
  }
  await page.screenshot({ path: join(OUT, '8-phone-proposal.png') });
  await context.close();
}

async function release() {
  const base = `http://localhost:${RELEASE_PORT}`;
  // Next runs one dev server per folder: the develop one stops first.
  stopServers();
  servers.length = 0;
  await new Promise((r) => setTimeout(r, 3000));
  await ensureServer(base, RELEASE_PORT, { NEXT_PUBLIC_RELEASE_BUILD: '1' });
  const { context, page, relay } = await open(base, 'en');
  await selectFigure(page);
  const n = await page.getByRole('button', { name: WORDS.en.recreate }).count();
  check(`[release build] no Recreate button (${n})`, n === 0);
  await page.screenshot({ path: join(OUT, '9-release-build.png') });
  check('[release build] no AI call', relay.generates.length === 0);
  await context.close();
}

try {
  await run('en');
  await run('zh');
  await phone();
  if (RELEASE) await release();
} catch (e) {
  console.log(`FAIL  script error: ${e.message}`);
  failures += 1;
} finally {
  await browser.close();
  stopServers();
}
console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
console.log(`files in ${OUT}`);
process.exit(failures === 0 ? 0 : 1);
