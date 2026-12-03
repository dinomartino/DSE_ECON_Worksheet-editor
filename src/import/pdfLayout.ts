/**
 * PDF page geometry → reader lines. Pure: positioned text items in, `RawLine`s out, so
 * every layout rule is tested on plain arrays; pdf.js extraction is `readPdf.ts`.
 *
 * Per page: rows by baseline; running headers/footers (same text, same place, most pages)
 * dropped; two-column bands read column by column; items on one row re-attached by x
 * (detached option letters, hanging question numbers, right-aligned marks). Then rows in
 * aligned columns become table cells and wrapped lines are joined into paragraphs, so the
 * engine reads a PDF in `paragraph` mode and never joins twice.
 * Coordinates are PDF points, y up from the page's bottom; `y` is a baseline.
 */
import { normalizeRuns } from '@/model/text';
import type { PictureLine } from '@/model/types';
import { bareOptionLetter, labelLevel, loneOptionLabel, marksOnly, parseLabel, trailingMarks } from './labels';
import { labelZone, repeatKey, tidyText } from './normalize';
import type { RawLine, RawRun } from './readPlain';
import type { PageChrome } from './pageChrome';
import { isCaption } from './figures';
import { pdfChrome } from './pdfChrome';
import { pairByPlace } from './pictureOptions';
import { ruledGrids, type Grid } from './pdfTables';
import type { Family, ReaderCell, ReaderRow, ReaderTable } from './types';
import { joinRuns } from './walk';

export interface PdfItem {
  str: string;
  x: number;
  y: number;
  w: number;
  size: number;
  bold?: boolean;
  italic?: boolean;
  rotated?: boolean;
  /** Read by OCR: its size and baseline come from a detector's box, too rough to tell a subscript by. */
  ocr?: boolean;
}

export interface PdfBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the operator list drew: a picture, a thin rule, or any other painted path. */
export interface PdfGraphic {
  kind: 'image' | 'rule' | 'shape';
  box: PdfBox;
  /** A path with curves or slanted segments (graph lines), not only boxes. */
  curved?: boolean;
  /** A picture whose region is already measured, labels and all (a scan's drawing): never grown. */
  placed?: boolean;
  /**
   * Painted in white or see-through (k-0669): a white box behind text, or a watermark across
   * the page. It is not a figure, a rule or a link between two drawings, so the text and
   * pictures under it read as if it were not there.
   */
  faint?: boolean;
  /**
   * A stroked path's own pieces (k-0670b): one flat `x, y, x, y…` polyline per sub-path, in the
   * page's points (y up, as `box`), curves flattened. ✦ Recreate as diagram checks its copy
   * against a figure's lines. Absent on fills, pictures and OCR pages.
   */
  strokes?: number[][];
  /** Stroked with a dash pattern (a guide line). */
  dashed?: boolean;
}

export interface PdfPage {
  width: number;
  height: number;
  items: PdfItem[];
  graphics?: PdfGraphic[];
}

/** A reader line with its place; `figure` marks a picture region (a slot, or a crop). */
export interface PdfLine extends RawLine {
  page: number;
  x: number;
  y: number;
  figure?: PdfBox;
}

export interface PdfLayoutOptions {
  /** How far (pt) a running header may move between pages: 3 for a PDF; scanned pages drift. */
  tolerance?: number;
  /** Keep each figure's stroked lines (`ImageRef.lines`, k-0670b): a text PDF's, never OCR's. */
  vectors?: boolean;
}

export interface PdfLayout {
  lines: PdfLine[];
  /** The first large-type line near the top of the first page. */
  heading?: string;
  /** Running header and footer, page 1's own, and the masthead (its rows are not in `lines`). */
  chrome?: PageChrome;
}

// ---- small helpers ----

