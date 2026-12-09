import { chromium, webkit } from 'playwright-core';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startCspServer } from './csp-serve.mjs';

/**
 * The desktop CSP (k-0807) in WebKit (the engine of macOS's WKWebView) and Chromium (of
 * Windows' WebView2), against the built `out/` served with the header Tauri builds
 * (`scripts/csp-serve.mjs`).
 *
 * 1. The app still works: the inline boot scripts run (theme and splash), the start screen
 *    and a seeded worksheet render, diagrams' SVG previews show, pdf.js's worker starts,
 *    blob: and data: pictures load, and fetches to an https AI host or to Ollama on
 *    localhost are not refused by the policy. Nothing is reported blocked.
 * 2. The policy is strict where it matters: eval, an injected inline <script>, an inline
 *    event handler from injected HTML, a plain-http host, an <object> and an <iframe> are
 *    all refused.
 *
 *   npm run build && node scripts/csp-verify.mjs [--port=3191] [--engine=webkit|chromium]
 *
 * Exit code 1 when a step fails or anything in (1) is reported blocked. Not covered (needs
 * the real shell, so the Mac): Tauri's IPC (ipc: / http://ipc.localhost), the keychain,
 * print-to-PDF, the updater, the library folder, MCP.
 */

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const engines = arg('engine') ? [arg('engine')] : ['webkit', 'chromium'];
const server = await startCspServer({ port: Number(arg('port') ?? 3191), quiet: true });
console.log(`csp-verify: ${server.url}, header ${server.policy.length} bytes`);

const pdfWorker = (() => {
  const dir = join(process.cwd(), 'out/_next/static/media');
  const name = readdirSync(dir).find((f) => /^pdf\.worker\./.test(f));
  return name ? `/_next/static/media/${name}` : null;
})();

/**
 * Reports that are expected, each with its reason. Matched by the file's content, not its hashed
 * name. `is-generator-function` (a Node shim in the bundle) probes `Function("return function*()
 * {}")` inside try/catch at load; refused, it takes its fallback. It is also this run's proof that
 * eval is refused in the page: Playwright's own evaluate() is exempt from the page's CSP.
 */
const EVAL_PROBE = 'try{return Function("return function*() {}")()}catch';
const chunkDir = join(process.cwd(), 'out/_next/static/chunks');
const evalProbeChunks = readdirSync(chunkDir).filter((f) => f.endsWith('.js') && readFileSync(join(chunkDir, f), 'utf8').includes(EVAL_PROBE));
const expected = (r) => r.blocked === 'eval' && evalProbeChunks.some((f) => String(r.source).endsWith(`/${f}`));

