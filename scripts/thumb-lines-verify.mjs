import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright-core';
import sharp from 'sharp';

/**
 * Every page rail thumbnail is a true scaled copy of its page (k-0976).
 *
 * The rail clones each sheet and shrinks it about 0.16× with a transform. Before the fix
 * a 1px dotted answer line came out a third of a device pixel wide; the engine dropped
 * most of them (WebKit on the Mac) or left a few faint dots (Chromium), so a question
 * with eleven lines showed two or three. `src/components/editor/thumbHairlines.ts` now
 * repaints such hairlines in the clone at one device pixel without moving anything.
 *
 * On `test-fixtures/manual/thumb-answer-lines.json` (a no-part LQ with 11 lines; parts
 * (a)/(b) with (i)/(ii); a table; a diagram; a question cut across pages 3–4) plus a
 * watermark, for Chromium and WebKit, English interface + English paper and 中文
 * interface + 中文 paper, this checks per page:
 *
 *  1. layout: the thumbnail has the page's ruled edges (answer rows, table rules), its
 *     questions, figures and watermark, the same number of each, every one at the same
 *     place as a share of the sheet (within 0.25%);
 *  2. pixels: in a screenshot of the card, every answer row is visibly drawn — the
 *     darkest pixel row at the line's place averages darker than `VISIBLE_LUMA`.
 *
 *   node scripts/thumb-lines-verify.mjs [--url=http://localhost:3000] [--out=/tmp/thumb-lines-verify]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const OUT = opt('out', '/tmp/thumb-lines-verify');
const URL_BASE = opt('url', 'http://localhost:3000');
mkdirSync(OUT, { recursive: true });

/** Position tolerance, as a share of the sheet's height or width. */
const TOLERANCE = 0.0025;
/**
 * An answer row counts as drawn when the darkest pixel row at its place averages below
 * this (0 black … 255 white) across the middle of the line. Measured at 2× on this
 * fixture: before the fix Chromium's rows averaged 205–234 and WebKit's 222–250; after,
 * 111–191 in both.
 */
const VISIBLE_LUMA = 200;

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const doc = JSON.parse(readFileSync(new URL('../test-fixtures/manual/thumb-answer-lines.json', import.meta.url), 'utf8'));

// A text watermark drawn as a picture, as Setup → Watermark makes one.
const markPng = await sharp(
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="160"><text x="300" y="110" font-size="96" text-anchor="middle" font-family="serif" fill="#555">SAMPLE</text></svg>',
  ),
)
  .png()
  .toBuffer();
doc.watermark = { on: true, src: `data:image/png;base64,${markPng.toString('base64')}`, widthPx: 600, heightPx: 160, opacity: 0.35, fit: 'margins' };
const docText = JSON.stringify(doc);

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

/**
 * Runs in the page: for a sheet (`.paper`) and the box positions are measured against,
 * what the thumbnail must reproduce. `skip` drops what the clone strips on purpose.
 */
function measure(sheetSel) {
  const STRIPPED = '[data-print-hide]:not([data-bank-ghost]), [contenteditable], textarea';
  const sheet = document.querySelector(sheetSel);
  if (!sheet) return null;
  const box = sheet.getBoundingClientRect();
  const fx = (x) => (x - box.left) / box.width;
  const fy = (y) => (y - box.top) / box.height;
  const kept = (el) => !el.closest(STRIPPED) || el.closest('[data-bank-ghost]');
  const edges = [];
  for (const el of sheet.querySelectorAll('*')) {
    if (!kept(el)) continue;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    for (const side of ['top', 'bottom']) {
      const w = parseFloat(cs.getPropertyValue(`border-${side}-width`)) || 0;
      const style = cs.getPropertyValue(`border-${side}-style`);
      if (w <= 0 || style === 'none' || style === 'hidden') continue;
      edges.push({
        side,
        style,
        y: fy(side === 'top' ? r.top : r.bottom),
        x0: fx(r.left),
        x1: fx(r.right),
        answerRow: style === 'dotted' && el.children.length === 0 && r.width > box.width * 0.4,
      });
    }
  }
  const anchors = [...sheet.querySelectorAll('[data-question-id], [data-flow-id], img, svg:not(svg svg)')]
    .filter(kept)
    .map((el) => {
      const r = el.getBoundingClientRect();
      return { tag: el.tagName.toLowerCase(), y: fy(r.top), x: fx(r.left), h: r.height / box.height };
    });
  return { edges, anchors };
}

const ENGINES = [
  ['chromium', chromium, { channel: 'chrome' }],
  ['webkit', webkit, {}],
];
const RUNS = [
  { ui: 'en', paper: 'en', open: /Thumbnail answer lines/ },
  { ui: 'zh-HK', paper: 'zh', open: /Thumbnail answer lines/ },
];

