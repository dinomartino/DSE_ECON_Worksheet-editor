#!/usr/bin/env node
// Static server for the stage: /film/ → scripts/film4, /assets/ → the footage store (paths.mjs). It remembers what was asked for and
// not found (`missing`), so a check can say so.
//   node scripts/film4/tools/serve.mjs [--port=8124]   then open /film/stage/index.html?cut=hero (or cut=reels)
import http from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FILM_DIR, ASSETS } from '../paths.mjs';
import { parseFlags } from './common.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

const inside = (root, rel) => {
  const p = normalize(join(root, rel));
  return p === root || p.startsWith(root + sep) ? p : null;
};
const fileAt = (p) => {
  try {
    const st = statSync(p);
    return st.isFile() ? st : null;
  } catch {
    return null;
  }
};

/** Starts the server; resolves { url, port, missing, close }. */
export function serve({ port = 0, quiet = true } = {}) {
  const missing = new Set();
  const roots = [['/film/', FILM_DIR], ['/assets/', ASSETS]];
  const server = http.createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path === '/' || path === '/film' || path === '/film/') {
      res.writeHead(302, { Location: '/film/stage/index.html' });
      return res.end();
    }
    const root = roots.find(([prefix]) => path.startsWith(prefix));
    const p = root && inside(root[1], path.slice(root[0].length));
    const st = p && fileAt(p);
    if (!st) {
      if (root) missing.add(path);
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(p).toLowerCase()] ?? 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    createReadStream(p).pipe(res);
    if (!quiet) console.log(req.method, path);
  });
  server.keepAliveTimeout = 60_000;
  return new Promise((ok) => {
    server.listen(port, '127.0.0.1', () => {
      const p = server.address().port;
      ok({ url: `http://127.0.0.1:${p}`, port: p, missing, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { o } = parseFlags('node scripts/film4/tools/serve.mjs', 'the stage on a local port, to look at in a browser', { port: '<n> the port (default 8124)' }, undefined, { positional: 0 });
  const s = await serve({ port: Number(o.port ?? 8124), quiet: false });
  console.log(`stage: ${s.url}/film/stage/index.html`);
}
