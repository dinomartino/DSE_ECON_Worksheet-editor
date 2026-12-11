/**
 * Hand-run, local-only harness (k-0670): import real school papers and list every picture the
 * importer keeps, with what ✦ Recreate as diagram would send for it (the words the PDF printed
 * in its box, the question around it, where it sits). Real papers never enter the repo: the
 * folder is named by an env var, outputs go outside the repo, and without it the test skips.
 *
 *   RECREATE_CORPUS=/root/mock-corpus/raw RECREATE_OUT=/root/mock-corpus/recreate \
 *     RECREATE_FILTER='P1|Paper ?1|P2' nice -n 10 npx vitest run scripts/recreate-corpus.test.ts
 *
 * Scanned papers (k-0670c): with RECREATE_OCR=<folder of saved text recognition> and the pages
 * rendered by `python3 -I scripts/recreate-scan-pages.py <corpus> <ocr> <out>`, each scan's
 * drawings are found and cropped as the desktop import does (`scanFigures` on the page's
 * pixels), the recognised words inside each kept with it; the crops go to `<out>/png/`, the
 * pages to `<out>/page/`, the rows to `<out>/scans.json` (`scan: true`, no `lines`).
 *
 * Writes `<out>/figures.json`: one row per picture (`file`, `page` from 1, `box` in PDF points,
 * `words`, `lines`, `where`, `question`, `placement`, `widthPx`). Crop the pictures with
 * `python3 -I scripts/recreate-corpus-crop.py <corpus> <out>` (the importer's own crop: 2×, 4 pt
 * of padding), then run `evals/recreate.eval.ts` on a sample.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyseLines, buildImport, isPdfReadError, readPdf, splitAnswers } from '@/import';
import { materialise } from '@/import/fixtures/score';
import { pictureContext, picturesIn } from '@/diagramRecreate/target';
import { createWorksheet } from '@/model/factories';
import type { PictureLine } from '@/model/types';
import { inkCell, inkMap, readOcrPages, scaleAt, scanFigures, type ScanFigures } from '@/import/ocrLayout';
import type { OcrResult } from '@/platform/ocr';
import sharp from 'sharp';

const root = process.env.RECREATE_CORPUS ?? '';
const out = process.env.RECREATE_OUT ?? '/tmp/recreate-corpus';
const filter = process.env.RECREATE_FILTER ? new RegExp(process.env.RECREATE_FILTER, 'i') : null;

function walkPdfs(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) found.push(...walkPdfs(full));
    else if (/\.pdf$/i.test(name) && !name.startsWith('~$')) found.push(full);
  }
  return found;
}

export interface FigureRow {
  id: string;
  file: string;
  page: number;
  box: { x: number; y: number; w: number; h: number };
  words: string[];
  /** The figure's stroked lines (k-0670b), as the block keeps them (`pictureLines`). */
  lines?: PictureLine[];
  /** A scanned paper's drawing: its words were recognised (k-0670c). */
  scan?: true;
  where: string;
  place: Record<string, unknown>;
  question: string;
  placement: 'question' | 'answer';
  widthPx: number;
}

/** A picture's place-holder bytes: a valid data URL that names its figure, so the built paper says which is which. */
const marker = (k: number) => `data:image/png;base64,FIG${k}`;

async function figuresOf(file: string): Promise<FigureRow[]> {
  const rel = path.relative(root, file);
  const bytes = readFileSync(file);
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  let boxes: Array<{ page: number; box: FigureRow['box'] }> = [];
  const read = await readPdf(buf, { onFigures: (f) => (boxes = f) });
  if (isPdfReadError(read) || !boxes.length) return [];
  const slots = read.lines.filter((l) => l.image);
  // Lines and figures come in one order; anything else and the harness cannot say which is which.
  if (slots.length !== boxes.length) return [];
  const words = slots.map((l) => l.image!.words ?? []);
  const lines = slots.map((l) => l.image!.lines ?? []);
  slots.forEach((l, k) => (l.image = { ...l.image!, src: marker(k), widthPx: Math.round(boxes[k].box.w * 1.333), heightPx: Math.round(boxes[k].box.h * 1.333) }));
  const split = splitAnswers(read);
  const analysis = analyseLines(split.questions);
  if (analysis.kind === 'scan') return [];
  const questions = materialise(buildImport(analysis));
  const ws = { ...createWorksheet(), questions };
  return picturesIn(ws).flatMap((block) => {
    const k = Number(/FIG(\d+)$/.exec(block.src)?.[1] ?? -1);
    const ctx = pictureContext(ws, block.id, 'en');
    if (k < 0 || !ctx) return [];
    return [
      {
        id: `${path.basename(file, '.pdf').replace(/[^A-Za-z0-9]+/g, '_')}-${k}`,
        file: rel,
        page: boxes[k].page,
        box: boxes[k].box,
        words: words[k],
        lines: lines[k],
        where: ctx.where,
        place: ctx.place,
        question: ctx.question,
        placement: ctx.placement,
        widthPx: block.widthPx,
      },
    ];
  });
}

const ocrRoot = process.env.RECREATE_OCR ?? '';

