import '@/registry';
import { describe, expect, it } from 'vitest';
import type { QuestionPart, SourceBlock, StructuredQuestion, TableBlock } from '@/model/types';
import { ferryDraft } from '@/test/drqFixture';
import { drqQuestion } from './build';
import { applyDrqEdit, editedDrq, parseDrqEdit } from './edit';
import { cameByLetter, cameThrough, draftOfPaper, looksLikeDrq, putInPaper } from './paper';
import type { DrqDraft, SourceDraft } from './types';

/** A DRQ on the paper changed in words (k-1058): read back as the teacher left it, and only the changed pieces put in. */

const OPTS = { answerSpace: true };
const edit = (over: Record<string, unknown[]>) => parseDrqEdit(JSON.stringify({ intro: [], facts: [], dropFacts: [], sources: [], dropSources: [], sourceOrder: [], parts: [], essay: [], dropParts: [], partOrder: [], ...over }))!;
const onPaper = (draft = ferryDraft()) => drqQuestion(draft, OPTS);
const para = (en: string, zh: string) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const sources = (q: StructuredQuestion) => q.blocks.filter((b): b is SourceBlock => b.kind === 'source');
/** The question with one part's words typed over by the teacher. */
const typed = (q: StructuredQuestion, i: number, en: string): StructuredQuestion => ({
  ...q,
  parts: q.parts.map((p, at): QuestionPart => (at === i ? { ...p, blocks: p.blocks.map((b, k) => (b.kind === 'paragraph' && k === p.blocks.length - 1 ? { ...b, text: { ...b.text, en: [{ text: en }] } } : b)) } : p)),
});
const change = (base: DrqDraft, over: Record<string, unknown[]>) => editedDrq(base, edit(over))!;

describe('the DRQ read back off the paper', () => {
  it('an untouched one is the draft itself, whatever its Sources are', () => {
    expect(draftOfPaper(onPaper(), ferryDraft())).toEqual(ferryDraft());
    const kinds: SourceDraft['kind'][] = ['lineChart', 'forum', 'stakeholders', 'picture'];
    const d = ferryDraft();
    d.sources = d.sources.map((s, i) => ({ ...s, kind: kinds[i], chart: ferryDraft().sources[1].chart, views: ferryDraft().sources[3].views, issue: { en: 'The fare', zh: '票價' } }));
    d.after = [{ ...d.parts[0] }];
    expect(draftOfPaper(onPaper(d), d)).toEqual(d);
  });

  it('what the teacher typed on the page is in it: a part, a cell, a caption, marks, the key, the essay', () => {
    let q = typed(onPaper(), 2, 'Refer to Source C. Explain why they still take the ferry.');
    const [a] = sources(q);
    const table = a.blocks[0] as TableBlock;
    const cells = table.rows[1].cells.map((c, i) => (i === 2 ? { ...c, text: para('26', '26') } : c));
    q = { ...q, blocks: q.blocks.map((b) => (b.id === a.id ? { ...a, label: para('Source A: The fare', '資料A：票價'), blocks: [{ ...table, rows: [table.rows[0], { ...table.rows[1], cells }] }] } : b)) };
    q.parts[1] = { ...q.parts[1], marks: 5 };
    const essay = q.parts[4];
    const [first, ...rest] = essay.scheme!.routes[0].groups;
    q.parts[4] = { ...essay, scheme: { ...essay.scheme!, routes: [{ ...essay.scheme!.routes[0], groups: [{ ...first, points: [{ ...first.points[0], text: para('Strategy 1: Every rider pays less (Source A)', '策略一：所有乘客少付票價（資料A）') }, ...first.points.slice(1)] }, ...rest] }] } };
    const read = draftOfPaper(q, ferryDraft())!;
    expect(read.parts[2].text.en).toMatch(/they still take the ferry/);
    expect(read.sources[0].caption).toEqual({ en: 'The fare', zh: '票價' });
    expect(read.sources[0].table[1][2]).toEqual({ en: '26', zh: '26' });
    expect(read.parts[1].marks).toBe(5);
    // What the page can't hold stays as the writer had it.
    expect(read.parts[2].needs).toEqual(ferryDraft().parts[2].needs);
    expect(read.facts).toEqual(ferryDraft().facts);
    expect(read.sources.slice(1)).toEqual(ferryDraft().sources.slice(1));
  });

  it('Sources or parts added or taken out by hand: not that DRQ any more', () => {
    const q = onPaper();
    expect(draftOfPaper({ ...q, parts: q.parts.slice(1) }, ferryDraft())).toBeNull();
    expect(draftOfPaper({ ...q, blocks: q.blocks.slice(0, -1) }, ferryDraft())).toBeNull();
    expect(looksLikeDrq(q, ferryDraft())).toBe(true);
    const other = ferryDraft();
    other.sources = other.sources.map((s) => ({ ...s, caption: { en: 'Other', zh: '其他' } }));
    expect(looksLikeDrq(onPaper(other), ferryDraft())).toBe(false);
  });
});

