import { describe, expect, it } from 'vitest';
import { INVENTED, studioDraft } from '@/questionStudio/fixtures';
import type { StudioDraft } from '@/questionStudio/types';
import { groupSlots, reviewOf, runsOf, scopeOfAsk } from './reviewModel';

/** k-0964 C: what an AI change of a draft shows for review (PROPOSAL.md mock 3). */

const A = INVENTED[0];
const before = studioDraft('v1');
const after = (over: Partial<StudioDraft['draft']>): StudioDraft => ({ ...studioDraft('v2'), draft: { ...before.draft, ...over } });
const newD = { en: 'perfectly elastic.', zh: '完全富有價格彈性。' };
const ASK = { kind: 'change' as const, text: 'rethink option D', parts: ['options'], options: [3] };

describe('the review of a change', () => {
  it('"rethink option D": option D and the explanation changed, the rest named as unchanged with the key', () => {
    const model = reviewOf(before, after({ options: [...A.options.slice(0, 3), newD], explanation: { en: `${A.explanation.en} More.`, zh: A.explanation.zh } }), ASK, ['en', 'zh']);
    expect(model.changed.map((r) => r.slot)).toEqual([{ kind: 'option', at: 3 }, { kind: 'explanation' }]);
    expect(model.changed[0].sides).toEqual([
      { side: 'en', before: A.options[3].en, after: newD.en },
      { side: 'zh', before: A.options[3].zh, after: newD.zh },
    ]);
    expect(model.unchanged).toEqual([{ kind: 'stem' }, { kind: 'option', at: 0 }, { kind: 'option', at: 1 }, { kind: 'option', at: 2 }, { kind: 'answer' }]);
    expect(model.notAsked).toEqual([]);
    expect(model.key).toBe(A.answer);
  });

  it('a stem moved though only option D was asked: named as not asked; with no parts named, nothing is', () => {
    const moved = after({ stem: { en: `In Hong Kong, ${A.stem.en}`, zh: A.stem.zh }, options: [...A.options.slice(0, 3), newD] });
    expect(reviewOf(before, moved, ASK, ['en', 'zh']).notAsked).toEqual([{ kind: 'stem' }]);
    expect(reviewOf(before, moved, { kind: 'change', text: 'make it local' }, ['en', 'zh']).notAsked).toEqual([]);
    expect(reviewOf(before, moved, { kind: 'change', text: 'polish', parts: ['language'] }, ['en', 'zh']).notAsked).toEqual([]);
  });

  it('a moved key shows as letters, once; an English-only draft shows English only', () => {
    const model = reviewOf(before, after({ answerIndex: 0 }), ASK, ['en']);
    expect(model.changed).toEqual([{ slot: { kind: 'answer' }, sides: [{ side: 'en', before: 'ABCD'[A.answer], after: 'A' }] }]);
  });

  it('the ask as a keep scope: the parts it named, and its letters', () => {
    expect(scopeOfAsk(ASK)).toEqual({ parts: ['options'], options: [3] });
    expect(scopeOfAsk({ kind: 'change', text: 'x', parts: ['stem', 'nonsense'] })).toEqual({ parts: ['stem'] });
    expect(scopeOfAsk({ kind: 'harder' })).toBeUndefined();
  });

  it('places run together: options A–C, statements (1), (2)', () => {
    expect(groupSlots([{ kind: 'stem' }, { kind: 'option', at: 0 }, { kind: 'option', at: 1 }, { kind: 'option', at: 2 }, { kind: 'answer' }])).toEqual([
      { kind: 'stem', at: [] },
      { kind: 'option', at: [0, 1, 2] },
      { kind: 'answer', at: [] },
    ]);
    const letter = (i: number) => 'ABCD'[i];
    expect(runsOf([0, 1, 2], letter, ', ')).toBe('A–C');
    expect(runsOf([0, 2], letter, ', ')).toBe('A, C');
    expect(runsOf([0, 1, 3], letter, ', ')).toBe('A, B, D');
  });
});
