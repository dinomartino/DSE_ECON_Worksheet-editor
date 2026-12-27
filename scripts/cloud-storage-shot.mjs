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
 *
 * Phase 5 (k-0858), with fake cloud actions on `window.__econCloudActionsOverride` (a dev hook in
 * `StorageWithCloud.tsx`): manage: on, with computers, password and backup sections · sheet: the
 * recovery sheet · keychange: the key change's progress · reseal: Mentor lost its seal key (k-0858; resealnorecord: no copy here → Start over) · republish / republishcode: Mentor's list went back (k-1132) · relock: sync stopped by a key change
 * elsewhere · remember: the 30-day check · records: the records warning · removeconfirm: Remove this
 * computer's confirm.
 *
 * Adding a computer by approval (k-0864, DESIGN § 6; fake joinByApproval / approveComputer on the same override):
 * the new computer after sign-in finds a vault: joinchoice (N1) · joinwaiting (N2) · joincode (N3, three digits typed:
 * Join waits) · joinreceiving (N4) · joinwrong (N6) · joinreplaced (N7) · joinstopped (N8) · joinratelimited (N10).
 * The set-up computer, Settings → Storage on: addbutton (A1) · addwaiting (A2) · addrequest (A3, six digits typed) ·
 * addapproved (A4) · addwrong (A6) · addnotmine (A9, after Not mine) · addneedssync (A5).
 */
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const OUT = args.find((a) => !a.startsWith('--')) ?? 'cloud-storage.png';
const zh = args.includes('--zh');
const state = args.find((a) => a.startsWith('--state='))?.slice(8) ?? 'explain';
const width = Number(args.find((a) => a.startsWith('--width='))?.slice(8) ?? 1280);
const height = Number(args.find((a) => a.startsWith('--height='))?.slice(9) ?? 860);
const port = args.find((a) => a.startsWith('--port='))?.slice(7) ?? '3000';

