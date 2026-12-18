import { describe, expect, it } from 'vitest';
import { presetFor } from '@/ai/providers';
import { scriptedClient } from '@/translate/testKit';
import { changeSize } from './change';
import { applyLayoutEdit, layoutLocally, layoutTarget, outline, readLayoutEdit, sameOutline } from './layoutEdit';
import { buildDraftRequest } from './prompt';
import { draftLongQuestion } from './run';
import type { LqDraft, LqDraftRequest, PartDraft, SubPartDraft } from './types';

/**
 * k-0970, u-uepu: "the AI [should] have the ability to help me to change the layout of the whole
 * question". One case (at least) for each kind of layout change: remove, swap, move, reorder,
 * merge, nest, open out (made here, exactly), and split, add, one part's marks, or a layout
 * with more (the writer's, told the layout and size it ends with).
 */

const bi = (en: string) => ({ en, zh: '' });
const scheme = (en: string, marks: number) => ({ groups: [{ heading: bi(''), each: 0, take: 0, max: 0, points: [{ text: bi(en), marks, alternatives: [] }] }] });
const leaf = (en: string, marks: number): PartDraft => ({ text: bi(en), marks, scheme: scheme(`${en} point`, marks), subParts: [] });
const sub = (en: string, marks: number): SubPartDraft => ({ text: bi(en), marks, scheme: scheme(`${en} point`, marks) });

/** (a) 2, (b) 3, (c) 4: three plain parts, 9 marks. */
const three = (): LqDraft => ({ stem: bi('A bakery in Hong Kong.'), parts: [leaf('State A.', 2), leaf('Explain B.', 3), leaf('Discuss C.', 4)] });
/** (a) 2, then (b) with no words over (i) 1 and (ii) 2: 5 marks. */
const nested = (): LqDraft => ({
  stem: bi('A bakery in Hong Kong.'),
  parts: [leaf('State A.', 2), { text: bi(''), marks: 0, scheme: { groups: [] }, subParts: [sub('Define D.', 1), sub('Explain E.', 2)] }],
});
const texts = (d: LqDraft) => d.parts.map((p) => (p.subParts.length ? [p.text.en, ...p.subParts.map((s) => s.text.en)] : p.text.en));
const total = (d: LqDraft) => outline(d).reduce((n, i) => n + i.marks, 0);
/** The outline's places and marks (its first words are checked where they matter). */
const shape = (d: LqDraft) => outline(d).map(({ label, marks }) => ({ label, marks }));
const preset = presetFor('gemini');
const signal = () => new AbortController().signal;
const change = (text: string, question: LqDraft): LqDraftRequest => ({ text, keyPoints: ['B.ownership'], sides: ['en'], examples: [], edit: { question, how: 'change', parts: [] }, size: changeSize(text, question) });