const CJK = /[㐀-鿿豈-﫿＀-￯　-〿]/;
const PAGE_NUMBER = /^[-–—\s]*(?:page\s*)?\d{1,3}(?:\s*(?:\/|of)\s*\d{1,3})?[-–—\s]*$|^第\s*\d{1,3}\s*頁/i;
const ENDS_SENTENCE = /[.?!。？！:：;；]["'”’)]?$/;

const right = (it: PdfItem) => it.x + it.w;
const plain = (runs: readonly RawRun[]) => runs.map((r) => r.text).join('');

function percentile(values: number[], p: number, fallback: number): number {
  if (!values.length) return fallback;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

/** A whole item that is only a label: "1." "(a)" "A." "(1)" "第3題". */
export function isLabelText(text: string): boolean {
  const t = text.trim();
  const label = t && parseLabel(labelZone(`${t} `));
  return !!label && label.text.trim().length >= t.length;
}

/**
 * A row of options set apart where one lost its dot ("A. …   B …   C. …   D. …"): three or
 * more segments, the others option labels of one family, the bare letter in its place in the run.
 * Split like any option row; `lines.ts` gives the letter its label from the run.
 */
function optionRowWithBareLetter(texts: readonly string[]): boolean {
  let family: string | undefined;
  let bare = 0;
  const values = texts.map((t) => {
    const label = parseLabel(labelZone(t));
    if (label && label.length < t.length && labelLevel(label.family) === 'option') {
      if (family && family !== label.family) return NaN;
      family = label.family;
      return label.value;
    }
    bare++;
    return bareOptionLetter(t)?.value ?? NaN;
  });
  return bare === 1 && texts.length >= 3 && !!family && values.every((v, k) => k === 0 || v === values[k - 1] + 1);
}

const contains = (box: PdfBox, x: number, y: number, pad = 0) =>
  x >= box.x - pad && x <= box.x + box.w + pad && y >= box.y - pad && y <= box.y + box.h + pad;

const overlaps = (a: PdfBox, b: PdfBox, pad = 0) =>
  a.x - pad <= b.x + b.w && b.x - pad <= a.x + a.w && a.y - pad <= b.y + b.h && b.y - pad <= a.y + a.h;

const union = (a: PdfBox, b: PdfBox): PdfBox => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

// ---- figures and rules ----

/**
 * The words printed inside a figure's box, in reading order (k-0670): a subscript or any piece
 * set close after its neighbour on one line joins it ("S" + "1" → "S1", "Price" + "($)").
 */
export function figureWords(items: readonly PdfItem[]): string[] {
  const sorted = [...items].filter((it) => it.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  // A subscript (a smaller piece set right after a larger one) goes on its base's line and links
  // no lines itself: between two labels set one above the other ("Md0" over "Md1") it chained
  // them into one line, and one word (k-0670e).
  const baseOf = (it: PdfItem) =>
    sorted.find((o) => o !== it && it.size < o.size * 0.85 && Math.abs(o.y - it.y) <= o.size * 0.6 && it.x - (o.x + o.w) >= -1 && it.x - (o.x + o.w) <= o.size * 0.3);
  const bases = new Map(sorted.map((it) => [it, baseOf(it)] as const));
  const lines: PdfItem[][] = [];
  for (const it of sorted) {
    if (bases.get(it)) continue;
    const line = lines.find((l) => l.some((o) => Math.abs(o.y - it.y) <= Math.max(o.size, it.size) * 0.6));
    if (line) line.push(it);
    else lines.push([it]);
  }
  for (const [it, base] of bases) {
    if (!base) continue;
    let root: PdfItem = base;
    for (let up = bases.get(root); up; up = bases.get(root)) root = up;
    lines.find((l) => l.includes(root))?.push(it);
  }
  const out: string[] = [];
  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
    let word = '';
    let end = -Infinity;
    for (const it of line) {
      const gap = it.x - end;
      const size = Math.max(it.size, 1);
      if (word && gap > size * 0.9) {
        out.push(word.trim());
        word = '';
      }
      word += word && gap > size * 0.2 ? ` ${it.str.trim()}` : it.str.trim();
      end = it.x + it.w;
    }
    if (word.trim()) out.push(word.trim());
  }
  return out.filter(Boolean).slice(0, 80);
}

/** The most lines one picture keeps (a dense chart's hatching stops there). */
const MAX_FIGURE_LINES = 400;

/**
 * The stroked lines drawn inside a figure's box (k-0670b), scaled so the box's longer side runs
 * 0–1000, y down from its top: the importer's own reading of the drawing, which ✦ Recreate as
 * diagram checks its copy against. Near-repeated points go; a piece under one unit long goes.
 */
export function figureLines(box: PdfBox, graphics: readonly PdfGraphic[]): PictureLine[] {
  const scale = 1000 / Math.max(box.w, box.h, 1);
  const out: PictureLine[] = [];
  for (const g of graphics) {
    if (!g.strokes || g.faint || !contains(box, g.box.x + g.box.w / 2, g.box.y + g.box.h / 2, 2)) continue;
    for (const piece of g.strokes) {
      const d: number[] = [];
      for (let k = 0; k + 1 < piece.length; k += 2) {
        const x = Math.round((piece[k] - box.x) * scale);
        const y = Math.round((box.y + box.h - piece[k + 1]) * scale);
        const n = d.length;
        if (n && Math.abs(d[n - 2] - x) < 1 && Math.abs(d[n - 1] - y) < 1) continue;
        d.push(x, y);
      }
      if (d.length < 4) continue;
      out.push({ d, ...(g.dashed ? { dashed: true as const } : {}) });
      if (out.length >= MAX_FIGURE_LINES) return out;
    }
  }
  return out;
}

/** Ends like a sentence or carries a mark ("(2 marks)"): text, never a label on a drawing. */
const NOT_A_LABEL = /[.?？!！。；;]$|[(（]\s*\d{1,2}\s*(?:marks?|分)\s*[)）]$/i;

/** Each row's non-blank items, split where a gap wider than a type size and a half falls. */
function textRuns(items: readonly PdfItem[]): PdfItem[][] {
  return rowsOf(items.filter((it) => it.str.trim())).flatMap((row) => {
    const runs: PdfItem[][] = [];
    for (const it of row.items) {
      const run = runs[runs.length - 1];
      const last = run?.[run.length - 1];
      if (last && it.x - right(last) <= Math.max(it.size, last.size) * 1.5) run.push(it);
      else runs.push([it]);
    }
    return runs;
  });
}

/**
 * A rule that stays by a drawing (an axis, a tick, a guide), not a border that runs far past
 * it: it lies within the drawing's box widened by a third of its size (24 pt at least).
 */
function staysBy(core: PdfBox, r: PdfBox): boolean {
  const dx = Math.max(24, core.w * 0.35);
  const dy = Math.max(24, core.h * 0.35);
  return r.x >= core.x - dx && r.x + r.w <= core.x + core.w + dx && r.y >= core.y - dy && r.y + r.h <= core.y + core.h + dy;
}

/**
 * A drawing set in a ruled table (a question laid out in cells, a graph above its options
 * table) touches the cell borders, so the touching graphics take in the whole table and its
 * text (k-0670 audit item 6). Cut such a group back to its drawings, each cluster with the
 * rules that stay by it, when the whole box would hold text that is no label (a sentence, an
 * option) outside them. Null when there is nothing to cut: the group stays whole.
 */
function framedDrawings(
  group: readonly PdfGraphic[],
  whole: PdfBox,
  isDrawing: (g: PdfGraphic) => boolean,
  prose: readonly PdfItem[][],
): Array<{ box: PdfBox; core: PdfBox }> | null {
  const rules = group.filter((g) => g.kind === 'rule');
  const drawings = group.filter((g) => g.kind !== 'rule' && isDrawing(g));
  if (!rules.length || !drawings.length || group.some((g) => g.placed)) return null;
  const centre = (run: PdfItem[]) => ({ x: (run[0].x + right(run[run.length - 1])) / 2, y: run[0].y + run[0].size * 0.3 });
  const stray = prose.filter((run) => {
    const c = centre(run);
    return contains(whole, c.x, c.y);
  });
  if (!stray.length) return null;

  // Drawings that touch are one cluster, as the whole group was, but with no rule between them.
  const parent = drawings.map((_, k) => k);
  const find = (k: number): number => (parent[k] === k ? k : (parent[k] = find(parent[k])));
  for (let a = 0; a < drawings.length; a++) for (let b = a + 1; b < drawings.length; b++) if (overlaps(drawings[a].box, drawings[b].box, 3)) parent[find(a)] = find(b);
  const clusters = new Map<number, PdfBox>();
  drawings.forEach((g, k) => clusters.set(find(k), clusters.has(find(k)) ? union(clusters.get(find(k))!, g.box) : g.box));

  const out: Array<{ box: PdfBox; core: PdfBox }> = [];
  for (const core of clusters.values()) {
    let box = core;
    for (let grown = true; grown; ) {
      grown = false;
      for (const r of rules) {
        if (!overlaps(box, r.box, 3) || !staysBy(core, r.box)) continue;
        const next = union(box, r.box);
        if (next.w !== box.w || next.h !== box.h) grown = true;
        box = next;
      }
    }
    out.push({ box, core });
  }
  // Only worth it when the text that is no label falls outside every cut box.
  const kept = stray.filter((run) => {
    const c = centre(run);
    return out.some((o) => contains(o.box, c.x, c.y, 2));
  });
  return kept.length < stray.length ? out : null;
}

/**
 * Picture regions: images, and clusters of paths with a drawing in them (a curve or slant,
 * or a filled shape with no text on it). Rules alone are table borders and answer lines;
 * a path behind text is a shaded cell or a frame. A region that covers most of a page
 * that has text is a background (an OCR'd scan), not a figure; nor is a faint mark (a white
 * box, a watermark), which is left out altogether.
 */
export function findFigures(page: PdfPage): { figures: PdfBox[]; rules: PdfBox[] } {
  const graphics = (page.graphics ?? []).filter((g) => !g.faint);
  const rules = graphics.filter((g) => g.kind === 'rule').map((g) => g.box);
  const centres = page.items.filter((it) => it.str.trim()).map((it) => ({ x: it.x + it.w / 2, y: it.y + it.size * 0.3 }));
  const area = page.width * page.height;
  const isDrawing = (g: PdfGraphic) =>
    g.kind === 'image' || (g.kind === 'shape' && (g.curved || !centres.some((c) => contains(g.box, c.x, c.y))));
  // A filled box behind text (a shaded cell, a frame) or a page-sized path is never part of a picture.
  const drawn = graphics
    .filter((g) => g.kind === 'image' || g.kind === 'rule' || (isDrawing(g) && g.box.w * g.box.h < area * 0.9))
    .sort((a, b) => a.box.x - b.box.x);

  // Union-find over graphics that touch, swept by x so a dense chart stays fast.
  const parent = drawn.map((_, k) => k);
  const find = (k: number): number => (parent[k] === k ? k : (parent[k] = find(parent[k])));
  for (let a = 0; a < drawn.length; a++) {
    const reach = drawn[a].box.x + drawn[a].box.w + 3;
    for (let b = a + 1; b < drawn.length && drawn[b].box.x <= reach; b++) if (overlaps(drawn[a].box, drawn[b].box, 3)) parent[find(a)] = find(b);
  }
  const groups = new Map<number, PdfGraphic[]>();
  for (let k = 0; k < drawn.length; k++) groups.set(find(k), [...(groups.get(find(k)) ?? []), drawn[k]]);

  // A label is judged with the items it runs on with: never one that starts with a label
  // ("A. …"), a caption ("Figure 1"), a sentence ("Study the graph below.") or a marked line.
  const runs = textRuns(page.items);
  const isLabelRun = (run: PdfItem[]) => {
    const t = run.map((it) => it.str).join('').trim();
    return t.length <= 24 && !run.some((it) => it.rotated) && !parseLabel(labelZone(t)) && !isCaption(t) && !NOT_A_LABEL.test(t);
  };
  // Text that is no label and no caption: a caption ("Figure 5") sits by its picture, never in a table round it.
  const prose = runs.filter((run) => !isLabelRun(run) && !isCaption(run.map((it) => it.str).join('').trim()));

  const figures: PdfBox[] = [];
  const placed: boolean[] = [];
  /** A figure cut out of a table that framed it (k-0670 audit item 6): its drawings alone, which its rules must stay by. */
  const cores: Array<PdfBox | undefined> = [];
  for (const group of groups.values()) {
    if (!group.some(isDrawing)) continue;
    const whole = group.map((g) => g.box).reduce(union);
    const cut = framedDrawings(group, whole, isDrawing, prose);
    for (const { box, core } of cut ?? [{ box: whole, core: undefined }]) {
      if (box.w < 24 || box.h < 24) continue;
      const inside = page.items.filter((it) => it.str.trim() && contains(box, it.x + it.w / 2, it.y + it.size * 0.3));
      if (box.w * box.h > area * 0.5 && inside.length > 0) continue;
      // Text covering much of it: a table or a text box with a border, not a picture.
      if (inside.reduce((sum, it) => sum + it.w * it.size, 0) > box.w * box.h * 0.2) continue;
      figures.push(box);
      placed.push(group.every((g) => g.placed));
      cores.push(core);
    }
  }
  // Grow each figure by the axes beside it, then once by its short labels ("P", "Quantity",
  // "0"), so a crop shows them and they stay out of the text. Labels never chain.
  const labels = runs.filter(isLabelRun).flat();
  for (let k = 0; k < figures.length; k++) {
    if (placed[k]) continue;
    const core = cores[k];
    for (let grown = true; grown; ) {
      grown = false;
      for (const r of rules) {
        if (r.w > page.width * 0.6 || r.h > page.height * 0.6 || !overlaps(figures[k], r, 12)) continue;
        if (core && !staysBy(core, r)) continue;
        const next = union(figures[k], r);
        if (next.w !== figures[k].w || next.h !== figures[k].h) grown = true;
        figures[k] = next;
      }
    }
    const near = labels.map((it) => ({ x: it.x, y: it.y - it.size * 0.25, w: it.w, h: it.size * 1.2 })).filter((b) => overlaps(figures[k], b, 8));
    figures[k] = near.reduce(union, figures[k]);
  }
  // Merge figures that overlap after growing (a graph drawn in several clusters).
  for (let changed = true; changed; ) {
    changed = false;
    for (let a = 0; a < figures.length && !changed; a++) {
      for (let b = a + 1; b < figures.length && !changed; b++) {
        if (overlaps(figures[a], figures[b], 2)) {
          figures[a] = union(figures[a], figures[b]);
          figures.splice(b, 1);
          changed = true;
        }
      }
    }
  }
  return { figures, rules };
}

// ---- rows ----

interface Row {
  top: number;
  y: number;
  size: number;
  items: PdfItem[];
  figure?: PdfBox;
  /** A row of a ruled table (k-0661): its cells as the rules cut them. */
  grid?: { box: PdfBox; cells: RawRun[][]; row: ReaderRow };
}

/** How far two items overlap across the page (pt). */
const overlap = (a: PdfItem, b: PdfItem) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);

/** Group items by baseline (tolerance half the type size), each row sorted left to right. */
export function rowsOf(items: readonly PdfItem[]): Row[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Row[] = [];
  // The baseline of each row's largest type: a superscript sets a row's top, and a
  // subscript on the same line is still within reach of the text's own baseline (k-0480).
  const mainY = new Map<Row, { y: number; size: number }>();
  for (const it of sorted) {
    const row = rows[rows.length - 1];
    const main = row && mainY.get(row);
    const reach = row ? 0.5 * Math.max(it.size, row.size) : 0;
    // Two different pieces of text that overlap across the page are on two lines, however
    // close their baselines (a scheme's tall "2@" box between two lines drew them into one
    // row; k-0480). A piece drawn twice over itself (fake bold) still joins.
    const clash = row?.items.some((o) => o.str !== it.str && overlap(o, it) > 0.3 * Math.min(o.w, it.w) && Math.abs(o.y - it.y) > 0.6 * Math.min(o.size, it.size));
    if (row && !clash && (row.top - it.y <= reach || (main && Math.abs(main.y - it.y) <= reach && it.size < main.size))) {
      row.items.push(it);
      row.size = Math.max(row.size, it.size);
      if (main && it.size > main.size) mainY.set(row, { y: it.y, size: it.size });
    } else {
      const fresh = { top: it.y, y: it.y, size: it.size, items: [it] };
      rows.push(fresh);
      mainY.set(fresh, { y: it.y, size: it.size });
    }
  }
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
    row.y = row.items.reduce((best, it) => (it.w > best.w ? it : best)).y;
    // A bullet from a symbol font (Wingdings, Symbol) comes through as a private-use code: alone
    // at a line's start it is a bullet, "•", never a table cell of its own (k-0661).
    const first = row.items.find((it) => it.str.trim());
    if (first && FONT_BULLET.test(first.str.trim())) row.items[row.items.indexOf(first)] = { ...first, str: '•' };
  }
  return rows;
}

