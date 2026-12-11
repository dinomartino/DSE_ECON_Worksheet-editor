/**
 * Screenshots of Settings → Storage with Encrypted cloud (k-0857, develop builds) as the desktop app
 * shows it, driving the real wizard. The section is desktop-only, so this fakes the Tauri bridge
 * (keychain and vault commands) and DSEcon Mentor (Playwright routes on `/api/app/v1/**`); nothing
 * leaves the machine. Run against `npm run dev` (the "on" state uses the dev-only view hooks).
 *
 *   node scripts/cloud-storage-shot.mjs <out.png> --state=<choices|explain|signin|choose|strong|confirm|unlock|on|paused>
 *        [--zh] [--port=3000] [--width=1280] [--height=860]
 *
 * choices: the three choices · explain: Encrypted cloud picked · signin: the link code · choose: the
 * password step · strong: a suggested passphrase, ticked · confirm: the website code · unlock: a
 * second computer after one wrong password · on: up to date, 2 computers · paused: signed out.
 */
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const OUT = args.find((a) => !a.startsWith('--')) ?? 'cloud-storage.png';
const zh = args.includes('--zh');
const state = args.find((a) => a.startsWith('--state='))?.slice(8) ?? 'explain';
const width = Number(args.find((a) => a.startsWith('--width='))?.slice(8) ?? 1280);
const height = Number(args.find((a) => a.startsWith('--height='))?.slice(9) ?? 860);
const port = args.find((a) => a.startsWith('--port='))?.slice(7) ?? '3000';

const hasVault = state === 'unlock';
const approved = !['signin'].includes(state);

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width, height } });
await page.addInitScript(
  ({ zh }) => {
    if (zh) localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'zh-HK', paper: 'en' }));
    const secrets = new Map();
    let next = 1;
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => next++,
      unregisterCallback: () => {},
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
      invoke: async (cmd, args) => {
        if (cmd === 'secret_get') return secrets.get(args.account) ?? null;
        if (cmd === 'secret_set') return void secrets.set(args.account, args.secret);
        if (cmd === 'secret_delete') return void secrets.delete(args.account);
        if (cmd === 'vault_status') return { unlocked: false, kept: false, vaultId: null, generation: null, deviceId: null, minGeneration: null };
        if (cmd === 'vault_unlock_proof') return 'ab'.repeat(32);
        if (cmd === 'vault_forget') return null;
        if (cmd === 'library_location') return { deviceId: 'device-1', root: null, status: 'none' };
        if (cmd === 'plugin:event|listen') return next++;
        if (cmd === 'plugin:event|unlisten') return null;
        if (cmd === 'plugin:opener|open_url') return null;
        throw new Error(`not in this shot: ${cmd}`);
      },
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  },
  { zh },
);

const json = (status, body) => ({ status, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } });
await page.route('**/api/app/v1/**', async (route) => {
  const req = route.request();
  const path = new URL(req.url()).pathname.replace(/^.*\/api\/app\/v1/, '');
  const method = req.method();
  if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (path === '/auth/link/start')
    return route.fulfill(json(200, { code: 'K7Q2-M9XD', pollToken: 'poll-1', verifyUrl: 'https://dseconmentor.com/link?code=K7Q2-M9XD', interval: 1, expiresAt: new Date(Date.now() + 600_000).toISOString() }));
  if (path === '/auth/link/check') return route.fulfill(json(200, approved ? { status: 'approved', token: 'dsa_shot' } : { status: 'pending' }));
  if (path === '/vault' && method === 'GET') {
    if (!hasVault) return route.fulfill(json(404, { error: 'no_vault' }));
    return route.fulfill(json(200, { vault: { vaultId: 'a'.repeat(32), generation: 1, indexObjectId: 'b'.repeat(64), indexRevision: 3, hasCode: false, locked: false, usage: { bytes: 0, quotaBytes: null, objects: 0 }, devices: [] } }));
  }
  if (path === '/vault/confirm' && method === 'POST')
    return route.fulfill(json(200, { code: 'R4TN-8WQK', url: 'https://dseconmentor.com/vault/confirm?code=R4TN-8WQK', token: 'dsv_shot', expiresAt: new Date(Date.now() + 600_000).toISOString() }));
  if (path === '/vault/confirm' && method === 'GET') return route.fulfill(json(200, { action: 'create', status: 'pending', expiresAt: '' }));
  if (path === '/vault/unlock' && method === 'GET')
    return route.fulfill(json(200, { vaultId: 'a'.repeat(32), generation: 1, kdf: { memoryKib: 262144, passes: 3, lanes: 4, salt: 'c'.repeat(64) }, hasCode: false, triesLeft: { hour: 5, day: 20 }, locked: false }));
  if (path === '/vault/unlock' && method === 'POST') return route.fulfill(json(403, { error: 'wrong_proof', triesLeft: { hour: 4, day: 19 } }));
  return route.fulfill(json(404, { error: 'not_found' }));
});

await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
const dialog = page.getByRole('dialog');
await page.keyboard.press('Control+Comma');
await dialog.waitFor();
await dialog.getByRole('tab', { name: zh ? /^儲存位置/ : /^Storage/ }).first().click();
await page.waitForTimeout(500);

if (state === 'on' || state === 'paused') {
  await page.evaluate((paused) => {
    window.__econCloudView.set({ on: true, papers: 14, computers: 2, refusal: null });
    window.__econSyncView.set({
      status: paused ? { state: 'unavailable', reason: 'signed_out' } : { state: 'idle', lastSyncedAt: Date.now() },
      attention: paused ? [] : [{ kind: 'conflict', id: 'x', name: 'Unit 4 quiz (Windows PC)' }],
    });
  }, state === 'paused');
} else if (state !== 'choices') {
  await dialog.getByRole('radio', { name: zh ? /^加密雲端/ : /^Encrypted cloud/ }).check();
  if (state !== 'explain') {
    await dialog.getByRole('button', { name: zh ? '以 DSEcon Mentor 登入' : 'Sign in with DSEcon Mentor' }).click();
    if (state === 'signin') await dialog.getByText('K7Q2-M9XD').waitFor();
    else if (state === 'unlock') {
      const field = dialog.getByLabel(zh ? '雲端儲存密碼' : 'Cloud storage password', { exact: true });
      await field.waitFor({ timeout: 15_000 });
      await field.fill('maybe my old password');
      await dialog.getByRole('button', { name: zh ? '繼續' : 'Continue' }).click();
      await dialog.getByRole('alert').waitFor();
    } else {
      const field = dialog.getByLabel(zh ? '雲端儲存密碼' : 'Cloud storage password', { exact: true });
      await field.waitFor({ timeout: 15_000 });
      if (state === 'choose') await field.fill('econ2026');
      else {
        await dialog.getByRole('button', { name: zh ? '建議一組密碼短語' : 'Suggest a passphrase' }).click();
        await page.waitForTimeout(400);
        await dialog.getByRole('checkbox').check();
        if (state === 'confirm') {
          await dialog.getByRole('button', { name: zh ? '繼續' : 'Continue' }).click();
          await dialog.getByText('R4TN-8WQK').waitFor();
        }
      }
    }
  }
}
await page.waitForTimeout(600);
// The pane scrolls inside the dialog: bring the step into view.
await page.evaluate(() => {
  const target = document.querySelector('[role="dialog"] [role="alert"], [role="dialog"] fieldset ~ *:last-child');
  target?.scrollIntoView({ block: 'center' });
});
await page.waitForTimeout(200);
await page.screenshot({ path: OUT });
await browser.close();
console.log(OUT);
