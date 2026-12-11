import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';

/**
 * Prove in a real browser that a diagram inside an answer prints in the answer colour (u-bs1l),
 * as the answer's words and tables do (k-0638), on every backend, and that nothing else does:
 *
 *  - the paper: `src/test/corpus/v4-answer-blocks.json` (two diagrams in a part's answer, a
 *    sub-part's figure grid, an old model diagram, an answer photo), its answer colour set to
 *    green (2E7D32), plus a diagram in the question itself (`qdiagram`), which stays black;
 *  - screen: the Teacher view and the Marking scheme view draw the answer diagrams' lines green
 *    and the question's diagram black; the Suggested answers handout draws them black;
 *  - print PDF: Chrome's print of both views, each diagram's box on its sheet, by its pixels;
 *  - Word: the Teacher `.docx` and the Answer key `.docx` the real Export dialog writes, each
 *    diagram's PNG by its pixels;
 *  - Copy for Word: the question's "Copy for Word" on the clipboard, each diagram's PNG.
 *
 * A picture counts as green when its dark pixels are mostly green and as black when mostly
 * black; the red answer layer and grey shading count as neither.
 *
 *   node scripts/answer-diagram-colour-verify.mjs [--out=/tmp/answer-diagram-colour] [--port=3640]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome and poppler (pdftoppm).
 * The IR and SVG rules are `src/model/answerOnPage.test.ts` and `src/render/diagram.test.ts`.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const OUT = opt('out', '/tmp/answer-diagram-colour');
const PORT = opt('port', '3640');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Answer diagram colour';
const GREEN = '2E7D32';

/** The corpus with a green answer colour and a diagram of the question's own (every id suffixed). */
function paper(preset) {
  const doc = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
  doc.id = `answer-diagram-colour-${preset}`;
  doc.answerColor = GREEN;
  doc.answerKeyLayout = { preset };
  const question = doc.questions.find((q) => q.id === 'ab014');
  const source = question.parts[0].answerBlocks.find((block) => block.id === 'ab026');
  const copy = JSON.parse(JSON.stringify(source), (key, value) => (key === 'id' && typeof value === 'string' ? `${value}-q` : value));
  copy.id = 'qdiagram';
  question.blocks.push(copy);
  return doc;
}

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// --- the dev server --------------------------------------------------------------------

const serving = () => fetch(URL_BASE).then((r) => r.ok).catch(() => false);
let devServer;
const stopServer = () => {
  if (devServer?.pid) {
    try {
      process.kill(-devServer.pid, 'SIGTERM');
    } catch {
      devServer.kill();
    }
  }
};
if (!(await serving())) {
  console.log(`dev server not running at ${URL_BASE} — starting one`);
  devServer = spawn('npx', ['next', 'dev', '-p', PORT], { stdio: 'ignore', detached: true });
  const deadline = Date.now() + 180_000;
  let up = false;
  while (Date.now() < deadline && !up) {
    up = await serving();
    if (!up) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!up) {
    console.error('dev server did not come up within 180s');
    stopServer();
    process.exit(1);
  }
}

// --- pixels ------------------------------------------------------------------------------

/**
 * Classify a picture (data URL) in the page, optionally a box of it: its dark pixels, and how
 * many are green, black, or other (the red layer, shading). 'green' / 'black' when one of the
 * two holds 80% of the dark pixels, else 'mixed'.
 */
async function classify(page, src, box) {
  const counts = await page.evaluate(
    async ([url, clip]) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const [x, y, w, h] = clip ?? [0, 0, image.naturalWidth, image.naturalHeight];
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w));
      canvas.height = Math.max(1, Math.round(h));
      const context = canvas.getContext('2d');
      context.drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height);
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let green = 0;
      let black = 0;
      let other = 0;
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
        if (a < 128 || r + g + b > 450) continue;
        if (g > r + 30 && g > b + 30) green += 1;
        else if (Math.max(r, g, b) < 90 && Math.max(r, g, b) - Math.min(r, g, b) < 25) black += 1;
        else other += 1;
      }
      return { green, black, other };
    },
    [src, box],
  );
  const dark = counts.green + counts.black;
  const verdict = dark < 30 ? 'empty' : counts.green >= 0.8 * dark ? 'green' : counts.black >= 0.8 * dark ? 'black' : 'mixed';
  return { verdict, ...counts };
}

