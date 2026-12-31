import { compileLorenz } from './lorenz';
import type { Diagram, DiagramAnchorRef, DiagramArea, DiagramAreaEdge, DiagramAreaX, DiagramArrow, DiagramCurve, DiagramPlace, DiagramPointMark, DiagramSpan } from '@/model/diagram';
import { MAX_CHART_CATEGORIES, MAX_CHART_SERIES } from '@/model/diagram';
import { curveXAt, curveYAt, resolveAnchor } from '@/model/diagramAnchors';
import { curveCrossing, revenueArea } from '@/model/diagramAreas';
import { SHADE_PRESETS, type PresetRoles, type ShadePresetId } from '@/model/diagramPresets';
import {
  arrow,
  at,
  axes,
  axisArrows,
  cross,
  curve,
  derived,
  finish,
  frontier,
  newId,
  placeLabel,
  point,
  reading,
  shade,
  shiftArrow,
  span,
  sub,
  type Pair,
} from '@/model/diagramTemplateKit';
import { buildFromTemplate, getDiagramTemplate } from '@/model/diagramTemplates';
import { compileScene } from './scene';
import { compileFlow } from './flow';
import { phrase, plainOf, symbol, symbolRuns } from './text';
import {
  REVENUE_SHADES,
  type CurveRole,
  type DiagramIssue,
  type DiagramSpec,
  type Direction,
  type GraphPoint,
  type GraphRise,
  type GraphShape,
  type Place,
  type ShiftSize,
  type Slope,
  type SpecCurve,
  type SpecLevel,
  type SpecPoint,
  type SpecShift,
  type SpecBand,
} from './types';
import { placePointLabels } from './pointLabels';
import { latticeOf, movesBothWays } from './lattice';
import { areaPolygon, polygonCentroid } from '@/model/diagramAreas';

/**
 * Spec → editor diagram. Everything a scheme marks is a relation, as in the templates: a
 * shift is a `shift` copy of its curve (it follows a drag), an equilibrium is anchored to
 * its crossing, a gap is a bracket between two readings, a shade is the Shade menu's own
 * preset. What cannot be built is reported as an `error` issue and left out; the caller
 * decides whether the rest is worth showing.
 */

export interface Compiled {
  /** null: nothing drawable (kind 'none', or a broken spec). */
  diagram: Diagram | null;
  issues: DiagramIssue[];
  /** Spec id → the editor curve it became (for the key check and tests). */
  curveIds: Map<string, string>;
  /** Spec curve / shift id → its role, inherited down a shift chain. */
  roles: Map<string, CurveRole>;
  /** Spec level id → where it sits (y for a price, x for a quota), drawn as a line or not (a guide). */
  levels: Map<string, { vertical: boolean; at: number }>;
  /** The planned bands (k-0596), in spec order: each one's outline on the drawing, null when it has none. */
  bands?: Array<{ band: SpecBand; polygon: Array<{ x: number; y: number }> | null }>;
  /** Editor ids of the unnamed dashed lines joining a point to the one it stands above (k-0596). */
  guideIds?: Set<string>;
}

const DEMAND_LINES: Record<Slope, Pair[]> = {
  normal: [[0.06, 0.9], [0.74, 0.2]],
  steep: [[0.18, 0.92], [0.58, 0.1]],
  flat: [[0.04, 0.64], [0.86, 0.32]],
};
const SUPPLY_LINES: Record<Slope, Pair[]> = {
  normal: [[0.06, 0.1], [0.7, 0.86]],
  steep: [[0.28, 0.08], [0.56, 0.9]],
  flat: [[0.04, 0.3], [0.86, 0.62]],
};
/**
 * A supply drawn from the origin (k-0600: HKDSE 2025 P1 Q22 names "area 0abc", 0 where S0 starts):
 * `through: ["origin"]`. Same slopes as `SUPPLY_LINES`, starting at 0, so a horizontal demand at
 * any `place` still meets it and a shift right starts on the quantity axis.
 */
const SUPPLY_FROM_ORIGIN: Record<Slope, Pair[]> = {
  normal: [[0, 0], [0.72, 0.86]],
  steep: [[0, 0], [0.4, 0.9]],
  flat: [[0, 0], [0.86, 0.62]],
};
export const fromOrigin = (c: Pick<SpecCurve, 'through'>) => c.through?.length === 1 && c.through[0] === 'origin';
/** A point's `b` naming an axis (k-0600): where line `a` meets it ("a" where S₁ starts on the quantity axis). */
export function axisRef(id: string): 'x' | 'y' | null {
  const m = /^(x|y)[-_ ]?axis$/i.exec(id.trim());
  return m ? (m[1].toLowerCase() as 'x' | 'y') : null;
}
const VERTICAL_X: Record<Place, number> = { low: 0.3, mid: 0.46, high: 0.62 };
const LEVEL_Y: Record<Place, number> = { low: 0.3, mid: 0.48, high: 0.66 };
const FRONTIER: Record<Place, Pair> = { low: [0.46, 0.5], mid: [0.6, 0.66], high: [0.76, 0.82] };
const LINE_STEP: Record<ShiftSize, number> = { small: 0.1, normal: 0.18, large: 0.28 };
/** Up / down is larger: against a steep (inelastic) curve a vertical shift moves Q little, and Q₀ Q₁ must not touch. */
const VERTICAL_STEP: Record<ShiftSize, number> = { small: 0.14, normal: 0.24, large: 0.32 };
/** Room for two frontier names side by side on the x-axis. */
const FRONTIER_STEP: Record<ShiftSize, number> = { small: 0.22, normal: 0.32, large: 0.44 };

/** How far out a second bracket on a shared stretch of one axis stands (unit space): a row for its label. */
const BRACKET_ROW = 0.09;

/** How far a level sits from a crossing it is placed against, at least, and at most when it has one bound. */
const LEVEL_MARGIN = 0.06;
const LEVEL_REACH = 0.26;

/** A tick or label as a lookup key: "Q_1", "Q₁", "Q1", "q 1" → "Q1". */
export function tickKey(raw: string): string {
  return symbolRuns(raw)
    .map((r) => r.text)
    .join('')
    .replace(/[\s_{}]/g, '')
    .toUpperCase();
}

const pointName = (p: SpecPoint) => p.name || p.xTick || p.yTick || `${p.a}×${p.b}`;

function setLevel(line: DiagramCurve, vertical: boolean, at: number): void {
  if (vertical) {
    if (line.derive?.kind === 'vertical') line.derive = { ...line.derive, x: at };
    line.points = line.points.map((p) => ({ ...p, x: at }));
  } else {
    if (line.derive?.kind === 'level') line.derive = { ...line.derive, y: at };
    line.points = line.points.map((p) => ({ ...p, y: at }));
  }
}

export const DEMAND_LIKE: ReadonlySet<CurveRole> = new Set(['demand', 'ad']);
export const SUPPLY_LIKE: ReadonlySet<CurveRole> = new Set(['supply', 'sras', 'lras', 'vertical']);

const SHADE_IDS = new Set<string>(SHADE_PRESETS.map((p) => p.id));

/** A line shift's vector in unit space. */
export function shiftVector(direction: Direction, size: ShiftSize): { x: number; y: number } {
  const s = LINE_STEP[size];
  switch (direction) {
    case 'right':
    case 'out':
      return { x: s, y: 0 };
    case 'left':
    case 'in':
      return { x: -s, y: 0 };
    case 'up':
      return { x: 0, y: VERTICAL_STEP[size] };
    case 'down':
      return { x: 0, y: -VERTICAL_STEP[size] };
  }
}

function baseCurve(spec: SpecCurve): { curve: DiagramCurve; frontier?: Pair } {
  const name = symbol(spec.label);
  switch (spec.role) {
    case 'demand':
    case 'ad':
      return { curve: curve(DEMAND_LINES[spec.slope] ?? DEMAND_LINES.normal, name) };
    case 'supply':
    case 'sras':
      if (fromOrigin(spec)) return { curve: curve(SUPPLY_FROM_ORIGIN[spec.slope] ?? SUPPLY_FROM_ORIGIN.normal, name) };
      return { curve: curve(SUPPLY_LINES[spec.slope] ?? SUPPLY_LINES.normal, name) };
    case 'lras':
    case 'vertical':
      return { curve: derived({ kind: 'vertical', x: VERTICAL_X[spec.place] ?? 0.46, from: 0, to: 0.9 }, [], name) };
    case 'horizontal':
      return { curve: derived({ kind: 'level', y: LEVEL_Y[spec.place] ?? 0.48, from: 0, to: 0.9 }, [], name) };
    case 'frontier': {
      const ab = FRONTIER[spec.place] ?? FRONTIER.mid;
      return { curve: frontierCurve(ab, name), frontier: ab };
    }
    case 'graph':
      return { curve: graphCurve(spec.shape ?? 'none', spec.rise ?? 'rising', name, spec.start, spec.cap) };
  }
}

