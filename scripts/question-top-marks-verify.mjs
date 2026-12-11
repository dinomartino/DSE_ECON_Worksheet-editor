import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof that a question's top labels cover none of the page's text (k-0847, u-j63x).
 *
 * The "AI-made · not checked" label (`AiMadeChip`) and the "✦ n diagrams to review" mark
 * (`MakeReviewMark`) sat on the question box's top corners (`-top-3`) and reached into its first
 * line. They now sit outside the box, just above its top edge, along the top (the review mark at
 * the left, the label at the right), while the ✦ AI chip stays outside the upper-right corner
 * (k-0838).
 *
 * For each device, on a paper with an MC question, a long question with a stem and parts and a
 * long question that starts a new page, each AI-made and each with diagrams to review, plus the
 * same paper with Narrow (1.27 cm) margins:
 *   - nothing selected, the MC selected, its stem being edited, the LQ stem and a part being
 *     edited, the question at the top of a page;
 *   - each label is outside the box (its bottom at or above the box's top), covers no text on the
 *     sheet (the question above, a header too) nor does the review mark's hit area;
 *   - each is wholly visible (every corner is the label's: not clipped, nothing over it) and in
 *     the window; it does not meet the ✦ AI chip or its hit area, nor the other label;
 *   - the page column does not scroll sideways; on touch the review mark's target is 44 px wide and
 *     44 px tall where the room above allows, else as tall as that room (up to the text above);
 *     the run prints each such known limit;
 *   - a click on the first line's words (and on the number) reaches the text; the review mark
 *     opens its question; a click on the AI-made label selects its question;
 *   - in print (media print) none of them is drawn.
 * Devices: Mac 1440 EN / 中, iPad 1180 (EN) / 820 (中), Split View 678, iPhone 393.
 *
 *   node scripts/question-top-marks-verify.mjs [--out=/home/workspace/Outbox/k-0847/after] [--port=3847] [--only=mac,zh,ipad,ipad820,split,iphone] [--margins=normal,narrow]
 *
 * Nothing leaves the machine: every AI host is blocked and a check fails if a request escaped.
 * The review marks come from proposals seeded in IndexedDB (`econ-make-diagrams`), as a run would
 * leave them; no model is called. Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0847/after');
const PORT = opt('port', '3847');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,ipad,ipad820,split,iphone').split(',');
const MARGINS = opt('margins', 'normal,narrow').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Top marks verify';
const DOC_ID = 'top-marks-verify';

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
        aiMade: true,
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
        aiMade: true,
        blocks: [{ kind: 'paragraph', id: 'lq0', text: t(LONG_EN, LONG_ZH) }],
        parts: [
          { id: 'pa', blocks: [{ kind: 'paragraph', id: 'pa0', text: t('Explain whether the wine is a capital good or a consumer good in this case, giving one reason for your answer.', '解釋在這個情況下紅酒是資本物品還是消費品，並給出一個理由。') }], marks: 2 },
          { id: 'pb', blocks: [{ kind: 'paragraph', id: 'pb0', text: t('With the aid of a diagram, explain the effect on the market value of the wine.', '試以圖解釋對紅酒市值的影響。') }], marks: 4 },
        ],
      },
      {
        id: 'tq',
        type: 'structured',
        aiMade: true,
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

/** Two proposals waiting on each question, as a ✦ Make diagrams run leaves them (keptProposals.ts). */
const KEPT = JSON.stringify({
  v: 1,
  questions: Object.fromEntries(
    ['mq', 'lq', 'tq'].map((id, i) => [
      id,
      {
        questionId: id,
        questionNo: i + 1,
        proposals: [0, 1].map((n) => ({ job: { id: `${id}-job${n}`, kind: 'model' }, state: 'ready', status: 'ok', findings: [] })),
        skips: [],
        stale: [],
        madeAt: Date.now(),
      },
    ]),
  ),
});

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
    ([version, index, key, body, ui, id, kept]) => {
      if (!localStorage.getItem(key)) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'en' }));
        localStorage.setItem('econ-worksheet-index', index);
        localStorage.setItem(key, body);
        const request = indexedDB.open('econ-make-diagrams', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('pictures', { keyPath: 'id' });
        request.onsuccess = () => {
          const db = request.result;
          db.transaction('pictures', 'readwrite').objectStore('pictures').put({ id, dataUrl: kept, savedAt: Date.now() });
        };
      }
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]), `econ-worksheet:${doc.id}`, JSON.stringify(doc), zh ? 'zh-HK' : 'en', DOC_ID, KEPT],
  );
  const leaks = [];
  await context.route((url) => BLOCKED.includes(url.hostname), (route) => {
    leaks.push(route.request().url());
    return route.fulfill({ status: 599, body: 'blocked' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // The seeded proposals are written once the database opens: load the start screen, then the paper.
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await page.reload({ waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  await page.locator('[data-edit-hint] button').first().click({ timeout: 3000 }).catch(() => {});
  return { context, page, errors, leaks };
}

async function press(locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}

/**
 * Where a question's top labels and ✦ AI chip are and what they may cover: each one's box and
 * hit area (grown by its ::before), the question's box, every line of text on the sheet, and
 * whether each corner is the label's own.
 */
const measure = (page, qid) =>
  page.evaluate((id) => {
    const box = document.querySelector(`#print-root [data-question-id="${id}"]`);
    if (!box) return null;
    const sheet = box.closest('[data-page-index]');
    const px = (v) => (v.endsWith('px') ? parseFloat(v) : 0);
    const rectOf = (el) => {
      const r = el.getBoundingClientRect();
      const before = getComputedStyle(el, '::before');
      const zoom = r.width / el.offsetWidth || 1;
      const grown = before.content && before.content !== 'none' && before.position === 'absolute';
      const hit = grown
        ? { left: r.left + px(before.left) * zoom, top: r.top + px(before.top) * zoom, right: r.right - px(before.right) * zoom, bottom: r.bottom - px(before.bottom) * zoom }
        : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      return { el, r: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }, hit };
    };
    const lines = [];
    const walker = document.createTreeWalker(sheet ?? document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim()) continue;
      const el = node.parentElement;
      if (!el || el.closest('[data-print-hide]')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) if (rect.width > 0.5 && rect.height > 0.5) lines.push({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, text: node.textContent.trim().slice(0, 30) });
    }
    const overlaps = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    const b = box.getBoundingClientRect();
    const scope = sheet ?? document;
    const one = (selector) => {
      const el = scope.querySelector(selector);
      if (!el || el.hidden || getComputedStyle(el).display === 'none') return null;
      const m = rectOf(el);
      const r = m.r;
      const corners = [
        [r.left + 2, r.top + 2],
        [r.right - 2, r.top + 2],
        [r.left + 2, r.bottom - 2],
        [r.right - 2, r.bottom - 2],
      ].filter(([x, y]) => {
        const at = document.elementFromPoint(x, y);
        return !(at && el.contains(at));
      });
      const underBar = corners.filter(([x, y]) => document.elementFromPoint(x, y)?.closest('[role="toolbar"]'));
      // How far the hit area stops short of the text above it (or the sheet's top edge).
      const h = m.hit;
      const sheetTop = (box.closest('.paper') ?? sheet)?.getBoundingClientRect().top ?? 0;
      const floor = Math.max(sheetTop, ...lines.filter((l) => l.bottom <= h.top + 0.5 && l.left < h.right && l.right > h.left).map((l) => l.bottom));
      return {
        r,
        hit: m.hit,
        coveredText: lines.filter((l) => overlaps(l, r)).map((l) => l.text),
        coveredHit: lines.filter((l) => overlaps(l, m.hit)).map((l) => l.text),
        hiddenCorners: corners.filter((c) => !underBar.includes(c)).map(([x, y]) => `${Math.round(x)},${Math.round(y)} → ${document.elementFromPoint(x, y)?.tagName.toLowerCase() ?? 'nothing'}`),
        barCorners: underBar.length,
        inWindow: r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight,
        aboveBox: r.bottom <= b.top + 0.5,
        withinWidth: r.left >= b.left - 0.5 && r.right <= b.right + 0.5,
        clickable: getComputedStyle(el).pointerEvents !== 'none',
        shortOfAbove: h.top - floor,
      };
    };
    const made = one(`[data-testid="ai-made-chip"][data-question="${id}"]`) ?? (() => {
      // Old develop: the label had no question id; it is the one inside this box.
      const el = box.querySelector('[data-testid="ai-made-chip"]');
      if (!el) return null;
      el.setAttribute('data-question', id);
      return one(`[data-testid="ai-made-chip"][data-question="${id}"]`);
    })();
    const review = one(`[data-testid="make-review-mark"][data-question="${id}"]`);
    const chip = one(`[data-question-ai="${id}"]:not([hidden])`);
    // The page column: nothing may make it scroll sideways (the sheet fits it here).
    let col = sheet?.parentElement;
    while (col && col !== document.body && getComputedStyle(col).overflowX === 'visible') col = col.parentElement;
    let sideways = '';
    if (col && col !== document.body && sheet) {
      const stack = sheet.parentElement.getBoundingClientRect();
      const cr = col.getBoundingClientRect();
      const fits = stack.right <= cr.left + col.clientLeft + col.clientWidth + 0.5;
      if (fits && col.scrollWidth > col.clientWidth + 1) sideways = `scrollWidth ${col.scrollWidth} > clientWidth ${col.clientWidth}`;
    }
    const strip = (x) => x && { ...x, el: undefined };
    return { box: { left: b.left, top: b.top, right: b.right, bottom: b.bottom }, made: strip(made), review: strip(review), chip: strip(chip), sideways, overlaps: null };
  }, qid);

const meet = (a, b) => Boolean(a && b) && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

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
    const y = Math.max(0, box.y - 70);
    await page.screenshot({ path: join(OUT, `${tag}-${step}.png`), clip: { x, y, width: Math.min(vp.width - x, box.width + 160), height: Math.min(vp.height - y, Math.min(box.height, 200) + 100) } });
  };

  const steps = [
    { step: '1-nothing-selected', id: 'lq', at: 'none' },
    { step: '2-mc-selected', id: 'mq', at: 'number' },
    { step: '3-mc-stem-editing', id: 'mq', at: 'stem' },
    { step: '4-lq-stem-editing', id: 'lq', at: 'stem' },
    { step: '5-lq-part-editing', id: 'lq', at: 'part' },
    { step: '6-top-of-page', id: 'tq', at: 'stem' },
  ];
  for (const { step, id, at } of steps) {
    const box = page.locator(`#print-root [data-question-id="${id}"]`).first();
    await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300);
    const words = at === 'part' ? box.getByText(/Explain whether the wine|解釋在這個情況下/).first() : at === 'stem' ? box.getByText(/David is a wine|大衛是香港/).first() : box.locator('span.absolute.font-medium').first();
    if (at === 'number' && device.listPick) {
      const row = page.locator('aside').getByText(/David is a wine|大衛是香港/).locator('visible=true').first();
      const show = page.getByRole('button', { name: /^(Show sidebar|顯示側欄)$/ }).locator('visible=true').first();
      if (!(await row.isVisible().catch(() => false)) && (await show.count())) await press(show, true);
      await page.waitForTimeout(400);
      if (!(await row.isVisible().catch(() => false))) await press(page.getByRole('button', { name: /^(Content|內容)/ }).locator('visible=true').first(), true).catch(() => {});
      await page.waitForTimeout(400);
      await press(row, true);
      await page.waitForTimeout(600);
      const hide = page.getByRole('button', { name: /^(Hide sidebar|隱藏側欄)$/ }).locator('visible=true').first();
      if (device.mobile && (await hide.count())) await press(hide, true);
      await page.waitForTimeout(400);
      await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await page.waitForTimeout(300);
    } else if (at !== 'none') {
      const wb = await words.boundingBox();
      if (!wb) {
        check(`${L} ${step}: found the question`, false, 'no box');
        continue;
      }
      // The first line's first and last words: where the labels used to sit (left and right).
      const pts = at === 'number' ? [{ x: wb.x + wb.width / 2, y: wb.y + wb.height / 2 }] : [{ x: wb.x + Math.min(wb.width - 4, wb.width * 0.95), y: wb.y + Math.min(3, wb.height / 4) }, { x: wb.x + Math.min(40, wb.width / 3), y: wb.y + Math.min(3, wb.height / 4) }];
      for (const pt of pts.reverse()) {
        if (device.touch) await page.touchscreen.tap(pt.x, pt.y);
        else await page.mouse.click(pt.x, pt.y);
        await page.waitForTimeout(500);
        const dialog = (await page.getByRole('dialog').count()) > 0;
        // A tap on the number has a label just above it: a finger there must not be drawn to it.
        check(at === 'number' ? `${L} ${step}: a click on the question number selects it, not a label` : `${L} ${step}: a click on the first line's top edge (${Math.round(pt.x - wb.x)} px in) reaches the text, not a label`, !dialog);
        if (dialog) {
          await shot(`${step}-dialog-instead`);
          await page.keyboard.press('Escape');
          await page.waitForTimeout(300);
        }
      }
      await page.waitForTimeout(300);
    }
    let m = await measure(page, id);
    if (!m) {
      check(`${L} ${step}: found the question`, false);
      continue;
    }
    // Scroll the labels into the window if the step's scroll left them out (top of a page).
    const all = [m.made, m.review, m.chip].filter(Boolean);
    if (all.some((x) => !x.inWindow)) {
      await page.evaluate(([qid, y]) => {
        const box = document.querySelector(`#print-root [data-question-id="${qid}"]`);
        let col = box.parentElement;
        while (col && getComputedStyle(col).overflowY === 'visible') col = col.parentElement;
        col?.scrollBy(0, y);
      }, [id, Math.min(...all.map((x) => x.r.top)) - 120]);
      await page.waitForTimeout(300);
      m = await measure(page, id);
    }
    const marks = [
      ['the AI-made label', m.made],
      ['the review mark', m.review],
    ];
    for (const [what, x] of marks) {
      check(`${L} ${step}: ${what} is shown`, Boolean(x));
      if (!x) continue;
      check(`${L} ${step}: ${what} covers no text`, x.coveredText.length === 0, x.coveredText.join(' | '));
      if (x.clickable) check(`${L} ${step}: ${what}'s hit area covers no text`, x.coveredHit.length === 0, x.coveredHit.join(' | '));
      check(`${L} ${step}: ${what} is outside the box, above its top edge`, x.aboveBox, `bottom ${x.r.bottom.toFixed(1)} vs box top ${m.box.top.toFixed(1)}`);
      check(`${L} ${step}: ${what} is along the top, within the box's width`, x.withinWidth, `${x.r.left.toFixed(0)}–${x.r.right.toFixed(0)} vs ${m.box.left.toFixed(0)}–${m.box.right.toFixed(0)}`);
      check(`${L} ${step}: ${what} is wholly visible (not clipped, nothing over it)`, x.hiddenCorners.length === 0, x.hiddenCorners.join('; '));
      if (x.barCorners) console.log(`      (${L} ${step}: the text format bar floats over ${x.barCorners} corner(s) of ${what})`);
      check(`${L} ${step}: ${what} is in the window`, x.inWindow, JSON.stringify(x.r));
      if (m.chip) check(`${L} ${step}: ${what} does not meet the ✦ AI chip or its hit area`, !meet(x.r, m.chip.hit) && !meet(x.hit, m.chip.r), `${JSON.stringify(x.r)} chip ${JSON.stringify(m.chip.hit)}`);
    }
    if (m.made && m.review) check(`${L} ${step}: the two labels do not meet`, !meet(m.made.r, m.review.hit), `${JSON.stringify(m.made.r)} / ${JSON.stringify(m.review.hit)}`);
    // On touch: 44 px wide, and 44 px tall where the room above allows; where it does not (one
    // blank line between questions on a zoomed-out page) it takes all of it, up to the text above.
    if (m.review && device.touch) {
      const w = m.review.hit.right - m.review.hit.left;
      const h = m.review.hit.bottom - m.review.hit.top;
      check(`${L} ${step}: the review mark's hit area is ≥ 44 px wide on screen`, w >= 43.5, `${w.toFixed(1)} wide`);
      check(`${L} ${step}: the review mark's hit area is 44 px tall, or reaches the text above`, h >= 43.5 || m.review.shortOfAbove <= 2.5, `${h.toFixed(1)} tall, ${m.review.shortOfAbove.toFixed(1)} px short of the text above`);
      if (h < 43.5) console.log(`      (${L} ${step}: known limit: the review mark's touch target is ${w.toFixed(0)} × ${h.toFixed(1)} px: the free room above the box is that tall)`);
    }
    if (at !== 'none' && at !== 'number') check(`${L} ${step}: the ✦ AI chip is shown`, Boolean(m.chip));
    check(`${L} ${step}: the page column does not scroll sideways`, !m.sideways, m.sideways);
    if (m.review) console.log(`      (${L} ${step}: review ${m.review.r.width.toFixed(0)} × ${m.review.r.height.toFixed(0)}, hit ${(m.review.hit.right - m.review.hit.left).toFixed(0)} × ${(m.review.hit.bottom - m.review.hit.top).toFixed(0)}; label ${m.made ? `${m.made.r.width.toFixed(0)} × ${m.made.r.height.toFixed(0)}` : '—'})`);
    await shotAround(step, id);
    if (step === '2-mc-selected' || step === '5-lq-part-editing' || step === '6-top-of-page') await shot(`${step}-full`);
  }

  // Print: none of them is drawn.
  await page.emulateMedia({ media: 'print' });
  const printed = await page.evaluate(() =>
    // The page's sheets (the paginator's unseen measuring copy draws them too, never shown).
    [...document.querySelectorAll('#print-root [data-testid="ai-made-chip"], #print-root [data-testid="make-review-mark"], #print-root [data-question-ai]')]
      .filter((el) => getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0)
      .map((el) => `${el.getAttribute('data-testid') ?? 'ai-chip'} ${getComputedStyle(el).display} in #print-root: ${Boolean(el.closest('#print-root'))}`),
  );
  check(`${L} nothing of them is drawn in print`, printed.length === 0, printed.join(' | '));
  await page.emulateMedia({ media: 'screen' });

  // A click on the AI-made label selects its question (whose panel holds the Checked button).
  await page.keyboard.press('Escape');
  const made = page.locator('#print-root [data-question-id="lq"] [data-testid="ai-made-chip"]').first();
  await made.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  // By its place on screen, as a finger or a pointer would (old develop let the pointer through it).
  const mb = await made.boundingBox();
  if (mb && device.touch) await page.touchscreen.tap(mb.x + mb.width / 2, mb.y + mb.height / 2);
  else if (mb) await page.mouse.click(mb.x + mb.width / 2, mb.y + mb.height / 2);
  await page.waitForTimeout(500);
  check(`${L} a click on the AI-made label selects its question`, (await page.locator('#print-root [data-question-id="lq"]').first().getAttribute('aria-current')) === 'true');

  // The review mark opens its question's cards.
  const mark = page.locator('#print-root [data-testid="make-review-mark"][data-question="tq"]').first();
  if (await mark.count()) {
    await press(mark, device.touch);
    await page.waitForTimeout(800);
    check(`${L} the review mark opens its question (the mark gives way to its dialog)`, (await page.locator('#print-root [data-testid="make-review-mark"][data-question="tq"]').count()) === 0 && (await page.getByRole('dialog').count()) > 0);
    await shot('7-review-opened');
  } else check(`${L} the review mark opens its question`, false, 'no mark');

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing escaped to an AI host`, leaks.length === 0, leaks.join(' '));
  await context.close();
}

try {
  for (const name of ONLY) for (const m of MARGINS) await run(name, m === 'narrow');
} finally {
  await browser.close();
  stopServers();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
