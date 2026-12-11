import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof that a selected question's ✦ AI chip covers none of its text (k-0838, u-6pw1).
 *
 * The chip used to sit inside the question's box at its top-right corner, over the first line, so
 * a teacher editing a stem could neither see nor click the words under it. It now sits outside
 * the box, at its upper-right corner, in the page's right margin.
 *
 * For each device, on a paper with an MC question whose stem runs to the right edge, a long
 * question with a stem and parts, and a question that starts a new page, plus the same paper with
 * Narrow (1.27 cm) margins:
 *   - select the question (a click on its number), and click into its stem text and into a part,
 *     the user's state in the report: the chip is there each time;
 *   - neither the chip nor its larger hit area overlaps any text of the page (any question);
 *   - the chip is outside the box at its upper-right corner, wholly visible (every corner is the
 *     chip: not clipped at the page edge or by the column, no sidebar or rail over it), inside the window;
 *   - on touch its hit area is at least 44 px on screen;
 *   - a click or tap on it opens the ✦ AI menu scoped to the question.
 * Devices: Mac 1440 EN / 中, iPad 1180 landscape (EN) and 820 portrait (中), Split View 678,
 * iPhone 393. Shots go to --out.
 *
 *   node scripts/question-ai-chip-verify.mjs [--out=/home/workspace/Outbox/k-0838/after] [--port=3838] [--only=mac,zh,ipad,ipad820,split,iphone]
 *
 * Nothing leaves the machine: every AI host is blocked and a check fails if a request escaped.
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0838/after');
const PORT = opt('port', '3838');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,ipad,ipad820,split,iphone').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'AI chip verify';
const DOC_ID = 'ai-chip-verify';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// --- the paper -----------------------------------------------------------------------------------

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const LONG_EN =
  'David is a wine collector in Hong Kong. He has a bottle of vintage red wine currently worth $2,000. He stores the wine in his cellar to age for 5 years, its flavour will improve and result in an increase in its market value. Explain whether interest is involved in this case.';
const LONG_ZH = '大衛是香港的一名紅酒收藏家。他有一瓶現值 $2,000 的陳年紅酒。他把紅酒存放在酒窖內陳釀 5 年，其味道會改善，令其市值上升。解釋這個情況是否涉及利息。';
function paper(narrowMargins) {
  const base = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
  const option = (id, en, zh) => ({ id, text: t(en, zh) });
  return {
    ...base,
    id: DOC_ID,
    ...(narrowMargins ? { pageSetup: { ...(base.pageSetup ?? {}), margins: { top: 720, right: 720, bottom: 720, left: 720 } } } : {}),
    questions: [
      {
        id: 'mq',
        type: 'mcq',
        blocks: [{ kind: 'paragraph', id: 'mq0', text: t(LONG_EN, LONG_ZH) }],
        options: [
          option('oa', 'Yes, because the wine earns a return for waiting.', '是，因為紅酒因等待而賺取回報。'),
          option('ob', 'No, because no money is lent.', '否，因為沒有借出金錢。'),
          option('oc', 'Yes, because the price of wine rises.', '是，因為紅酒價格上升。'),
          option('od', 'No, because wine is a consumer good.', '否，因為紅酒是消費品。'),
        ],
        answerIndex: 0,
      },
      {
        id: 'lq',
        type: 'structured',
        blocks: [{ kind: 'paragraph', id: 'lq0', text: t(LONG_EN, LONG_ZH) }],
        parts: [
          { id: 'pa', blocks: [{ kind: 'paragraph', id: 'pa0', text: t('Explain whether the wine is a capital good or a consumer good in this case, giving one reason for your answer.', '解釋在這個情況下紅酒是資本物品還是消費品，並給出一個理由。') }], marks: 2 },
          { id: 'pb', blocks: [{ kind: 'paragraph', id: 'pb0', text: t('With the aid of a diagram, explain the effect on the market value of the wine.', '試以圖解釋對紅酒市值的影響。') }], marks: 4 },
        ],
      },
      {
        id: 'tq',
        type: 'structured',
        startOnNewPage: true,
        blocks: [{ kind: 'paragraph', id: 'tq0', text: t(LONG_EN, LONG_ZH) }],
        parts: [{ id: 'ta', blocks: [{ kind: 'paragraph', id: 'ta0', text: t('Explain your answer.', '解釋你的答案。') }], marks: 3 }],
      },
    ],
    layout: [],
    flow: [
      { type: 'question', id: 'mq' },
      { type: 'question', id: 'lq' },
      { type: 'question', id: 'tq' },
    ],
  };
}

const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', 'dseconmentor.com', 'www.dseconmentor.com'];

// --- the dev server ------------------------------------------------------------------------------

