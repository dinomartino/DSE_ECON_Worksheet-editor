/**
 * Not a unit test: writes the hand-testing documents for the long-question gap (k-0835) into
 * `test-fixtures/manual/`.
 *
 *   EMIT_MANUAL_FIXTURES=1 npx vitest run scripts/emit-lq-gap-fixtures.test.ts
 *
 * - `lq-gap-answer-lines.json`: an LQ worksheet on the defaults, three structured questions: Q1
 *   and Q2 end in their parts' dotted answer space, and a block of ruled answer lines sits between
 *   Q2 and Q3 (the user's case: the next question starts under the last answer line).
 * - `lq-gap-mixed.json`: a classroom worksheet, six MC then three structured questions ending in
 *   their dotted answer space, Between MC questions set to 3 lines (a number chosen for the MC
 *   run). Saved by this build, so it holds `longGapLines: 1`; an older build ignores that and
 *   spaces the long questions by 3 too, which is the before/after.
 * - `lq-gap-paper1.json`: an MC Paper 1 of six questions on its own measured default.
 *
 * Regenerate freely; `src/test/manualFixtures.test.ts` opens every file in the folder.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { createMcqQuestion, newId } from '@/model/factories';
import { createAnswerLinesElement } from '@/model/flow';
import { createWorksheetFrom } from '@/model/newWorksheet';
import { bi } from '@/model/text';
import { stringifyWorksheet } from '@/storage/document';
import type { McqQuestion, StructuredQuestion, Worksheet } from '@/model/types';

const OUT = 'test-fixtures/manual';

function stable(json: string, prefix: string): string {
  const ids = new Set<string>();
  for (const m of json.matchAll(/"id": "([^"]+)"/g)) ids.add(m[1]);
  let out = json;
  let n = 0;
  for (const id of ids) out = out.split(`"${id}"`).join(`"${prefix}${String((n += 1)).padStart(3, '0')}"`);
  return out;
}

const STEMS: Array<[string, string]> = [
  ['Which change shifts the demand curve for tea to the right?', '以下哪項會令茶的需求曲線右移？'],
  ['A fall in the price of a substitute will cause', '代替品價格下跌會導致'],
  ['The opportunity cost of studying tonight is', '今晚温習的機會成本是'],
  ['Which of the following is a public good?', '以下哪項屬公共物品？'],
  ['Price elasticity of demand is high when', '當以下情況出現，需求價格彈性較大：'],
  ['A minimum wage above the market wage leads to', '高於市場工資的最低工資會引致'],
];

function mcqs(): McqQuestion[] {
  return STEMS.map(([en, zh]) => {
    const q = createMcqQuestion();
    return {
      ...q,
      blocks: [{ kind: 'paragraph', id: newId(), text: bi(en, zh) }],
      options: q.options.map((option, i) => ({ ...option, text: bi(`Option ${'ABCD'[i]}`, `選項${'ABCD'[i]}`) })),
      correct: 'A',
    } as McqQuestion;
  });
}

/** Three copies of the new-LQ sample, each part ending in its dotted answer space (5 and 8 lines). */
function lqs(sample: StructuredQuestion): StructuredQuestion[] {
  return [0, 1, 2].map(() => ({
    ...structuredClone(sample),
    id: newId(),
    parts: sample.parts.map((part) => ({ ...structuredClone(part), id: newId(), answerSpace: 3 })),
  }));
}

function write(name: string, worksheet: Worksheet, prefix: string): void {
  writeFileSync(`${OUT}/${name}`, stable(stringifyWorksheet(worksheet), prefix) + '\n');
}

it.runIf(process.env.EMIT_MANUAL_FIXTURES === '1')('emits the long-question gap fixtures', () => {
  mkdirSync(OUT, { recursive: true });
  const at = '2026-12-11T08:30:00.000Z';

  const lqBase = createWorksheetFrom({ documentType: 'lqWorksheet', seedSample: true, name: 'LQ gap: answer lines' });
  const three = lqs(lqBase.questions[0] as StructuredQuestion);
  const ruled = createAnswerLinesElement(6);
  write(
    'lq-gap-answer-lines.json',
    {
      ...lqBase,
      title: bi('Long questions', '長題目'),
      questions: three,
      layout: [ruled],
      flow: [
        { type: 'question', id: three[0].id },
        { type: 'question', id: three[1].id },
        { type: 'layout', id: ruled.id },
        { type: 'question', id: three[2].id },
      ],
      createdAt: at,
      updatedAt: at,
    },
    'lqa-',
  );

  const mixBase = createWorksheetFrom({ documentType: 'classroom', sections: false, name: 'LQ gap: mixed' });
  const mc = mcqs();
  const long = lqs(lqBase.questions[0] as StructuredQuestion);
  write(
    'lq-gap-mixed.json',
    {
      ...mixBase,
      title: bi('MC and long questions', '多項選擇題及長題目'),
      examGapLines: 3,
      questions: [...mc, ...long],
      layout: [],
      flow: [...mc, ...long].map((q) => ({ type: 'question' as const, id: q.id })),
      createdAt: at,
      updatedAt: at,
    },
    'lqm-',
  );

  const p1 = createWorksheetFrom({ documentType: 'paper1', seedSample: false, name: 'LQ gap: Paper 1' });
  const p1q = mcqs();
  const lead = p1.flow.slice(0, 1);
  write(
    'lq-gap-paper1.json',
    {
      ...p1,
      questions: p1q,
      flow: [...lead, ...p1q.map((q) => ({ type: 'question' as const, id: q.id })), ...p1.flow.slice(1)],
      createdAt: at,
      updatedAt: at,
    },
    'lqp-',
  );
});