let failed = 0;
const check = (ok, label) => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}`);
  if (!ok) failed += 1;
};

for (const engine of engines) {
  console.log(`\n${engine}`);
  const browser = await (engine === 'webkit' ? webkit : chromium).launch(engine === 'chromium' ? { channel: 'chrome' } : {});
  // --bypass: the same run with the page's CSP ignored, to tell a policy failure from one that
  // happens without it.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, bypassCSP: process.argv.includes('--bypass') });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && process.argv.includes('--verbose')) console.log(`    console: ${m.text()}`); });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fetch(`${server.url}/__csp-reports`, { method: 'DELETE' });

  // ── 1. The app works ──────────────────────────────────────────────────────
  await page.goto(server.url, { waitUntil: 'load' });
  const newWorksheet = page.getByRole('button', { name: 'New worksheet', exact: true });
  await newWorksheet.waitFor({ timeout: 30_000 });
  const boot = await page.evaluate(() => ({ theme: document.documentElement.dataset.theme ?? null, scheme: document.documentElement.dataset.scheme ?? null }));
  check(boot.theme !== null && boot.scheme !== null, `inline boot script ran (data-theme=${boot.theme})`);

  const dialog = page.getByRole('dialog');
  await newWorksheet.click();
  await dialog.getByRole('radio', { name: /^Classroom worksheet/ }).click();
  await dialog.getByLabel('Name', { exact: true }).fill('CSP check');
  await page.getByRole('button', { name: /Create worksheet/ }).click();
  await page.locator('#print-root .paper').first().waitFor({ timeout: 20_000 });
  const hint = page.getByRole('button', { name: 'Dismiss hint' });
  if (await hint.count()) await hint.click();
  const rail = page.getByRole('navigation', { name: 'Add to worksheet' });
  const add = async (group, item, choice) => {
    await rail.getByRole('button', { name: new RegExp(`^${group}`) }).click();
    await page.getByRole('menuitem', { name: item }).first().click();
    if (choice) await page.getByRole('menuitem', { name: choice }).first().click();
    await page.waitForTimeout(300);
  };
  await add('Question', /^Multiple Choice/);
  await add('Question', /^Structured/);
  await add('Insert', /^Answer lines/, /^Ruled lines/);
  check(await page.locator('#print-root .paper').count() > 0, 'worksheet renders with questions');

  // The .docx, the load-bearing output, built in the page (JSZip and its shims). WebKit only:
  // in Zo's headless Chrome the dialog's Export click starts nothing even with the CSP bypassed
  // (--bypass), so a Chromium result here would say nothing about the policy.
  if (engine === 'webkit') {
    await page.getByRole('button', { name: 'Export…' }).first().click();
    const exportDialog = page.getByRole('dialog');
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      exportDialog.getByRole('button', { name: /^Export \.docx/ }).click({ timeout: 20_000 }),
    ]);
    const docx = readFileSync(await download.path());
    check(docx.subarray(0, 2).toString() === 'PK' && docx.includes('word/document.xml'), `.docx exports (${download.suggestedFilename()}, ${docx.length} bytes)`);
    const close = exportDialog.getByRole('button', { name: /^(Done|Cancel)$/ });
    if (await close.count()) await close.first().click();
    else await page.keyboard.press('Escape');
  }

  // A PDF import, start to review: pdf.js on its main-thread fallback (the worker can't start in
  // the shell, see below), the reader and the review's HTML preview.
  {
    const { makePdf } = await import('../src/import/fixtures/pdfWriter.ts');
    const pdf = Buffer.from(makePdf([{ texts: [
      { text: '1. Which of the following raises the price of tea?', x: 60, y: 760, size: 11 },
      { text: 'A. A rise in supply', x: 80, y: 740, size: 11 },
      { text: 'B. A fall in demand', x: 80, y: 725, size: 11 },
      { text: 'C. A rise in demand', x: 80, y: 710, size: 11 },
      { text: 'D. A price ceiling', x: 80, y: 695, size: 11 },
    ] }], { title: 'CSP check' }));
    await page.getByRole('button', { name: /^Back|Home|Worksheets/ }).first().click({ timeout: 5000 }).catch(() => page.goto(server.url));
    await page.getByRole('button', { name: 'New worksheet', exact: true }).waitFor({ timeout: 20_000 });
    await page.locator('input[type=file][accept*=".pdf"]').first().setInputFiles({ name: 'csp-check.pdf', mimeType: 'application/pdf', buffer: pdf });
    const read = await page.getByText('Which of the following raises the price of tea?').first().waitFor({ timeout: 60_000 }).then(() => true, () => false);
    if (!read) await page.screenshot({ path: `/tmp/csp-verify-${engine}-pdf.png` });
    check(read, 'a PDF imports and its text reaches the review');
    await page.keyboard.press('Escape');
  }

  // Pictures as the app makes them: a data: URL and a blob: URL in an <img>.
  const pictures = await page.evaluate(async () => {
    const load = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(true); i.onerror = () => ok(false); i.src = src; });
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';
    const bytes = Uint8Array.from(atob(png.split(',')[1]), (c) => c.charCodeAt(0));
    const blob = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
    return { data: await load(png), blob: await load(blob) };
  });
  check(pictures.data && pictures.blob, 'data: and blob: pictures load');

  // An SVG rendered through innerHTML, as the diagram previews do.
  const svgShown = await page.evaluate(() => {
    const host = document.createElement('div');
    host.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20" style="display:block"><text x="2" y="15" font-family="serif">P</text></svg>';
    document.body.appendChild(host);
    const box = host.querySelector('svg').getBoundingClientRect();
    host.remove();
    return box.width === 40;
  });
  check(svgShown, 'SVG markup with a style attribute renders');

  // pdf.js's worker: the policy must not be what stops it. Turbopack names the file `.ts`, which
  // Tauri (and so csp-serve) serves as text/html, so a module worker can't start in the shell
  // with or without a CSP and pdf.js parses on the main thread (docs/design/paste-import.md).
  // Only a worker-src / script-src report would be this policy's fault.
  const errorsBeforeWorker = errors.length;
  if (pdfWorker) {
    const worker = await page.evaluate((url) => new Promise((ok) => {
      try {
        const w = new Worker(url, { type: 'module' });
        const t = setTimeout(() => { w.terminate(); ok('started'); }, 1500);
        w.onerror = () => { clearTimeout(t); ok('failed to start'); };
      } catch (e) { ok(`threw: ${e.message}`); }
    }), pdfWorker);
    await page.waitForTimeout(300);
    const workerReports = (await (await fetch(`${server.url}/__csp-reports`)).json()).filter((r) => String(r.blocked).includes('pdf.worker'));
    // The raw `.ts` source it gets fails as a module ("…pdf.worker.min.mjs does not resolve"): the
    // probe's own error, not the app's, so it is not counted below.
    errors.splice(errorsBeforeWorker);
    check(workerReports.length === 0, `pdf.js worker not refused by the policy (it ${worker}; as without a CSP)`);
  } else check(false, 'pdf.js worker file found in out/_next/static/media');

  // Requests the app makes: a policy refusal throws at once and files a report; a host
  // that is unreachable from here fails later without one. Only the report counts.
  await page.evaluate(async () => {
    const tryFetch = (u) => fetch(u, { method: 'GET', mode: 'cors' }).catch(() => null);
    await Promise.all([
      tryFetch('https://generativelanguage.googleapis.com/v1beta/models'),
      tryFetch('https://dseconmentor.com/api/app/v1/ai/credits'),
      tryFetch('https://raw.githubusercontent.com/dinomartino/dse-econ-question-bank/main/latest.json'),
      tryFetch('http://localhost:11434/v1/models'),
      tryFetch('http://127.0.0.1:11434/v1/models'),
    ]);
  });
  await page.waitForTimeout(800);
  const allReports = await (await fetch(`${server.url}/__csp-reports`)).json();
  const appReports = allReports.filter((r) => !expected(r));
  check(evalProbeChunks.length === 0 || allReports.some(expected), `eval refused in the page (the bundle's own try/catch probe was reported${evalProbeChunks.length ? '' : ': probe not in this build, not checked'})`);
  check(appReports.length === 0, `nothing the app does is blocked${appReports.length ? `: ${JSON.stringify(appReports, null, 1)}` : ''}`);
  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);

  // ── 2. The policy refuses what an injected payload would try ──────────────
  await fetch(`${server.url}/__csp-reports`, { method: 'DELETE' });
  const strict = await page.evaluate(async () => {
    const out = {};
    window.__cspRan = [];
    const s = document.createElement('script');
    s.textContent = 'window.__cspRan.push("inline")';
    document.body.appendChild(s);
    const holder = document.createElement('div');
    holder.innerHTML = '<img src="data:," onerror="window.__cspRan.push(\'handler\')">';
    document.body.appendChild(holder);
    const ext = document.createElement('script');
    ext.src = 'https://cdn.jsdelivr.net/npm/nanoid/index.browser.js';
    document.body.appendChild(ext);
    await new Promise((ok) => setTimeout(ok, 500));
    out.ran = window.__cspRan.join(',') || 'none';
    out.http = await fetch('http://example.com/').then(() => 'allowed', () => 'blocked');
    const frame = document.createElement('iframe');
    frame.src = 'https://example.com/';
    document.body.appendChild(frame);
    const obj = document.createElement('object');
    obj.data = 'data:text/html,<p>x</p>';
    document.body.appendChild(obj);
    await new Promise((ok) => setTimeout(ok, 500));
    return out;
  });
  check(strict.ran === 'none', `injected inline script and onerror handler did not run (${strict.ran})`);
  check(strict.http === 'blocked', `plain-http host refused (${strict.http})`);
  await page.waitForTimeout(500);
  const refused = await (await fetch(`${server.url}/__csp-reports`)).json();
  const dirs = new Set(refused.map((r) => r.directive));
  for (const d of ['script-src', 'connect-src', 'frame-src', 'object-src']) {
    check([...dirs].some((x) => x?.startsWith(d) || (d === 'script-src' && x?.startsWith('script-src'))), `a report for ${d}`);
  }

  await browser.close();
}

await server.close();
console.log(failed ? `\ncsp-verify: ${failed} failed` : '\ncsp-verify: all passed');
process.exit(failed ? 1 : 0);
