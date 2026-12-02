/**
 * Hand-run, local-only harness (k-0670b): the line check re-run on saved live results, at no
 * cost. Each saved reply is compiled again and its copy checked against the picture's lines as
 * the importer now keeps them (`scripts/recreate-corpus.test.ts` writes them to figures.json).
 *
 *   RECREATE_DIR=/root/mock-corpus/recreate/k0670b \
 *   RECREATE_RESULTS=/home/workspace/Outbox/k-0670/eval/live1-summary.json,… \
 *     npx vitest run scripts/recreate-lines.test.ts
 *
 * Writes `<dir>/lines-check.json`: per figure, what the picture's lines read as, the copy's, and
 * what the check found. Without both variables the test skips. Real papers never enter the repo.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkLines } from '@/diagramRecreate/check';
import { readFigure, strokesOfPicture, strokesOfSvg } from '@/diagramRecreate/lines';
import { checkReply } from '@/diagramRecreate/run';
import type { PictureLine } from '@/model/types';
import { diagramSize, diagramSvg } from '@/render/diagram';

const dir = process.env.RECREATE_DIR ?? '';
const files = (process.env.RECREATE_RESULTS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

interface Row {
  id: string;
  lines?: PictureLine[];
  widthPx: number;
}

describe.skipIf(!dir || !existsSync(path.join(dir, 'figures.json')) || !files.length)('the line check on saved results (local only)', () => {
  it('re-checks every saved copy against its picture’s lines', () => {
    const rows = new Map((JSON.parse(readFileSync(path.join(dir, 'figures.json'), 'utf8')) as Row[]).map((r) => [r.id, r]));
    // The last result with replies per figure (a later run may only have skipped it).
    const saved = new Map<string, { replies?: string[] }>();
    for (const f of files) for (const r of JSON.parse(readFileSync(f, 'utf8')).results) if (r.replies || !saved.has(r.id)) saved.set(r.id, r);
    const out: unknown[] = [];
    for (const [id, result] of saved) {
      const row = rows.get(id);
      if (!row || !result.replies?.length) {
        out.push({ id, copy: 'none' });
        continue;
      }
      const base = { image: { dataUrl: '' }, pictureWords: [], question: '', sides: ['en'] as const, placement: 'question' as const, widthPx: row.widthPx };
      // The reply the run kept: one that draws, fewest errors.
      const kept = result.replies
        .map((t) => checkReply(t, { ...base, sides: ['en'] }))
        .filter((c) => c?.block)
        .sort((a, b) => a!.issues.filter((i) => i.level === 'error').length - b!.issues.filter((i) => i.level === 'error').length)[0];
      if (!kept?.block) {
        out.push({ id, copy: 'none' });
        continue;
      }
      const diagram = kept.block.diagram;
      const checked = checkLines(diagram, row.lines, 'en', row.widthPx);
      const svg = diagramSvg(diagram, { ...diagramSize(diagram, row.widthPx, 'en'), language: 'en', answers: 'show' });
      out.push({
        id,
        lines: checked.lines,
        issues: checked.issues.map((i) => i.text),
        picture: row.lines ? readFigure(strokesOfPicture(row.lines)) : null,
        copy: readFigure(strokesOfSvg(svg)),
      });
    }
    writeFileSync(path.join(dir, 'lines-check.json'), JSON.stringify(out, null, 1));
    expect(out.length).toBe(saved.size);
  });
});
