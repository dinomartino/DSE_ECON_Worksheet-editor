/**
 * Ruled tables in a PDF (k-0661): a table drawn with borders is read by its rules, not by
 * the gaps in its text. The rules give the rows (a cell whose text wraps onto two lines, or
 * a head stacked on three, is still one row), the columns (an empty cell is still a cell)
 * and the merges (a head spanning two columns has no rule between them). Pure geometry:
 * thin rules and positioned items in, grids out; `pdfLayout.ts` turns each grid row into a
 * reader line with `cells` and a `tableRow`, as a `.docx` table's rows are (k-0491).
 * Coordinates are PDF points, y up from the page's bottom.
 */
import type { PdfBox, PdfItem } from './pdfLayout';

/** One cell of a grid row, by grid column. */
export interface GridCell {
  items: PdfItem[];
  colSpan?: number;
  rowSpan?: number;
  /** Under a merge from the left or above: holds the place, prints nothing. */
  covered?: true;
}

export interface GridRow {
  /** The row's band between its rules. */
  top: number;
  bottom: number;
  cells: GridCell[];
}

export interface Grid {
  box: PdfBox;
  /** Column edges, left to right (one more than the columns). */
  xs: number[];
  rows: GridRow[];
}

/** Rules closer than this (pt) are one line: a border drawn twice, or a cell's edge beside its neighbour's. */
const SNAP = 2;

interface Seg {
  /** Where it runs across (x for a level rule, y for an upright one). */
  at: number;
  from: number;
  to: number;
}

const level = (r: PdfBox) => r.h <= 1.5 && r.w >= 4;
const upright = (r: PdfBox) => r.w <= 1.5 && r.h >= 4;

/** Collinear pieces that touch become one segment. */
function joinSegs(segs: Seg[]): Seg[] {
  const sorted = [...segs].sort((a, b) => a.at - b.at || a.from - b.from);
  const out: Seg[] = [];
  for (const s of sorted) {
    const last = out.find((o) => Math.abs(o.at - s.at) <= SNAP && s.from <= o.to + SNAP && s.to >= o.from - SNAP);
    if (last) {
      last.from = Math.min(last.from, s.from);
      last.to = Math.max(last.to, s.to);
    } else out.push({ ...s });
  }
  return out;
}

/** Distinct positions, those within `SNAP` of one another taken as one. */
function distinct(values: number[]): number[] {
  const out: number[] = [];
  for (const v of [...values].sort((a, b) => a - b)) {
    if (out.length && v - out[out.length - 1] <= SNAP) continue;
    out.push(v);
  }
  return out;
}

/** How much of [a, b] the segments at `at` cover, 0–1. */
function covered(segs: readonly Seg[], at: number, a: number, b: number): number {
  const spans = segs
    .filter((s) => Math.abs(s.at - at) <= SNAP && s.to > a && s.from < b)
    .map((s) => [Math.max(a, s.from), Math.min(b, s.to)] as const)
    .sort((p, q) => p[0] - q[0]);
  let total = 0;
  let reach = a;
  for (const [x0, x1] of spans) {
    if (x1 <= reach) continue;
    total += x1 - Math.max(x0, reach);
    reach = x1;
  }
  return b > a ? total / (b - a) : 0;
}

const colAt = (xs: readonly number[], x: number) => xs.findIndex((x0, c) => c < xs.length - 1 && x >= x0 && x <= xs[c + 1]);
const bandAt = (ys: readonly number[], y: number) => ys.findIndex((y0, r) => r < ys.length - 1 && y <= y0 && y >= ys[r + 1]);
const mid = (it: PdfItem) => ({ x: it.x + it.w / 2, y: it.y + it.size * 0.3 });

/** Items on one baseline, top line first. */
function baselines(items: readonly PdfItem[]): PdfItem[][] {
  const lines: PdfItem[][] = [];
  for (const it of [...items].sort((a, b) => b.y - a.y)) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line[0].y - it.y) <= Math.max(line[0].size, it.size) * 0.5) line.push(it);
    else lines.push([it]);
  }
  return lines.map((l) => l.sort((a, b) => a.x - b.x));
}

