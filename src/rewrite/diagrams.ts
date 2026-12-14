import type { Diagram, DiagramCurve, DiagramPoint } from '@/model/diagram';
import { translateCurvePoints, resolveDiagram } from '@/model/diagramAnchors';
import { deleteHandle } from '@/model/diagramDraw';
import { shiftCurve } from '@/model/diagramShift';
import { newId } from '@/model/factories';
import { isRichTextEmpty, rt } from '@/model/text';
import type { Side } from '@/model/textSlots';
import type { BiText, DiagramBlock } from '@/model/types';
import { checkLayout } from '@/diagramGen/layoutCheck';

/**
 * The AI's changes to a figure the editor made or the AI made (k-0887): move, reshape, add or
 * remove a curve, move a point, change an axis scale, a pie slice or a bar's values. A figure's
 * words (curve names, axis titles, points' names…) are ordinary fields (kind `diagram`); only
 * geometry needs these ops. They are written against the diagram model's own verbs
 * (`shiftCurve`, `deleteHandle`, `resolveDiagram`), in order on the figure the earlier ones
 * left, checked before the teacher sees them (`checkDiagramOps`) and written only while the
 * figure is as it was read (`DiagramView.baseline`).
 *
 * The AI names things by short request-local ids ("c1" a curve, "p1" a point, "s1" a pie slice,
 * "r1" a series); `DiagramView.names` maps them to the stored ids. Positions are in the figure's
 * unit space: x from 0 (left) to 1 (right), y from 0 (bottom) to 1 (top).
 */

export type DiagramOpName = 'moveCurve' | 'shiftCurve' | 'setCurve' | 'addCurve' | 'movePoint' | 'remove' | 'axisMax' | 'setSlice' | 'setSeries';

export interface DiagramOp {
  op: DiagramOpName;
  /** The thing acted on: "c1", "p1", "s1", "r1", or "x" / "y" for axisMax. '' for addCurve. */
  id: string;
  /** A move or shift: how far (unit space). movePoint: where to. NaN when unused. */
  x: number;
  y: number;
  /** axisMax and setSlice: the number. NaN when unused. */
  value: number;
  /** setSeries: one per category. */
  values: number[];
  /** setCurve and addCurve: the whole line, left to right. */
  points: DiagramPoint[];
  /** addCurve: its name. */
  label: BiText;
}

export type DiagramKind = 'axes' | 'pie' | 'chart' | 'other';

/** A figure of the question as the AI is told of it. */
export interface DiagramView {
  /** "G1" … */
  key: string;
  blockId: string;
  widthPx: number;
  kind: DiagramKind;
  diagram: Diagram;
  /** Request-local id → stored id ("c1" → the curve's id). */
  names: Record<string, string>;
  /** The figure as stored when read: Accept writes only while it still reads so. */
  baseline: string;
}

/** One figure's proposed change, as the review and Accept hold it. */
export interface DiagramChange {
  key: string;
  blockId: string;
  ops: DiagramOp[];
  baseline: string;
  /** What each op does, one short line each, in both languages. */
  lines: Array<{ en: string; zh: string }>;
  /** Things to look at in the result (names touching, a label far from its curve). Never blocks. */
  looks: string[];
}

export const MAX_DIAGRAM_OPS = 12;
const MAX_CURVE_POINTS = 8;

const inUnit = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1;
const name = (text: BiText | undefined, side: Side = 'en') => (text?.[side] ?? []).map((r) => r.text).join('').trim();
const nameOf = (text: BiText | undefined) => name(text) || name(text, 'zh');

export const diagramBaseline = (block: DiagramBlock): string => JSON.stringify(block.diagram);

function kindOf(d: Diagram): DiagramKind {
  if (d.pie) return 'pie';
  if (d.chart) return 'chart';
  if (d.flow || d.forum || d.stakeholder) return 'other';
  return 'axes';
}

export function diagramViewOf(block: DiagramBlock | undefined, key: string): DiagramView | null {
  if (!block?.diagram) return null;
  const d = block.diagram;
  const names: Record<string, string> = {};
  d.curves?.forEach((c, i) => (names[`c${i + 1}`] = c.id));
  d.points?.forEach((p, i) => (names[`p${i + 1}`] = p.id));
  d.pie?.slices.forEach((s, i) => (names[`s${i + 1}`] = s.id));
  d.chart?.series.forEach((s, i) => (names[`r${i + 1}`] = s.id));
  return { key, blockId: block.id, widthPx: block.widthPx, kind: kindOf(d), diagram: d, names, baseline: diagramBaseline(block) };
}