/**
 * A plain graph's line (k-0545), drawn as the HKDSE papers sketch them: a straight line from
 * the origin, a straight line from a point on the y-axis, a curve bending up (convex) or
 * down (concave), or a horizontal line. 'none' reads as straight from the origin.
 */
export const GRAPH_LINES: Record<Exclude<GraphShape, 'none'>, Record<GraphRise, Pair[]>> = {
  origin: { rising: [[0, 0], [0.85, 0.72]], falling: [[0.04, 0.82], [0.86, 0.04]] },
  linear: { rising: [[0, 0.24], [0.85, 0.74]], falling: [[0, 0.78], [0.85, 0.24]] },
  convex: { rising: [[0, 0], [0.45, 0.16], [0.68, 0.38], [0.86, 0.76]], falling: [[0.08, 0.84], [0.22, 0.4], [0.48, 0.2], [0.86, 0.12]] },
  concave: { rising: [[0, 0], [0.18, 0.38], [0.42, 0.6], [0.86, 0.76]], falling: [[0.02, 0.76], [0.4, 0.68], [0.62, 0.5], [0.8, 0.1]] },
  flat: { rising: [[0, 0.45], [0.86, 0.45]], falling: [[0, 0.45], [0.86, 0.45]] },
  // k-0554: broken lines (always rising, then level): an allowance, a cap, or both.
  zeroThenRising: { rising: [[0, 0], [0.3, 0], [0.86, 0.72]], falling: [[0, 0], [0.3, 0], [0.86, 0.72]] },
  risingThenFlat: { rising: [[0, 0], [0.5, 0.56], [0.86, 0.56]], falling: [[0, 0], [0.5, 0.56], [0.86, 0.56]] },
  linearThenFlat: { rising: [[0, 0.24], [0.55, 0.58], [0.86, 0.58]], falling: [[0, 0.24], [0.55, 0.58], [0.86, 0.58]] },
  zeroRisingFlat: { rising: [[0, 0], [0.26, 0], [0.52, 0.6], [0.86, 0.6]], falling: [[0, 0], [0.26, 0], [0.52, 0.6], [0.86, 0.6]] },
};

/**
 * Where a broken tax line's allowance ends (x) and its cap sits (y), by choice (k-0586): the
 * old and the new schedule of one question differ in these, not in the line's rate. 'mid' is
 * the shape's own corner in `GRAPH_LINES`.
 */
const TAX_START: Record<Place, number> = { low: 0.16, mid: 0.26, high: 0.4 };
const TAX_CAP: Record<Place, number> = { low: 0.44, mid: 0.6, high: 0.76 };

/** A broken tax line with its own allowance and cap; null = the shape's stock line (nothing chosen). */
function brokenLine(shape: GraphShape, start: GraphPoint, cap: GraphPoint): Pair[] | null {
  const chosen = (v: GraphPoint) => v !== 'none' && v !== 'mid';
  if (!chosen(start) && !chosen(cap)) return null;
  const pick = (v: GraphPoint, table: Record<Place, number>) => table[v === 'none' ? 'mid' : v];
  const end = 0.86;
  switch (shape) {
    case 'zeroThenRising': {
      // The rate stays: a later allowance moves the rising part right, parallel.
      const x0 = pick(start, { low: 0.18, mid: 0.3, high: 0.44 });
      const rate = 0.72 / 0.56;
      return [[0, 0], [x0, 0], [end, Math.min(0.86, rate * (end - x0))]];
    }
    case 'risingThenFlat': {
      const y = pick(cap, { low: 0.4, mid: 0.56, high: 0.72 });
      return [[0, 0], [y / 1.12, y], [end, y]];
    }
    case 'linearThenFlat': {
      const y = pick(cap, { low: 0.44, mid: 0.58, high: 0.72 });
      const rate = 0.34 / 0.55;
      return [[0, 0.24], [Math.min(0.8, (y - 0.24) / rate), y], [end, y]];
    }
    case 'zeroRisingFlat': {
      const x0 = pick(start, TAX_START);
      const y = pick(cap, TAX_CAP);
      const rate = 0.6 / 0.26;
      return [[0, 0], [x0, 0], [Math.min(0.8, x0 + y / rate), y], [end, y]];
    }
    default:
      return null;
  }
}

/**
 * Two straight rising graph lines of one shape (two rays from the origin: a regressive and a
 * proportional tax's payments) would lie on one spot; then each takes its slope (k-0670e). One
 * such line alone keeps the stock line, so nothing drawn before changes.
 */
const TILTED: Partial<Record<GraphShape, Record<Slope, Pair[]>>> = {
  origin: { steep: [[0, 0], [0.5, 0.86]], normal: GRAPH_LINES.origin.rising, flat: [[0, 0], [0.86, 0.4]] },
  linear: { steep: [[0, 0.24], [0.42, 0.86]], normal: GRAPH_LINES.linear.rising, flat: [[0, 0.24], [0.86, 0.5]] },
};
const straightShape = (c: SpecCurve): GraphShape | null => {
  const shape = c.shape === 'none' || !c.shape ? 'origin' : c.shape;
  return c.role === 'graph' && (c.rise ?? 'rising') === 'rising' && TILTED[shape] ? shape : null;
};

function graphCurve(shape: GraphShape, rise: GraphRise, name: DiagramCurve['label'], start: GraphPoint = 'none', cap: GraphPoint = 'none'): DiagramCurve {
  const lines = GRAPH_LINES[shape === 'none' ? 'origin' : shape];
  const bent = shape === 'convex' || shape === 'concave';
  return curve(brokenLine(shape, start, cap) ?? lines[rise] ?? lines.rising, name, bent ? { shape: 'curved' } : {});
}

/**
 * A frontier, named just outside its top: at the x-axis an inner frontier's name would sit
 * across the outer one, and up here the gap between two frontiers is widest.
 */
function frontierCurve([a, b]: Pair, name: DiagramCurve['label']): DiagramCurve {
  const t = (75 * Math.PI) / 180;
  return placeLabel(curve(frontier(a, b), name, { shape: 'curved' }), a * Math.cos(t) + 0.08, b * Math.sin(t) + 0.03);
}

/** x on a straight resolved curve at height y; the curve's own x when it is vertical. */
function xAt(c: DiagramCurve, y: number): number | null {
  return curveXAt(c, y);
}

/** What a shift arrow must keep clear of: every other line, and the marked points. */
interface Clearance {
  curves: readonly DiagramCurve[];
  points: readonly DiagramPointMark[];
  /** The source and its copy: the arrow runs between them. */
  keep: readonly string[];
}

/** Distance from point p to segment ab, in unit space. */
function toSegment(p: { x: number; y: number }, a: Pair, b: Pair): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / len));
  return Math.hypot(p.x - (a[0] + t * dx), p.y - (a[1] + t * dy));
}

const ARROW_ROOM = 0.045;
/** Where lettered points sit on a frontier (degrees from the x-axis). */
const MARK_DEG = 55;

/** True when the arrow from–to touches no other line and no marked point. */
function clearOf(from: Pair, to: Pair, room: Clearance | undefined): boolean {
  if (!room) return true;
  const probe = curve([[from[0], from[1]], [to[0], to[1]]]);
  // The arrow, fattened by ARROW_ROOM: two parallel probes either side catch a near miss.
  const offsets = from[1] === to[1] ? [[0, ARROW_ROOM], [0, -ARROW_ROOM]] : [[ARROW_ROOM, 0], [-ARROW_ROOM, 0]];
  for (const c of room.curves) {
    if (room.keep.includes(c.id)) continue;
    if (curveCrossing(probe, c)) return false;
    for (const [ox, oy] of offsets) {
      if (curveCrossing(curve([[from[0] + ox, from[1] + oy], [to[0] + ox, to[1] + oy]]), c)) return false;
    }
  }
  return !room.points.some((p) => toSegment(p.at, from, to) < ARROW_ROOM + 0.01);
}