describe('layout changes made here, exactly (no AI)', () => {
  it('remove a part, or a sub-part (a part left with one sub-part becomes that sub-part)', () => {
    expect(texts(layoutLocally(three(), 'remove (c)')!)).toEqual(['State A.', 'Explain B.']);
    expect(texts(layoutLocally(three(), 'delete part b')!)).toEqual(['State A.', 'Discuss C.']);
    expect(texts(layoutLocally(three(), '刪除 (c)')!)).toEqual(['State A.', 'Explain B.']);
    const cut = layoutLocally(nested(), 'remove (b)(ii)')!;
    expect(cut.parts[1]).toEqual(leaf('Define D.', 1));
    expect(total(cut)).toBe(3);
    // Nothing left, or a label the draft has not: not made here.
    expect(layoutLocally(three(), 'remove (a), (b) and (c)')).toBeUndefined();
    expect(layoutLocally(three(), 'remove (e)')).toBeUndefined();
  });

  it('swap two parts, or two sub-parts of one part', () => {
    expect(texts(layoutLocally(three(), 'swap (a) and (b)')!)).toEqual(['Explain B.', 'State A.', 'Discuss C.']);
    expect(texts(layoutLocally(nested(), 'switch (b)(i) and (b)(ii)')!)).toEqual(['State A.', ['', 'Explain E.', 'Define D.']]);
    expect(texts(layoutLocally(three(), '對調 (a) 同 (c)')!)).toEqual(['Discuss C.', 'Explain B.', 'State A.']);
    // Across two lists (a part and a sub-part): the writer's.
    expect(layoutLocally(nested(), 'swap (a) and (b)(ii)')).toBeUndefined();
  });

  it('move a part before or after another, first or last; reorder them all', () => {
    expect(texts(layoutLocally(three(), 'move (c) before (a)')!)).toEqual(['Discuss C.', 'State A.', 'Explain B.']);
    expect(texts(layoutLocally(three(), 'move (a) after (b)')!)).toEqual(['Explain B.', 'State A.', 'Discuss C.']);
    expect(texts(layoutLocally(three(), 'put (a) last')!)).toEqual(['Explain B.', 'Discuss C.', 'State A.']);
    expect(texts(layoutLocally(three(), 'put (c) first')!)).toEqual(['Discuss C.', 'State A.', 'Explain B.']);
    expect(texts(layoutLocally(three(), 'reorder them as (c), (a), (b)')!)).toEqual(['Discuss C.', 'State A.', 'Explain B.']);
    // Already there: nothing to make.
    expect(layoutLocally(three(), 'put (a) first')).toBeUndefined();
  });

  it('merge parts into one: words joined, marks added, every scheme point kept', () => {
    const merged = layoutLocally(three(), 'merge (a) and (b)')!;
    expect(merged.parts).toHaveLength(2);
    expect(merged.parts[0].text.en).toBe('State A. Explain B.');
    expect(merged.parts[0].marks).toBe(5);
    expect(merged.parts[0].scheme.groups.flatMap((g) => g.points.map((p) => p.text.en))).toEqual(['State A. point', 'Explain B. point']);
    expect(total(merged)).toBe(9);
    // Two sub-parts merged leave one: the part is that task.
    expect(layoutLocally(nested(), 'combine (b)(i) and (b)(ii)')!.parts[1]).toMatchObject({ text: bi('Define D. Explain E.'), marks: 3, subParts: [] });
    // A part holding sub-parts merged with another: the writer's.
    expect(layoutLocally(nested(), 'merge (a) and (b)')).toBeUndefined();
  });

  it('nest parts as (i), (ii) of one part, and open them out again', () => {
    const grouped = layoutLocally(three(), 'make (b) and (c) into (i) and (ii)')!;
    expect(shape(grouped)).toEqual([{ label: '(a)', marks: 2 }, { label: '(b)(i)', marks: 3 }, { label: '(b)(ii)', marks: 4 }]);
    expect(outline(layoutLocally(three(), 'make it one part with (i), (ii) and (iii)')!).map((i) => i.label)).toEqual(['(a)(i)', '(a)(ii)', '(a)(iii)']);
    // And back: (i), (ii) → (b), (c), the same words and marks.
    expect(layoutLocally(grouped, 'no (i)(ii)')).toEqual(three());
    expect(shape(layoutLocally(nested(), 'make it (a), (b) and (c) only')!)).toEqual([{ label: '(a)', marks: 2 }, { label: '(b)', marks: 1 }, { label: '(c)', marks: 2 }]);
  });

  it('every step made here keeps the total, except remove (which takes the removed marks)', () => {
    for (const words of ['swap (a) and (b)', 'move (c) before (a)', 'merge (b) and (c)', 'make (a) and (b) into (i) and (ii)', 'reorder as (b), (c), (a)']) {
      expect([words, total(layoutLocally(three(), words)!)]).toEqual([words, 9]);
    }
    expect(total(layoutLocally(three(), 'remove (b)')!)).toBe(6);
  });

  it('an outline names each place by its first words, so a swap of two 2-mark parts still shows', () => {
    const two: LqDraft = { stem: bi('x'), parts: [leaf('Define legal entity for a firm in Hong Kong.', 2), leaf('Compare.', 2)] };
    expect(outline(two)).toEqual([{ label: '(a)', marks: 2, words: 'Define legal entity for a firm…' }, { label: '(b)', marks: 2, words: 'Compare.' }]);
    expect(sameOutline(outline(two), outline(layoutLocally(two, 'swap (a) and (b)')!))).toBe(false);
  });

  it('one plain part prints under the stem: its outline is the whole task', () => {
    expect(outline(layoutLocally(three(), 'remove (b) and (c)')!)).toEqual([{ label: '', marks: 2, words: 'State A.' }]);
  });
});

