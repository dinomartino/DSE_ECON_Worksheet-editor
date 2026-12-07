import { chromium } from 'playwright-core';

/**
 * The editor's top bar and the start screen with a long worksheet name, at the three
 * devices' widths, in both interface languages (k-0762). The name is typed through the
 * New worksheet dialog, so what is captured is what a teacher reaches.
 *
 *   node scripts/topbar-name-verify.mjs <outDir> [--port=3000] [--name="…"] [--only=mac-en]
 *
 * Writes `<device>-<lang>-bar.png` (the bar, cropped) and `<device>-<lang>-home.png`
 * (the start screen's list), and prints the name button's shown text width against its
 * full width so a cut is visible in the log too.
 */
const args = process.argv.slice(2);
const OUT = args.find((a) => !a.startsWith('--')) ?? '/tmp/topbar-name';
const port = args.find((a) => a.startsWith('--port='))?.slice(7) ?? '3000';
const NAME =
  args.find((a) => a.startsWith('--name='))?.slice(7) ??
  'DBS (Diocesan Boys’ School) S6 Economics 2024 Mock Paper 1';
const SHORT = 'Unit 3 Demand';
const only = args.find((a) => a.startsWith('--only='))?.slice(7);

const DEVICES = [
  { id: 'mac', viewport: { width: 1440, height: 900 }, scale: 2, touch: false },
  { id: 'mac1280', viewport: { width: 1280, height: 800 }, scale: 2, touch: false },
  { id: 'ipad', viewport: { width: 1180, height: 820 }, scale: 2, touch: true },
  { id: 'ipadsplit', viewport: { width: 678, height: 820 }, scale: 2, touch: true },
  { id: 'iphone', viewport: { width: 393, height: 852 }, scale: 3, touch: true },
];
const LANGS = {
  en: { newWorksheet: 'New worksheet', classroom: /^Classroom worksheet/, name: 'Name', create: /Create worksheet/, dismissHint: 'Dismiss hint' },
  zh: { newWorksheet: '新增工作紙', classroom: /^課堂工作紙/, name: '名稱', create: /建立工作紙/, dismissHint: '關閉提示' },
};

const browser = await chromium.launch({ channel: 'chrome' });
for (const device of DEVICES) {
  for (const [lang, W] of Object.entries(LANGS)) {
    const tag = `${device.id}-${lang}`;
    if (only && only !== tag) continue;
    const page = await browser.newPage({
      viewport: device.viewport,
      deviceScaleFactor: device.scale,
      hasTouch: device.touch,
      isMobile: device.id === 'iphone',
    });
    page.on('pageerror', (e) => console.log(tag, 'PAGE ERR:', e.message));
    if (lang === 'zh') {
      await page.addInitScript(() => {
        window.localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'zh-HK', paper: 'en' }));
      });
    }
    await page.goto(`http://localhost:${port}`, { waitUntil: 'networkidle' });
    const create = async (name) => {
      const dialog = page.getByRole('dialog');
      await page.getByRole('button', { name: W.newWorksheet, exact: true }).first().click();
      await dialog.getByRole('radio', { name: W.classroom }).click();
      await dialog.getByLabel(W.name, { exact: true }).fill(name);
      await page.getByRole('button', { name: W.create }).click();
      await page.locator('#print-root .paper').first().waitFor({ timeout: 20_000 });
      const hint = page.getByRole('button', { name: W.dismissHint });
      if (await hint.count()) await hint.click();
      await page.waitForTimeout(800);
    };
    // A short one first, so the list has a neighbour; then the long one stays open.
    for (const name of [SHORT, NAME.replace('Paper 1', 'Paper 2'), NAME]) {
        await create(name);
      if (name !== NAME) {
        await page.getByRole('button', { name: lang === 'zh' ? 'Econ Studio 主頁' : 'Econ Studio home' }).click();
        await page.waitForTimeout(600);
      }
    }
    const nameButton = page.locator('[data-document-name]').first();
    const fallback = page.locator('nav[aria-label] button').nth(1);
    const target = (await nameButton.count()) ? nameButton : fallback;
    const info = await target.evaluate((el) => ({
      shown: el.clientWidth,
      full: el.scrollWidth,
      text: el.innerText,
      title: el.getAttribute('title'),
    }));
    console.log(tag, JSON.stringify(info));
    const bar = page.locator('.zone-dark').first();
    await bar.screenshot({ path: `${OUT}/${tag}-bar.png` });
    // A click or tap on the name: the whole name, wrapped, ready to rename.
    await target.click();
    const field = page.locator('textarea[aria-label], input[aria-label]').first();
    if (await field.count()) {
      await page.waitForTimeout(300);
      const box = await bar.boundingBox();
      await page.screenshot({
        path: `${OUT}/${tag}-rename.png`,
        clip: { x: 0, y: 0, width: device.viewport.width, height: Math.min(device.viewport.height, (box?.height ?? 60) + 120) },
      });
      await page.keyboard.press('Escape');
    }
    await page.getByRole('button', { name: lang === 'zh' ? 'Econ Studio 主頁' : 'Econ Studio home' }).click();
    await page.waitForTimeout(1200);
    // The list scrolls in its own pane on a phone: bring the saved names into view.
    const toNames = () =>
      page.evaluate(() => {
        const hit = [...document.querySelectorAll('main li, li')].find((li) => li.textContent?.includes('Unit 3'));
        hit?.scrollIntoView({ block: 'end' });
        window.scrollBy(0, 40);
      });
    // A phone's start screen stacks the desk above the list: a tall window shows both.
    if (device.id === 'iphone') await page.setViewportSize({ width: device.viewport.width, height: 1900 });
    await toNames();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/${tag}-home.png` });
    // The list view too: one line per name.
    const list = page.getByRole('radio', { name: lang === 'zh' ? '清單' : 'List' });
    if (await list.count()) {
      await list.first().click();
      await page.waitForTimeout(600);
      await toNames();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${OUT}/${tag}-list.png` });
      await page.getByRole('radio', { name: lang === 'zh' ? '頁面' : 'Pages' }).first().click().catch(() => {});
    }
    await page.close();
  }
}
await browser.close();
