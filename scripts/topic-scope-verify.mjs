import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of a paper's topic scope (k-0689): New worksheet's Topics row and its picker
 * (quick picks, a topic opened to its sub-topics); a question tagged outside the scope gets
 * its note in the question panel and a dot in Content; ⌘K "Topics" opens Document setup at
 * the row, with the counts by the tags; the 題庫 tab starts on This paper's topics; Set
 * details shows the Topics row and the papers' drift; the saved coverage report says what it
 * counted within (develop builds). Mac (1440), iPad portrait (touch), iPad Split View (678,
 * touch), iPhone (390, touch); English, plus 中文 on the Mac. No AI is called: the coverage
 * report is a saved one, seeded with the paper; every provider host is blocked.
 *
 *   node scripts/topic-scope-verify.mjs [--out=/home/workspace/Outbox/k-0689/shots] [--port=3689] [--only=mac,zh,ipad,split,iphone]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0689/shots');
const PORT = opt('port', '3689');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,ipad,split,iphone').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// --- the papers: Paper 1 (scope C–E) and Paper 2 (all topics) of one set ------------------------

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const base = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
const mc = (id, en, zh, tags) => ({
  id,
  type: 'mcq',
  tags,
  blocks: [{ kind: 'paragraph', id: `${id}-s`, text: t(en, zh) }],
  options: ['A', 'B', 'C', 'D'].map((l) => ({ id: `${id}-${l}`, text: t(`Option ${l}`, `選項 ${l}`) })),
  answerIndex: 0,
});
const SET = { id: 'scope-set', name: 'S6 Mock 2026-27' };
function paper(id, title, questions, extra = {}) {
  return {
    ...base,
    id,
    name: title,
    title: t(title),
    questions,
    layout: [],
    flow: questions.map((q) => ({ type: 'question', id: q.id })),
    paperSet: SET,
    updatedAt: extra.updatedAt ?? '2026-12-03T08:00:00.000Z',
    coverageReports: undefined,
    ...extra,
  };
}
const p1Questions = [
  mc('q1', 'A rise in the price of rice leads to a fall in its quantity demanded. This illustrates', '白米價格上升令其需求量下降。這說明了', ['C.law-of-demand']),
  mc('q2', 'Which of the following is a trade barrier?', '下列哪項是貿易障礙？', ['J.trade']),
  mc('q3', 'The price elasticity of demand for salt is low because', '食鹽的需求價格彈性低，因為', ['C.ped']),
];
const RECORD = {
  v: 1,
  id: 'scope-check',
  at: '2026-12-03T08:30:00.000Z',
  scope: 'paper',
  language: 'en',
  title: 'S6 Mock Paper 1',
  pageSize: 'A4',
  syllabus: 'hkdse-econ-2025',
  topics: ['C', 'D', 'E'],
  runs: [
    {
      worksheetId: 'scope-p1',
      title: 'S6 Mock Paper 1',
      sent: 3,
      fingerprint: 'seeded',
      results: [
        { number: '1', ok: true, units: [{ label: '', marks: 1, picks: [{ code: 'C.law-of-demand', w: 2, band: 'know', conf: 'high', why: 'Law of demand.' }] }] },
        { number: '2', ok: true, units: [{ label: '', marks: 1, picks: [{ code: 'J.trade#barriers', w: 2, band: 'know', conf: 'high', why: 'A tariff is a trade barrier.' }] }] },
        { number: '3', ok: true, units: [{ label: '', marks: 1, picks: [{ code: 'C.ped', w: 2, band: 'apply', conf: 'high', why: 'Few substitutes.' }] }] },
      ],
    },
  ],
};
const P1 = paper('scope-p1', 'S6 Mock Paper 1', p1Questions, { topicScope: ['C', 'D', 'E'], coverageReports: [RECORD], updatedAt: '2026-12-03T09:00:00.000Z' });
const P2 = paper('scope-p2', 'S6 Mock Paper 2', [
  mc('r1', 'Which of the following shifts the supply curve of rice?', '下列哪項令白米的供應曲線移動？', ['C.market-supply']),
  mc('r2', 'A quota on imported beef', '進口牛肉配額', ['J.trade']),
  mc('r3', 'An expansionary fiscal policy', '擴張性財政政策', ['I.fiscal']),
]);

const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', 'dseconmentor.com', 'www.dseconmentor.com'];

// --- the dev server ------------------------------------------------------------------------------

