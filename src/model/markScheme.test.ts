import { describe, expect, it } from 'vitest';
import {
  contentMax,
  createMarkEc,
  createMarkGroup,
  createMarkLevel,
  createMarkPoint,
  createMarkScheme,
  groupMax,
  isSchemeEmpty,
  pointValue,
  routeMax,
  routesDisagree,
  schemeMax,
  schemeMismatch,
  sharedMarkCheck,
} from './markScheme';
import type { MarkGroup, MarkPoint, MarkScheme } from './markSchemeTypes';
import { bi } from './text';
import type { QuestionPart } from './types';

let ids = 0;
const point = (text: string, marks?: number): MarkPoint => ({
  id: `p${ids++}`,
  text: bi(text, `${text}（中）`),
  ...(marks !== undefined ? { marks } : {}),
});

const group = (points: MarkPoint[], rules: Partial<MarkGroup> = {}): MarkGroup => ({
  ...createMarkGroup(points),
  ...rules,
});

const scheme = (...groups: MarkGroup[][]): MarkScheme => ({
  routes: groups.map((route, index) => ({ id: `r${index}`, groups: route })),
});

describe('marking-point totals', () => {
  it('creates a point worth one mark', () => {
    expect(createMarkPoint().marks).toBe(1);
  });

  it('sums the points of an unallocated group', () => {
    expect(groupMax(group([point('a', 1), point('b', 2)]))).toBe(3);
  });

  it('counts an unmarked point as nothing — absent is not zero, but earns zero', () => {
    const g = group([point('a', 1), point('elaboration')]);
    expect(pointValue(g, g.points[1])).toBe(0);
    expect(groupMax(g)).toBe(1);
  });

  it('n@ overrides every point’s own mark', () => {
    const g = group([point('a', 1), point('b', 3), point('c')], { each: 2 });
    expect(g.points.map((p) => pointValue(g, p))).toEqual([2, 2, 2]);
    expect(groupMax(g)).toBe(6);
  });

  it('"any N" credits only the best N points', () => {
    const g = group([point('a', 1), point('b', 3), point('c', 2)], { take: 2 });
    expect(groupMax(g)).toBe(5);
  });

  it('"any TWO @1" — the common HKEAA allocation', () => {
    const g = group([point('a'), point('b'), point('c'), point('d')], { take: 2, each: 1 });
    expect(groupMax(g)).toBe(2);
  });

  it('"first N only" limits like "any N" (the rule is about which answers are read)', () => {
    const g = group([point('a'), point('b'), point('c')], { take: 2, each: 2, firstOnly: true });
    expect(groupMax(g)).toBe(4);
  });

  it('max: N caps the group', () => {
    expect(groupMax(group([point('a', 2), point('b', 2), point('c', 2)], { max: 4 }))).toBe(4);
    // A cap above what the points can reach changes nothing.
    expect(groupMax(group([point('a', 1)], { max: 4 }))).toBe(1);
    expect(groupMax(group([point('a', 1)], { max: 0 }))).toBe(0);
  });

  it('adds groups within a route', () => {
    const route = { id: 'r', groups: [group([point('a', 1)]), group([point('b'), point('c')], { each: 2, max: 3 })] };
    expect(routeMax(route)).toBe(4);
  });

  it('marks one OR route: the total is the best route, and unequal routes are flagged', () => {
    const equal = scheme([group([point('a', 2)])], [group([point('b', 1), point('c', 1)])]);
    expect(schemeMax(equal)).toBe(2);
    expect(routesDisagree(equal)).toBe(false);

    const unequal = scheme([group([point('a', 2)])], [group([point('b', 3)])]);
    expect(schemeMax(unequal)).toBe(3);
    expect(routesDisagree(unequal)).toBe(true);
  });

  it('takes the content mark from the top level when levels are set, then adds EC', () => {
    const s = scheme([group([point('indicative', 1)])]);
    const l1 = { ...createMarkLevel(), max: 4 };
    const l2 = { ...createMarkLevel(l1), max: 8 };
    const l3 = { ...createMarkLevel(l2), max: 12 };
    s.levels = [l1, l2, l3];
    expect(l2.min).toBe(5);
    expect(l3.min).toBe(9);
    expect(contentMax(s)).toBe(12);
    s.ec = createMarkEc();
    expect(schemeMax(s)).toBe(14);
    // Levels make the points indicative, so unequal routes are not a slip.
    expect(routesDisagree(s)).toBe(false);
  });
});

