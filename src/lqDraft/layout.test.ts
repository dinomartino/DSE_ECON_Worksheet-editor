import { describe, expect, it } from 'vitest';
import { presetFor } from '@/ai/providers';
import { createParagraphBlock, createPart, createStructuredQuestion, createSubPart } from '@/model/factories';
import { createMarkGroup, createMarkPoint, createMarkRoute } from '@/model/markScheme';
import type { StructuredQuestion } from '@/model/types';
import { toRuns as runs } from '@/generate/validate';
import { scriptedClient } from '@/translate/testKit';
import { changeSize } from './change';
import { exampleParts, layoutAsked, layoutOnly, liftWrappers, orderedParts, shapeReply } from './layout';
import { layoutLocally as restructureLocally } from './layoutEdit';
import { buildDraftRequest } from './prompt';
import { draftLongQuestion } from './run';
import { draftSize, partsOf, typedSize } from './size';
import type { LqDraft, LqDraftRequest, LqExample } from './types';

/**
 * k-0970 (user u-yz6u, u-5btv: "i want it be only a and b but it genearte a empty (a) with (i)
 * and (ii)"). The teacher's request, the reference and the reply are the export's
 * (`Inbox/2026-12-18-studio-review-2026-12-18-1003.zip`), the reply's schemes cut to one point a
 * group where the count does not matter.
 */

const REQUEST =
  'Mimic this kind of question to create a new long question and asking about the difference between private limited company and partnership. And in the first subpart, we should ask student to define legal entity. Yeah, and the second question then asks about the difference between them, like maybe an advantage and disadvantage of why someone would want to set up a private limited company instead of a partnership.';
const CORRECTION = 'i want it be only a and b but it genearte a empty (a) with (i) and (ii)';

const bi = (en: string) => ({ en, zh: '' });
const none = bi('');
const pt = (en: string, marks: number) => ({ text: bi(en), marks, alternatives: [] });
const grp = (heading: string, points: ReturnType<typeof pt>[], each = 0, take = 0, max = 0) => ({ heading: bi(heading), each, take, max, points });

/** The export's reply: one part with no words over (i) Define 'legal entity' and (ii) an advantage and a disadvantage. */
function exportReply(): LqDraft {
  return {
    stem: bi('Mr. Lee and his business partner jointly operate a specialty coffee shop in Hong Kong in the form of a private limited company.'),
    parts: [
      {
        text: none,
        marks: 0,
        scheme: { groups: [] },
        subParts: [
          {
            text: bi("Define 'legal entity'."),
            marks: 2,
            scheme: { groups: [grp('', [pt('A legal entity means that a firm has its own legal identity independent of its owners, so it can own properties, engage in lawsuits and make contracts in its own name.', 2)])] },
          },
          {
            text: bi('Give ONE advantage and ONE disadvantage of setting up a private limited company instead of a partnership.'),
            marks: 2,
            scheme: {
              groups: [
                grp('Advantage of a private limited company over a partnership:', [pt('owners enjoy limited liability', 1), pt('higher business continuity', 1)], 1, 1, 1),
                grp('Disadvantage of a private limited company over a partnership:', [pt('higher profit tax rate', 1), pt('more complicated setup procedures', 1)], 1, 1, 1),
              ],
            },
          },
        ],
      },
    ],
  };
}

/** The same question as two plain parts: what the teacher wanted. */
function twoParts(): LqDraft {
  const [define, compare] = exportReply().parts[0].subParts;
  return { stem: exportReply().stem, parts: [define, compare].map((s) => ({ ...s, subParts: [] })) };
}

/** HKDSE 2025 Paper 2 Q2(b) as the bank holds the excerpt: one part with no words of its own over (i), (ii). */
function q2bExcerpt(): LqExample {
  const leaf = (en: string, marks: number) => ({
    ...createSubPart(),
    blocks: [createParagraphBlock({ en: runs(en), zh: runs('') })],
    marks,
    scheme: { routes: [{ ...createMarkRoute(), groups: [createMarkGroup([{ ...createMarkPoint(marks), text: { en: runs('A point.'), zh: runs('') } }])] }] },
  });
  const { marks: _m, ...part } = createPart();
  void _m;
  const question: StructuredQuestion = {
    ...createStructuredQuestion(),
    blocks: [createParagraphBlock({ en: runs('Miss Chan and her friends jointly operate a yoga studio in the form of a private limited company in Hong Kong.'), zh: runs('') })],
    parts: [{ ...part, blocks: [createParagraphBlock({ en: runs(''), zh: runs('') })], subParts: [leaf("Define 'limited liability'.", 2), leaf('Give TWO possible reasons why they chose to set up a private limited company instead of a public limited company.', 2)] }],
  };
  return { id: 'DSE2025/P2/Q2(b)', from: 'bank', label: 'HKDSE 2025 Paper 2 Q2(b)', question, marks: 4 };
}

