import { describe, expect, it } from 'vitest';
import { createPart, createStructuredQuestion } from '@/model/factories';
import { viewCodesOf } from '@/model/mcqView';
import { derivedTags } from '@/model/tagSlots';
import type { StructuredQuestion } from '@/model/types';
import { withLqTopicTag } from './pack';

/** A bank excerpt as the public pack files it: EDB codes per part (the topic's `syllabus`). */
function excerpt(partTags: string[][], questionTags: string[] = ['DSE2090/P2/Q4']): StructuredQuestion {
  const q = createStructuredQuestion();
  return { ...q, tags: questionTags, parts: partTags.map((tags) => ({ ...createPart(), tags })) };
}

describe('a bank long question says its LQ topic (k-0841)', () => {
  it('adds @lq: to each part whose shared codes do not say the topic alone', () => {
    const tax = withLqTopicTag(excerpt([['I.fiscal'], ['I.fiscal']]), 'tax');
    expect(tax.parts.map((part) => part.tags)).toEqual([
      ['I.fiscal', '@lq:tax'],
      ['I.fiscal', '@lq:tax'],
    ]);
    expect(viewCodesOf(derivedTags(tax), 'lq')).toEqual(['@lq:tax']);
    // The source tag stays on the question.
    expect(tax.tags).toEqual(['DSE2090/P2/Q4']);
  });

  it('leaves a question whose codes already say the topic as it is (same object)', () => {
    const q = excerpt([['C.intervention']]);
    expect(withLqTopicTag(q, 'government-intervention')).toBe(q);
    const both = excerpt([['F.national-income', 'F.price-level']]);
    expect(withLqTopicTag(both, 'real-nominal-gdp')).toBe(both);
  });

  it('tags a question with no parts on its own list', () => {
    const q = { ...createStructuredQuestion(), tags: ['CE1999/P1/Q3', 'B.factors'] };
    expect(withLqTopicTag(q, 'wage-payment-methods').tags).toEqual(['CE1999/P1/Q3', 'B.factors', '@lq:wage-payment-methods']);
  });

  it('never tags a list the topic does not cover, or for a topic this build does not list', () => {
    const q = excerpt([['B.factors'], ['J.trade']]);
    expect(withLqTopicTag(q, 'wage-payment-methods').parts.map((part) => part.tags)).toEqual([['B.factors', '@lq:wage-payment-methods'], ['J.trade']]);
    const unknown = excerpt([['J.trade']]);
    expect(withLqTopicTag(unknown, 'in-trade-calculation')).toBe(unknown);
  });
});