/** Symbol-font bullets: Symbol •, Wingdings ● ▪ ■ ➢ ❖ ✓ and the small bullet, as private-use codes. */
const FONT_BULLET = /^[\uF0B7\uF06C\uF09F\uF0A7\uF06E\uF0D8\uF076\uF0FC]$/;

const rowText = (row: Row) => row.items.map((it) => it.str.trim()).join(' ');
const rowLeft = (row: Row) => (row.figure ? row.figure.x : Math.min(...row.items.map((it) => it.x)));
const rowRight = (row: Row) => (row.figure ? row.figure.x + row.figure.w : Math.max(...row.items.map(right)));

/** Rows that repeat in the same place on most pages, and lone page numbers, in the top or bottom band. */
function noiseRows(pages: ReadonlyArray<{ page: PdfPage; rows: Row[] }>, tolerance = 3): Set<Row> {
  const noise = new Set<Row>();
  const edge = (p: PdfPage, row: Row) => row.y > p.height * 0.9 || row.y < p.height * 0.1;
  const byKey = new Map<string, Array<{ page: number; row: Row }>>();
  pages.forEach(({ page, rows }, k) => {
    for (const row of rows) {
      if (row.grid || !edge(page, row)) continue;
      if (PAGE_NUMBER.test(rowText(row))) noise.add(row);
      // A numbered line is content, however alike ("1. Define…", "2. Define…").
      const label = parseLabel(labelZone(`${row.items[0].str.trim()} `));
      if (label && labelLevel(label.family) === 'question') continue;
      const key = repeatKey(rowText(row));
      byKey.set(key, [...(byKey.get(key) ?? []), { page: k, row }]);
    }
  });
  const need = pages.length >= 3 ? Math.ceil(pages.length / 2) : 2;
  if (pages.length < 2) return noise;
  for (const entries of byKey.values()) {
    for (const e of entries) {
      const pagesHere = new Set(entries.filter((o) => Math.abs(o.row.y - e.row.y) <= tolerance).map((o) => o.page));
      if (pagesHere.size >= need) noise.add(e.row);
    }
  }
  return noise;
}

/**
 * A ruled grid's rows as layout rows (k-0661): each cell's lines joined into one paragraph,
 * merges and column widths kept for the editor's table. One `ReaderTable` per grid, so the
 * outline keeps its rows together as one table.
 */
