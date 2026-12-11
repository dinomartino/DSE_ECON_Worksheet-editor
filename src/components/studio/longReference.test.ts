import '@/registry';
import { describe, expect, it } from 'vitest';
import { choiceQuestion, docWith, partedQuestion } from '@/library/testKit';
import { bi } from '@/model/text';
import type { McqQuestion, StructuredQuestion, Worksheet } from '@/model/types';
import type { PastPaperItem } from '@/pastpapers/pack';
import { isLongRef, longItemOf, longKeyPoint, longReferenceOf, mineLongReference, paperEntries, paperName, typeIdOf } from './longReference';

/** References of either kind (k-0827, u-nv71): long questions from the bank, the teacher's papers and the open paper. */

const mc = { ...(choiceQuestion('Which good is scarce?', '哪種物品是稀少的？', ['A']) as McqQuestion), answerIndex: 1 };
const long: StructuredQuestion = { ...partedQuestion([{ tags: ['C.intervention'] }, { tags: ['C.ped'] }], undefined, 'A rent ceiling is set.'), id: 'lq1' };
long.parts[0].marks = 4;
long.parts[1].marks = 3;

function item(question: McqQuestion | StructuredQuestion): PastPaperItem {
  return { topicId: 'lq:intervention', docId: 'pp', question, source: { exam: 'HKDSE', year: 2018, paper: 2, number: 3, tag: 'DSE2018/P2/Q3' }, provenance: { en: 'HKDSE 2018 Paper 2 Q3', zh: '2018 文憑試 卷二 第3題' }, excerpt: { en: '', zh: '' }, searchText: '', marks: 7 } as unknown as PastPaperItem;
}

describe('long-question references', () => {
  it('a bank long question becomes an example the finder would give the same id; an MC one does not', () => {
    const made = longReferenceOf(item(long), 'HKDSE 2018 Paper 2 Q3');
    expect(made).toMatchObject({ example: { id: 'DSE2018/P2/Q3', from: 'bank', label: 'HKDSE 2018 Paper 2 Q3', marks: 7 }, keyPoint: 'C.intervention' });
    expect(made && isLongRef(made.example)).toBe(true);
    expect(longReferenceOf(item(mc), 'x')).toBeUndefined();
    expect(longKeyPoint(long)).toBe('C.intervention');
  });

  it('one of the teacher\'s own long questions: a copy, labelled with its paper and number', () => {
    const ws: Worksheet = { ...docWith([mc, long]), id: 'p1', name: 'Mock 2026', title: bi('Mock', '') };
    const made = mineLongReference(ws, long.id, 'Mock 2026 · Q2');
    expect(made?.example).toMatchObject({ id: 'mine:p1/lq1', from: 'mine', label: 'Mock 2026 · Q2', marks: 7 });
    expect(made?.example.question).not.toBe(long);
    expect(made?.item.docId).toBe('p1');
    expect(mineLongReference(ws, mc.id, 'x')).toBeUndefined();
    expect(longItemOf(made!.example).marks).toBe(7);
  });

  it('This paper lists the open paper\'s questions of one kind, numbered as they print, the ones being changed marked', () => {
    const second = { ...(choiceQuestion('Which is a free good?', '', ['A']) as McqQuestion), id: 'mc2' };
    const base = docWith([mc, long, second]);
    const ws: Worksheet = {
      ...base,
      name: '',
      title: bi('Uniform test', ''),
      layout: [...(base.layout ?? []), { kind: 'section', id: 's2', text: bi('Section B', ''), restartNumbering: true }],
      flow: [{ type: 'question', id: mc.id }, { type: 'question', id: long.id }, { type: 'layout', id: 's2' }, { type: 'question', id: second.id }],
    };
    const mcs = paperEntries(ws, 'mc', new Set(['mc2']));
    expect(mcs.map((e) => [e.number, e.label, e.excluded])).toEqual([
      [1, 'Uniform test · Q1', false],
      [1, 'Uniform test · Q1', true],
    ]);
    expect(mcs[0].excerpt.zh).toBe('哪種物品是稀少的？');
    const lqs = paperEntries(ws, 'lq');
    expect(lqs).toMatchObject([{ questionId: 'lq1', number: 2, marks: 7, excluded: false }]);
    expect(paperName({ name: ' ', title: bi('', '測驗') })).toBe('測驗');
    expect(typeIdOf('lq')).toBe('structured');
  });
});
