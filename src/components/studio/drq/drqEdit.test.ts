import { describe, expect, it } from 'vitest';
import { ferryDraft, ferryPlan } from '@/test/drqFixture';
import { addCriterion, addPart, addSource, changedPlaces, changeSaid, MAX_SOURCES, planKeyPoints, planOfDraft, planRows, planTotal, removePart, removeSource, setPart, setsMarks, toggleSource } from './drqEdit';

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

  it('what the words did not name is said apart (k-1037)', () => {
    const after = ferryDraft();
    after.parts[2].text.en = 'Explain it.';
    after.sources[1].caption.en = 'Passengers';
    after.essay.marks = 13;
    const [b, c, e] = [{ kind: 'source', letter: 'B' }, { kind: 'part', label: '(c)' }, { kind: 'part', label: '(e)' }];
    const said = (words: string) => changeSaid(words, ferryDraft(), after);
    for (const words of ['Make (c) plainer', '把(c)寫得淺白一點', 'make part c plainer']) expect(said(words), words).toEqual({ places: [c], also: [b, e] });
    for (const words of ['Shorten Source B and the essay', '縮短資料B和論述題', 'a new bar chart and essay']) expect(said(words), words).toEqual({ places: [b, e], also: [c] });
    expect(said('Change Source A')).toEqual({ places: [], also: [b, c, e] });
    // No place named: nothing to set it against.
    for (const words of ['Make it harder', '改深一點']) expect(said(words), words).toEqual({ places: [b, c, e] });
    expect(changeSaid('Make (c) plainer', ferryDraft(), ferryDraft())).toEqual({ places: [] });
  });

  it('after a change, a part keeps its line of the plan only where it is still that part', () => {
    const after = ferryDraft();
    after.parts.splice(1, 1);
    const plan = planOfDraft(after, ferryPlan(), ferryDraft());
    expect(plan.parts.map((p) => p.asks)).toEqual([0, 2, 3].map((i) => ferryPlan().parts[i].asks));
  });

  it('tells words that set marks from those that name a part', () => {
    for (const words of ['Make (b) 5 marks', '(b)改為5分', '總分改為30']) expect(setsMarks(words), words).toBe(true);
    for (const words of ['Make (b) plainer', '改寫第2分題', '加深分析']) expect(setsMarks(words), words).toBe(false);
  });
});
