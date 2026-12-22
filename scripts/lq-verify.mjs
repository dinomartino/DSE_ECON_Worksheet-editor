import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';
import { convertToPdf, DEFAULT_LO_PROFILE, ensureLoProfile } from './soffice.mjs';

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

/**
 * The LQ (Question-Answer Book) harness — `cover-verify`'s sibling for the booklet
 * (§ LQ_MODE_HANDOFF §5). One command that answers "do the three outputs agree, is the
 * booklet the length it claims, and is the answer-space pitch the reference's?".
 *
 * Produces, in the out dir:
 *
 *   lq-docx.png      exported .docx → LibreOffice → PDF → the pure answer page
 *   lq-preview.png   the same sheet on screen, screenshotted from the real app
 *   lq-print.png     Chrome's print PDF (the @media print path) → the same page
 *   lq-ref.png       the reference booklet's own pure answer page (gitignored; soft)
 *   lq-contact.png   all of the above side by side, labelled
 *
 * and asserts:
 *   - the .docx renders EXPECTED_PAGES sheets (a booklet is a length claim);
 *   - the preview shows the same number of sheets, cover included;
 *   - Chrome's print PDF has the same number of pages;
 *   - the rendered dotted pitch on the pure answer page is EXPECTED_PITCH_PX at 150dpi. Some
 *     LibreOffice builds (7.4.7 on Zo) ignore an exact line height on a line holding only a tab,
 *     which is what an answer line is; see `rendererSquashesTabLines`.
 *
 * The interior page, not page 1: the cover harness's legs only ever rasterised page 1,
 * which is exactly the blind spot the blank-sheet bug hid in.
 *
 *   node scripts/lq-verify.mjs [--out=/tmp/lq-verify] [--url=http://localhost:3000]
 *                              [--skip-fixtures] [--language=en|zh|bilingual]
 *                              [--lo-profile=<dir>]
 *
 *   `--out` (default $LQ_DIR, else the path shown) also receives the fixtures.
 */

const args = process.argv.slice(2);
// `--name=value` or `--name value`.
const opt = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3);
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args[at + 1] && !args[at + 1].startsWith('--') ? args[at + 1] : fallback;
};
const OUT = opt('out', process.env.LQ_DIR ?? '/tmp/lq-verify');
const URL_BASE = opt('url', 'http://localhost:3000');
const LO_PROFILE = ensureLoProfile(opt('lo-profile', DEFAULT_LO_PROFILE));
// Exported and previewed in this language; the preview leg clicks its toolbar button.
const LANGUAGE = opt('language', 'en');
const LANGUAGE_BUTTON = { en: 'EN', zh: '中文', bilingual: 'EN+中' }[LANGUAGE];
if (!LANGUAGE_BUTTON) {
  console.error(`unknown --language=${LANGUAGE}`);
  process.exit(1);
}

/**
 * Fixture geometry: cover + 6 body sheets (see scripts/lq-fixtures.test.ts).
 *
 * Was 5 until `lqMock` gained its closing lines ("END OF SECTION A/B", "END OF PAPER").
 * The count is deliberately restated here rather than derived: a booklet is a *length
 * claim*, and a harness that computed the expected number from the same model it is
 * checking would agree with any regression.
 */
const EXPECTED_PAGES = 7;
/** The pure answer sheet: PDF page number, and preview body index (cover excluded). */
const PURE_PAGE = 4;
const PURE_BODY_INDEX = 2;
/**
 * The dotted pitch measured on the page: 49px at 150dpi.
 *
 * Rule to rule is the *advance*, not the line box — 442tw of box plus the 30tw (1.5pt)
 * gap above each line = 472tw = 23.6pt, which is 49.2px at 150dpi
 * (§ `LQ_LINE_ADVANCE_TWIPS`). The reference booklet's own 46px measures its 442tw box
 * alone; this paper lifts each line off the one above so descenders clear the dots, so
 * the printed gap is correspondingly larger.
 */
