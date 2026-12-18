import { describe, expect, it } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { createParagraphBlock } from '@/model/factories';
import type { MarkScheme } from '@/model/markSchemeTypes';
import { plain } from '@/model/text';
import type { BiText, StructuredQuestion } from '@/model/types';
import { scriptedClient } from '@/translate/testKit';
import { questionOutline } from './layout';
import { readSplit, shareLines, splitBlocked, splitOnce, SPLIT_MARKER } from './split';

/**
 * k-0970 (u-uepu): "split (a) into (i) and (ii)" on a paper LQ. The AI words the new tasks and
 * says which marking points each earns; the points move exactly as written, the answer lines are
 * shared out by marks with the teacher's total kept (k-0972), the part's figures stay with it.
 */

const bi = (en: string, zh = ''): BiText => ({ en: en ? [{ text: en }] : [], zh: zh ? [{ text: zh }] : [] });
const scheme: MarkScheme = {
  routes: [{ id: 'r', groups: [{ id: 'g', points: [{ id: 'x1', text: bi('Definition'), marks: 2 }, { id: 'x2', text: bi('Advantage'), marks: 2 }, { id: 'x3', text: bi('Disadvantage'), marks: 2 }] }] }],
};

function q(): StructuredQuestion {
  return {
    id: 'Q6',
    type: 'structured',
    blocks: [createParagraphBlock(bi('Mr Chan plans to set up a limited company.'))],
    parts: [
      {
        id: 'PA',
        blocks: [createParagraphBlock(bi("Define 'legal entity' and explain ONE advantage and ONE disadvantage of a limited company.")), { kind: 'image', id: 'IMG', src: 'data:image/png;base64,AA', alt: bi('logo') } as never],
        marks: 6,
        scheme,
        answerSpace: 9,
        answer: bi('A legal entity is…'),
        tags: ['B4'],
      },
      { id: 'PB', blocks: [createParagraphBlock(bi('Explain ONE source of finance.'))], marks: 2 },
    ],
  };
}

const reply = (tasks: Array<{ en: string; marks: number; points: string[] }>, lead = '') =>
  JSON.stringify({ lead: { en: lead, zh: '' }, tasks: tasks.map((t) => ({ text: { en: t.en, zh: '' }, marks: t.marks, points: t.points, answer: { en: '', zh: '' } })), summary: { en: 'Split (a).', zh: '分拆了 (a)。' } });
const deps = (replies: string[]) => {
  const client = scriptedClient(replies);
  return { client, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } };
};
const signal = new AbortController().signal;

describe('reading a split', () => {
  it('"split (a) into (i) and (ii)": two sub-parts; "into three parts": parts of their own', () => {
    expect(readSplit('Q6: split (a) into (i) and (ii)', q())).toEqual({ ref: { part: 0 }, into: 'subParts', count: 2 });
    expect(readSplit('split (a) into (i), (ii) and (iii)', q())).toEqual({ ref: { part: 0 }, into: 'subParts', count: 3 });
    expect(readSplit('split (a) into two parts', q())).toEqual({ ref: { part: 0 }, into: 'parts', count: 2 });
    expect(readSplit('split (b) into two sub-parts', q())).toEqual({ ref: { part: 1 }, into: 'subParts', count: 2 });
    expect(readSplit('make (b) harder', q())).toBeUndefined();
    expect(readSplit('split (e) into (i) and (ii)', q())).toBeUndefined();
  });

  it('too many places, or a scheme with levels, is said before any request', () => {
    const five: StructuredQuestion = { ...q(), parts: [...q().parts, ...q().parts.slice(1), ...q().parts.slice(1), ...q().parts.slice(1)] };
    expect(splitBlocked(five, readSplit('split (a) into two parts', five)!)).toBe('size');
    const levels: StructuredQuestion = { ...q(), parts: [{ ...q().parts[0], scheme: { ...scheme, levels: [{ id: 'L', min: 1, max: 6, descriptor: bi('x') }] } }] };
    expect(splitBlocked(levels, readSplit('split (a) into (i) and (ii)', levels)!)).toBe('scheme');
  });
});

describe('answer lines shared out by marks', () => {
  it('the total kept, at least one each', () => {
    expect(shareLines(9, [2, 4])).toEqual([3, 6]);
    expect(shareLines(5, [1, 1, 1])).toEqual([2, 2, 1]);
    expect(shareLines(2, [1, 5])).toEqual([1, 1]);
    expect(shareLines(1, [1, 1])).toEqual([1, 0]);
  });
});

