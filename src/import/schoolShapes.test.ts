/**
 * Shapes seen across many school mock papers (k-0655), re-typed with invented wording: the
 * corpus they came from stays on the server (`scripts/mock-corpus.test.ts`), never in the repo.
 */
import { describe, expect, it } from 'vitest';
import { analysePaste } from '.';

const mc = (n: number, stem: string) => [`${n}. ${stem}`, 'A. one', 'B. two', 'C. three', 'D. four'];

describe('school paper shapes (k-0655)', () => {
  it('drops a numbered cover instruction list that runs straight into the paper’s own numbering', () => {
    const a = analysePaste({
      plain: [
        'Instructions:',
        '1. This paper contains 45 questions. Attempt ALL questions.',
        '2. You should mark all your answers on the Answer Sheet.',
        '3. Note that you may only mark ONE answer to each question.',
        '4. All questions carry equal marks. No marks will be deducted for wrong answers.',
        ...mc(1, 'Which of the following is a free good?'),
        ...mc(2, 'Which of the following raises the price of tea?'),
        ...mc(3, 'Which of the following is a stock concept?'),
        ...mc(4, 'Which of the following is a public good?'),
        ...mc(5, 'Which of the following is a direct tax?'),
        ...mc(6, 'Which of the following is a fixed cost?'),
      ].join('\n'),
    });
    expect(a.outline.questions.map((q) => [q.number, q.options.length])).toEqual([1, 2, 3, 4, 5, 6].map((n) => [n, 4]));
  });

  it('reads an answer book’s "11. continue …" page head as the same question', () => {
    const a = analysePaste({
      plain: [
        '10. Refer to the table below. (a) Explain the trend. (4 marks)',
        '11. (a) Define inflation. (2 marks)',
        '(b) Explain one cost of inflation. (3 marks)',
        '11. continue …',
        '(c) Suggest one policy to reduce inflation. (3 marks)',
        '12. (a) Define money. (2 marks)',
        '12. (continued)',
        '12.',
        '(b) Explain why a bank can create money. (4 marks)',
      ].join('\n'),
    });
    expect(a.outline.questions.map((q) => [q.number, q.parts.length])).toEqual([
      [10, 0],
      [11, 3],
      [12, 2],
    ]);
  });

  it('reads an option letter typed with no dot and set apart by spaces', () => {
    const a = analysePaste({ plain: ['1. Which of the following is a factor income?', 'A     the dividend paid to shareholders', 'B. a gift from a friend', 'C. a pension', 'D. a lottery prize'].join('\n') });
    expect(a.outline.questions[0].options.map((o) => o.runs.map((r) => r.text).join(''))).toEqual(['the dividend paid to shareholders', 'a gift from a friend', 'a pension', 'a lottery prize']);
  });

  it('reads a question number that lost its dot when it fits between its neighbours', () => {
    const a = analysePaste({
      plain: [...mc(28, 'Which of the following is a flow concept?'), '29 Suppose the price of tea rises. Which of the following is correct?', 'A. one', 'B. two', 'C. three', 'D. four', ...mc(30, 'Which of the following is money?'), 'In 2020 there were 45 firms.'].join('\n'),
    });
    expect(a.outline.questions.map((q) => [q.number, q.options.length])).toEqual([
      [28, 4],
      [29, 4],
      [30, 4],
    ]);
  });

  it('reads options and numbers whose dots a faint scan lost, in their runs only', () => {
    const a = analysePaste({
      plain: [
        ...mc(13, 'Which of the following is a stock concept?'),
        '14 Which of the following raises the price of tea?',
        'A the demand for tea rises',
        'B. the supply of tea rises',
        'C the price of coffee falls',
        'D. the income of tea drinkers falls',
        '15 Which of the following is a direct tax?',
        'A. salaries tax',
        'B profits tax',
        'C. stamp duty',
        'D. rates',
        ...mc(16, 'Which of the following is a fixed cost?'),
      ].join('\n'),
    });
    expect(a.outline.questions.map((q) => [q.number, q.options.length])).toEqual([13, 14, 15, 16].map((n) => [n, 4]));
  });
});