describe('a change put into the paper', () => {
  it('one part: its own words change, every other block is the paper’s own object, ids and all', () => {
    const q = onPaper();
    const base = draftOfPaper(q, ferryDraft())!;
    const { draft, came } = change(base, { parts: [{ at: 'c', part: { ...base.parts[2], text: { en: 'Explain why a villager still takes the ferry.', zh: '解釋村民為何仍乘搭渡輪。' } } }] });
    const out = putInPaper(q, draft, { base, came }, OPTS)!;
    expect(out.lost).toEqual([]);
    expect(out.question.blocks).toEqual(q.blocks);
    expect(out.question.parts.filter((_, i) => i !== 2)).toEqual(q.parts.filter((_, i) => i !== 2));
    const part = out.question.parts[2];
    expect(JSON.stringify(part.blocks)).toContain('a villager still takes the ferry');
    expect({ ...part, blocks: [] }).toEqual({ ...q.parts[2], blocks: [] });
    expect(part.blocks[0].id).toBe(q.parts[2].blocks[0].id);
  });

  it('what the teacher typed elsewhere stays; typed over in the changed piece, it is named', () => {
    const base = ferryDraft();
    const { draft, came } = change(base, { parts: [{ at: 'c', part: { ...base.parts[2], text: { en: 'New (c).', zh: '新的(c)。' } } }] });
    const elsewhere = typed(onPaper(), 0, 'Refer to Source A. My own words.');
    const kept = putInPaper(elsewhere, draft, { base, came }, OPTS)!;
    expect(kept.lost).toEqual([]);
    expect(JSON.stringify(kept.question.parts[0])).toContain('My own words');
    const same = typed(onPaper(), 2, 'Refer to Source C. My own words.');
    const over = putInPaper(same, draft, { base, came }, OPTS)!;
    expect(over.lost).toEqual(['(c)']);
    expect(JSON.stringify(over.question.parts[2])).not.toContain('My own words');
  });

  it('marks and a scheme change together; answer lines follow the marks', () => {
    const q = onPaper();
    const base = ferryDraft();
    const part = structuredClone(base.parts[2]);
    part.marks = 6;
    part.scheme.groups[0].points.push({ text: { en: 'Another point', zh: '另一點' }, marks: 2, alternatives: [] });
    const { draft, came } = change(base, { parts: [{ at: 'c', part }] });
    const now = putInPaper(q, draft, { base, came }, OPTS)!.question.parts[2];
    expect(now.marks).toBe(6);
    expect(now.scheme!.routes[0].groups[0].points).toHaveLength(3);
    expect(now.blocks).toEqual(q.parts[2].blocks);
    expect(now.answerSpace).toEqual(onPaper(draft).parts[2].answerSpace);
  });

  it('one figure of a table: the paper’s table with that cell; a Source of another kind keeps its place and id', () => {
    const q = onPaper();
    const base = ferryDraft();
    const table = structuredClone(base.sources[0]);
    table.table[1][2] = { en: '30', zh: '30' };
    const line: SourceDraft = { ...base.sources[1], kind: 'text', paragraphs: [{ en: 'Fewer people sail.', zh: '乘客減少。' }] };
    const { draft, came } = change(base, { sources: [table, line] });
    const [a, b, c] = sources(putInPaper(q, draft, { base, came }, OPTS)!.question);
    const [wasA, wasB, wasC] = sources(q);
    const [was, is] = [wasA.blocks[0] as TableBlock, a.blocks[0] as TableBlock];
    expect(is.id).toBe(was.id);
    expect(is.rows[0]).toEqual(was.rows[0]);
    expect(is.rows[1].cells.slice(0, 2)).toEqual(was.rows[1].cells.slice(0, 2));
    expect(is.rows[1].cells[2]).toEqual({ ...was.rows[1].cells[2], text: para('30', '30') });
    expect(b.id).toBe(wasB.id);
    expect(b.blocks.map((x) => x.kind)).toEqual(['paragraph']);
    expect(c).toEqual(wasC);
  });

  it('a Source taken out: the rest are the paper’s, lettered again, with every reference', () => {
    const base = ferryDraft();
    const b = { ...base.parts[1], sources: ['A'], needs: base.parts[1].needs.slice(0, 1) };
    const essay = { ...base.essay, sources: ['A', 'C', 'D'], criteria: base.essay.criteria.map((x) => ({ ...x, options: x.options.map((o) => ({ ...o, sources: o.sources.filter((l) => l !== 'B') })) })) };
    const { draft, came } = change(base, { dropSources: ['B'], parts: [{ at: 'b', part: b }], essay: [essay] });
    expect(came.sources).toEqual(['A', 'C', 'D']);
    const q = onPaper();
    const now = putInPaper(q, draft, { base, came }, OPTS)!.question;
    expect(sources(now).map((s) => s.id)).toEqual([0, 2, 3].map((i) => sources(q)[i].id));
    expect(JSON.stringify(sources(now)[1].label)).toContain('Source B: ');
    expect(JSON.stringify(now.parts[2].blocks)).toContain('Refer to Source B.');
    expect(draftOfPaper(now, draft)).toEqual(draft);
  });

  it('two changes one after the other go in as one', () => {
    const base = ferryDraft();
    const first = change(base, { dropParts: ['a'] });
    const second = change(first.draft, { parts: [{ at: 'b', part: { ...first.draft.parts[1], marks: 4, text: { en: 'New words.', zh: '新字句。' } } }] });
    const came = cameThrough(first.came, second.came);
    expect(came.parts).toEqual(['b', 'c', 'd', 'e']);
    const q = onPaper();
    const now = putInPaper(q, second.draft, { base, came }, OPTS)!.question;
    expect(now.parts.map((p) => p.id)).toEqual(q.parts.slice(1).map((p) => p.id));
    expect(draftOfPaper(now, second.draft)).toEqual(second.draft);
  });

  it('any version can go in by its letters, and back again', () => {
    const base = ferryDraft();
    const other = applyDrqEdit(base, edit({ dropParts: ['b'], intro: [{ en: 'Read these.', zh: '細閱資料。' }] }))!;
    const q = onPaper();
    const now = putInPaper(q, other, { base, came: cameByLetter(base, other) }, OPTS)!.question;
    expect(draftOfPaper(now, other)).toEqual(other);
    const back = putInPaper(now, base, { base: other, came: cameByLetter(other, base) }, OPTS)!.question;
    expect(draftOfPaper(back, base)).toEqual(base);
  });
});
