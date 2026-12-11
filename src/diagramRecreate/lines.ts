import type { PictureLine } from '@/model/types';

/**
 * A figure's lines, read the same way from the PDF's own drawing (`ImageBlock.pictureLines`) and
 * from the copy's SVG (k-0670b), so ✦ Recreate as diagram can check that every line the picture
 * draws is on its copy. Counts and rough direction, never geometry: the copy is laid out by
 * diagramGen, not traced, so where a line sits only breaks ties.
 *
 * What counts is a **line**: a straight line or a curve, long enough to be a curve of the
 * figure. Everything else is sorted out first and never checked: the axes, dashed guides
 * (and solid ones, from an axis to a point on a line), ticks, arrowheads, dots, boxes (a
 * text box, a frame) and what is inside them (hatching), and short pieces (a shift arrow's
 * shaft). The pieces a writer cuts one line into (Word's PDFs) are joined first.
 *
 * With axes found, a line's ends are read as fractions of the axes (so the picture's shape and
 * the copy's 4:3 plot compare), and a line from the origin must be copied from the origin.
 * Without axes (a picture whose axes are a bitmap under a few drawn lines), only the slanted
 * lines are checked: level and upright ones are as likely a frame or a table's rules.
 */

export type Pt = [number, number];

/** A drawn polyline, y down (a picture's, an SVG's). */
export interface Stroke {
  pts: Pt[];
  dashed?: boolean;
}

export type Direction = 'rising' | 'falling' | 'level' | 'upright';

export interface FigureLine {
  dir: Direction;
  curved: boolean;
  fromOrigin: boolean;
  /** Its ends, left first: fractions of the axes (y up) with axes, of the figure's size without. */
  a: Pt;
  b: Pt;
  /** Its chord's angle, degrees in (-90, 90], y up. */
  angle: number;
}

export interface FigureReading {
  /** The two axes were found among the lines. */
  axes: boolean;
  /** The lines checked. */
  lines: FigureLine[];
  /** Dashed and solid guides. */
  guides: number;
  /**
   * The long dashed lines among the guides (k-0670e): never lines to copy, but a copy that draws
   * one solid draws no line the picture lacks.
   */
  dashed?: FigureLine[];
}

/** A corner: the drawing turns more than this between two segments. */
const CORNER_DEG = 35;
/** Level or upright within this many degrees. */
const FLAT_DEG = 15;

const len = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const deg = (r: number) => (r * 180) / Math.PI;

/** A piece of a stroke between corners. */
interface Piece {
  pts: Pt[];
  dashed: boolean;
}

function extent(pts: readonly Pt[]): number {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

function bbox(pts: readonly Pt[]) {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Farthest any point lies from the chord, as a share of the chord. */
function bow(pts: readonly Pt[]): number {
  const a = pts[0];
  const b = pts[pts.length - 1];
  const l = len(a, b);
  if (l === 0) return Infinity;
  let most = 0;
  for (const p of pts) most = Math.max(most, Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / l);
  return most / l;
}

const straight = (pts: readonly Pt[]) => bow(pts) <= 0.03;

/** Splits a stroke where it turns a corner; a box (closed, all square) comes back whole as `box`. */
function split(stroke: Stroke): { pieces: Piece[]; box?: ReturnType<typeof bbox> } {
  const pts = stroke.pts.filter((p, k) => k === 0 || len(p, stroke.pts[k - 1]) > 0);
  if (pts.length < 2) return { pieces: [] };
  const pieces: Piece[] = [];
  let cur: Pt[] = [pts[0]];
  for (let k = 1; k < pts.length; k++) {
    if (cur.length >= 2) {
      const p = cur[cur.length - 2];
      const q = cur[cur.length - 1];
      const r = pts[k];
      const t = Math.abs(deg(Math.atan2(r[1] - q[1], r[0] - q[0]) - Math.atan2(q[1] - p[1], q[0] - p[0])));
      const turn = Math.min(t, 360 - t);
      if (turn > CORNER_DEG) {
        pieces.push({ pts: cur, dashed: !!stroke.dashed });
        cur = [q];
      }
    }
    cur.push(pts[k]);
  }
  pieces.push({ pts: cur, dashed: !!stroke.dashed });
  const closed = pts.length >= 4 && len(pts[0], pts[pts.length - 1]) <= extent(pts) * 0.02;
  const square = pieces.every((p) => straight(p.pts) && flat(p.pts[0], p.pts[p.pts.length - 1]) !== null);
  if (closed && square && pieces.length >= 3) {
    const box = bbox(pts);
    if (box.x1 - box.x0 > 0 && box.y1 - box.y0 > 0) return { pieces: [], box };
  }
  return { pieces };
}

/** 'level' or 'upright' when the chord is within a few degrees of square; else null. */
function flat(a: Pt, b: Pt, within = 5): 'level' | 'upright' | null {
  const angle = Math.abs(deg(Math.atan2(b[1] - a[1], b[0] - a[0])));
  const fold = angle > 90 ? 180 - angle : angle;
  if (fold <= within) return 'level';
  if (fold >= 90 - within) return 'upright';
  return null;
}

/** Joins the pieces a writer cut one line into: end to end, or collinear and touching/overlapping. */
function join(pieces: Piece[], size: number): Piece[] {
  const out = pieces.map((p) => ({ ...p, pts: [...p.pts] }));
  const near = size * 0.015;
  const angleOf = (a: Pt, b: Pt) => Math.atan2(b[1] - a[1], b[0] - a[0]);
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const A = out[i];
        const B = out[j];
        if (A.dashed !== B.dashed) continue;
        const merged = collinear(A.pts, B.pts, size) ?? chain(A.pts, B.pts, near, angleOf);
        if (!merged) continue;
        out[i] = { pts: merged, dashed: A.dashed };
        out.splice(j, 1);
        changed = true;
        break outer;
      }
    }
  }
  return out;
}

