import { describe, expect, it } from 'vitest';
import type { Diagram } from '@/model/diagram';
import { diagramLabelBoxes, diagramPlot, diagramSize } from '@/render/diagram';
import { compileSpec } from './compile';
import { checkLabels, namesPoint, questionLabels } from './labels';
import { evaluateReply, evaluateSpec, generateDiagram } from './run';
import fixture from './k1213Fixture.json';
import type { DiagramGenDeps, DiagramGenInput, DiagramSpec, ShiftSize, Slope, SpecPoint } from './types';
import { figureWords } from './words';
import { plainOf } from './text';

/**
 * "Which is the new equilibrium point?" (k-1213, u-de1b). `k1213Fixture.json` is the draft the
 * user reported: its spec, options and explanation as the AI wrote them, its stem in our words.
 */
const SPEC = fixture.spec as unknown as DiagramSpec;
const MCQ = fixture.mcq;
const KEY = fixture.explanation;
type Lang = 'en' | 'zh' | 'bilingual';

const inputOf = (options = MCQ.options, key = KEY, sides: Array<'en' | 'zh'> = ['en']) => ({ sides, key, mcq: { ...MCQ, options } });
const nameOf = (p: Diagram['points'][number]) => plainOf(p.label ?? { en: [], zh: [] });
const namesOn = (d: Diagram) => d.points.map(nameOf).filter(Boolean).sort();
const renamed = (names: Record<string, string>): DiagramSpec => ({ ...SPEC, points: SPEC.points.map((p) => ({ ...p, name: names[p.name] ?? p.name })) });
const sloped = (demand: Slope, supply: Slope, size: ShiftSize = 'normal'): DiagramSpec => ({
  ...SPEC,
  curves: SPEC.curves.map((c) => ({ ...c, slope: c.role === 'demand' ? demand : supply })),
  shifts: SPEC.shifts.map((s) => ({ ...s, size: s.of === 'D0' ? size : 'normal' })),
});
const pt = (a: string, b: string, name: string): SpecPoint => ({ a, b, name, xTick: '', yTick: '', dot: false });
const oneCurve = (of: 'D0' | 'S0'): DiagramSpec => ({
  ...SPEC,
  shifts: SPEC.shifts.filter((s) => s.of === of),
  points: of === 'D0' ? [pt('D0', 'S0', 'E_0'), pt('D1', 'S0', 'E_1'), pt('D2', 'S0', 'E_2')] : [pt('D0', 'S0', 'E_0'), pt('D0', 'S1', 'E_1'), pt('D0', 'S2', 'E_2')],
});

/** The least room (px) between any point's name, in the renderer's own box, and any line, axis or other label. */
function leastRoom(diagram: Diagram, language: Lang = 'en'): number {
  const options = { ...diagramSize(diagram, 400, language), language };
  const proj = diagramPlot(diagram, options);
  const boxes = diagramLabelBoxes(diagram, options);
  const lines = diagram.curves.map((c) => c.points.map((p) => ({ x: proj.px(p.x), y: proj.py(p.y) })));
  lines.push([{ x: proj.plot.left, y: proj.plot.top }, { x: proj.plot.left, y: proj.plot.bottom }, { x: proj.plot.right, y: proj.plot.bottom }]);
  let least = Infinity;
  for (const { kind, box } of boxes.filter((b) => b.kind === 'point')) {
    const off = (x: number, y: number) => Math.hypot(Math.max(box.x0 - x, 0, x - box.x1), Math.max(box.y0 - y, 0, y - box.y1));
    for (const l of lines) for (let i = 1; i < l.length; i += 1) for (let k = 0; k <= 400; k += 1) least = Math.min(least, off(l[i - 1].x + ((l[i].x - l[i - 1].x) * k) / 400, l[i - 1].y + ((l[i].y - l[i - 1].y) * k) / 400));
    for (const other of boxes) {
      if (other.box === box) continue;
      least = Math.min(least, Math.hypot(Math.max(other.box.x0 - box.x1, 0, box.x0 - other.box.x1), Math.max(other.box.y0 - box.y1, 0, box.y0 - other.box.y1)));
    }
    expect(kind).toBe('point');
  }
  return least;
}

