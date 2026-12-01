/**
 * Ruled tables as a PDF draws them (k-0661), for the PDF importer's tests: every cell edge its
 * own thin rule, as Word exports a bordered table.
 */
import type { PdfBox } from '@/import/pdfLayout';

/**
 * The rules of a grid. `xs` left to right, `ys` top first (PDF points, y up). `skip(kind, r,
 * c)` leaves an edge out: a level edge is row line `r` under column `c`, an upright one is
 * column line `c` beside row `r`.
 */
export function ruledGrid(xs: readonly number[], ys: readonly number[], skip: (kind: 'h' | 'v', r: number, c: number) => boolean = () => false): PdfBox[] {
  const out: PdfBox[] = [];
  for (let r = 0; r < ys.length; r++) for (let c = 0; c + 1 < xs.length; c++) if (!skip('h', r, c)) out.push({ x: xs[c], y: ys[r], w: xs[c + 1] - xs[c], h: 0.5 });
  for (let c = 0; c < xs.length; c++) for (let r = 0; r + 1 < ys.length; r++) if (!skip('v', r, c)) out.push({ x: xs[c], y: ys[r + 1], w: 0.5, h: ys[r] - ys[r + 1] });
  return out;
}
