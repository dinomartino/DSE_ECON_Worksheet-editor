import { describe, expect, it } from 'vitest';
import { mcSenses, readKind, readKindOnly, spellOutCost, type McSense } from './questionKind';

/** What each bare "MC" means (k-1137): usually marginal cost; a question only when the words around it say so. */
describe('mcSenses: MC the question, or marginal cost', () => {
  const rows: Array<[McSense, string[]]> = [
    ['cost', ['P = MC', 'MR=MC', 'the MC curve', 'MC rises', 'when MC will also fall', 'MC線', 'MC 曲線', '邊際成本 (MC)', '邊際成本（MC）', 'MC (marginal cost)', "a firm's MC", 'about MC', 'a question on MC', 'price and MC', 'MC and MR', 'an increase in MC', 'an MC of $5', 'firms with different MC', '關於 MC', '當 MC 增加時', '企業嘅 MC', 'calculate the MC', 'mc = 10', 'MC equals price']],
    ['question', ['an MC', '3 MCs', '3 MC', 'MC question', 'MC questions on tax', '出一條 MC', '出 MC', '三條關於稅項嘅 MC', '呢條 MC', 'turn it into MC', '改成 MC', 'write MC on tax', 'MC on tax', 'an easy monopoly MC', 'a 2-mark MC', 'another MC', 'MC or LQ', 'two on tariffs, MC', 'MC 題', '呢條 MC 增加難度']],
    ['unclear', ['MC', 'profit max MC', 'something with MC', 'explain it, the MC is odd']],
  ];
  it.each(rows)('%s', (sense, texts) => {
    for (const text of texts) expect(mcSenses(text), text).toEqual([sense]);
  });

  it('each one on its own: "an MC about MC"', () => {
    expect(mcSenses('an MC about MC')).toEqual(['question', 'cost']);
    expect(spellOutCost('an MC about MC, P = MC')).toBe('an MC about marginal cost, P = marginal cost');
    // Longer names are not "MC".
    expect(mcSenses('SMC, MCQ, MC1 and LMC')).toEqual([]);
  });
});

describe('readKind: the type the words name', () => {
  it('a named type wins over a bare MC; a type ruled out, copied from or only a place is not the one asked for', () => {
    for (const text of ['A long question about MC', 'an LQ on P = MC', '出長題目，考 MC 曲線', 'a DRQ about MC', 'an LQ, not an MC', 'instead of MC write an LQ', '唔要 MC，要長題目', 'an LQ based on this MC', 'in the MC section write a long question', 'not an MC please']) expect(readKind(text), text).toEqual({ kind: 'lq' });
    for (const text of ['an MC about MC', 'an MCQ on P = MC', 'multiple choice on the MC curve', '選擇題，講 MC', 'an MC, not an LQ', 'an MC like the LQ in Q3']) expect(readKind(text), text).toEqual({ kind: 'mc' });
  });

  it('into the other type; both types; neither', () => {
    for (const text of ['turn it into an LQ', 'change this MC to a long question', 'make this an LQ', '將呢條 MC 改成長題目']) expect(readKind(text), text).toEqual({ kind: 'lq', into: 'lq' });
    expect(readKind('turn the LQ into MC')).toEqual({ kind: 'mc', into: 'mc' });
    // "This MC" is the question in view, not a type to turn into.
    expect(readKind('make this MC harder')).toEqual({ kind: 'mc' });
    expect(readKind('3 MC and 2 LQs')).toEqual({ both: true });
    expect(readKindOnly('3 MC and 2 LQs', 'lq')).not.toContain('MC');
    expect(readKind('a question on P = MC')).toEqual({});
    expect(readKind('something with MC')).toEqual({ unclear: true });
  });
});
