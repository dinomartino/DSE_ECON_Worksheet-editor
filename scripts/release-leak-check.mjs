import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The release-bundle leak check (k-0859; asked for in the 1.0.0 readiness notes, § 4): what a
 * teacher installs must hold the AI that ships and none of what does not. Run it on the exact
 * commit that is about to be tagged (`RELEASING.md` → the gate), with the Release workflow's flags:
 *
 *   node scripts/release-leak-check.mjs --build --browser
 *
 *   --build      build first with `NEXT_PUBLIC_RELEASE_BUILD=1` and no `NEXT_PUBLIC_MENTOR_ORIGIN`
 *                (what `.github/workflows/release.yml` sets); without it, check the `out/` that is there
 *   --browser    also open the built app in Chrome and look at what a teacher sees
 *   --out=<dir>  the build to check (default `out`)
 *   --chrome=<path>  Chrome's binary (default $CHROME, then /opt/google/chrome/chrome, then Playwright's `chrome`)
 *   --expect-leaks   the check's own proof: on a build that is NOT a release build (a plain `npm run
 *                build`), the cloud markers must be found and the browser must see the develop-only
 *                chrome. It fails when they are not: a check that cannot see them proves nothing.
 *
 * Two parts, because the two halves of "hidden" differ:
 *  1. Code. Encrypted cloud (u-y26t: not in 1.0.0) is not only switched off in a release build:
 *     `next.config.ts` swaps its two entry points for an empty stub, so none of its code is in
 *     `out/`. The markers below are code (error codes and the server's paths): they must not be found
 *     in any file. Interface *text* is no marker: every catalogue stays in the
 *     bundle (Encrypted cloud's words, the trial kit's) and a runtime switch hides the screens.
 *  2. The rendered app (`--browser`). Settings → every tab shows no Encrypted cloud, no trial kit and
 *     no Development tools; the Library lists the Question studio; a worksheet's toolbar has the ✦ AI
 *     door and Settings → AI offers the sign-in. Nothing leaves this computer: every request that is
 *     not to the local server is refused.
 *
 * Exit code 0 = clean, 1 = a check failed, 2 = could not run.
 */

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const has = (name) => args.includes(`--${name}`);
const opt = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const OUT = resolve(ROOT, opt('out') ?? 'out');
const EXPECT_LEAKS = has('expect-leaks');

let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? '✓' : '✗'} ${what}`);
  if (!ok) failed++;
};
const stop = (message) => {
  console.error(message);
  process.exit(2);
};

/**
 * Code of Encrypted cloud (`src/encryptedCloud`, `src/vault`): string literals that survive the minifier
 * (class and function names do not, so `EncryptedCloudSource` or `argon2` would prove nothing). Each one is
 * found in a develop build, which `--expect-leaks` checks, so a marker the build stops carrying cannot
 * stay in this list unnoticed. Pick distinctive ones: a word another feature could use would fail a release
 * for no reason.
 */
const CLOUD_CODE = [
  ['/vault/unlock', "the vault server's unlock path"],
  ['/vault/rekey', "the vault server's key-change path"],
  ['/vault/index/commit', "the vault server's index path"],
  ['vault_exists', "an error code of the vault server"],
  ['index_chain_break', 'an index error code'],
  ['index_rollback', 'an index error code'],
  ['index_fork', 'an index error code'],
  ['index_foreign_writer', 'an index error code'],
  ['index_own_commit_missing', 'an index error code'],
  ['wrong_object', 'a download error code'],
  ['unknown_generation', 'a key-change error code'],
  ['kdf_settings_out_of_range', "an error code of the key function's settings"],
  ['weak_kdf_settings', "an error code of the key function's settings"],
  ['noncanonical_code', 'a backup-code error code'],
  ['bad_code_check', 'a backup-code error code'],
];

/** Words that must not be on any teacher-visible screen of a release build. */
const NOT_FOR_TEACHERS = /Encrypted cloud|Question studio trial|Open the trial kit|Development tools|Export for troubleshooting/i;

if (has('build')) {
  console.log('building with the Release workflow\'s flags (NEXT_PUBLIC_RELEASE_BUILD=1)…');
  const env = { ...process.env, NEXT_PUBLIC_RELEASE_BUILD: '1', NEXT_PUBLIC_MENTOR_ORIGIN: '' };
  const built = spawnSync('npm', ['run', 'build'], { cwd: ROOT, env, stdio: 'inherit' });
  if (built.status !== 0) stop('the build failed');
}
if (!existsSync(join(OUT, 'index.html'))) stop(`no build at ${OUT}: run with --build, or \`npm run build\` first`);

// ---- 1. code ----

const TEXT = new Set(['.js', '.mjs', '.html', '.json', '.txt', '.css']);
function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, files);
    else if (TEXT.has(extname(name))) files.push(path);
  }
  return files;
}
const files = walk(OUT);
const bundle = files.filter((f) => f.endsWith('.js'));
check(bundle.length > 10, `scanned ${files.length} files, ${bundle.length} of them scripts (a build, not an empty folder)`);
const contents = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]));
const where = (needle, only) => [...contents].filter(([f, text]) => (!only || f.endsWith(only)) && text.includes(needle)).map(([f]) => f.slice(OUT.length + 1));