const preset = presetFor('gemini');
const signal = () => new AbortController().signal;
const request = (over: Partial<LqDraftRequest> = {}): LqDraftRequest => ({ text: REQUEST, keyPoints: ['B.ownership'], sides: ['en'], examples: [], ...over });
const total = (d: LqDraft) => d.parts.reduce((n, p) => n + (p.subParts.length ? p.subParts.reduce((m, s) => m + s.marks, 0) : p.marks), 0);

describe('why the export drafted an empty (a) over (i), (ii)', () => {
  it('the Q2(b) excerpt counts as two parts, not one: it is (i) and (ii) under no words of their own', () => {
    expect(q2bExcerpt().question.parts).toHaveLength(1);
    expect(partsOf(q2bExcerpt())).toBe(2);
    expect(exampleParts(q2bExcerpt())).toHaveLength(2);
    // With a lead-in of its own the part stays one part holding its sub-parts.
    const worded = q2bExcerpt();
    worded.question.parts[0].blocks = [createParagraphBlock({ en: runs('Explain the differences in terms of'), zh: runs('') })];
    expect(partsOf(worded)).toBe(1);
  });

  it('the teacher\'s words told the layout in order: "the first subpart … the second question" = two parts', () => {
    expect(orderedParts(REQUEST)).toBe(2);
    expect(draftSize(REQUEST, {}, [q2bExcerpt()])).toEqual({ parts: { min: 2, max: 2 }, marks: { min: 4, max: 4 } });
    expect(orderedParts('第一個分題問定義，第二個分題比較兩者')).toBe(2);
    // A lone ordinal, or one that skips the first, tells no layout.
    expect(orderedParts('make the second question harder')).toBeUndefined();
    expect(orderedParts('the second and third parts')).toBeUndefined();
  });

  it('the write request says two parts and shows the excerpt as (a), (b), with no (i)', () => {
    const req = buildDraftRequest(request({ examples: [q2bExcerpt()], picked: 1, size: draftSize(REQUEST, {}, [q2bExcerpt()]) }), null, preset, signal());
    const payload = JSON.parse(req.turns[0].content);
    expect(payload.numberOfParts).toBe(2);
    expect(payload.layout).toBeUndefined();
    expect(payload.examples[0]).toMatchObject({ picked: true, parts: 2 });
    expect(payload.examples[0].en).toContain("(a) Define 'limited liability'. (2 marks)");
    expect(payload.examples[0].en).toContain('(b) Give TWO possible reasons');
    expect(payload.examples[0].en).not.toContain('(i)');
    expect(req.system).toContain('"the first sub-part … the second …" is parts (a) and (b), no (i), (ii)');
  });

  it('a reply that still wraps them is opened out: (a) and (b), each with its words, marks and scheme; no "no lead-in" note', async () => {
    const client = scriptedClient([JSON.stringify(exportReply())]);
    const out = await draftLongQuestion(request(), { client, preset, glossary: null }, { corpus: null }, signal());
    if (!out.ok) throw new Error('not ok');
    expect(out.draft).toEqual(twoParts());
    expect(total(out.draft)).toBe(4);
    expect(out.notes).toEqual([]);
  });

  it('(i) and (ii) asked by those labels: the wrapper stays', async () => {
    const client = scriptedClient([JSON.stringify(exportReply())]);
    const out = await draftLongQuestion(request({ text: 'one part with (i) define legal entity and (ii) an advantage and a disadvantage' }), { client, preset, glossary: null }, { corpus: null }, signal());
    if (!out.ok) throw new Error('not ok');
    expect(out.draft.parts).toHaveLength(1);
    expect(out.draft.parts[0].subParts).toHaveLength(2);
  });

  it('a part with a lead-in of its own keeps its sub-parts; a lift past five parts is not made', () => {
    const worded = exportReply();
    worded.parts[0].text = bi('Mr. Lee is choosing a form of ownership.');
    expect(liftWrappers(worded)).toBe(worded);
    const many: LqDraft = { ...exportReply(), parts: [exportReply().parts[0], exportReply().parts[0], exportReply().parts[0]] };
    expect(liftWrappers(many)).toBe(many);
  });
});