describe('every point an option names is printed (the draft printed E0 alone)', () => {
  it('the reported draft: E0 and Ea to Ed at their crossings, and in the figure the solver reads', () => {
    const out = evaluateSpec(SPEC, inputOf());
    expect(out.issues).toEqual([]);
    expect(namesOn(out.compiled.diagram!)).toEqual(['E0', 'Ea', 'Eb', 'Ec', 'Ed']);
    const words = figureWords(SPEC, out.compiled.diagram!);
    expect(words).toContain('Lettered points: E0 (where D0 meets S0), Ea (where D2 meets S2), Eb (where D1 meets S2), Ec (where D1 meets S1), Ed (where D2 meets S1).');
  });

  it.each([
    ['E_a', ['E_a', 'E_b', 'E_c', 'E_d']],
    ['E_{a}', ['E_{a}', 'E_{b}', 'E_{c}', 'E_{d}']],
    ['in words', ['Point Ea', 'The new equilibrium is at Eb.', 'point E_c', 'from E0 to Ed']],
    ['Chinese', ['Ea 點', '點 Eb', '均衡點Ec', '由 E₀ 移至 Ed']],
  ])('options written %s', (_, options) => {
    const out = evaluateSpec(SPEC, inputOf(options, ''));
    expect(out.issues).toEqual([]);
    expect(namesOn(out.compiled.diagram!)).toEqual(['E0', 'Ea', 'Eb', 'Ec', 'Ed']);
  });

  it('E1 to E4, and bare A to D with E in the stem', () => {
    const numbered = evaluateSpec(renamed({ E_a: 'E_1', E_b: 'E_2', E_c: 'E_3', E_d: 'E_4' }), inputOf(['E1', 'E2', 'E3', 'E₄'], ''));
    expect(numbered.issues).toEqual([]);
    expect(namesOn(numbered.compiled.diagram!)).toEqual(['E0', 'E1', 'E2', 'E3', 'E4']);
    const spec = renamed({ E_0: 'E', E_a: 'A', E_b: 'B', E_c: 'C', E_d: 'D' });
    for (const stem of ['The market is at E at first. Where is the new equilibrium?', '市場最初在 E。新的均衡點在哪裡？']) {
      const lettered = evaluateSpec(spec, { ...inputOf([], ''), mcq: { ...MCQ, stem, options: ['A', 'B', 'C', 'D'] } });
      expect(lettered.issues).toEqual([]);
      expect(namesOn(lettered.compiled.diagram!)).toEqual(['A', 'B', 'C', 'D', 'E']);
    }
  });

  it('W to Z, each alone or as "point W"', () => {
    const spec = renamed({ E_0: 'E', E_a: 'W', E_b: 'X', E_c: 'Y', E_d: 'Z' });
    for (const options of [['W', 'X', 'Y', 'Z'], ['Point W', 'Point X', 'Point Y', 'Point Z'], ['W 點', 'X 點', 'Y 點', 'Z 點']]) {
      const input = { ...inputOf([], ''), mcq: { ...MCQ, stem: 'Point E is the original equilibrium.', options } };
      const out = evaluateSpec(spec, input);
      expect(out.issues).toEqual([]);
      expect(namesOn(out.compiled.diagram!)).toEqual(['E', 'W', 'X', 'Y', 'Z']);
      expect(evaluateSpec({ ...spec, points: spec.points.slice(0, 4) }, input).issues).toMatchObject([{ code: 'label.missing' }]);
    }
  });

  it('a name the question never uses stays hidden (k-0596)', () => {
    const extra = { ...SPEC, points: [...SPEC.points, pt('D0', 'S1', 'E_f')] };
    expect(namesOn(evaluateSpec(extra, inputOf()).compiled.diagram!)).not.toContain('Ef');
  });

  it('a person called Ed in the words is not a point', () => {
    const words = { stem: 'Ed sells phones.', statements: [], options: ['Ed gains.', 'Eva gains.', 'No', 'It falls.'] };
    expect(questionLabels(words)).toEqual([]);
    expect(namesPoint('The bands at E1 and Eat', 'E_a')).toBe(false);
  });
});

describe('an option naming a point the figure lacks', () => {
  const missing = { ...SPEC, points: SPEC.points.filter((p) => p.name !== 'E_d') };
  it('is an error that names it', () => {
    expect(evaluateSpec(missing, inputOf()).issues).toMatchObject([{ level: 'error', code: 'label.missing', text: expect.stringMatching(/names E_d,/) }]);
    expect(checkLabels({ ...MCQ, options: ['Ea', 'Eb', 'Ec', 'Ed'] }, compileSpec({ ...SPEC, points: [] }).diagram!)[0].text).toMatch(/E_a, E_b, E_c, E_d/);
  });

  const input: DiagramGenInput = { question: MCQ.stem, key: KEY, sides: ['en'], mcq: MCQ } as DiagramGenInput;
  const client = (replies: DiagramSpec[]) => {
    let calls = 0;
    const deps = { client: { complete: async () => ({ text: JSON.stringify(replies[Math.min(calls++, replies.length - 1)]), finish: 'stop', model: 'm' }) }, preset: { id: 'gemini', dialect: {} } } as unknown as DiagramGenDeps;
    return { deps, calls: () => calls };
  };
  it('is drawn again, and fails when the second drawing lacks it too', async () => {
    const fixed = client([missing, SPEC]);
    expect(await generateDiagram(input, fixed.deps, new AbortController().signal)).toMatchObject({ ok: true, status: 'ok', attempt: 2 });
    expect(fixed.calls()).toBe(2);
    expect(await generateDiagram(input, client([missing]).deps, new AbortController().signal)).toMatchObject({ ok: true, status: 'failed', block: null });
  });
});

