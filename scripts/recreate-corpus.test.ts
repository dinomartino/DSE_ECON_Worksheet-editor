/**
 * Hand-run, local-only harness (k-0670): import real school papers and list every picture the
 * importer keeps, with what ✦ Recreate as diagram would send for it (the words the PDF printed
 * in its box, the question around it, where it sits). Real papers never enter the repo: the
 * folder is named by an env var, outputs go outside the repo, and without it the test skips.
 *
 *   RECREATE_CORPUS=/root/mock-corpus/raw RECREATE_OUT=/root/mock-corpus/recreate \
 *     RECREATE_FILTER='P1|Paper ?1|P2' nice -n 10 npx vitest run scripts/recreate-corpus.test.ts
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
  lines: PictureLine[];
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

describe.skipIf(!root || !existsSync(root))('recreate corpus (local only)', () => {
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