const serving = (b) => fetch(b).then((r) => r.ok).catch(() => false);
if (!(await serving(URL_BASE))) {
  console.log(`dev server not running at ${URL_BASE} — starting one`);
  spawn('npx', ['next', 'dev', '-p', PORT], { stdio: 'ignore', detached: true }).unref();
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline && !(await serving(URL_BASE))) await new Promise((r) => setTimeout(r, 500));
}
const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'zh' },
  ipad: { viewport: { width: 1024, height: 1366 }, touch: true, lang: 'en' },
  split: { viewport: { width: 678, height: 1024 }, touch: true, lang: 'en' },
  iphone: { viewport: { width: 390, height: 844 }, touch: true, mobile: true, lang: 'en' },
};
const WORDS = {
  en: { newWorksheet: 'New worksheet', topics: 'Topics', choose: 'Choose…', compulsory: 'Compulsory Part', all: 'All topics', outside: 'Outside this paper’s topics', tagged: 'Tagged: 2 of 15 sub-topics in scope', bankFilter: 'This paper’s topics', setDetails: 'Set details|Details differ', counted: 'Counted within this paper’s topics: C–E', show: 'Show the sub-topics of', cancel: 'Cancel', aiMenu: 'AI' },
  zh: { newWorksheet: '新增工作紙', topics: '課題範圍', choose: '選擇…', compulsory: '必修部分', all: '全部課題', outside: '在這份試卷的課題範圍以外', tagged: '範圍內 15 個學習要點中，已標籤 2 個', bankFilter: '這份試卷的課題', setDetails: '套卷資料|資料不一致', counted: '只計算這份試卷的課題範圍：C–E', show: '顯示', cancel: '取消', aiMenu: 'AI' },
};

async function press(locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}

