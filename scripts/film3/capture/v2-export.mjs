// k-0860 v2, Take C "the teacher demo" (hero scene S10, 3.7 s, and the pages of S11): Export to Word. The finished quiz (Take B's paper: the original MC, the
// AI's harder MC with its table, the AI's long question) goes through the app's own Export dialog as a .docx (the app's real exporter, in a real Chrome); the
// file is converted by LibreOffice to a PDF and rendered to PNG pages by pdftoppm: the pictures of S11 ARE the exporter's pages, nothing is drawn by hand.
// No AI call and no credit: every host but the local server is blocked.
//
//   FILM_APP=<release-flag build> node scripts/film3/capture/v2-export.mjs --out=<dir> --paper=<B's paper-final.json> [--dpr=2] [--dry-frames] [--no-video] [--dpi=200]
//   then copy <out>/take1 → <store>/assets/clips/v2-export, <out>/take1.json → <store>/assets/clips/v2-export.json and <out>/pages/page-N.png →
//   <store>/assets/images/v2-export-page-N.png; the register is scripts/film3/assets.mjs.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TITLE, clickAtSure, dismissHint, paperAfterB } from './v2-common.mjs';
import { callsOk, runJob } from './common.mjs';

/** Seconds from the take's first frame (= the hero's bar 34, the music's quiet bars; the lift at bar 36 = 3.72 s cuts to the pages). */
const B = { exportBtn: 0.55, docx: 1.5, go: 2.55, end: 4.2 };
const dpi = Number((process.argv.find((a) => a.startsWith('--dpi=')) ?? '--dpi=200').slice(6));
const outDir = path.resolve((process.argv.find((a) => a.startsWith('--out=')) ?? '--out=/tmp/k0860-work/capture/v2-export').slice(6));

/** LibreOffice → PDF → PNG pages, as capture/export-page.mjs does it (the one converter the whole film uses). */
function render(docx, to) {
  fs.mkdirSync(to, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'film3-lo-'));
  execFileSync('/usr/bin/soffice', [`-env:UserInstallation=file://${tmp}/profile`, '--headless', '--convert-to', 'pdf', '--outdir', to, docx], { stdio: 'ignore' });
  fs.rmSync(tmp, { recursive: true, force: true });
  const pdf = path.join(to, `${path.basename(docx, '.docx')}.pdf`);
  if (!fs.existsSync(pdf)) throw new Error(`v2-export: LibreOffice made no PDF from ${docx}`);
  const pages = Number(/^Pages:\s*(\d+)/m.exec(spawnSync('pdfinfo', [pdf], { encoding: 'utf8' }).stdout ?? '')?.[1] ?? 1);
  const pngs = [];
  for (let p = 1; p <= pages; p++) {
    const prefix = path.join(to, `page-${p}`);
    execFileSync('pdftoppm', ['-r', String(dpi), '-png', '-f', String(p), '-l', String(p), '-singlefile', pdf, prefix]);
    pngs.push(`${prefix}.png`);
  }
  const text = spawnSync('pdftotext', ['-layout', pdf, '-'], { encoding: 'utf8' }).stdout ?? '';
  return { pdf, pages, pngs, text };
}

await runJob({
  id: 'v2-export',
  port: 3873,
  think: 1.5,
  title: TITLE,
  language: 'en',
  balance: 469,
  mentor: undefined,
  about: 'the teacher demo, Take C: the Export dialog, a real .docx; its pages are rendered by LibreOffice',
  paper: paperAfterB,
  answer: () => { throw new Error('v2-export: no AI call is expected'); },
  async setup({ page }) {
    await dismissHint(page);
    // Chrome has a save picker, so Export would ask where to save; without it the browser downloads (the file is kept below).
    await page.evaluate(() => { delete window.showSaveFilePicker; delete window.showDirectoryPicker; });
  },
  async record(env) {
    const { page, r, relay, marks, rect } = env;
    const lastEvent = () => r.events.at(-1).t;
    await rect('paper', page.locator('#print-root .paper').first());
    await rect('exportBtn', page.getByRole('button', { name: /Export…/ }).first());
    await clickAtSure(r, B.exportBtn, page.getByRole('button', { name: /Export…/ }).first(), { dur: 0.6, label: 'Export…' });
    marks.exportBtn = lastEvent();
    await r.hold(0.5);
    const dialog = page.getByRole('dialog');
    marks.dialogOpen = (await dialog.count()) === 1;
    await rect('dialog', dialog);
    // The dialog as it opens: format, version, language. .docx is chosen (a click on the tile that is already chosen changes nothing).
    marks.dialogText = (await dialog.innerText()).replace(/\s+/g, ' ').slice(0, 300);
    await clickAtSure(r, B.docx, dialog.getByText('.docx', { exact: true }).first(), { dur: 0.5, label: '.docx' });
    marks.docx = lastEvent();
    await r.hold(0.3);
    const go = dialog.getByRole('button', { name: /^Export \.docx/ });
    await rect('goBtn', go);
    const download = page.waitForEvent('download', { timeout: 180_000 }) // real time: the take's frames run first (a loaded machine needs more than the 20 s default);
    await clickAtSure(r, B.go, go.first(), { dur: 0.5, label: 'Export .docx' });
    marks.go = lastEvent();
    await r.hold(0.4);
    const dl = await download; // real time: the exporter runs while the page's clock stands still
    fs.mkdirSync(outDir, { recursive: true });
    const docx = path.join(outDir, 'export.docx');
    await dl.saveAs(docx);
    marks.suggested = dl.suggestedFilename();
    marks.docxBytes = fs.statSync(docx).size;
    await r.hold(0.4);
    marks.dialogClosed = (await page.getByRole('dialog').count()) === 0; // the app closes the dialog itself once the file is saved; its toast says "Exported .docx"
    await rect('toast', page.getByText('Exported .docx').first());
    await r.until(B.end);
    marks.end = r.frames / 60;
    // The pages (no frames): the real exporter's file, converted.
    const res = render(docx, path.join(outDir, 'pages'));
    marks.pages = res.pages;
    const ADDRESS = /https?:|www\.|\.com\b|link in bio/i;
    const xml = execFileSync('unzip', ['-p', docx, 'word/document.xml', 'docProps/core.xml', 'docProps/app.xml'], { encoding: 'utf8', maxBuffer: 1 << 28 });
    const bad = ADDRESS.exec(xml.replace(/xmlns[^>]*"[^"]*"/g, '').replace(/<\/?[a-z]+:[^>]*schemas[^>]*>/g, '')) ?? ADDRESS.exec(res.text);
    marks.addressInFile = bad ? bad[0] : null;
    fs.writeFileSync(path.join(outDir, 'pages', 'text.txt'), res.text);
    relay.note = 'record() ran to the end';
  },
  check: (env) => {
    const m = env.marks;
    return m.dialogOpen && m.docxBytes > 5000 && m.pages >= 1 && !m.addressInFile && callsOk(env, []);
  },
});
