import { describe, expect, it } from 'vitest';
import { createPart, createStructuredQuestion } from '@/model/factories';
import type { StructuredQuestion } from '@/model/types';
import { draftSize, partsOf, typedSize } from './size';
import type { LqExample } from './types';

/** A teacher's picked long question: `parts` parts (0 = the stem alone), `marks` in all. */
function picked(marks: number, parts: number): LqExample {
  const question = { ...createStructuredQuestion(), parts: Array.from({ length: parts }, () => createPart()) } as StructuredQuestion;
  return { id: `mine:d/${marks}-${parts}`, from: 'mine', label: 'x', question, marks };
}

describe('LQ size (u-28of)', () => {
  it('reads a size the teacher typed, in English or 中文, and nothing else', () => {
    expect(typedSize('one part, 3 marks')).toEqual({ marks: 3, parts: 1 });
    expect(typedSize('a 4-mark question on price ceilings')).toEqual({ marks: 4 });
    expect(typedSize('Two parts on externalities')).toEqual({ parts: 2 });
    expect(typedSize('no sub-questions please, 2 marks')).toEqual({ marks: 2, parts: 1 });
    expect(typedSize('寫一題3分的題目，不要分題')).toEqual({ marks: 3, parts: 1 });
    expect(typedSize('兩個分題，共六分')).toEqual({ marks: 6, parts: 2 });
    // Not a size: 分析, 分配, a percentage, a year, a price.
    expect(typedSize('分析最高限價的影響，分配效率')).toEqual({});
    expect(typedSize('a 20% tax in 2024 raised the price to $30')).toEqual({});
    expect(typedSize('price elasticity of demand')).toEqual({});
  });

  it('with ⚙ on Any, the picked references set the size: 2–3-mark questions with the stem alone → 2–3 marks, one part', () => {
    expect(draftSize('', {}, [picked(2, 0), picked(3, 0)])).toEqual({ marks: { min: 2, max: 3 }, parts: { min: 1, max: 1 } });
    expect(partsOf(picked(8, 3))).toBe(3);
  });

  it('no references and Any: no size at all, so the model fits the request (never 10 marks)', () => {
    expect(draftSize('explain a price ceiling', {}, [])).toEqual({});
  });

  it('⚙ wins over the references, and typed words win over both, marks and parts each on its own', () => {
    const refs = [picked(2, 0), picked(3, 0)];
    expect(draftSize('', { marks: 8 }, refs)).toEqual({ marks: { min: 8, max: 8 }, parts: { min: 1, max: 1 } });
    expect(draftSize('', { marks: 8, parts: 3 }, refs)).toEqual({ marks: { min: 8, max: 8 }, parts: { min: 3, max: 3 } });
    expect(draftSize('one part, 4 marks', { marks: 8, parts: 3 }, refs)).toEqual({ marks: { min: 4, max: 4 }, parts: { min: 1, max: 1 } });
    expect(draftSize('6 marks', {}, refs)).toEqual({ marks: { min: 6, max: 6 }, parts: { min: 1, max: 1 } });
  });
});
