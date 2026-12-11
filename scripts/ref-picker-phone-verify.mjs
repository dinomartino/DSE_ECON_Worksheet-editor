import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { startMockServer } from './ai-mock-server.mjs';
import { check, configure, expect, newPage, results } from './studio-verify-kit.mjs';
import { seed, startBank } from './ref-scope-fixture.mjs';

/**
 * The ✦ Write panel's reference picker fits every device (k-0771, u-viwi), in a browser.
 * Before it, on an iPhone the dialog's header ran off its right edge and the topic rail took
 * the whole row, so the question cards got no width and none could be seen.
 *
 * Every width (MacBook 1440, iPad 820, iPad Split View 678, iPhone 390), English and 中文,
 * both sides (Past papers, My questions):
 *   - the header, the cards and the footer stay inside the dialog, and the dialog inside the window;
 *   - after a topic is picked, a question card is in view at a readable width (on the iPhone the
 *     cards also scroll; wider windows keep the rail beside them);
 *   - on the iPhone, every control is at least 44 px each way.
 * Pictures `before-*` / `after-*` go to --out; the made-up bank is `ref-scope-fixture.mjs`.
 *
 *   npx next dev -p 3371
 *   node scripts/ref-picker-phone-verify.mjs [--url=http://localhost:3371] [--out=/tmp/ref-phone] [--before]
 *
 * `--before` names the pictures `before-*` (the checks still run: on the old layout the
 * iPhone ones fail).
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3371');
const OUT = opt('out', '/tmp/ref-phone');
const STAGE = args.includes('--before') ? 'before' : 'after';
const MOCK_PORT = Number(opt('mock-port', '8871'));
const BANK_PORT = Number(opt('bank-port', '8872'));
const BANK = `http://localhost:${BANK_PORT}/`;
mkdirSync(OUT, { recursive: true });
configure({ mock: `http://localhost:${MOCK_PORT}`, bank: BANK });

const VIEWS = [
  { key: 'mac', viewport: { width: 1440, height: 900 } },
  { key: 'ipad-1180', viewport: { width: 1180, height: 820 } },
  { key: 'ipad', viewport: { width: 820, height: 1180 } },
  { key: 'ipad-split', viewport: { width: 678, height: 820 } },
  { key: 'iphone', viewport: { width: 393, height: 852 }, phone: true },
];
const TOUCH = 44;

const shot = (page, name) => page.screenshot({ path: `${OUT}/${STAGE}-${name}.png`, animations: 'disabled' });
const picker = (page) => page.locator('[data-reference-picker]');
const dialog = (page) => page.locator('[data-reference-picker] [role="dialog"]');

async function openPicker(page) {
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Test 3 · Paper 1|測驗三 · 卷一/ }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 30_000 });
  await page.waitForTimeout(800);
  const tab = page.locator('[data-sidebar-tab="write"]');
  if (!(await tab.isVisible())) {
    const toggle = page.locator('[data-side-panel-place="strip"] > div > button').first();
    if (await toggle.count()) await toggle.click();
  }
  await tab.click();
  await page.locator('[data-write-panel]').waitFor();
  await page.locator('[data-write-panel] [data-start-pick], [data-write-panel] [data-add-reference]').first().click();
  await picker(page).waitFor();
}

/** Visible elements matching `selector` inside the dialog, with their boxes. */
const boxes = (page, selector) =>
  dialog(page).evaluate((root, sel) => {
    const out = [];
    for (const el of root.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
      out.push({ name: el.getAttribute('aria-label') || el.textContent.trim().slice(0, 30) || el.tagName, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height });
    }
    return out;
  }, selector);

async function insideDialog(page, selector, what) {
  const frame = await dialog(page).boundingBox();
  const vw = page.viewportSize().width;
  expect(frame.x >= 0 && frame.x + frame.width <= vw + 0.5, `dialog ${Math.round(frame.x)}–${Math.round(frame.x + frame.width)} outside a ${vw} px window`);
  const out = (await boxes(page, selector)).filter((b) => b.left < frame.x - 0.5 || b.right > frame.x + frame.width + 0.5);
  expect(out.length === 0, `${what} past the dialog's edge: ${out.map((b) => `${b.name} ${Math.round(b.left)}–${Math.round(b.right)}`).join(', ')} (dialog ${Math.round(frame.x)}–${Math.round(frame.x + frame.width)})`);
}

async function bigEnough(page, selector, what) {
  const small = (await boxes(page, selector)).filter((b) => b.width < TOUCH - 0.5 || b.height < TOUCH - 0.5);
  expect(small.length === 0, `${what} under ${TOUCH} px: ${small.map((b) => `${b.name} ${Math.round(b.width)}×${Math.round(b.height)}`).join(', ')}`);
}

/** A card of `selector` is in view inside its scroller, at least `minWidth` wide. */
async function cardInView(page, selector, scroller, minWidth) {
  const card = page.locator(selector).first();
  const shown = await card.waitFor({ timeout: 15_000 }).then(() => true, () => false);
  expect(shown, `no ${selector} on screen`);
  const c = await card.boundingBox();
  const s = await page.locator(scroller).boundingBox();
  expect(c.width >= minWidth, `card ${Math.round(c.width)} px wide (want ≥ ${minWidth})`);
  expect(c.y < s.y + s.height - 80 && c.y + c.height > s.y, `card at ${Math.round(c.y)}–${Math.round(c.y + c.height)} not in its column ${Math.round(s.y)}–${Math.round(s.y + s.height)}`);
  return c;
}

