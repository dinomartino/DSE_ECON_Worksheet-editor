import { describe, expect, it } from 'vitest';
import type { McqDraft } from '@/generate/types';
import { changedSlots, keepNote, keeps, mayChange, unasked } from './keep';

/** k-0964 C: a change of named parts keeps the rest word for word (PROPOSAL.md § C, u-jaon). */

const bi = (en: string, zh = '') => ({ en, zh });
const BEFORE: McqDraft = {
  kind: 'mcq',
  stem: bi('Used plastic bottles collected for recycling are', '收集作回收的膠樽是'),
  statements: [],
  options: [bi('free goods.'), bi('public goods.'), bi('economic goods.'), bi('producer goods only if they are sold at a positive price.')],
  answerIndex: 2,
  explanation: bi('People are willing to incur a cost to collect them. Option D is wrong because whether a good is a producer good depends on its use.'),
};
const withOption = (d: McqDraft, at: number, en: string): McqDraft => ({ ...d, options: d.options.map((o, i) => (i === at ? bi(en, o.zh) : o)) });

describe('what a change may touch', () => {
  it('no parts, or parts that run through every field (numbers, language, diagram, table), keep nothing', () => {
    expect(keeps(undefined)).toBe(false);
    expect(keeps({ parts: [] })).toBe(false);
    for (const part of ['numbers', 'language', 'diagram', 'table'] as const) expect(keeps({ parts: ['options', part] })).toBe(false);
    expect(keeps({ parts: ['options'], options: [3] })).toBe(true);
  });

  it('options by letter; the key follows a changed stem, statements or options; the explanation follows anything', () => {
    const optionD = { parts: ['options'] as const, options: [3] };
    expect(mayChange({ kind: 'option', at: 3 }, optionD)).toBe(true);
    expect(mayChange({ kind: 'option', at: 0 }, optionD)).toBe(false);
    expect(mayChange({ kind: 'option', at: 0 }, { parts: ['options'] })).toBe(true);
    expect(mayChange({ kind: 'stem' }, optionD)).toBe(false);
    expect(mayChange({ kind: 'answer' }, optionD)).toBe(true);
    expect(mayChange({ kind: 'answer' }, { parts: ['explanation'] })).toBe(false);
    expect(mayChange({ kind: 'answer' }, { parts: ['stem'] })).toBe(true);
    expect(mayChange({ kind: 'explanation' }, { parts: ['stem'] })).toBe(true);
    expect(mayChange({ kind: 'statement', at: 1 }, { parts: ['statements'] })).toBe(true);
    expect(mayChange({ kind: 'statement', at: 1 }, optionD)).toBe(false);
  });
});

describe('the keep check', () => {
  it('names every slot whose words or key differ, on the sides written; spacing alone is no change', () => {
    const after = { ...withOption(BEFORE, 3, 'producer goods because they directly satisfy human wants.'), stem: bi('Used  plastic bottles collected for recycling are ', '收集作回收的膠樽是') };
    expect(changedSlots(BEFORE, after, ['en', 'zh'])).toEqual([{ kind: 'option', at: 3 }]);
    // The live run (k-0964 C): the 中文 lost its spaces around numbers. Not a change.
    const spaced = { ...BEFORE, stem: bi(BEFORE.stem.en, '一間茶餐廳把奶茶的價格由 $20 提高至 $25') };
    expect(changedSlots(spaced, { ...spaced, stem: bi(BEFORE.stem.en, '一間茶餐廳把奶茶的價格由$20提高至$25') }, ['en', 'zh'])).toEqual([]);
    const zhOnly = { ...BEFORE, stem: bi(BEFORE.stem.en, '回收的膠樽是') };
    expect(changedSlots(BEFORE, zhOnly, ['en'])).toEqual([]);
    expect(changedSlots(BEFORE, zhOnly, ['en', 'zh'])).toEqual([{ kind: 'stem' }]);
    const moved = { ...BEFORE, answerIndex: 1, options: BEFORE.options.slice(0, 3), explanation: bi('New reasons.') };
    expect(changedSlots(BEFORE, moved, ['en'])).toEqual([{ kind: 'option', at: 3 }, { kind: 'answer' }, { kind: 'explanation' }]);
  });

  it('"rethink option D" that also rewrote the stem and option A: those two are unasked; D and its explanation line are not', () => {
    const after = { ...withOption(withOption(BEFORE, 3, 'producer goods because they satisfy wants.'), 0, 'free goods since nobody pays.'), stem: bi('Bottles collected for recycling are'), explanation: bi('Changed.') };
    expect(unasked(BEFORE, after, ['en'], { parts: ['options'], options: [3] })).toEqual([{ kind: 'stem' }, { kind: 'option', at: 0 }]);
    expect(unasked(BEFORE, after, ['en'], { parts: ['language'] })).toEqual([]);
    expect(unasked(BEFORE, after, ['en'], undefined)).toEqual([]);
  });

  it('the second ask names what to put back, in English', () => {
    expect(keepNote([{ kind: 'stem' }, { kind: 'option', at: 0 }, { kind: 'statement', at: 1 }, { kind: 'answer' }])).toBe(
      'Your last version also changed the stem, option A, statement (2) and the key, which the teacher did not ask for. Copy those from "draft" exactly, word for word, in every language, and change only what the note asks.',
    );
  });
});
