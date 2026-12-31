import type { Pair } from '@/model/diagramTemplateKit';
import { tickKey } from './compile';
import type { CurveRole, Direction, DiagramSpec, ShiftSize, Slope, SpecCurve, SpecShift } from './types';

/**
 * The "which is the new equilibrium point?" figure (k-1213, u-de1b): D₀ with D₁ and D₂ either
 * side of it, S₀ with S₁ and S₂, and the crossings lettered for the options (Ea–Ed, E₁–E₄,
 * A–D). It shows every move there could be, not one that happened, so HKEAA draws it without
 * shift arrows, as short parallel lines evenly spaced round E₀ and clear of both axes. The stock
 * lines with sideways copies ran D₁ and S₁ into the price axis; here the copies slide along
 * the other curve, so every line has the same crossings in its middle.
 */

const DEMANDS: ReadonlySet<CurveRole> = new Set(['demand', 'ad']);
const SUPPLIES: ReadonlySet<CurveRole> = new Set(['supply', 'sras', 'lras', 'vertical']);

/** Which side of its source a copy is on: 1 = right of it, -1 = left of it. Up is right for demand, left for supply. */
function sideOf(direction: Direction, role: CurveRole): 1 | -1 {
  if (direction === 'right' || direction === 'out') return 1;
  if (direction === 'left' || direction === 'in') return -1;
  return (direction === 'up') === DEMANDS.has(role) ? 1 : -1;
}

/** Demand and supply curves with a copy on both sides: figures of what could happen, so no arrow says what did. */
export function movesBothWays(spec: DiagramSpec): Set<string> {
  const out = new Set<string>();
  for (const c of spec.curves) {
    if (!DEMANDS.has(c.role) && !SUPPLIES.has(c.role)) continue;
    const sides = new Set(spec.shifts.filter((s) => s.of === c.id).map((s) => sideOf(s.direction, c.role)));
    if (sides.size === 2) out.add(c.id);
  }
  return out;
}

/** Steepness in unit space, as the papers draw this figure (HKCEE and HKDSE: a little under 45°); flat and steep stay close enough to it that every name has room. */
const STEEPNESS: Record<Slope, number> = { normal: 0.9, steep: 1.5, flat: 0.62 };
/** How far a copy sits from its source against the largest one drawn: equal sizes give an even lattice. */
const REACH: Record<ShiftSize, number> = { small: 0.6, normal: 1, large: 1.5 };
/** What a line runs on past its last crossing, at its start and at its named end (unit space). */
const TAIL = 0.1;
const HEAD = 0.16;
/** A line few others cross still reads as a curve. */
const HALF_LINE = 0.3;
/** A copy slides along the other curve, but never more up than across: "shifted left" stays readable off the vector. */
const SLIDE = 0.9;
/** The middle of the drawing in the plot. */
const CENTRE = { x: 0.47, y: 0.48 };
/** The most of the plot it takes: clear of the axes, the curves' names inside. A wider one (flat curves) is drawn smaller. */
const ROOM = { x: 0.8, y: 0.76 };

export interface Lattice {
  /** Each base curve's two ends. */
  lines: Map<string, Pair[]>;
  /** Each shift's vector. */
  by: Map<string, { x: number; y: number }>;
  /** Where a crossing's name goes, by its two ids "a|b" (either way round): radians from the x-axis. */
  nameAt: (a: string, b: string) => number;
}

interface Copy {
  id: string;
  /** Sideways distance from the base curve, signed; 0 for the base itself. */
  at: number;
}

const plain = (c: SpecCurve) => !c.through?.length;

