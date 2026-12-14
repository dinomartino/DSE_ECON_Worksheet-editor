/**
 * Screenshots of Settings → Storage switching from the copy in use to another (k-0903, u-605x,
 * u-apzt, u-g0n1), driving the real component, sync controller and scheduler against a fake Tauri
 * bridge: a folder "Econ Studio" in use. Nothing
 * leaves the machine. Run against `npm run dev`.
 *
 *   node scripts/storage-switch-shot.mjs <out.png> --state=<state> [--zh] [--port=3000] [--width=1440] [--height=900]
 *
 * choices: the folder in use, the others greyed · ask: Encrypted cloud tapped, the pop-up · syncing:
 * Turn off and switch, the folder's last sync under way · failed: that sync could not reach the
 * folder · switched: the sync went through, the folder stopped, Encrypted cloud's setup open ·
 * anyway: Switch anyway after a failed sync · cancelled: then Cancel in the setup, back on This
 * device. (Cloud → folder is not here: the dev hook that fakes "cloud on" does not reach the page on
 * develop, as `cloud-storage-shot.mjs --state=on` shows; StorageChoices.test.tsx covers that pop-up.)
 *
 * Prints a JSON line of what the fake bridge saw (forget = the folder was stopped; lists = syncs).
 */
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const OUT = args.find((a) => !a.startsWith('--')) ?? 'storage-switch.png';
const zh = args.includes('--zh');
const state = args.find((a) => a.startsWith('--state='))?.slice(8) ?? 'ask';
const width = Number(args.find((a) => a.startsWith('--width='))?.slice(8) ?? 1440);
const height = Number(args.find((a) => a.startsWith('--height='))?.slice(9) ?? 900);
const port = args.find((a) => a.startsWith('--port='))?.slice(7) ?? '3000';
const ROOT = '/Users/teacher/Library/CloudStorage/GoogleDrive-teacher/My Drive/Econ Studio';

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width, height } });
page.on('pageerror', (e) => console.log('PAGEERR', String(e).slice(0, 200)));
page.on('console', (m) => process.env.SHOT_DEBUG && console.log('C:', m.text().slice(0, 200)));
await page.addInitScript(
  ({ zh, ROOT }) => {
    if (zh) localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'zh-HK', paper: 'en' }));
    const secrets = new Map();
    let next = 1;
    // list: 'ok' answers, 'fail' says the folder is missing, 'hang' never answers (a slow drive).
    window.__shot = { root: ROOT, list: 'ok', lists: 0, forget: 0 };
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => next++,
      unregisterCallback: () => {},
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
      invoke: async (cmd, args) => {
        const s = window.__shot;
        if (cmd === 'secret_get') return secrets.get(args.account) ?? null;
        if (cmd === 'secret_set') return void secrets.set(args.account, args.secret);
        if (cmd === 'secret_delete') return void secrets.delete(args.account);
        if (cmd === 'vault_status') return { unlocked: false, kept: false, vaultId: null, generation: null, deviceId: null, minGeneration: null };
        if (cmd === 'vault_forget') return null;
        if (cmd === 'library_location') return { deviceId: 'device-1', root: s.root, status: s.root ? 'ok' : 'none' };
        if (cmd === 'library_forget') {
          s.forget += 1;
          s.root = null;
          return null;
        }
        if (cmd === 'library_found') return null;
        if (cmd === 'library_cloud_folders') return [];
        if (cmd === 'library_watch') return s.root ? { status: 'ok', session: 1 } : { status: 'unavailable', reason: 'no-location' };
        if (cmd === 'library_unwatch') return null;
        if (cmd === 'library_list') {
          s.lists += 1;
          if (s.list === 'hang') return new Promise(() => {});
          if (s.list === 'fail') return { status: 'unavailable', reason: 'root-missing' };
          return { status: 'ok', files: [] };
        }
        // The sync base and app files (plugin-fs): an empty disk that takes writes.
        if (cmd === 'plugin:fs|exists') return false;
        if (cmd.startsWith('plugin:fs|read')) throw new Error('not found');
        if (cmd.startsWith('plugin:fs|')) return null;
        if (cmd === 'plugin:app|version') return '1.0.0-beta.4';
        if (cmd === 'close_guard_set' || cmd === 'mcp_switch' || cmd === 'plugin:updater|check') return null;
        if (cmd === 'library_read') return { status: 'missing' };
        if (cmd === 'library_write') return { status: 'ok', hash: 'f'.repeat(64) };
        if (cmd === 'library_remove') return { status: 'ok' };
        if (cmd === 'plugin:event|listen') return next++;
        if (cmd === 'plugin:event|unlisten') return null;
        if (cmd === 'plugin:opener|open_url') return null;
        console.log(`not in this shot: ${cmd}`);
        throw new Error(`not in this shot: ${cmd}`);
      },
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  },
  { zh, ROOT },
);

await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
const dialog = page.getByRole('dialog');
await page.keyboard.press('Control+Comma');
await dialog.waitFor();
await dialog.getByRole('tab', { name: zh ? /^儲存位置/ : /^Storage/ }).first().click();
await page.waitForTimeout(600);

const radio = (value) => dialog.locator(`input[name="storage-choice"][value="${value}"]`);
const button = (name) => dialog.getByRole('button', { name, exact: true });
const T = {
  switch: zh ? '關閉並轉用' : 'Turn off and switch',
  anyway: zh ? '仍然轉用' : 'Switch anyway',
  cancel: zh ? '取消' : 'Cancel',
};

if (state !== 'choices') {
  await radio('cloud').click();
  await dialog.locator('[role="alertdialog"]').waitFor();
  if (state === 'syncing' || state === 'failed' || state === 'anyway' || state === 'cancelled') {
    await page.evaluate((mode) => (window.__shot.list = mode), state === 'syncing' ? 'hang' : 'fail');
  }
  if (state !== 'ask') {
    await button(T.switch).click();
    await page.waitForTimeout(state === 'syncing' ? 600 : 1500);
  }
  if (state === 'anyway' || state === 'cancelled') {
    await button(T.anyway).click();
    await page.waitForTimeout(1200);
  }
  if (state === 'cancelled') {
    await button(T.cancel).click();
    await page.waitForTimeout(400);
  }
}
await page.waitForTimeout(400);
const picked = await dialog.locator('input[name="storage-choice"]:checked').getAttribute('value');
console.log(JSON.stringify({ state, zh, picked, ...(await page.evaluate(() => ({ forget: window.__shot.forget, lists: window.__shot.lists, root: window.__shot.root }))) }));
await page.screenshot({ path: OUT });
await browser.close();