/** Where a shift arrow fits: a short arrow beside the source, pointing the way of the shift, clear of everything else. */
export function shiftArrowPlace(source: DiagramCurve, by: { x: number; y: number }, room?: Clearance): [Pair, Pair] | null {
  const ys = source.points.map((p) => p.y);
  const xs = source.points.map((p) => p.x);
  const [ylo, yhi] = [Math.min(...ys), Math.max(...ys)];
  const [xlo, xhi] = [Math.min(...xs), Math.max(...xs)];
  const fits: Array<[Pair, Pair]> = [];
  if (Math.abs(by.x) > 1e-6) {
    const sign = Math.sign(by.x);
    const len = Math.abs(by.x);
    for (const f of [0.8, 0.7, 0.6, 0.9, 0.5, 0.4, 0.3, 0.2]) {
      const y = Math.min(0.86, ylo + f * (yhi - ylo));
      const x0 = xAt(source, y);
      if (x0 === null) continue;
      const from: Pair = [x0 + sign * 0.03, y];
      const to: Pair = [x0 + sign * Math.max(len - 0.03, 0.05), y];
      if (to[0] > 0.02 && to[0] < 0.98) fits.push([from, to]);
    }
  } else {
    const sign = Math.sign(by.y);
    const len = Math.abs(by.y);
    for (const f of [0.85, 0.7, 0.5, 0.3, 0.15]) {
      const x = xlo + f * (xhi - xlo);
      const y0 = curveYAt(source, x);
      if (y0 === null) continue;
      const from: Pair = [x, y0 + sign * 0.03];
      const to: Pair = [x, y0 + sign * Math.max(len - 0.03, 0.05)];
      if (to[1] > 0.04 && to[1] < 0.96) fits.push([from, to]);
    }
  }
  return fits.find(([from, to]) => clearOf(from, to, room)) ?? fits[0] ?? null;
}

function frontierShift(ab: Pair, direction: Direction, size: ShiftSize): Pair {
  const s = FRONTIER_STEP[size];
  const grow = (v: number, up: boolean) => Math.max(0.15, Math.min(0.95, v * (up ? 1 + s : 1 - s)));
  const [a, b] = ab;
  switch (direction) {
    case 'out':
      return [grow(a, true), grow(b, true)];
    case 'in':
      return [grow(a, false), grow(b, false)];
    case 'right':
      return [grow(a, true), b];
    case 'left':
      return [grow(a, false), b];
    case 'up':
      return [a, grow(b, true)];
    case 'down':
      return [a, grow(b, false)];
  }
}

/** The point of a frontier at angle `deg` (0 = x-intercept). */
const onFrontier = ([a, b]: Pair, deg: number): Pair => {
  const t = (deg * Math.PI) / 180;
  return [a * Math.cos(t), b * Math.sin(t)];
};

/**
 * Two long names side by side ("SRAS₁ SRAS₀") touch after a sideways shift: the left
 * curve's name moves off its end, up for a name at the top, down for one at the bottom.
 */
function staggerNames(source: DiagramCurve, copy: DiagramCurve, by: { x: number; y: number }): void {
  if (Math.abs(by.x) < 1e-6) return;
  const long = (c: DiagramCurve) => plainOf(c.label).length >= 4;
  if (!long(source) && !long(copy)) return;
  const left = by.x < 0 ? copy : source;
  const pts = left.points;
  if (pts.length < 2) return;
  const end = (left.labelAt ?? 'end') === 'end' ? pts[pts.length - 1] : pts[0];
  const other = (left.labelAt ?? 'end') === 'end' ? pts[0] : pts[pts.length - 1];
  left.labelOffset = { x: -0.02, y: end.y >= other.y ? 0.07 : -0.07 };
}

/**
 * A level held between two crossings needs room: the shifts those crossings use are drawn
 * large, so the four readings of an HKDSE figure (Qs, Qd at the price, the equilibria)
 * stand apart. The returned spec is the one drawn; the model's own is left as it was.
 */
function roomForLevels(spec: DiagramSpec): DiagramSpec {
  const between = spec.levels.filter((l) => l.above.length === 2 && l.below.length === 2);
  if (!between.length) return spec;
  const ids = new Set(between.flatMap((l) => [...l.above, ...l.below]));
  if (!spec.shifts.some((s) => ids.has(s.id) && s.size !== 'large')) return spec;
  return { ...spec, shifts: spec.shifts.map((s) => (ids.has(s.id) ? { ...s, size: 'large' as const } : s)) };
}

/** Most slices a pie of the papers has (shares of GDP, of tax revenue): more do not read. */
export const MAX_PIE_SLICES = 8;

/**
 * A pie chart (k-0586): the categories are the slices' names and the one series their shares;
 * the editor works the percentages out from the values, as the Pie chart template does.
 */
function compilePie(spec: DiagramSpec, issues: DiagramIssue[], curveIds: Map<string, string>, roles: Map<string, CurveRole>, levels: Compiled['levels']): Compiled {
  const error = (code: string, text: string) => issues.push({ level: 'error', code, text });
  const chart = spec.chart;
  const values = chart.series[0]?.values ?? [];
  if (chart.series.length !== 1) error('chart.pieSeries', `A pie chart has exactly one series of shares; this one has ${chart.series.length}.`);
  if (chart.categories.length < 2) error('chart.empty', 'A pie chart needs at least two slices.');
  if (chart.categories.length > MAX_PIE_SLICES) error('chart.categories', `A pie chart holds at most ${MAX_PIE_SLICES} slices.`);
  if (values.length !== chart.categories.length) error('chart.values', `The pie has ${values.length} values for ${chart.categories.length} slices.`);
  if (values.some((v) => !Number.isFinite(v) || v < 0)) error('chart.pieValue', 'A pie slice needs a share of zero or more.');
  if (issues.some((i) => i.level === 'error')) return { diagram: null, issues, curveIds, roles, levels };
  const title = phrase(spec.title);
  const diagram: Diagram = {
    x: {},
    y: {},
    curves: [],
    points: [],
    labels: [],
    arrows: [],
    ...(title ? { title } : {}),
    pie: {
      slices: chart.categories.map((c, i) => ({ id: newId(), label: phrase(c) ?? { en: [{ text: '' }], zh: [{ text: '' }] }, value: values[i] })),
    },
  };
  return { diagram, issues, curveIds, roles, levels };
}