async function open(device) {
  const zh = device.lang === 'zh';
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, hasTouch: device.touch, isMobile: Boolean(device.mobile) });
  context.setDefaultTimeout(20_000);
  const index = [P1, P2].map((p) => ({ id: p.id, title: p.name, updatedAt: p.updatedAt, set: SET.id }));
  await context.addInitScript(
    ([version, index, docs, ui]) => {
      if (!localStorage.getItem('econ-worksheet-index')) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'both' }));
        localStorage.setItem('econ-worksheet-index', index);
        for (const [key, body] of docs) localStorage.setItem(key, body);
      }
    },
    [APP_VERSION, JSON.stringify(index), [P1, P2].map((p) => [`econ-worksheet:${p.id}`, JSON.stringify(p)]), zh ? 'zh-HK' : 'en'],
  );
  const leaks = [];
  await context.route((url) => BLOCKED.includes(url.hostname), (route) => {
    leaks.push(route.request().url());
    return route.fulfill({ status: 599, body: 'blocked' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  return { context, page, errors, leaks };
}

const fits = async (locator, device) => {
  const box = await locator.boundingBox();
  return Boolean(box) && box.x >= -1 && box.x + box.width <= device.viewport.width + 1;
};

async function run(name) {
  const device = DEVICES[name];
  const w = WORDS[device.lang];
  const L = `[${name}]`;
  const { context, page, errors, leaks } = await open(device);
  const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });

  // 1. New worksheet: the Topics row; Choose… opens the picker; Compulsory Part; open topic C.
  await press(page.getByRole('button', { name: w.newWorksheet }).first(), device.touch);
  const dialog = page.getByRole('dialog').first();
  await dialog.waitFor();
  const scopeField = dialog.locator('[data-topic-scope]');
  check(`${L} 1 New worksheet has a Topics row`, (await scopeField.count()) === 1);
  check(`${L} 1 it starts on all topics`, ((await scopeField.locator('[data-scope-summary]').textContent()) ?? '').includes(w.all));
  await press(scopeField.locator('[data-scope-toggle]'), device.touch);
  await press(scopeField.locator('[data-quick="compulsory"]'), device.touch);
  check(`${L} 1 Compulsory Part picks A–J`, ((await scopeField.locator('[data-scope-summary]').textContent()) ?? '').includes(w.compulsory));
  await press(scopeField.locator('[data-scope-topic="C"] button[aria-expanded]'), device.touch);
  await press(scopeField.locator('[data-scope-kp="C.ped"] input'), device.touch);
  const summary = (await scopeField.locator('[data-scope-summary]').textContent()) ?? '';
  check(`${L} 1 unticking one sub-topic reads as a count`, summary.includes('C (10/11)'), summary);
  check(`${L} 1 the picker fits the screen`, await fits(scopeField.locator('[data-scope-picker]'), device));
  await scopeField.locator('[data-scope-topic="C"]').scrollIntoViewIfNeeded();
  await shot('1-new-worksheet');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // Open Paper 1 of the set.
  await press(page.getByRole('button', { name: /S6 Mock Paper 1/ }).first(), device.touch);
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);

  // 2. Question 2 is tagged J (outside C–E): a dot in Content, the note in its panel.
  const dot = page.locator('[data-outside-scope][role="img"]');
  // Narrow screens draw the sheet far zoomed out (an open layout problem, STATUS): pick from Content.
  const narrow = device.viewport.width < 800;
  if (narrow) {
    await press(page.locator('[data-sidebar-tab="content"]').first(), device.touch).catch(() => {});
    if (device.mobile) await press(page.getByRole('button', { name: /^Content/ }).first(), true).catch(() => {});
    await page.waitForTimeout(400);
  }
  check(`${L} 2 Content marks the question tagged outside`, (await dot.count()) === 1, String(await dot.count()));
  if (narrow) await press(page.locator('aside').getByText(/Which of the following is a trade barrier|下列哪項是貿易障礙/).first(), true);
  else await press(page.locator('#print-root [data-question-id="q2"]').first(), device.touch);
  await page.waitForTimeout(700);
  if (!device.mobile && !narrow) await press(page.locator('[data-sidebar-tab="edit"]').first(), device.touch).catch(() => {});
  await page.waitForTimeout(500);
  const note = page.locator('aside p[data-outside-scope]').first();
  check(`${L} 2 the question panel says it is outside the paper's topics`, (await note.count()) === 1 && ((await note.textContent()) ?? '').includes(w.outside));
  await note.scrollIntoViewIfNeeded().catch(() => {});
  await shot('2-question-note');

  // 3. ⌘K → Topics opens Document setup at the row, with the counts.
  await page.keyboard.press('Escape');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+K' : 'Control+K');
  await page.waitForTimeout(400);
  await page.keyboard.type(device.lang === 'zh' ? '課題範圍' : 'Topics');
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  const setting = page.locator('[data-topic-scope-setting]');
  check(`${L} 3 ⌘K Topics opens Document setup at the row`, (await setting.count()) === 1 && (await setting.isVisible()));
  const counts = (await setting.locator('[data-scope-counts]').textContent().catch(() => '')) ?? '';
  check(`${L} 3 it counts the tagged sub-topics in scope`, counts.includes(w.tagged), counts);
  check(`${L} 3 and names the question tagged outside`, (counts.includes('Q2 (J') || counts.includes('第 2 題 (J')), counts);
  await setting.locator('[data-scope-counts] button[aria-expanded]').first().click().catch(() => {});
  await page.waitForTimeout(300);
  await setting.scrollIntoViewIfNeeded();
  await shot('3-setup');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  // 4. The 題庫 tab starts on This paper's topics: Paper 2's C question shows, its J and I ones not.
  if (!device.mobile) {
    await press(page.locator('[data-sidebar-tab="bank"]').first(), device.touch);
    await page.waitForTimeout(1500);
    const select = page.locator('aside select').first();
    const chosen = await select.evaluate((el) => el.options[el.selectedIndex]?.textContent ?? '');
    check(`${L} 4 the 題庫 tab's Topic filter starts on This paper's topics`, chosen.includes(w.bankFilter), chosen);
    const panel = (await page.locator('aside').first().textContent()) ?? '';
    check(`${L} 4 only questions inside the scope are listed`, /shifts the supply curve|供應曲線移動/.test(panel) && !/expansionary fiscal|擴張性財政/.test(panel));
    await shot('4-bank');
  }

  // 5. Set details: the Topics row, and the papers' scopes differ.
  const setButton = page.getByRole('button', { name: new RegExp(w.setDetails) }).first();
  if ((await setButton.count()) > 0 && (await setButton.isVisible().catch(() => false))) {
    await press(setButton, device.touch);
    await page.waitForTimeout(1200);
    const details = page.locator('[data-set-details]');
    check(`${L} 5 Set details has a Topics row`, (await details.locator('[data-topic-scope]').count()) === 1);
    check(`${L} 5 it says the papers' topics differ`, (await page.locator('[data-drift="topics"]').count()) === 1);
    await page.locator('[data-drift="topics"]').scrollIntoViewIfNeeded().catch(() => {});
    await shot('5-set-details');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  } else check(`${L} 5 the set strip offers Set details`, device.mobile, 'no Set details button');

  // 6. The saved coverage report (develop builds): counted within the paper's topics.
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+J' : 'Control+J');
  await page.waitForTimeout(700);
  const saved = page.locator('[data-verb="check.syllabus.saved"]');
  if ((await saved.count()) > 0) {
    await press(saved, device.touch);
    await page.waitForTimeout(1500);
    const scopeLine = page.locator('[data-report-scope]');
    check(`${L} 6 the report says it counted within the paper's topics`, ((await scopeLine.textContent().catch(() => '')) ?? '').includes(w.counted));
    check(`${L} 6 and lists the question outside`, (await page.locator('[data-report-outside]').count()) === 1);
    await scopeLine.scrollIntoViewIfNeeded().catch(() => {});
    await shot('6-coverage-report');
  } else check(`${L} 6 the ✦ AI menu offers the last coverage report`, false, 'no saved-report row');

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing left the machine`, leaks.length === 0, leaks.join(' '));
  await context.close();
}

for (const name of ONLY) await run(name);
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