const round = (n: number) => Math.round(n * 100) / 100;

/** The figure as the AI reads it: its curves and points with their unit-space positions, or its chart's numbers. */
export function diagramPayload(view: DiagramView) {
  const d = view.diagram;
  const idOf = (real: string) => Object.entries(view.names).find(([, v]) => v === real)?.[0];
  const base = { id: view.key, kind: view.kind, ...(nameOf(d.title) ? { title: nameOf(d.title) } : {}) };
  if (view.kind === 'pie') return { ...base, slices: d.pie!.slices.map((s) => ({ id: idOf(s.id), label: nameOf(s.label), value: s.value })) };
  if (view.kind === 'chart') {
    const c = d.chart!;
    return { ...base, chart: c.kind, categories: c.categories.map(nameOf), series: c.series.map((s) => ({ id: idOf(s.id), label: nameOf(s.label), values: s.values })), ...(nameOf(c.yTitle) ? { yTitle: nameOf(c.yTitle) } : {}) };
  }
  if (view.kind === 'other') return base;
  const derived = (c: DiagramCurve): string | undefined => {
    const k = c.derive?.kind;
    if (!k) return undefined;
    const of = c.derive && 'of' in c.derive ? idOf(c.derive.of) : undefined;
    return of ? `${k} of ${of}` : k;
  };
  return {
    ...base,
    axes: { x: { title: nameOf(d.x?.title), ...(d.x?.max ? { max: d.x.max } : {}) }, y: { title: nameOf(d.y?.title), ...(d.y?.max ? { max: d.y.max } : {}) } },
    curves: d.curves.map((c) => ({ id: idOf(c.id), label: nameOf(c.label), points: c.points.map((p) => [round(p.x), round(p.y)]), ...(derived(c) ? { derived: derived(c) } : {}) })),
    points: d.points.map((p) => ({ id: idOf(p.id), label: nameOf(p.label), at: [round(p.at.x), round(p.at.y)], ...(p.anchor ? { followsCurves: true } : {}) })),
  };
}

// ---- reading the reply ----

const str = (x: unknown): string => (typeof x === 'string' ? x : '');
const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? x : Number.NaN);
const OPS: ReadonlySet<string> = new Set<DiagramOpName>(['moveCurve', 'shiftCurve', 'setCurve', 'addCurve', 'movePoint', 'remove', 'axisMax', 'setSlice', 'setSeries']);
const plainCell = (x: unknown): string => str(x).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').trim();

/** The reply's `diagrams` list as ops by figure key. What does not read as an op is dropped here. */
export function parseDiagramOps(x: unknown): Map<string, DiagramOp[]> {
  const out = new Map<string, DiagramOp[]>();
  if (!Array.isArray(x)) return out;
  for (const entry of x) {
    const o = typeof entry === 'object' && entry !== null ? (entry as Record<string, unknown>) : {};
    if (typeof o.id !== 'string' || !Array.isArray(o.ops)) continue;
    const key = o.id.trim().toUpperCase();
    for (const raw of o.ops) {
      const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
      const op = str(r.op);
      if (!OPS.has(op)) continue;
      const label = typeof r.label === 'object' && r.label !== null ? (r.label as Record<string, unknown>) : {};
      const en = plainCell(label.en);
      const zh = plainCell(label.zh);
      out.set(key, [
        ...(out.get(key) ?? []),
        {
          op: op as DiagramOpName,
          id: str(r.id).trim(),
          x: num(r.x),
          y: num(r.y),
          value: num(r.value),
          values: Array.isArray(r.values) ? r.values.map(num) : [],
          points: Array.isArray(r.points)
            ? r.points.map((p) => {
                const q = typeof p === 'object' && p !== null ? (p as Record<string, unknown>) : {};
                return { x: num(q.x), y: num(q.y) };
              })
            : [],
          label: { en: en ? rt(en) : [], zh: zh ? rt(zh) : [] },
        },
      ]);
    }
  }
  return out;
}

// ---- checking ----

const dropOne = (d: Diagram, kind: 'curve' | 'point', id: string): Diagram => deleteHandle(d, kind === 'curve' ? { kind: 'curve', curveId: id } : { kind: 'point', pointId: id });

/**
 * Why these ops cannot be written, or null when they can. Each op is tried on a copy of the
 * figure, in order, so a place or id the earlier ones removed is caught too.
 */
