import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { startBankServer } from './studio-verify-kit.mjs';

/**
 * The ⚙ options summary in the ✦ Write (擬題) composer (u-nrvk, after k-0819): shown in full on a
 * wide window (Mac sidebar, iPad), wrapping if it must (a 中文 word never split); shortened with "…" on one
 * line only on a narrow window (phone, narrow Split View). A width rule (Tailwind `sm`, a media
 * query), never a device check. "Use my notes" is offered so the row is at its fullest.
 *
 * The panel is 399 px wide at every window size, so the rule is the window's: "…" below 640 px.
 * Mac 1440, iPad landscape 1180, iPad portrait 820, iPhone 393, each in English and 中文.
 *
 *   npx next dev -p 3841
 *   node scripts/summary-line-verify.mjs [--url=http://localhost:3841] [--out=/home/workspace/Outbox/u-nrvk/shots] [--bank-port=8841]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3841');
const OUT = opt('out', '/home/workspace/Outbox/u-nrvk/shots');
const BANK_PORT = Number(opt('bank-port', '8841'));
const BANK = `http://localhost:${BANK_PORT}/`;
mkdirSync(OUT, { recursive: true });

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TOKEN = 'dsm_summary_line_verify_0123456789';
const MENTOR = 'dseconmentor.com';
const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope.aliyuncs.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`];
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures += 1;
};

const runs = (text) => (text ? [{ text }] : []);
const bi = (en, zh) => ({ en: runs(en), zh: runs(zh) });
const NOW = '2026-12-10T00:00:00.000Z';
const Q = {
  id: 'sl-q1',
  type: 'mcq',
  blocks: [{ kind: 'paragraph', id: 'sl-q1-b', text: bi('Which of the following is a free good?', '以下哪項是免費物品？') }],
  marks: 1,
  options: [['Sea water in the ocean', '海洋中的海水'], ['A free newspaper', '免費報章'], ['Public library books', '公共圖書館的書'], ['Free school lunch', '免費學校午餐']].map(([en, zh], i) => ({ id: `sl-q1-o${i}`, text: bi(en, zh) })),
  answerIndex: 0,
  tags: ['A.scarcity'],
};
const PAPER = {
  schemaVersion: 1,
  id: 'sl-paper',
  name: 'Quiz: Topic A',
  title: bi('Quiz: Topic A', '小測：課題 A'),
  instructions: bi('Answer ALL questions.', '回答全部問題。'),
  fonts: { latin: 'Times New Roman', eastAsia: 'PMingLiU' },
  pageSetup: { paper: 'A4', orientation: 'portrait', margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
  header: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  footer: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  questions: [Q],
  layout: [],
  flow: [{ type: 'question', id: Q.id }],
  createdAt: NOW,
  updatedAt: NOW,
};
const credits = {
  status: 'on',
  balance: 0,
  unlimited: true,
  model: 'gemini-4-hydrogen',
  rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 },
  estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 },
  extraPct: 10,
  buyUrl: `https://${MENTOR}/account#ai-credits`,
  pricingUrl: `https://${MENTOR}/pricing#ai-credits`,
  grounding: { status: 'on' },
};

/** `full`: the summary must show whole (wide panel); else it must stay one line with "…" when it doesn't fit. */
const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, touch: false, full: true },
  ipadLandscape: { viewport: { width: 1180, height: 820 }, touch: true, full: true },
  ipadPortrait: { viewport: { width: 820, height: 1180 }, touch: true, full: true },
  iphone: { viewport: { width: 393, height: 852 }, touch: true, mobile: true, full: false },
};
const LANGS = ['en', 'zh-HK'];