const serving = (base) => fetch(base).then((r) => r.ok).catch(() => false);
const servers = [];
async function ensureServer(base, port) {
  if (await serving(base)) return;
  console.log(`dev server not running at ${base} — starting one`);
  const proc = spawn('npx', ['next', 'dev', '-p', port], { stdio: 'ignore', detached: true });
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

const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'zh' },
  ipad: { viewport: { width: 1180, height: 820 }, touch: true, lang: 'en' },
  ipad820: { viewport: { width: 820, height: 1180 }, touch: true, lang: 'zh', listPick: true },
  split: { viewport: { width: 678, height: 1024 }, touch: true, lang: 'en' },
  iphone: { viewport: { width: 393, height: 852 }, touch: true, mobile: true, lang: 'en', listPick: true },
};

async function open(device, narrowMargins) {
  const zh = device.lang === 'zh';
  const doc = paper(narrowMargins);
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, hasTouch: device.touch, isMobile: Boolean(device.mobile) });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(
    ([version, index, key, body, ui]) => {
      if (!localStorage.getItem(key)) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'en' }));
        localStorage.setItem('econ-worksheet-index', index);
        localStorage.setItem(key, body);
      }
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]), `econ-worksheet:${doc.id}`, JSON.stringify(doc), zh ? 'zh-HK' : 'en'],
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
  await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  // The "Click any text to type" hint floats over the page's lower lines; a teacher closes it.
  await page.locator('[data-edit-hint] button').first().click({ timeout: 3000 }).catch(() => {});
  return { context, page, errors, leaks };
}

async function press(locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}

/**
 * Where the chip is and what it may cover, measured in the page: the chip's box, its hit area
 * (the box grown by its ::before inset), the sheet it is on, every line of text on that sheet
 * and the element under the chip's centre.
 */
const measure = (page, id) =>
  page.evaluate((qid) => {
    const chip = document.querySelector(`#print-root [data-question-ai="${qid}"]`);
    if (!chip) return null;
    const r = chip.getBoundingClientRect();
    const before = getComputedStyle(chip, '::before');
    const px = (v) => (v.endsWith('px') ? parseFloat(v) : 0);
    // The ::before inset is in the chip's own (unscaled) px; the page may be zoomed.
    const zoom = r.width / chip.offsetWidth || 1;
    const hit = {
      left: r.left + px(before.left) * zoom,
      top: r.top + px(before.top) * zoom,
      right: r.right - px(before.right) * zoom,
      bottom: r.bottom - px(before.bottom) * zoom,
    };
    const paper = chip.closest('.paper') ?? chip.closest('[data-page-index]')?.querySelector('.paper');
    const sheet = chip.closest('[data-page-index]');
    const pr = (paper ?? sheet).getBoundingClientRect();
    const lines = [];
    const walker = document.createTreeWalker(sheet ?? document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim() || chip.contains(node)) continue;
      const el = node.parentElement;
      if (!el || el.closest('[data-print-hide]')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) if (rect.width > 0.5 && rect.height > 0.5) lines.push({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, text: node.textContent.trim().slice(0, 30) });
    }
    const overlaps = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    const under = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    // Each corner of the chip (2 px in) is the chip's: not cut off by the sheet, the scroll
    // column or the window, and nothing (sidebar, rail, other chrome) drawn over it.
    const corners = [
      [r.left + 2, r.top + 2],
      [r.right - 2, r.top + 2],
      [r.left + 2, r.bottom - 2],
      [r.right - 2, r.bottom - 2],
    ].filter(([x, y]) => {
      const el = document.elementFromPoint(x, y);
      return !(el && chip.contains(el));
    });
    // The text format bar floats just above the line being edited, over whatever is there (the
    // page's text too); it is the one thing allowed over a corner of the chip, not its centre.
    const underBar = corners.filter(([x, y]) => document.elementFromPoint(x, y)?.closest('[role="toolbar"]'));
    return {
      chip: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
      hit,
      paper: { left: pr.left, top: pr.top, right: pr.right, bottom: pr.bottom },
      inPaper: !paper || (r.left >= pr.left - 0.5 && r.right <= pr.right + 0.5 && r.top >= pr.top - 0.5 && r.bottom <= pr.bottom + 0.5),
      inWindow: r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight,
      coveredChip: lines.filter((l) => overlaps(l, r)).map((l) => l.text),
      coveredHit: lines.filter((l) => overlaps(l, hit)).map((l) => l.text),
      onTop: Boolean(under && chip.contains(under)),
      barCorners: underBar.length,
      hiddenCorners: corners.filter((c) => !underBar.includes(c)).map(([x, y]) => `${Math.round(x)},${Math.round(y)} → ${document.elementFromPoint(x, y)?.tagName.toLowerCase() ?? 'nothing'}`),
      pastPageEdge: Boolean(paper) && r.right > pr.right + 0.5,
      // The page column: the chip must not make it scroll sideways (the sheet fits it here).
      sideways: (() => {
        let col = sheet?.parentElement;
        while (col && col !== document.body && getComputedStyle(col).overflowX === 'visible') col = col.parentElement;
        if (!col || col === document.body) return '';
        const stack = sheet.parentElement.getBoundingClientRect();
        const cr = col.getBoundingClientRect();
        const fits = stack.right <= cr.left + col.clientLeft + col.clientWidth + 0.5;
        return fits && col.scrollWidth > col.clientWidth + 1 ? `scrollWidth ${col.scrollWidth} > clientWidth ${col.clientWidth}` : '';
      })(),
      fit: chip.style.getPropertyValue('--chip-fit') || '1',
      underName: under ? `${under.tagName.toLowerCase()}.${String(under.className).slice(0, 40)}` : 'nothing',
    };
  }, id);