/** One scanned file's drawings: cropped from its rendered pages, read through the OCR layout. */
async function scanFiguresOf(folder: string, rel: string): Promise<FigureRow[]> {
  const ocrDir = path.join(ocrRoot, folder);
  const pagesDir = path.join(out, 'scanpages', folder);
  const files = readdirSync(ocrDir).filter((f) => /^p\d+\.json$/.test(f)).sort();
  const results: OcrResult[] = [];
  const scales: number[] = [];
  const figures: Array<ScanFigures | undefined> = [];
  const crops: Array<{ page: number; png: Buffer; pageJpg: Buffer }> = [];
  for (const f of files) {
    const result = JSON.parse(readFileSync(path.join(ocrDir, f), 'utf8')) as OcrResult & { dpi?: number };
    const scale = scaleAt(result.dpi ?? 200);
    results.push(result);
    scales.push(scale);
    const png = path.join(pagesDir, f.replace('.json', '.png'));
    if (!existsSync(png)) {
      figures.push(undefined);
      continue;
    }
    const { data, info } = await sharp(png).resize(result.width, result.height, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const found = scanFigures(result, inkMap(data, info.width, info.height, inkCell(scale)), scale);
    const pageJpg = await sharp(png).resize(1024, 1024, { fit: 'inside' }).jpeg({ quality: 70 }).toBuffer();
    const page: ScanFigures['crops'] = [];
    for (const { box, crop } of found.figures) {
      const k = crops.length;
      const region = { left: Math.max(0, Math.round(crop.x)), top: Math.max(0, Math.round(crop.y)), width: Math.max(1, Math.round(crop.w)), height: Math.max(1, Math.round(crop.h)) };
      region.width = Math.min(region.width, info.width - region.left);
      region.height = Math.min(region.height, info.height - region.top);
      crops.push({ page: results.length, png: await sharp(png).resize(result.width, result.height, { fit: 'fill' }).extract(region).png().toBuffer(), pageJpg });
      page.push({ box, image: { src: marker(k), widthPx: Math.round(box.w * 1.333), heightPx: Math.round(box.h * 1.333) } });
    }
    figures.push({ found: found.found, crops: page });
  }
  const read = readOcrPages(results, scales, figures);
  const split = splitAnswers(read);
  const analysis = analyseLines(split.questions);
  const questions = materialise(buildImport(analysis));
  const ws = { ...createWorksheet(), questions };
  const base = path.basename(rel, '.pdf').replace(/[^A-Za-z0-9]+/g, '_');
  mkdirSync(path.join(out, 'png'), { recursive: true });
  mkdirSync(path.join(out, 'page'), { recursive: true });
  return picturesIn(ws).flatMap((block) => {
    const k = Number(/FIG(\d+)$/.exec(block.src)?.[1] ?? -1);
    const ctx = pictureContext(ws, block.id, 'en');
    if (k < 0 || !ctx) return [];
    const id = `scan_${base}-${k}`;
    writeFileSync(path.join(out, 'png', `${id}.png`), crops[k].png);
    writeFileSync(path.join(out, 'page', `${id}.jpg`), crops[k].pageJpg);
    return [
      {
        id,
        file: rel,
        page: crops[k].page,
        box: { x: 0, y: 0, w: block.widthPx * 0.75, h: block.heightPx * 0.75 },
        words: block.pictureWords ?? [],
        scan: true as const,
        where: ctx.where,
        place: ctx.place,
        question: ctx.question,
        placement: ctx.placement,
        widthPx: block.widthPx,
      },
    ];
  });
}

describe.skipIf(!ocrRoot || !existsSync(ocrRoot) || !existsSync(path.join(out, 'scanpages')))('recreate corpus: scanned papers (local only)', () => {
  it('lists every drawing found on a scanned page, with its recognised words', async () => {
    const rows: FigureRow[] = [];
    for (const folder of readdirSync(path.join(out, 'scanpages')).sort()) {
      const pathTxt = path.join(ocrRoot, folder, 'path.txt');
      if (!existsSync(pathTxt)) continue;
      const rel = readFileSync(pathTxt, 'utf8').trim();
      if (filter && !filter.test(rel)) continue;
      try {
        rows.push(...(await scanFiguresOf(folder, rel)));
      } catch (error) {
        console.warn(rel, error);
      }
    }
    writeFileSync(path.join(out, 'scans.json'), JSON.stringify(rows, null, 1));
    expect(rows.length).toBeGreaterThanOrEqual(0);
  }, 3_600_000);
});

describe.skipIf(!root || !existsSync(root) || !!ocrRoot)('recreate corpus (local only)', () => {
  it('lists every picture the importer keeps, with what Recreate would send', async () => {
    mkdirSync(out, { recursive: true });
    const files = walkPdfs(root).filter((f) => !filter || filter.test(path.relative(root, f)));
    const rows: FigureRow[] = [];
    for (const file of files) {
      try {
        rows.push(...(await figuresOf(file)));
      } catch {
        // An unreadable file has no figures to list.
      }
    }
    writeFileSync(path.join(out, 'figures.json'), JSON.stringify(rows, null, 1));
    expect(rows.length).toBeGreaterThanOrEqual(0);
  }, 3_600_000);
});
