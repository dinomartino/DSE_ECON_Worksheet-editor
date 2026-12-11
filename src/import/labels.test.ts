import { describe, expect, it } from 'vitest';
import { labelZone } from './normalize';
import { parseLabel } from './labels';
import { analysePaste } from '.';

const label = (text: string) => {
  const l = parseLabel(labelZone(text));
  return l ? [l.family, l.value, l.text] : null;
};

describe('parseLabel', () => {
  // k-0655: school papers typed with no space after the label.
  it('reads a number or option letter with no space before its text', () => {
    expect(label('5.Under a price ceiling')).toEqual(['n.', 5, '5.']);
    expect(label('12.需求上升')).toEqual(['n.', 12, '12.']);
    expect(label('A.The price rises')).toEqual(['A.', 1, 'A.']);
    expect(label('B.(1) and (2) only')).toEqual(['A.', 2, 'B.']);
    expect(label('C.E3')).toEqual(['A.', 3, 'C.']);
  });

  it('reads a number pressed against its first part', () => {
    expect(label('9.a. The table shows')).toEqual(['n.', 9, '9.']);
    expect(label('6.(a) Explain')).toEqual(['n.', 6, '6.']);
  });

  it('leaves decimals and abbreviations', () => {
    expect(label('1.5 million')).toBeNull();
    expect(label('A.D. 1997 was')).toBeNull();
    expect(label('E.U. members')).toBeNull();
    expect(label('e.g. a tax')).toBeNull();
    expect(label('1.the')).toBeNull();
    expect(label('F.6 Mock Examination')).toBeNull();
    expect(label('0.\tQuantity')).toBeNull();
    expect(label('0\tQuantity')).toBeNull();
  });
});

describe('glued labels through the whole reader', () => {
  it('splits an option row whose letters have no space after them', () => {
    const a = analysePaste({ plain: '1. Which point shows the equilibrium?\nA.E1   B.E2   C.E3   D.E4\n2.Which of the following is a free good?\nA.Air\nB.Water\nC.Sand\nD.Land' });
    expect(a.outline.questions.map((q) => [q.number, q.options.map((o) => o.runs.map((r) => r.text).join(''))])).toEqual([
      [1, ['E1', 'E2', 'E3', 'E4']],
      [2, ['Air', 'Water', 'Sand', 'Land']],
    ]);
  });
});