/** The chip starts right of the box (no overlap) and level with its top. */
const outside = (page, id, n) =>
  page.evaluate(([qid, c]) => {
    const box = document.querySelector(`#print-root [data-question-id="${qid}"]`)?.getBoundingClientRect();
    if (!box) return false;
    return c.left >= box.right - 0.5 && Math.abs(c.top - box.top) <= 1;
  }, [id, n.chip]);

async function run(name, narrowMargins) {
  const device = DEVICES[name];
  const L = `[${name}${narrowMargins ? ' narrow margins' : ''}]`;
  const tag = `${name}${narrowMargins ? '-narrow' : ''}`;
  const { context, page, errors, leaks } = await open(device, narrowMargins);
  const shot = (step) => page.screenshot({ path: join(OUT, `${tag}-${step}.png`) });
  const shotAround = async (step, id) => {
    const box = await page.locator(`#print-root [data-question-id="${id}"]`).first().boundingBox();
    if (!box) return shot(step);
    const vp = device.viewport;
    const x = Math.max(0, box.x - 60);
    const y = Math.max(0, box.y - 50);
    await page.screenshot({ path: join(OUT, `${tag}-${step}.png`), clip: { x, y, width: Math.min(vp.width - x, box.width + 160), height: Math.min(vp.height - y, Math.min(box.height, 220) + 80) } });
  };

  const steps = [
    { step: '1-mc-selected', id: 'mq', target: '[data-question-id="mq"]', at: 'number' },
    { step: '2-mc-stem-editing', id: 'mq', target: '[data-question-id="mq"]', at: 'stem' },
    { step: '3-lq-stem-editing', id: 'lq', target: '[data-question-id="lq"]', at: 'stem' },
    { step: '4-lq-part-editing', id: 'lq', target: '[data-question-id="lq"]', at: 'part' },
    { step: '5-top-of-page', id: 'tq', target: '[data-question-id="tq"]', at: 'stem' },
  ];
  for (const { step, id, target, at } of steps) {
    const box = page.locator(`#print-root ${target}`).first();
    // In the middle of the view: the zoom pill and the edit hint float over the page's bottom.
    await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300);
    // A click on words: the stem's first line (the words the chip used to cover), or a part's.
    const words = at === 'part' ? box.getByText(/Explain whether the wine|解釋在這個情況下/).first() : at === 'stem' ? box.getByText(/David is a wine|大衛是香港/).first() : box.locator('span.absolute.font-medium').first(); // the question number
    // Where the sheet draws at ~30% (iPad portrait, iPhone) its number is ~3 px, so a teacher
    // selects the question from the Content list instead (the same selection).
    if (at === 'number' && device.listPick) {
      const row = page.locator('aside').getByText(/David is a wine|大衛是香港/).locator('visible=true').first();
      // The iPhone folds the sidebar to a strip (u-tctp): open it first.
      const show = page.getByRole('button', { name: /^(Show sidebar|顯示側欄)$/ }).locator('visible=true').first();
      if (!(await row.isVisible().catch(() => false)) && (await show.count())) await press(show, true);
      await page.waitForTimeout(400);
      if (!(await row.isVisible().catch(() => false))) await press(page.getByRole('button', { name: /^(Content|內容)/ }).locator('visible=true').first(), true).catch(() => {});
      await page.waitForTimeout(400);
      await press(row, true);
      await page.waitForTimeout(600);
      // A floating sidebar (iPhone) covers the page: fold it again to see the question.
      const hide = page.getByRole('button', { name: /^(Hide sidebar|隱藏側欄)$/ }).locator('visible=true').first();
      if (device.mobile && (await hide.count())) await press(hide, true);
      await page.waitForTimeout(400);
      await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await page.waitForTimeout(300);
    }
    const wb = await words.boundingBox();
    if (!wb) {
      check(`${L} ${step}: found the question`, false, 'no box');
      continue;
    }
    const pt = at === 'number' ? { x: wb.x + wb.width / 2, y: wb.y + wb.height / 2 } : { x: wb.x + Math.min(wb.width - 4, wb.width * 0.95), y: wb.y + Math.min(6, wb.height / 2) };
    if (at === 'number' && device.listPick) {
      // selected from the Content list above
    } else if (device.touch) await page.touchscreen.tap(pt.x, pt.y);
    else await page.mouse.click(pt.x, pt.y);
    await page.waitForTimeout(600);
    // The click was on words (the right end of the first line, where the chip used to sit): it
    // must reach them, not the chip.
    const menuOpen = (await page.getByRole('dialog', { name: /AI/ }).count()) > 0;
    if (at !== 'number') check(`${L} ${step}: a click on the first line's last words reaches the text, not the chip`, !menuOpen);
    if (menuOpen) {
      await shot(`${step}-menu-instead`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      if (device.touch) await page.touchscreen.tap(pt.x, pt.y);
      else await page.mouse.click(pt.x, pt.y);
      await page.waitForTimeout(600);
    }
    const m = await measure(page, id);
    check(`${L} ${step}: the chip is shown`, m !== null);
    if (!m) {
      await shot(step);
      continue;
    }
    // Scroll the chip into the window if the step's scroll left it out (top of a page).
    if (!m.inWindow) {
      await page.locator(`#print-root [data-question-ai="${id}"]`).first().scrollIntoViewIfNeeded().catch(() => {});
      await page.waitForTimeout(300);
    }
    const n = (await measure(page, id)) ?? m;
    const hitW = n.hit.right - n.hit.left;
    const hitH = n.hit.bottom - n.hit.top;
    check(`${L} ${step}: the chip covers no text`, n.coveredChip.length === 0, n.coveredChip.join(' | '));
    check(`${L} ${step}: its hit area covers no text`, n.coveredHit.length === 0, n.coveredHit.join(' | '));
    check(`${L} ${step}: whole chip visible (not clipped at the page edge, nothing over it)`, n.hiddenCorners.length === 0, `${n.hiddenCorners.join('; ')}; chip ${Math.round(n.chip.left)}–${Math.round(n.chip.right)} × ${Math.round(n.chip.top)}–${Math.round(n.chip.bottom)}, sheet ${Math.round(n.paper.left)}–${Math.round(n.paper.right)}`);
    check(`${L} ${step}: outside the question's box, at its upper-right corner`, await outside(page, id, n), `chip ${Math.round(n.chip.left)},${Math.round(n.chip.top)}`);
    if (n.barCorners) console.log(`      (${L} ${step}: the text format bar floats over ${n.barCorners} corner(s) of the chip)`);
    check(`${L} ${step}: the page column does not scroll sideways`, !n.sideways, n.sideways);
    if (n.pastPageEdge || n.fit !== '1') console.log(`      (${L} ${step}:${n.pastPageEdge ? ' past the page edge onto the desk;' : ''} fit ${n.fit}, chip ${n.chip.width.toFixed(0)} × ${n.chip.height.toFixed(0)}, hit ${(n.hit.right - n.hit.left).toFixed(0)} × ${(n.hit.bottom - n.hit.top).toFixed(0)})`);
    check(`${L} ${step}: inside the window`, n.inWindow, JSON.stringify(n.chip));
    check(`${L} ${step}: nothing drawn over it`, n.onTop, n.underName);
    if (device.touch) check(`${L} ${step}: hit area ≥ 44 px on screen`, hitW >= 43.5 && hitH >= 43.5, `${hitW.toFixed(1)} × ${hitH.toFixed(1)}`);
    await shotAround(step, id);
    if (step === '1-mc-selected' || step === '4-lq-part-editing' || step === '5-top-of-page') await shot(`${step}-full`);
    if ((await page.getByRole('dialog', { name: /AI/ }).count()) > 0) await page.keyboard.press('Escape');
  }

  // The chip opens the ✦ AI menu for its question.
  const last = page.locator(`#print-root [data-question-ai="tq"]`).first();
  if (await last.count()) await press(last, device.touch);
  await page.waitForTimeout(700);
  const menu = page.getByRole('dialog', { name: /AI/ });
  check(`${L} the chip opens the ✦ AI menu`, (await menu.count()) > 0 && (await menu.first().isVisible()));
  await shot('6-menu');

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing escaped to an AI host`, leaks.length === 0, leaks.join(' '));
  await context.close();
}

try {
  for (const name of ONLY) {
    await run(name, false);
    await run(name, true);
  }
} finally {
  await browser.close();
  stopServers();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
