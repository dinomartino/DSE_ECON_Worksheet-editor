import { describe, expect, it } from 'vitest';
import { schemeMax } from '@/model/markScheme';
import type { MarkScheme } from '@/model/markSchemeTypes';
import { bi, plain } from '@/model/text';
import { answerReadsLikeScheme, readSchemeJson, schemeErrors, schemeFromJson, schemeJsonOf, type GroupJson, type SchemeJson } from './chatScheme';

/**
 * The answer chat's marking scheme (k-0971 follow-up, u-ud5k): the editor's own layout as the
 * model sends it, and the checks it passes before a teacher sees it.
 */

const EN = ['en'] as const;
const point = (en: string, marks: number, alternatives: string[] = []) => ({ en, zh: '', marks, alternatives: alternatives.map((a) => ({ en: a, zh: '' })) });
const group = (points: GroupJson['points'], rules: Partial<Omit<GroupJson, 'points'>> = {}): GroupJson => ({
  heading: { en: '', zh: '' }, each: 0, take: 0, firstOnly: false, max: 0, ...rules, points,
});
const one = (...groups: GroupJson[]): SchemeJson => ({ routes: [{ groups }] });
const build = (json: SchemeJson, marks: number) => schemeFromJson(json, marks, '(b)', EN, null, []);

/** Q5 (b) of the review export: "Give ONE advantage and ONE disadvantage…" (4 marks). */
const ADVANTAGE_DISADVANTAGE = one(
  group([point('Limited liability: owners lose at most what they invested', 2), point('Easier to raise capital by selling shares privately', 2), point('Continuity: the company goes on when a shareholder leaves', 2)], {
    heading: { en: 'Advantage:', zh: '' }, take: 1, max: 2,
  }),
  group([point('More complicated and costly to set up', 2, ['Higher setup costs']), point('Accounts must be audited and filed every year', 2)], {
    heading: { en: 'Disadvantage:', zh: '' }, take: 1, max: 2,
  }),
);

describe('the scheme as the model writes it', () => {
  it('groups with a heading, any N and max, points with "/" alternatives: built as the editor holds one, totalling the part', () => {
    const { scheme, errors } = build(ADVANTAGE_DISADVANTAGE, 4);
    expect(errors).toEqual([]);
    const groups = scheme!.routes[0].groups;
    expect(groups.map((g) => [plain(g.heading!.en), g.take, g.max, g.points.length])).toEqual([
      ['Advantage:', 1, 2, 3],
      ['Disadvantage:', 1, 2, 2],
    ]);
    expect(groups[1].points[0].alternatives!.map((a) => plain(a.en))).toEqual(['Higher setup costs']);
    expect(groups.every((g) => g.firstOnly === undefined && g.each === undefined)).toBe(true);
    expect(schemeMax(scheme!)).toBe(4);
  });

  it('round-trips through the JSON the model reads (current, previous)', () => {
    const { scheme } = build(ADVANTAGE_DISADVANTAGE, 4);
    expect(schemeJsonOf(scheme)).toEqual(ADVANTAGE_DISADVANTAGE);
    expect(schemeJsonOf(undefined)).toEqual({ routes: [] });
  });

  it('reads a reply leniently: missing rules are none, a mark that is not a whole number is caught', () => {
    const json = readSchemeJson({ routes: [{ groups: [{ points: [{ en: 'A', marks: 1.5 }, { en: 'B' }], take: -1, max: '2' }] }] });
    expect(json.routes[0].groups[0]).toMatchObject({ take: 0, max: 0, each: 0, firstOnly: false, heading: { en: '', zh: '' } });
    expect(build(json, 2).errors).toContain('(b) group 1: every point needs whole marks of 1 or more');
    expect(readSchemeJson('nonsense')).toEqual({ routes: [] });
  });

  it('"first N only" is kept only with "any N"; n@ stands for the points\' marks', () => {
    const { scheme, errors } = build(one(group([point('A', 0), point('B', 0), point('C', 0)], { each: 1, take: 2, firstOnly: true })), 2);
    expect(errors).toEqual([]);
    expect(scheme!.routes[0].groups[0]).toMatchObject({ each: 1, take: 2, firstOnly: true });
    expect(build(one(group([point('A', 1), point('B', 1)], { firstOnly: true })), 2).scheme!.routes[0].groups[0].firstOnly).toBeUndefined();
  });

  it('OR routes: each awards the part\'s marks', () => {
    const json: SchemeJson = { routes: [{ groups: [group([point('Diagram', 2), point('Explain', 2)])] }, { groups: [group([point('Calculation', 4)])] }] };
    const { scheme, errors } = build(json, 4);
    expect(errors).toEqual([]);
    expect(scheme!.routes).toHaveLength(2);
  });
});

describe('the checks before the teacher sees it', () => {
  const errorsOf = (json: SchemeJson, marks: number) => build(json, marks).errors;

  it('the total must be the part\'s marks', () => {
    expect(errorsOf(one(group([point('A', 1), point('B', 1)])), 4)).toEqual(['(b): the marking scheme awards 2 marks, the part carries 4']);
  });

  it('a max its points cannot reach, and "any N" beyond the points', () => {
    expect(errorsOf(one(group([point('A', 1)], { max: 2 }), group([point('B', 2)])), 4)).toContain('(b) group 1: max 2 is more than its points can earn (1)');
    expect(errorsOf(one(group([point('A', 2)], { take: 2 }), group([point('B', 2)])), 4)).toContain('(b) group 1: "any 2" but only 1 point');
  });

  it('OR routes that award different totals', () => {
    const json: SchemeJson = { routes: [{ groups: [group([point('A', 4)])] }, { groups: [group([point('B', 3)])] }] };
    expect(errorsOf(json, 4)).toContain('(b): the OR routes award different totals (4, 3); each must award 4');
  });

  it('a point with no mark, and a scheme with no points', () => {
    expect(errorsOf(one(group([point('A', 0), point('B', 4)])), 4)).toContain('(b) group 1: every point needs whole marks of 1 or more');
    expect(errorsOf({ routes: [{ groups: [group([point('', 2)])] }] }, 2)).toEqual(['(b): the marking scheme came back with no points']);
  });

  it('the export\'s stuffed answer reads like a scheme; a candidate\'s prose does not', () => {
    expect(answerReadsLikeScheme(bi('Advantage (any ONE, max. 2 marks):\n- Limited liability', ''))).toBe(true);
    expect(answerReadsLikeScheme(bi('', '優點（任何一項，最高 2 分）'))).toBe(true);
    expect(answerReadsLikeScheme(bi('One advantage is limited liability: the owners lose at most what they invested.\nOne disadvantage is that any one shareholder cannot sell shares freely.', ''))).toBe(false);
  });

  it('a stored scheme with nothing wrong passes as it is', () => {
    const scheme: MarkScheme = { routes: [{ id: 'r', groups: [{ id: 'g', points: [{ id: 'p', text: bi('A', ''), marks: 2 }] }] }] };
    expect(schemeErrors(scheme, 2, '(a)')).toEqual([]);
  });
});
