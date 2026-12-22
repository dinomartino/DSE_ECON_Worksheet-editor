/**
 * Opening a saved paper while a sync is under way (k-1022, u-hiaz): the paper is on this computer,
 * so it must open as fast as with no sync at all. Drives the real home page, desktop store,
 * scheduler and engine against a fake Tauri bridge: an in-memory disk holding eight papers and a
 * chosen folder whose every call takes `--delay` ms (Encrypted cloud runs on the same scheduler;
 * its own source is tested in `src/app/openDuringSync.test.ts`). Nothing leaves the machine. Run
 * against `npm run dev`.
 *
 *   node scripts/open-during-sync-verify.mjs [--port=3000] [--delay=600] [--budget=100] [--shot=<out.png>]
 *
 * Times two things from the click, median of `ROUNDS` papers: the wait before the paper's file is
 * read (what sync can hold up) and its first page on screen (mostly drawing, so noisy). Cases: no
 * folder chosen · folder idle · a run in flight · the folder unreachable · a run that never
 * answers. Then edits the open paper on "the other computer" during a run and checks the editor
 * takes it in and the folder keeps it. Exit 1 when a case's wait is more than `--budget` ms over
 * the first's, or an edit is lost. For steady times serve a build (`npm run build`, then `out/`).
 */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const port = option('port', '3000');
const delay = Number(option('delay', '600'));
const budget = Number(option('budget', '100'));
const shot = option('shot', '');
const ROUNDS = 5;
const source = JSON.parse(readFileSync(new URL('../src/test/corpus/v1-published.json', import.meta.url), 'utf8'));
const papers = Array.from({ length: 8 }, (_, i) => ({ ...source, id: `paper-${i + 1}`, name: `Sync paper ${i + 1}` }));

const browser = await chromium.launch({ channel: 'chrome' });

async function home({ folder }) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (e) => console.log('PAGEERR', String(e).slice(0, 200)));
  await page.addInitScript(
    ({ papers, folder, delay }) => {
      const disk = new Map(papers.map((p) => [`worksheets/${p.id}.worksheet.json`, JSON.stringify(p)]));
      const shared = new Map();
      let next = 1;
      const encoder = new TextEncoder();
      const hashOf = async (text) =>
        [...new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
      /** mode: 'ok' answers after `delay`, 'fast' at once, 'hang' never, 'gone' says the folder is missing. */
      const s = (window.__sync = { mode: 'fast', disk, shared, calls: [], hashOf });
      const reach = async (name) => {
        s.calls.push(name);
        if (s.mode === 'hang') return new Promise(() => {});
        if (s.mode === 'ok') await new Promise((r) => setTimeout(r, delay));
      };
      const gone = { status: 'unavailable', reason: 'root-missing' };
      const library = {
        library_list: async () => ({
          status: 'ok',
          files: await Promise.all([...shared].map(async ([path, text]) => ({ path, size: text.length, mtimeMs: 0, hash: await hashOf(text), state: 'ok' }))),
        }),
        library_read: async ({ path }) => (shared.has(path) ? { status: 'ok', text: shared.get(path), hash: await hashOf(shared.get(path)) } : { status: 'missing' }),
        library_write: async ({ path, text, expect }) => {
          const now = shared.has(path) ? await hashOf(shared.get(path)) : 'absent';
          if (now !== expect) return { status: 'conflict' };
          shared.set(path, text);
          return { status: 'ok', hash: await hashOf(text) };
        },
        library_remove: async ({ path }) => (shared.delete(path) ? { status: 'ok' } : { status: 'missing' }),
      };
      const bytes = (text) => encoder.encode(text).buffer;
      window.__TAURI_INTERNALS__ = {
        transformCallback: () => next++,
        unregisterCallback: () => {},
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
        invoke: async (cmd, args, options) => {
          if (library[cmd]) {
            await reach(cmd);
            return s.mode === 'gone' ? gone : library[cmd](args);
          }
          if (cmd === 'plugin:fs|exists') return disk.has(args.path) || [...disk.keys()].some((k) => k.startsWith(`${args.path}/`));
          if (cmd === 'plugin:fs|read_text_file') {
            if (args.path === s.watch) s.readAt ??= performance.now();
            if (!disk.has(args.path)) throw new Error('not found');
            return bytes(disk.get(args.path));
          }
          if (cmd === 'plugin:fs|write_text_file') return void disk.set(decodeURIComponent(options.headers.path), new TextDecoder().decode(args));
          if (cmd === 'plugin:fs|rename') {
            disk.set(args.newPath, disk.get(args.oldPath));
            return void disk.delete(args.oldPath);
          }
          if (cmd === 'plugin:fs|read_dir') {
            return [...disk.keys()].filter((k) => k.startsWith(`${args.path}/`) && !k.slice(args.path.length + 1).includes('/'))
              .map((k) => ({ name: k.slice(args.path.length + 1), isFile: true, isDirectory: false, isSymlink: false }));
          }
          if (cmd === 'plugin:fs|remove') return void disk.delete(args.path);
          if (cmd.startsWith('plugin:fs|')) return null;
          if (cmd === 'library_location') return { deviceId: 'device-1', root: folder ? '/Drive/Econ Studio' : null, status: folder ? 'ok' : 'none' };
          if (cmd === 'library_watch') return { status: 'ok', session: 1 };
          if (cmd === 'library_cloud_folders') return [];
          if (cmd === 'vault_status') return { unlocked: false, kept: false, vaultId: null, generation: null, deviceId: null, minGeneration: null };
          if (cmd === 'plugin:app|version') return '1.0.0';
          if (cmd === 'plugin:event|listen') return next++;
          return null;
        },
      };
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
    },
    { papers, folder, delay },
  );
  await page.goto(`http://localhost:${port}/`);
  await page.getByText('Sync paper 1', { exact: true }).first().waitFor({ timeout: 60_000 });
  if (folder) await page.waitForFunction((n) => window.__sync.shared.size === n && window.__econSync?.status().state === 'idle', papers.length, { timeout: 30_000 });
  return page;
}

