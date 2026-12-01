import { tickKey } from '@/diagramGen/compile';
import { sameLine } from '@/diagramGen/coincide';
import { labelsIn } from '@/diagramGen/labels';
import { phrase, plainOf, symbol } from '@/diagramGen/text';
import type {
  Diagram,
  DiagramArea,
  DiagramCurve,
  DiagramLabel,
  DiagramPlace,
  DiagramPoint,
  DiagramPointMark,
  DiagramSpan,
} from '@/model/diagram';
import { curveCrossing, resolveDiagram, resolvePlace, shiftArrowEnds, translateCurvePoints } from '@/model/diagramAnchors';
import { curveSlopeSign, isFlatCurve } from '@/model/diagramAreas';
import { markNewAsAnswers, questionLayer } from '@/model/diagramAnswers';
import {
  guessRoles,
  planPreset,
  presetIsAmbiguous,
  relationRoles,
  shadePreset,
  type PresetRoles,
  type PriceLevel,
} from '@/model/diagramPresets';
import { equilibriumLabelSide, shiftedLabel } from '@/model/diagramShift';
import { newSpan } from '@/model/diagramSpans';
import type { BiText } from '@/model/types';
import { ROLE_KEYS, type NoteValue, type Step, type StepNote, type StepOutcome, type StepStatus } from './types';

/**
 * Steps → elements, with the hand tools' own rules (`diagramShift`, `diagramPresets`,
 * `diagramSpans`, the template kit's price line and reading), never coordinates from the
 * model. Pure: the same diagram, steps and ids give the same result.
 *
 * Two promises, kept here and checked at the end:
 *  - **The student's copy never changes.** Existing elements are never moved, renamed,
 *    re-anchored or removed; only new elements are added, every one flagged `answer: true`.
 *    (The hand tool's Shift re-anchors the old equilibrium; this does not.)
 *  - **Add only what is missing** (pick 2a): a step whose result the diagram already shows
 *    is `already`, drawn nothing.
 */

/** Shift sizes in unit space (the hand tool's drag has no size; these match the templates' D₀→D₁). */
const SHIFT_BY = { small: 0.08, medium: 0.13, large: 0.18 } as const;
/** How far a line sits from the point it is placed beside. */
const LINE_GAP = { small: 0.06, medium: 0.1, large: 0.15 } as const;
/** Two marks closer than this are one spot (as the hand tool's shift uses). */
const SAME_SPOT = 0.02;

const note = (code: StepNote['code'], vars: Record<string, NoteValue> = {}): StepNote => ({ code, vars });

/** A label the model wrote: words in both languages when it gave the 中文, else a symbol (same both sides). */
function labelOf(en: string, zh = ''): BiText | undefined {
  const a = en.trim();
  const b = zh.trim();
  if (!a && !b) return undefined;
  return b ? phrase({ en: a || b, zh: b }) : symbol(a);
}

const keysOf = (text: BiText | undefined): string[] => {
  const out = new Set<string>();
  for (const side of ['en', 'zh'] as const) {
    const raw = plainOf(text, side).trim();
    if (!raw) continue;
    out.add(tickKey(raw));
    for (const key of labelsIn(raw)) out.add(key);
  }
  return [...out];
};

const nameKey = (name: string) => tickKey(name.trim());

/** Everything a step can name on the diagram as it stands. */
class Names {
  constructor(private readonly diagram: Diagram) {}

  curve(name: string): DiagramCurve | undefined {
    const key = nameKey(name);
    if (!key) return undefined;
    const exact = this.diagram.curves.find((c) => [plainOf(c.label, 'en'), plainOf(c.label, 'zh')].some((t) => t.trim() && tickKey(t) === key));
    return exact ?? this.diagram.curves.find((c) => keysOf(c.label).includes(key));
  }

  /** A curve whose whole name is `name` (not one it only mentions: "Pw + t" is not Pw). */
  exactCurve(name: string): DiagramCurve | undefined {
    const key = nameKey(name);
    if (!key) return undefined;
    return this.diagram.curves.find((c) => [plainOf(c.label, 'en'), plainOf(c.label, 'zh')].some((t) => t.trim() && tickKey(t) === key));
  }

