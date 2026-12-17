import { beforeAll, describe, expect, it } from 'vitest';
import { createWorksheetFrom } from '@/model/newWorksheet';
import type { Question } from '@/model/types';
import { useWorksheetStore } from '@/store/worksheetStore';
import { FOCUS_SHARE, MIN_TAGGED, paperCoverage } from './coverage';

/** k-0920 (u-w6pn): a topic quiz is never offered an unrelated topic. */
describe('the opener’s offer: spread paper or topic quiz', () => {
  let blank: Question;
  beforeAll(() => {
    const store = useWorksheetStore.getState();
    store.replaceWorksheet(createWorksheetFrom({ documentType: 'classroom', seedSample: false }));
    store.addQuestion('mcq');
    blank = useWorksheetStore.getState().worksheet.questions[0];
  });
  const q = (...tags: string[]): Question => ({ ...blank, tags });
  const paper = (...questions: Question[]) => paperCoverage({ questions });

  it('a paper on topic B alone (the user’s) offers a B key point it lacks, never topic A', () => {
    const c = paper(q('B.ownership'), q('B.factors'), q('B.costs'), q('B.costs'), q('B.division-of-labour'));
    expect(c.focus?.map((t) => t.code)).toEqual(['B']);
    expect(c.gap).toBeUndefined();
    expect(c.suggestion?.kind).toBe('keyPoint');
    expect(c.suggestion?.topic.code).toBe('B');
    // The first key point in guide order with no question: ownership is there, production-types is not.
    expect(c.suggestion?.kind === 'keyPoint' && c.suggestion.keyPoint.code).toBe('B.production-types');
  });

  it('a B quiz tagged only “B” cannot say which key point is missing: one more on B', () => {
    const c = paper(q('B'), q('B'), q('B'), q('B'));
    expect(c.suggestion).toEqual({ kind: 'more', topic: expect.objectContaining({ code: 'B' }) });
  });

  it('a B quiz with fewer than MIN_TAGGED key-point tags does not guess a key point', () => {
    const c = paper(q('B.costs'), q('B.costs'), q('B'), q('B'));
    expect(c.suggestion?.kind).toBe('more');
  });

  it('a B quiz with every key point covered: one more on B', () => {
    const all = ['ownership', 'production-types', 'goods', 'division-of-labour', 'factors', 'costs', 'objectives'];
    const c = paper(...all.map((slug) => q(`B.${slug}`)));
    expect(c.suggestion).toEqual({ kind: 'more', topic: expect.objectContaining({ code: 'B' }) });
  });

  it('one stray question in five leaves a quiz a quiz (80 %); strays in two more topics do not', () => {
    const quiz = paper(q('B.costs'), q('B.factors'), q('B.goods'), q('B.objectives'), q('A.scarcity'));
    expect(quiz.focus?.map((t) => t.code)).toEqual(['B']);
    expect(quiz.suggestion?.topic.code).toBe('B');
    // Two strays in two more topics: the biggest two hold 3 of 5 (60 %), so spread, and today's hint.
    const spread = paper(q('B.costs'), q('B.factors'), q('A.scarcity'), q('C.ped'), q('D'));
    expect(spread.focus).toBeUndefined();
    expect(spread.suggestion).toEqual({ kind: 'topic', topic: expect.objectContaining({ code: 'E' }) });
    expect(spread.gap?.code).toBe('E');
    expect(FOCUS_SHARE).toBe(0.8);
  });

  it('a two-topic quiz looks for a key point in the bigger topic first, then the smaller', () => {
    const c = paper(q('C.ped'), q('C.pes'), q('C.equilibrium'), q('C.ped'), q('D'), q('D'));
    expect(c.focus?.map((t) => t.code)).toEqual(['C', 'D']);
    expect(c.suggestion?.kind === 'keyPoint' && c.suggestion.keyPoint.code).toBe('C.law-of-demand');
    // C untagged by key point, D tagged by its only key point: nothing missing there either.
    const d = paper(q('C'), q('C'), q('C'), q('D.structure'), q('D.structure'), q('D.structure'), q('C'));
    expect(d.suggestion).toEqual({ kind: 'more', topic: expect.objectContaining({ code: 'D' }) });
  });

  it('a question that also reaches another topic counts outside a one-topic quiz', () => {
    // B with B+C: not wholly in B (60 %), wholly in {B, C}: a two-topic quiz, never topic A.
    const c = paper(q('B.costs'), q('B.factors'), q('B.goods'), q('B.goods', 'C.market-supply'), q('C.ped', 'B.costs'));
    expect(c.focus?.map((t) => t.code)).toEqual(['B', 'C']);
    expect(c.suggestion?.kind === 'keyPoint' && c.suggestion.keyPoint.code).toBe('B.ownership');
  });

  it('a two-topic quiz, level, with nothing known missing: no offer (the plain buttons)', () => {
    const c = paper(q('C'), q('C'), q('D'), q('D'));
    expect(c.focus?.map((t) => t.code)).toEqual(['C', 'D']);
    expect(c.suggestion).toBeUndefined();
  });

  it('ties for the biggest topic rank in syllabus order', () => {
    const c = paper(q('D'), q('C'), q('D'), q('C'));
    expect(c.focus?.map((t) => t.code)).toEqual(['C', 'D']);
    // Three level topics cannot be a two-topic quiz: spread.
    const three = paper(q('C'), q('B'), q('D'));
    expect(three.focus).toBeUndefined();
    expect(three.suggestion?.topic.code).toBe('A');
  });

  // k-0934 (u-vkg5): a quiz may be up to three topics.
  it('an F+G+H unit test, two questions each, is a quiz: no offer, never topic A', () => {
    const c = paper(q('F'), q('F'), q('G'), q('G'), q('H'), q('H'));
    expect(c.focus?.map((t) => t.code)).toEqual(['F', 'G', 'H']);
    expect(c.gap).toBeUndefined();
    // Level fewest (2/2/2) is nothing to offer, as 2/2 is for two topics.
    expect(c.suggestion).toBeUndefined();
  });

  it('a three-topic quiz offers the unique smallest topic one more; a shared smallest offers nothing', () => {
    const c = paper(q('F'), q('F'), q('F'), q('G'), q('G'), q('H'), q('H'), q('H'));
    expect(c.suggestion).toEqual({ kind: 'more', topic: expect.objectContaining({ code: 'G' }) });
    const tie = paper(q('F'), q('F'), q('F'), q('G'), q('G'), q('H'), q('H'));
    expect(tie.suggestion).toBeUndefined();
  });

  it('a three-topic quiz with a missing part offers it, bigger topic first', () => {
    const c = paper(q('F.national-income'), q('F.price-level'), q('F.unemployment'), q('G.ad'), q('G.as'), q('H.money'), q('H.banks'));
    expect(c.focus?.map((t) => t.code)).toEqual(['F', 'G', 'H']);
    expect(c.suggestion?.kind === 'keyPoint' && c.suggestion.keyPoint.code).toBe('F.hk-trends');
  });

  it('a third topic of one lone question is a stray, not a quiz topic', () => {
    // 80 % sits inside {B, A, C} but A and C have one question each: spread.
    expect(paper(q('B.costs'), q('B.factors'), q('A.scarcity'), q('C.ped'), q('D')).focus).toBeUndefined();
  });

  it('a Paper 1 over all ten topics is not a quiz and is offered its first empty topic', () => {
    const codes = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
    const c = paper(...codes.flatMap((code) => [q(code), q(code), q(code), q(code)]));
    expect(c.focus).toBeUndefined();
    expect(c.suggestion).toEqual({ kind: 'topic', topic: expect.objectContaining({ code: 'J' }) });
  });

  it('a spread paper keeps today’s hint: the first compulsory topic with none', () => {
    const c = paper(q('A.scarcity'), q('B', 'B.ownership'), q('D', 'A'), q('E.equity'), q('F'), q('free tag'));
    expect(c.focus).toBeUndefined();
    expect(c.suggestion).toEqual({ kind: 'topic', topic: expect.objectContaining({ code: 'C' }) });
    expect(c.gap?.code).toBe('C');
  });

  it('fewer than MIN_TAGGED tagged questions: no focus and no offer, whatever the tags', () => {
    const few = Array.from({ length: MIN_TAGGED - 1 }, () => q('B.costs'));
    const c = paper(...few, q('free tag'), q());
    expect(c.tagged).toBe(MIN_TAGGED - 1);
    expect(c.focus).toBeUndefined();
    expect(c.suggestion).toBeUndefined();
    expect(paper(...few, q('B.costs')).suggestion?.topic.code).toBe('B');
  });
});