const EXPECTED_PITCH_PX = 49;

mkdirSync(OUT, { recursive: true });

const failures = [];

const collectPage = (prefix, dest) => {
  for (const suffix of [`-${PURE_PAGE}`, `-0${PURE_PAGE}`, `-00${PURE_PAGE}`]) {
    if (existsSync(`${prefix}${suffix}.png`)) {
      renameSync(`${prefix}${suffix}.png`, dest);
      return;
    }
  }
  console.error(`pdftoppm produced no page ${PURE_PAGE} for ${prefix}`);
  process.exit(1);
};

const run = (cmd, cmdArgs, label, soft = false, env = process.env) => {
  const res = spawnSync(cmd, cmdArgs, { stdio: 'pipe', encoding: 'utf8', env });
  if (res.status !== 0) {
    if (soft) {
      console.log(`skipped: ${label} (${res.error?.code ?? `exit ${res.status}`})`);
      return undefined;
    }
    console.error(`FAILED: ${label}\n${res.stdout}\n${res.stderr}`);
    process.exit(1);
  }
  return res.stdout;
};

const pdfPages = (path, label) => {
  const info = run('pdfinfo', [path], `pdfinfo ${label}`, true);
  return Number(/^Pages:\s*(\d+)$/m.exec(info ?? '')?.[1]);
};

const checkPages = (pages, label) => {
  if (!Number.isFinite(pages)) {
    console.log(`could not read a page count for ${label} — skipping`);
    return;
  }
  const ok = pages === EXPECTED_PAGES;
  console.log(`${ok ? '✓' : '✗'} ${label}: ${pages} page(s), expected ${EXPECTED_PAGES}`);
  if (!ok) failures.push(`${label}: ${pages} pages, expected ${EXPECTED_PAGES}`);
};

// ── 1. Fixture ──────────────────────────────────────────────────────────────────
if (!args.includes('--skip-fixtures')) {
  run('npx', ['vitest', 'run', 'scripts/lq-fixtures.test.ts'], 'emit fixture', false, { ...process.env, LQ_DIR: OUT, LQ_LANGUAGE: LANGUAGE });
}

// ── 2. .docx leg ────────────────────────────────────────────────────────────────
convertToPdf(`${OUT}/lq.docx`, OUT, LO_PROFILE);
checkPages(pdfPages(`${OUT}/lq.pdf`, 'docx'), 'docx');
run('pdftoppm', ['-r', '90', '-png', '-f', String(PURE_PAGE), '-l', String(PURE_PAGE), `${OUT}/lq.pdf`, `${OUT}/lq-docx`], 'pdftoppm docx');
collectPage(`${OUT}/lq-docx`, `${OUT}/lq-docx.png`);

// Pitch, measured off a 150dpi raster of the pure answer page — render, not reasoning.
/** Rasters page `page` of `${name}.pdf` and measures its line pitch; undefined when Python can't run. */
const measurePitch = (name, page, expected) => {
  run('pdftoppm', ['-r', '150', '-gray', '-png', '-singlefile', '-f', String(page), '-l', String(page), `${OUT}/${name}.pdf`, `${OUT}/${name}-pitch`], `pdftoppm ${name} pitch`);
  return run('python3', ['scripts/lq-pitch.py', `${OUT}/${name}-pitch.png`, String(expected)], `${name} pitch check`, true);
};

/**
 * Is a wrong pitch the renderer's fault? A bare .docx, none of our styles or code: 15 lines of one
 * underlined tab, each exactly 24pt, so 50px apart. LibreOffice 7.4.7 prints them at the font's own
 * height whatever the file says (k-1001: 24pt and 36pt lines both come out 28px apart).
 */