/**
 * Rules between data rows the table left out: inside one band, a line that starts with a row
 * label and has entries in two or more columns, a figure among them, is a row of its own. A
 * cell's wrapped text (one column only, or going on in lower case), figures set level with
 * the middle of a two-line label, and a head stacked on several lines (no figures) stay in
 * their row; so does a balance sheet's side (one column per line).
 */
function unruledRows(items: readonly PdfItem[], ys: readonly number[], xs: readonly number[]): Seg[] {
  const out: Seg[] = [];
  for (let r = 0; r + 1 < ys.length; r++) {
    const lines = baselines(items.filter((it) => it.str.trim() && bandAt(ys, mid(it).y) === r));
    for (let k = 1; k < lines.length; k++) {
      const line = lines[k];
      const cols = new Set(line.map((it) => colAt(xs, mid(it).x)).filter((c) => c >= 0));
      const text = line.map((it) => it.str).join(' ');
      if (cols.size < 2 || !cols.has(0) || !/\d/.test(text) || /^[a-z]/.test(line[0].str.trim())) continue;
      const prev = lines[k - 1];
      const size = Math.max(...line.map((it) => it.size));
      const at = (Math.min(...prev.map((it) => it.y)) + Math.max(...line.map((it) => it.y)) + size * 0.6) / 2;
      out.push({ at, from: xs[0], to: xs[xs.length - 1] });
    }
  }
  return out;
}

/**
 * Columns set off by space alone: inside one ruled column, an x no item crosses in any row
 * that has several entries there, with entries on both sides in two rows or more ("60  OR
 * 30", the "and" between two heads). Each band its items do not cross gets the rule; a head
 * across it (a band whose item crosses) spans both.
 */
function unruledColumns(items: readonly PdfItem[], ys: readonly number[], xs: readonly number[]): Seg[] {
  const out: Seg[] = [];
  const size = items.length ? [...items.map((it) => it.size)].sort((a, b) => a - b)[Math.floor(items.length / 2)] : 10;
  for (let c = 0; c + 1 < xs.length; c++) {
    const inCol = items.filter((it) => colAt(xs, mid(it).x) === c && it.str.trim());
    const bands = Array.from({ length: ys.length - 1 }, (_, r) => inCol.filter((it) => bandAt(ys, mid(it).y) === r).sort((a, b) => a.x - b.x));
    const pieces = (row: PdfItem[]) => {
      const segs: Array<[number, number]> = [];
      for (const it of row) {
        const last = segs[segs.length - 1];
        if (last && it.x - last[1] < size * 0.7) last[1] = Math.max(last[1], it.x + it.w);
        else segs.push([it.x, it.x + it.w]);
      }
      return segs;
    };
    const multi = bands.map(pieces).filter((segs) => segs.length >= 2);
    if (multi.length < 2) continue;
    let free: Array<[number, number]> = [[xs[c] + 1, xs[c + 1] - 1]];
    for (const [a, b] of multi.flat()) free = free.flatMap(([f0, f1]): Array<[number, number]> => (b <= f0 || a >= f1 ? [[f0, f1]] : [...(a > f0 ? [[f0, a] as [number, number]] : []), ...(b < f1 ? [[b, f1] as [number, number]] : [])]));
    for (const [f0, f1] of free) {
      if (f1 - f0 < size * 0.6 || f0 <= xs[c] + 1 || f1 >= xs[c + 1] - 1) continue;
      const x = (f0 + f1) / 2;
      if (multi.filter((segs) => segs.some(([, b]) => b <= f0) && segs.some(([a]) => a >= f1)).length < 2) continue;
      bands.forEach((row, r) => {
        if (!row.some((it) => it.x < x && it.x + it.w > x)) out.push({ at: x, from: ys[r + 1], to: ys[r] });
      });
    }
  }
  return out;
}