async function scrolls(page, scroller) {
  const moved = await page.locator(scroller).evaluate((el) => {
    el.scrollTop = 0;
    el.scrollTop = 200;
    const top = el.scrollTop;
    el.scrollTop = 0;
    return { top, overflow: el.scrollHeight - el.clientHeight };
  });
  expect(moved.overflow > 0 && moved.top > 0, `cards do not scroll (overflow ${moved.overflow}, moved ${moved.top})`);
}

const bank = await startBank(BANK_PORT, BANK);
const mock = await startMockServer(MOCK_PORT);
const browser = await chromium.launch({ channel: 'chrome' });

try {
  for (const ui of ['en', 'zh-HK']) {
    for (const view of VIEWS) {
      const tag = `${view.key}-${ui === 'en' ? 'en' : 'zh'}`;
      const { context, page, errors } = await newPage(browser, { ui, seed, viewport: view.viewport, bank: BANK });
      const minCard = view.phone ? Math.min(240, view.viewport.width * 0.6) : 240;

      await check(`${tag}: Past papers fits, a card in view`, async () => {
        await openPicker(page);
        await page.locator('[data-reference-rail] [data-pastpaper-topics]').waitFor();
        await page.waitForTimeout(400);
        await shot(page, `past-${tag}`);
        await insideDialog(page, 'header *', 'header');
        await insideDialog(page, 'footer *', 'footer');
        // Pick a topic of the paper (the phone's rail is one bar: open it first).
        const bar = page.locator('[data-reference-rail] [data-pastpaper-topic-bar]');
        if (await bar.isVisible()) {
          await bar.click();
          await page.waitForTimeout(300);
          await shot(page, `past-${tag}-topics`);
          if (view.phone) await bigEnough(page, '[data-reference-rail] [data-pastpaper-topic], [data-reference-rail] [data-pastpaper-topics] input', 'topic rows');
        }
        await page.locator('[data-reference-rail] [data-pastpaper-topic="quota"]').first().click();
        await page.locator('[data-reference-card]', { hasText: /Quota|配額/ }).first().waitFor({ timeout: 15_000 }).catch(() => {});
        await page.waitForTimeout(400);
        await shot(page, `past-${tag}-picked`);
        const c = await cardInView(page, '[data-reference-card]', '[data-reference-picker] .bg-desk', minCard);
        await insideDialog(page, '[data-reference-card]', 'cards');
        if (view.phone) {
          // Three cards are taller than a phone's column (two columns hold them on wider windows).
          await scrolls(page, '[data-reference-picker] .bg-desk');
          await bigEnough(page, '[data-picker-source], header button, header input, [data-pastpaper-view], [data-pastpaper-topic-bar], footer button, footer label', 'controls');
        } else {
          // Wider windows keep the rail beside the cards.
          const rail = await page.locator('[data-reference-rail]').boundingBox();
          expect(rail.x + rail.width <= c.x + 0.5, 'the rail is not beside the cards');
        }
        return `card ${Math.round(c.width)} px wide at y ${Math.round(c.y)}`;
      });

      await check(`${tag}: By year fits`, async () => {
        await page.locator('[data-reference-rail] [data-pastpaper-view="year"]').click();
        await page.locator('[data-reference-rail] [data-pastpaper-years]').waitFor();
        await page.waitForTimeout(400);
        await shot(page, `past-${tag}-by-year`);
        await insideDialog(page, '[data-reference-rail] *', 'year rail');
        if (view.phone) await bigEnough(page, '[data-reference-rail] [data-pastpaper-years] button', 'year rows');
        await page.locator('[data-reference-rail] [data-pastpaper-view="topic"]').click();
      });

      await check(`${tag}: My questions fits, a question in view`, async () => {
        await page.locator('[data-picker-source="mine"]').click();
        await page.locator('[data-my-rail] [data-pastpaper-topics]').waitFor();
        await page.waitForTimeout(1200);
        await shot(page, `mine-${tag}`);
        await insideDialog(page, 'header *', 'header');
        await insideDialog(page, 'footer *', 'footer');
        const c = await cardInView(page, '[data-my-card]', '[data-my-list]', view.phone ? minCard : 150);
        await insideDialog(page, '[data-my-card]', 'questions');
        await page.locator('[data-my-card]').first().click();
        await page.waitForTimeout(800);
        await shot(page, `mine-${tag}-picked`);
        const preview = await page.locator('[data-my-preview]').boundingBox();
        expect(preview && preview.width >= (view.phone ? minCard : 150) && preview.height >= 120, `preview ${preview ? `${Math.round(preview.width)}×${Math.round(preview.height)}` : 'hidden'}`);
        await insideDialog(page, '[data-my-preview]', 'preview');
        if (view.phone) await bigEnough(page, '[data-picker-source], header button, header input, [data-pastpaper-topic-bar], [data-my-when], footer button', 'controls');
        return `question ${Math.round(c.width)} px wide; preview ${Math.round(preview.width)}×${Math.round(preview.height)}`;
      });

      await check(`${tag}: no page errors`, async () => expect(errors.length === 0, errors.join(' | ')));
      await context.close();
    }
  }
} finally {
  await browser.close();
  bank.close();
  mock.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed; pictures in ${OUT}`);
process.exit(failed.length ? 1 : 0);
