import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, existsSync, writeFileSync } from 'node:fs';
import { join, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Serves `out/` with the Content-Security-Policy the desktop app sends (k-0807), so the
 * policy can be tried in WebKit (WKWebView's engine) and Chromium (WebView2's) on Linux,
 * where the Tauri shell itself can't be built.
 *
 * The header is rebuilt the way tauri 2.11 does it (tauri-codegen `embedded_assets.rs` +
 * `context.rs`, tauri `manager/mod.rs`): the policy from `src-tauri/tauri.conf.json`
 * `app.security.csp`, plus, unless `dangerousDisableAssetCspModification` lists the
 * directive, `'self'` and a sha256 of every `.js` file in `out/` and of every non-empty
 * inline `<script>` of the HTML file being served on `script-src` (CRLF → LF first).
 * Tauri sends the header on HTML responses only, and looks a path up as itself, then
 * `<path>.html`, `<path>/index.html`, then `index.html`: both copied here.
 *
 * One addition the app does not have: `report-uri /__csp-report`, so every blocked load is
 * printed here and kept for `GET /__csp-reports` (`DELETE` clears them). `--json=<file>`
 * also writes them to a file on exit.
 *
 *   npm run build && node scripts/csp-serve.mjs [--port=3190] [--json=csp-reports.json] [--no-csp]
 *
 * `--no-csp` serves the same files the same way without the header: run a failing check against
 * both to tell a policy failure from one that happens anyway.
 *
 * Also importable: `startCspServer({ port })` → `{ url, reports, close, policy }`.
 */

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = join(ROOT, 'out');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.wasm': 'application/wasm',
  '.map': 'application/json', '.xml': 'application/xml', '.pdf': 'application/pdf',
};

const crlfToLf = (buf) => Buffer.from(buf.toString('latin1').replace(/\r\n?/g, '\n'), 'latin1');
const sha = (buf) => `'sha256-${createHash('sha256').update(crlfToLf(buf)).digest('base64')}'`;

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, files);
    else files.push(p);
  }
  return files;
}

/** `app.security` from tauri.conf.json, as a directive → sources map. */
export function readPolicy() {
  const security = JSON.parse(readFileSync(join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8')).app.security;
  const csp = security.csp;
  if (csp === null || csp === undefined) throw new Error('tauri.conf.json app.security.csp is null: nothing to serve');
  const map = new Map();
  const entries = typeof csp === 'string'
    ? csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const [k, ...v] = d.split(/\s+/); return [k, v]; })
    : Object.entries(csp).map(([k, v]) => [k, Array.isArray(v) ? v : String(v).split(/\s+/).filter(Boolean)]);
  for (const [k, v] of entries) map.set(k, [...v]);
  const disabled = security.dangerousDisableAssetCspModification ?? false;
  const canModify = (directive) => (Array.isArray(disabled) ? !disabled.includes(directive) : !disabled);
  return { map, canModify };
}

/** Inline scripts as tauri's `script:not(:empty)` sees them: raw text of a <script> with content. */
function inlineScripts(html) {
  const out = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (m[2].length > 0) out.push(Buffer.from(m[2], 'utf8'));
  }
  return out;
}

export function headerFor(html, { map, canModify }, jsHashes, reportUri) {
  const policy = new Map([...map].map(([k, v]) => [k, [...v]]));
  if (canModify('script-src')) {
    const hashes = [...jsHashes, ...inlineScripts(html).map(sha)];
    if (hashes.length) {
      const src = policy.get('script-src') ?? [];
      if (!src.includes("'self'")) src.push("'self'");
      src.push(...hashes);
      policy.set('script-src', src);
    }
  }
  if (reportUri) policy.set('report-uri', [reportUri]);
  return [...policy].map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
}

export async function startCspServer({ port = 3190, quiet = false, csp = true } = {}) {
  if (!existsSync(join(OUT, 'index.html'))) throw new Error('out/index.html missing: run `npm run build` first');
  const policy = readPolicy();
  const jsHashes = walk(OUT).filter((p) => ['.js', '.mjs'].includes(extname(p))).map((p) => sha(readFileSync(p)));
  const reports = [];

  const lookup = (path) => {
    const clean = decodeURIComponent(path.split(/[?#]/)[0]).replace(/\/+$/, '').replace(/^\/+/, '');
    const tries = clean ? [clean, `${clean}.html`, `${clean}/index.html`, 'index.html'] : ['index.html'];
    for (const t of tries) {
      const p = resolve(OUT, t);
      if (!p.startsWith(OUT + sep) && p !== OUT) continue;
      if (existsSync(p) && statSync(p).isFile()) return p;
    }
    return null;
  };

  const server = createServer((req, res) => {
    if (req.url === '/__csp-report' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        try {
          const r = JSON.parse(body)['csp-report'] ?? JSON.parse(body);
          const entry = { directive: r['effective-directive'] ?? r['violated-directive'], blocked: r['blocked-uri'], source: r['source-file'], line: r['line-number'], sample: r['script-sample'], page: r['document-uri'] };
          reports.push(entry);
          if (!quiet) console.log(`[csp] blocked ${entry.directive}: ${entry.blocked}${entry.source ? ` (${entry.source}:${entry.line})` : ''}${entry.sample ? ` «${entry.sample}»` : ''}`);
        } catch { /* not a report */ }
        res.writeHead(204).end();
      });
      return;
    }
    if (req.url === '/__csp-reports') {
      if (req.method === 'DELETE') reports.length = 0;
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(reports));
      return;
    }
    const file = lookup(req.url ?? '/');
    if (!file) { res.writeHead(404).end(); return; }
    const ext = extname(file);
    // Tauri's MimeType::parse falls back to text/html for an extension it doesn't know (e.g. the
    // pdf.js worker Turbopack names `.ts`), so do the same: a difference here would hide a failure.
    const headers = { 'content-type': MIME[ext] ?? 'text/html', 'cache-control': 'no-store' };
    const bytes = readFileSync(file);
    if (ext === '.html' && csp) headers['content-security-policy'] = headerFor(bytes.toString('utf8'), policy, jsHashes, '/__csp-report');
    res.writeHead(200, headers).end(bytes);
  });
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
  const indexHeader = headerFor(readFileSync(join(OUT, 'index.html'), 'utf8'), policy, jsHashes, null);
  return {
    url: `http://localhost:${port}`,
    reports,
    policy: indexHeader,
    close: () => new Promise((ok) => server.close(ok)),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
  const s = await startCspServer({ port: Number(arg('port') ?? 3190), csp: !process.argv.includes('--no-csp') });
  const shown = s.policy.replace(/ 'sha256-[^']+'/g, '').concat(`  (+ ${(s.policy.match(/'sha256-/g) ?? []).length} script hashes)`);
  console.log(process.argv.includes('--no-csp') ? `csp-serve: ${s.url} (no CSP)` : `csp-serve: ${s.url}\n  ${shown}\n  header length ${s.policy.length} bytes`);
  const json = arg('json');
  const finish = () => { if (json) writeFileSync(json, JSON.stringify(s.reports, null, 2)); process.exit(0); };
  process.on('SIGINT', finish);
  process.on('SIGTERM', finish);
}
