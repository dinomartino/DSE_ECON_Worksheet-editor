#!/usr/bin/env node
// Merges the capture phases (<scratch>/<phase>.stills.json) into stage/stills.js: every still's window box and the boxes inside it.
// The pictures stay in the footage store (git-ignored); the boxes are in the repo, so a scene never guesses a position.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRATCH = path.resolve(process.argv.find((a) => a.startsWith('--scratch='))?.slice(10) ?? process.env.FILM_SCRATCH ?? '/root/k1060-work/cap');
const out = {};
for (const phase of ['open', 'write', 'change', 'long', 'key', 'check', 'export']) {
  const file = path.join(SCRATCH, `${phase}.stills.json`);
  if (!fs.existsSync(file)) { console.log(`register: no ${phase} yet`); continue; }
  Object.assign(out, JSON.parse(fs.readFileSync(file, 'utf8')));
}
const round = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : Array.isArray(v) ? v.map(round) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v);
const body = Object.entries(out).map(([id, s]) => `  ${JSON.stringify(id)}: ${JSON.stringify(round(s))},`).join('\n');
fs.writeFileSync(path.join(HERE, '../stage/stills.js'), `// Written by capture/register.mjs: the stills of the real app and the boxes measured in them (CSS px of the window they were taken in).\nexport const STILLS = {\n${body}\n};\n`);
console.log(`register: ${Object.keys(out).length} stills → stage/stills.js`);