function gridRows(grid: Grid): Row[] {
  const width = grid.box.w;
  const table: ReaderTable = {
    columnWidths: grid.xs.slice(1).map((x, c) => Math.round(((x - grid.xs[c]) / width) * 1000) / 1000),
    dense: grid.rows.some((r) => r.cells.filter((c) => c.items.some((it) => it.str.trim())).length >= 2),
  };
  return grid.rows.map((gr) => {
    const items = gr.cells.flatMap((c) => c.items).sort((a, b) => a.x - b.x);
    const cells = gr.cells.map((c, k) => {
      if (!c.items.length) return [];
      // A cell's lines: wrapped text joins up; lines stacked on purpose stay lines: short ones,
      // and a label set apart from its amount ("Reserves      1,000" over "Loans      2,000").
      const edge = grid.xs[k + (c.colSpan ?? 1)];
      const spaced = (row: Row) => row.items.some((it, n) => n > 0 && it.x - right(row.items[n - 1]) >= row.size * 1.5);
      const lines = rowsOf(c.items).map((row) => ({ runs: itemRuns(row.items), right: rowRight(row), size: row.size, spaced: spaced(row) }));
      return lines.reduce<RawRun[]>((acc, l, j) => {
        if (!j) return l.runs;
        const prev = lines[j - 1];
        const wrapped = (!prev.spaced && !l.spaced && prev.right >= edge - Math.max(prev.size * 3, (edge - grid.xs[k]) * 0.2)) || /^[a-z(]/.test(plain(l.runs).trim());
        return wrapped ? (joinRuns(acc, l.runs) as RawRun[]) : (normalizeRuns([...acc, { text: '\n' }, ...l.runs]) as RawRun[]);
      }, []);
    });
    const info: ReaderCell[] = gr.cells.map((c) => ({ ...(c.colSpan ? { colSpan: c.colSpan } : {}), ...(c.rowSpan ? { rowSpan: c.rowSpan } : {}), ...(c.covered ? { covered: true as const } : {}) }));
    const top = items.length ? Math.max(...items.map((it) => it.y)) : gr.top - 1;
    const size = items.length ? Math.max(...items.map((it) => it.size)) : Math.min(11, gr.top - gr.bottom);
    // An empty row still holds its place: one blank item across the grid.
    const held = items.length ? items : [{ str: ' ', x: grid.box.x, y: gr.top - size, w: grid.box.w, size }];
    return { top, y: top, size, items: held, grid: { box: grid.box, cells, row: { table, cells: info } } };
  });
}

// ---- columns ----

interface Region {
  page: number;
  rows: Row[];
  /** `full` regions share the document's margins; a column keeps its own. */
  column: 'full' | 'left' | 'right';
}

/**
 * Split a page into regions in reading order. A gutter is an x no row crosses; a band of
 * rows that do not cross it is two columns only when both sides hold several lines of
 * prose (a table or an option row also leaves a gap, but its cells are short). What the
 * page-wide gutter leaves whole is tried again band by band (`localColumns`).
 */
export function regionsOf(rows: readonly Row[], page: number): Region[] {
  return pageRegions(rows, page).flatMap((region) => (region.column === 'full' ? localColumns(region) : [region]));
}

/**
 * Rows of prose on one side of a gutter: at least half the side wide, and mostly ink. A key
 * grid's row is as wide but mostly gaps between its cells.
 */
const proseRows = (sideRows: readonly Row[], from: number, to: number) =>
  sideRows.filter((r) => {
    if (r.figure || !r.items.length) return false;
    const span = rowRight(r) - rowLeft(r);
    const wide = r.items.filter((it, k) => k > 0 && it.x - right(r.items[k - 1]) > r.size * 1.5).length;
    return span >= (to - from) * 0.5 && wide <= 1 && r.items.reduce((sum, it) => sum + it.w, 0) >= span * 0.6;
  }).length;

/** One side of a row at gutter `g`, or null when nothing of it is there. */
function sideOf(row: Row, g: number, side: 'left' | 'right'): Row | null {
  if (row.figure) return (row.figure.x + row.figure.w / 2 < g) === (side === 'left') ? row : null;
  const items = row.items.filter((it) => (it.x + it.w / 2 < g) === (side === 'left'));
  return items.length ? { ...row, items, y: items.reduce((b, it) => (it.w > b.w ? it : b)).y } : null;
}

const OPTION_START = /^\s*[(（]?[A-E]\s*[.)）．]/;

/**
 * A band of rows read as two columns at gutter `g`, or null. Both sides need several rows
 * of prose. Rows at the band's top or bottom that are cells on both sides (a key grid
 * above an answer | notes table) stay whole, above or below the columns. `options`: an
 * option grid (B. and D. down the right) is never columns.
 */
function columnsOf(band: readonly Row[], g: number, from: number, to: number, page: number, options = false): Region[] | null {
  const prose = (row: Row, side: 'left' | 'right') => {
    const half = sideOf(row, g, side);
    return half ? proseRows([half], side === 'left' ? from : g, side === 'left' ? g : to) > 0 : false;
  };
  // Up to the last row with cells on both sides among the leading (trailing) rows without prose.
  const quiet = (row: Row) => !row.figure && !prose(row, 'left') && !prose(row, 'right');
  const spanning = (row: Row) => quiet(row) && !!sideOf(row, g, 'left') && !!sideOf(row, g, 'right');
  let head = 0;
  for (let k = 0; k < band.length && quiet(band[k]); k++) if (spanning(band[k])) head = k + 1;
  let tail = band.length;
  for (let k = band.length - 1; k >= head && quiet(band[k]); k--) if (spanning(band[k])) tail = k;
  const middle = band.slice(head, tail);
  const l = middle.map((r) => sideOf(r, g, 'left')).filter((r): r is Row => !!r);
  const r = middle.map((row) => sideOf(row, g, 'right')).filter((row): row is Row => !!row);
  if (middle.length < 5 || proseRows(l, from, g) < 3 || proseRows(r, g, to) < 3) return null;
  if (options && r.filter((row) => row.items.length && OPTION_START.test(row.items[0].str)).length * 2 >= r.length) return null;
  const full = (rows: readonly Row[]): Region[] => (rows.length ? [{ page, rows: [...rows], column: 'full' }] : []);
  return [...full(band.slice(0, head)), { page, rows: l, column: 'left' }, { page, rows: r, column: 'right' }, ...full(band.slice(tail))];
}

/** Regions in order, a full one merged into the full one before it. */
function pushRegions(out: Region[], regions: readonly Region[]): void {
  for (const region of regions) {
    const last = out[out.length - 1];
    if (region.column === 'full' && last?.column === 'full') last.rows.push(...region.rows);
    else out.push(region);
  }
}

type Gap = [number, number];

/**
 * Free gaps in the middle half of the text's width, per row, and where two sets of gaps
 * meet; a gap narrower than about half the type size is no gutter.
 */
function gapTools(text: readonly Row[], left: number, rightEdge: number) {
  const lo = left + (rightEdge - left) * 0.25;
  const hi = left + (rightEdge - left) * 0.75;
  const minGap = percentile(text.map((r) => r.size), 0.5, 11) * 0.6;
  const gapsOf = (row: Row): Gap[] => {
    const spans: Gap[] = row.figure ? [[row.figure.x, row.figure.x + row.figure.w]] : row.items.map((it) => [it.x, right(it)]);
    let gaps: Gap[] = [[lo, hi]];
    for (const [a, b] of spans) gaps = gaps.flatMap(([g0, g1]): Gap[] => (b <= g0 || a >= g1 ? [[g0, g1]] : [...(a > g0 ? [[g0, a] as Gap] : []), ...(b < g1 ? [[b, g1] as Gap] : [])]));
    return gaps.filter(([a, b]) => b - a >= minGap);
  };
  const meet = (a: readonly Gap[], b: readonly Gap[]) =>
    a.flatMap(([a0, a1]) => b.map(([b0, b1]): Gap => [Math.max(a0, b0), Math.min(a1, b1)])).filter(([x0, x1]) => x1 - x0 >= minGap);
  return { gapsOf, meet };
}

/**
 * Two tables (or column blocks) under one another, each with its own gutter, leave no x
 * free on the whole page: a marking scheme's answer | notes tables under a key grid. Rows
 * are taken top down while they still share a free gap; each such band is tested as a
 * page's columns are, and an option grid (B. and D. down the right) is never columns.
 */
function localColumns(region: Region): Region[] {
  const rows = region.rows;
  const text = rows.filter((r) => !r.figure && r.items.length);
  if (text.length < 6) return [region];
  const left = Math.min(...text.map(rowLeft));
  const rightEdge = Math.max(...text.map(rowRight));
  const { gapsOf, meet } = gapTools(text, left, rightEdge);

  const out: Region[] = [];
  const pushFull = (rs: Row[]) => pushRegions(out, [{ page: region.page, rows: [...rs], column: 'full' }]);
  let band: Row[] = [];
  let free: Gap[] = [];
  const flush = () => {
    if (band.length) {
      const [g0, g1] = free.reduce((best, gap) => (gap[1] - gap[0] > best[1] - best[0] ? gap : best));
      // Prose is measured against the region's width: a narrow numbers column is not prose.
      const split = columnsOf(band, (g0 + g1) / 2, left, rightEdge, region.page, true);
      if (split) pushRegions(out, split);
      else pushFull(band);
    }
    band = [];
    free = [];
  };
  for (const row of rows) {
    const gaps = gapsOf(row);
    if (!gaps.length) {
      flush();
      pushFull([row]);
      continue;
    }
    const next = band.length ? meet(free, gaps) : gaps;
    if (!next.length) {
      // The band's last rows may open the next one (a table's first rows under a key grid):
      // the longest run at its end that shares a gap with this row moves on with it.
      let carried = gaps;
      let from = band.length;
      while (from > 1 && meet(carried, gapsOf(band[from - 1])).length) carried = meet(carried, gapsOf(band[--from]));
      if (from < band.length) {
        const moved = band.splice(from);
        free = band.map(gapsOf).reduce(meet);
        flush();
        band = [...moved, row];
        free = carried;
      } else {
        flush();
        band = [row];
        free = gaps;
      }
      continue;
    }
    band.push(row);
    free = next;
  }
  flush();
  return out.some((r) => r.column !== 'full') ? out : [region];
}

function pageRegions(rows: readonly Row[], page: number): Region[] {
  const text = rows.filter((r) => !r.figure);
  if (text.length < 5) return [{ page, rows: [...rows], column: 'full' }];
  const left = Math.min(...text.map(rowLeft));
  const rightEdge = Math.max(...text.map(rowRight));
  const width = rightEdge - left;
  const crosses = (row: Row, g: number) =>
    row.figure ? row.figure.x < g && row.figure.x + row.figure.w > g : row.items.some((it) => it.x < g - 1 && right(it) > g + 1);

  let best = { g: 0, count: Infinity, run: 0 };
  let run = 0;
  let prevCount = -1;
  for (let g = left + width * 0.3; g <= left + width * 0.7; g += 1) {
    const count = rows.filter((r) => crosses(r, g)).length;
    run = count === prevCount ? run + 1 : 1;
    prevCount = count;
    if (count < best.count || (count === best.count && run > best.run)) best = { g: g - (run - 1) / 2, count, run };
  }
  if (best.count > rows.length * 0.6) return [{ page, rows: [...rows], column: 'full' }];
  const g = best.g;

  const regions: Region[] = [];
  const pushFull = (rs: Row[]) => pushRegions(regions, [{ page, rows: [...rs], column: 'full' }]);
  let band: Row[] = [];
  const flush = () => {
    if (!band.length) return;
    const split = columnsOf(band, g, left, rightEdge, page);
    if (split) pushRegions(regions, split);
    else pushFull(band);
    band = [];
  };
  const { gapsOf, meet } = gapTools(text, left, rightEdge);
  /** Rows at the band's end below everything on the other side, set off by a gap ("5." over a figure under a table). */
  const strays = () => {
    let end = band.length;
    while (end > 1) {
      const row = band[end - 1];
      const above = band[end - 2];
      const sides = (['left', 'right'] as const).filter((s) => sideOf(row, g, s));
      if (row.figure || sides.length !== 1 || above.y - row.top < row.size * 2.5) break;
      const other = band.slice(0, end - 1).filter((r) => sideOf(r, g, sides[0] === 'left' ? 'right' : 'left'));
      if (!other.length || Math.min(...other.map((r) => r.y)) - row.top < row.size * 2.5) break;
      end--;
    }
    return band.splice(end);
  };
  let beside: PdfBox | undefined;
  for (const row of rows) {
    // Rows level with a figure that crosses the gutter (notes beside a graph) follow it.
    if (beside && !row.figure && row.y > beside.y && !crosses(row, g)) {
      pushFull([row]);
      continue;
    }
    beside = undefined;
    if (crosses(row, g)) {
      // A band's last row that shares a gap with this one opens the table below (its first row).
      const last = band.length >= 2 ? band[band.length - 1] : undefined;
      // The shared gap must fall between items of both rows (cells), not beside a short line: a
      // left column's last option above a centred "End of Paper" is no table (k-0655).
      const inside = (r: Row, [a, b]: Gap) => a > rowLeft(r) && b < rowRight(r);
      const carried = !!last && !last.figure && meet(gapsOf(last), gapsOf(row)).some((gap) => inside(last, gap) && inside(row, gap));
      if (carried) band.pop();
      const opening = strays();
      flush();
      pushFull([...opening, ...(carried ? [last!] : []), row]);
      if (row.figure) beside = row.figure;
    } else band.push(row);
  }
  flush();
  return regions;
}

// ---- lines ----

interface Seg {
  items: PdfItem[];
  x: number;
  right: number;
  runs: RawRun[];
}

interface VLine {
  kind: 'text' | 'cells' | 'marks' | 'figure';
  page: number;
  y: number;
  x: number;
  /** Where the body starts, after a label. */
  bodyX: number;
  right: number;
  size: number;
  runs: RawRun[];
  segs: Seg[];
  labelled: boolean;
  marks?: RawRun[];
  /** One of several items on a row: it never takes a wrapped line. */
  rowItem?: boolean;
  cells?: RawRun[][];
  figure?: PdfBox;
  column: Region['column'];
  /** The x its indent is read from: a row's first item, a table's left edge. */
  depthX?: number;
  /** A ruled table's row (k-0661): cells fixed by the rules, never re-aligned or joined. */
  tableRow?: ReaderRow;
}

/** A drawn rule under the gap between `from` and `to` on baseline `y`: an answer blank. */
const blankIn = (rules: readonly PdfBox[], from: number, to: number, y: number, size: number) =>
  to - from > size * 0.5 && rules.some((r) => r.x < to && r.x + r.w > from && r.w >= size && r.y <= y + size * 0.3 && r.y >= y - size * 0.6);

/**
 * A subscript or superscript (k-0480): a short piece of letters or digits set smaller than
 * the row's type, below or above the baseline of the row's main text (Q₁, P₀, 10³, a note's
 * *). Not for OCR, whose boxes say too little.
 */
function shiftOf(it: PdfItem, base: number, size: number, str: string): RawRun['vertAlign'] {
  if (it.ocr || it.size > size * 0.85 || str.trim().length > 6 || !/[\p{L}\p{N}*]/u.test(str)) return undefined;
  const shift = it.y - base;
  if (shift <= -it.size * 0.12) return 'subscript';
  if (shift >= size * 0.2) return 'superscript';
  return undefined;
}

/** A label set as its own item: "A." "(B)" "12." "(3)" "(a)" "(iv)". */
const LABEL_ITEM = /^(?:[(（]\s*(?:[A-Ha-h]|\d{1,2}|[ivx]{1,4})\s*[)）]|[A-H][.)．:]|\d{1,3}[.)．、])$/;

