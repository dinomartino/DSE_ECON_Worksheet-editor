import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { startMockServer } from './ai-mock-server.mjs';
import { check, configure, expect, newPage, results, startBankServer } from './studio-verify-kit.mjs';

/**
 * The Question studio's Twin set 變式題 tab in a browser (k-0983, `docs/design/past-paper-twins.md`):
 * the Chat | Twin set switch, picking several past-paper questions at once, the set's order,
 * Set up stopping on the concept cards (u-khma), Write, the original beside its twin, Accept
 * all checked, Build worksheet into a new worksheet, and the 中文 interface, at the three desktop
 * sizes. Nothing real is reached: the AI is `ai-mock-server.mjs`, the bank an invented export.
 *
 *   npm run dev -- -p 3983
 *   node scripts/twin-set-verify.mjs [--url=http://localhost:3983] [--out=/tmp/twin-set] [--mock-port=8831] [--bank-port=8832]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3983');
const OUT = opt('out', '/tmp/twin-set');
const MOCK_PORT = Number(opt('mock-port', '8831'));
const BANK_PORT = Number(opt('bank-port', '8832'));
configure({ mock: `http://localhost:${MOCK_PORT}`, bank: `http://localhost:${BANK_PORT}/` });
mkdirSync(OUT, { recursive: true });

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 1024, height: 700 },
];

async function openTwins(page, en) {
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: en ? /Question studio 擬題工作室/ : /擬題工作室/ }).first().click();
  await page.locator('[data-studio-screen]').waitFor();
  await page.locator('[data-studio-tab="twins"]').click();
  await page.locator('[data-twin-set]').waitFor();
  expect((await page.locator('[data-studio-tab="twins"]').getAttribute('aria-selected')) === 'true', 'the Twin set tab is not selected');
  expect((await page.locator('[data-new-chat]').count()) === 0, 'New chat shows on the Twin set tab');
  expect(en ? (await page.getByText('Pick the questions you went through in class').count()) > 0 : (await page.getByText('選出你在課堂講解過的題目').count()) > 0, 'the pick step does not say what to do');
}

async function pickThree(page, en) {
  await page.locator('[data-twin-add]').click();
  const picker = page.locator('[data-reference-picker]');
  for (const tag of ['DSE2099/P1/Q12', 'DSE2099/P1/Q2', 'CE2099/P2/Q3']) {
    const card = picker.locator('[data-reference-card]', { hasText: tag }).first();
    await card.waitFor({ timeout: 30_000 });
    await card.click();
    expect((await card.getAttribute('aria-pressed')) === 'true', `${tag} is not marked as in the set`);
  }
  await picker.locator('[data-picker-in-set="3"]').waitFor();
  return async (name) => {
    await page.screenshot({ path: `${OUT}/${name}.png` });
    await picker.locator('[data-picker-done]').click();
    await picker.waitFor({ state: 'detached' });
    expect((await page.locator('[data-twin-row]').count()) === 3, 'the set does not hold three questions');
    void en;
  };
}

const bankServer = await startBankServer(BANK_PORT);
const mockServer = await startMockServer(MOCK_PORT);
const browser = await chromium.launch({ channel: 'chrome' });

try {
  for (const [i, viewport] of SIZES.entries()) {
    for (const ui of ['en', 'zh-HK']) {
      const en = ui === 'en';
      const tag = `${viewport.width}-${en ? 'en' : 'zh'}`;
      // The full run at the first size in English; every other size and language sees each step.
      const full = i === 0 && en;
      const { context, page, leaks, errors, state } = await newPage(browser, { ui, viewport, slow: full ? 600 : 0 });
      const twinStems = [];
      // Chrome's save picker would take the .docx out of Playwright's reach: a plain download instead.
      await context.addInitScript(() => {
        delete window.showSaveFilePicker;
      });
      try {
        await check(`${tag}: the Twin set tab opens on Pick, with no chat controls`, async () => {
          await openTwins(page, en);
          await page.screenshot({ path: `${OUT}/${tag}-1-pick-empty.png` });
        });

        await check(`${tag}: the picker picks many; the set keeps the teacher's order`, async () => {
          const done = await pickThree(page, en);
          await done(`${tag}-2-picker-many`);
          // Q3 up one: the order the worksheet will keep.
          await page.locator('[data-twin-row]').nth(2).locator('button').first().click();
          const order = await page.locator('[data-twin-row]').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-twin-row')));
          expect(order[1] === 'CE2099/P2/Q3', `the order is ${order.join(', ')}`);
          await page.screenshot({ path: `${OUT}/${tag}-3-pick-set.png` });
        });

        await check(`${tag}: Next reads the concept cards and stops at Set up (u-khma)`, async () => {
          await page.locator('[data-twin-next]').click();
          await page.locator('[data-twin-card][data-card-state="read"]').nth(2).waitFor({ timeout: 20_000 });
          expect((await page.locator('[data-twin-set]').getAttribute('data-step')) === 'setup', 'it did not stop at Set up');
          expect((await page.locator('[data-twin-key-point="C.ped"]').count()) === 3, 'a card has no key point');
          const concept = await page.locator('[data-twin-concept]').first().inputValue();
          expect(/percentage|百分比/.test(concept), `the concept is "${concept}"`);
          expect(!(await page.locator('[data-twin-option="writeAtOnce"]').isChecked()), 'Write straight away is on by default');
          expect((await page.locator('[data-twin-write]').textContent()).includes('3'), 'Write does not say three twins');
          await page.screenshot({ path: `${OUT}/${tag}-4-setup.png` });
        });

        await check(`${tag}: Write writes a twin of each; the original stays beside its twin`, async () => {
          await page.locator('[data-twin-note]').first().fill('We worked through the midpoint formula in class.');
          await page.locator('[data-twin-write]').click();
          await page.locator('[data-twin-set][data-step="review"]').waitFor();
          if (full) await page.screenshot({ path: `${OUT}/${tag}-5-writing.png` });
          await page.locator('[data-twin-item][data-standing="checked"], [data-twin-item][data-standing="look"], [data-twin-item][data-standing="failed"]').nth(2).waitFor({ timeout: 60_000 });
          const standings = await page.locator('[data-twin-item]').evaluateAll((items) => items.map((x) => x.getAttribute('data-standing')));
          expect(standings.every((s) => s === 'checked' || s === 'look'), `standings: ${standings.join(', ')}`);
          await page.locator('[data-twin-pane] [data-reference-sheet]').waitFor();
          await page.locator('[data-twin-draft] [data-check-row]').first().waitFor().catch(() => {});
          expect((await page.locator('[data-twin-draft]').count()) === 1, 'no twin beside the original');
          await page.screenshot({ path: `${OUT}/${tag}-6-review.png` });
        });

        await check(`${tag}: Accept all checked, then Build worksheet: a new worksheet with the twins, AI-made`, async () => {
          state.slow = 0;
          await page.locator('[data-twin-accept-checked]').click();
          // Anything left to look at is accepted by hand.
          const look = page.locator('[data-twin-item][data-standing="look"]');
          while ((await look.count()) > 0) {
            await look.first().click();
            await page.locator('[data-twin-accept]').click();
          }
          await page.locator('[data-twin-item][data-standing="accepted"]').nth(2).waitFor();
          // Each twin's stem (its longest line, first five words), to find in the .docx.
          for (const item of await page.locator('[data-twin-item]').all()) {
            await item.click();
            const lines = (await page.locator('[data-twin-draft] [data-twin-sheet]').innerText()).split('\n').map((l) => l.trim());
            const longest = lines.reduce((a, b) => (b.length > a.length ? b : a), '');
            twinStems.push(longest.split(/\s+/).slice(0, 5).join(' '));
          }
          await page.screenshot({ path: `${OUT}/${tag}-7-accepted.png` });
          await page.locator('[data-twin-build]').click();
          await page.locator('[data-testid="ai-made-chip"]').first().waitFor({ timeout: 20_000 });
          await page.waitForTimeout(400);
          await page.screenshot({ path: `${OUT}/${tag}-8-built.png` });
          const title = await page.title();
          const name = 'Twin set'; // the paper is English: printed words follow the paper, not the interface
          expect(title.includes(name) || (await page.getByText(name).count()) > 0, `the worksheet is not named "${name}"`);
        });

        if (full) {
          await check(`${tag}: the built worksheet exports to .docx with the twins and none of the originals' labels`, async () => {
            await page.locator('[data-testid="toast"], [role="status"]').first().waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
            await page.getByRole('button', { name: /Export…/ }).first().click();
            await page.waitForTimeout(700);
            const dialog = page.getByRole('dialog');
            const download = page.waitForEvent('download');
            await dialog.getByRole('button', { name: /^Export \.docx/ }).last().click();
            const dl = await download;
            const file = join(OUT, `${tag}-twins.docx`);
            await dl.saveAs(file);
            await page.keyboard.press('Escape').catch(() => {});
            const xml = spawnSync('unzip', ['-p', file, 'word/document.xml'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout ?? '';
            const text = xml.replace(/<[^>]+>/g, '');
            expect(text.length > 200, 'the .docx has no text');
            for (const label of ['2099', 'DSE', 'CE2099']) expect(!text.includes(label), `the .docx holds "${label}"`);
            for (const stem of twinStems) expect(text.includes(stem), `the .docx is missing the twin "${stem}…"`);
            return `${twinStems.length} twins found in ${text.length} characters`;
          });
        }

        await check(`${tag}: nothing reached a real AI provider; no page errors`, async () => {
          expect(leaks.length === 0, `reached ${leaks.join(', ')}`);
          expect(errors.length === 0, errors.join(' | '));
        });
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
  bankServer.close();
  mockServer.close();
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed; screenshots in ${OUT}`);
process.exit(failed ? 1 : 0);
