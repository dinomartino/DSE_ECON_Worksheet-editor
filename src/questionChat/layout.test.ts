import { describe, expect, it } from 'vitest';
import { createParagraphBlock } from '@/model/factories';
import { plain } from '@/model/text';
import type { BiText, ContentBlock, QuestionPart, QuestionSubPart, StructuredQuestion } from '@/model/types';
import type { MarkScheme } from '@/model/markSchemeTypes';
import { applyQuestionLayout, questionOutline, readQuestionLayout, type LayoutMade } from './layout';

/**
 * k-0970 (u-uepu): a long question already on the paper changes its layout from the ✦ Write chat,
 * made on the computer. The teacher's case (u-5btv): "Q6" came out as an empty (a) over (i) Define
 * 'legal entity' and (ii) an advantage and a disadvantage; "make it (a) and (b) only" must give
 * plain (a) and (b), each with its own words, marks, marking scheme and answer lines.
 */

const bi = (en: string, zh = ''): BiText => ({ en: en ? [{ text: en }] : [], zh: zh ? [{ text: zh }] : [] });
const para = (en: string, zh = ''): ContentBlock => ({ ...createParagraphBlock(bi(en, zh)), id: `b-${en.slice(0, 6)}` });
const scheme = (id: string, ...marks: number[]): MarkScheme => ({
  routes: [{ id: `r${id}`, groups: [{ id: `g${id}`, points: marks.map((m, i) => ({ id: `${id}${i}`, text: bi(`point ${id}${i}`), marks: m })) }] }],
});
const leafPart = (id: string, words: string, marks: number, more: Partial<QuestionPart> = {}): QuestionPart => ({ id, blocks: [para(words)], marks, ...more });
const sub = (id: string, words: string, marks: number | undefined, more: Partial<QuestionSubPart> = {}): QuestionSubPart => ({ id, blocks: [para(words)], ...(marks === undefined ? {} : { marks }), ...more });

/** The teacher's Q6 as ✦ Write drafted it: an empty (a) over (i) and (ii). */
function legalEntity(): StructuredQuestion {
  return {
    id: 'Q6',
    type: 'structured',
    blocks: [para('Mr Chan plans to set up a limited company.')],
    parts: [
      {
        id: 'PA',
        blocks: [createParagraphBlock()],
        answerSpace: 2,
        subParts: [
          sub('S1', "Define 'legal entity'.", 2, { scheme: scheme('d', 1, 1), answerSpace: 3, answer: bi('A body recognised by law.') }),
          sub('S2', 'Explain ONE advantage and ONE disadvantage of a limited company.', 4, { scheme: scheme('e', 2, 2), answerSpace: 6, tags: ['B4'] }),
        ],
      },
    ],
  };
}

/** Three plain parts. */
function threeParts(more: Partial<Record<'a' | 'b' | 'c', Partial<QuestionPart>>> = {}): StructuredQuestion {
  return {
    id: 'Q7',
    type: 'structured',
    blocks: [para('A rent ceiling is set below the equilibrium rent.')],
    parts: [
      leafPart('PA', 'Draw a diagram of the rent ceiling.', 3, { scheme: scheme('a', 1, 1, 1), answerSpace: 4, ...more.a }),
      leafPart('PB', 'Explain why a shortage arises.', 2, { scheme: scheme('b', 2), answerSpace: 3, answer: bi('Qd exceeds Qs.'), ...more.b }),
      leafPart('PC', 'Explain ONE effect on landlords.', 2, { scheme: scheme('c', 1, 1), answerSpace: 3, answer: bi('Less upkeep.'), ...more.c }),
    ],
  };
}

const made = (q: StructuredQuestion, text: string): LayoutMade | undefined => {
  const step = readQuestionLayout(text, q);
  expect(step, `"${text}" reads as a layout step`).toBeDefined();
  return applyQuestionLayout(q, step!);
};
const ok = (q: StructuredQuestion, text: string): StructuredQuestion => {
  const out = made(q, text);
  expect(out?.ok, `"${text}" is made`).toBe(true);
  return (out as { ok: true; question: StructuredQuestion }).question;
};
const words = (blocks: readonly ContentBlock[] | undefined) => (blocks ?? []).map((b) => (b.kind === 'paragraph' ? plain(b.text.en) : `[${b.kind}]`)).join(' | ');
const labels = (q: StructuredQuestion) => questionOutline(q).map((i) => `${i.label} ${i.marks}`);