export function checkDiagramOps(view: DiagramView, ops: readonly DiagramOp[], paperSides: readonly Side[]): string | null {
  if (!ops.length) return null;
  // A new curve is named in the languages this figure is written in.
  const named = [...view.diagram.curves.map((c) => c.label), view.diagram.x?.title, view.diagram.y?.title, ...view.diagram.points.map((p) => p.label)];
  const sides = paperSides.filter((side) => named.some((text) => text && !isRichTextEmpty(text[side])));
  const at = view.key;
  if (ops.length > MAX_DIAGRAM_OPS) return `${at}: more than ${MAX_DIAGRAM_OPS} changes`;
  let d = view.diagram;
  const gone = new Set<string>();
  const real = (id: string) => (gone.has(id) ? undefined : view.names[id]);
  for (const op of ops) {
    const here = `${at}: ${op.op} ${op.id}`;
    const axes = view.kind === 'axes';
    switch (op.op) {
      case 'moveCurve':
      case 'shiftCurve': {
        const curve = axes ? d.curves.find((c) => c.id === real(op.id)) : undefined;
        if (!curve) return `${here}: no such curve`;
        if (!Number.isFinite(op.x) || !Number.isFinite(op.y) || Math.abs(op.x) > 1 || Math.abs(op.y) > 1 || (op.x === 0 && op.y === 0)) return `${here}: needs a move of x and y, each within ±1, not both zero`;
        if (op.op === 'moveCurve' && curve.derive && curve.derive.kind !== 'shift') return `${here}: is defined by a relation; reshape its source or use setCurve on a plain curve`;
        const moved = translateCurvePoints(curve.points, { x: op.x, y: op.y });
        if (!moved) return `${here}: the move leaves the curve off the plot`;
        if (op.op === 'moveCurve') {
          d = { ...d, curves: d.curves.map((c) => (c.id === curve.id ? movedCurve(c, op.x, op.y) : c)) };
        } else {
          const shifted = shiftCurve(d, curve.id, { x: op.x, y: op.y }, newId);
          if (!shifted) return `${here}: cannot be shifted`;
          d = withName(shifted.diagram, shifted.curveId, op.label);
        }
        break;
      }
      case 'setCurve': {
        const curve = axes ? d.curves.find((c) => c.id === real(op.id)) : undefined;
        if (!curve) return `${here}: no such curve`;
        if (curve.derive) return `${here}: is defined by a relation and cannot be redrawn`;
        const bad = pointsError(op.points);
        if (bad) return `${here}: ${bad}`;
        d = { ...d, curves: d.curves.map((c) => (c.id === curve.id ? { ...c, points: op.points.map((p) => ({ x: p.x, y: p.y })) } : c)) };
        break;
      }
      case 'addCurve': {
        if (!axes) return `${at}: addCurve needs a figure with axes`;
        const bad = pointsError(op.points);
        if (bad) return `${at}: addCurve: ${bad}`;
        for (const side of sides) if (isRichTextEmpty(op.label[side])) return `${at}: addCurve needs a name in the ${side === 'en' ? 'English' : '中文'} side`;
        d = { ...d, curves: [...d.curves, { id: newId(), points: op.points.map((p) => ({ x: p.x, y: p.y })), shape: 'straight', label: op.label }] };
        break;
      }
      case 'movePoint': {
        const mark = axes ? d.points.find((p) => p.id === real(op.id)) : undefined;
        if (!mark) return `${here}: no such point`;
        if (mark.anchor) return `${here}: follows its curves; move or reshape a curve instead`;
        if (!inUnit(op.x) || !inUnit(op.y)) return `${here}: x and y must be between 0 and 1`;
        d = { ...d, points: d.points.map((p) => (p.id === mark.id ? { ...p, at: { x: op.x, y: op.y } } : p)) };
        break;
      }
      case 'remove': {
        const curve = axes ? d.curves.find((c) => c.id === real(op.id)) : undefined;
        const mark = axes ? d.points.find((p) => p.id === real(op.id)) : undefined;
        if (!curve && !mark) return `${here}: no such curve or point`;
        d = dropOne(d, curve ? 'curve' : 'point', (curve ?? mark)!.id);
        gone.add(op.id);
        break;
      }
      case 'axisMax': {
        if (!axes || (op.id !== 'x' && op.id !== 'y')) return `${here}: names x or y`;
        if (!Number.isFinite(op.value) || op.value <= 0) return `${here}: needs a number above 0`;
        d = { ...d, [op.id]: { ...d[op.id], max: op.value } };
        break;
      }
      case 'setSlice': {
        const slice = view.kind === 'pie' ? d.pie!.slices.find((s) => s.id === real(op.id)) : undefined;
        if (!slice) return `${here}: no such slice`;
        if (!Number.isFinite(op.value) || op.value < 0) return `${here}: needs a number, 0 or more`;
        const slices = d.pie!.slices.map((s) => (s.id === slice.id ? { ...s, value: op.value } : s));
        if (!slices.some((s) => s.value > 0)) return `${here}: leaves the pie with nothing in it`;
        d = { ...d, pie: { ...d.pie!, slices } };
        break;
      }
      case 'setSeries': {
        const series = view.kind === 'chart' ? d.chart!.series.find((s) => s.id === real(op.id)) : undefined;
        if (!series) return `${here}: no such series`;
        if (op.values.length !== d.chart!.categories.length || op.values.some((v) => !Number.isFinite(v))) return `${here}: needs one number for each of the ${d.chart!.categories.length} categories`;
        d = { ...d, chart: { ...d.chart!, series: d.chart!.series.map((s) => (s.id === series.id ? { ...s, values: [...op.values] } : s)) } };
        break;
      }
    }
  }
  return null;
}