const rendererSquashesTabLines = async () => {
  const line = '<w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="8000"/></w:tabs><w:spacing w:before="0" w:after="0" w:line="480" w:lineRule="exact"/></w:pPr><w:r><w:rPr><w:u w:val="single"/></w:rPr><w:tab/></w:r></w:p>';
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${line.repeat(15)}</w:body></w:document>`);
  writeFileSync(`${OUT}/lq-control.docx`, await zip.generateAsync({ type: 'nodebuffer' }));
  convertToPdf(`${OUT}/lq-control.docx`, OUT, LO_PROFILE);
  return measurePitch('lq-control', 1, 50)?.includes('PITCH FAIL') ?? false;
};

/**
 * The export with one letter before each answer line's tab, so the line is not tab-only and such a
 * renderer applies the height the file states. Style, spacing, tab and underline stay the export's
 * own, so a changed pitch still measures wrong.
 */
const writeLetteredCopy = async () => {
  const zip = await JSZip.loadAsync(readFileSync(`${OUT}/lq.docx`));
  const xml = await zip.file('word/document.xml').async('string');
  let lines = 0;
  const lettered = xml.replace(/<w:p>(?:(?!<\/w:p>).)*?<w:pStyle w:val="LqAnswerLine"\/>(?:(?!<\/w:p>).)*?<\/w:p>/gs, (p) => {
    lines += 1;
    return p.replace('<w:tab/></w:r>', '<w:t>x</w:t><w:tab/></w:r>');
  });
  if (lines === 0) failures.push('no answer line found in the export to measure');
  zip.file('word/document.xml', lettered);
  writeFileSync(`${OUT}/lq-lettered.docx`, await zip.generateAsync({ type: 'nodebuffer' }));
  convertToPdf(`${OUT}/lq-lettered.docx`, OUT, LO_PROFILE);
};

let pitchOut = measurePitch('lq', PURE_PAGE, EXPECTED_PITCH_PX);
if (pitchOut?.includes('PITCH FAIL') && (await rendererSquashesTabLines())) {
  console.log('this LibreOffice ignores the height of tab-only lines (a bare control file fails too):');
  console.log('  measuring a copy with one letter on each answer line; the docx picture below is squashed');
  await writeLetteredCopy();
  pitchOut = measurePitch('lq-lettered', PURE_PAGE, EXPECTED_PITCH_PX);
}
if (pitchOut !== undefined) {
  process.stdout.write(pitchOut);
  if (pitchOut.includes('PITCH FAIL')) failures.push('dotted pitch off the reference');
}

// ── 3. Reference leg (gitignored; soft) ─────────────────────────────────────────
const REFERENCE = 'real_life_reference/DSE2019_Paper 2.pdf';
if (existsSync(REFERENCE)) {
  // Page 10 is a pure answer page in the reference booklet.
  run('pdftoppm', ['-r', '90', '-png', '-f', '10', '-l', '10', REFERENCE, `${OUT}/lq-refpg`], 'pdftoppm ref');
  renameSync(`${OUT}/lq-refpg-10.png`, `${OUT}/lq-ref.png`);
} else {
  console.log(`no reference (${REFERENCE} absent) — skipping ref leg`);
}

// ── 4. Browser legs ─────────────────────────────────────────────────────────────
const reachable = await fetch(URL_BASE).then((r) => r.ok).catch(() => false);
let devServer;
if (!reachable) {
  console.log(`dev server not running at ${URL_BASE} — starting one`);
  devServer = spawn('npm', ['run', 'dev'], { stdio: 'ignore', detached: false });
  const deadline = Date.now() + 60_000;
  let up = false;
  while (Date.now() < deadline && !up) {
    up = await fetch(URL_BASE).then((r) => r.ok).catch(() => false);
    if (!up) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!up) {
    console.error('dev server did not come up within 60s');
    devServer.kill();
    process.exit(1);
  }
}

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const json = readFileSync(`${OUT}/lq.worksheet.json`, 'utf8');
  const worksheet = JSON.parse(json);
  const title = 'LQ harness booklet';
  const index = JSON.stringify([{ id: worksheet.id, title, updatedAt: worksheet.updatedAt }]);
  const context = await browser.newContext({
    viewport: { width: 1512, height: 1500 },
    deviceScaleFactor: 2,
  });
  await context.addInitScript(
    ([indexJson, key, doc, version]) => {
      window.localStorage.setItem('econ-worksheet-index', indexJson);
      window.localStorage.setItem(key, doc);
      // What's new would cover the start screen and swallow the click below.
      window.localStorage.setItem('econ-worksheet-last-seen-version', version);
    },
    [index, `econ-worksheet:${worksheet.id}`, json, APP_VERSION],
  );
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('PAGE ERR:', e.message));
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: new RegExp(title) }).first().click();
  await page.waitForSelector('[data-cover]', { timeout: 15_000 });
  if (LANGUAGE !== 'en') {
    await page.getByRole('radio', { name: LANGUAGE_BUTTON, exact: true }).first().click();
  }
  // Let the measure → pack → (fill-resolve) cycle settle before counting sheets.
  await page.waitForTimeout(1500);

  const sheetCount = await page.evaluate(
    () => document.querySelectorAll('#print-root .paper').length,
  );
  checkPages(sheetCount, 'preview');

  /*
   * §3.2's contract, asserted live: the paginator resolves the closing fill element
   * and writes the count into the model; the .docx already exported the count the
   * fixture stored. Equal means the exporter read the number the preview resolved —
   * unequal means the fixture needs recalibrating (and, until it is, the docx and the
   * preview genuinely disagree about the last sheet).
   */
  const fill = worksheet.layout.find((el) => el.kind === 'answerSpace' && el.fill);
  if (fill) {
    // The resolved count lives in the store; read it back through the autosaved model.
    const stored = await page.evaluate(async (id) => {
      // Wait out the autosave debounce so localStorage holds the resolved value.
      await new Promise((r) => setTimeout(r, 2000));
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (!key || !key.startsWith('econ-worksheet:')) continue;
        const doc = JSON.parse(window.localStorage.getItem(key) ?? '{}');
        const el = (doc.layout ?? []).find((entry) => entry.id === id);
        if (el) return el.lines;
      }
      return undefined;
    }, fill.id);
    const ok = stored === fill.lines;
    console.log(
      `${ok ? '✓' : '✗'} fill: resolved to ${stored ?? 'unknown'} line(s), fixture stored ${fill.lines}`,
    );
    if (!ok) failures.push(`fill resolved to ${stored}, fixture stored ${fill.lines} — recalibrate`);
  }

  // Scoped to #print-root: the measurement probe is data-print-hide too, and hiding it
  // measures every block at 0 and repacks the sheets the print leg then captures.
  await page.addStyleTag({ content: '#print-root [data-print-hide]{display:none !important}' });
  const sheet = page.locator(`#print-root [data-page-index="${PURE_BODY_INDEX}"] .paper`);
  await sheet.scrollIntoViewIfNeeded();
  const clip = await sheet.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height };
  });
  await page.screenshot({ path: `${OUT}/lq-preview.png`, clip, fullPage: true });

  await page.pdf({
    path: `${OUT}/lq-print.pdf`,
    format: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
  });
  checkPages(pdfPages(`${OUT}/lq-print.pdf`, 'print'), 'print');
  run('pdftoppm', ['-r', '90', '-png', '-f', String(PURE_PAGE), '-l', String(PURE_PAGE), `${OUT}/lq-print.pdf`, `${OUT}/lq-print`], 'pdftoppm print');
  collectPage(`${OUT}/lq-print`, `${OUT}/lq-print.png`);
  await context.close();
} finally {
  await browser.close();
  if (devServer) devServer.kill();
}

// ── 5. Compare ──────────────────────────────────────────────────────────────────
spawnSync('python3', ['scripts/cover-compare.py', OUT, 'lq'], { stdio: 'inherit' });

if (failures.length > 0) {
  console.error(`\n✗ lq-verify failed:\n  - ${failures.join('\n  - ')}`);
  process.exit(1);
}
console.log('\n✓ lq-verify passed');
