import { describe, expect, it } from 'vitest';
import { choiceQuestion } from '@/library/testKit';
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

  it('marks Not yet only from tagged key points, and only once some in-scope point is tagged', () => {
    const scope = ['C.ped', 'C.equilibrium', 'C.intervention'];
    // Nothing tagged in scope: nothing marked (every topic would be).
    expect([...pickerScope(paper(scope, [['J.trade']]), PAST)!.gaps]).toEqual([]);
    const some = pickerScope(paper(scope, [['C.ped']]), PAST)!;
    expect([...some.ids]).toEqual(['elasticity', 'basic-supply-demand', 'price-ceiling']);
    expect([...some.gaps]).toEqual(['basic-supply-demand', 'price-ceiling']);
  });

  it('never calls a topic known by its letter alone a gap', () => {
    const scope = pickerScope(paper(['A'], [['A.scarcity']]), PAST)!;
    expect(scope.ids.has('interest')).toBe(true);
    expect(scope.gaps.has('interest')).toBe(false);
  });
});
