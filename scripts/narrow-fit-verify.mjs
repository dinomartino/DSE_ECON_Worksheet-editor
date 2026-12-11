import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { startMockServer } from './ai-mock-server.mjs';
import { check, configure, expect, newPage, results, startBankServer } from './studio-verify-kit.mjs';

/**
 * Nothing cut off or overflowing sideways on a narrow screen (k-0833, user u-d57a): on an iPhone
 * (393 px) and in iPad Split View (678 px), in English and 中文, the editor's sidebar (Content,
 * the question's tab, 題庫, ✦ Write, opened from its strip as a teacher does) and the AI Studio
 * screen (its header carries the "AI: own key" chip) are measured. A check fails when any
 * visible element runs past the panel or the window (text shortened with "…" inside its own box
 * is fine; so is a box the teacher can scroll sideways on purpose, which is listed in the detail),
 * or when the page itself scrolls sideways. A Mac (1440) run is the control. The AI is the mock.
 *
 *   npm run dev -- -p 3133
 *   node scripts/narrow-fit-verify.mjs [--url=http://localhost:3133] [--out=/tmp/narrow-fit] [--only=iphone-en,iphone-zh,split-en,split-zh,mac-en]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3133');
const OUT = opt('out', '/tmp/narrow-fit');
const MOCK_PORT = Number(opt('mock-port', '8851'));
const BANK_PORT = Number(opt('bank-port', '8852'));
const BANK = `http://localhost:${BANK_PORT}/`;
mkdirSync(OUT, { recursive: true });
configure({ mock: `http://localhost:${MOCK_PORT}`, bank: BANK });
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const LAYOUTS = {
  'iphone-en': { viewport: { width: 393, height: 852 }, ui: 'en', touch: true },
  'iphone-zh': { viewport: { width: 393, height: 852 }, ui: 'zh-HK', touch: true },
  'split-en': { viewport: { width: 678, height: 1024 }, ui: 'en', touch: true },
  'split-zh': { viewport: { width: 678, height: 1024 }, ui: 'zh-HK', touch: true },
  'mac-en': { viewport: { width: 1440, height: 900 }, ui: 'en', touch: false },
};
const ONLY = opt('only', Object.keys(LAYOUTS).join(',')).split(',');

// ---- a paper with long names and long question text, MC and LQ, in both languages ----

const runs = (text) => (text ? [{ text }] : []);
const bi = (en, zh) => ({ en: runs(en), zh: runs(zh) });
let seq = 0;
const nid = () => `nf-${(seq += 1)}`;
const mcq = (tag, en, zh, options, key) => ({
  id: nid(),
  type: 'mcq',
  blocks: [{ kind: 'paragraph', id: nid(), text: bi(en, zh) }],
  marks: 1,
  options: options.map(([oe, oz]) => ({ id: nid(), text: bi(oe, oz) })),
  answerIndex: key,
  tags: [tag],
});
const LONG_EN = 'In an economy with a binding price ceiling on rental flats set well below the equilibrium rent, which of the following statements about the market for rental flats in the long run is most likely to be correct?';
const LONG_ZH = '在一個經濟體中，政府為出租住宅單位設定一個遠低於均衡租金而具約束力的租金上限。長遠而言，以下哪項有關出租住宅單位市場的描述最可能正確？';
const lq = {
  id: 'nf-lq',
  type: 'structured',
  blocks: [{ kind: 'paragraph', id: 'nf-lq-b', text: bi('The government of Hong Kong imposes a specific tax of $2 per unit on cigarettes produced and sold in the local market.', '香港政府向本地市場生產及出售的香煙每單位徵收 $2 從量稅。') }],
  parts: [
    { id: 'nf-lq-a', marks: 2, blocks: [{ kind: 'paragraph', id: 'nf-lq-ab', text: bi('Explain why the tax is a regressive tax with respect to the income of smokers.', '解釋為何這稅項相對於吸煙者的收入而言是累退稅。') }] },
    { id: 'nf-lq-b2', marks: 4, blocks: [{ kind: 'paragraph', id: 'nf-lq-bb', text: bi('With the aid of a diagram, explain the effect of the tax on the consumer surplus and the producer surplus.', '試以圖解釋這稅項對消費者盈餘及生產者盈餘的影響。') }] },
  ],
};
const QUESTIONS = [
  mcq('E.ceiling', LONG_EN, LONG_ZH, [['There will be a shortage of flats, and landlords will spend less on keeping their flats in good repair.', '單位會出現短缺，業主會減少維修單位的開支。'], ['There will be a surplus of flats.', '單位會出現過剩。'], ['The quantity of flats supplied will rise.', '單位的供應量會上升。'], ['Rents will rise above the equilibrium level.', '租金會升至均衡水平以上。']], 0),
  mcq('C.ped', 'A taxi company raises its fares by 6% and the number of trips falls by 3%. The price elasticity of demand for its trips is', '一間的士公司把車資提高 6%，載客次數減少 3%。其載客服務的需求價格彈性為', [['0.5', '0.5'], ['2', '2'], ['3', '3'], ['9', '9']], 0),
  { id: 'nf-empty', type: 'mcq', blocks: [{ kind: 'paragraph', id: 'nf-empty-b', text: bi('', '') }], marks: 1, options: ['A', 'B', 'C', 'D'].map((l) => ({ id: `nf-empty-${l}`, text: bi('', '') })), answerIndex: 0, tags: [] },
  lq,
];
const NOW = '2026-12-11T00:00:00.000Z';
const NAME = 'S5 Second Term Uniform Test 2026 · Paper 1 · Market intervention and taxation';
const PAPER = {
  schemaVersion: 1,
  id: 'nf-paper',
  name: NAME,
  title: bi(NAME, '中五下學期統一測驗 2026 · 卷一 · 市場干預與稅項'),
  instructions: bi('Answer ALL questions.', '回答全部問題。'),
  fonts: { latin: 'Times New Roman', eastAsia: 'PMingLiU' },
  pageSetup: { paper: 'A4', orientation: 'portrait', margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
  header: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  footer: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  questions: QUESTIONS,
  layout: [],
  flow: QUESTIONS.map((q) => ({ type: 'question', id: q.id })),
  createdAt: NOW,
  updatedAt: NOW,
};
const seed = {
  'econ-worksheet-last-seen-version': VERSION,
  'econ-worksheet-index': JSON.stringify([{ id: PAPER.id, title: PAPER.name, updatedAt: NOW }]),
  [`econ-worksheet:${PAPER.id}`]: JSON.stringify(PAPER),
};

// ---- measuring ----

/**
 * Every visible element under `root` that runs past `root`'s box or the window, sideways.
 * Left out: screen-reader-only text, an element whose nearest clipping box shortens its text
 * with "…" (the box itself is measured), and anything inside a box that scrolls sideways on
 * purpose (`overflow-x: auto|scroll`); such boxes are returned as `scrollers`, the teacher can
 * reach their contents.
 */