  point(name: string): DiagramPointMark | undefined {
    const key = nameKey(name);
    if (!key) return undefined;
    const by = (pick: (p: DiagramPointMark) => BiText | undefined) => this.diagram.points.filter((p) => keysOf(pick(p)).includes(key));
    const named = by((p) => p.label);
    if (named.length) return named[0];
    const ticked = [...by((p) => p.xTickLabel), ...by((p) => p.yTickLabel)];
    return ticked.find((p) => p.dot) ?? ticked[0];
  }

  /** A point's position, or a curve's labelled end, for placing words beside it. */
  spot(name: string): DiagramPoint | undefined {
    const point = this.point(name);
    if (point) return point.at;
    const curve = this.curve(name);
    if (!curve || curve.points.length === 0) return undefined;
    return curve.labelAt === 'start' ? curve.points[0] : curve.points[curve.points.length - 1];
  }

  /** A preset's level role: a flat line by its name, else a point's height. */
  level(name: string): PriceLevel | undefined {
    const curve = this.curve(name);
    if (curve && isFlatCurve(curve)) return { curve: curve.id };
    const point = this.point(name);
    return point ? { level: { point: point.id } } : undefined;
  }
}

export interface ApplyOptions {
  /** New element ids. */
  mint: () => string;
  /** Plot height ÷ width (the renderer's). */
  aspect?: number;
}

export interface Applied {
  diagram: Diagram;
  outcomes: StepOutcome[];
  /** False when the student's copy would change: the proposal must be refused (never expected). */
  studentKept: boolean;
}

/** What the student version prints, with an empty area or span list counted as none. */
export function studentCopy(diagram: Diagram): Diagram {
  const out: Diagram = { ...questionLayer(diagram) };
  if (out.areas?.length === 0) delete out.areas;
  if (out.spans?.length === 0) delete out.spans;
  return out;
}

/** Where `place` is now on `diagram`. */
const at = (diagram: Diagram, place: DiagramPlace, aspect?: number) => resolvePlace(diagram, place, aspect);

/** The shape of an area without its id, label and look: two areas with one outline are one. */
const outline = (area: DiagramArea) => JSON.stringify({ band: area.band ?? null, revenue: area.revenue ?? null, vertices: area.vertices ?? null });

/**
 * Draws `steps` (those whose index is in `enabled`, default all) onto `before`. Returns the
 * new diagram, every step's outcome, and whether the student's copy is unchanged.
 */
export function applySteps(before: Diagram, steps: readonly Step[], options: ApplyOptions, enabled?: ReadonlySet<number>): Applied {
  const { mint, aspect } = options;
  let working: Diagram = resolveDiagram(before, aspect);
  const outcomes: StepOutcome[] = [];

  steps.forEach((step, index) => {
    if (enabled && !enabled.has(index)) return;
    const names = new Names(working);
    const result = drawStep(working, names, step, mint, aspect);
    working = result.diagram === working ? working : resolveDiagram(result.diagram, aspect);
    outcomes.push({ index, step, status: result.status, notes: result.notes, added: result.added });
  });

  // New elements only: existing ones are kept exactly as stored (not re-resolved), so a
  // stale cached geometry in `before` never turns into a change the student would see.
  const added = new Set(outcomes.flatMap((o) => o.added));
  const pick = <T extends { id: string }>(old: readonly T[] | undefined, now: readonly T[] | undefined): T[] => [
    ...(old ?? []),
    ...(now ?? []).filter((e) => added.has(e.id)),
  ];
  let after: Diagram = {
    ...before,
    curves: pick(before.curves, working.curves),
    points: pick(before.points, working.points),
    labels: pick(before.labels, working.labels),
    arrows: pick(before.arrows, working.arrows),
  };
  const areas = pick(before.areas, working.areas);
  if (before.areas || areas.length) after.areas = areas;
  const spans = pick(before.spans, working.spans);
  if (before.spans || spans.length) after.spans = spans;
  if (added.size === 0) after = before;
  else after = markNewAsAnswers(before, after);

  const studentKept = JSON.stringify(studentCopy(after)) === JSON.stringify(studentCopy(before));
  return { diagram: after, outcomes, studentKept };
}

interface StepResult {
  diagram: Diagram;
  status: StepStatus;
  notes: StepNote[];
  added: string[];
}