/** The lattice's geometry, or null when the figure is not one (a price line, an area, an LRAS, a shift of a shift …). */
export function latticeOf(spec: DiagramSpec): Lattice | null {
  if (spec.kind !== 'curves' || spec.curves.length !== 2 || !movesBothWays(spec).size) return null;
  if ([spec.levels, spec.gaps, spec.brackets ?? [], spec.bands ?? [], spec.shades, spec.marks].some((list) => list.length)) return null;
  const demand = spec.curves.find((c) => DEMANDS.has(c.role));
  const supply = spec.curves.find((c) => c.role === 'supply' || c.role === 'sras');
  if (!demand || !supply || !plain(demand) || !plain(supply)) return null;
  const of = (base: SpecCurve) => spec.shifts.filter((s) => s.of === base.id);
  const copies = { d: of(demand), s: of(supply) };
  if (copies.d.length + copies.s.length !== spec.shifts.length || spec.shifts.some((s) => s.through?.length)) return null;
  const once = (list: SpecShift[], role: CurveRole) => new Set(list.map((s) => sideOf(s.direction, role))).size === list.length;
  if (!once(copies.d, demand.role) || !once(copies.s, supply.role)) return null;
  // On a balanced lattice the crossings share heights and quantities: more than one tick on an axis would print over another.
  const both = copies.d.length > 0 && copies.s.length > 0;
  const ticks = (axis: 'xTick' | 'yTick') => new Set(spec.points.map((p) => tickKey(p[axis])).filter(Boolean)).size;
  if (both && (ticks('xTick') > 1 || ticks('yTick') > 1)) return null;

  const d = STEEPNESS[demand.slope] ?? STEEPNESS.normal;
  const s = STEEPNESS[supply.slope] ?? STEEPNESS.normal;
  const sum = d + s;
  // The sideways step: the outer crossings well apart, the top and bottom ones inside the plot.
  const stepBoth = Math.min(0.3, (0.27 * sum) / (2 * d * s));
  const stepAlone = (own: number) => Math.min((0.18 * sum) / own, (0.2 * sum) / (d * s));
  const place = (base: SpecCurve, list: SpecShift[], own: number): Copy[] => {
    const step = both ? stepBoth : stepAlone(own);
    const largest = Math.max(...list.map((x) => REACH[x.size]), 0);
    return [{ id: base.id, at: 0 }, ...list.map((x) => ({ id: x.id, at: (sideOf(x.direction, base.role) * step * REACH[x.size]) / largest }))];
  };
  const ds = place(demand, copies.d, d);
  const ss = place(supply, copies.s, s);

  // A copy moved sideways by `at` is the same line as one slid along the other curve.
  const slide = (own: number, other: number, way: 1 | -1, at: number) => {
    const k = Math.min(other, SLIDE);
    const x = (own * at) / (k + own);
    return { x, y: way * k * x };
  };
  const by = new Map<string, { x: number; y: number }>();
  for (const c of ds) by.set(c.id, slide(d, s, 1, c.at));
  for (const c of ss) by.set(c.id, slide(s, d, -1, c.at));

  // Each base line runs far enough, with E₀ at (0, 0), for every copy of it to hold all its crossings.
  const crossX = (a: number, b: number) => (d * a + s * b) / sum;
  const reach = (mine: Copy[], other: Copy[], slope: number, xOf: (m: number, o: number) => number): [number, number] => {
    const xs = mine.flatMap((m) => other.map((o) => xOf(m.at, o.at) - by.get(m.id)!.x));
    const across = 1 / Math.hypot(1, slope);
    return [Math.min(Math.min(...xs) - TAIL * across, -HALF_LINE * across), Math.max(Math.max(...xs) + HEAD * across, HALF_LINE * across)];
  };
  const dx = reach(ds, ss, d, (a, b) => crossX(a, b));
  const sx = reach(ss, ds, s, (b, a) => crossX(a, b));
  const line = ([lo, hi]: [number, number], slope: number): Pair[] => [[lo, slope * lo], [hi, slope * hi]];
  const dLine = line(dx, -d);
  const sLine = line(sx, s);

  // Centred in the plot as a whole, every line clear of both axes.
  const ends = [...ds.map((c) => ({ c, l: dLine })), ...ss.map((c) => ({ c, l: sLine }))].flatMap(({ c, l }) => l.map(([x, y]) => [x + by.get(c.id)!.x, y + by.get(c.id)!.y]));
  const span = ([0, 1] as const).map((i) => ({ lo: Math.min(...ends.map((e) => e[i])), hi: Math.max(...ends.map((e) => e[i])) }));
  const fit = Math.min(1, ROOM.x / (span[0].hi - span[0].lo), ROOM.y / (span[1].hi - span[1].lo));
  const [ox, oy] = [CENTRE.x - (fit * (span[0].lo + span[0].hi)) / 2, CENTRE.y - (fit * (span[1].lo + span[1].hi)) / 2];
  const moved = (l: Pair[]): Pair[] => l.map(([x, y]) => [fit * x + ox, fit * y + oy]);

  const side = new Map([...ds, ...ss].map((c) => [c.id, Math.sign(c.at)]));
  const demandIds = new Set(ds.map((c) => c.id));
  return {
    lines: new Map([[demand.id, moved(dLine)], [supply.id, moved(sLine)]]),
    by: new Map(spec.shifts.map((x) => [x.id, { x: fit * by.get(x.id)!.x, y: fit * by.get(x.id)!.y }])),
    // An outer crossing is named on the outside of the lattice, as the papers do; any other above it.
    nameAt: (a, b) => {
      const [dem, sup] = demandIds.has(a) ? [a, b] : [b, a];
      const [q, r] = [side.get(dem) ?? 0, side.get(sup) ?? 0];
      if (q > 0 && r > 0) return 0;
      if (q < 0 && r < 0) return Math.PI;
      if (q < 0 && r > 0) return -Math.PI / 2;
      return Math.PI / 2;
    },
  };
}
