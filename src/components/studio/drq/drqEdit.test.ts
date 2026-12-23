import { describe, expect, it } from 'vitest';
import { ferryDraft, ferryPlan } from '@/test/drqFixture';
import { addCriterion, addPart, addSource, changedPlaces, changeRequest, MAX_SOURCES, planKeyPoints, planOfDraft, planRows, planTotal, removePart, removeSource, setPart, toggleSource } from './drqEdit';

/** The teacher's edits to a DRQ plan, and what a change touched (k-1029), on a made-up DRQ. */

describe('editing the plan', () => {
  it('taking a Source out re-letters the rest and the parts that refer to them', () => {
    const next = removeSource(ferryPlan(), 1);
    expect(next.sources.map((s) => [s.letter, s.kind])).toEqual([['A', 'table'], ['B', 'text'], ['C', 'views']]);
    expect(next.parts.map((p) => p.sources)).toEqual([['A'], ['A'], ['B'], ['C']]);
    expect(next.essay.sources).toEqual(['A', 'B', 'C']);
  });

  it('a new Source takes the next letter, made up until the teacher says otherwise, up to the most', () => {
    let plan = addSource(ferryPlan());
    expect(plan.sources.at(-1)).toMatchObject({ letter: 'E', origin: 'illustrative' });
    for (let i = 0; i < 10; i += 1) plan = addSource(plan);
    expect(plan.sources).toHaveLength(MAX_SOURCES);
  });

  it('parts keep their printed letters and total; the essay and the last part stay', () => {
    const plan = setPart(addPart(ferryPlan()), { at: 'parts', index: 0 }, { marks: 3 });
    expect(planRows(plan).map((r) => r.label)).toEqual(['(a)', '(b)', '(c)', '(d)', '(e)', '(f)']);
    expect(planTotal(plan)).toBe(31);
    expect(removePart(plan, { at: 'essay' })).toBe(plan);
    const one = { ...plan, parts: plan.parts.slice(0, 1) };
    expect(removePart(one, { at: 'parts', index: 0 })).toBe(one);
  });

  it('a part’s Sources stay in letter order; criteria stop at four', () => {
    expect(toggleSource(ferryPlan(), { at: 'parts', index: 2 }, 'A').parts[2].sources).toEqual(['A', 'C']);
    let plan = ferryPlan();
    for (let i = 0; i < 5; i += 1) plan = addCriterion(plan);
    expect(plan.essay.criteria).toHaveLength(4);
    expect(planKeyPoints(plan)).toEqual(['C.ped']);
  });
});

describe('a written DRQ', () => {
  it('its plan follows it: a Source’s kind and a part’s marks as written, the teacher’s lines kept', () => {
    const draft = ferryDraft();
    draft.sources[1].kind = 'lineChart';
    draft.parts[0].marks = 3;
    const plan = planOfDraft(draft, ferryPlan());
    expect(plan.sources[1].kind).toBe('lineChart');
    expect(plan.parts[0]).toMatchObject({ marks: 3, asks: ferryPlan().parts[0].asks });
    expect(plan.sources.map((s) => s.origin)).toEqual(ferryPlan().sources.map((s) => s.origin));
  });

  it('names only the places that differ', () => {
    const after = ferryDraft();
    expect(changedPlaces(ferryDraft(), after)).toEqual([]);
    after.sources[2].caption.en = 'A new notice';
    after.essay.marks = 13;
    expect(changedPlaces(ferryDraft(), after)).toEqual([{ kind: 'source', letter: 'C' }, { kind: 'part', label: '(e)' }]);
  });

  it('a change request holds the words, the first request and the DRQ', () => {
    const words = changeRequest('A ferry DRQ', ferryDraft(), 'Add a forum');
    for (const part of ['Add a forum', 'A ferry DRQ', 'Pebble Harbour']) expect(words).toContain(part);
  });
});