/** Two straight pieces on one line that touch or overlap: the one segment spanning both. */
function collinear(a: Pt[], b: Pt[], size: number): Pt[] | null {
  if (!straight(a) || !straight(b)) return null;
  const [a0, a1] = [a[0], a[a.length - 1]];
  const [b0, b1] = [b[0], b[b.length - 1]];
  const la = len(a0, a1);
  if (la === 0 || len(b0, b1) === 0) return null;
  const ux = (a1[0] - a0[0]) / la;
  const uy = (a1[1] - a0[1]) / la;
  const off = (p: Pt) => Math.abs((p[0] - a0[0]) * uy - (p[1] - a0[1]) * ux);
  if (off(b0) > size * 0.01 || off(b1) > size * 0.01) return null;
  const t = (p: Pt) => (p[0] - a0[0]) * ux + (p[1] - a0[1]) * uy;
  const ts = [0, la, t(b0), t(b1)];
  const [bmin, bmax] = [Math.min(t(b0), t(b1)), Math.max(t(b0), t(b1))];
  // Touching or overlapping, within a small gap.
  if (bmin > la + size * 0.03 || bmax < -size * 0.03) return null;
  const lo = Math.min(...ts);
  const hi = Math.max(...ts);
  return [
    [a0[0] + ux * lo, a0[1] + uy * lo],
    [a0[0] + ux * hi, a0[1] + uy * hi],
  ];
}

/** Two pieces meeting end to end that carry on in the same direction (a curve cut in two). */
function chain(a: Pt[], b: Pt[], near: number, angleOf: (p: Pt, q: Pt) => number): Pt[] | null {
  const tries: Array<[Pt[], Pt[]]> = [
    [a, b],
    [a, [...b].reverse()],
    [[...a].reverse(), b],
    [[...a].reverse(), [...b].reverse()],
  ];
  for (const [x, y] of tries) {
    if (len(x[x.length - 1], y[0]) > near || x.length < 2 || y.length < 2) continue;
    const t = Math.abs(deg(angleOf(y[0], y[1]) - angleOf(x[x.length - 2], x[x.length - 1])));
    if (Math.min(t, 360 - t) <= 20) return [...x, ...y.slice(1)];
  }
  return null;
}

function direction(angle: number): Direction {
  if (Math.abs(angle) < FLAT_DEG) return 'level';
  if (Math.abs(angle) > 90 - FLAT_DEG) return 'upright';
  return angle > 0 ? 'rising' : 'falling';
}