/**
 * A label item followed by its text with less than a word space between ("A." then "The…"
 * 1 pt on, k-0655): still two words, or "A.The" is no label. Not a decimal ("1." "5").
 */
const labelBefore = (prev: string, next: string, gap: number, size: number) =>
  gap > -size * 0.1 && LABEL_ITEM.test(prev.trim()) && !/^[.,;:)）]/.test(next) && !(/\.$/.test(prev.trim()) && /^\d/.test(next));

function itemRuns(items: readonly PdfItem[], rules: readonly PdfBox[] = []): RawRun[] {
  const runs: RawRun[] = [];
  let prev: PdfItem | undefined;
  const main = items.reduce<PdfItem | undefined>((best, it) => (!best || it.w > best.w ? it : best), undefined);
  const size = Math.max(0, ...items.map((it) => it.size));
  for (const it of items) {
    const str = tidyText(it.str);
    if (prev) {
      const gap = it.x - right(prev);
      const tight = CJK.test(prev.str.slice(-1)) && CJK.test(str[0] ?? '') && gap < prev.size * 0.6;
      if (blankIn(rules, right(prev), it.x, it.y, it.size)) runs.push({ text: ' ______ ' });
      else if ((gap > prev.size * 0.15 || labelBefore(prev.str, str, gap, prev.size)) && !tight && !/\s$/.test(prev.str) && !/^\s/.test(str)) runs.push({ text: ' ' });
    }
    const vertAlign = main && it !== main ? shiftOf(it, main.y, size, str) : undefined;
    runs.push({ text: str, ...(it.bold ? { bold: true } : {}), ...(it.italic ? { italic: true } : {}), ...(vertAlign ? { vertAlign } : {}) });
    prev = it;
  }
  return normalizeRuns(runs) as RawRun[];
}

/** Where an item starts after a gap wider than a word space: a possible column. */
const softSplits = (row: Row): number[] =>
  row.items.filter((it, k) => k > 0 && it.x - right(row.items[k - 1]) >= row.size * 0.8).map((it) => it.x);

/**
 * Split points per row: a wide gap always; a narrower one when the row above or below
 * starts a column at the same x (a table whose first column is nearly full).
 */
function columnSplits(rows: readonly Row[]): Array<Set<number>> {
  const soft = rows.map(softSplits);
  return rows.map((row, k) => {
    const near = [rows[k - 1], rows[k + 1]].map((r, j) => (r && !r.figure && Math.abs(r.y - row.y) <= row.size * 2.5 ? soft[k - 1 + j * 2] : []));
    return new Set(soft[k].filter((x) => near.some((xs) => xs.some((o) => Math.abs(o - x) <= 2))));
  });
}

function segmentsOf(row: Row, splits: ReadonlySet<number>, rules: readonly PdfBox[]): Seg[] {
  const segs: PdfItem[][] = [];
  for (const it of row.items) {
    const seg = segs[segs.length - 1];
    const last = seg?.[seg.length - 1];
    if (last && it.x - right(last) < row.size * 1.5 && !splits.has(it.x)) seg.push(it);
    else segs.push([it]);
  }
  const out = segs.map((items) => ({ items, x: items[0].x, right: Math.max(...items.map(right)), runs: itemRuns(items, rules) }));
  // A label standing alone (a hanging number, a detached option letter) takes the text after it.
  for (let k = out.length - 2; k >= 0; k--) {
    if (!isLabelText(plain(out[k].runs)) || isLabelText(plain(out[k + 1].runs))) continue;
    const items = [...out[k].items, ...out[k + 1].items];
    out.splice(k, 2, { items, x: out[k].x, right: out[k + 1].right, runs: normalizeRuns([...out[k].runs, { text: ' ' }, ...out[k + 1].runs]) as RawRun[] });
  }
  return out;
}

/** Join segments of a lone row; a rule in the gap is an answer blank. */
function joinSegs(segs: readonly Seg[], y: number, size: number, rules: readonly PdfBox[]): RawRun[] {
  let runs: RawRun[] = [];
  segs.forEach((seg, k) => {
    if (k > 0) {
      runs.push({ text: blankIn(rules, segs[k - 1].right, seg.x, y, size) ? ' ______ ' : ' ' });
    }
    runs = runs.concat(seg.runs);
  });
  return normalizeRuns(runs) as RawRun[];
}

/** A marking scheme's group rule, alone in the marks column: "2@", "max: 2", "2@ max: 4", 最高：4. */
const SCHEME_RULE = /^(?:\d{1,2}\s*@|max(?:imum)?\.?\s*[:：]\s*\d{1,2}|最高\s*[:：]?\s*\d{1,2}\s*分?)(?:\s+(?:\d{1,2}\s*@|max(?:imum)?\.?\s*[:：]\s*\d{1,2}|最高\s*[:：]?\s*\d{1,2}\s*分?))*$/i;