const join = state.startsWith('join');
const hasVault = state === 'unlock' || join;
const phase5 = ['addbutton', 'addwaiting', 'addrequest', 'addapproved', 'addwrong', 'addnotmine', 'addneedssync', 'manage', 'sheet', 'keychange', 'relock', 'remember', 'records', 'removeconfirm', 'reseal', 'resealnorecord', 'nocode', 'republish', 'republishcode'].includes(state);
const approved = !['signin'].includes(state);

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width, height } });
page.on('console', (m) => process.env.SHOT_DEBUG && console.log('C:', m.text().slice(0, 200)));
page.on('pageerror', (e) => console.log('PAGEERR', String(e).slice(0, 200)));
await page.addInitScript(
  ({ zh, phase5, state }) => {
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
        // resealnorecord: a computer that keeps its vault (the only kind that shows the restore card), from the click on.
        if (cmd === 'vault_status' && window.__shotKept) return { unlocked: false, kept: true, vaultId: 'ab'.repeat(16), generation: 2, deviceId: 'cd'.repeat(16), minGeneration: 1 };
        if (cmd === 'vault_status') return { unlocked: false, kept: false, vaultId: null, generation: null, deviceId: null, minGeneration: null };
        if (cmd === 'vault_unlock_proof') return 'ab'.repeat(32);
        if (cmd === 'vault_forget') return null;
        if (cmd === 'vault_reseal_records') return { status: 'no_record' };
        if (cmd === 'library_location') return { deviceId: 'device-1', root: null, status: 'none' };
        if (cmd === 'plugin:event|listen') return next++;
        if (cmd === 'plugin:event|unlisten') return null;
        if (cmd === 'plugin:opener|open_url') return null;
        throw new Error(`not in this shot: ${cmd}`);
      },
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
    const never = () => new Promise(() => {});
    const pairing = {};
    if (state.startsWith('join')) {
      pairing.joinByApproval = async (hooks) => {
        hooks.onWaiting?.('pair-1');
        if (state === 'joinwaiting') return never();
        if (state === 'joinratelimited') return { status: 'rate_limited', retryAfterSeconds: 1800 };
        if (state === 'joinreplaced') { await new Promise((r) => setTimeout(r, 300)); return { status: 'replaced' }; }
        if (state === 'joinstopped') { await new Promise((r) => setTimeout(r, 300)); return { status: 'stopped', reason: 'not_mine' }; }
        await hooks.codeN('418027', false);
        if (state === 'joinwrong') return { status: 'wrong_code' };
        hooks.onReceiving?.();
        return never();
      };
    }
    if (state.startsWith('add')) {
      pairing.approveComputer = async (hooks) => {
        hooks.onWaiting?.();
        if (state === 'addwaiting') return never();
        if (state === 'addneedssync') { await new Promise((r) => setTimeout(r, 300)); return { status: 'needs_sync' }; }
        const request = { pairId: 'p', vaultId: 'v', generation: 1, deviceId: 'd9', commitment: 'c', status: 'open', requester: { platform: 'mac', label: 'Econ Studio on Mac', appVersion: '1.0.0', signedInAt: new Date(Date.now() - 3 * 60000).toISOString() }, requestedAt: '', expiresAt: '' };
        hooks.onRequest?.(request);
        const typed = await hooks.codeA(request, false);
        if (typed === 'not_mine') return { status: 'not_mine' };
        if (state === 'addwrong') return { status: 'wrong_code' };
        hooks.onCodeN?.('905316');
        return never();
      };
    }
    if (state.startsWith('join')) window.__econCloudActionsOverride = pairing;
    if (state === 'requiredsheet') {
      // u-3ray: setup's own step. A fake create turns the cloud on; the required sheet follows.
      window.__econCloudActionsOverride = {
        create: async () => {
          window.__econCloudView.set({ on: true, papers: 0, computers: 1, refusal: null });
          window.__econSyncView.set({ status: { state: 'idle', lastSyncedAt: Date.now() }, attention: [] });
          return { status: 'created' };
        },
        overview: async () => ({ generation: 1, hasCode: false, computers: [{ deviceId: 'd1', name: 'Ms Chan MacBook Air', lastSeenAt: new Date().toISOString(), removed: false, thisComputer: true, moved: true }] }),
        checkRecords: async () => ({ password: true, code: true }),
        rememberDue: async () => false,
        makeBackupCode: async () => ({ code: 'K7Q2-M9XD-4TRH-WNV8-5BCF-3GJP-2YZA', askGroups: [1, 5], save: async () => 'saved' }),
      };
    }
    if (phase5) {
      window.__econCloudActionsOverride = {
        ...pairing,
        overview: async () => ({
          generation: 2,
          hasCode: state !== 'nocode',
          computers: [
            { deviceId: 'd1', name: 'Ms Chan MacBook Air', lastSeenAt: new Date().toISOString(), removed: false, thisComputer: true, moved: true },
            { deviceId: 'd2', name: 'School PC, Room 3B', lastSeenAt: '2026-11-28T08:00:00Z', removed: false, thisComputer: false, moved: false },
            { deviceId: 'd3', name: null, lastSeenAt: '2026-09-02T08:00:00Z', removed: true, thisComputer: false, moved: null },
          ],
        }),
        checkRecords: async () => (state === 'records' ? { password: false, code: false } : { password: true, code: true }),
        rememberDue: async () => state === 'remember',
        checkRemember: async () => 'wrong',
        skipRemember: async () => undefined,
        makeBackupCode: async () => ({ code: 'K7Q2-M9XD-4TRH-WNV8-5BCF-3GJP-2YZA', askGroups: [1, 5], save: async () => 'saved' }),
        removeComputer: never,
        republish: async (show) => {
          show({ code: 'K7Q2-M9XD', url: 'https://dseconmentor.com/vault/confirm?code=K7Q2-M9XD' });
          return never();
        },
        unlockAgain: async () => ({ status: 'wrong', triesLeft: { hour: 4, day: 19 } }),
        changeKey: async (input, show) => {
          show({ code: 'R4TN-8WQK', url: 'https://dseconmentor.com/vault/confirm?code=R4TN-8WQK' });
          await new Promise((r) => setTimeout(r, 600));
          input.progress?.(7, 18);
          return never();
        },
      };
    }
  },
  { zh, phase5, state },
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