const cellText = (c: GridCell) => c.items.map((it) => it.str).join(' ').replace(/\s+/g, ' ').trim();
const MARKS_HEAD = /^(?:marks?|分數?|分)$/i;
// One digit at a time: `\d{1,2}` inside the repeat split a run of digits every possible way, so a cell
// of about forty digits never finished.
export const MARKS_ONLY = /^(?:[(（]?\d[)）]?|\d\s*@|max\.?\s*:?\s*\d|\s)+$/i;

/**
 * A marking scheme laid out in a ruled table ("Question | Suggested answers | Marks", a
 * levels table): its points are lines with their marks beside them, which the answer reader
 * takes line by line, so it is left to the lines (k-0661). Known by a "Marks" head, or a
 * column of marks stacked down a cell ("1", "1", "1" beside three points).
 */
function markingTable(rows: readonly GridRow[]): boolean {
  if (rows.some((r) => r.cells.some((c) => !c.covered && MARKS_HEAD.test(cellText(c))))) return true;
  const cols = rows[0]?.cells.length ?? 0;
  for (let c = 0; c < cols; c++) {
    const filled = rows.map((r) => r.cells[c]).filter((cell) => !cell.covered && cellText(cell));
    if (filled.length && filled.every((cell) => MARKS_ONLY.test(cellText(cell))) && filled.some((cell) => baselines(cell.items).length >= 2)) return true;
  }
  return false;
}

/**
 * The page's ruled grids: level and upright rules that meet, with at least two rows and two
 * columns. Never a page frame, a lone box (one cell: a framed passage) or a grid whose cells
 * hold paragraphs (a framed answer page, a whole boxed question).
 */
