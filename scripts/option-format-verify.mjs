import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
const ROOT = '/home/workspace/DSE_ECON_Worksheet-editor/.claude/worktrees/k0893';
const OUT = '/home/workspace/Outbox/k-0893';
mkdirSync(OUT, { recursive: true });
const corpus = JSON.parse(readFileSync(`${ROOT}/src/test/corpus/v1-mcq.json`, 'utf8'));
const V = JSON.parse(readFileSync(`${ROOT}/package.json`, 'utf8')).version;
let fail = 0;
const check = (n, ok, d = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${n} ${ok ? '' : d}`); if (!ok) fail++; };
const browser = await chromium.launch({ channel: 'chrome', executablePath: '/opt/google/chrome/chrome' });
for (const zh of [false, true]) {
  const label = zh ? 'zh' : 'en';
  const doc = structuredClone(corpus);
  const key = `econ-worksheet:${doc.id}`;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(([v, idx, k, body, ui, paper]) => {
    if (!localStorage.getItem(k)) {
      localStorage.setItem('econ-worksheet-last-seen-version', v);
      localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper }));
      localStorage.setItem('econ-worksheet-index', idx);
      localStorage.setItem(k, body);
    }
  }, [V, JSON.stringify([{ id: doc.id, title: 'MC corpus', updatedAt: doc.updatedAt }]), key, JSON.stringify(doc), zh ? 'zh-HK' : 'en', zh ? 'zh' : 'en']);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto('http://localhost:3893', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /MC corpus|多項選擇題語料/ }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60000 });
  await page.waitForTimeout(1500);
  const word = zh ? '只有(1)' : '(1) only';
  await page.locator('#print-root').getByText(word, { exact: true }).first().click();
  await page.waitForTimeout(700);
  const bold = page.getByRole('button', { name: zh ? '粗體' : 'Bold' });
  check(`${label}: bar has Bold`, (await bold.count()) > 0);
  check(`${label}: bar has size select`, (await page.getByRole('combobox', { name: zh ? /字體大小|大小/ : /Font size|Size/ }).count()) > 0);
  await page.screenshot({ path: `${OUT}/${label}-option-bar.png` });
  await bold.first().click();
  await page.getByRole('combobox', { name: zh ? /字體大小|大小/ : /Font size|Size/ }).first().selectOption('16');
  await page.waitForTimeout(2200);
  const saved = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), key));
  const runs = saved.questions[0].options[0].text[zh ? 'zh' : 'en'];
  check(`${label}: saved bold+16`, runs.every((r) => r.bold === true && r.fontSize === 16), JSON.stringify(runs));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${label}-option-formatted.png` });
  await ctx.close();
}
await browser.close();
process.exit(fail ? 1 : 0);
