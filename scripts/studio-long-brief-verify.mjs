import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { startMockServer } from './ai-mock-server.mjs';
import { check, configure, expect, newPage, results, startBankServer } from './studio-verify-kit.mjs';

/**
 * A long brief in the studio chat (k-0813, u-5bx3): a 3,000-character brief pasted into the
 * chat box stays whole (no 600 cap), the box grows and then scrolls, the composer stays on
 * screen, Send carries every character to the AI, and the 20,000 limit shows its message in
 * English and 中文. Mac, Mac 中文, iPad (both ways), Split View, iPhone and iPhone with the
 * keyboard up (a short window: what an iPhone shows above its keyboard). Mock AI only.
 *
 *   npm run dev -- -p 3813
 *   node scripts/studio-long-brief-verify.mjs [--url=http://localhost:3813] [--out=/tmp/k0813] [--mock-port=8813] [--bank-port=8814]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3813');
const OUT = opt('out', '/tmp/k0813');
const MOCK_PORT = Number(opt('mock-port', '8813'));
const BANK_PORT = Number(opt('bank-port', '8814'));
const MOCK = `http://localhost:${MOCK_PORT}`;
mkdirSync(OUT, { recursive: true });
configure({ mock: MOCK, bank: `http://localhost:${BANK_PORT}/` });

const UNIT = 'Scenario: the government of Country A sets a price ceiling on rice at $8 per kg. 「政府對白米實施價格上限。」 Write MC on its effects.\n';
const brief = (n) => UNIT.repeat(Math.ceil(n / UNIT.length)).slice(0, n);
const LONG = brief(3000);

/** Every string in a request body, JSON inside strings opened too (a payload is a JSON string in a message). */
function stringsIn(text) {
  const out = [];
  const walk = (x) => {
    if (typeof x === 'string') {
      out.push(x);
      if (/^\s*[[{]/.test(x)) {
        try {
          walk(JSON.parse(x));
        } catch {
          // Plain text.
        }
      }
    } else if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') Object.values(x).forEach(walk);
  };
  walk(text);
  return out;
}

const DEVICES = [
  { name: 'mac', viewport: { width: 1512, height: 950 } },
  { name: 'mac-zh', viewport: { width: 1512, height: 950 }, ui: 'zh-HK' },
  { name: 'ipad-portrait', viewport: { width: 820, height: 1180 } },
  { name: 'ipad-landscape', viewport: { width: 1180, height: 820 } },
  { name: 'split-view', viewport: { width: 507, height: 820 } },
  { name: 'iphone', viewport: { width: 390, height: 844 } },
  { name: 'iphone-keyboard', viewport: { width: 390, height: 470 } },
];

const bankServer = await startBankServer(BANK_PORT);
const mockServer = await startMockServer(MOCK_PORT);
const browser = await chromium.launch({ channel: 'chrome' });

try {
  for (const device of DEVICES) {
    const { context, page, leaks, errors } = await newPage(browser, { viewport: device.viewport, ui: device.ui ?? 'en' });
    const bodies = [];
    page.on('request', (r) => r.url().startsWith(MOCK) && r.method() === 'POST' && bodies.push(r.postData() ?? ''));
    await page.goto(APP, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /擬題工作室/ }).first().click();
    await page.locator('[data-studio-screen]').waitFor();
    const box = page.locator('[data-chat-input]');
    await box.waitFor();
    const empty = (await box.boundingBox()).height;

    await check(`${device.name}: 3,000 characters go in whole; the box grows, then scrolls; the composer stays on screen`, async () => {
      await box.fill(LONG);
      const value = await box.inputValue();
      expect(value.length === 3000, `the box holds ${value.length} characters`);
      const m = await box.evaluate((el) => ({ h: el.clientHeight, full: el.scrollHeight, overflow: getComputedStyle(el).overflowY, font: getComputedStyle(el).fontSize }));
      expect(m.h > empty, `the box did not grow (${empty} → ${m.h})`);
      expect(m.full > m.h && m.overflow === 'auto', `the box does not scroll (h ${m.h}, full ${m.full}, ${m.overflow})`);
      expect(m.h <= Math.min(256, Math.round(device.viewport.height / 3)) + 1, `the box is ${m.h}px tall in a ${device.viewport.height}px window`);
      const send = await page.locator('[data-chat-send]').boundingBox();
      expect(send && send.y + send.height <= device.viewport.height, 'Send is off screen');
      expect((await page.locator('[data-chat-limit]').count()) === 0, 'the limit message shows below the limit');
      if (device.viewport.width < 640) expect(m.font === '16px', `the box's text is ${m.font} on a phone (iOS zooms under 16px)`);
      await page.screenshot({ path: `${OUT}/${device.name}-long.png` });
      return `box ${empty}→${m.h}px of ${m.full}, ${m.font}`;
    });

    if (device.name === 'mac' || device.name === 'mac-zh' || device.name === 'iphone') {
      await check(`${device.name}: at 20,000 characters the box says so and takes no more`, async () => {
        await box.fill(brief(20_000));
        await box.press('End');
        await box.pressSequentially('xyz');
        expect((await box.inputValue()).length === 20_000, 'the box took more than 20,000');
        const words = await page.locator('[data-chat-limit]').innerText();
        expect(device.ui ? words.includes('20,000 字的上限') : words.includes('20,000-character limit'), `the message reads "${words}"`);
        const send = await page.locator('[data-chat-send]').boundingBox();
        expect(send && send.y + send.height <= device.viewport.height, 'Send is off screen');
        await page.screenshot({ path: `${OUT}/${device.name}-limit.png` });
      });
    }

    if (device.name === 'mac') {
      await check('mac: Send carries all 3,000 characters to the AI', async () => {
        await box.fill(LONG);
        await page.locator('[data-chat-send]').click();
        await page.waitForFunction(() => document.querySelector('[data-chat-draft]'), null, { timeout: 60_000 }).catch(() => {});
        const asked = bodies.filter((b) => stringsIn(b).some((t) => t.includes(LONG.trim())));
        expect(asked.length >= 1, `no request to the AI carried the whole brief (${bodies.length} requests)`);
        expect((await box.inputValue()) === '', 'the box kept the text after Send');
        await page.screenshot({ path: `${OUT}/mac-sent.png` });
        return `${asked.length} of ${bodies.length} requests carried it whole`;
      });
    }

    await check(`${device.name}: nothing leaked, no page errors`, async () => {
      expect(leaks.length === 0, `reached ${leaks.join(', ')}`);
      expect(errors.length === 0, errors.join(' | ').slice(0, 300));
    });
    await context.close();
  }
} finally {
  await browser.close();
  bankServer.close();
  mockServer.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