const dataUrl = (bytes, type = 'image/png') => `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;

// --- the browser ------------------------------------------------------------------------

const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

/** A page with `doc` open in the editor, interface in English, paper in English. */
async function open(doc) {
  const context = await browser.newContext({ viewport: { width: 1512, height: 1000 }, acceptDownloads: true, deviceScaleFactor: 1 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL_BASE });
  await context.addInitScript(
    ([version, index, key, body]) => {
      if (!localStorage.getItem(key)) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'en', paper: 'en' }));
        localStorage.setItem('econ-worksheet-index', index);
        localStorage.setItem(key, body);
      }
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]), `econ-worksheet:${doc.id}`, JSON.stringify(doc)],
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  return { context, page, errors };
}

/** Switch the page to a view by its radio's name, and wait for it to settle. */
async function view(page, name) {
  await page.getByRole('radio', { name, exact: true }).first().click();
  if (name === 'Marking scheme') await page.waitForSelector('#print-root[data-answer-key] .paper', { timeout: 30_000 });
  await page.waitForTimeout(2500);
}

/** Each diagram on the page by block id: its sheet, its box on that sheet, and its first line's stroke. */
const diagramsOnPage = (page) =>
  page.evaluate(() => {
    const sheets = [...document.querySelectorAll('#print-root .paper')];
    const found = {};
    for (const svg of document.querySelectorAll('#print-root [data-figure-block] svg')) {
      const owner = svg.closest('[data-figure-block]');
      const id = owner.getAttribute('data-figure-block');
      if (found[id]) continue;
      const sheet = sheets.findIndex((s) => s.contains(svg));
      const outer = sheets[sheet].getBoundingClientRect();
      const box = svg.getBoundingClientRect();
      const line = svg.querySelector('path[stroke]:not([stroke="none"])');
      found[id] = {
        sheet,
        box: [box.left - outer.left, box.top - outer.top, box.width, box.height],
        stroke: line ? getComputedStyle(line).stroke : null,
      };
    }
    return found;
  });

/** The first line's stroke of every diagram on the page's sheets, grid cells included. */
const everyStroke = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('#print-root .paper svg')]
      .map((svg) => svg.querySelector('path[stroke]:not([stroke="none"])'))
      .filter(Boolean)
      .map((line) => getComputedStyle(line).stroke),
  );

/** Chrome's print of the current view, one PNG per sheet at 96 dpi (CSS pixels). */
async function printSheets(page, name) {
  await page.emulateMedia({ media: 'print' });
  const pdf = join(OUT, `${name}.pdf`);
  writeFileSync(pdf, await page.pdf({ preferCSSPageSize: true, printBackground: true }));
  await page.emulateMedia({ media: null });
  spawnSync('pdftoppm', ['-png', '-r', '96', pdf, join(OUT, name)]);
  return readdirSync(OUT)
    .filter((file) => file.startsWith(`${name}-`) && file.endsWith('.png'))
    .sort()
    .map((file) => dataUrl(readFileSync(join(OUT, file))));
}

/** The `.docx` the Export dialog writes for `what` ('Question paper' teacher copy, or 'Answer key'). */
async function exportDocx(page, what, file) {
  await page.getByRole('button', { name: /Export…/ }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('.docx', { exact: true }).click();
  await dialog.getByRole('radiogroup', { name: 'What to export' }).getByText(what, { exact: true }).click();
  if (what === 'Question paper') await dialog.getByTitle(/^Teacher version/).first().click();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 90_000 }),
    dialog.getByRole('button', { name: /^Export \.docx/ }).click(),
  ]);
  const path = join(OUT, file);
  writeFileSync(path, readFileSync(await download.path()));
  await dialog.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => page.keyboard.press('Escape'));
  return JSZip.loadAsync(readFileSync(path));
}

/**
 * The pictures of a `.docx`, in document order. The corpus's answer photo (ab013) is a 1×1
 * blank PNG, which `classify` calls 'empty'; it is left out of the verdicts below.
 */
async function docxPictures(zip) {
  const rels = await zip.file('word/_rels/document.xml.rels').async('string');
  const xml = await zip.file('word/document.xml').async('string');
  const target = Object.fromEntries([...rels.matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const pictures = [];
  for (const m of xml.matchAll(/<w:drawing>[\s\S]*?<\/w:drawing>/g)) {
    const embed = /r:embed="([^"]+)"/.exec(m[0])?.[1];
    const descr = /descr="([^"]*)"/.exec(m[0])?.[1] ?? '';
    if (!embed || !target[embed]) continue;
    const file = zip.file(`word/${target[embed]}`);
    if (file && /\.png$/.test(target[embed])) pictures.push({ descr, src: dataUrl(await file.async('uint8array')) });
  }
  return pictures;
}

/** The verdict on each picture of a `.docx`, the blank photo left out. */
async function verdicts(page, pictures) {
  const out = [];
  for (const picture of pictures) {
    const { verdict } = await classify(page, picture.src);
    if (verdict !== 'empty') out.push(verdict);
  }
  return out;
}

const ANSWER_DIAGRAMS = ['ab026', 'ab030', 'ab063'];

try {
  const { context, page, errors } = await open(paper('classic'));

  // --- screen + print: the Teacher view ---------------------------------------------------
  await view(page, 'Teacher');
  const teacher = await diagramsOnPage(page);
  writeFileSync(join(OUT, 'teacher-diagrams.json'), JSON.stringify(teacher, null, 2));
  await page.locator('#print-root .paper').nth(teacher.ab026?.sheet ?? 0).screenshot({ path: join(OUT, 'teacher-screen.png') });
  const greenCss = 'rgb(46, 125, 50)';
  for (const id of [...ANSWER_DIAGRAMS, 'ab044']) {
    check(`screen, Teacher: answer diagram ${id} draws its lines in the answer colour`, teacher[id]?.stroke === greenCss, JSON.stringify(teacher[id]));
  }
  check('screen, Teacher: the question’s own diagram stays black', teacher.qdiagram?.stroke === 'rgb(0, 0, 0)', JSON.stringify(teacher.qdiagram));

  const teacherSheets = await printSheets(page, 'teacher-print');
  for (const [id, expected] of [...ANSWER_DIAGRAMS.map((id) => [id, 'green']), ['qdiagram', 'black']]) {
    const at = teacher[id];
    const result = at ? await classify(page, teacherSheets[at.sheet], at.box) : { verdict: 'missing' };
    check(`print PDF, Teacher: ${id} prints ${expected}`, result.verdict === expected, JSON.stringify(result));
  }

  // --- Copy for Word: the parted question (2) -------------------------------------------
  await page.getByRole('button', { name: 'Actions for question 2' }).first().click();
  await page.getByRole('menuitem', { name: 'Copy for Word' }).click();
  await page.waitForTimeout(4000);
  const html = await page.evaluate(async () => {
    const items = await navigator.clipboard.read();
    for (const item of items) if (item.types.includes('text/html')) return (await item.getType('text/html')).text();
    return '';
  });
  writeFileSync(join(OUT, 'copy-for-word.html'), html);
  const clipped = [...html.matchAll(/<img[^>]*src="(data:image\/png[^"]+)"/g)].map((m) => m[1]);
  const clipVerdicts = [];
  for (const src of clipped) clipVerdicts.push((await classify(page, src)).verdict);
  // In page order: the question's own diagram, then the answers' (two, three in the grid, one model).
  check(
    `Copy for Word: the question’s diagram black, every answer diagram green (${clipVerdicts.join(' ')})`,
    clipVerdicts[0] === 'black' && clipVerdicts.length >= 7 && clipVerdicts.slice(1).every((v) => v === 'green'),
    clipVerdicts.join(' '),
  );

  // --- Word: the teacher copy -----------------------------------------------------------
  const teacherDocx = await docxPictures(await exportDocx(page, 'Question paper', 'teacher.docx'));
  const teacherVerdicts = await verdicts(page, teacherDocx);
  check(
    `Word, Teacher: the question’s diagram black, every answer diagram green (${teacherVerdicts.join(' ')})`,
    teacherVerdicts.filter((v) => v === 'black').length === 1 && teacherVerdicts.filter((v) => v === 'green').length >= 6,
    teacherVerdicts.join(' '),
  );

  // --- screen + print + Word: the marker key --------------------------------------------
  await view(page, 'Marking scheme');
  const key = await diagramsOnPage(page);
  await page.locator('#print-root[data-answer-key] .paper').nth(key.ab026?.sheet ?? 0).screenshot({ path: join(OUT, 'key-screen.png') });
  for (const id of ANSWER_DIAGRAMS) {
    check(`screen, Marking scheme: ${id} in the answer colour`, key[id]?.stroke === greenCss, JSON.stringify(key[id]));
  }
  // Every diagram in this key is an answer's, the figure grid's three (untagged on this view) included.
  const keyStrokes = await everyStroke(page);
  check(
    `screen, Marking scheme: all ${keyStrokes.length} diagrams in the answer colour`,
    keyStrokes.length >= 6 && keyStrokes.every((stroke) => stroke === greenCss),
    keyStrokes.join(' '),
  );
  const keySheets = await printSheets(page, 'key-print');
  for (const id of ANSWER_DIAGRAMS) {
    const at = key[id];
    const result = at ? await classify(page, keySheets[at.sheet], at.box) : { verdict: 'missing' };
    check(`print PDF, Marking scheme: ${id} prints green`, result.verdict === 'green', JSON.stringify(result));
  }
  const keyDocx = await docxPictures(await exportDocx(page, 'Answer key', 'key.docx'));
  const keyVerdicts = await verdicts(page, keyDocx);
  check(
    `Word, Answer key: every diagram green (${keyVerdicts.join(' ')})`,
    keyVerdicts.length >= 6 && keyVerdicts.every((v) => v === 'green'),
    keyVerdicts.join(' '),
  );
  check('no page errors', errors.length === 0, errors.join(' | '));
  await context.close();

  // --- the students' handout ------------------------------------------------------------
  const handout = await open(paper('suggested'));
  await view(handout.page, 'Marking scheme');
  const shown = await diagramsOnPage(handout.page);
  await handout.page.locator('#print-root[data-answer-key] .paper').nth(shown.ab026?.sheet ?? 0).screenshot({ path: join(OUT, 'handout-screen.png') });
  for (const id of ANSWER_DIAGRAMS) {
    check(`screen, Suggested answers handout: ${id} stays black`, shown[id]?.stroke === 'rgb(0, 0, 0)', JSON.stringify(shown[id]));
  }
  const handoutStrokes = await everyStroke(handout.page);
  check(
    `screen, Suggested answers handout: all ${handoutStrokes.length} diagrams black`,
    handoutStrokes.length >= 6 && handoutStrokes.every((stroke) => stroke === 'rgb(0, 0, 0)'),
    handoutStrokes.join(' '),
  );
  const handoutDocx = await docxPictures(await exportDocx(handout.page, 'Answer key', 'handout.docx'));
  const handoutVerdicts = await verdicts(handout.page, handoutDocx);
  check(
    `Word, Suggested answers handout: every diagram black (${handoutVerdicts.join(' ')})`,
    handoutVerdicts.length >= 6 && handoutVerdicts.every((v) => v === 'black'),
    handoutVerdicts.join(' '),
  );
  await handout.context.close();
} finally {
  await browser.close();
  stopServer();
}

console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
console.log(`files in ${OUT}`);
process.exit(failures === 0 ? 0 : 1);
