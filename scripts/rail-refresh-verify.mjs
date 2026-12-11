import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

/**
 * The page rail's thumbnails follow every change, not only the first (k-0845).
 *
 * Before the fix the rail watched `#print-root` for added/removed nodes and text only, so a
 * change that restyles a sheet in place never re-cloned it: Between 2 lines reflowed content
 * and reached the rail, Between 3 lines only rewrote each gap carrier's `margin-top` and left
 * every card at 2. This sets Between 2 → 3 → 4 lines on `question-gap-mix.json` and, after
 * each, counts the gap carriers asking for that gap on the page and in the rail's clones;
 * then it checks the rail stops re-cloning once the page is idle (no feedback loop from
 * watching attributes).
 *
 * Layouts: MacBook 1512, iPad 820 portrait (rail floats: opened with Show page rail), iPhone
 * 393; English and 中文 interface.
 *
 *   node scripts/rail-refresh-verify.mjs [--url=http://localhost:3000] [--out=/tmp/rail-refresh-verify]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const OUT = opt('out', '/tmp/rail-refresh-verify');
const URL_BASE = opt('url', 'http://localhost:3000');
mkdirSync(OUT, { recursive: true });

const fixtureText = readFileSync(new URL('../test-fixtures/manual/question-gap-mix.json', import.meta.url), 'utf8');
const doc = JSON.parse(fixtureText);
const TITLE = 'Question gap mix';
const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const WORDS = {
  en: { setup: /^Setup/, tabPage: /^Page/, defaultOption: /^Default: /, lines: (n) => `${n} lines`, showRail: 'Show page rail' },
  'zh-HK': { setup: /^頁面設定/, tabPage: /^頁面/, defaultOption: /^預設：/, lines: (n) => `${n} 行`, showRail: '顯示頁面列' },
};
const LAYOUTS = [
  { name: 'mac', width: 1512, height: 950, touch: false },
  { name: 'ipad', width: 820, height: 1180, touch: true },
  { name: 'iphone', width: 393, height: 852, touch: true },
];

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const layout of LAYOUTS) {
    for (const ui of ['en', 'zh-HK']) {
      const w = WORDS[ui];
      const tag = `${layout.name}-${ui === 'en' ? 'en' : 'zh'}`;
      console.log(`\n— ${tag} (${layout.width}×${layout.height})`);
      const context = await browser.newContext({
        viewport: { width: layout.width, height: layout.height },
        hasTouch: layout.touch,
        isMobile: layout.name === 'iphone',
        deviceScaleFactor: 2,
      });
      await context.addInitScript(
        ([version, language, indexJson, key, body]) => {
          window.localStorage.setItem('econ-worksheet-last-seen-version', version);
          window.localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: language, paper: 'en' }));
          window.localStorage.setItem('econ-worksheet-index', indexJson);
          window.localStorage.setItem(key, body);
        },
        [APP_VERSION, ui, JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]), `econ-worksheet:${doc.id}`, fixtureText],
      );
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(URL_BASE, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
      await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
      await page.waitForTimeout(2500);

      // Where the rail floats (narrow), open it the way a teacher does. Its strip button is
      // always in the DOM; it is see-through where the rail is a column. (A closed rail is
      // still mounted, see-through, so the counts below hold either way; this is for the shot.)
      const openRail = async () => {
        const show = page.getByRole('button', { name: w.showRail });
        const stripShown = await show
          .evaluate((b) => getComputedStyle(b.parentElement).opacity === '1')
          .catch(() => false);
        if (stripShown) {
          await show.click();
          await page.waitForTimeout(500);
        }
      };
      await openRail();

      const count = (pt) =>
        page.evaluate(
          (value) => ({
            page: [...document.querySelectorAll('#print-root [data-gap-carrier]')].filter((e) => e.style.marginTop === value).length,
            rail: [...document.querySelectorAll('button[draggable="true"] [data-gap-carrier]')].filter((e) => e.style.marginTop === value).length,
          }),
          pt,
        );

      const openSetup = async () => {
        await page.getByRole('button', { name: w.setup }).first().click();
        const dialog = page.getByRole('dialog');
        await dialog.waitFor();
        await dialog.getByRole('tab', { name: w.tabPage }).click();
        return dialog;
      };
      const dialog = await openSetup();
      const between = dialog.locator('select').filter({ has: page.locator('option', { hasText: w.defaultOption }) }).first();
      for (const n of [2, 3, 4]) {
        await between.selectOption({ label: w.lines(n) });
        await page.waitForTimeout(1200);
        const c = await count(`${12 * n}pt`);
        check(`[${tag}] Between ${n} lines: the rail carries the page's ${c.page} gaps`, c.page > 0 && c.rail === c.page, JSON.stringify(c));
      }
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      await page.waitForTimeout(800);
      const after = await count('48pt');
      check(`[${tag}] … and still after the dialog closes`, after.page > 0 && after.rail === after.page, JSON.stringify(after));
      // Escape closed the floating rail along with the dialog; open it again for the shot.
      await openRail();
      await page.screenshot({ path: `${OUT}/${tag}.png` });

      // Idle: the rail must stop re-cloning (watching attributes must not feed itself). The
      // preview finishes one late measurement a few seconds after the dialog closes (an
      // inline-block's width set 0 → its fitted size, once); the rail re-clones for that,
      // as it should, so the quiet window starts after it. A loop would re-clone every
      // ~200 ms, about 15 times in the window.
      await page.waitForTimeout(5000);
      const reclones = await page.evaluate(
        () =>
          new Promise((resolve) => {
            let n = 0;
            const rail = document.querySelector('button[draggable="true"]')?.closest('[class]')?.parentElement ?? document.body;
            const o = new MutationObserver((records) => {
              n += records.filter((r) => r.type === 'childList' && [...r.addedNodes].some((x) => x.classList?.contains('paper'))).length;
            });
            o.observe(rail, { subtree: true, childList: true });
            setTimeout(() => {
              o.disconnect();
              resolve(n);
            }, 3000);
          }),
      );
      check(`[${tag}] the rail is still once the page is idle (3 s)`, reclones === 0, `${reclones} re-clones`);
      check(`[${tag}] no page errors`, errors.length === 0, errors.join(' | '));
      await context.close();
    }
  }
} finally {
  await browser.close();
}
console.log(`\n${failures === 0 ? 'all passed' : `${failures} failed`} · shots in ${OUT}`);
process.exit(failures === 0 ? 0 : 1);