/** The new curve of a shift takes the name the op gives it, when it gives one; else the editor's own (D → D₁). */
function withName(d: Diagram, curveId: string, label: BiText): Diagram {
  if (isRichTextEmpty(label.en) && isRichTextEmpty(label.zh)) return d;
  return { ...d, curves: d.curves.map((c) => (c.id === curveId ? { ...c, label: { en: label.en, zh: label.zh } } : c)) };
}

function pointsError(points: readonly DiagramPoint[]): string | null {
  if (points.length < 2 || points.length > MAX_CURVE_POINTS) return `needs 2 to ${MAX_CURVE_POINTS} points`;
  if (points.some((p) => !inUnit(p.x) || !inUnit(p.y))) return 'every point needs x and y between 0 and 1';
  if (points.every((p) => p.x === points[0].x && p.y === points[0].y)) return 'the points are all the same';
  return null;
}

/** The curve moved, trimmed to the plot as `shiftCurve` trims (the slope survives a move past an edge). */
function movedCurve(curve: DiagramCurve, dx: number, dy: number): DiagramCurve {
  const points = translateCurvePoints(curve.points, { x: dx, y: dy }) ?? curve.points;
  // A shifted copy keeps following its source: the move resizes the shift (as dragging it does).
  return curve.derive?.kind === 'shift' ? { ...curve, points, derive: { ...curve.derive, by: { x: curve.derive.by.x + dx, y: curve.derive.by.y + dy } } } : { ...curve, points };
}

// ---- writing ----

/** The figure with the ops done, in order, its anchored points and shifted copies resolved. Call only after `checkDiagramOps`. */
export function applyDiagramOps(view: DiagramView, diagram: Diagram, ops: readonly DiagramOp[]): Diagram {
  // The ids in `ops` are the request's; the figure may be a later one with the same stored ids (a stale guard sits above).
  let d = diagram;
  const real = (id: string) => view.names[id];
  for (const op of ops) {
    switch (op.op) {
      case 'moveCurve':
        d = { ...d, curves: d.curves.map((c) => (c.id === real(op.id) ? movedCurve(c, op.x, op.y) : c)) };
        break;
      case 'shiftCurve': {
        const shifted = shiftCurve(d, real(op.id), { x: op.x, y: op.y }, newId);
        if (shifted) d = withName(shifted.diagram, shifted.curveId, op.label);
        break;
      }
      case 'setCurve':
        d = { ...d, curves: d.curves.map((c) => (c.id === real(op.id) ? { ...c, points: op.points.map((p) => ({ x: p.x, y: p.y })) } : c)) };
        break;
      case 'addCurve':
        d = { ...d, curves: [...d.curves, { id: newId(), points: op.points.map((p) => ({ x: p.x, y: p.y })), shape: 'straight', label: op.label }] };
        break;
      case 'movePoint':
        d = { ...d, points: d.points.map((p) => (p.id === real(op.id) ? { ...p, at: { x: op.x, y: op.y } } : p)) };
        break;
      case 'remove': {
        const id = real(op.id);
        d = dropOne(d, d.curves.some((c) => c.id === id) ? 'curve' : 'point', id);
        break;
      }
      case 'axisMax':
        d = { ...d, [op.id]: { ...d[op.id as 'x' | 'y'], max: op.value } };
        break;
      case 'setSlice':
        d = { ...d, pie: { ...d.pie!, slices: d.pie!.slices.map((s) => (s.id === real(op.id) ? { ...s, value: op.value } : s)) } };
        break;
      case 'setSeries':
        d = { ...d, chart: { ...d.chart!, series: d.chart!.series.map((s) => (s.id === real(op.id) ? { ...s, values: [...op.values] } : s)) } };
        break;
    }
  }
  return resolveDiagram(d);
}