/** Reads a figure's strokes (any units, y down) into the lines it draws. */
export function readFigure(strokes: readonly Stroke[]): FigureReading {
  const all = strokes.flatMap((s) => s.pts);
  if (all.length < 2) return { axes: false, lines: [], guides: 0 };
  const size = extent(all) || 1;
  const boxes: Array<ReturnType<typeof bbox>> = [];
  let pieces: Piece[] = [];
  for (const s of strokes) {
    const { pieces: p, box } = split(s);
    // A text box or a hatched area; a frame round the whole figure holds the figure, not marks.
    const side = box ? Math.max(box.x1 - box.x0, box.y1 - box.y0) : 0;
    if (box && side > size * 0.04 && side < size * 0.6) boxes.push(box);
    pieces.push(...p);
  }
  // Ticks, arrowheads, dots, letters drawn as lines.
  pieces = join(
    pieces.filter((p) => extent(p.pts) >= size * 0.04),
    size,
  );
  // Anything inside a box (hatching, a text box's arrow) goes with the box.
  const inBox = (p: Piece) =>
    boxes.some((b) => p.pts.every(([x, y]) => x >= b.x0 - size * 0.005 && x <= b.x1 + size * 0.005 && y >= b.y0 - size * 0.005 && y <= b.y1 + size * 0.005));
  pieces = pieces.filter((p) => !inBox(p));

  const ends = (p: Piece): [Pt, Pt] => [p.pts[0], p.pts[p.pts.length - 1]];
  // The axes: an upright and a level line meeting at a corner, the longest such pair.
  const uprights = pieces.filter((p) => !p.dashed && straight(p.pts) && flat(...ends(p)) === 'upright' && extent(p.pts) >= size * 0.25);
  const levels = pieces.filter((p) => !p.dashed && straight(p.pts) && flat(...ends(p)) === 'level' && extent(p.pts) >= size * 0.25);
  // An axis is never crossed by a long line the other way: a ruled table's rules are.
  const crossed = (p: Piece, others: Piece[], upright: boolean) => {
    const b = bbox(p.pts);
    return others.some((o) => {
      const c = bbox(o.pts);
      return upright
        ? c.x0 < b.x0 - size * 0.04 && c.x1 > b.x1 + size * 0.04 && c.y0 > b.y0 + size * 0.04 && c.y1 < b.y1 - size * 0.04
        : c.y0 < b.y0 - size * 0.04 && c.y1 > b.y1 + size * 0.04 && c.x0 > b.x0 + size * 0.04 && c.x1 < b.x1 - size * 0.04;
    });
  };
  let axes: { v: Piece; h: Piece; o: Pt; X: number; Y: number } | null = null;
  for (const v of uprights) {
    if (crossed(v, levels, true)) continue;
    const vb = bbox(v.pts);
    const vx = (vb.x0 + vb.x1) / 2;
    for (const h of levels) {
      if (crossed(h, uprights, false)) continue;
      const hb = bbox(h.pts);
      const hy = (hb.y0 + hb.y1) / 2;
      const meets = hb.x0 >= vx - size * 0.04 && hb.x0 <= vx + size * 0.03 && vb.y1 >= hy - size * 0.03 && vb.y1 <= hy + size * 0.04;
      if (!meets) continue;
      const X = hb.x1 - vx;
      const Y = hy - vb.y0;
      if (X <= 0 || Y <= 0) continue;
      // A frame's corner, not axes: an edge as long comes back at the far end (a table, a box).
      const closes =
        uprights.some((o) => o !== v && Math.abs((bbox(o.pts).x0 + bbox(o.pts).x1) / 2 - hb.x1) < size * 0.03 && extent(o.pts) >= Y * 0.5) ||
        levels.some((o) => o !== h && Math.abs((bbox(o.pts).y0 + bbox(o.pts).y1) / 2 - vb.y0) < size * 0.03 && extent(o.pts) >= X * 0.5);
      if (closes) continue;
      if (!axes || X + Y > axes.X + axes.Y) axes = { v, h, o: [vx, hy], X, Y };
    }
  }

  const frame = axes;
  const bounds = bbox(all);
  const norm = (p: Pt): Pt => (frame ? [(p[0] - frame.o[0]) / frame.X, (frame.o[1] - p[1]) / frame.Y] : [(p[0] - bounds.x0) / size, (bounds.y1 - p[1]) / size]);

  let guides = 0;
  const lines: FigureLine[] = [];
  const dashed: FigureLine[] = [];
  const rest = pieces.filter((p) => !frame || (p !== frame.v && p !== frame.h));
  const normed = rest.map((p) => ({ p, n: p.pts.map(norm) }));
  for (const { p, n } of normed) {
    const [first, last] = [n[0], n[n.length - 1]];
    const [a, b] = first[0] <= last[0] ? [first, last] : [last, first];
    const du = b[0] - a[0];
    const dv = b[1] - a[1];
    let angle = deg(Math.atan2(dv, du));
    if (angle <= -90) angle += 180;
    if (angle > 90) angle -= 180;
    const dir = direction(angle);
    const span = extent(n);
    if (p.dashed) {
      guides += 1;
      if (span >= 0.15) dashed.push({ dir, curved: !straight(p.pts), fromOrigin: false, a: round(a), b: round(b), angle: Math.round(angle) });
      continue;
    }
    if (frame) {
      // Along an axis (an axis drawn in two strokes, a frame's edge on it).
      if (dir === 'level' && Math.abs(a[1]) < 0.03 && Math.abs(b[1]) < 0.03) continue;
      if (dir === 'upright' && Math.abs(a[0]) < 0.03 && Math.abs(b[0]) < 0.03) continue;
      // Outside the axes: a legend, a frame, the options under the figure.
      const mid = n[Math.floor(n.length / 2)];
      if (mid[0] < -0.05 || mid[0] > 1.1 || mid[1] < -0.05 || mid[1] > 1.1) continue;
      // A level line above the top of the price axis: a caption's underline ("Figure 2"), never a
      // line of the graph, which stays under its axis (k-0670e: it failed a right copy as missing).
      if (dir === 'level' && a[1] > 1.02 && b[1] > 1.02) continue;
      // Too short to be a curve of the figure: a shift arrow's shaft, a mark.
      if (span < 0.15) continue;
      // A solid guide: level or upright, from an axis to a point on another line.
      if ((dir === 'level' || dir === 'upright') && straight(p.pts) && isGuide(a, b, dir, normed.map((o) => o.n).filter((o) => o !== n))) {
        guides += 1;
        continue;
      }
    } else {
      // Without axes, a level or upright line is as likely a frame or a table's rule.
      if (dir === 'level' || dir === 'upright') continue;
      if (span < 0.15) continue;
    }
    const fromOrigin = !!frame && (len(a, [0, 0]) < 0.06 || len(b, [0, 0]) < 0.06);
    lines.push({ dir, curved: !straight(p.pts), fromOrigin, a: round(a), b: round(b), angle: Math.round(angle) });
  }
  return { axes: !!frame, lines, guides, dashed };
}