function drawStep(diagram: Diagram, names: Names, step: Step, mint: () => string, aspect?: number): StepResult {
  const none = (status: StepStatus, ...notes: StepNote[]): StepResult => ({ diagram, status, notes, added: [] });
  const unknown = (name: string) => none('failed', note('unknownName', { name: name || '—' }));

  switch (step.op) {
    case 'shift': {
      const original = names.curve(step.curve);
      if (!original) return unknown(step.curve);
      const wanted = labelOf(step.label);
      if (wanted && names.exactCurve(step.label)) return none('already', note('already', { what: step.label }));
      const by = SHIFT_BY[step.size] ?? SHIFT_BY.medium;
      const delta = { right: { x: by, y: 0 }, left: { x: -by, y: 0 }, up: { x: 0, y: by }, down: { x: 0, y: -by } }[step.dir];
      if (!delta) return none('failed', note('badStep', { op: step.op }));
      const points = translateCurvePoints(original.points, delta);
      if (!points) return none('failed', note('offPlot', { name: step.curve }));
      const taken = new Set(diagram.curves.flatMap((c) => keysOf(c.label)));
      const copy: DiagramCurve = {
        ...original,
        id: mint(),
        points,
        label: wanted ?? shiftedLabel(original.label, taken),
        derive: { kind: 'shift', of: original.id, by: delta },
      };
      delete copy.labelOffset;
      delete copy.answer;
      const twin = diagram.curves.find((c) => sameLine(c, copy));
      if (twin) return none('failed', note('sameLine', { name: plainOf(copy.label) || step.label, other: plainOf(twin.label) || '—' }));
      const added = [copy.id];
      let next: Diagram = { ...diagram, curves: [...diagram.curves, copy] };
      const ends = shiftArrowEnds(original.points, delta);
      if (ends && ends.every((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)) {
        const arrowId = mint();
        next = { ...next, arrows: [...next.arrows, { id: arrowId, from: ends[0], to: ends[1], follows: copy.id }] };
        added.push(arrowId);
      }
      return { diagram: next, status: 'ok', notes: [], added };
    }

    case 'meet': {
      const a = names.curve(step.a);
      if (!a) return unknown(step.a);
      const b = names.curve(step.b);
      if (!b) return unknown(step.b);
      const spot = curveCrossing(a, b, aspect);
      if (!spot) return none('failed', note('noCrossing', { a: step.a, b: step.b }));
      const label = labelOf(step.label);
      const xTick = labelOf(step.xTick);
      const yTick = labelOf(step.yTick);
      const there = diagram.points.find((p) => Math.hypot(p.at.x - spot.x, p.at.y - spot.y) < SAME_SPOT);
      // Only the names the point there lacks (a name another point already prints is shown too).
      const lacks = (want: BiText | undefined, has: BiText | undefined) => want && !keysOf(want).some((k) => keysOf(has).includes(k));
      const want = {
        label: there ? (lacks(label, there.label) ? label : undefined) : label,
        xTick: there ? (lacks(xTick, there.xTickLabel) ? xTick : undefined) : xTick,
        yTick: there ? (lacks(yTick, there.yTickLabel) ? yTick : undefined) : yTick,
      };
      if (there && !want.label && !want.xTick && !want.yTick) return none('already', note('already', { what: step.label || step.xTick || step.yTick || `${step.a} × ${step.b}` }));
      const drops: Array<'x' | 'y'> = [];
      if (want.xTick) drops.push('x');
      if (want.yTick) drops.push('y');
      let mark: DiagramPointMark = {
        id: mint(),
        at: spot,
        anchor: { cross: [a.id, b.id] },
        // A point already there keeps its own dot; a reading (one tick, no name) is drawn without one, as the templates' Qs/Qd.
        dot: !there && (Boolean(want.label) || drops.length === 2),
        ...(drops.length ? { dropTo: drops } : {}),
        ...(want.xTick ? { xTickLabel: want.xTick } : {}),
        ...(want.yTick ? { yTickLabel: want.yTick } : {}),
      };
      if (want.label) mark = { ...mark, label: want.label, labelSide: equilibriumLabelSide(diagram, mark) };
      return { diagram: { ...diagram, points: [...diagram.points, mark] }, status: 'ok', notes: [], added: [mark.id] };
    }

    case 'line': {
      // Beside a point, or beside a straight line of the same direction (Pw + t above Pw).
      const point = names.point(step.of);
      const beside = names.curve(step.of);
      const ref = point ?? (beside && lineSpot(beside, step.kind));
      if (!ref) return unknown(step.of);
      const label = labelOf(step.label);
      if (label && names.exactCurve(step.label)) return none('already', note('already', { what: step.label }));
      const gap = LINE_GAP[step.size] ?? LINE_GAP.medium;
      const level = step.kind === 'level';
      const along = level ? ref.at.y : ref.at.x;
      const shiftBy = step.side === 'above' || step.side === 'right' ? gap : step.side === 'below' || step.side === 'left' ? -gap : 0;
      if (level ? step.side === 'left' || step.side === 'right' : step.side === 'above' || step.side === 'below') {
        return none('failed', note('badStep', { op: step.op }));
      }
      const value = Math.min(0.95, Math.max(0.05, along + shiftBy));
      const place = step.side === 'through' && point ? { point: point.id } : value;
      const line: DiagramCurve = level
        ? { id: mint(), points: [], shape: 'straight', label, labelAt: 'start', weight: 0.8, derive: { kind: 'level', y: place, from: 0, to: 0.9 } }
        : { id: mint(), points: [], shape: 'straight', label, labelAt: 'end', derive: { kind: 'vertical', x: place, from: 0, to: 0.92 } };
      const resolved = resolveDiagram({ ...diagram, curves: [...diagram.curves, line] }, aspect);
      const drawn = resolved.curves.find((c) => c.id === line.id);
      if (!drawn || drawn.points.length < 2) return none('failed', note('offPlot', { name: step.label || step.of }));
      const twin = diagram.curves.find((c) => sameLine(c, drawn));
      if (twin) return none('already', note('already', { what: plainOf(twin.label) || step.label || step.of }));
      return { diagram: resolved, status: 'ok', notes: [], added: [line.id] };
    }

    case 'shade': {
      const preset = shadePreset(step.preset);
      if (!preset) return none('failed', note('badStep', { op: step.op }));
      const given: PresetRoles = {};
      for (const key of ROLE_KEYS) {
        const name = step.roles[key]?.trim();
        if (!name) continue;
        if (key === 'control' || key === 'world' || key === 'raised') {
          const level = names.level(name);
          if (!level) return unknown(name);
          given[key] = level;
        } else {
          const curve = names.curve(name);
          if (!curve) return unknown(name);
          given[key] = curve.id;
        }
      }
      const presetName = preset.name;
      const needed = preset.roles.filter((r) => !r.optional).map((r) => r.role);
      const gaveAll = needed.every((r) => given[r]);
      // The hand tool asks the teacher when the guess could go either way; here the model must have named it.
      if (!gaveAll && presetIsAmbiguous(diagram, preset) && !needed.every((r) => given[r] || relationRoles(diagram)[r])) {
        return none('failed', note('presetAmbiguous', { preset: presetName }));
      }
      const roles = { ...guessRoles(diagram, preset), ...given };
      const plan = planPreset(diagram, preset, roles, mint);
      if ('why' in plan) return none('failed', note('presetBlocked', { preset: presetName }));
      const label = labelOf(step.label, step.labelZh);
      const areas = plan.areas.map((area) => (label ? { ...area, label } : area));
      const known = new Set((diagram.areas ?? []).map(outline));
      if (areas.every((area) => known.has(outline(area)))) return none('already', note('already', { what: presetName, preset: presetName }));
      const fresh = areas.filter((area) => !known.has(outline(area)));
      return { diagram: { ...diagram, areas: [...(diagram.areas ?? []), ...fresh] }, status: 'ok', notes: [], added: fresh.map((a) => a.id) };
    }

    case 'bracket': {
      let a = names.point(step.a);
      if (!a) return unknown(step.a);
      let b = names.point(step.b);
      if (!b) return unknown(step.b);
      if (a.id === b.id) return none('failed', note('noMove', { a: step.a, b: step.b }));
      if (a.at.x > b.at.x) [a, b] = [b, a];
      const exists = (diagram.spans ?? []).some((s) => {
        const ends = [at(diagram, s.from, aspect), at(diagram, s.to, aspect)];
        const near = (p: DiagramPoint | null, q: DiagramPoint) => p !== null && Math.hypot(p.x - q.x, p.y - q.y) < SAME_SPOT;
        return !s.along && ((near(ends[0], a!.at) && near(ends[1], b!.at)) || (near(ends[0], b!.at) && near(ends[1], a!.at)));
      });
      if (exists) return none('already', note('already', { what: step.label || `${step.a}–${step.b}` }));
      // Below a low line, above a high one: clear of the curves crossing it (the templates' ceiling and floor).
      const span: DiagramSpan = { ...newSpan(mint(), { point: a.id }, { point: b.id }, 'bracket'), offset: (a.at.y + b.at.y) / 2 < 0.5 ? -0.05 : 0.04 };
      const label = labelOf(step.label, step.labelZh);
      if (label) span.label = label;
      return { diagram: { ...diagram, spans: [...(diagram.spans ?? []), span] }, status: 'ok', notes: [], added: [span.id] };
    }

    case 'change': {
      const a = names.point(step.a);
      if (!a) return unknown(step.a);
      const b = names.point(step.b);
      if (!b) return unknown(step.b);
      const axes = step.axes.length ? step.axes : (['x', 'y'] as const);
      const spans: DiagramSpan[] = [];
      let already = 0;
      for (const along of axes) {
        if (Math.abs(b.at[along] - a.at[along]) <= 0.04) continue;
        const dup = (diagram.spans ?? []).some((s) => {
          if (s.along !== along) return false;
          const f = at(diagram, s.from, aspect);
          const t = at(diagram, s.to, aspect);
          return f !== null && t !== null && Math.abs(f[along] - a.at[along]) < SAME_SPOT && Math.abs(t[along] - b.at[along]) < SAME_SPOT;
        });
        if (dup) already += 1;
        else spans.push(newSpan(mint(), { point: a.id }, { point: b.id }, 'arrow', along));
      }
      if (!spans.length) return already ? none('already', note('already', { what: `${step.a} → ${step.b}` })) : none('failed', note('noMove', { a: step.a, b: step.b }));
      return { diagram: { ...diagram, spans: [...(diagram.spans ?? []), ...spans] }, status: 'ok', notes: [], added: spans.map((s) => s.id) };
    }

    case 'label': {
      const spot = names.spot(step.of);
      if (!spot) return unknown(step.of);
      const text = labelOf(step.label, step.labelZh);
      if (!text) return none('failed', note('badStep', { op: step.op }));
      if (diagram.labels.some((l) => keysOf(l.text).some((k) => keysOf(text).includes(k)))) return none('already', note('already', { what: step.label }));
      const clamp = (v: number) => Math.min(0.95, Math.max(0.05, v));
      const label: DiagramLabel = { id: mint(), at: { x: clamp(spot.x + 0.05), y: clamp(spot.y + 0.06) }, text, align: 'left' };
      return { diagram: { ...diagram, labels: [...diagram.labels, label] }, status: 'ok', notes: [], added: [label.id] };
    }
  }
}

/** Where a flat (level) or upright (vertical) line stands, to place another beside it. */
function lineSpot(curve: DiagramCurve, kind: 'level' | 'vertical'): { id: string; at: DiagramPoint } | undefined {
  const family = familyOf(curve);
  if (kind === 'level' ? !isFlatCurve(curve) : family !== 'upright') return undefined;
  const mid = curve.points[Math.floor(curve.points.length / 2)];
  return mid ? { id: curve.id, at: mid } : undefined;
}

/** The slope family of a curve, for reading "demand increases" against a step's direction. */
export function familyOf(curve: DiagramCurve): 'falling' | 'rising' | 'upright' | null {
  if (curve.derive?.kind === 'vertical') return 'upright';
  const sign = curveSlopeSign(curve);
  if (sign < 0) return 'falling';
  if (sign > 0) return 'rising';
  const [p, q] = [curve.points[0], curve.points[curve.points.length - 1]];
  return p && q && Math.abs(p.x - q.x) < 0.02 ? 'upright' : null;
}

export { Names };