export function compileSpec(given: DiagramSpec): Compiled {
  const spec = roomForLevels(given);
  const issues: DiagramIssue[] = [];
  const curveIds = new Map<string, string>();
  const roles = new Map<string, CurveRole>();
  const levelAt = new Map<string, { vertical: boolean; at: number }>();
  const error = (code: string, text: string) => issues.push({ level: 'error', code, text });
  const look = (code: string, text: string) => issues.push({ level: 'look', code, text });

  if (spec.kind === 'none') return { diagram: null, issues, curveIds, roles, levels: levelAt };
  if (spec.kind === 'scene') return compileScene(spec);
  if (spec.kind === 'flow') return compileFlow(spec);
  if (spec.kind === 'lorenz') return compileLorenz(spec);

  if (spec.kind === 'template') {
    const template = getDiagramTemplate(spec.template);
    if (!template || spec.template === 'blank') {
      error('template.unknown', `"${spec.template}" is not one of the editor's diagram templates.`);
      return { diagram: null, issues, curveIds, roles, levels: levelAt };
    }
    const built = buildFromTemplate(spec.template);
    const title = phrase(spec.title);
    const x = phrase(spec.xAxis);
    const y = phrase(spec.yAxis);
    const diagram: Diagram = {
      ...built,
      ...(title ? { title } : {}),
      x: x && !built.chart ? { ...built.x, title: x } : built.x,
      y: y && !built.chart ? { ...built.y, title: y } : built.y,
    };
    return { diagram, issues, curveIds, roles, levels: levelAt };
  }

  if (spec.kind === 'chart' && spec.chart.type === 'pie') return compilePie(spec, issues, curveIds, roles, levelAt);
  if (spec.kind === 'chart') {
    const chart = spec.chart;
    const categories = chart.categories.map((c) => phrase(c) ?? { en: [{ text: '' }], zh: [{ text: '' }] });
    if (!categories.length) error('chart.empty', 'The chart has no categories.');
    if (categories.length > MAX_CHART_CATEGORIES) error('chart.categories', `A chart holds at most ${MAX_CHART_CATEGORIES} categories.`);
    if (!chart.series.length) error('chart.series', 'The chart has no data series.');
    if (chart.series.length > MAX_CHART_SERIES) error('chart.series', `A chart holds at most ${MAX_CHART_SERIES} series.`);
    const series = chart.series.slice(0, MAX_CHART_SERIES).map((s, i) => {
      if (s.values.length !== categories.length) {
        error('chart.values', `Series ${i + 1} has ${s.values.length} values for ${categories.length} categories.`);
      }
      const values = categories.map((_, k) => (Number.isFinite(s.values[k]) ? s.values[k] : null));
      return { id: newId(), label: phrase(s.label) ?? { en: [{ text: `Series ${i + 1}` }], zh: [{ text: `系列${i + 1}` }] }, values };
    });
    if (series.length > 1 && series.some((s) => !plainOf(s.label).trim())) look('chart.legend', 'A series has no legend label.');
    const yTitle = phrase(chart.yTitle);
    const xTitle = phrase(chart.xTitle);
    const title = phrase(spec.title);
    const diagram: Diagram = {
      x: {},
      y: {},
      curves: [],
      points: [],
      labels: [],
      arrows: [],
      ...(title ? { title } : {}),
      chart: {
        kind: chart.type === 'line' ? 'line' : 'bar',
        categories: categories.slice(0, MAX_CHART_CATEGORIES),
        series,
        ...(yTitle ? { yTitle } : {}),
        ...(xTitle ? { xTitle } : {}),
      },
    };
    return { diagram, issues, curveIds, roles, levels: levelAt };
  }

  // ---- curves ----
  const parts: Array<DiagramCurve | DiagramPointMark> = [];
  const curves: DiagramCurve[] = [];
  const bySpecId = new Map<string, DiagramCurve>();
  const frontiers = new Map<string, Pair>();
  const arrows: DiagramArrow[] = [];
  const spans: DiagramSpan[] = [];
  const points: DiagramPointMark[] = [];

  const add = (id: string, c: DiagramCurve, role: CurveRole) => {
    if (bySpecId.has(id)) {
      error('id.duplicate', `The id "${id}" is used twice.`);
      return;
    }
    bySpecId.set(id, c);
    curveIds.set(id, c.id);
    roles.set(id, role);
    curves.push(c);
    parts.push(c);
  };

  // "Which is the new equilibrium point?" (k-1213): the lines spaced as a lattice round E₀.
  const lattice = latticeOf(spec);
  const bothWays = movesBothWays(spec);
  for (const spec_ of spec.curves) {
    try {
      const built = baseCurve(spec_);
      const line = lattice?.lines.get(spec_.id);
      if (line) built.curve = curve(line, symbol(spec_.label));
      const shape = straightShape(spec_);
      if (shape && spec.curves.some((o) => o !== spec_ && straightShape(o) === shape)) {
        built.curve = curve(TILTED[shape]![spec_.slope] ?? TILTED[shape]!.normal, symbol(spec_.label));
      }
      if (fromOrigin(spec_) && spec_.role !== 'supply' && spec_.role !== 'sras') {
        error('curve.origin', `"${spec_.id}" is a ${spec_.role} curve: only a supply curve is drawn from the origin (through ["origin"]).`);
      }
      if (spec_.through?.length === 2 && !placeThrough(spec_, built.curve)) continue;
      add(spec_.id, built.curve, spec_.role);
      if (built.frontier) frontiers.set(spec_.id, built.frontier);
    } catch {
      error('curve.build', `Curve "${spec_.id}" could not be drawn.`);
    }
  }

  /** An upright or level line through a crossing of two lines drawn before it (k-0586): the LRAS at E₀'s output. */
  function placeThrough(c: SpecCurve, line: DiagramCurve): boolean {
    const upright = c.role === 'lras' || c.role === 'vertical';
    if (!upright && c.role !== 'horizontal') {
      error('curve.through', `"${c.id}" is a ${c.role} curve: only a vertical or horizontal line is placed through a crossing. Move a sloped curve there with a shift whose "through" names the crossing.`);
      return false;
    }
    const [a, b] = [bySpecId.get(c.through![0]), bySpecId.get(c.through![1])];
    const hit = a && b ? curveCrossing(a, b) : null;
    if (!hit) {
      error('curve.through', `"${c.id}" passes through where ${c.through!.join(' and ')} meet, but ${!a || !b ? `${!a ? c.through![0] : c.through![1]} is not a curve listed before it` : 'they do not cross on the diagram'}.`);
      return false;
    }
    setLevel(line, upright, upright ? hit.x : hit.y);
    return true;
  }

  /** Shift arrows are placed last, clear of the price lines and points (k-0534: one sat on P₁). */
  const pendingArrows: Array<{ id: string; source: DiagramCurve; copy: DiagramCurve; by: { x: number; y: number } }> = [];
  for (const s of spec.shifts) compileShift(s);

  function compileShift(s: SpecShift): void {
    const source = bySpecId.get(s.of);
    const role = roles.get(s.of);
    if (!source || !role) {
      error('shift.of', `Shift "${s.id}" is of "${s.of}", which is not a curve drawn before it.`);
      return;
    }
    const name = symbol(s.label);
    const ab = frontiers.get(s.of);
    if (ab) {
      const next = frontierShift(ab, s.direction, s.size);
      const copy = frontierCurve(next, name);
      add(s.id, copy, role);
      frontiers.set(s.id, next);
      // Lettered points sit at 55° (below): an outward arrow then runs low, at 25°, clear of them.
      const marked = spec.marks.some((m) => m.of === s.of);
      const deg = s.direction === 'right' || s.direction === 'left' ? 25 : s.direction === 'up' || s.direction === 'down' ? 65 : marked ? 25 : 45;
      const [fx, fy] = onFrontier(ab, deg);
      const [tx, ty] = onFrontier(next, deg);
      const k = 0.18;
      arrows.push(arrow([fx + (tx - fx) * k, fy + (ty - fy) * k], [tx - (tx - fx) * k, ty - (ty - fy) * k]));
      return;
    }
    const by = s.through?.length === 2 ? throughVector(s, source) : (lattice?.by.get(s.id) ?? shiftVector(s.direction, s.size));
    if (!by) return;
    if (role === 'horizontal' && by.x !== 0) look('shift.flatSideways', `"${s.id}" moves a horizontal line sideways, which changes nothing.`);
    if ((role === 'lras' || role === 'vertical') && by.y !== 0) look('shift.uprightUp', `"${s.id}" moves a vertical line up or down, which changes nothing.`);
    let copy: DiagramCurve;
    try {
      copy = derived({ kind: 'shift', of: source.id, by }, parts, name);
    } catch {
      error('shift.build', `Shift "${s.id}" moves "${s.of}" off the plot.`);
      return;
    }
    add(s.id, copy, role);
    // A lattice's names already stand apart, each at its own line's end.
    if (!lattice) staggerNames(source, copy, by);
    // Copies on both sides show what could happen: an arrow would say that it did (k-1213).
    if (!bothWays.has(s.of)) pendingArrows.push({ id: s.id, source, copy, by });
  }

  /**
   * A shift that must pass through a crossing (k-0586): "SRAS shifts until AD meets LRAS". The
   * distance is the one that puts the copy through the crossing of `through`'s two ids, along
   * the shift's own direction; a crossing the other way (or none) is an error, not a guess.
   */
  function throughVector(s: SpecShift, source: DiagramCurve): { x: number; y: number } | null {
    const [a, b] = [bySpecId.get(s.through![0]), bySpecId.get(s.through![1])];
    if (!a || !b) {
      error('shift.through', `Shift "${s.id}" must pass through where ${s.through!.join(' and ')} meet, but ${!a ? s.through![0] : s.through![1]} is not drawn before it.`);
      return null;
    }
    const hit = curveCrossing(a, b);
    if (!hit) {
      error('shift.through', `Shift "${s.id}" must pass through where ${s.through!.join(' and ')} meet, but they do not cross on the diagram.`);
      return null;
    }
    const sideways = s.direction === 'right' || s.direction === 'left' || s.direction === 'out' || s.direction === 'in';
    const from = sideways ? curveXAt(source, hit.y) : curveYAt(source, hit.x);
    const move = from === null ? null : (sideways ? hit.x : hit.y) - from;
    const want = s.direction === 'right' || s.direction === 'out' || s.direction === 'up' ? 1 : -1;
    if (move === null || Math.abs(move) < 0.02 || Math.sign(move) !== want) {
      error(
        'shift.through',
        move === null
          ? `"${s.of}" does not reach the height of the crossing of ${s.through!.join(' and ')}, so "${s.id}" cannot be moved through it.`
          : Math.abs(move) < 0.02
            ? `"${s.of}" already passes through where ${s.through!.join(' and ')} meet: "${s.id}" would be drawn on top of it.`
            : `Moving "${s.of}" ${s.direction} never reaches where ${s.through!.join(' and ')} meet: that crossing is on the other side.`,
      );
      return null;
    }
    return sideways ? { x: move, y: 0 } : { x: 0, y: move };
  }

  // ---- levels: price lines and quotas, placed against named crossings (k-0534) ----
  const levelKinds = new Map<string, string>();
  const levelOrder: string[] = [];
  const crossingOf = (ids: readonly string[]): { x: number; y: number } | null => {
    const a = bySpecId.get(ids[0] ?? '');
    const b = bySpecId.get(ids[1] ?? '');
    return a && b ? curveCrossing(a, b) : null;
  };
  const firstMarket = (): { x: number; y: number } | null => {
    const demand = spec.curves.find((c) => DEMAND_LIKE.has(c.role));
    const supply = spec.curves.find((c) => SUPPLY_LIKE.has(c.role));
    return demand && supply ? crossingOf([demand.id, supply.id]) : null;
  };
  /** The band a level may sit in, on its own axis (y for a price, x for a quota); null when its bounds contradict. */
  const bandOf = (level: SpecLevel): { lo: number; hi: number; free: boolean } | null => {
    const vertical = level.kind === 'quota';
    const coord = (p: { x: number; y: number }) => (vertical ? p.x : p.y);
    if (level.through?.length === 2) {
      const p = crossingOf(level.through);
      if (!p) {
        error('level.ref', `"${level.id}" passes through ${level.through.join('×')}, but those two do not cross on the diagram.`);
        return { lo: 0.4, hi: 0.4, free: false };
      }
      return { lo: coord(p), hi: coord(p), free: false };
    }
    const named = (ids: string[], side: string) => {
      if (!ids.length) return undefined;
      const p = crossingOf(ids);
      if (!p) error('level.ref', `"${level.id}" is placed ${side} ${ids.join('×')}, but those two do not cross on the diagram.`);
      return p ? coord(p) : null;
    };
    const above = named(level.above, vertical ? 'right of' : 'above');
    const below = named(level.below, vertical ? 'left of' : 'below');
    if (above === null || below === null) return { lo: 0.4, hi: 0.4, free: false };
    const max = 0.86;
    if (above !== undefined && below !== undefined) {
      if (above >= below - 0.02) {
        error(
          'level.band',
          `"${level.id}" cannot be ${vertical ? 'right of' : 'above'} ${level.above.join('×')} and ${vertical ? 'left of' : 'below'} ${level.below.join('×')}: ${level.below.join('×')} is ${vertical ? 'left of' : 'lower than'} ${level.above.join('×')} on this diagram, not ${vertical ? 'right of' : 'higher than'} it.`,
        );
        return null;
      }
      const margin = Math.min(LEVEL_MARGIN, (below - above) / 3);
      return { lo: above + margin, hi: below - margin, free: true };
    }
    if (above !== undefined) return { lo: Math.min(above + LEVEL_MARGIN, max), hi: Math.min(above + LEVEL_REACH, max), free: true };
    if (below !== undefined) return { lo: Math.max(below - LEVEL_REACH, 0.08), hi: Math.max(below - LEVEL_MARGIN, 0.08), free: true };
    const market = firstMarket();
    const at0 = market ? coord(market) : 0.5;
    const y = Math.max(0.1, Math.min(0.88, at0 + (level.side === 'below' ? -0.17 : 0.17)));
    return { lo: y, hi: y, free: false };
  };
  /**
   * A guide is drawn the HKDSE way: no line of its own; the furthest point on it carries
   * the dashed line to the axis and its tick, and the other points on it follow that
   * point's height (drag it and P₁ moves for all). It needs a line after all when a gap
   * or a shade reads it, or when no point sits on it.
   */
  const isGuide = (level: SpecLevel) =>
    level.style === 'guide' &&
    spec.points.some((p) => p.a === level.id || p.b === level.id) &&
    !spec.gaps.some((g) => g.level === level.id) &&
    !((level.kind === 'ceiling' || level.kind === 'floor' || level.kind === 'world' || level.kind === 'fixed') && spec.shades.length);
  const levelLine = (level: SpecLevel, at: number): DiagramCurve => {
    const name = symbol(level.label);
    if (level.kind === 'quota') return derived({ kind: 'vertical', x: at, from: 0, to: 0.9 }, [], name, { labelAt: 'end', weight: 0.8 });
    // Dashed across and named at its end: the controlled rent or world price an answer draws dashed (k-0670e).
    if (level.style === 'dashed') return derived({ kind: 'level', y: at, from: 0, to: 0.9 }, [], name, { labelAt: 'end', weight: 0.8, stroke: 'dashed' });
    return derived({ kind: 'level', y: at, from: 0, to: 0.9 }, [], name, { labelAt: 'start', weight: 0.8 });
  };
  const bands = new Map<string, { lo: number; hi: number; free: boolean }>();
  const guides = new Map<string, SpecLevel>();
  const placeLevel = (level: SpecLevel, at: number) => {
    const vertical = level.kind === 'quota';
    levelAt.set(level.id, { vertical, at });
    const line = bySpecId.get(level.id);
    if (line) setLevel(line, vertical, at);
  };
  for (const level of spec.levels) {
    const band = bandOf(level);
    if (!band) continue;
    bands.set(level.id, band);
    const at = (band.lo + band.hi) / 2;
    levelKinds.set(level.id, level.kind);
    levelOrder.push(level.id);
    levelAt.set(level.id, { vertical: level.kind === 'quota', at });
    roles.set(level.id, level.kind === 'quota' ? 'vertical' : 'horizontal');
    if (isGuide(level)) guides.set(level.id, level);
    else {
      try {
        add(level.id, levelLine(level, at), level.kind === 'quota' ? 'vertical' : 'horizontal');
      } catch {
        error('level.build', `Price line "${level.id}" could not be drawn.`);
      }
    }
    if (!firstMarket() && (level.kind === 'ceiling' || level.kind === 'floor')) {
      error('level.market', `A ${level.kind} needs a demand and a supply curve to sit against.`);
    }
  }

  // ---- points ----
  /** A point's two references → where it is and the anchor that keeps it there; a tick name refers to an earlier point. */
  type Placed = { at: { x: number; y: number }; anchor: DiagramAnchorRef; guide?: string; under?: DiagramPointMark };
  const marksByTick = new Map<string, DiagramPointMark>();
  /** Points by their own name ("a"), for a point above or below one (k-0596) and a band's ends. */
  const marksByName = new Map<string, DiagramPointMark>();
  const placePoint = (p: SpecPoint, scratch: Array<DiagramCurve | DiagramPointMark>): Placed | string => {
    // A guide level holds no line: the point is on the other curve at the guide's height.
    const guideId = guides.has(p.b) ? p.b : guides.has(p.a) ? p.a : '';
    if (guideId) {
      const other = bySpecId.get(guideId === p.b ? p.a : p.b);
      const place = levelAt.get(guideId)!;
      if (!other) return `Point ${pointName(p)} names "${guideId === p.b ? p.a : p.b}", which is not drawn.`;
      if (place.vertical) {
        const y = curveYAt(other, place.at);
        if (y === null) return `"${other === bySpecId.get(p.a) ? p.a : p.b}" does not reach the quota "${guideId}".`;
        return { at: { x: place.at, y }, anchor: { on: other.id, x: { x: place.at, y: 0 } }, guide: guideId };
      }
      const x = curveXAt(other, place.at);
      if (x === null) return `"${guideId === p.b ? p.a : p.b}" does not reach the price line "${guideId}".`;
      return { at: { x, y: place.at }, anchor: { on: other.id, y: place.at }, guide: guideId };
    }
    const a = bySpecId.get(p.a);
    if (!a) return `Point ${pointName(p)} names "${p.a}", which is not drawn.`;
    // On an axis (k-0600): where a meets the quantity axis (y = 0) or the price axis (x = 0).
    const axis = axisRef(p.b);
    if (axis === 'x') {
      const x = curveXAt(a, 0);
      if (x === null || x < 0.01 || x > 1) return `Point ${pointName(p)}: "${p.a}" does not meet the x-axis inside the plot (a supply from the origin shifted right does, at the shift).`;
      return { at: { x, y: 0 }, anchor: { on: a.id, y: 0 } };
    }
    if (axis === 'y') {
      const y = curveYAt(a, 0);
      if (y === null || y < 0.01 || y > 1) return `Point ${pointName(p)}: "${p.a}" does not meet the y-axis inside the plot (a supply from the origin shifted up does, at the shift).`;
      return { at: { x: 0, y }, anchor: { on: a.id, x: { x: 0, y: 0 } } };
    }
    const b = bySpecId.get(p.b);
    if (b) {
      const hit = curveCrossing(a, b);
      if (!hit) return `"${p.a}" and "${p.b}" do not cross inside the plot.`;
      return { at: hit, anchor: cross(a, b) };
    }
    // b names an earlier point (k-0596): on a, directly above or below it (HKDSE 2023 P1 Q21: b on D₂ above a).
    const byName = p.b.trim() && !marksByTick.has(`x:${tickKey(p.b)}`) && !marksByTick.has(`y:${tickKey(p.b)}`) ? marksByName.get(p.b.trim()) : undefined;
    if (byName) {
      const anchor: DiagramAnchorRef = { on: a.id, x: { point: byName.id } };
      const at = resolveAnchor({ x: {}, y: {}, curves: scratch.filter((k): k is DiagramCurve => 'points' in k), points: scratch.filter((k): k is DiagramPointMark => 'at' in k), labels: [], arrows: [] }, anchor);
      if (!at) return `Point ${pointName(p)}: "${p.a}" does not pass above or below point ${p.b}.`;
      return { at, anchor, under: byName };
    }
    const ref = marksByTick.get(`x:${tickKey(p.b)}`) ?? marksByTick.get(`y:${tickKey(p.b)}`);
    if (!ref) return `Point ${pointName(p)} names "${p.b}", which is neither a drawn line nor an earlier point's tick or name.`;
    const byX = marksByTick.get(`x:${tickKey(p.b)}`) === ref;
    const anchor: DiagramAnchorRef = byX ? { on: a.id, x: { point: ref.id } } : { on: a.id, y: { point: ref.id } };
    const at = resolveAnchor({ x: {}, y: {}, curves: scratch.filter((k): k is DiagramCurve => 'points' in k), points: scratch.filter((k): k is DiagramPointMark => 'at' in k), labels: [], arrows: [] }, anchor);
    if (!at) return `Point ${pointName(p)}: "${p.a}" does not reach ${byX ? 'that quantity' : 'that price'}.`;
    return { at, anchor };
  };

  /** How far apart the closest two different ticks on one axis would be, with the levels where they are now: the layout search reads this. */
  const tickSpread = (): number => {
    marksByTick.clear();
    const scratch: Array<DiagramCurve | DiagramPointMark> = [...parts];
    const xs: Array<[number, string]> = [];
    const ys: Array<[number, string]> = [];
    for (const lv of spec.levels) {
      const place = levelAt.get(lv.id);
      if (!place || !lv.label.trim()) continue;
      (place.vertical ? xs : ys).push([place.at, tickKey(lv.label)]);
    }
    for (const p of spec.points) {
      const placed = placePoint(p, scratch);
      if (typeof placed === 'string') continue;
      const mark = point(placed.at.x, placed.at.y, undefined, { anchor: placed.anchor });
      scratch.push(mark);
      if (p.name.trim()) marksByName.set(p.name.trim(), mark);
      if (p.xTick.trim()) {
        xs.push([placed.at.x, tickKey(p.xTick)]);
        marksByTick.set(`x:${tickKey(p.xTick)}`, mark);
      }
      if (p.yTick.trim()) {
        ys.push([placed.at.y, tickKey(p.yTick)]);
        marksByTick.set(`y:${tickKey(p.yTick)}`, mark);
      }
    }
    const gap = (list: Array<[number, string]>) => {
      let min = 1;
      for (let i = 0; i < list.length; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          if (list[i][1] === list[j][1]) continue;
          min = Math.min(min, Math.abs(list[i][0] - list[j][0]));
        }
      }
      return min;
    };
    return Math.min(gap(xs), gap(ys));
  };

  // Each free level slides inside its band to where the ticks are furthest apart (labels never touch).
  for (const level of spec.levels) {
    const band = bands.get(level.id);
    if (!band || !band.free || band.hi - band.lo < 0.01) continue;
    let best = { at: (band.lo + band.hi) / 2, score: -1 };
    for (const f of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
      const at = band.lo + f * (band.hi - band.lo);
      placeLevel(level, at);
      const score = tickSpread();
      if (score > best.score + 0.004) best = { at, score };
    }
    placeLevel(level, best.at);
  }
  marksByTick.clear();
  marksByName.clear();
  const guideIds = new Set<string>();

  const equilibriumMarks: DiagramPointMark[] = [];
  /** A lattice's crossings → the side of each its name goes on. */
  const nameSides = new Map<string, number>();
  const onGuide = new Map<string, DiagramPointMark[]>();
  for (const e of spec.points) {
    const placed = placePoint(e, parts);
    if (typeof placed === 'string') {
      error(bySpecId.get(e.a) && (bySpecId.get(e.b) || guides.has(e.b) || !e.b || axisRef(e.b)) ? 'eq.cross' : 'eq.ref', placed);
      continue;
    }
    // A guide's own tick is printed once, by its furthest point (below).
    const guide = placed.guide ? guides.get(placed.guide) : undefined;
    const sameTick = (tick: string) => guide && tickKey(tick) === tickKey(guide.label);
    const yTick = guide && guide.kind !== 'quota' && sameTick(e.yTick) ? '' : e.yTick;
    const xTick = guide && guide.kind === 'quota' && sameTick(e.xTick) ? '' : e.xTick;
    const byTick = !bySpecId.has(e.b) && !guides.has(e.b);
    const drops: Array<'x' | 'y'> = [];
    // A point read off a tick ("S₀ above Q₁") carries that tick's line on up to it, untagged.
    if (xTick.trim() || (byTick && marksByTick.has(`x:${tickKey(e.b)}`))) drops.push('x');
    if (yTick.trim() || (byTick && marksByTick.has(`y:${tickKey(e.b)}`))) drops.push('y');
    const mark = point(placed.at.x, placed.at.y, symbol(e.name), {
      anchor: placed.anchor,
      dot: e.dot,
      dropTo: drops,
      xTickLabel: symbol(xTick),
      yTickLabel: symbol(yTick),
      labelSide: 'upRight',
    });
    if (e.xTick.trim()) marksByTick.set(`x:${tickKey(e.xTick)}`, mark);
    if (e.yTick.trim()) marksByTick.set(`y:${tickKey(e.yTick)}`, mark);
    if (e.name.trim()) marksByName.set(e.name.trim(), mark);
    // The dashed line from a point to the one it stands above (b–a), unless a drop to the x-axis already runs through both.
    const under = placed.under;
    if (lattice && bySpecId.has(e.b)) nameSides.set(mark.id, lattice.nameAt(e.a, e.b));
    if (under) {
      const upper = under.at.y > placed.at.y ? under : mark;
      if (!upper.dropTo?.includes('x')) {
        try {
          const lo = Math.min(under.at.y, placed.at.y);
          const hi = Math.max(under.at.y, placed.at.y);
          const line = derived({ kind: 'vertical', x: { point: under.id }, from: lo, to: hi }, [...parts, mark], undefined, { stroke: 'dashed', weight: 0.8 });
          guideIds.add(line.id);
          curves.push(line);
        } catch {
          // Not drawable: the point still stands.
        }
      }
    }
    if (guide) onGuide.set(guide.id, [...(onGuide.get(guide.id) ?? []), mark]);
    // Equilibria (two curves, not a level) are what the change arrows run between.
    if (!levelAt.has(e.a) && !levelAt.has(e.b) && bySpecId.has(e.b)) equilibriumMarks.push(mark);
    points.push(mark);
    parts.push(mark);
  }
  if (spec.changeArrows && equilibriumMarks.length >= 2) {
    spans.push(...axisArrows(equilibriumMarks[0], equilibriumMarks[1]));
  }

  // The furthest point on a guide draws "P₁ - - - -" to the axis; the rest follow its height.
  for (const [id, guide] of guides) {
    const marks = onGuide.get(id) ?? [];
    if (!marks.length) continue;
    const vertical = guide.kind === 'quota';
    const head = marks.reduce((far, m) => ((vertical ? m.at.y > far.at.y : m.at.x > far.at.x) ? m : far));
    const axis: 'x' | 'y' = vertical ? 'x' : 'y';
    if (guide.label.trim()) {
      head.dropTo = [...new Set([...(head.dropTo ?? []), axis])];
      if (vertical) head.xTickLabel = symbol(guide.label);
      else head.yTickLabel = symbol(guide.label);
    }
    for (const m of marks) {
      if (m === head || !m.anchor || !('on' in m.anchor)) continue;
      m.anchor = vertical ? { on: m.anchor.on, x: { point: head.id } } : { on: m.anchor.on, y: { point: head.id } };
    }
  }

  // ---- gaps at a price line ----
  const demandOf = () => spec.curves.find((c) => DEMAND_LIKE.has(c.role));
  const supplyOf = () => spec.curves.find((c) => SUPPLY_LIKE.has(c.role));
  for (const gap of spec.gaps) {
    const line = bySpecId.get(gap.level);
    const dSpec = demandOf();
    const sSpec = supplyOf();
    const d = dSpec && bySpecId.get(dSpec.id);
    const s = sSpec && bySpecId.get(sSpec.id);
    if (!line || !d || !s) {
      error('gap.ref', `The gap at "${gap.level}" needs that price line and a demand and a supply curve.`);
      continue;
    }
    if (!curveCrossing(d, line) || !curveCrossing(s, line)) {
      error('gap.cross', `The price line "${gap.level}" does not meet both demand and supply.`);
      continue;
    }
    // A point already marked where the bracket ends (the model's Q₀ at D × P_w) is that end: a
    // second reading there would print Qd over Q₀ (k-0586 live run).
    const marked = (c: DiagramCurve) => {
      const hit = curveCrossing(c, line);
      return hit ? points.find((p) => Math.hypot(p.at.x - hit.x, p.at.y - hit.y) < 0.01 && plainOf(p.xTickLabel).trim()) : undefined;
    };
    const qdMarked = marked(d);
    const qsMarked = marked(s);
    const qd = qdMarked ?? reading(d, line, sub('Q', 'd'));
    const qs = qsMarked ?? reading(s, line, sub('Q', 's'));
    const shortage = qd.at.x > qs.at.x;
    const [from, to] = shortage ? [qs, qd] : [qd, qs];
    for (const [mark, had] of [[qs, qsMarked], [qd, qdMarked]] as const) {
      if (had) continue;
      points.push(mark);
      parts.push(mark);
    }
    spans.push(
      span(at(from), at(to), 'bracket', {
        offset: line.points[0].y < 0.5 ? -0.05 : 0.04,
        label: phrase(gap.label),
      }),
    );
  }

  // ---- brackets between two ticks (k-0586): an output gap, a quota's quantity, a second shortage ----
  /** A tick printed on the figure → its axis and where it is: a point's tick, or a price line or quota drawn with that label. */
  const tickPlace = (raw: string): { axis: 'x' | 'y'; place: DiagramPlace; at: number } | null => {
    const key = tickKey(raw);
    if (!key) return null;
    for (const axis of ['x', 'y'] as const) {
      const mark = points.find((p) => tickKey(plainOf(axis === 'x' ? p.xTickLabel : p.yTickLabel)) === key);
      if (mark) return { axis, place: at(mark), at: mark.at[axis] };
    }
    for (const level of spec.levels) {
      const place = levelAt.get(level.id);
      if (!place || tickKey(level.label) !== key) continue;
      return place.vertical ? { axis: 'x', place: { x: place.at, y: 0 }, at: place.at } : { axis: 'y', place: { x: 0, y: place.at }, at: place.at };
    }
    return null;
  };
  const placedBrackets: Array<{ axis: 'x' | 'y'; lo: number; hi: number }> = [];
  for (const b of spec.brackets ?? []) {
    const from = tickPlace(b.from);
    const to = tickPlace(b.to);
    if (!from || !to) {
      error('bracket.ref', `The bracket from "${b.from}" to "${b.to}" needs both as ticks on the figure (a point's xTick or yTick, or a price line's label); ${!from ? b.from : b.to} is not one.`);
      continue;
    }
    if (from.axis !== to.axis) {
      error('bracket.axis', `The bracket from "${b.from}" to "${b.to}" joins a quantity and a price: both ends must be on one axis.`);
      continue;
    }
    if (Math.abs(from.at - to.at) < 0.03) {
      error('bracket.empty', `"${b.from}" and "${b.to}" sit on one spot: the bracket between them has no length.`);
      continue;
    }
    const [lo, hi] = from.at < to.at ? [from, to] : [to, from];
    // Brackets that share part of one axis stand in rows, the later one further out, so neither label prints over the other.
    const row = placedBrackets.filter((p) => p.axis === from.axis && p.lo < hi.at - 0.005 && lo.at < p.hi - 0.005).length;
    placedBrackets.push({ axis: from.axis, lo: lo.at, hi: hi.at });
    spans.push(span(lo.place, hi.place, 'bracket', { along: from.axis, label: phrase(b.label), ...(row ? { offset: BRACKET_ROW * row } : {}) }));
  }

  // ---- marks against a curve ----
  for (const m of spec.marks) {
    const c = bySpecId.get(m.of);
    if (!c) {
      error('mark.ref', `Point ${m.label} is placed against "${m.of}", which is not drawn.`);
      continue;
    }
    const ab = frontiers.get(m.of);
    let p: Pair;
    if (ab) {
      const [x, y] = onFrontier(ab, MARK_DEG);
      // Outside a frontier that later moves out: halfway to the new one, never on it (k-0534:
      // at ×1.3 a point C sat on PPC₁, and "attainable after the growth?" had no clear answer).
      const grown = spec.shifts
        .filter((sh) => sh.of === m.of && frontiers.has(sh.id))
        .map((sh) => Math.min(frontiers.get(sh.id)![0] / ab[0], frontiers.get(sh.id)![1] / ab[1]))
        .filter((r) => r > 1.05);
      const out = grown.length ? 1 + (Math.min(...grown) - 1) / 2 : 1.3;
      p = m.where === 'on' ? [x, y] : m.where === 'inside' ? [x * 0.62, y * 0.62] : [Math.min(x * out, 0.95), Math.min(y * out, 0.95)];
    } else {
      const mid = c.points[Math.floor((c.points.length - 1) / 2)];
      const end = c.points[c.points.length - 1];
      const on: Pair = [(mid.x + end.x) / 2, (mid.y + end.y) / 2];
      p = m.where === 'on' ? on : m.where === 'inside' ? [on[0] * 0.7, on[1] * 0.7] : [Math.min(on[0] * 1.25, 0.95), Math.min(on[1] * 1.25, 0.95)];
    }
    const mark = point(p[0], p[1], symbol(m.label), { labelSide: 'upRight' });
    points.push(mark);
    parts.push(mark);
  }

  for (const pending of pendingArrows) {
    const place = shiftArrowPlace(pending.source, pending.by, { curves, points, keep: [pending.source.id, pending.copy.id] });
    if (place) {
      try {
        arrows.push(shiftArrow(pending.source, pending.copy, place[0], place[1]));
      } catch {
        look('shift.arrow', `No room for the arrow of "${pending.id}".`);
      }
    } else look('shift.arrow', `No room for the arrow of "${pending.id}".`);
  }

  // ---- planned bands (k-0596): the AI names the lines and the stretch, code finds the outline ----
  const bandPlans: Array<{ band: SpecBand; area: DiagramArea | null }> = [];
  for (const band of spec.bands ?? []) {
    const where = `Band ${bandName(band)}`;
    const edgeOf = (id: string): DiagramAreaEdge | string => {
      if (!id) return { level: 0 };
      const c = bySpecId.get(id);
      if (c) return { curve: c.id };
      const guide = guides.get(id);
      const marks = guide ? onGuide.get(id) ?? [] : [];
      if (guide && marks.length && !levelAt.get(id)?.vertical) return { level: { point: marks[0].id } };
      return `${where} names "${id}", which is not a drawn line (a curve, a shift or a price line).`;
    };
    const top = edgeOf(band.top);
    const bottom = edgeOf(band.bottom);
    const endOf = (ref: string, end: 'from' | 'to'): DiagramAreaX | string => {
      if (!ref) {
        if (end === 'from') return 0;
        if (typeof top !== 'string' && typeof bottom !== 'string' && 'curve' in top && 'curve' in bottom) return { cross: [top.curve, bottom.curve] };
        return `${where}: "to" is "" (where top and bottom meet), but ${band.bottom ? 'one of them is not a curve' : 'its bottom is the x-axis'}. Name the point or tick where it ends.`;
      }
      const mark = marksByName.get(ref) ?? marksByTick.get(`x:${tickKey(ref)}`);
      if (mark) return { point: mark.id };
      const quota = bySpecId.get(ref);
      if (quota && levelAt.get(ref)?.vertical) return levelAt.get(ref)!.at;
      return `${where}: "${end}" is "${ref}", which is neither a point's name nor a quantity tick on the figure.`;
    };
    const from = endOf(band.from, 'from');
    const to = endOf(band.to, 'to');
    const broken = [top, bottom, from, to].find((x): x is string => typeof x === 'string');
    if (broken) {
      error('band.ref', broken);
      bandPlans.push({ band, area: null });
      continue;
    }
    bandPlans.push({ band, area: { id: newId(), band: { edges: [top as DiagramAreaEdge, bottom as DiagramAreaEdge], from: from as DiagramAreaX, to: to as DiagramAreaX } } });
  }

  const title = phrase(spec.title);
  const body = axes(phrase(spec.xAxis) ?? { en: [], zh: [] }, phrase(spec.yAxis) ?? { en: [], zh: [] }, {
    curves,
    points,
    arrows,
    spans,
    ...(title ? { title } : {}),
  });

  // ---- shades ----
  const roleOf = (want: (role: CurveRole) => boolean, shifted = false) =>
    [...spec.curves.map((c) => c.id), ...spec.shifts.map((s) => s.id)].find((id) => {
      const role = roles.get(id);
      const isShift = spec.shifts.some((s) => s.id === id);
      return role && want(role) && isShift === shifted && bySpecId.has(id);
    });
  const presetRoles: PresetRoles = {};
  const demandId = roleOf((r) => DEMAND_LIKE.has(r));
  const supplyId = roleOf((r) => SUPPLY_LIKE.has(r));
  const shiftedId = roleOf((r) => SUPPLY_LIKE.has(r), true);
  if (demandId) presetRoles.demand = bySpecId.get(demandId)!.id;
  if (supplyId) presetRoles.supply = bySpecId.get(supplyId)!.id;
  if (shiftedId) presetRoles.shifted = bySpecId.get(shiftedId)!.id;
  const control = levelOrder.find((id) => (levelKinds.get(id) === 'ceiling' || levelKinds.get(id) === 'floor') && bySpecId.has(id));
  if (control) presetRoles.control = { curve: bySpecId.get(control)!.id };
  const worlds = levelOrder.filter((id) => (levelKinds.get(id) === 'world' || levelKinds.get(id) === 'fixed') && bySpecId.has(id));
  if (worlds[0]) presetRoles.world = { curve: bySpecId.get(worlds[0])!.id };
  if (worlds[1]) presetRoles.raised = { curve: bySpecId.get(worlds[1])!.id };

  let diagram: Diagram;
  try {
    diagram = finish(body, (resolved) => {
      const areas: DiagramArea[] = [];
      for (const s of spec.shades) {
        const label = phrase(s.label);
        const extra: Partial<DiagramArea> = label ? { label } : {};
        if ((REVENUE_SHADES as readonly string[]).includes(s.preset)) {
          if (equilibriumMarks.length < 2) {
            error('shade.revenue', `${s.preset} needs two equilibria.`);
            continue;
          }
          const area = revenueArea(
            s.preset as 'revenueGain' | 'revenueLoss',
            { before: at(equilibriumMarks[0]), after: at(equilibriumMarks[1]) },
            newId(),
          );
          if (area) areas.push({ ...area, ...extra });
          continue;
        }
        if (!SHADE_IDS.has(s.preset)) {
          error('shade.unknown', `"${s.preset}" is not a Shade preset.`);
          continue;
        }
        try {
          areas.push(...shade(resolved, s.preset as ShadePresetId, presetRoles, extra));
        } catch (cause) {
          const why = cause instanceof Error ? cause.message.replace(/^template preset /, '') : 'cannot be drawn';
          error('shade.build', `Shade ${why}.`);
        }
      }
      // Planned bands (k-0596): a lettered one is drawn, hatched, with its letter; a corner-named one only checked.
      let pattern = 0;
      for (const b of bandPlans) {
        if (!b.area || !b.band.label) continue;
        b.area.fill = 'hatch';
        b.area.pattern = BAND_PATTERNS[pattern++ % BAND_PATTERNS.length];
        b.area.label = symbol(b.band.label);
        areas.push(b.area);
      }
      return areas;
    });
  } catch {
    error('diagram.resolve', 'The diagram could not be resolved.');
    return { diagram: null, issues, curveIds, roles, levels: levelAt };
  }
  // Each one-letter point name beside its own dot, clear of every line (k-0596: the scenes' placer, on every figure).
  const nameOf = (p: DiagramPointMark) => plainOf(p.label ?? { en: [], zh: [] }).trim();
  const lettered = new Set(diagram.points.filter((p) => /^[A-Za-z]$/.test(nameOf(p)) && !nameSides.has(p.id)).map((p) => p.id));
  if (lettered.size) diagram = placePointLabels(diagram, lettered);
  // So are E₀, Ea on a figure of curves that shift (k-1213): up and to the right of a crossing is where supply runs.
  const longNames = new Set(diagram.points.filter((p) => nameOf(p) && (nameSides.has(p.id) || (nameOf(p).length > 1 && shiftsOnly(spec)))).map((p) => p.id));
  if (longNames.size) diagram = placePointLabels(diagram, longNames, nameSides);
  diagram = clearBandLetters(diagram, new Set(bandPlans.filter((b) => b.area && b.band.label).map((b) => b.area!.id)));
  const bandOutlines = bandPlans.map((b) => ({ band: b.band, polygon: b.area ? areaPolygon(diagram, { ...b.area, id: 'probe' }) : null }));
  for (const b of bandOutlines) {
    if (bandPlans.find((p) => p.band === b.band)?.area && (!b.polygon || polygonSize(b.polygon) < 1e-4)) {
      error('band.empty', `The band ${bandName(b.band)} (between ${b.band.top} and ${b.band.bottom || 'the x-axis'}${b.band.from || b.band.to ? `, from ${b.band.from || 'the y-axis'} to ${b.band.to || 'where they meet'}` : ''}) has no area on this drawing.`);
    }
  }
  return { diagram, issues, curveIds, roles, levels: levelAt, ...(bandOutlines.length ? { bands: bandOutlines } : {}), ...(guideIds.size ? { guideIds } : {}) };
}