const round = (p: Pt): Pt => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];

/** Level or upright, one end on an axis and the other on another line. */
function isGuide(a: Pt, b: Pt, dir: 'level' | 'upright', others: readonly Pt[][]): boolean {
  const onAxis = (p: Pt) => (dir === 'level' ? Math.abs(p[0]) < 0.03 : Math.abs(p[1]) < 0.03);
  const far = onAxis(a) ? b : onAxis(b) ? a : null;
  if (!far) return false;
  return others.some((o) => distanceTo(far, o) < 0.03);
}

function distanceTo(p: Pt, pts: readonly Pt[]): number {
  let best = Infinity;
  for (let k = 0; k + 1 < pts.length; k++) {
    const [a, b] = [pts[k], pts[k + 1]];
    const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2)) : 0;
    best = Math.min(best, len(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]));
  }
  return best;
}

// ── Words ──────────────────────────────────────────────────────────────────────

const DIR_WORDS: Record<Direction, string> = { rising: 'rising', falling: 'falling', level: 'level', upright: 'upright' };
const at = (p: Pt) => `(${p[0].toFixed(2)}, ${p[1].toFixed(2)})`;

/** "a straight line rising from the origin, from (0, 0) to (0.45, 0.90) of the axes" (for the model). */
export function describeLine(l: FigureLine, axes: boolean): string {
  const what = `a ${l.curved ? 'curve' : 'straight line'} ${DIR_WORDS[l.dir]}${l.fromOrigin ? ' from the origin' : ''}`;
  return axes ? `${what}, from ${at(l.a)} to ${at(l.b)} of the axes (0 to 1 along each, from the origin)` : `${what}, from ${at(l.a)} to ${at(l.b)} of the picture (0 to 1, from its lower left)`;
}

/**
 * What the file draws in the picture, in a few words for the model (k-0670b, before it draws:
 * the first reply gets the count right, not only the repair): the lines it must copy and the
 * guides. Undefined when the file gave no lines or none can be read.
 */
