// k-0860 stage 2: the picture of a REAL Word export for the end act (scenes/end.js: the file that lands on
// the desk). A made-up paper ("S4 Elasticity quiz": four MC questions, one long question with a small
// diagram, English and 繁體中文 together) is stored as a worksheet, opened in the real app (a build in out/),
// exported through its own Export dialog as a .docx (the app's real exporter, in a real Chrome), converted
// to PDF by LibreOffice and rendered to PNG pages by pdftoppm. Nothing is drawn by hand: the pictures ARE
// the exporter's pages. No AI is involved and nothing leaves the machine (every host but the local server
// is blocked).
//
//   node scripts/film3/capture/export-page.mjs [--out=/tmp/k0860-work/capture/export-page] [--port=3865]
//        [--dpi=200] [--keep-store]
//
//   --out     scratch folder: the .docx, the PDF, the PNG pages and report.json
//   --dpi     pdftoppm resolution (200 dpi = 1654 × 2339 for an A4 page)
//   --keep-store  render and report only: do not copy the PNGs into the footage store
// Writes <store>/images/export-page-1.png (and -2, …) where <store> is $FILM_STORE or
// <main checkout>/demo-media/film-promo/assets (paths.mjs). Register: scripts/film3/assets.mjs.
// Needs out/ (npm run build), Chrome at /opt/google/chrome/chrome (CHROME=… overrides), soffice, pdftoppm.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { serveStatic } from '../../film/capture/server.mjs';
import { ASSETS } from '../paths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = path.resolve(opt('out', '/tmp/k0860-work/capture/export-page'));
const PORT = Number(opt('port', '3865'));
const DPI = Number(opt('dpi', '200'));
const log = (m) => console.log(m);

const DOC_ID = 'film-export';
const NAME = 'S4 Elasticity quiz';
const BANK_HOST = 'bank.test';
const APP_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

// ---- the made-up paper -------------------------------------------------------------------------------------
// Invented content, correct HKDSE Economics (price elasticity of demand). The stored shape is the app's own
// (src/model/types.ts, schema 4): the frozen v4 corpus file gives the page set-up, fonts and section markers,
// and everything else below is written out in full.
let n = 0;
const id = (p) => `${p}${String(++n).padStart(3, '0')}`;
const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const sub = (text) => ({ text, vertAlign: 'subscript' });
const para = (en, zh) => ({ kind: 'paragraph', id: id('b'), text: t(en, zh) });

/** A 4-option MC: [stem en, stem zh, [[en, zh] × 4], answer]. */
function mcq([stemEn, stemZh, opts, answer], layout) {
  return {
    id: id('q'), type: 'mcq', marks: 1, tags: ['C.ped'],
    blocks: [para(stemEn, stemZh)],
    // An option whose Chinese is the same figure carries no Chinese side, so the bilingual paper prints it once.
    options: opts.map(([en, zh]) => ({ id: id('o'), text: zh === en ? { en: [{ text: en }], zh: [] } : t(en, zh) })),
    answerIndex: answer,
    ...(layout ? { optionLayout: layout } : {}),
  };
}

