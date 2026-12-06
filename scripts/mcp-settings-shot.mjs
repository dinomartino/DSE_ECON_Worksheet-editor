/**
 * Screenshot of Settings → Your AI app (k-0759) as the desktop app shows it. The section is
 * desktop-only, so this fakes the Tauri bridge in the page: `mcp_start` answers with a Mac
 * path and one connected client; every other command fails, as with no library folder.
 *
 *   node scripts/mcp-settings-shot.mjs <out.png> [--zh] [--off] [--port=3000]
 */
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const OUT = args.find((a) => !a.startsWith('--')) ?? 'mcp-settings.png';
const zh = args.includes('--zh');
const off = args.includes('--off');
const port = args.find((a) => a.startsWith('--port='))?.slice(7) ?? '3000';

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
await page.addInitScript(
  ({ zh, off }) => {
    if (zh) localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'zh-HK', paper: 'en' }));
    localStorage.setItem('econgen.settings.mcp', JSON.stringify({ v: 1, enabled: !off }));
    let next = 1;
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => next++,
      unregisterCallback: () => {},
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
      invoke: async (cmd) => {
        if (cmd === 'mcp_start')
          return { binary: '/Applications/Econ Studio.app/Contents/MacOS/econ-worksheet', clients: [{ conn: 1, name: 'claude-ai', version: '1' }] };
        if (cmd === 'mcp_stop' || cmd === 'mcp_reply') return null;
        if (cmd === 'plugin:event|listen') return next++;
        if (cmd === 'plugin:event|unlisten') return null;
        throw new Error(`not in this shot: ${cmd}`);
      },
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  },
  { zh, off },
);
await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
await page.keyboard.press('Control+Comma');
await page.getByRole('dialog').waitFor();
await page.getByRole('dialog').getByText(zh ? '你的 AI 應用程式' : 'Your AI app', { exact: true }).first().click();
await page.waitForTimeout(800);
await page.screenshot({ path: OUT });
await browser.close();
console.log(OUT);