describe('the split, from the AI reply', () => {
  it('into (i) and (ii): new words, the points as written, lines by marks, figure and tags kept', async () => {
    const { client, deps: d } = deps([reply([{ en: "Define 'legal entity'.", marks: 2, points: ['p1'] }, { en: 'Explain ONE advantage and ONE disadvantage of a limited company.', marks: 4, points: ['p2', 'p3'] }])]);
    const made = await splitOnce(q(), readSplit('split (a) into (i) and (ii)', q())!, { message: 'split (a) into (i) and (ii)', history: [] }, ['en'], d, signal);
    expect(client.requests).toHaveLength(1);
    expect(client.requests[0].system).toContain(SPLIT_MARKER);
    const sent = JSON.parse(client.requests[0].turns[0].content);
    expect(sent.part.points.map((p: { id: string }) => p.id)).toEqual(['p1', 'p2', 'p3']);
    const a = made!.question.parts[0];
    expect(a.id).toBe('PA');
    expect(a.blocks.map((b) => b.kind)).toEqual(['image']);
    expect(a.subParts!.map((s) => [plain(s.blocks[0].kind === 'paragraph' ? s.blocks[0].text.en : []), s.marks, s.answerSpace, s.tags])).toEqual([
      ["Define 'legal entity'.", 2, 3, ['B4']],
      ['Explain ONE advantage and ONE disadvantage of a limited company.', 4, 6, ['B4']],
    ]);
    expect(a.subParts![0].scheme!.routes[0].groups[0].points.map((p) => p.id)).toEqual(['x1']);
    expect(a.subParts![1].scheme!.routes[0].groups[0].points).toEqual([scheme.routes[0].groups[0].points[1], scheme.routes[0].groups[0].points[2]]);
    expect(questionOutline(made!.question).map((i) => `${i.label} ${i.marks}`)).toEqual(['(a)(i) 2', '(a)(ii) 4', '(b) 2']);
    expect(made!.schemeOff).toEqual([]);
  });

  it('a reply that loses a marking point, or whose marks do not add up, is asked again', async () => {
    const bad = reply([{ en: 'One.', marks: 2, points: ['p1'] }, { en: 'Two.', marks: 4, points: ['p2'] }]);
    const off = reply([{ en: 'One.', marks: 3, points: ['p1'] }, { en: 'Two.', marks: 4, points: ['p2', 'p3'] }]);
    const good = reply([{ en: 'One.', marks: 1, points: ['p1'] }, { en: 'Two.', marks: 5, points: ['p2', 'p3'] }]);
    const first = deps([bad, good]);
    const made = await splitOnce(q(), readSplit('split (a) into (i) and (ii)', q())!, { message: 'split (a) into (i) and (ii)', history: [] }, ['en'], first.deps, signal);
    expect(first.client.requests).toHaveLength(2);
    // Points that add to 2 under a task worth 1: kept, and the card says to check them.
    expect(made!.schemeOff).toEqual(['(a)(i)', '(a)(ii)']);
    const second = deps([off, off]);
    expect(await splitOnce(q(), readSplit('split (a) into (i) and (ii)', q())!, { message: 'split (a)', history: [] }, ['en'], second.deps, signal)).toBeUndefined();
  });

  it('into two parts: (a) and (b), the old (b) now (c), the first keeping the part\'s id', async () => {
    const { deps: d } = deps([reply([{ en: "Define 'legal entity'.", marks: 2, points: ['p1'] }, { en: 'Explain ONE advantage and ONE disadvantage.', marks: 4, points: ['p2', 'p3'] }])]);
    const made = await splitOnce(q(), readSplit('split (a) into two parts', q())!, { message: 'split (a) into two parts', history: [] }, ['en'], d, signal);
    expect(made!.question.parts.map((p) => [p.id === 'PA' ? 'PA' : p.id === 'PB' ? 'PB' : 'new', p.marks, p.answerSpace])).toEqual([
      ['PA', 2, 3],
      ['new', 4, 6],
      ['PB', 2, undefined],
    ]);
    expect(made!.question.parts[0].blocks.map((b) => b.kind)).toEqual(['image', 'paragraph']);
  });
});