/** Demand and supply curves and their shifts, and nothing else: the figure of an old and a new equilibrium. */
function shiftsOnly(spec: DiagramSpec): boolean {
  return (
    spec.shifts.length > 0 &&
    spec.curves.every((c) => DEMAND_LIKE.has(c.role) || SUPPLY_LIKE.has(c.role)) &&
    ![spec.levels, spec.gaps, spec.brackets ?? [], spec.bands ?? [], spec.shades, spec.marks].some((list) => list.length)
  );
}

type UPt = { x: number; y: number };
const segDistance = (p: UPt, a: UPt, b: UPt) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};
const polyDistance = (p: UPt, line: readonly UPt[], closed = false) => {
  let best = Infinity;
  for (let i = 1; i < line.length; i += 1) best = Math.min(best, segDistance(p, line[i - 1], line[i]));
  if (closed && line.length > 2) best = Math.min(best, segDistance(p, line[line.length - 1], line[0]));
  return best;
};
const insidePoly = (p: UPt, poly: readonly UPt[]) => {
  let inner = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y || 1e-12) + a.x) inner = !inner;
  }
  return inner;
};

/**
 * A band's letter at its centre can sit on a shift arrow drawn through the area (k-0596 live
 * run: A under the tax arrow). Such a letter moves to the spot inside its band furthest from
 * arrows, curves and the band's edges, as a dragged label would.
 */