export function ruledGrids(rules: readonly PdfBox[], items: readonly PdfItem[], page: { width: number; height: number }): Grid[] {
  const hs = joinSegs(rules.filter(level).map((r) => ({ at: r.y + r.h / 2, from: r.x, to: r.x + r.w })));
  const vs = joinSegs(rules.filter(upright).map((r) => ({ at: r.x + r.w / 2, from: r.y, to: r.y + r.h })));
  if (hs.length < 2 || vs.length < 2) return [];

  // Rules that cross or touch are one structure (union-find over level × upright).
  const parent = [...hs, ...vs].map((_, k) => k);
  const find = (k: number): number => (parent[k] === k ? k : (parent[k] = find(parent[k])));
  hs.forEach((h, i) =>
    vs.forEach((v, j) => {
      if (v.at >= h.from - SNAP && v.at <= h.to + SNAP && h.at >= v.from - SNAP && h.at <= v.to + SNAP) parent[find(i)] = find(hs.length + j);
    }),
  );
  const groups = new Map<number, { h: Seg[]; v: Seg[] }>();
  hs.forEach((h, i) => {
    const g = groups.get(find(i)) ?? { h: [], v: [] };
    g.h.push(h);
    groups.set(find(i), g);
  });
  vs.forEach((v, j) => {
    const g = groups.get(find(hs.length + j)) ?? { h: [], v: [] };
    g.v.push(v);
    groups.set(find(hs.length + j), g);
  });

  const grids: Grid[] = [];
  for (const { h, v } of groups.values()) {
    let ys = distinct(h.map((s) => s.at)).reverse(); // top first
    let xs = distinct(v.map((s) => s.at));
    if (ys.length < 3 || xs.length < 3) continue;
    const box = { x: xs[0], y: ys[ys.length - 1], w: xs[xs.length - 1] - xs[0], h: ys[0] - ys[ys.length - 1] };
    if (box.w > page.width * 0.95 && box.h > page.height * 0.7) continue;
    // Most cell edges drawn: a table, even one whose empty corner cell has no border; boxes of
    // a diagram joined by lines leave most of their bounding grid open.
    const edges: boolean[] = [];
    for (let r = 0; r < ys.length; r++) for (let c = 0; c + 1 < xs.length; c++) edges.push(covered(h, ys[r], xs[c], xs[c + 1]) >= 0.5);
    for (let c = 0; c < xs.length; c++) for (let r = 0; r + 1 < ys.length; r++) edges.push(covered(v, xs[c], ys[r + 1], ys[r]) >= 0.5);
    if (edges.filter(Boolean).length < edges.length * 0.75) continue;
    const inside = items.filter((it) => {
      const cx = it.x + it.w / 2;
      const cy = it.y + it.size * 0.3;
      return cx > box.x && cx < box.x + box.w && cy > box.y && cy < box.y + box.h;
    });
    // Text struck through by a rule is no table's: boxes of a diagram, a connector at mid-height.
    const struck = inside.some(
      (it) =>
        h.some((r) => r.at > it.y - it.size * 0.1 + 1 && r.at < it.y + it.size * 0.7 - 1 && r.from < it.x + it.w - 1 && r.to > it.x + 1) ||
        v.some((r) => r.at > it.x + 1 && r.at < it.x + it.w - 1 && r.from < it.y + it.size * 0.6 && r.to > it.y),
    );
    if (struck) continue;
    // Rows and columns the rules leave out: data rows under one rule ("Items | $ million" over
    // five rows ruled only above and below), and a column set off by space alone ("60  OR  30").
    h.push(...unruledRows(inside, ys, xs));
    ys = distinct(h.map((s) => s.at)).reverse();
    v.push(...unruledColumns(inside, ys, xs));
    xs = distinct(v.map((s) => s.at));
    const nRows = ys.length - 1;
    const nCols = xs.length - 1;
    const rowOf = (it: PdfItem) => {
      const cy = it.y + it.size * 0.3;
      const k = ys.findIndex((y, r) => r < nRows && cy <= y && cy >= ys[r + 1]);
      return k;
    };
    const colOf = (it: PdfItem) => {
      const cx = it.x + it.w / 2;
      return xs.findIndex((x, c) => c < nCols && cx >= x && cx <= xs[c + 1]);
    };
    const rows: GridRow[] = Array.from({ length: nRows }, (_, r) => ({
      top: ys[r],
      bottom: ys[r + 1],
      cells: Array.from({ length: nCols }, (): GridCell => ({ items: [] })),
    }));
    for (const it of inside) {
      const r = rowOf(it);
      const c = colOf(it);
      if (r >= 0 && c >= 0) rows[r].cells[c].items.push(it);
    }
    // Merges: no rule between two cells of a row (across), or between two rows of a column (down).
    for (let r = 0; r < nRows; r++) {
      for (let c = 0; c < nCols; c++) {
        const cell = rows[r].cells[c];
        if (cell.covered) continue;
        let span = 1;
        while (c + span < nCols && covered(v, xs[c + span], ys[r + 1], ys[r]) < 0.5) span++;
        let down = 1;
        while (r + down < nRows && covered(h, ys[r + down], xs[c], xs[c + span]) < 0.5) down++;
        if (span > 1) cell.colSpan = span;
        if (down > 1) cell.rowSpan = down;
        for (let rr = r; rr < r + down; rr++) {
          for (let cc = c; cc < c + span; cc++) {
            if (rr === r && cc === c) continue;
            const under = rows[rr].cells[cc];
            cell.items.push(...under.items);
            under.items = [];
            under.covered = true;
          }
        }
      }
    }
    // A grid with paragraphs in its cells (a framed answer page, a whole boxed question) is not
    // a table of data, nor is one with a single filled cell (a box with a caption row).
    const cells = rows.flatMap((row) => row.cells.filter((c) => !c.covered));
    const filled = cells.filter((c) => c.items.some((it) => it.str.trim()));
    if (filled.length < 2) continue;
    const lines = (c: GridCell) => new Set(c.items.map((it) => Math.round(it.y / Math.max(1, it.size * 0.6)))).size;
    if (filled.some((c) => lines(c) > 8)) continue;
    const chars = filled.reduce((n, c) => n + c.items.reduce((m, it) => m + it.str.length, 0), 0);
    if (chars / filled.length > 220) continue;
    if (markingTable(rows)) continue;
    grids.push({ box, xs, rows });
  }
  return grids.sort((a, b) => b.box.y + b.box.h - (a.box.y + a.box.h));
}