function lineOf(row: Row, region: Region, rules: readonly PdfBox[], splits: ReadonlySet<number>): VLine[] {
  const base = { page: region.page, y: row.y, size: row.size, column: region.column, labelled: false, segs: [] as Seg[] };
  if (row.figure) {
    const f = row.figure;
    return [{ ...base, kind: 'figure', x: f.x, bodyX: f.x, right: f.x + f.w, y: f.y + f.h, runs: [], figure: f }];
  }
  if (row.grid) {
    const { box, cells, row: tableRow } = row.grid;
    const segs = row.items.filter((it) => it.str.trim()).map((it) => ({ items: [it], x: it.x, right: right(it), runs: itemRuns([it]) }));
    return [
      {
        ...base,
        kind: 'cells',
        x: box.x,
        bodyX: box.x,
        right: box.x + box.w,
        runs: normalizeRuns(cells.flatMap((c, n) => [...(n ? [{ text: '\t' }] : []), ...c])) as RawRun[],
        segs,
        cells,
        tableRow,
        depthX: box.x,
      },
    ];
  }
  const segs = segmentsOf(row, splits, rules);
  let marks: RawRun[] | undefined;
  const last = segs[segs.length - 1];
  // A marking scheme's marks column holds its rules too ("2@", "max: 2", 最高：4; k-0480):
  // marks-column text, not a second table column.
  if (segs.length && (marksOnly(plain(last.runs)) || SCHEME_RULE.test(plain(last.runs).trim()))) {
    marks = last.runs;
    segs.pop();
  }
  if (!segs.length) {
    return [{ ...base, kind: 'marks', x: last.x, bodyX: last.x, right: last.right, runs: [], marks }];
  }
  const labelled = (seg: Seg) => {
    const t = plain(seg.runs).trimStart();
    const label = parseLabel(labelZone(t));
    return label && label.length < t.length ? label : null;
  };
  const bodyX = (seg: Seg) => {
    const first = seg.items[0];
    if (isLabelText(first.str)) return seg.items[1]?.x ?? seg.x;
    // "1. Many students…" in one item: the label's share of its width.
    const label = parseLabel(labelZone(first.str.trimStart()));
    return label && label.length < first.str.length ? first.x + (first.w * label.length) / first.str.length : seg.x;
  };
  if (segs.length >= 2 && (segs.every((s) => labelled(s)) || optionRowWithBareLetter(segs.map((s) => plain(s.runs).trimStart())))) {
    return segs.map((seg, k) => ({
      ...base,
      kind: 'text' as const,
      x: seg.x,
      bodyX: bodyX(seg),
      right: seg.right,
      runs: seg.runs,
      segs: [seg],
      labelled: true,
      rowItem: true,
      depthX: segs[0].x,
      ...(k === segs.length - 1 && marks ? { marks } : {}),
    }));
  }
  const first = segs[0];
  return [
    {
      ...base,
      kind: segs.length >= 2 ? 'cells' : 'text',
      x: first.x,
      bodyX: bodyX(first),
      right: segs[segs.length - 1].right,
      runs: segs.length >= 2 ? joinSegs(segs, row.y, row.size, rules) : first.runs,
      segs,
      labelled: !!labelled(first),
      ...(marks ? { marks } : {}),
    },
  ];
}

type Column = { x: number; right: number };

/** Columns found across a table run's rows: the spans of their cells, overlapping ones as one. */
function tableColumns(rows: readonly VLine[]): Column[] {
  const spans = rows.flatMap((r) => r.segs.map((s) => ({ x: s.x, right: s.right }))).sort((a, b) => a.x - b.x);
  const columns: Column[] = [];
  for (const s of spans) {
    const col = columns.find((c) => s.x <= c.right + 2 && s.right >= c.x - 2);
    if (col) {
      col.x = Math.min(col.x, s.x);
      col.right = Math.max(col.right, s.right);
    } else columns.push({ ...s });
  }
  return columns.sort((a, b) => a.x - b.x);
}

/** The column a piece of a row falls in, by its middle; the last one past the edge. */
const columnFor = (columns: readonly Column[], x: number, right: number) => {
  const mid = (x + right) / 2;
  const k = columns.findIndex((c) => mid >= c.x - 2 && mid <= c.right + 2);
  return k < 0 ? columns.length - 1 : k;
};

/** Cells of a table run, aligned to its columns. */
function alignCells(rows: readonly VLine[], columns: readonly Column[]): RawRun[][][] {
  return rows.map((row) => {
    const cells: RawRun[][] = columns.map(() => []);
    for (const seg of row.segs) {
      const k = columnFor(columns, seg.x, seg.right);
      cells[k] = cells[k].length ? (normalizeRuns([...cells[k], { text: ' ' }, ...seg.runs]) as RawRun[]) : seg.runs;
    }
    return cells;
  });
}

/**
 * A line's items by the table's columns, or null when it is not a row of that table: some
 * item far outside every column, or items of two columns run together (a sentence above a
 * table is words a word space apart, a head row's heads stand apart). `least`: the columns
 * it must reach.
 */
function itemsByColumn(line: VLine, columns: readonly Column[], least: number): PdfItem[][] | null {
  const items = line.segs.flatMap((s) => s.items).filter((it) => it.str.trim()).flatMap(ocrWords);
  if (!items.length) return null;
  const size = line.size || 10;
  const byCol: PdfItem[][] = columns.map(() => []);
  let lastCol = -1;
  let prev: PdfItem | undefined;
  // Each column owns the space up to halfway to its neighbours: a head is wider than its figures.
  const zone = (j: number) => [j ? (columns[j - 1].right + columns[j].x) / 2 : columns[0].x - size * 6, j < columns.length - 1 ? (columns[j].right + columns[j + 1].x) / 2 : columns[j].right + size * 6];
  for (const it of items) {
    const mid = it.x + it.w / 2;
    const k = columns.findIndex((_, j) => mid >= zone(j)[0] && mid <= zone(j)[1]);
    if (k < 0 || k < lastCol) return null;
    // Two columns' words a word space apart are one phrase, unless placed by `ocrWords` (no real gaps).
    if (prev && k !== lastCol && !(it.ocr && prev.ocr && prev.y === it.y && prev.size === it.size) && it.x - right(prev) < size * 0.5) return null;
    byCol[k].push(it);
    lastCol = k;
    prev = it;
  }
  return byCol.filter((c) => c.length).length >= least ? byCol : null;
}

/** A line opened by an option letter, dotted or not ("B lateral"), or a numbered label ("(2) only", "14. Which…"). */
const LABEL_START = /^(?:[(（]?[A-Ha-h][.)）．]?|[(（]?\d{1,2}[.)）．]|[(（](?:\d{1,2}|[ivx]{1,4})[)）])\s/;

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

const cellRuns = (items: readonly PdfItem[]): RawRun[] => (items.length ? itemRuns(items) : []);

/**
 * An OCR box holding several words, as words placed along it by their share of its letters:
 * a scan's head row often comes as one box across the columns ("Labour (units) Machinery
 * (units)"). A PDF's items keep their own places.
 */
function ocrWords(it: PdfItem): PdfItem[] {
  if (!it.ocr || !/\S\s+\S/.test(it.str)) return [it];
  const per = it.w / Math.max(1, it.str.length);
  const out: PdfItem[] = [];
  for (const m of it.str.matchAll(/\S+/g)) out.push({ ...it, str: m[0], x: it.x + (m.index ?? 0) * per, w: m[0].length * per });
  return out;
}

/**
 * A borderless table's own lines the gaps alone did not mark as rows (k-0661): its head
 * above it (column heads standing apart, a stacked head's lines as one row) and the short
 * lines that finish a cell ("(units)" under "Quantity demanded"). They join the table so its
 * head and labels are not left as loose text before and between its rows.
 */
function widenTable(lines: VLine[], k: number, end: number, geo: Geometry): { start: number; end: number; extra: Map<VLine, VLine[]>; columns: Column[] } {
  const extra = new Map<VLine, VLine[]>();
  let columns = tableColumns(lines.slice(k, end));
  // Options set out as cells ("C   vertical") are no table to widen; nor is a line opened by a label ("B lateral").
  if (lines.slice(k, end).some((l) => LABEL_START.test(plain(l.cells?.[0] ?? l.segs[0]?.runs ?? []).trim() + ' '))) return { start: k, end, extra, columns };
  const short = (l: VLine) => {
    const t = plain(l.runs).trim();
    return l.kind === 'text' && !l.labelled && !l.marks && t.length <= 24 && !/[.?!:;。？]$/.test(t) && !LABEL_START.test(`${t} `);
  };
  // Lines that finish a row's cell, between rows or (in brackets: "(units)") just after the last.
  for (let j = end; j < lines.length; j++) {
    const row = lines[j - 1];
    const l = lines[j];
    if (l.kind === 'cells' && !l.tableRow && l.page === row.page && row.y - l.y <= geo.step * 2) {
      end = j + 1;
      columns = tableColumns(lines.slice(k, end).filter((x) => x.kind === 'cells'));
      continue;
    }
    if (!short(l) || l.page !== row.page || row.y - l.y > geo.step * 1.5 || !itemsByColumn(l, columns, 1)) break;
    const next = lines[j + 1];
    const more = next && next.kind === 'cells' && !next.tableRow && next.page === l.page && l.y - next.y <= geo.step * 2;
    if (!more && !/^[(（]/.test(plain(l.runs).trim()) && plain(l.runs).trim().length > 12) break;
    const host = [...lines.slice(k, j)].reverse().find((x) => x.kind === 'cells')!;
    extra.set(host, [...(extra.get(host) ?? []), l]);
    end = j + 1;
  }
  // The head above: up to three lines whose words stand in two columns or more, or a short
  // line finishing such a head ("(units)" under it).
  let start = k;
  let wide = -1;
  for (let n = 0; n < 3 && start > 0; n++) {
    const l = lines[start - 1];
    const below = lines[start];
    if (l.kind !== 'text' || l.labelled || l.marks || l.page !== below.page || l.y - below.y > geo.step * 2.2) break;
    const t = plain(l.runs).trim();
    if (t.length > 120 || /[.?!:;。？]$/.test(t) || LABEL_START.test(`${t} `)) break;
    if (itemsByColumn(l, columns, 2)) wide = start - 1;
    else if (!(short(l) && itemsByColumn(l, columns, 1))) break;
    start--;
  }
  // The head reaches up to its top line across two columns; a lone short line is no head.
  start = wide >= 0 ? wide : k;
  return { start, end, extra, columns };
}

interface Geometry {
  bodySize: number;
  step: number;
  margin: number;
  colRight: number;
}

function geometryOf(lines: readonly VLine[], fallback?: Geometry): Geometry {
  const text = lines.filter((l) => l.kind === 'text');
  // The size most characters are set in.
  const sizes = text.flatMap((l) => l.segs.flatMap((s) => s.items.flatMap((it) => Array<number>(Math.min(it.str.length, 200)).fill(it.size))));
  const bodySize = percentile(sizes, 0.5, fallback?.bodySize ?? 11);
  const steps: number[] = [];
  for (let k = 1; k < lines.length; k++) {
    const d = lines[k - 1].y - lines[k].y;
    if (lines[k].page === lines[k - 1].page && d > bodySize * 0.9 && d < bodySize * 2) steps.push(Math.round(d * 2) / 2);
  }
  const counts = new Map<number, number>();
  for (const s of steps) counts.set(s, (counts.get(s) ?? 0) + 1);
  const mode = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];
  return {
    bodySize,
    step: mode ?? fallback?.step ?? bodySize * 1.2,
    margin: percentile(text.map((l) => l.x), 0.03, fallback?.margin ?? 0),
    colRight: percentile(text.filter((l) => !l.rowItem).map((l) => l.right), 0.9, fallback?.colRight ?? 0),
  };
}