if (state === 'on' || state === 'paused' || phase5) {
  // The app's own startup resets these views (nothing is set up in this fake), so they are held.
  await page.evaluate(({ paused, relock, reseal, republish, bare }) => {
    const hold = () => {
      window.__econCloudView.set({ on: true, papers: 14, computers: 2, refusal: relock ? 'unknown_generation' : republish ? 'index_rollback' : null, republish });
      window.__econSyncView.set({
        status: republish ? { state: 'unavailable', reason: 'untrusted' } : reseal ? { state: 'unavailable', reason: 'reseal' } : relock ? { state: 'unavailable', reason: 'relock' } : paused ? { state: 'unavailable', reason: 'signed_out' } : { state: 'idle', lastSyncedAt: Date.now() },
        attention: paused || bare ? [] : [{ kind: 'conflict', id: 'x', name: 'Unit 4 quiz (Windows PC)' }],
      });
    };
    hold();
    setInterval(hold, 150);
  }, { paused: state === 'paused', relock: state === 'relock', reseal: state === 'reseal' || state === 'resealnorecord', republish: state.startsWith('republish'), bare: phase5 });
  const click = (name) => dialog.getByRole('button', { name, exact: true }).click();
  if (state.startsWith('add') && state !== 'addbutton') {
    await click(zh ? '加入電腦' : 'Add a computer');
    if (['addrequest', 'addapproved', 'addwrong'].includes(state)) {
      const field = dialog.getByLabel(zh ? '輸入新電腦上顯示的號碼：' : 'Type the code shown on the new computer:');
      await field.waitFor();
      await field.fill(state === 'addrequest' ? '418027' : '418027');
      if (state !== 'addrequest') await click(zh ? '批准' : 'Approve');
    }
    if (state === 'addnotmine') {
      await dialog.getByRole('button', { name: zh ? '不是我的電腦' : 'Not mine', exact: true }).click();
    }
  }
  if (state === 'sheet') await click(zh ? '以新復原碼取代' : 'Replace with a new code');
  if (state === 'removeconfirm') await dialog.getByRole('button', { name: zh ? '移除這部電腦' : 'Remove this computer' }).first().click();
  if (state === 'keychange') {
    await click(zh ? '我的雲端儲存密碼可能已外洩' : 'My cloud storage password may have leaked');
    await click(zh ? '設定新密碼' : 'Choose a new password');
    await dialog.getByRole('button', { name: zh ? '建議一組密碼短語' : 'Suggest a passphrase' }).click();
    await page.waitForTimeout(500);
    await dialog.getByRole('checkbox').check();
    await click(zh ? '繼續' : 'Continue');
    await page.waitForTimeout(1500);
  }
  if (state === 'republishcode') await page.getByRole('button', { name: zh ? '從這部電腦重新發佈' : 'Re-publish from this computer' }).click();
  if (state === 'resealnorecord') {
    await dialog.getByLabel(zh ? '雲端儲存密碼' : 'Cloud storage password', { exact: true }).fill('my password');
    await page.evaluate(() => { window.__shotKept = true; });
    await click(zh ? '還原金鑰' : 'Restore the keys');
    await click(zh ? '重新開始' : 'Start over');
  }
  if (state === 'remember') await dialog.getByRole('button', { name: zh ? '稍後' : 'Not now' }).waitFor();
} else if (state !== 'choices') {
  await dialog.getByRole('radio', { name: zh ? /^加密雲端/ : /^Encrypted cloud/ }).check();
  if (state !== 'explain') {
    await dialog.getByRole('button', { name: zh ? '以 DSEcon Mentor 登入' : 'Sign in with DSEcon Mentor' }).click();
    if (state === 'signin') await dialog.getByText('K7Q2-M9XD').waitFor();
    else if (join) {
      await dialog.getByText(zh ? '你的加密雲端已經設定好' : 'Your Encrypted cloud is already set up').waitFor({ timeout: 15_000 });
      if (state !== 'joinchoice') {
        await dialog.getByRole('button', { name: zh ? /用已設定好的電腦批准/ : /Use a computer that's already set up/ }).click();
        if (['joincode', 'joinreceiving', 'joinwrong'].includes(state)) {
          const field = dialog.getByLabel(zh ? '然後輸入另一部電腦顯示的號碼：' : 'Then type the code your other computer shows you:');
          await field.waitFor();
          await field.fill(state === 'joincode' ? '905' : '905316');
          if (state !== 'joincode') await dialog.getByRole('button', { name: zh ? '加入' : 'Join', exact: true }).click();
        }
        if (['joinreplaced', 'joinstopped'].includes(state)) await dialog.getByRole('button', { name: zh ? /重新開始|取消/ : /Start again|Type my/ }).first().waitFor();
        if (state === 'joinratelimited') await dialog.getByRole('alert').waitFor();
      }
    } else if (state === 'unlock') {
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
        await dialog.getByRole('checkbox').first().check();
        await dialog.getByRole('checkbox').nth(1).check();
        if (state === 'requiredsheet') {
          await dialog.getByRole('button', { name: zh ? '繼續' : 'Continue' }).click();
          await dialog.getByText(zh ? '你的備用復原碼' : 'Your backup code').first().waitFor({ timeout: 15_000 });
        }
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
const anchors = { republish: zh ? '從這部電腦重新發佈' : 'Re-publish from this computer', republishcode: 'K7Q2', addbutton: zh ? '加入電腦' : 'Add a computer', addwaiting: zh ? '正在等待請求' : 'Waiting for a request', addrequest: zh ? '有電腦要求加入' : 'A computer asks to join', addapproved: zh ? '已批准' : 'Approved.', addwrong: zh ? '這不是新電腦' : "That isn't the code", addnotmine: zh ? '請求已停止' : 'Request stopped', addneedssync: zh ? '未能與加密雲端同步' : "can't sync with Encrypted cloud", requiredsheet: zh ? '你的備用復原碼' : 'Your backup code', nocode: zh ? '備用復原碼' : 'backup code', sheet: zh ? '你的備用復原碼' : 'Your backup code', keychange: zh ? '正在重新上鎖' : 'Re-locking', removeconfirm: zh ? '從「加密雲端」移除' : 'Remove this computer from', relock: zh ? '同步已停止' : 'Sync stopped', reseal: zh ? '無法開啟你的' : "can't open your", resealnorecord: zh ? '重新開始' : 'Start over', remember: zh ? '確認你仍記得' : 'Check you still remember' };
if (anchors[state]) await dialog.getByText(anchors[state]).first().scrollIntoViewIfNeeded();
await page.waitForTimeout(200);
await page.screenshot({ path: OUT });
await browser.close();
console.log(OUT);
