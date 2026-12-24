import { describe, expect, it } from 'vitest';
import { choiceQuestion, partedQuestion } from '@/library/testKit';
import { createWorksheet } from '@/model/factories';
import type { Question, Worksheet } from '@/model/types';
import { pickerScope } from './pickerScope';

const paper = (topicScope: string[] | undefined, tags: string[][] = []): Pick<Worksheet, 'topicScope' | 'questions'> => ({
  ...createWorksheet(),
  ...(topicScope ? { topicScope } : {}),
  questions: tags.map((t, i) => choiceQuestion(`Q${i}`, `題${i}`, t) as Question),
});

const PAST = [
  { id: 'scarcity', syllabus: ['A.scarcity'] },
  { id: 'interest', syllabus: ['A'] },
  { id: 'elasticity', syllabus: ['C.ped', 'C.pes'] },
  { id: 'basic-supply-demand', syllabus: ['C.equilibrium'] },
  { id: 'price-ceiling', syllabus: ['C.intervention'] },
];

describe('pickerScope (k-0768)', () => {
  it('is nothing for no paper or a paper on all topics: the rail keeps its order', () => {
    expect(pickerScope(undefined, PAST)).toBeUndefined();
    expect(pickerScope(paper(undefined), PAST)).toBeUndefined();
  });

  it('an empty paper has reached nothing: every in-scope topic is Not yet (k-0882)', () => {
    const scope = pickerScope(paper(['C.ped', 'C.equilibrium']), PAST)!;
    expect([...scope.gaps].sort()).toEqual(['basic-supply-demand', 'elasticity']);
    expect([...pickerScope(paper(['C.ped', 'C.equilibrium']), PAST, 'mc')!.gaps].sort()).toEqual(['basic-supply-demand', 'elasticity']);
  });

  it('an empty paper marks a topic known by its letter alone too: nothing is reached (k-0967)', () => {
    const LETTERS = [...PAST, { id: 'types-of-expansion', syllabus: ['B'] }];
    expect([...pickerScope(paper(['A', 'B']), LETTERS)!.gaps]).toEqual(['scarcity', 'interest', 'types-of-expansion']);
    expect([...pickerScope(paper(['A']), [{ id: 'lq:interest' }, { id: '@lq:interest' }], 'lq')!.gaps]).toEqual(['lq:interest', '@lq:interest']);
  });

  it('is nothing when none of the rail is in scope', () => {
    expect(pickerScope(paper(['J']), PAST)).toBeUndefined();
  });

  it('takes a topic in when one of its key points is in the scope', () => {
    const scope = pickerScope(paper(['C.ped']), PAST)!;
    expect([...scope.ids]).toEqual(['elasticity']);
  });

  it('reads a gap home as its topic: Individual demand puts Basic Supply & Demand in', () => {
    expect([...pickerScope(paper(['C.individual-demand']), PAST)!.ids]).toEqual(['basic-supply-demand']);
  });

  it('takes a topic named by its letter alone in only when the whole letter is chosen', () => {
    expect([...pickerScope(paper(['A.scarcity']), PAST)!.ids]).toEqual(['scarcity']);
    expect([...pickerScope(paper(['A']), PAST)!.ids]).toEqual(['scarcity', 'interest']);
  });

  it('reads My questions view codes: @mcq topics, a General section row, a pick code, never No topic', () => {
    const mine = [{ id: '@mcq:elasticity' }, { id: 'C' }, { id: 'C.intervention' }, { id: 'D' }, { id: 'none' }];
    expect([...pickerScope(paper(['C.ped']), mine)!.ids]).toEqual(['@mcq:elasticity', 'C']);
    expect([...pickerScope(paper(['C.intervention']), mine)!.ids]).toEqual(['C', 'C.intervention']);
  });

  it('marks Not yet every in-scope topic no question is tagged with, an out-of-scope tag reaching none (k-1066, u-uu0y)', () => {
    const scope = ['C.ped', 'C.equilibrium', 'C.intervention'];
    expect([...pickerScope(paper(scope, [['J.trade']]), PAST)!.gaps]).toEqual(['elasticity', 'basic-supply-demand', 'price-ceiling']);
    const some = pickerScope(paper(scope, [['C.ped']]), PAST)!;
    expect([...some.ids]).toEqual(['elasticity', 'basic-supply-demand', 'price-ceiling']);
    expect([...some.gaps]).toEqual(['basic-supply-demand', 'price-ceiling']);
  });

  it('a topic known by its letter alone stays Not yet until a question is filed under it, on both tabs (k-1066, u-j4hq)', () => {
    const scope = pickerScope(paper(['A'], [['A.scarcity']]), PAST)!;
    expect(scope.ids.has('interest')).toBe(true);
    expect(scope.gaps.has('interest')).toBe(true);

    const RAIL = [...PAST, { id: 'types-of-expansion', syllabus: ['B'] }];
    const mc = (tags: string[][]) => [...pickerScope(paper(['A', 'B', 'C.ped'], tags), RAIL, 'mc')!.gaps];
    expect(mc([['C.ped']])).toEqual(['scarcity', 'interest', 'types-of-expansion']);
    // Another topic of the same letter, its letter beside it or not, is not Interest.
    expect(mc([['A.scarcity'], ['B.factors'], ['A', 'A.scarcity']])).toEqual(['interest', 'elasticity', 'types-of-expansion']);
    expect(mc([['A.scarcity'], ['A', '@mcq:interest']])).toEqual(['elasticity', 'types-of-expansion']);
    expect(mc([['A.scarcity'], ['B', '@mcq:types-of-expansion']])).toEqual(['interest', 'elasticity']);

    // The LQ tab, by the bank's ids and My questions' ones, a part's own topics read part by part.
    const LQ_RAIL = ['lq:interest', '@lq:interest', 'lq:types-of-expansion', '@lq:types-of-expansion'].map((id) => ({ id }));
    const lq = (...parts: string[][]) =>
      [...pickerScope({ ...paper(['A', 'B', 'C.ped']), questions: [partedQuestion(parts.map((tags) => ({ tags })))] }, LQ_RAIL, 'lq')!.gaps];
    expect(lq(['A.scarcity'], ['C.ped'])).toEqual(['lq:interest', '@lq:interest', 'lq:types-of-expansion', '@lq:types-of-expansion']);
    expect(lq(['A.scarcity'], ['A', '@lq:interest'])).toEqual(['lq:types-of-expansion', '@lq:types-of-expansion']);
    expect(lq(['A', '@lq:interest'], ['B', '@lq:types-of-expansion'])).toEqual([]);
  });

  it('MC tab: each badge stays until a question covers that topic; an MC with no topic tag clears none (k-1066, u-uu0y)', () => {
    const scope = ['C.ped', 'C.equilibrium', 'C.intervention'];
    const gaps = (tags: string[][], of = scope) => [...pickerScope(paper(of, tags), PAST, 'mc')!.gaps];
    const all = ['elasticity', 'basic-supply-demand', 'price-ceiling'];
    expect(gaps([])).toEqual(all);
    expect(gaps([[]])).toEqual(all);
    expect(gaps([[], ['my own tag'], ['C'], ['J.trade']])).toEqual(all);
    // Then one topic at a time, the untagged question still there.
    expect(gaps([[], ['C.ped']])).toEqual(['basic-supply-demand', 'price-ceiling']);
    expect(gaps([[], ['C.ped'], ['C.equilibrium']])).toEqual(['price-ceiling']);
    expect(gaps([[], ['C.ped'], ['C.equilibrium'], ['C.intervention']])).toEqual([]);
    // A question filed by its list tag alone covers that topic.
    expect(gaps([['@mcq:elasticity']])).toEqual(['basic-supply-demand', 'price-ceiling']);
    // Interest has no key point: an untagged MC leaves it Not yet, one filed under it (or under bare A) covers it.
    expect(gaps([[]], ['A'])).toEqual(['scarcity', 'interest']);
    expect(gaps([['A', '@mcq:interest']], ['A'])).toEqual(['scarcity']);
    expect(gaps([['A']], ['A'])).toEqual(['scarcity']);
  });

  describe('per kind (k-0849, u-7cem): the MC and LQ tabs count apart', () => {
    const scope = ['C.ped', 'C.equilibrium', 'C.intervention'];
    // Q1 an MC on elasticity; Q2 a long question whose part (b) is on a price ceiling.
    const mixed = (): Pick<Worksheet, 'topicScope' | 'questions'> => ({
      ...createWorksheet(),
      topicScope: scope,
      questions: [choiceQuestion('MC', '', ['C.ped']), partedQuestion([{}, { tags: ['C.intervention'] }])],
    });
    const LQ_PAST = PAST.map((t) => ({ ...t, id: `lq:${t.id}` }));

    it('MC counts only MC questions: the LQ on price ceilings leaves it Not yet', () => {
      const mc = pickerScope(mixed(), PAST, 'mc')!;
      expect(mc.kind).toBe('mc');
      expect([...mc.gaps]).toEqual(['basic-supply-demand', 'price-ceiling']);
    });

    it('LQ counts only long questions, part tags included: the MC on elasticity leaves it Not yet', () => {
      const lq = pickerScope(mixed(), LQ_PAST, 'lq')!;
      expect(lq.kind).toBe('lq');
      expect([...lq.ids]).toEqual(['lq:elasticity', 'lq:basic-supply-demand', 'lq:price-ceiling']);
      expect([...lq.gaps]).toEqual(['lq:elasticity', 'lq:basic-supply-demand']);
    });

    it('no kind counts every question, as before', () => {
      expect([...pickerScope(mixed(), PAST)!.gaps]).toEqual(['basic-supply-demand']);
    });

    it('a kind with no questions in the paper has reached nothing: every LQ topic is Not yet (k-0967, u-2zcd)', () => {
      const onlyMc = { ...mixed(), questions: [choiceQuestion('MC', '', ['C.ped'])] };
      const lq = pickerScope(onlyMc, LQ_PAST, 'lq')!;
      expect([...lq.gaps]).toEqual(['lq:elasticity', 'lq:basic-supply-demand', 'lq:price-ceiling']);
      expect([...pickerScope(onlyMc, [{ id: '@lq:elasticity' }, { id: '@lq:government-intervention' }], 'lq')!.gaps]).toEqual([
        '@lq:elasticity',
        '@lq:government-intervention',
      ]);
      // The MC tab of the same paper still counts its MC: elasticity is reached.
      expect([...pickerScope(onlyMc, PAST, 'mc')!.gaps]).toEqual(['basic-supply-demand', 'price-ceiling']);
    });

    it('and the other way round: a paper of long questions only leaves every MC topic Not yet', () => {
      const onlyLq = { ...mixed(), questions: [partedQuestion([{ tags: ['C.ped'] }])] };
      expect([...pickerScope(onlyLq, PAST, 'mc')!.gaps]).toEqual(['elasticity', 'basic-supply-demand', 'price-ceiling']);
    });

    it('LQ tab: a long question with no topic tag, or one outside the scope, clears no badge (k-1066, u-j4hq)', () => {
      const all = ['lq:elasticity', 'lq:basic-supply-demand', 'lq:price-ceiling'];
      const untaggedLq = { ...mixed(), questions: [choiceQuestion('MC', '', ['C.ped']), partedQuestion([{ tags: ['J.trade'] }])] };
      expect([...pickerScope(untaggedLq, LQ_PAST, 'lq')!.gaps]).toEqual(all);
      const gaps = (...parts: Array<{ tags?: string[] }>) => [...pickerScope({ ...mixed(), questions: [partedQuestion([{}]), partedQuestion(parts)] }, LQ_PAST, 'lq')!.gaps];
      expect(gaps({})).toEqual(all);
      expect(gaps({}, { tags: ['C'] })).toEqual(all);
      // Then one topic at a time, the untagged question still there.
      expect(gaps({}, { tags: ['C.ped'] })).toEqual(['lq:basic-supply-demand', 'lq:price-ceiling']);
      expect(gaps({ tags: ['C.ped'] }, { tags: ['C.equilibrium'] }, { tags: ['C.intervention'] })).toEqual([]);
    });

    it('a list tag covers its topic beside other tagged questions, never by a key point outside the scope (k-1066, u-j4hq)', () => {
      const gaps = (of: string[], tags: string[][]) => [...pickerScope(paper(of, tags), PAST, 'mc')!.gaps];
      expect(gaps(scope, [['C.equilibrium'], ['@mcq:elasticity']])).toEqual(['price-ceiling']);
      expect(gaps(['C.ped', 'C.equilibrium'], [['C.pes']])).toEqual(['elasticity', 'basic-supply-demand']);
      expect(gaps(['C.ped', 'C.equilibrium'], [['C.pes', '@mcq:elasticity'], ['C.equilibrium']])).toEqual(['elasticity']);
    });

    it('reads a bank LQ topic through the LQ list, as My questions reads @lq:, when it carries no syllabus codes', () => {
      const bare = [{ id: 'lq:government-intervention' }, { id: '@lq:government-intervention' }];
      expect([...pickerScope(paper(['C.intervention']), bare, 'lq')!.ids]).toEqual(['lq:government-intervention', '@lq:government-intervention']);
    });
  });
});