/** Tables, marks rows and wrapped lines inside one region. */
function settle(lines: VLine[], geo: Geometry): VLine[] {
  // Runs of rows with several cells, close together, are a table; a lone one is a line.
  const absorbed = new Set<VLine>();
  for (let k = 0; k < lines.length; ) {
    if (lines[k].kind !== 'cells' || lines[k].tableRow) {
      k++;
      continue;
    }
    let end = k + 1;
    while (end < lines.length && lines[end].kind === 'cells' && !lines[end].tableRow && lines[end - 1].y - lines[end].y <= geo.step * 2) end++;
    if (end - k < 2) {
      lines[k].kind = 'text';
      k = end;
      continue;
    }
    const wide = widenTable(lines, k, end, geo);
    const rows = lines.slice(k, wide.end).filter((l) => l.kind === 'cells');
    const cells = alignCells(rows, wide.columns);
    // The head's lines, as one row of cells.
    const head = lines.slice(wide.start, k);
    if (head.length) {
      const parts = head.map((l) => itemsByColumn(l, wide.columns, 1) ?? wide.columns.map(() => []));
      const headCells = wide.columns.map((_, c) =>
        parts.reduce<RawRun[]>((acc, p) => (p[c].length ? (acc.length ? (normalizeRuns([...acc, { text: ' ' }, ...cellRuns(p[c])]) as RawRun[]) : cellRuns(p[c])) : acc), []),
      );
      const top = head[0];
      top.kind = 'cells';
      top.segs = head.flatMap((l) => l.segs);
      rows.unshift(top);
      cells.unshift(headCells);
      for (const l of head.slice(1)) absorbed.add(l);
    }
    rows.forEach((row, j) => {
      for (const l of wide.extra.get(row) ?? []) {
        const by = itemsByColumn(l, wide.columns, 1);
        by?.forEach((items, c) => {
          if (items.length) cells[j][c] = cells[j][c].length ? (normalizeRuns([...cells[j][c], { text: ' ' }, ...cellRuns(items)]) as RawRun[]) : cellRuns(items);
        });
        absorbed.add(l);
      }
    });
    // A head stacked on several rows ("Price of 1 unit of" over "AUD"): one row, when figures follow.
    let heads = 0;
    while (heads < rows.length && !/\d/.test(cells[heads].map((c) => plain(c)).join(' '))) heads++;
    // Only when the lower lines finish the heads ("AUD", "(unit)"), not a row of sub-heads of their own.
    const finishes = cells.slice(1, heads).every((row) => row.every((c) => wordCount(plain(c)) <= 3 || /^[(（a-z]/.test(plain(c).trim())));
    const labelled = cells.slice(0, heads).some((row) => row.some((c) => LABEL_START.test(`${plain(c).trim()} `)));
    if (heads >= 2 && heads <= 3 && heads < rows.length && finishes && !labelled) {
      const merged = cells[0].map((_, c) => cells.slice(0, heads).reduce<RawRun[]>((acc, row) => (row[c].length ? (acc.length ? (normalizeRuns([...acc, { text: ' ' }, ...row[c]]) as RawRun[]) : row[c]) : acc), []));
      for (const l of rows.slice(1, heads)) absorbed.add(l);
      rows[0].segs = rows.slice(0, heads).flatMap((l) => l.segs);
      rows.splice(1, heads - 1);
      cells.splice(0, heads, merged);
    }
    const left = Math.min(...rows.map((l) => l.x));
    rows.forEach((line, j) => {
      line.cells = cells[j];
      line.depthX = left;
      line.runs = normalizeRuns(cells[j].flatMap((c, n) => [...(n ? [{ text: '\t' }] : []), ...(c.length ? c : [])])) as RawRun[];
    });
    k = wide.end;
  }
  if (absorbed.size) lines = lines.filter((l) => !absorbed.has(l));

  const out: VLine[] = [];
  for (const line of lines) {
    const prev = out[out.length - 1];
    // Marks alone on a row belong to the line just above.
    if (line.kind === 'marks') {
      if (prev && prev.kind !== 'figure' && !prev.marks && prev.y - line.y <= geo.step * 2) prev.marks = line.marks;
      else out.push({ ...line, kind: 'text', runs: line.marks ?? [] });
      continue;
    }
    if (prev && joins(prev, line, geo)) {
      prev.runs = joinRuns(prev.runs, line.runs) as RawRun[];
      prev.right = line.right;
      prev.y = line.y;
      prev.marks = line.marks;
      continue;
    }
    out.push(line);
  }
  return out;
}

/** `b` wraps `a`: close below it, at its body's indent, after a line that reached the margin. */
function joins(a: VLine, b: VLine, geo: Geometry): boolean {
  if (a.kind !== 'text' || b.kind !== 'text' || a.page !== b.page || a.marks || a.rowItem || b.rowItem || b.labelled) return false;
  if (a.y - b.y > geo.step * 1.45 || a.y <= b.y || Math.abs(a.size - b.size) > a.size * 0.2) return false;
  if (trailingMarks(plain(a.runs))) return false;
  const tol = a.size * 0.8;
  // Under the body of a labelled line; anywhere from the margin for a first-line indent.
  const from = a.labelled ? Math.min(a.x, a.bodyX) : Math.min(a.x, geo.margin);
  if (b.x < from - tol || b.x > a.bodyX + tol) return false;
  const width = Math.max(geo.colRight - geo.margin, a.size * 10);
  const slack = ENDS_SENTENCE.test(plain(a.runs).trim()) ? a.size * 2.5 : Math.max(width * 0.12, a.size * 4);
  return a.right >= geo.colRight - slack;
}

/**
 * Picture options: rows of option letters alone ("A.      B.") beside the page's pictures,
 * each letter paired with its picture by place (`pairByPlace`). A paired row splits into one
 * line per letter, in place in `regions`; each set comes back as letter, picture, letter,
 * picture… for the layout to print in that order.
 */
function pictureOptionSets(regions: VLine[][]): VLine[][] {
  type Letter = { line: VLine; region: VLine[]; seg: Seg; value: number; family: Family };
  const pages = new Map<number, { letters: Letter[]; figures: VLine[] }>();
  for (const region of regions) {
    for (const line of region) {
      const at = pages.get(line.page) ?? { letters: [], figures: [] };
      pages.set(line.page, at);
      if (line.kind === 'figure' && line.figure) at.figures.push(line);
      if ((line.kind !== 'text' && line.kind !== 'cells') || line.marks || !line.segs.length) continue;
      const labels = line.segs.map((seg) => loneOptionLabel(labelZone(plain(seg.runs))));
      if (labels.every(Boolean)) line.segs.forEach((seg, k) => at.letters.push({ line, region, seg, value: labels[k]!.value, family: labels[k]!.family }));
    }
  }
  const sets: VLine[][] = [];
  for (const { letters, figures } of pages.values()) {
    if (letters.length < 2 || figures.length < 2) continue;
    const placed = letters.map((l) => ({ value: l.value, family: l.family, size: l.line.size, box: { x: l.seg.x, y: l.line.y - l.line.size * 0.25, w: l.seg.right - l.seg.x, h: l.line.size } }));
    const found = pairByPlace(placed, figures.map((f) => f.figure!));    // A letters row is split only when every letter on it found its picture.
    const paired = new Set(found.flat().map(([i]) => i));
    const whole = found.filter((set) => set.every(([i]) => letters.every((o, j) => o.line !== letters[i].line || paired.has(j))));
    const split = new Map<Seg, VLine>();
    for (const set of whole) {
      const left = Math.min(...set.map(([i]) => letters[i].seg.x));
      for (const [i] of set) {
        const { line, region, seg } = letters[i];
        if (split.has(seg)) continue;
        const own = line.segs.map((s) => ({ ...line, kind: 'text' as const, x: s.x, bodyX: s.x, right: s.right, runs: s.runs, segs: [s], rowItem: true, depthX: left, cells: undefined, tableRow: undefined }));
        line.segs.forEach((s, k) => split.set(s, own[k]));
        region.splice(region.indexOf(line), 1, ...own);
      }
      sets.push(set.flatMap(([i, f]) => [split.get(letters[i].seg)!, figures[f]]));
    }
  }
  return sets;
}

/** Lay out every page into reader lines, in reading order. */
export function layoutPdf(pages: readonly PdfPage[], options: PdfLayoutOptions = {}): PdfLayout {
  const prepared = pages.map((page) => {
    const { figures, rules } = findFigures(page);
    const inside = new Map<PdfBox, PdfItem[]>();
    // Each figure's own graphics (a placed scan drawing is its whole box).
    const drawnIn = new Map(figures.map((f) => [f, (page.graphics ?? []).filter((g) => !g.faint && contains(f, g.box.x + g.box.w / 2, g.box.y + g.box.h / 2, 1)).map((g) => g.box)]));
    const nearDrawing = (f: PdfBox, it: PdfItem) => {
      const boxes = drawnIn.get(f) ?? [];
      if (!boxes.length) return true;
      const reach = Math.max(it.size * 2, 8);
      const [x, y] = [it.x + it.w / 2, it.y + it.size * 0.3];
      return boxes.some((b) => x >= b.x - reach && x <= b.x + b.w + reach && y >= b.y - reach && y <= b.y + b.h + reach);
    };
    const kept = new Map<PdfItem, PdfBox>();
    const items = page.items.filter((it) => {
      if (it.rotated || !it.str.trim() || !(it.size > 0)) return false;
      if (it.x > page.width + 5 || right(it) < -5 || it.y < -5 || it.y > page.height + 5) return false;
      // Labels inside a figure (axes, curve names) are part of the picture; their words go with it (k-0670),
      // those near its own graphics only (k-0670c): text the box took in beyond them is not the figure's.
      const figure = figures.find((f) => contains(f, it.x + it.w / 2, it.y + it.size * 0.3, 1));
      if (figure) kept.set(it, figure);
      return !figure;
    });
    // A subscript set close after a word that is kept goes with it, however far its small size
    // reaches ("SRAS" kept and its "0" lost failed no copy that left the 0 off: k-0670e).
    const near = [...kept].filter(([it, f]) => nearDrawing(f, it)).map(([it]) => it);
    const joined = (it: PdfItem) =>
      near.some((o) => o !== it && Math.abs(o.y - it.y) <= Math.max(o.size, it.size) * 0.6 && it.x - right(o) >= -1 && it.x - right(o) <= Math.max(o.size, it.size) * 0.3);
    for (const [it, f] of kept) if (nearDrawing(f, it) || joined(it)) inside.set(f, [...(inside.get(f) ?? []), it]);
    // Ruled tables are read by their rules (k-0661); a grid a picture overlaps is the picture's.
    const grids = ruledGrids(rules, items, page).filter((g) => !figures.some((f) => overlaps(f, g.box, -2)));
    const inGrid = (it: PdfItem) => grids.some((g) => contains(g.box, it.x + it.w / 2, it.y + it.size * 0.3));
    const rows = [...rowsOf(items.filter((it) => !inGrid(it))), ...grids.flatMap((g) => gridRows(g))].sort((a, b) => b.top - a.top);
    const lines = options.vectors ? new Map(figures.map((f) => [f, figureLines(f, page.graphics ?? [])])) : undefined;
    return { page, rows, figures, rules, words: new Map([...inside].map(([f, its]) => [f, figureWords(its)])), lines };
  });
  const noise = noiseRows(prepared, options.tolerance);
  const textPages = prepared.filter((p) => p.rows.length).length;
  const chrome = pdfChrome({ pages: prepared.map(({ page, rows }) => ({ width: page.width, height: page.height, rows })), noise, tolerance: options.tolerance });

  const wordsOf = new Map<PdfBox, string[]>(prepared.flatMap((p) => [...p.words]));
  const linesOf = new Map<PdfBox, PictureLine[]>(prepared.flatMap((p) => [...(p.lines ?? [])]));
  const regions = prepared.flatMap(({ rows, figures, page }, k) => {
    const kept = rows.filter((r) => !noise.has(r) && !chrome.taken.has(r));
    // In a document with no text at all (a scan), every page is a picture.
    const boxes = textPages ? figures : [{ x: 0, y: 0, w: page.width, h: page.height }];
    const figureRows: Row[] = boxes.map((f) => ({ top: f.y + f.h, y: f.y + f.h, size: 0, items: [], figure: f }));
    const all = [...kept, ...figureRows].sort((a, b) => b.top - a.top);
    return all.length ? regionsOf(all, k) : [];
  });

  const regionLines = regions.map((region) => ({
    region,
    lines: (() => {
      const splits = columnSplits(region.rows);
      return region.rows.flatMap((row, k) => lineOf(row, region, prepared[region.page].rules, splits[k]));
    })(),
  }));
  const docGeo = geometryOf(regionLines.filter((r) => r.region.column === 'full').flatMap((r) => r.lines));
  const geos = regionLines.map(({ region, lines }) => (region.column === 'full' ? docGeo : geometryOf(lines, docGeo)));
  const sets = pictureOptionSets(regionLines.map((r) => r.lines));
  const settled = regionLines.flatMap(({ lines }, k) => settle(lines, geos[k]).map((line) => ({ geo: geos[k], line })));
  for (const set of sets) {
    // Each letter, then its picture, where the first of them was.
    const members = new Set<VLine>(set);
    const at = settled.findIndex((e) => members.has(e.line));
    const found = settled.filter((e) => members.has(e.line));
    if (at < 0 || found.length !== set.length) continue;
    const before = settled.slice(0, at).filter((e) => !members.has(e.line));
    const after = settled.slice(at).filter((e) => !members.has(e.line));
    const ordered = set.map((line) => found.find((e) => e.line === line)!);
    settled.splice(0, settled.length, ...before, ...ordered, ...after);
  }

  const out: PdfLine[] = [];
  let heading: string | undefined;
  let lastPage = -1;
  for (const { geo, line } of settled) {
    const at = { page: line.page + 1, x: Math.round(line.x * 10) / 10, y: Math.round(line.y * 10) / 10 };
    const pageBreak = lastPage >= 0 && line.page !== lastPage;
    lastPage = line.page;
    if (line.kind === 'figure') {
      const words = line.figure ? wordsOf.get(line.figure) : undefined;
      const lines = line.figure ? linesOf.get(line.figure) : undefined;
      out.push({ ...at, runs: [], image: { src: '', ...(words?.length ? { words } : {}), ...(lines ? { lines } : {}) }, figure: line.figure, ...(pageBreak ? { pageBreak } : {}) });
      continue;
    }
    const runs = line.marks ? (joinRuns(line.runs, line.marks) as RawRun[]) : line.runs;
    if (heading === undefined && out.length < 6 && line.size >= docGeo.bodySize * 1.15 && plain(runs).trim()) heading = plain(runs).trim();
    const right = line.kind === 'cells' ? line.segs[0]?.right : line.right;
    out.push({
      ...at,
      ...(right !== undefined ? { right: Math.round(right * 10) / 10 } : {}),
      runs,
      marginDepth: Math.max(0, Math.round(((line.depthX ?? line.x) - geo.margin) / (geo.bodySize * 2))),
      ...(line.cells ? { cells: line.cells } : {}),
      ...(line.tableRow ? { tableRow: line.tableRow } : {}),
      ...(pageBreak ? { pageBreak } : {}),
    });
  }
  if (heading === undefined && chrome.taken.size) {
    // The title may be in page 1's header or masthead, which are no longer lines.
    const top = (prepared[0]?.rows ?? []).filter((r) => chrome.taken.has(r)).sort((a, b) => b.y - a.y);
    const big = top.find((r) => r.size >= docGeo.bodySize * 1.15 && rowText(r).trim());
    if (big) heading = rowText(big).trim();
  }
  return { lines: out, ...(heading ? { heading } : {}), ...(chrome.chrome ? { chrome: chrome.chrome } : {}) };
}
