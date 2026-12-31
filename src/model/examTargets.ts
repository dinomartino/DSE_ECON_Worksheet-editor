/**
 * What HKEAA sets for the two papers, and so what a new mock aims at (k-1214, user u-1lxw).
 * The one place these numbers are written: `createWorksheetFrom` puts them on a new Paper 1
 * or Paper 2, and the time estimate's pace is read off them.
 *
 * The split is the current one (2025–27, and 2019–20). Other years differed: Paper 2 was
 * A 50 + B 54 + C 16 in 2012–18, A 44 + B 60 with no elective in 2021–23, A 50 + B 70 in 2024.
 */

/** Paper 1: 45 MCQs of one mark each, in one hour. */
export const PAPER1_TARGET = { questions: 45, marks: 45, minutes: 60 } as const;

/** Paper 2's sections in printed order. Section C is the elective: candidates answer one. */
export const PAPER2_SECTIONS: readonly { marks: number; answerCount?: number }[] = [
  { marks: 44 },
  { marks: 60 },
  { marks: 16, answerCount: 1 },
];

/** Paper 2: its sections' marks, in two and a half hours. */
export const PAPER2_TARGET = {
  marks: PAPER2_SECTIONS.reduce((sum, section) => sum + section.marks, 0),
  minutes: 150,
} as const;