const card = (page, n) => page.getByText(`Sync paper ${n}`, { exact: true }).first();

/** Click → the paper's page on screen, by the page's own clock. */
async function open(page, n) {
  await card(page, n).evaluate((el, path) => {
    window.__opened = undefined;
    const from = performance.now();
    Object.assign(window.__sync, { watch: path, readAt: undefined, from });
    const look = () => {
      if (document.querySelector('[aria-label="Econ Studio home"]') && document.querySelector('[data-page-index]')) window.__opened = performance.now() - from;
      else requestAnimationFrame(look);
    };
    (el.closest('button') ?? el).click();
    look();
  }, `worksheets/paper-${n}.worksheet.json`);
  await page.waitForFunction(() => window.__opened !== undefined, undefined, { timeout: 8000 }).catch(() => undefined);
  return page.evaluate(() => (window.__opened === undefined ? null : { wait: window.__sync.readAt - window.__sync.from, shown: window.__opened }));
}

const goHome = async (page) => {
  await page.getByRole('button', { name: 'Econ Studio home' }).first().click({ timeout: 5000 });
  await card(page, 1).waitFor();
};

const setMode = (page, mode) => page.evaluate((m) => void (window.__sync.mode = m), mode);
/** A run in flight, waiting on its first folder call. */
const startRun = async (page) => {
  await page.evaluate(() => {
    window.__sync.calls.length = 0;
    window.__econSync.syncNow();
  });
  await page.waitForFunction(() => window.__sync.calls.includes('library_list'));
};
const idle = (page) => page.waitForFunction(() => window.__econSync.status().state !== 'running', undefined, { timeout: 30_000 });

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const results = {};

async function measure(name, page, before = async () => {}, after = async () => {}) {
  const times = [];
  for (let n = 1; n <= ROUNDS; n += 1) {
    await before();
    const time = await open(page, n);
    if (!time) {
      times.length = 0;
      break;
    }
    times.push(time);
    await after();
    await goHome(page);
  }
  const wait = times.length ? median(times.map((t) => t.wait)) : Infinity;
  results[name] = wait;
  console.log(times.length
    ? `${name.padEnd(20)} wait ${String(Math.round(wait)).padStart(4)} ms   shown ${Math.round(median(times.map((t) => t.shown)))} ms   (waits ${times.map((t) => Math.round(t.wait)).join(', ')})`
    : `${name.padEnd(20)} not open after 8 s`);
}

const plain = await home({ folder: false });
await open(plain, 8); // The editor's code, compiled and loaded once.
await goHome(plain);
await measure('no sync', plain);
await plain.close();

const page = await home({ folder: true });
await open(page, 8);
await goHome(page);
await measure('sync idle', page, () => idle(page));
await setMode(page, 'ok');
await measure('run in flight', page, () => idle(page).then(() => startRun(page)));
await idle(page);
await setMode(page, 'gone');
await measure('folder unreachable', page, () => idle(page).then(() => startRun(page)));

let failed = false;
const check = (ok, text) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
  failed ||= !ok;
};

// The other computer's edit reaches the folder just before a run that is under way as the paper opens.
await setMode(page, 'fast');
await page.evaluate(() => window.__econSync.syncNow());
await page.waitForTimeout(500);
await idle(page);
await setMode(page, 'ok');
await page.evaluate(() => {
  const key = 'paper-6.worksheet.json';
  const doc = JSON.parse(window.__sync.shared.get(key));
  doc.name = 'Edited elsewhere';
  window.__sync.shared.set(key, JSON.stringify(doc));
});
await startRun(page);
await open(page, 6);
const taken = await page
  .waitForFunction(() => JSON.parse(window.__sync.disk.get('worksheets/paper-6.worksheet.json')).name === 'Edited elsewhere', undefined, { timeout: 15_000 })
  .then(() => true, () => false);
await page.waitForTimeout(500);
check(taken, 'the newer version reaches this computer after the paper opened');
check((await page.getByText('Edited elsewhere').count()) > 0, 'the open editor shows it');
check((await page.getByText('Updated from your other computer.').count()) > 0, 'and says so');
if (shot) await page.screenshot({ path: shot });
await setMode(page, 'fast');
await page.evaluate(() => window.__econSync.syncNow());
await page.waitForTimeout(800);
check(await page.evaluate(() => JSON.parse(window.__sync.shared.get('paper-6.worksheet.json')).name === 'Edited elsewhere'), 'the folder still holds the newer version');
await goHome(page);

// Last: a run that never answers never ends.
await idle(page);
await setMode(page, 'hang');
await measure('run hanging', page, () => (results['run hanging'] === undefined ? page.evaluate(() => window.__econSync.syncNow()).then(() => page.waitForTimeout(100)) : undefined));

for (const [name, ms] of Object.entries(results)) {
  if (name !== 'no sync') check(ms - results['no sync'] <= budget, `${name}: ${ms === Infinity ? 'never' : `${Math.round(ms - results['no sync'])} ms`} over no sync (budget ${budget})`);
}
await browser.close();
process.exit(failed ? 1 : 0);
