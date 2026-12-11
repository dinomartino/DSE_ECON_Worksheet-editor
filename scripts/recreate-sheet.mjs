#!/usr/bin/env node
/**
 * Side-by-side sheet for a live ✦ Recreate as diagram run (k-0670): each picture beside the
 * copy the AI made (or why it made none), to judge by eye. Local only.
 *
 *   node scripts/recreate-sheet.mjs <figures dir> <eval out dir> [<sheet.png>]
 *
 * Reads `<figures dir>/png/<id>.png` and `<eval out>/summary.json` + `<id>.svg`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const [figures, evalOut, sheetArg] = process.argv.slice(2);
const sheet = sheetArg ?? path.join(evalOut, 'sheet.png');
const { results } = JSON.parse(readFileSync(path.join(evalOut, 'summary.json'), 'utf8'));
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
const rows = results
  .map((r) => {
    const png = path.join(figures, 'png', `${r.id}.png`);
    const img = existsSync(png) ? `<img src="data:image/png;base64,${readFileSync(png).toString('base64')}">` : '';
    const svgFile = path.join(evalOut, `${r.id}.svg`);
    const copy = existsSync(svgFile) ? readFileSync(svgFile, 'utf8') : `<p class="none">${esc(r.kind)} ${esc(r.drawable ?? r.error ?? r.skipped ?? '')}</p>`;
    const notes = (r.issues ?? []).map((i) => `<li>${esc(i.slice(0, 180))}</li>`).join('');
    return `<section><h3>${esc(r.id)} · ${esc(r.kind)} ${esc(r.status ?? '')} · ${esc(r.specKind ?? '')} · ${esc(r.charged)} cr · ${esc(r.what?.en ?? '')}</h3><div class="pair"><div>${img}</div><div>${copy}</div></div><ul>${notes}</ul></section>`;
  })
  .join('\n');
const html = `<html><head><style>body{font:12px system-ui;margin:12px;background:#fff;width:1100px}section{border-top:1px solid #ccc;padding:6px 0}h3{font-size:12px;margin:2px 0}.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px;align-items:center}.pair img,.pair svg{max-width:100%;max-height:330px;height:auto}.none{color:#a00;font-size:16px}ul{margin:2px 0;color:#844}</style></head><body>${rows}</body></html>`;
writeFileSync(sheet.replace(/\.png$/, '.html'), html);
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1130, height: 800 } });
await page.setContent(html);
await page.screenshot({ path: sheet, fullPage: true });
await browser.close();
console.log(sheet);