describe('the lattice', () => {
  const slopes: Slope[] = ['normal', 'steep', 'flat'];
  const cases: Array<[string, DiagramSpec]> = [
    ...slopes.flatMap((d) => slopes.map((s): [string, DiagramSpec] => [`demand ${d}, supply ${s}`, sloped(d, s)])),
    ['only demand moves', oneCurve('D0')],
    ['only supply moves', oneCurve('S0')],
    ['demand moves less', sloped('normal', 'normal', 'small')],
  ];
  it.each(cases)('%s: no arrows, clear of the axes, every crossing on its lines, every name clear', (_, spec) => {
    const { diagram, issues, curveIds } = compileSpec(spec);
    expect(issues).toEqual([]);
    expect(diagram!.arrows).toEqual([]);
    for (const p of diagram!.curves.flatMap((c) => c.points)) {
      expect(p.x).toBeGreaterThan(0.05);
      expect(p.y).toBeGreaterThan(0.05);
      expect(Math.max(p.x, p.y)).toBeLessThan(0.95);
    }
    for (const c of diagram!.curves) {
      const xs = c.points.map((p) => p.x);
      const ids = [...curveIds].find(([, id]) => id === c.id)![0];
      for (const p of diagram!.points.filter((_p, i) => [spec.points[i].a, spec.points[i].b].includes(ids))) {
        expect(p.at.x).toBeGreaterThan(Math.min(...xs) + 0.02);
        expect(p.at.x).toBeLessThan(Math.max(...xs) - 0.02);
      }
    }
    for (const language of ['en', 'zh', 'bilingual'] as const) expect(leastRoom(diagram!, language)).toBeGreaterThanOrEqual(2);
  });

  it('is even, and names the outer points outside: Ed above, Ea right, Eb below, Ec left, E0 above', () => {
    const { diagram } = compileSpec(SPEC);
    const at = Object.fromEntries(diagram!.points.map((p) => [nameOf(p), p]));
    const [o, a, b, c, d] = ['E0', 'Ea', 'Eb', 'Ec', 'Ed'].map((n) => at[n].at);
    expect(a.x - o.x).toBeCloseTo(o.x - c.x, 6);
    expect(d.y - o.y).toBeCloseTo(o.y - b.y, 6);
    expect(at.Ed.labelOffset!.y).toBeGreaterThan(0.03);
    expect(at.E0.labelOffset!.y).toBeGreaterThan(0.03);
    expect(at.Eb.labelOffset!.y).toBeLessThan(-0.03);
    expect(at.Ea.labelOffset!.x).toBeGreaterThan(0.03);
    expect(at.Ec.labelOffset!.x).toBeLessThan(-0.03);
  });

  it('copies still follow their curve, on the side the spec says', () => {
    const { diagram, curveIds } = compileSpec(SPEC);
    for (const s of SPEC.shifts) {
      const derive = diagram!.curves.find((c) => c.id === curveIds.get(s.id))!.derive;
      expect(derive).toMatchObject({ kind: 'shift', of: curveIds.get(s.of) });
      const by = (derive as { by: { x: number; y: number } }).by;
      expect(Math.sign(by.x)).toBe(s.direction === 'right' ? 1 : -1);
      expect(Math.abs(by.x)).toBeGreaterThan(Math.abs(by.y));
    }
  });
});

describe('a shift that happened', () => {
  it('keeps its arrow and its lines; E0 and E1 stand clear of them', () => {
    const spec = { ...SPEC, shifts: SPEC.shifts.filter((s) => s.id === 'D2'), points: [pt('D0', 'S0', 'E_0'), pt('D2', 'S0', 'E_1')] };
    const { diagram } = compileSpec(spec);
    expect(diagram!.arrows).toHaveLength(1);
    expect(diagram!.curves[0].points).toMatchObject([{ x: 0.06, y: 0.9 }, { x: 0.74, y: 0.2 }]);
    expect(leastRoom(diagram!)).toBeGreaterThanOrEqual(2);
  });

  it('copies on both sides beside a price line lose the arrows only', () => {
    const spec: DiagramSpec = { ...oneCurve('D0'), levels: [{ id: 'P1', kind: 'fixed', above: [], below: [], side: 'above', style: 'line', label: 'P_1', through: [] }] };
    const { diagram } = compileSpec(spec);
    expect(diagram!.arrows).toEqual([]);
    expect(diagram!.curves[0].points).toMatchObject([{ x: 0.06, y: 0.9 }, { x: 0.74, y: 0.2 }]);
  });
});

it('the reply as the AI sent it reads the same way', () => {
  expect(evaluateReply(JSON.stringify(SPEC), inputOf())!.issues.filter((i) => i.level === 'error')).toEqual([]);
});
