import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

/**
 * Shots and measured gaps for the long-question gap (k-0835), on Mac, iPad and iPhone sizes.
 *
 *   node scripts/lq-gap-verify.mjs --url=http://localhost:3135 [--out=/tmp/lq-gap] [--tag=after]
 *
 * Opens each `test-fixtures/manual/lq-gap-*.json` paper, screenshots the first sheet's question
 * run, and writes `<out>/<tag>-gaps.json`: per paper, the top margin each question's gap carrier
 * asks for (12pt = one blank line). Compare a `before` run against an `after` run.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/tmp/lq-gap');
const URL_BASE = opt('url', 'http://localhost:3000');
const TAG = opt('tag', 'after');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const PAPERS = ['lq-gap-answer-lines', 'lq-gap-mixed', 'lq-gap-paper1'];
const DEVICES = [
  { tag: 'mac', viewport: { width: 1512, height: 950 }, touch: false },
  { tag: 'ipad', viewport: { width: 1024, height: 1366 }, touch: true },
  { tag: 'iphone', viewport: { width: 393, height: 852 }, touch: true, mobile: true },
];

const browser = await chromium.launch({ channel: 'chrome' });
const report = {};
for (const paper of PAPERS) {
  const text = readFileSync(new URL(`../test-fixtures/manual/${paper}.json`, import.meta.url), 'utf8');
  const doc = JSON.parse(text);
  for (const device of DEVICES) {
    const context = await browser.newContext({
      viewport: device.viewport,
      deviceScaleFactor: 2,
      hasTouch: device.touch,
      isMobile: Boolean(device.mobile),
    });
    await context.addInitScript(
      ([version, indexJson, key, body]) => {
        window.localStorage.setItem('econ-worksheet-last-seen-version', version);
        window.localStorage.setItem('econ-worksheet-index', indexJson);
        window.localStorage.setItem(key, body);
      },
      [APP_VERSION, JSON.stringify([{ id: doc.id, title: doc.name, updatedAt: doc.updatedAt }]), `econ-worksheet:${doc.id}`, text],
    );
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log(`PAGE ERR (${paper}/${device.tag}):`, e.message));
    await page.goto(URL_BASE, { waitUntil: 'networkidle', timeout: 180_000 });
    await page.getByRole('button', { name: new RegExp(doc.name) }).first().click();
    await page.waitForSelector('#print-root .paper', { timeout: 30_000 });
    await page.waitForTimeout(2500);

    if (device.tag === 'mac') {
      report[paper] = await page.evaluate((ids) => {
        const out = [];
        for (const id of ids) {
          const el = document.querySelector(`#print-root [data-flow-id="${id}"]`);
          const carrier = el?.querySelector('[data-gap-carrier]');
          out.push(carrier ? carrier.style.marginTop || '0' : 'none');
        }
        return out;
      }, doc.questions.map((q) => q.id));
    }

    // The run worth seeing: the first long question on the mixed paper, else question 1.
    const pick = doc.questions[paper === 'lq-gap-mixed' ? 6 : 0].id;
    const target = page.locator(`#print-root [data-flow-id="${pick}"]`).first();
    await target.scrollIntoViewIfNeeded();
    await page.evaluate((id) => {
      document.querySelector(`#print-root [data-flow-id="${id}"]`)?.scrollIntoView({ block: 'start' });
    }, pick);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${OUT}/${TAG}-${paper}-${device.tag}.png` });

    // Setup → Page on the mixed paper: the MC and long-question numbers side by side.
    if (paper === 'lq-gap-mixed') {
      const setup = page.getByRole('button', { name: /^(Setup|設定)/ }).first();
      if (!(await setup.isVisible().catch(() => false))) await page.getByRole('button', { name: /Show sidebar|顯示側欄/ }).first().click().catch(() => {});
      await page.getByRole('button', { name: /^(Setup|設定)/ }).first().click();
      const dialog = page.getByRole('dialog');
      await dialog.waitFor();
      await dialog.getByRole('tab', { name: /^Page/ }).click();
      const field = dialog.getByText('Between long questions').first();
      await field.scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${OUT}/${TAG}-setup-${device.tag}.png` });
    }
    await context.close();
  }
}
await browser.close();
writeFileSync(`${OUT}/${TAG}-gaps.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