for (const [engineName, engine, launch] of ENGINES) {
  const browser = await engine.launch(launch);
  try {
    for (const run of RUNS) {
      const tag = `${engineName}-${run.ui === 'en' ? 'en' : 'zh'}`;
      console.log(`\n— ${tag}`);
      const context = await browser.newContext({ viewport: { width: 1512, height: 950 }, deviceScaleFactor: 2 });
      await context.addInitScript(
        ([version, ui, paper, indexJson, key, body]) => {
          localStorage.setItem('econ-worksheet-last-seen-version', version);
          localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper }));
          localStorage.setItem('econ-worksheet-index', indexJson);
          localStorage.setItem(key, body);
        },
        [APP_VERSION, run.ui, run.paper, JSON.stringify([{ id: doc.id, title: doc.name, updatedAt: doc.updatedAt }]), `econ-worksheet:${doc.id}`, docText],
      );
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(URL_BASE, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: run.open }).first().click();
      await page.waitForSelector('#print-root .paper', { timeout: 90_000, state: 'attached' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(3500);

      const indices = await page.evaluate(() =>
        [...document.querySelectorAll('#print-root [data-page-index]')]
          .filter((w) => w.querySelector('.paper'))
          .map((w) => w.getAttribute('data-page-index')),
      );
      check(`[${tag}] the paper runs to 4 pages (Q3 cut across pages 3–4)`, indices.length === 4, `${indices.length} pages`);

      for (const index of indices) {
        // Measure, screenshot, measure again: a late font can still rewrap a table and the
        // rail re-clones after it, so a pair taken across a reflow is thrown away.
        const host = page.locator(`[data-thumb-page="${index}"]`);
        const sheetOf = `#print-root [data-page-index="${index}"] .paper`;
        const thumbOf = `[data-thumb-page="${index}"] .paper`;
        let pageSide;
        let thumbSide;
        let shot;
        let clip;
        for (let attempt = 0; attempt < 6; attempt += 1) {
          await host.scrollIntoViewIfNeeded();
          await page.waitForTimeout(400);
          pageSide = await page.evaluate(measure, sheetOf);
          thumbSide = await page.evaluate(measure, thumbOf);
          // An exact clip, in whole CSS px from the host's corner (an element shot rounds
          // its box outward, which skews every row by a pixel or two at the bottom).
          clip = await host.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return { x: Math.floor(r.left), y: Math.floor(r.top), width: Math.ceil(r.width), height: Math.ceil(r.height) };
          });
          shot = await page.screenshot({ clip });
          const again = await page.evaluate(measure, thumbOf);
          const pageAgain = await page.evaluate(measure, sheetOf);
          if (JSON.stringify(again) === JSON.stringify(thumbSide) && JSON.stringify(pageAgain) === JSON.stringify(pageSide)) break;
          await page.waitForTimeout(800);
        }
        const label = `[${tag}] page ${Number(index) + 1}`;
        if (!thumbSide) {
          check(`${label}: has a thumbnail`, false);
          continue;
        }
        const rows = pageSide.edges.filter((e) => e.answerRow);
        check(`${label}: ${rows.length} answer rows on the page`, rows.length > 0);
        // 1. Layout.
        const sameList = (name, a, b, keys) => {
          const off = a.length !== b.length ? `${a.length} on the page, ${b.length} in the thumbnail` : a
            .map((p, i) => keys.map((k) => Math.abs(p[k] - b[i][k])).reduce((m, d) => Math.max(m, d), 0))
            .map((d, i) => (d > TOLERANCE ? `#${i} off by ${(d * 100).toFixed(2)}%` : ''))
            .filter(Boolean)
            .join(', ');
          check(`${label}: ${name} match the page (${a.length})`, !off, off);
        };
        sameList('ruled edges', pageSide.edges, thumbSide.edges, ['y', 'x0', 'x1']);
        sameList('questions, figures and watermark', pageSide.anchors, thumbSide.anchors, ['y', 'x', 'h']);
        const tags = (list) => list.map((a) => a.tag).join(',');
        check(`${label}: the same kinds of anchor in the same order`, tags(pageSide.anchors) === tags(thumbSide.anchors), `${tags(pageSide.anchors)} | ${tags(thumbSide.anchors)}`);

        // 2. Pixels: each answer row shows in the card.
        writeFileSync(`${OUT}/${tag}-p${Number(index) + 1}.png`, shot);
        const { data, info } = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        // Rows as shares of the clone, placed on the screenshot by the clone's own box.
        const cloneBox = await page.evaluate((sel) => {
          const c = document.querySelector(sel).getBoundingClientRect();
          return { left: c.left, top: c.top, width: c.width, height: c.height };
        }, thumbOf);
        cloneBox.left -= clip.x;
        cloneBox.top -= clip.y;
        const px = info.width / clip.width;
        const luma = (x, y) => {
          const o = (y * info.width + x) * 3;
          return 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
        };
        const faint = [];
        rows.forEach((row, i) => {
          const y = Math.round((cloneBox.top + row.y * cloneBox.height) * px);
          const xa = Math.round((cloneBox.left + (row.x0 + (row.x1 - row.x0) * 0.1) * cloneBox.width) * px);
          const xb = Math.round((cloneBox.left + (row.x1 - (row.x1 - row.x0) * 0.1) * cloneBox.width) * px);
          let best = 255;
          for (let yy = Math.max(0, y - 3); yy <= Math.min(info.height - 1, y + 1); yy += 1) {
            let sum = 0;
            for (let x = xa; x < xb; x += 1) sum += luma(x, yy);
            best = Math.min(best, sum / Math.max(1, xb - xa));
          }
          if (!(best < VISIBLE_LUMA)) faint.push(`#${i + 1} ${best.toFixed(0)}`);
          row.luma = best;
        });
        const lumas = rows.map((r) => r.luma.toFixed(0)).join(' ');
        check(`${label}: every answer row is visible in the thumbnail (${lumas})`, faint.length === 0, `faint: ${faint.join(', ')}`);
      }
      await page.screenshot({ path: `${OUT}/${tag}.png` });
      check(`[${tag}] no page errors`, errors.length === 0, errors.join(' | '));
      await context.close();
    }
  } finally {
    await browser.close();
  }
}
console.log(`\n${failures === 0 ? 'all passed' : `${failures} failed`} · shots in ${OUT}`);
process.exit(failures === 0 ? 0 : 1);