describe("the teacher's Q6: an empty (a) over (i) and (ii), opened out", () => {
  for (const text of ['Q6: make it (a) and (b) only', 'make it a and b only', 'no (i)(ii) please', 'I want (a) and (b) instead of (i) and (ii)', '第6題：只要 (a) 同 (b)']) {
    it(`"${text}" gives plain (a) and (b), words, marks, schemes and answer lines with them`, () => {
      const q = ok(legalEntity(), text);
      expect(labels(q)).toEqual(['(a) 2', '(b) 4']);
      expect(q.parts.map((p) => p.id)).toEqual(['S1', 'S2']);
      expect(words(q.parts[0].blocks)).toBe("Define 'legal entity'.");
      expect(q.parts[0].scheme).toEqual(scheme('d', 1, 1));
      expect(q.parts[1].scheme).toEqual(scheme('e', 2, 2));
      expect(plain(q.parts[0].answer?.en)).toBe('A body recognised by law.');
      expect(q.parts[1].tags).toEqual(['B4']);
      // The teacher's own answer lines (k-0972): each part's kept, the group's after the last.
      expect(q.parts.map((p) => p.answerSpace)).toEqual([3, 8]);
      expect(q.parts.every((p) => !p.subParts?.length && !p.blocksBefore)).toBe(true);
      expect(q.blocks).toEqual(legalEntity().blocks);
    });
  }

  it('a group with a lead-in of its own keeps it, printed above the first part', () => {
    const q0 = legalEntity();
    q0.parts[0] = { ...q0.parts[0], blocks: [para('Refer to the case above.')] };
    const q = ok(q0, 'Q6: make it (a) and (b) only');
    expect(words(q.parts[0].blocksBefore)).toBe('Refer to the case above.');
    expect(words(q.parts[0].blocks)).toBe("Define 'legal entity'.");
  });

  it('sub-parts that share one marks label are not guessed apart', () => {
    const q0 = legalEntity();
    q0.parts[0] = { ...q0.parts[0], marks: 6, subParts: q0.parts[0].subParts!.map((s) => ({ ...s, marks: undefined })) };
    expect(made(q0, 'make it (a) and (b) only')).toEqual({ ok: false, why: 'shared' });
  });

  it('"only (a), (b) and (c)" when opening out makes two is not this', () => {
    expect(readQuestionLayout('make it (a), (b) and (c) only', legalEntity())).toBeUndefined();
  });

  it('the card shows each place with its marks and first words', () => {
    expect(questionOutline(legalEntity())).toEqual([
      { label: '(a)(i)', marks: 2, words: "Define 'legal entity'." },
      { label: '(a)(ii)', marks: 4, words: 'Explain ONE advantage and ONE disadvantage…' },
    ]);
  });
});