function clearBandLetters(diagram: Diagram, ids: ReadonlySet<string>): Diagram {
  if (!ids.size || !diagram.arrows.length) return diagram;
  const arrows = diagram.arrows.map((a) => [a.from, a.to]);
  const lines = diagram.curves.map((c) => c.points);
  const areas = (diagram.areas ?? []).map((area) => {
    if (!ids.has(area.id)) return area;
    const poly = areaPolygon(diagram, area);
    if (!poly || poly.length < 3) return area;
    const centre = polygonCentroid(poly);
    const near = (p: UPt) => Math.min(...arrows.map((s) => polyDistance(p, s)));
    if (near(centre) >= 0.045) return area;
    const xs = poly.map((p) => p.x);
    const ys = poly.map((p) => p.y);
    let best: { p: UPt; score: number } | null = null;
    for (let i = 1; i < 24; i += 1) {
      for (let j = 1; j < 24; j += 1) {
        const p = { x: Math.min(...xs) + ((Math.max(...xs) - Math.min(...xs)) * i) / 24, y: Math.min(...ys) + ((Math.max(...ys) - Math.min(...ys)) * j) / 24 };
        if (!insidePoly(p, poly)) continue;
        const score = Math.min(near(p), polyDistance(p, poly, true), ...lines.map((l) => polyDistance(p, l)));
        if (!best || score > best.score) best = { p, score };
      }
    }
    if (!best || best.score <= Math.min(near(centre), polyDistance(centre, poly, true))) return area;
    return { ...area, labelOffset: { x: best.p.x - centre.x, y: best.p.y - centre.y } };
  });
  return { ...diagram, areas };
}

const BAND_PATTERNS = ['diagonal', 'reverse', 'horizontal', 'vertical', 'cross', 'dots'] as const;

export const bandName = (b: SpecBand) => (b.label ? `"${b.label}"` : b.corners ? `"${b.corners}"` : `${b.top}/${b.bottom || 'axis'}`);

function polygonSize(poly: ReadonlyArray<{ x: number; y: number }>): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) a += (poly[j].x + poly[i].x) * (poly[j].y - poly[i].y);
  return Math.abs(a) / 2;
}