export function linesSummary(lines: readonly PictureLine[] | undefined): string | undefined {
  if (!lines?.length) return undefined;
  const reading = readFigure(strokesOfPicture(lines));
  if (!reading.lines.length) return undefined;
  const head = reading.axes
    ? `The file draws the axes and ${reading.lines.length === 1 ? 'this line' : `these ${reading.lines.length} lines`} (curves count as lines)`
    : `The axes are not among the file's lines (part of the picture is an image); the file draws ${reading.lines.length === 1 ? 'this slanted line' : `these ${reading.lines.length} slanted lines`} on it`;
  const guides = reading.guides ? `, and ${reading.guides} guide line${reading.guides === 1 ? '' : 's'} (dashed, or from an axis to a point)` : '';
  return `${head}${guides}. Your copy draws every one, in the same direction: ${reading.lines
    .slice(0, 12)
    .map((l) => describeLine(l, reading.axes))
    .join('; ')}.`;
}

// ── Matching ───────────────────────────────────────────────────────────────────

/** Directions close enough to pair: within this many degrees across a class boundary. */
const NEAR_DEG = 20;

const compatible = (s: FigureLine, c: FigureLine) => {
  if (s.dir === c.dir) return true;
  const t = Math.abs(s.angle - c.angle);
  return Math.min(t, 180 - t) <= NEAR_DEG;
};

/**
 * Pairs each of the picture's lines with one of the copy's: same direction (or nearly), a line
 * from the origin with one from the origin, nearest middles first. What is left of the
 * picture's is missing from the copy; what is left of the copy's, the copy added.
 */
export function matchLines(source: FigureReading, copy: FigureReading): { missing: FigureLine[]; extra: FigureLine[] } {
  // Without axes in the picture only slanted lines were read: the copy's are compared alike.
  const copyLines = source.axes ? copy.lines : copy.lines.filter((l) => l.dir === 'rising' || l.dir === 'falling');
  const pairs: Array<{ s: number; c: number; cost: number }> = [];
  source.lines.forEach((s, i) =>
    copyLines.forEach((c, j) => {
      if (!compatible(s, c)) return;
      if (source.axes && copy.axes && s.fromOrigin && !c.fromOrigin) return;
      const t = Math.abs(s.angle - c.angle);
      const mid = (l: FigureLine): Pt => [(l.a[0] + l.b[0]) / 2, (l.a[1] + l.b[1]) / 2];
      const where = source.axes && copy.axes ? len(mid(s), mid(c)) : 0;
      // A curve for a curve where both are there; a straight copy of a curve still counts.
      pairs.push({ s: i, c: j, cost: Math.min(t, 180 - t) / 45 + where + (s.dir === c.dir ? 0 : 0.5) + (s.curved === c.curved ? 0 : 0.3) });
    }),
  );
  pairs.sort((x, y) => x.cost - y.cost);
  const usedS = new Set<number>();
  const usedC = new Set<number>();
  for (const p of pairs) {
    if (usedS.has(p.s) || usedC.has(p.c)) continue;
    usedS.add(p.s);
    usedC.add(p.c);
  }
  const mid = (l: FigureLine): Pt => [(l.a[0] + l.b[0]) / 2, (l.a[1] + l.b[1]) / 2];
  // Not extra (k-0670e): a short straight line, as a shift arrow's shaft (the picture's are never
  // read either), and a line the picture draws dashed that the copy draws solid.
  const notExtra = (c: FigureLine) =>
    (source.axes && !c.curved && len(c.a, c.b) < 0.3) ||
    (source.dashed ?? []).some((d) => compatible(d, c) && (!source.axes || !copy.axes || len(mid(d), mid(c)) < 0.15));
  return {
    missing: source.lines.filter((_, i) => !usedS.has(i)),
    extra: copyLines.filter((c, j) => !usedC.has(j) && !notExtra(c)),
  };
}

// ── Reading both sides ────────────────────────────────────────────────────────

/** The picture's stored lines as strokes. */
export const strokesOfPicture = (lines: readonly PictureLine[]): Stroke[] =>
  lines.map((l) => ({ pts: pairs(l.d), ...(l.dashed ? { dashed: true } : {}) }));

function pairs(d: readonly number[]): Pt[] {
  const out: Pt[] = [];
  for (let k = 0; k + 1 < d.length; k += 2) out.push([d[k], d[k + 1]]);
  return out;
}