const MCQS = [
  ['A taxi company raises its fares by 6% and the number of trips falls by 3%. The price elasticity of demand for its trips is',
    '一間的士公司把車資提高 6%，載客次數減少 3%。其載客服務的需求價格彈性為',
    [['0.5', '0.5'], ['2', '2'], ['3', '3'], ['9', '9']], 0, 'inline'],
  ['Which of the following will make the demand for a good more price elastic?',
    '下列哪項會令某物品的需求更富於價格彈性？',
    [['The good has more close substitutes.', '該物品有更多相近的替代品。'], ['The good is a necessity.', '該物品是必需品。'],
      ['The good takes up a smaller part of consumers’ income.', '該物品佔消費者收入的比例較小。'], ['Consumers have less time to look for other goods.', '消費者較少時間尋找其他物品。']], 0],
  ['The price elasticity of demand for rice is 0.2. If the price of rice rises by 10%, the quantity demanded will',
    '白米的需求價格彈性為 0.2。若白米價格上升 10%，需求量會',
    [['fall by 2%.', '下跌 2%。'], ['fall by 20%.', '下跌 20%。'], ['rise by 2%.', '上升 2%。'], ['rise by 20%.', '上升 20%。']], 0, 'inline'],
  ['A firm’s total revenue falls after it raises its price. The demand for its product is',
    '一間企業提高售價後，總收益下降。其產品的需求',
    [['price elastic.', '富於價格彈性。'], ['price inelastic.', '缺乏價格彈性。'], ['unitary elastic.', '具單一彈性。'], ['perfectly inelastic.', '完全缺乏彈性。']], 0],
].map((q) => mcq(q.slice(0, 4), q[4]));

/** Demand for bubble tea: a straight D with A (500 cups at $20) and B (400 cups at $22) marked and dropped to the axes. */
function demandDiagram() {
  const label = (a, b = null) => ({ en: [{ text: a }, ...(b ? [sub(b)] : [])], zh: [{ text: a }, ...(b ? [sub(b)] : [])] });
  const dot = (x, y, name, side, k) => ({
    id: id('pt'), at: { x, y }, label: label(name), labelSide: side, dot: true, dropTo: ['x', 'y'],
    xTickLabel: label('Q', k), yTickLabel: label('P', k),
  });
  return {
    kind: 'diagram', id: id('d'), widthPx: 360, heightPx: 292,
    altText: t('Demand for bubble tea', '珍珠奶茶的需求'),
    diagram: {
      x: { title: t('Quantity (cups per day)', '數量（每日杯數）') },
      y: { title: t('Price ($)', '價格（$）') },
      // D runs through (0.1, 0.9) and (0.9, 0.14): y = 0.9 − 0.95 (x − 0.1). A is where the shop was (P₀, Q₀), B where it is (P₁, Q₁).
      curves: [{ id: id('c'), points: [{ x: 0.1, y: 0.9 }, { x: 0.9, y: 0.14 }], shape: 'straight', label: t('D'), labelAt: 'end' }],
      points: [dot(0.5, 0.52, 'A', 'right', '0'), dot(0.38, 0.634, 'B', 'right', '1')],
      labels: [], arrows: [], showOrigin: true, templateId: 'supply-demand',
    },
  };
}

const LQ = {
  id: id('q'), type: 'structured', tags: ['C.ped'],
  blocks: [
    para('A bubble tea shop raises the price of a cup of bubble tea from $20 to $22. The quantity sold falls from 500 cups to 400 cups per day. The diagram shows the demand for its bubble tea.',
      '一間珍珠奶茶店把每杯珍珠奶茶的價格由 $20 提高至 $22，每日銷量由 500 杯下降至 400 杯。下圖顯示該店珍珠奶茶的需求。'),
    demandDiagram(),
  ],
  parts: [
    {
      id: id('p'), marks: 2, answerSpace: 3,
      blocks: [para('Calculate the price elasticity of demand for the shop’s bubble tea.', '計算該店珍珠奶茶的需求價格彈性。')],
      answer: t('Percentage change in price = 10%, percentage change in quantity = −20%, so the price elasticity of demand = −2.',
        '價格變動百分比 = 10%，需求量變動百分比 = −20%，所以需求價格彈性 = −2。'),
    },
    {
      id: id('p'), marks: 3, answerSpace: 5,
      blocks: [para('Is the demand for bubble tea price elastic or price inelastic? Explain with reference to the shop’s total revenue.',
        '珍珠奶茶的需求是富於價格彈性還是缺乏價格彈性？參考該店的總收益，加以解釋。')],
    },
  ],
};

