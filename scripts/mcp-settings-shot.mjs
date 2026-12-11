/**
 * Screenshot of Settings → Your AI app (k-0759) as the desktop app shows it. The section is
 * desktop-only, so this fakes the Tauri bridge in the page: `mcp_start` answers with a Mac
 * path and one connected client; every other command fails, as with no library folder.
 *
 *   node scripts/mcp-settings-shot.mjs <out.png> [--zh] [--off] [--chip] [--port=3000] [--width=1280] [--height=860] [--bottom]
 *
 * `--chip`: open a new worksheet instead and capture the editor bar with the "Claude connected" chip.
 */
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const OUT = args.find((a) => !a.startsWith('--')) ?? 'mcp-settings.png';
const zh = args.includes('--zh');
const off = args.includes('--off');
const chip = args.includes('--chip');
const width = Number(args.find((a) => a.startsWith('--width='))?.slice(8) ?? 1280);
const height = Number(args.find((a) => a.startsWith('--height='))?.slice(9) ?? 860);
const port = args.find((a) => a.startsWith('--port='))?.slice(7) ?? '3000';

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width, height } });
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
        // One-click rows (phase 3): one of each state worth seeing.
        if (cmd === 'mcp_clients')
          return [
            { client: 'claudeDesktop', file: '/Users/teacher/Library/Application Support/Claude/claude_desktop_config.json', state: 'connected' },
            { client: 'antigravity', file: '/Users/teacher/.gemini/config/mcp_config.json', state: 'other', command: '/Volumes/Econ Studio/econ-worksheet', exists: false },
            { client: 'codex', file: '/Users/teacher/.codex/config.toml', state: 'absent' },
          ];
        if (cmd === 'mcp_connect' || cmd === 'mcp_disconnect') throw { code: 'appLocation' };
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
if (chip) {
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: zh ? '新增工作紙' : 'New worksheet', exact: true }).click();
  await dialog.getByRole('radio', { name: zh ? /^課堂工作紙/ : /^Classroom worksheet/ }).click();
  await dialog.getByLabel(zh ? '名稱' : 'Name', { exact: true }).fill('Unit 3 quiz');
  await page.getByRole('button', { name: zh ? /建立工作紙/ : /Create worksheet/ }).click();
  await page.locator('#print-root .paper').first().waitFor({ timeout: 15_000 });
  if (!off) await page.locator('[data-mcp-chip]').waitFor({ state: 'attached', timeout: 10_000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: OUT, clip: { x: 0, y: 0, width, height: args.includes('--full') ? height : 120 } });
  await browser.close();
  console.log(OUT);
  process.exit(0);
}
await page.keyboard.press('Control+Comma');
await page.getByRole('dialog').waitFor();
// k-0765: Your AI app is a part of the AI tab; its "On this page" link scrolls to it.
await page.getByRole('dialog').getByRole('tab', { name: /^AI/ }).first().click();
await page.getByRole('dialog').getByRole('navigation').getByRole('button', { name: zh ? '你的 AI 應用程式' : 'Your AI app', exact: true }).click();
await page.waitForTimeout(800);
if (args.includes('--bottom'))
  // The pane scrolls inside the dialog: show its end (the "Then ask" help).
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('[role="dialog"] *'))
      if (el.scrollHeight > el.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(el).overflowY)) el.scrollTop = el.scrollHeight;
  });
await page.waitForTimeout(200);
await page.screenshot({ path: OUT });
await browser.close();
console.log(OUT);