/**
 * The stroked lines an SVG draws (the copy's `diagramSvg`): paths, lines, polylines, polygons,
 * stroked rects. Arrowheads, fills without a stroke and anything in `<defs>` are not lines.
 * A group's transform is a uniform scale and shift (a chart, a flow), which the reading ignores.
 */
export function strokesOfSvg(svg: string): Stroke[] {
  const body = svg.replace(/<defs\b[\s\S]*?<\/defs>/g, '');
  const out: Stroke[] = [];
  for (const m of body.matchAll(/<(path|line|polyline|polygon|rect)\b([^>]*)\/?>/g)) {
    const [, tag, attrs] = m;
    const attr = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(attrs)?.[1];
    if (/\sdata-arrowhead\b/.test(attrs)) continue;
    const stroke = attr('stroke');
    if (!stroke || stroke === 'none' || /^#?(?:fff|ffffff|white)$/i.test(stroke)) continue;
    const dashed = !!attr('stroke-dasharray');
    const num = (name: string) => Number(attr(name) ?? 0);
    let polys: Pt[][] = [];
    if (tag === 'path') polys = pathPolylines(attr('d') ?? '');
    else if (tag === 'line') polys = [[[num('x1'), num('y1')], [num('x2'), num('y2')]]];
    else if (tag === 'polyline' || tag === 'polygon') {
      const p = pairs((attr('points') ?? '').trim().split(/[\s,]+/).map(Number));
      polys = [tag === 'polygon' && p.length ? [...p, p[0]] : p];
    } else if (tag === 'rect') {
      const [x, y, w, h] = [num('x'), num('y'), num('width'), num('height')];
      polys = [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]];
    }
    for (const pts of polys) if (pts.length >= 2) out.push({ pts, ...(dashed ? { dashed: true } : {}) });
  }
  return out;
}

/** An SVG path's sub-paths as polylines, curves flattened (absolute and relative commands). */
export function pathPolylines(d: string): Pt[][] {
  const tokens = d.match(/[MLHVCSQTAZmlhvcsqtaz]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let cmd = '';
  let k = 0;
  const num = () => Number(tokens[k++]);
  const end = () => {
    if (cur.length >= 2) out.push(cur);
    cur = [];
  };
  const cubic = (c1: Pt, c2: Pt, e: Pt) => {
    for (let s = 1; s <= 8; s++) {
      const t = s / 8;
      const u = 1 - t;
      cur.push([u * u * u * x + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * e[0], u * u * u * y + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * e[1]]);
    }
    [x, y] = e;
  };
  while (k < tokens.length) {
    if (/[A-Za-z]/.test(tokens[k])) cmd = tokens[k++];
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    switch (cmd.toUpperCase()) {
      case 'M': {
        end();
        x = ox + num();
        y = oy + num();
        [sx, sy] = [x, y];
        cur.push([x, y]);
        // Further pairs after a move are lines.
        cmd = rel ? 'l' : 'L';
        break;
      }
      case 'L':
        x = ox + num();
        y = oy + num();
        cur.push([x, y]);
        break;
      case 'H':
        x = ox + num();
        cur.push([x, y]);
        break;
      case 'V':
        y = oy + num();
        cur.push([x, y]);
        break;
      case 'C': {
        const c1: Pt = [ox + num(), oy + num()];
        const c2: Pt = [ox + num(), oy + num()];
        cubic(c1, c2, [ox + num(), oy + num()]);
        break;
      }
      case 'S': {
        const c2: Pt = [ox + num(), oy + num()];
        cubic([x, y], c2, [ox + num(), oy + num()]);
        break;
      }
      case 'Q': {
        const q: Pt = [ox + num(), oy + num()];
        const e: Pt = [ox + num(), oy + num()];
        cubic([x + ((q[0] - x) * 2) / 3, y + ((q[1] - y) * 2) / 3], [e[0] + ((q[0] - e[0]) * 2) / 3, e[1] + ((q[1] - e[1]) * 2) / 3], e);
        break;
      }
      case 'T':
        x = ox + num();
        y = oy + num();
        cur.push([x, y]);
        break;
      case 'A': {
        k += 5;
        x = ox + num();
        y = oy + num();
        cur.push([x, y]);
        break;
      }
      case 'Z':
        if (cur.length && (x !== sx || y !== sy)) cur.push([sx, sy]);
        [x, y] = [sx, sy];
        end();
        cur = [[x, y]];
        break;
      default:
        k += 1;
    }
  }
  end();
  return out;
}