describe('the other layout steps on a paper question', () => {
  it('"merge (b) and (c)": one part, words in order, marks, schemes, answers and answer lines added up', () => {
    const q = ok(threeParts(), 'Q7: merge (b) and (c)');
    expect(labels(q)).toEqual(['(a) 3', '(b) 4']);
    const b = q.parts[1];
    expect(b.id).toBe('PB');
    expect(words(b.blocks)).toBe('Explain why a shortage arises. | Explain ONE effect on landlords.');
    expect(b.scheme?.routes[0].groups.map((g) => g.id)).toEqual(['gb', 'gc']);
    expect(b.answerSpace).toBe(6);
    expect(plain(b.answer?.en)).toBe('Qd exceeds Qs. Less upkeep.');
  });

  it('schemes with levels are not joined', () => {
    const levels: MarkScheme = { ...scheme('c', 1, 1), levels: [{ id: 'L1', min: 1, max: 2, descriptor: bi('basic') }] };
    expect(made(threeParts({ c: { scheme: levels } }), 'merge (b) and (c)')).toEqual({ ok: false, why: 'scheme' });
  });

  it('"move (c) before (b)": the part goes with its lead-in, scheme and answer lines', () => {
    const q = ok(threeParts({ c: { blocksBefore: [para('Suppose the ceiling is removed.')] } }), 'move (c) before (b)');
    expect(q.parts.map((p) => p.id)).toEqual(['PA', 'PC', 'PB']);
    expect(words(q.parts[1].blocksBefore)).toBe('Suppose the ceiling is removed.');
    expect(q.parts[1].answerSpace).toBe(3);
  });

  it('"swap (a) and (c)", "put (c) first", "order (c), (a), (b)", "remove (b)"', () => {
    expect(ok(threeParts(), 'swap (a) and (c)').parts.map((p) => p.id)).toEqual(['PC', 'PB', 'PA']);
    expect(ok(threeParts(), 'put (c) first').parts.map((p) => p.id)).toEqual(['PC', 'PA', 'PB']);
    expect(ok(threeParts(), 'order (c), (a), (b)').parts.map((p) => p.id)).toEqual(['PC', 'PA', 'PB']);
    expect(ok(threeParts(), 'remove (b)').parts.map((p) => p.id)).toEqual(['PA', 'PC']);
  });

  it('"make (b) and (c) into (i) and (ii)": one part over two sub-parts, each keeping its own', () => {
    const q = ok(threeParts(), 'make (b) and (c) into (i) and (ii)');
    expect(labels(q)).toEqual(['(a) 3', '(b)(i) 2', '(b)(ii) 2']);
    expect(q.parts[1].subParts!.map((s) => [s.id, s.answerSpace, s.scheme?.routes[0].groups[0].id])).toEqual([
      ['PB', 3, 'gb'],
      ['PC', 3, 'gc'],
    ]);
  });

  it('removing one of two sub-parts leaves a plain part: lead-in, then its words; the answer lines added', () => {
    const q0 = legalEntity();
    q0.parts[0] = { ...q0.parts[0], blocks: [para('Refer to the case above.')] };
    const q = ok(q0, 'remove (a)(i)');
    expect(labels(q)).toEqual(['(a) 4']);
    expect(words(q.parts[0].blocks)).toBe('Refer to the case above. | Explain ONE advantage and ONE disadvantage of a limited company.');
    expect(q.parts[0].answerSpace).toBe(8);
    expect(q.parts[0].scheme).toEqual(scheme('e', 2, 2));
    expect(q.parts[0].id).toBe('PA');
  });

  it('new marks ("(a) 3 marks, (b) 5") are Modify\'s, as before: it changes the marking points\' marks with them', () => {
    expect(readQuestionLayout('Q7: (a) 3 marks, (b) 5', threeParts())).toBeUndefined();
    expect(readQuestionLayout('give (b) 4 marks', threeParts())).toBeUndefined();
  });

  it('places in two lists, or more than five parts, are said, not guessed', () => {
    const q0 = threeParts();
    q0.parts[2] = { ...q0.parts[2], marks: undefined, subParts: [sub('X1', 'one', 1), sub('X2', 'two', 1)] };
    expect(made(q0, 'swap (a) and (c)(ii)')).toEqual({ ok: false, why: 'cross' });
    expect(made(q0, 'merge (b) and (c)')).toEqual({ ok: false, why: 'group' });
  });

  it('a step that changes nothing is said so', () => {
    expect(made(threeParts(), 'put (a) first')).toBeUndefined();
  });
});

describe('what is not a layout step made here', () => {
  for (const text of ['make (b) harder', 'Q7: merge (b) and (c) and make it harder', 'split (a) into (i) and (ii)', 'add a part on landlords', 'rewrite (b)', '改淺啲']) {
    it(`"${text}"`, () => {
      expect(readQuestionLayout(text, threeParts())).toBeUndefined();
    });
  }

  it('a question with no parts', () => {
    expect(readQuestionLayout('make it (a) and (b) only', { ...threeParts(), parts: [] })).toBeUndefined();
  });
});
