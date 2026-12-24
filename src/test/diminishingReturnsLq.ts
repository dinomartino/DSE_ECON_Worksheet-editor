import type { LqDraft, LqExample } from '@/lqDraft/types';
import { createMarkGroup, createMarkPoint, createMarkRoute } from '@/model/markScheme';
import { createParagraphBlock, createStructuredQuestion, createTableBlock } from '@/model/factories';
import { bi } from '@/model/text';

/**
 * The reference of u-e05m: a one-task long question on the law of diminishing marginal returns,
 * a table and 5 marks, with the tag, shape and figures of the one the teacher picked. The
 * sentences are this repo's own, not HKEAA's.
 */

/** Average output of labour for 1 to 5 workers: total 20, 44, 69, 92, 90, so the marginal product falls (25 → 23) from the 4th. */
export const AVERAGE_OUTPUT = [20, 22, 23, 23, 18];

/** What the table says of the marginal product: each worker's addition to total output. */
export const marginalOf = (average: readonly number[]): number[] => average.map((a, i) => a * (i + 1) - (i ? average[i - 1] * i : 0));

const STEM = 'A small workshop keeps three machines and hires more workers. The table gives its input and output.';
const TASK = 'State the law of diminishing marginal returns and explain whether the data above illustrate it.';
const LAW = 'When more units of a variable factor are added to fixed factors, its marginal product eventually falls.';
const HEADS = ['Machines (units)', 'Labour (units)', 'Average output of labour (units)'];
const rowsOf = (average: readonly number[]) => average.map((a, i) => ['3', String(i + 1), String(a)]);

/** The scheme's second point for some figures: where the marginal product first falls. */
function fallPoint(average: readonly number[]): string {
  const marginal = marginalOf(average);
  const at = marginal.findIndex((m, i) => i > 0 && m < marginal[i - 1]);
  return `Yes: with machines fixed, when labour rises from ${at} units to ${at + 1} units, the marginal product falls from ${marginal[at - 1]} units to ${marginal[at]} units.`;
}

const point = (text: string, marks: number) => ({ ...createMarkPoint(marks), text: bi(text, '') });
const table = createTableBlock(AVERAGE_OUTPUT.length + 1, HEADS.length);

export const DIMINISHING_RETURNS: LqExample = {
  id: 'DSE2025/P2/Q1',
  from: 'bank',
  label: 'HKDSE 2025 Paper 2 Q1',
  marks: 5,
  topic: '@lq:law-of-diminishing-marginal-returns',
  question: {
    ...createStructuredQuestion(),
    id: 'pp-DSE2025_P2_Q1',
    blocks: [
      createParagraphBlock(bi(STEM, '')),
      { ...table, rows: [HEADS, ...rowsOf(AVERAGE_OUTPUT)].map((cells, r) => ({ ...table.rows[r], cells: cells.map((text, c) => ({ ...table.rows[r].cells[c], text: bi(text, '') })) })) },
      createParagraphBlock(bi(TASK, '')),
    ],
    parts: [],
    marks: 5,
    scheme: { routes: [{ ...createMarkRoute(), groups: [createMarkGroup([point(LAW, 2), point(fallPoint(AVERAGE_OUTPUT), 3)])] }] },
    tags: ['DSE2025/P2/Q1', 'B.costs'],
  },
};

/** A writer's reply: that question with these figures, its scheme worked out from them. */
export function diminishingReply(average: readonly number[]): LqDraft {
  const en = (text: string) => ({ en: text, zh: '' });
  return {
    stem: en([STEM, ...[HEADS, ...rowsOf(average)].map((cells) => `| ${cells.join(' | ')} |`)].join('\n')),
    parts: [
      {
        text: en(TASK),
        marks: 5,
        scheme: { groups: [{ heading: en(''), each: 0, take: 0, max: 0, points: [{ text: en(LAW), marks: 2, alternatives: [] }, { text: en(fallPoint(average)), marks: 3, alternatives: [] }] }] },
        subParts: [],
      },
    ],
  };
}