function paper() {
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/test/corpus/v4-answer-blocks.json'), 'utf8'));
  const secA = { kind: 'section', id: id('s'), text: t('Section A: Multiple Choice', '甲部：多項選擇題'), restartNumbering: true, showMarks: true };
  const secB = { kind: 'section', id: id('s'), text: t('Section B: Long Question', '乙部：長題目'), restartNumbering: false, showMarks: true };
  return {
    ...base,
    id: DOC_ID,
    name: NAME,
    title: t(NAME, 'S4 彈性小測'),
    instructions: t('Time allowed: 20 minutes. Answer ALL questions.', '時限：20 分鐘。回答全部問題。'),
    sectionHeadingSize: 12, // as a worksheet made from New worksheet carries it (the 14 pt default overruns its exact line in a bilingual heading)
    header: { enabled: false, rule: false, showOnFirstPage: false, bands: [] },
    footer: {
      enabled: true, rule: false, showOnFirstPage: true,
      bands: [{ id: id('fb'), zones: { left: [], center: [{ kind: 'pageNumber', id: id('f'), pattern: 'longForm' }], right: [] } }],
    },
    questions: [...MCQS, LQ],
    layout: [secA, secB],
    flow: [{ type: 'layout', id: secA.id }, ...MCQS.map((q) => ({ type: 'question', id: q.id })), { type: 'layout', id: secB.id }, { type: 'question', id: LQ.id }],
    createdAt: '2026-09-28T09:00:00.000Z',
    updatedAt: '2026-09-28T09:00:00.000Z',
  };
}

// ---- the app: open the paper, Export… → .docx → Question paper → Bilingual ---------------------------------------
async function exportDocx(browser, url, file) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'light', acceptDownloads: true });
  ctx.setDefaultTimeout(30_000);
  const doc = paper();
  await ctx.addInitScript(([ver, docId, name, body, bank]) => {
    if (!localStorage.getItem('econ-worksheet-index')) {
      localStorage.setItem('econ-worksheet-last-seen-version', ver);
      localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'en', paper: 'both' }));
      localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: bank }));
      localStorage.setItem('econ-worksheet-index', JSON.stringify([{ id: docId, title: name, updatedAt: '2026-09-28T09:00:00.000Z' }]));
      localStorage.setItem(`econ-worksheet:${docId}`, body);
    }
    // Chrome has a save picker, so Export would ask where to save; without it the browser downloads.
    delete window.showSaveFilePicker;
    delete window.showDirectoryPicker;
  }, [APP_VERSION, DOC_ID, NAME, JSON.stringify(doc), `https://${BANK_HOST}/pastpaper-bank/`]);
  // Nothing leaves the machine: the app is served here, every other host is refused.
  const leaks = [];
  await ctx.route((u) => !['127.0.0.1', 'localhost'].includes(u.hostname), (route) => {
    leaks.push(route.request().url());
    return route.fulfill({ status: 599, body: 'blocked' });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: new RegExp(NAME) }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(2000);
  await page.getByRole('button', { name: /Export…/ }).first().click();
  await page.waitForTimeout(700);
  const dialog = page.getByRole('dialog');
  await dialog.getByText('.docx', { exact: true }).click();
  await dialog.getByText('Question paper', { exact: true }).click();
  await dialog.getByRole('radiogroup', { name: 'Language' }).getByTitle('Bilingual', { exact: true }).click();
  await page.waitForTimeout(300);
  const [dl] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: /^Export \.docx/ }).click()]);
  await dl.saveAs(file);
  const suggested = dl.suggestedFilename();
  await ctx.close();
  return { suggested, leaks, errors };
}