async function open(browser, device, ui) {
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, hasTouch: device.touch, isMobile: Boolean(device.mobile) });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(
    ([version, paper, ui, token, bank]) => {
      if (sessionStorage.getItem('sl-seeded')) return;
      sessionStorage.setItem('sl-seeded', '1');
      localStorage.clear();
      localStorage.setItem('econ-worksheet-last-seen-version', version);
      localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'en' }));
      localStorage.setItem('econ-worksheet-index', JSON.stringify([{ id: paper.id, title: paper.name, updatedAt: paper.updatedAt }]));
      localStorage.setItem(`econ-worksheet:${paper.id}`, JSON.stringify(paper));
      localStorage.setItem('econgen.secret.ai:mentor', token);
      localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
      localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: bank }));
    },
    [VERSION, PAPER, ui, TOKEN, BANK],
  );
  const leaks = [];
  await context.route((url) => url.hostname === MENTOR, (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/app/v1', '');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (path === '/ai/credits') return route.fulfill(json(credits));
    return route.fulfill(json({ error: 'not_found' }, 404));
  });
  await context.route((url) => BLOCKED.includes(url.hostname), (route) => {
    leaks.push(route.request().url());
    return route.fulfill({ status: 599, body: 'blocked' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.getByRole('button', { name: /Quiz: Topic A/ }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  return { context, page, errors, leaks };
}

async function press(locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}

const fmt = (b) => (b ? `${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.width)}×${Math.round(b.height)}` : 'none');

async function run(browser, name, ui) {
  const device = DEVICES[name];
  const L = `[${name} ${ui === 'en' ? 'EN' : '中'} ${device.viewport.width}]`;
  const { context, page, errors, leaks } = await open(browser, device, ui);
  if (device.mobile) {
    await press(page.getByRole('button', { name: /^(Content|內容)/ }).first(), true).catch(() => {});
    await page.waitForTimeout(500);
  }
  await press(page.locator('[data-sidebar-tab="write"]').first(), device.touch);
  const panel = page.locator('[data-write-panel]');
  await panel.waitFor();
  await page.waitForTimeout(800);

  const m = await panel.locator('[data-chat-settings]').evaluate((button) => {
    const span = button.querySelector('[data-chat-settings-summary]');
    const row = button.parentElement;
    const lineHeight = parseFloat(getComputedStyle(span).lineHeight) || 16;
    return {
      text: span.textContent,
      row: row.getBoundingClientRect().width,
      cut: span.scrollWidth > span.clientWidth + 1,
      lines: Math.round(span.getBoundingClientRect().height / lineHeight),
      overflow: getComputedStyle(span).textOverflow,
      // A wrapped 中文 summary never splits a word (keep-all): each " · " part on one line.
      partsWhole: (() => {
        const node = span.firstChild;
        const text = node?.textContent ?? '';
        let start = 0;
        return text.split(' · ').every((part) => {
          const range = document.createRange();
          range.setStart(node, start);
          range.setEnd(node, start + part.length);
          start += part.length + 3;
          return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size === 1;
        });
      })(),
    };
  });
  const toggle = await panel.locator('[data-notes-toggle]').boundingBox();
  const send = await panel.locator('[data-chat-send]').boundingBox();
  const settings = await panel.locator('[data-chat-settings]').boundingBox();
  const reference = await panel.locator('[data-add-reference]').boundingBox();
  const panelBox = await panel.boundingBox();
  const seen = m.cut ? `cut with "…"` : m.lines > 1 ? `whole, ${m.lines} lines` : 'whole, one line';
  console.log(`      ${L} row ${Math.round(m.row)} px · summary "${m.text.replace(/\u00a0/g, ' ')}" → ${seen}`);

  if (device.full === true) check(`${L} the summary shows in full`, !m.cut, seen);
  if (device.full === false) check(`${L} the summary stays on one line`, m.lines === 1, seen);
  if (!m.cut && m.lines > 1 && ui !== 'en') check(`${L} it wraps only between its " · " parts`, m.partsWhole);
  check(`${L} Send keeps its 32 px`, Math.round(send?.width ?? 0) === 32, fmt(send));
  if (m.cut) check(`${L} a cut summary ends in "…" on one line`, m.overflow === 'ellipsis' && m.lines === 1, `${m.overflow}, ${m.lines} lines`);
  check(`${L} the row keeps + Reference, ⚙, Use my notes, Send in order without overlap`, Boolean(reference && settings && toggle && send) && reference.x + reference.width <= settings.x + 1 && settings.x + settings.width <= toggle.x + 1 && toggle.x + toggle.width <= send.x + 1, `${fmt(reference)} | ${fmt(settings)} | ${fmt(toggle)} | ${fmt(send)}`);
  check(`${L} everything fits in the panel`, Boolean(send && panelBox) && send.x + send.width <= panelBox.x + panelBox.width + 1, `${fmt(send)} in ${fmt(panelBox)}`);
  await panel.locator('[data-chat-settings]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(OUT, `${name}-${ui}.png`) });
  const rowBox = await panel.locator('[data-chat-settings]').evaluate((b) => { const r = b.parentElement.parentElement.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
  await page.screenshot({ path: join(OUT, `${name}-${ui}-row.png`), clip: { x: Math.max(0, rowBox.x - 8), y: Math.max(0, rowBox.y - 8), width: rowBox.width + 16, height: rowBox.height + 16 } });
  check(`${L} nothing leaked`, leaks.length === 0, leaks.join(', '));
  check(`${L} no page errors`, errors.length === 0, errors.join(' | ').slice(0, 300));
  await context.close();
}

const bankServer = await startBankServer(BANK_PORT);
const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });
try {
  for (const name of Object.keys(DEVICES)) for (const ui of LANGS) await run(browser, name, ui);
} finally {
  await browser.close();
  bankServer.close();
}
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