describe('layout changes the writer makes, told what to end with', () => {
  it('one part\'s new marks: the total follows, the layout target names it; "(b) 4 marks" is not 4 in all', () => {
    expect(readLayoutEdit('make (b) 4 marks', three())).toEqual({ kind: 'marks', ref: { part: 1 }, marks: 4 });
    expect(layoutLocally(three(), 'make (b) 4 marks')).toBeUndefined();
    expect(changeSize('make (b) 4 marks', three())).toEqual({ marks: { min: 10, max: 10 }, parts: { min: 3, max: 3 } });
    expect(changeSize('give (b)(ii) 3 marks', nested())).toEqual({ marks: { min: 6, max: 6 }, parts: { min: 2, max: 2 } });
    expect(changeSize('make it 8 marks', three())).toEqual({ marks: { min: 8, max: 8 }, parts: { min: 3, max: 3 } });
    const payload = JSON.parse(buildDraftRequest(change('make (b) 4 marks', three()), null, preset, signal()).turns[0].content);
    expect(payload).toMatchObject({ totalMarks: 10, numberOfParts: 3, layoutTarget: ['(a) 2 marks', '(b) 4 marks', '(c) 4 marks'] });
  });

  it('split a part: into two parts adds one, into (i) and (ii) keeps the count; the total stays', () => {
    expect(layoutLocally(three(), 'split (c) into two parts')).toBeUndefined();
    expect(changeSize('split (c) into two parts', three())).toEqual({ marks: { min: 9, max: 9 }, parts: { min: 4, max: 4 } });
    expect(changeSize('split (c) into (i) and (ii)', three())).toEqual({ marks: { min: 9, max: 9 }, parts: { min: 3, max: 3 } });
  });

  it('add a part: one more, the total left to the writer', () => {
    expect(layoutLocally(three(), 'add a part (d) on the price of bread')).toBeUndefined();
    expect(changeSize('add a part (d) on the price of bread', three())).toEqual({ parts: { min: 4, max: 4 } });
    expect(changeSize('add another part', three())).toEqual({ parts: { min: 4, max: 4 } });
  });

  it('a layout with more ("swap (a) and (b) and make (b) harder"): the writer gets the layout it must end with, and a reply that misses it is noted', async () => {
    const words = 'swap (a) and (b) and make (b) harder';
    expect(layoutLocally(three(), words)).toBeUndefined();
    expect(layoutTarget(words, three())).toEqual([{ label: '(a)', marks: 3 }, { label: '(b)', marks: 2 }, { label: '(c)', marks: 4 }]);
    const req = buildDraftRequest(change(words, three()), null, preset, signal());
    expect(JSON.parse(req.turns[0].content)).toMatchObject({ layoutTarget: ['(a) 3 marks', '(b) 2 marks', '(c) 4 marks'], totalMarks: 9, numberOfParts: 3 });
    expect(req.system).toContain('`layoutTarget`, when given, is the layout the question must end with');
    // The writer swapped them: no note. It did not: a note, never hidden.
    const swapped = applyLayoutEdit(three(), readLayoutEdit('swap (a) and (b)', three())!)!;
    const good = await draftLongQuestion(change(words, three()), { client: scriptedClient([JSON.stringify(swapped)]), preset, glossary: null }, { corpus: null }, signal());
    expect(good.ok && good.notes).toEqual([]);
    const missed = await draftLongQuestion(change(words, three()), { client: scriptedClient([JSON.stringify(three())]), preset, glossary: null }, { corpus: null }, signal());
    expect(missed.ok && missed.notes.map((n) => n.code)).toEqual(['parts']);
  });

  it('a verb takes the labels of its own clause: "remove (c) and make (b) harder" removes (c) only', () => {
    expect(layoutTarget('remove (c) and make (b) harder', three())).toEqual([{ label: '(a)', marks: 2 }, { label: '(b)', marks: 3 }]);
    expect(changeSize('remove (c) and make (b) harder', three())).toEqual({ marks: { min: 5, max: 5 }, parts: { min: 2, max: 2 } });
  });

  it('"merge (a) and (b) into one part" leaves (c): the layout read wins over "one part" in the words', () => {
    expect(changeSize('merge (a) and (b) into one part', three())).toEqual({ marks: { min: 9, max: 9 }, parts: { min: 2, max: 2 } });
  });
});