const measure = (page, rootSelector) =>
  page.evaluate((sel) => {
    const root = document.querySelector(sel);
    if (!root) return { missing: true };
    const vw = window.innerWidth;
    const box = root.getBoundingClientRect();
    const left = Math.max(0, box.left) - 0.5;
    const right = Math.min(vw, box.right) + 0.5;
    const name = (el) => {
      const own = el.getAttribute('aria-label') || [...el.attributes].find((a) => a.name.startsWith('data-'))?.name || '';
      const text = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 32);
      return `${el.tagName.toLowerCase()}${own ? `[${own}]` : ''}${text ? ` "${text}"` : ''}`;
    };
    const out = [];
    const scrollers = [];
    for (const el of root.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      if (cs.position === 'absolute' && cs.clip !== 'auto' && r.width <= 1.5) continue;
      if (el.closest('.sr-only')) continue;
      let skip = false;
      for (let p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) {
        const ps = getComputedStyle(p);
        if (/auto|scroll/.test(ps.overflowX) && p.scrollWidth > p.clientWidth + 1) {
          if (!scrollers.includes(p)) scrollers.push(p);
          skip = true;
          break;
        }
        if (ps.overflowX !== 'visible') {
          if (ps.textOverflow === 'ellipsis' || cs.textOverflow === 'ellipsis') skip = true;
          break;
        }
      }
      if (skip) continue;
      if (r.right > right || r.left < left) out.push(`${name(el)} ${Math.round(r.left)}–${Math.round(r.right)}`);
    }
    // A box that does not scroll sideways on purpose but was scrolled so (a focused field pulled
    // into view, say) shifts everything in it off the left and leaves the right edge blank.
    const shifted = [];
    for (let el = root; el; el = el.parentElement) if (el.scrollLeft > 0.5 && !/auto|scroll/.test(getComputedStyle(el).overflowX)) shifted.push(`${name(el)} scrolled ${Math.round(el.scrollLeft)} px`);
    for (const el of root.querySelectorAll('*')) if (el.scrollLeft > 0.5 && !/auto|scroll/.test(getComputedStyle(el).overflowX)) shifted.push(`${name(el)} scrolled ${Math.round(el.scrollLeft)} px`);
    const doc = document.scrollingElement;
    return {
      shifted,
      box: `${Math.round(box.left)}–${Math.round(box.right)}`,
      out,
      scrollers: scrollers.map((s) => `${name(s)} ${s.clientWidth}/${s.scrollWidth}`),
      sideways: doc.scrollWidth > vw + 1 ? `page ${doc.scrollWidth} px wide in a ${vw} px window` : '',
    };
  }, rootSelector);

