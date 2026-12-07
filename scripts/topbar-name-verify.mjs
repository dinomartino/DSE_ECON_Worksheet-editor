import { chromium } from 'playwright-core';

/**
 * The editor's top bar and the start screen with long worksheet names that share their
 * start, at the three devices' widths, in both interface languages (k-0762, u-08p1). The
 * names are typed through the New worksheet dialog, so what is captured is what a
 * teacher reaches.
 *
 *   node scripts/topbar-name-verify.mjs <outDir> [--port=3000] [--only=mac-en] [--home]
 *
 * Writes per `<device>-<lang>`: `-bar.png` (the bar), `-rename.png` (the name's field
 * open), `-home.png` / `-list.png` (the start screen's grid and list), `-tip.png` (the
 * whole name: mouse hover on the Mac, long-press on touch) and `-menu.png` (the ⋯ menu
 * headed by the name). `--home` skips the bar shots. Prints each card's shown name.
 */
const args = process.argv.slice(2);
const OUT = args.find((a) => !a.startsWith('--')) ?? '/tmp/topbar-name';
const port = args.find((a) => a.startsWith('--port='))?.slice(7) ?? '3000';
const only = args.find((a) => a.startsWith('--only='))?.slice(7);
const homeOnly = args.includes('--home');
// Like the user's: one school, one class, papers that differ near the end (u-08p1).
const NAMES = [
  'Unit 3 Demand',
  'DBS Economics G11 Enhancement Class 2026-27 Term 1 Quiz',
  'DBS Economics G11 Enhancement Class 2026-27 Term 2 Quiz',
];
const OPEN = NAMES[NAMES.length - 1];

const DEVICES = [
  { id: 'mac', viewport: { width: 1440, height: 900 }, scale: 2, touch: false },
  { id: 'mac1280', viewport: { width: 1280, height: 800 }, scale: 2, touch: false },
  { id: 'ipad', viewport: { width: 1180, height: 820 }, scale: 2, touch: true },
  { id: 'ipadsplit', viewport: { width: 678, height: 820 }, scale: 2, touch: true },
  { id: 'iphone', viewport: { width: 393, height: 852 }, scale: 3, touch: true },
];
const LANGS = {
  en: { newWorksheet: 'New worksheet', classroom: /^Classroom worksheet/, name: 'Name', create: /Create worksheet/, dismissHint: 'Dismiss hint', home: 'Econ Studio home', list: 'List', pages: 'Pages', actions: /^Actions for / },
  zh: { newWorksheet: '新增工作紙', classroom: /^課堂工作紙/, name: '名稱', create: /建立工作紙/, dismissHint: '關閉提示', home: 'Econ Studio 主頁', list: '清單', pages: '頁面', actions: /的操作|操作：/ },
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
    const goHome = async () => {
      await page.getByRole('button', { name: W.home }).click();
      await page.waitForTimeout(800);
    };
    for (const name of NAMES) {
      const dialog = page.getByRole('dialog');
      await page.getByRole('button', { name: W.newWorksheet, exact: true }).first().click();
      await dialog.getByRole('radio', { name: W.classroom }).click();
      await dialog.getByLabel(W.name, { exact: true }).fill(name);
      await page.getByRole('button', { name: W.create }).click();
      await page.locator('#print-root .paper').first().waitFor({ timeout: 20_000 });
      const hint = page.getByRole('button', { name: W.dismissHint });
      if (await hint.count()) await hint.click();
      await page.waitForTimeout(600);
      if (name !== OPEN) await goHome();
    }

    if (!homeOnly) {
      const bar = page.locator('.zone-dark').first();
      await bar.screenshot({ path: `${OUT}/${tag}-bar.png` });
      const nameButton = page.locator('[data-document-name]').first();
      if (await nameButton.count()) {
        await nameButton.click();
        await page.waitForTimeout(300);
        const box = await bar.boundingBox();
        await page.screenshot({
          path: `${OUT}/${tag}-rename.png`,
          clip: { x: 0, y: 0, width: device.viewport.width, height: Math.min(device.viewport.height, (box?.height ?? 60) + 120) },
        });
        await page.keyboard.press('Escape');
      }
    }

    await goHome();
    // A phone's start screen stacks the desk above the list: a tall window shows both.
    if (device.id === 'iphone') await page.setViewportSize({ width: device.viewport.width, height: 1900 });
    const toNames = async () => {
      await page.evaluate(() => {
        const hit = [...document.querySelectorAll('li')].find((li) => li.textContent?.includes('Unit 3'));
        hit?.scrollIntoView({ block: 'end' });
        window.scrollBy(0, 40);
      });
      await page.waitForTimeout(500);
    };
    const shown = async () =>
      page.evaluate(() =>
        [...document.querySelectorAll('li')]
          .filter((li) => li.textContent?.includes('DBS'))
          .map((li) => {
            // A shortened name is the aria-hidden text after its sr-only whole name.
            const cut = li.querySelector('.sr-only + [aria-hidden="true"]');
            return (cut?.textContent ?? 'whole: ' + (li.textContent ?? '').slice(0, 60)).trim();
          })
          .slice(0, 2),
      );
    const card = () => page.locator('li', { hasText: 'Term 1' }).first();

    await toNames();
    console.log(tag, 'grid', JSON.stringify(await shown()));
    await page.screenshot({ path: `${OUT}/${tag}-home.png` });

    // The whole name: a resting mouse on the Mac, a long-press on touch.
    const target = card().locator('button').first();
    const box = await target.boundingBox();
    if (box) {
      if (device.touch) {
        const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 3, pointerType: 'touch', isPrimary: true, bubbles: true };
        await target.dispatchEvent('pointerdown', at);
        await page.waitForTimeout(800);
        await page.screenshot({ path: `${OUT}/${tag}-tip.png` });
        console.log(tag, 'tip', JSON.stringify(await page.locator('[data-name-tip]').allTextContents()));
        await target.dispatchEvent('pointerup', at);
        await target.dispatchEvent('click', at);
        await page.waitForTimeout(400);
        const opened = await page.locator('#print-root .paper').count();
        console.log(tag, 'long-press opened the document?', opened > 0);
        if (opened) await goHome();
      } else {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
        await page.waitForTimeout(900);
        await page.screenshot({ path: `${OUT}/${tag}-tip.png` });
        console.log(tag, 'tip', JSON.stringify(await page.locator('[data-name-tip]').allTextContents()));
        await page.mouse.move(1, 1);
      }
    }
    await page.mouse.click(1, 1).catch(() => {});

    // The ⋯ menu, headed by the whole name.
    await toNames();
    const more = card().getByRole('button', { name: W.actions }).first();
    if (await more.count()) {
      await more.click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${OUT}/${tag}-menu.png` });
      console.log(tag, 'menu heading', JSON.stringify(await page.locator('[data-menu-heading]').allTextContents()));
      await page.keyboard.press('Escape');
    }

    const list = page.getByRole('radio', { name: W.list });
    if (await list.count()) {
      await list.first().click();
      await toNames();
      console.log(tag, 'list', JSON.stringify(await shown()));
      await page.screenshot({ path: `${OUT}/${tag}-list.png` });
      await page.getByRole('radio', { name: W.pages }).first().click().catch(() => {});
    }
    await page.close();
  }
}
await browser.close();