for (const [marker, what] of CLOUD_CODE) {
  const found = where(marker);
  if (EXPECT_LEAKS) check(found.length > 0, `${marker}: ${what} IS found (${found.length} files): the check can see it`);
  else check(found.length === 0, `${marker}: ${what} is not in the build${found.length ? ` (found in ${found.slice(0, 3).join(', ')})` : ''}`);
}
if (!EXPECT_LEAKS) {
  const pages = where('Encrypted cloud', '.html');
  check(pages.length === 0, `no prerendered page says "Encrypted cloud"${pages.length ? ` (${pages.join(', ')})` : ''}`);
}

// ---- 2. the rendered app ----

async function browserWalk() {
  const { chromium } = await import('playwright-core');
  const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm' };
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const base = resolve(OUT, `.${path}`);
    if (base !== OUT && !base.startsWith(OUT + sep)) return res.writeHead(403).end();
    const hit = [base, `${base}.html`, join(base, 'index.html')].find((p) => existsSync(p) && statSync(p).isFile());
    if (!hit) return res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
    res.writeHead(200, { 'content-type': mime[extname(hit)] ?? 'application/octet-stream' }).end(readFileSync(hit));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const chrome = opt('chrome') ?? process.env.CHROME ?? (existsSync('/opt/google/chrome/chrome') ? '/opt/google/chrome/chrome' : undefined);
  const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: 'chrome' });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const refused = [];
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(origin)) return route.continue();
      refused.push(url);
      return route.abort();
    });
    await context.addInitScript(() => {
      if (sessionStorage.getItem('release-leak-check')) return;
      sessionStorage.setItem('release-leak-check', '1');
      localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'en', paper: 'en' }));
      localStorage.setItem('econ-worksheet-last-seen-version', '99.0.0');
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(origin, { waitUntil: 'networkidle' });

    // The start screen: the Library lists the Question studio (shipped with 1.0.0).
    const studioRows = await page.getByRole('button', { name: /Question studio/ }).count();
    check(studioRows > 0, `the start screen's Library lists the Question studio (${studioRows})`);

    // Settings, every tab: no cloud, no trial kit, no Development tools.
    await page.keyboard.press('Control+Comma');
    const dialog = page.getByRole('dialog').first();
    await dialog.waitFor({ timeout: 15_000 });
    const tabs = dialog.getByRole('tab');
    const tabCount = await tabs.count();
    check(tabCount >= 5, `Settings has its tabs (${tabCount})`);
    const seen = [];
    let aiText = '';
    for (let i = 0; i < tabCount; i++) {
      const tab = tabs.nth(i);
      const name = (await tab.innerText()).trim().split('\n')[0].trim();
      await tab.click();
      await page.waitForTimeout(400);
      const text = await dialog.innerText();
      seen.push({ name, text });
      if (/^AI\b/.test(name)) aiText = text;
    }
    check(aiText.includes('Sign in with DSEcon Mentor'), 'Settings → AI offers Sign in with DSEcon Mentor');
    if (EXPECT_LEAKS) {
      const all = seen.map((s) => s.text).join('\n');
      check(NOT_FOR_TEACHERS.test(all), 'a develop build shows its develop-only chrome in Settings: the check can see it');
    } else {
      for (const { name, text } of seen) {
        const hit = NOT_FOR_TEACHERS.exec(text);
        check(!hit, `Settings → ${name} has no develop-only chrome${hit ? ` (says "${hit[0]}")` : ''}`);
      }
    }
    await page.keyboard.press('Escape');

    // A worksheet: the toolbar's ✦ AI door.
    await page.getByRole('button', { name: 'New worksheet', exact: true }).click();
    const create = page.getByRole('dialog');
    await create.getByRole('radio', { name: /^Classroom worksheet/ }).click();
    await create.getByLabel('Name', { exact: true }).fill('Leak check');
    await page.getByRole('button', { name: /Create worksheet/ }).click();
    await page.locator('#print-root .paper').first().waitFor({ timeout: 20_000 });
    const door = page.locator('[data-ai-door]').first();
    await door.waitFor({ timeout: 10_000 });
    const doorText = (await door.innerText()).trim();
    check(/\bAI\b/.test(doorText), `the toolbar has the AI door, worded "${doorText}" (a build with the AI hidden says Check)`);
    check(errors.length === 0, `no uncaught page errors${errors.length ? `: ${errors[0]}` : ''}`);
    if (refused.length) console.log(`  (${refused.length} requests to other hosts were refused, as intended, e.g. ${refused[0]})`);
  } finally {
    await browser.close();
    server.close();
  }
}

if (has('browser')) {
  try {
    await browserWalk();
  } catch (error) {
    check(false, `the browser walk stopped: ${error.message.split('\n')[0]}`);
  }
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