describe('the layout the words ask for', () => {
  it('parts (a), (b) only: the teacher\'s correction and the brief\'s follow-ups', () => {
    for (const words of [CORRECTION, 'make it (a) and (b) only', 'no (i)(ii)', 'only (a) and (b) please', 'change it to two parts (a) and (b) instead of (i) and (ii)', '不要 (i)(ii)', '只要 (a) 和 (b)', 'just a and b']) {
      expect([words, layoutAsked(words)]).toEqual([words, 'parts']);
    }
  });

  it('sub-parts (i), (ii) by their labels', () => {
    for (const words of ['make it one part with (i) and (ii)', 'split (b) into (i) and (ii)', 'use roman numerals']) expect([words, layoutAsked(words)]).toEqual([words, 'subParts']);
  });

  it('nothing said about the layout: the export\'s request, a country A and B, "no sub-parts" (a size: one part)', () => {
    for (const words of [REQUEST, 'Country A and B trade rice', 'make it harder', 'I actually want only subpart instead of a subpart']) expect([words, layoutAsked(words)]).toEqual([words, undefined]);
    expect(layoutAsked('no sub-parts, one part only')).toBeUndefined();
    expect(typedSize('no sub-parts, one part only').parts).toBe(1);
  });

  it('words that ask for the layout and nothing else', () => {
    for (const words of ['make it (a) and (b) only', 'no (i)(ii)', 'Change it to two parts (a) and (b) instead of (i) and (ii), please', '只要 (a) 和 (b)']) expect([words, layoutOnly(words)]).toEqual([words, true]);
    for (const words of [CORRECTION, 'make it (a) and (b) only and harder', 'no (i)(ii), and use a bakery instead']) expect([words, layoutOnly(words)]).toEqual([words, false]);
  });
});

describe('a follow-up restructures the draft (k-0970)', () => {
  it('"make it (a) and (b) only" on the empty (a): done here, (a) and (b), the marks still 4', () => {
    expect(restructureLocally(exportReply(), 'make it (a) and (b) only')).toEqual(twoParts());
    expect(restructureLocally(exportReply(), 'no (i)(ii)')).toEqual(twoParts());
    expect(total(restructureLocally(exportReply(), 'no (i)(ii)')!)).toBe(4);
  });

  it('left to the writer: more than the layout, a lead-in of its own, a count the lift does not meet, nothing to lift', () => {
    expect(restructureLocally(exportReply(), CORRECTION)).toBeUndefined();
    expect(restructureLocally(exportReply(), 'make it (a) and (b) only and harder')).toBeUndefined();
    const worded = exportReply();
    worded.parts[0].text = bi('Mr. Lee is choosing a form of ownership.');
    expect(restructureLocally(worded, 'make it (a) and (b) only')).toBeUndefined();
    expect(restructureLocally(exportReply(), 'only (a), (b) and (c)')).toBeUndefined();
    expect(restructureLocally(twoParts(), 'make it (a) and (b) only')).toBeUndefined();
  });

  it('the size a layout change asks the writer for: the parts it makes, the total kept', () => {
    expect(changeSize(CORRECTION, exportReply())).toEqual({ marks: { min: 4, max: 4 }, parts: { min: 2, max: 2 } });
    expect(changeSize('no (i)(ii)', exportReply())).toEqual({ marks: { min: 4, max: 4 }, parts: { min: 2, max: 2 } });
    expect(changeSize('make it one part with (i) and (ii)', twoParts())).toEqual({ marks: { min: 4, max: 4 }, parts: { min: 1, max: 1 } });
    expect(changeSize('no sub-parts, one part only', exportReply())).toEqual({ marks: { min: 4, max: 4 }, parts: { min: 1, max: 1 } });
  });

  it('the change request names the layout; the writer\'s reply is opened out if it still wraps', async () => {
    const change = request({ text: CORRECTION, edit: { question: exportReply(), how: 'change', parts: [] }, size: changeSize(CORRECTION, exportReply()) });
    const payload = JSON.parse(buildDraftRequest(change, null, preset, signal()).turns[0].content);
    expect(payload).toMatchObject({ layout: 'parts', numberOfParts: 2, totalMarks: 4 });
    expect(buildDraftRequest(change, null, preset, signal()).system).toContain('`layout`, when given, restructures the question');
    const client = scriptedClient([JSON.stringify(exportReply())]);
    const out = await draftLongQuestion(change, { client, preset, glossary: null }, { corpus: null }, signal());
    if (!out.ok) throw new Error('not ok');
    expect(out.draft).toEqual(twoParts());
    expect(out.notes).toEqual([]);
  });

  it('a change that says nothing of the layout keeps an (i), (ii) the teacher asked for before', () => {
    expect(shapeReply(exportReply(), { text: 'make it harder', edit: exportReply() })).toEqual(exportReply());
    expect(shapeReply(exportReply(), { text: 'make it harder', edit: twoParts() })).toEqual(twoParts());
  });
});