describe('checking a scheme against the printed marks', () => {
  it('reports a mismatch, and nothing when they agree or the leaf is unmarked', () => {
    const s = scheme([group([point('a'), point('b'), point('c')], { take: 2, each: 1 })]);
    expect(schemeMismatch(s, 2)).toBeUndefined();
    expect(schemeMismatch(s, 4)).toEqual({ scheme: 2, printed: 4 });
    expect(schemeMismatch(s, undefined)).toBeUndefined();
  });

  it('never flags an empty scheme', () => {
    expect(schemeMismatch(createMarkScheme(), 4)).toBeUndefined();
  });
});

describe('one mark printed for all the sub-parts of a part', () => {
  const worth = (n: number, ...notes: MarkPoint[]) => scheme([group([point('credit', n)]), ...(notes.length ? [group(notes)] : [])]);
  const note = (en: string, zh = ''): MarkPoint => ({ id: `n${ids++}`, text: bi(en, zh) });
  /** Part (b) of a made-up question: `marks` on the part, one sub-part per scheme. */
  const part = (marks: number | undefined, schemes: Array<MarkScheme | undefined>, own: Array<number | undefined> = []): QuestionPart => ({
    id: 'b',
    blocks: [],
    ...(marks !== undefined ? { marks } : {}),
    subParts: schemes.map((s, i) => ({ id: `s${i}`, blocks: [], ...(s ? { scheme: s } : {}), ...(own[i] !== undefined ? { marks: own[i] } : {}) })),
  });
  const SAYS_10 = note('Note: The maximum marks for part (b) is 10.', '註：(b) 部最高可得 10 分。');

  it('is checked against the whole part, wherever the mark is stored', () => {
    expect(sharedMarkCheck(part(5, [worth(2), worth(3)]), 1)).toEqual({});
    expect(sharedMarkCheck(part(undefined, [worth(2), worth(3)], [undefined, 5]), 1)).toEqual({});
    expect(sharedMarkCheck(part(9, [worth(2), worth(3)]), 1)).toEqual({ mismatch: { scheme: 5, printed: 9 } });
  });

  it('a stated maximum equal to the mark lets the schemes add up to more, never to less', () => {
    expect(sharedMarkCheck(part(10, [worth(6), worth(5), worth(4, SAYS_10)]), 1)).toEqual({});
    expect(sharedMarkCheck(part(10, [worth(6), worth(5), worth(4, note('Remarks: Maximum for (b) is 10 marks'))]), 1)).toEqual({});
    expect(sharedMarkCheck(part(10, [worth(6), worth(5), worth(4, note('', '註：(b) 部最高可得 10 分'))]), 1)).toEqual({});
    expect(sharedMarkCheck({ ...part(10, [worth(6), worth(5), worth(4)]), scheme: { ...createMarkScheme(), contentMax: 10 } }, 1)).toEqual({});
    expect(sharedMarkCheck(part(10, [worth(6), worth(5), { ...worth(4), contentMax: 10 }]), 1)).toEqual({});
    expect(sharedMarkCheck(part(10, [worth(2), worth(2), worth(4, SAYS_10)]), 1)).toEqual({ mismatch: { scheme: 8, printed: 10 } });
  });

  it('warns when the mark is not the stated maximum, or more is offered with no maximum stated', () => {
    expect(sharedMarkCheck(part(12, [worth(6), worth(5), worth(4, SAYS_10)]), 1)).toEqual({ mismatch: { scheme: 10, printed: 12, stated: true } });
    // The schemes add up to the printed mark, and still the paper contradicts its own note.
    expect(sharedMarkCheck(part(15, [worth(6), worth(5), worth(4, SAYS_10)]), 1)).toEqual({ mismatch: { scheme: 10, printed: 15, stated: true } });
    // (i)'s "(6 marks)" was lost, so (ii)'s own 4 reads as the mark of both.
    expect(sharedMarkCheck(part(undefined, [worth(6), worth(4)], [undefined, 4]), 1)).toEqual({ mismatch: { scheme: 10, printed: 4 } });
  });

  it('reads the note by the letter printed here or the paper’s own, not another part’s or a sub-part’s', () => {
    const excerpt = part(10, [worth(6), worth(5), worth(4, SAYS_10)]);
    // An excerpt of (b) prints as (a); its rootId keeps the paper's letter.
    expect(sharedMarkCheck({ ...excerpt, rootId: 'pp:DSE2090/P2/Q9/b' }, 0)).toEqual({});
    expect(sharedMarkCheck(excerpt, 0)).toEqual({ mismatch: { scheme: 15, printed: 10 } });
    for (const other of [note('Maximum for (c) is 10 marks', '(c) 部最高可得 10 分'), note('Maximum for (b)(i) is 10 marks', '(a)(b) 部最高可得 10 分')]) {
      expect(sharedMarkCheck(part(10, [worth(6), worth(5), worth(4, other)]), 1)).toEqual({ mismatch: { scheme: 15, printed: 10 } });
    }
  });

  it('checks a mark printed before the last sub-part against the sub-parts it covers', () => {
    // One mark after (ii) for (i) and (ii), then (iii) with its own (DSE 2013 Q14(a) is shaped so).
    const q = (first: MarkScheme, second: MarkScheme) => part(undefined, [first, second, worth(6)], [undefined, 4, 6]);
    expect(sharedMarkCheck(q(worth(2), worth(2)), 0, 1)).toEqual({ run: [0, 1] });
    expect(sharedMarkCheck(q(worth(2), worth(1)), 0, 1)).toEqual({ run: [0, 1], mismatch: { scheme: 3, printed: 4 } });
    // (i)'s own mark was lost, so (ii)'s reads as the mark of both.
    expect(sharedMarkCheck(q(worth(6), worth(4)), 0, 1)).toEqual({ run: [0, 1], mismatch: { scheme: 10, printed: 4 } });
    // (iii) has its own mark and shares nothing.
    expect(sharedMarkCheck(q(worth(2), worth(2)), 0)).toBeUndefined();
    expect(sharedMarkCheck(q(worth(2), worth(2)), 0, 0)).toBeUndefined();
    // Likewise a group at the end, after a sub-part with its own mark.
    expect(sharedMarkCheck(part(undefined, [worth(2), worth(1), worth(2)], [2, undefined, 3]), 0)).toEqual({ run: [1, 2] });
  });

  it('keeps the whole part’s note and scheme out of a group that is only some of its sub-parts', () => {
    const q = part(undefined, [worth(2), worth(2), worth(6, SAYS_10)], [undefined, 4, 6]);
    expect(sharedMarkCheck({ ...q, scheme: worth(1) }, 1, 1)).toEqual({ run: [0, 1] });
    // "Maximum" on the sub-part that prints the group's mark still lets them offer more.
    const capped = part(undefined, [worth(3), { ...worth(2), contentMax: 4 }, worth(6)], [undefined, 4, 6]);
    expect(sharedMarkCheck(capped, 1, 1)).toEqual({ run: [0, 1] });
  });

  it('counts a group scheme on the part once, and claims nothing where no mark is shared', () => {
    expect(sharedMarkCheck({ ...part(5, [worth(2), worth(2)]), scheme: worth(1) }, 1)).toEqual({});
    expect(sharedMarkCheck({ ...part(5, [worth(2), worth(3)]), scheme: worth(5) }, 1)).toEqual({});
    expect(sharedMarkCheck(part(undefined, [worth(2), worth(3)], [2, 3]), 1)).toBeUndefined();
    expect(sharedMarkCheck(part(undefined, [worth(3)], [4]), 1)).toBeUndefined();
    expect(sharedMarkCheck(part(undefined, [worth(2), worth(3)]), 1)).toBeUndefined();
    expect(sharedMarkCheck(part(5, [worth(2), undefined]), 1)).toBeUndefined();
    expect(sharedMarkCheck({ id: 'x', blocks: [], marks: 4, scheme: worth(3) }, 1)).toBeUndefined();
  });
});

describe('an empty scheme', () => {
  it('is empty until a point has words, or a level or EC exists', () => {
    expect(isSchemeEmpty(undefined)).toBe(true);
    expect(isSchemeEmpty(createMarkScheme())).toBe(true);
    const withAlt = createMarkScheme();
    withAlt.routes[0].groups[0].points[0].alternatives = [bi('alt', '')];
    expect(isSchemeEmpty(withAlt)).toBe(false);
    expect(isSchemeEmpty({ ...createMarkScheme(), ec: createMarkEc() })).toBe(false);
    expect(isSchemeEmpty({ ...createMarkScheme(), levels: [createMarkLevel()] })).toBe(false);
  });
});

describe('a malformed saved scheme', () => {
  it('reads as empty rather than throwing', () => {
    const broken = { routes: [{ id: 'r' }, { id: 'q', groups: [{ id: 'g' }] }] } as unknown as MarkScheme;
    expect(isSchemeEmpty(broken)).toBe(true);
    expect(schemeMax(broken)).toBe(0);
    expect(schemeMax({} as MarkScheme)).toBe(0);
  });
});