const DIRECTION = {
  right: { en: 'right', zh: '向右' },
  left: { en: 'left', zh: '向左' },
  up: { en: 'up', zh: '向上' },
  down: { en: 'down', zh: '向下' },
};
const pct = (n: number) => `${Math.round(Math.abs(n) * 100)}%`;

/** One op as the review says it, in both languages. */
export function describeOp(view: DiagramView, op: DiagramOp): { en: string; zh: string } {
  const d = view.diagram;
  const real = view.names[op.id];
  const curve = d.curves?.find((c) => c.id === real);
  const mark = d.points?.find((p) => p.id === real);
  const named = (text: BiText | undefined, fallback: string) => ({ en: nameOf(text) || fallback, zh: name(text, 'zh') || nameOf(text) || fallback });
  const c = named(curve?.label, 'a curve');
  const p = named(mark?.label, 'a point');
  const dirs = (x: number, y: number) => {
    const parts: Array<{ en: string; zh: string }> = [];
    if (x) parts.push({ en: `${DIRECTION[x > 0 ? 'right' : 'left'].en} ${pct(x)}`, zh: `${DIRECTION[x > 0 ? 'right' : 'left'].zh} ${pct(x)}` });
    if (y) parts.push({ en: `${DIRECTION[y > 0 ? 'up' : 'down'].en} ${pct(y)}`, zh: `${DIRECTION[y > 0 ? 'up' : 'down'].zh} ${pct(y)}` });
    return { en: parts.map((x2) => x2.en).join(', '), zh: parts.map((x2) => x2.zh).join('、') };
  };
  switch (op.op) {
    case 'moveCurve': {
      const w = dirs(op.x, op.y);
      return { en: `Move ${c.en} ${w.en}`, zh: `將 ${c.zh} ${w.zh}移動` };
    }
    case 'shiftCurve': {
      const w = dirs(op.x, op.y);
      return { en: `Shift ${c.en} ${w.en}, as a new curve beside it`, zh: `將 ${c.zh} ${w.zh}平移，成為旁邊的新曲線` };
    }
    case 'setCurve':
      return { en: `Redraw ${c.en} through ${op.points.length} points`, zh: `重繪 ${c.zh}（${op.points.length} 點）` };
    case 'addCurve': {
      const n = named(op.label, 'a curve');
      return { en: `Add the curve ${n.en}`, zh: `加入曲線 ${n.zh}` };
    }
    case 'movePoint':
      return { en: `Move point ${p.en}`, zh: `移動點 ${p.zh}` };
    case 'remove': {
      const n = curve ? c : p;
      return { en: `Remove ${curve ? 'curve' : 'point'} ${n.en}`, zh: `刪除${curve ? '曲線' : '點'} ${n.zh}` };
    }
    case 'axisMax':
      return { en: `Set the ${op.id}-axis scale to ${op.value}`, zh: `將 ${op.id} 軸刻度設為 ${op.value}` };
    case 'setSlice': {
      const s = d.pie?.slices.find((x) => x.id === real);
      const n = named(s?.label, 'a slice');
      return { en: `Set slice ${n.en} to ${op.value}`, zh: `將扇形 ${n.zh} 設為 ${op.value}` };
    }
    case 'setSeries': {
      const s = d.chart?.series.find((x) => x.id === real);
      const n = named(s?.label, 'a series');
      return { en: `Set ${n.en}: ${op.values.join(', ')}`, zh: `將 ${n.zh} 設為：${op.values.join('、')}` };
    }
  }
}

/** Things worth a look in the result: curve names that now print into each other. Only for figures with axes. */
export function looksOf(view: DiagramView, diagram: Diagram, sides: readonly Side[]): string[] {
  if (view.kind !== 'axes') return [];
  const before = new Set(checkLayout(view.diagram, view.widthPx, sides).map((i) => i.text));
  return checkLayout(diagram, view.widthPx, sides).map((i) => i.text).filter((t) => !before.has(t));
}

export function diagramChangeOf(view: DiagramView, ops: readonly DiagramOp[], sides: readonly Side[]): DiagramChange {
  return { key: view.key, blockId: view.blockId, ops: [...ops], baseline: view.baseline, lines: ops.map((op) => describeOp(view, op)), looks: looksOf(view, applyDiagramOps(view, view.diagram, ops), sides) };
}