// ---- LibreOffice → PDF → PNG pages -------------------------------------------------------------------------
function render(docx, outDir, dpi) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'film3-lo-'));
  execFileSync('/usr/bin/soffice', [`-env:UserInstallation=file://${tmp}/profile`, '--headless', '--convert-to', 'pdf', '--outdir', outDir, docx], { stdio: 'ignore' });
  fs.rmSync(tmp, { recursive: true, force: true });
  const pdf = path.join(outDir, `${path.basename(docx, '.docx')}.pdf`);
  if (!fs.existsSync(pdf)) throw new Error(`export-page: LibreOffice made no PDF from ${docx}`);
  const info = spawnSync('pdfinfo', [pdf], { encoding: 'utf8' }).stdout ?? '';
  const pages = Number(/^Pages:\s*(\d+)/m.exec(info)?.[1] ?? 1);
  const pngs = [];
  for (let p = 1; p <= pages; p++) {
    const prefix = path.join(outDir, `page-${p}`);
    execFileSync('pdftoppm', ['-r', String(dpi), '-png', '-f', String(p), '-l', String(p), '-singlefile', pdf, prefix]);
    pngs.push(`${prefix}.png`);
  }
  const fonts = spawnSync('pdffonts', [pdf], { encoding: 'utf8' }).stdout ?? '';
  const text = spawnSync('pdftotext', ['-layout', pdf, '-'], { encoding: 'utf8' }).stdout ?? '';
  return { pdf, pages, pngs, fonts, text };
}

fs.mkdirSync(OUT, { recursive: true });
if (!fs.existsSync(path.join(ROOT, 'out/index.html'))) {
  console.error('export-page: out/ is missing, run npm run build first');
  process.exit(1);
}
const server = await serveStatic(path.join(ROOT, 'out'), PORT);
const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });
let report;
try {
  fs.writeFileSync(path.join(OUT, 'paper.json'), JSON.stringify(paper(), null, 1));
  const docx = path.join(OUT, `${NAME}.docx`);
  const ex = await exportDocx(browser, server.url, docx);
  log(`exported ${ex.suggested} (${fs.statSync(docx).size} bytes); blocked requests ${ex.leaks.length}; page errors ${ex.errors.length}`);
  const r = render(docx, OUT, DPI);
  const sizes = r.pngs.map((p) => spawnSync('file', [p], { encoding: 'utf8' }).stdout.match(/(\d+) x (\d+)/)?.slice(1, 3).join('×'));
  log(`rendered ${r.pages} pages at ${DPI} dpi: ${sizes.join(', ')}`);
  const cjk = ['彈性', '珍珠奶茶', '甲部', '總收益'].filter((w) => r.text.includes(w));
  log(`CJK in the PDF text: ${cjk.join(' ')} (${cjk.length}/4)`);
  log(`PDF fonts:\n${r.fonts.trim().split('\n').slice(0, 8).map((l) => `  ${l}`).join('\n')}`);
  // The picture is the page: no address may be on it (the paper is invented, so no person or project is named).
  const ADDRESS = /https?:|www\.|\.com\b|link in bio/i;
  const xml = execFileSync('unzip', ['-p', docx, 'word/document.xml', 'docProps/core.xml', 'docProps/app.xml'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const bad = ADDRESS.exec(xml.replace(/xmlns[^>]*"[^"]*"/g, '').replace(/<\/?[a-z]+:[^>]*schemas[^>]*>/g, '')) ?? ADDRESS.exec(r.text);
  log(`address check on the .docx XML and the pages' text: ${bad ? `FOUND "${bad[0]}"` : 'clean'}`);
  const images = [];
  if (!args.includes('--keep-store')) {
    const dir = path.join(ASSETS, 'images');
    fs.mkdirSync(dir, { recursive: true });
    r.pngs.forEach((png, i) => {
      const to = path.join(dir, `export-page-${i + 1}.png`);
      fs.copyFileSync(png, to);
      images.push(to);
    });
    log(`store: ${images.join(', ')}`);
  }
  report = { docx, suggested: ex.suggested, pages: r.pages, dpi: DPI, sizes, cjk, leaks: ex.leaks, errors: ex.errors, images };
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  if (ex.leaks.length || ex.errors.length || bad || cjk.length < 4) process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
log(process.exitCode ? 'export-page: FAILED (see above)' : 'export-page: ok');