/** Fails with the first few elements that run past, or the page scrolling sideways. */
async function fits(page, rootSelector, what) {
  const m = await measure(page, rootSelector);
  expect(!m.missing, `${what}: ${rootSelector} not on screen`);
  expect(!m.sideways, `${what}: ${m.sideways}`);
  expect(m.shifted.length === 0, `${what}: ${m.shifted.slice(0, 3).join(' · ')}`);
  expect(m.out.length === 0, `${what} (box ${m.box}): ${m.out.length} past the edge: ${m.out.slice(0, 6).join(' · ')}`);
  return m.scrollers.length ? `scrolls sideways on purpose: ${m.scrollers.join(', ')}` : '';
}

const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });
async function press(page, locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}

// ---- the run ----

const PANEL = '[data-side-panel-place] > div:last-child';
const mock = await startMockServer(MOCK_PORT);
const bank = await startBankServer(BANK_PORT);
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const key of ONLY) {
    const layout = LAYOUTS[key];
    const { context, page, errors } = await newPage(browser, { ui: layout.ui, paper: 'both', seed, viewport: layout.viewport, bank: BANK, touch: layout.touch });
    const tap = (locator) => press(page, locator, layout.touch);

    await check(`${key}: the start screen fits`, async () => {
      await page.goto(APP, { waitUntil: 'networkidle' });
      await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
      await page.getByRole('button', { name: /S5 Second Term/ }).first().waitFor();
      await shot(page, `${key}-0-start`);
      return fits(page, 'body', 'start screen');
    });

    await check(`${key}: the editor fits`, async () => {
      await tap(page.getByRole('button', { name: /S5 Second Term/ }).first());
      await page.waitForSelector('#print-root .paper', { timeout: 30_000 });
      await page.waitForTimeout(1200);
      await shot(page, `${key}-1-editor`);
      return fits(page, 'body', 'editor');
    });

    // The sidebar, opened as a teacher does: its strip's Show arrow where it is folded.
    const strip = page.locator('[data-side-panel-place="strip"] > div > button').first();
    if (await strip.isVisible().catch(() => false)) {
      await tap(strip);
      await page.waitForTimeout(400);
    }
    const tab = async (name) => {
      await tap(page.locator(`[data-sidebar-tab="${name}"]`).first());
      await page.waitForTimeout(600);
    };
    await check(`${key}: Content fits`, async () => {
      await tab('content');
      await shot(page, `${key}-2-content`);
      const inside = await fits(page, PANEL, 'Content');
      return [await fits(page, 'body', 'window'), inside].filter(Boolean).join('; ');
    });
    await check(`${key}: a Content row's ⋯ menu fits`, async () => {
      await tap(page.getByRole('button', { name: /^(Actions for question 1|題目 1 的操作)$/ }).first());
      const menu = page.getByRole('menu').first();
      await menu.waitFor();
      await page.waitForTimeout(300);
      await shot(page, `${key}-2b-row-menu`);
      const box = await menu.boundingBox();
      expect(box && box.x >= -0.5 && box.x + box.width <= layout.viewport.width + 0.5, `the menu at ${box ? `${Math.round(box.x)}–${Math.round(box.x + box.width)}` : 'nowhere'}`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      return fits(page, 'body', 'window with the menu');
    });
    await check(`${key}: Content on an EN+中 paper fits`, async () => {
      await tap(page.locator('button', { hasText: /^EN\+中$/ }).first());
      await page.waitForTimeout(900);
      if (await strip.isVisible().catch(() => false)) {
        await tap(strip);
        await page.waitForTimeout(400);
      }
      await tab('content');
      await shot(page, `${key}-2c-content-both`);
      return [await fits(page, PANEL, 'Content (EN+中)'), await fits(page, 'body', 'window (EN+中)')].filter(Boolean).join('; ');
    });
    await check(`${key}: the question's tab fits`, async () => {
      await tap(page.locator('aside').getByText(/In an economy with a binding|在一個經濟體中/).first());
      await page.waitForTimeout(600);
      const edit = page.locator('[data-sidebar-tab="edit"]').first();
      if ((await edit.getAttribute('aria-selected')) !== 'true') await tap(edit);
      await page.waitForTimeout(400);
      await shot(page, `${key}-3-question`);
      return fits(page, PANEL, 'question tab');
    });
    await check(`${key}: typing in the question's tab leaves nothing off the edge`, async () => {
      // Its words are typed on the page; the panel's own field is Marks.
      const field = page.locator(`${PANEL} input:not([type="checkbox"]):not([type="radio"])`).filter({ visible: true }).first();
      await tap(field);
      await page.keyboard.press('End');
      await page.keyboard.type('2');
      await page.waitForTimeout(600);
      await shot(page, `${key}-3b-typing`);
      // Noted, not judged: iOS Safari zooms in on a field under 16 px when it takes focus, which this
      // browser does not do (see the run's report).
      const small = await page.locator(`${PANEL} input, ${PANEL} select, ${PANEL} textarea, #print-root [contenteditable="true"]`).evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().width > 0 && parseFloat(getComputedStyle(el).fontSize) < 16).length);
      return [await fits(page, PANEL, 'question tab while typing'), await fits(page, 'body', 'window while typing'), layout.touch ? `${small} field(s) under 16 px` : ''].filter(Boolean).join('; ');
    });
    await check(`${key}: 題庫 fits`, async () => {
      await tab('bank');
      await page.waitForTimeout(800);
      await shot(page, `${key}-4-bank`);
      return fits(page, PANEL, '題庫');
    });
    await check(`${key}: ✦ Write fits`, async () => {
      await tab('write');
      await page.locator('[data-write-panel]').waitFor();
      await page.waitForTimeout(400);
      await shot(page, `${key}-5-write`);
      return fits(page, PANEL, '✦ Write');
    });
    await check(`${key}: the Marking scheme view's sidebar fits`, async () => {
      await page.keyboard.press('Escape');
      await tap(page.locator('button', { hasText: /^(Marking scheme|評卷參考)$/ }).first());
      await page.waitForTimeout(900);
      if (await strip.isVisible().catch(() => false)) {
        await tap(strip);
        await page.waitForTimeout(400);
      }
      await shot(page, `${key}-5b-scheme`);
      return [await fits(page, PANEL, 'Marking scheme sidebar'), await fits(page, 'body', 'window (Marking scheme)')].filter(Boolean).join('; ');
    });

    /** Every AI chip on screen sits whole in the window (the header's, the message box's). */
    const chipsInView = async () => {
      const boxes = await page.locator('[data-studio-screen] [data-ai-chip]').evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0).map((r) => [Math.round(r.left), Math.round(r.right)]),
      );
      expect(boxes.length > 0, 'no AI chip on screen');
      const out = boxes.filter(([l, r]) => l < 0 || r > layout.viewport.width + 0.5);
      expect(out.length === 0, `AI chip at ${out.map(([l, r]) => `${l}–${r}`).join(', ')} in a ${layout.viewport.width} px window`);
    };
    const narrowStudio = layout.viewport.width < 768;
    await check(`${key}: the AI Studio fits, header and AI chip in view`, async () => {
      await page.goto(APP, { waitUntil: 'networkidle' });
      await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
      await tap(page.locator('button', { hasText: /擬題工作室/ }).first());
      await page.locator('[data-studio-screen]').waitFor();
      await page.waitForTimeout(800);
      await shot(page, `${key}-6-studio`);
      const inside = await fits(page, '[data-studio-screen]', 'AI Studio');
      await chipsInView();
      // One column below 768 px: the chat whole, the paper behind the switch (not a sliver beside it).
      const chat = await page.locator('[data-chat-column]').boundingBox();
      if (narrowStudio) expect(chat && Math.round(chat.width) === layout.viewport.width, `the chat is ${Math.round(chat?.width ?? 0)} px in a ${layout.viewport.width} px window`);
      return inside;
    });
    await check(`${key}: the AI Studio's drafts fit`, async () => {
      await page.locator('[data-chat-input]').fill('One MC on the price elasticity of demand');
      await tap(page.locator('[data-chat-send]'));
      await page.locator('[data-chat-draft]').first().waitFor({ state: 'attached', timeout: 40_000 });
      await page.locator('[data-chat-send]').waitFor({ timeout: 40_000 });
      await page.waitForTimeout(600);
      await shot(page, `${key}-7-studio-chat`);
      const chatSide = await fits(page, '[data-studio-screen]', 'AI Studio chat after a run');
      if (narrowStudio) {
        const drafts = page.locator('[data-studio-pane="drafts"]');
        expect(/\(1\)|（1）/.test(await drafts.innerText()), `the switch reads "${await drafts.innerText()}"`);
        await tap(drafts);
        await page.waitForTimeout(600);
      }
      const card = await page.locator('[data-chat-draft]').first().boundingBox();
      expect(card && card.width >= Math.min(300, layout.viewport.width - 60), `the draft card is ${Math.round(card?.width ?? 0)} px wide`);
      await shot(page, `${key}-8-studio-drafts`);
      return [chatSide, await fits(page, '[data-studio-screen]', 'AI Studio drafts')].filter(Boolean).join('; ');
    });

    await check(`${key}: no page errors`, async () => expect(errors.length === 0, errors.join(' | ')));
    await context.close();
  }
} finally {
  await browser.close();
  bank.close();
  mock.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed; pictures in ${OUT}`);
process.exit(failed.length ? 1 : 0);
