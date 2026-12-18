import type { BiDraft } from '@/generate/types';
import { hasSide, questionText } from '@/lqDraft/exampleText';
import { exampleParts } from '@/lqDraft/layout';
import { partsOf } from '@/lqDraft/size';
import type { LqExample } from '@/lqDraft/types';
import type { Side } from '@/model/textSlots';
import type { SourceQuestion } from '@/questionStudio/types';
import type { ReferenceText } from './types';

/**
 * The questions a teacher picks to follow when drafting a question in the ✦ Write tab
 * (u-cq0j), as the model reads them: words only, in the paper's languages, the key and
 * explanation (MC) or the marking scheme (a real long question) included. A picture is
 * named, never described. Read-only.
 */

const LETTERS = 'ABCDEFGH';
const line = (text: BiDraft | undefined, side: Side): string => (text?.[side] ?? '').replace(/\s+/g, ' ').trim();

/** An MC reference (Past papers · My questions) in one language, or '' when it has no words there. */
export function sourceText(source: SourceQuestion, side: Side): string {
  const stem = line(source.stem, side);
  const options = source.options.map((o) => line(o, side));
  if (!stem && !options.some(Boolean)) return '';
  const lines = [
    ...(line(source.passage, side) ? [line(source.passage, side)] : []),
    ...(stem ? [stem] : []),
    ...(source.hasFigure ? ['[picture, not shown]'] : []),
    ...source.statements.map((s, i) => `(${i + 1}) ${line(s, side)}`),
    ...options.map((o, i) => `${LETTERS[i]}. ${o}`),
    ...(source.answerIndex >= 0 ? [`Key: ${LETTERS[source.answerIndex]}`] : []),
    ...(line(source.explanation, side) ? [`Explanation: ${line(source.explanation, side)}`] : []),
  ];
  return lines.join('\n');
}

/** Its words in each of `sides` it has; one it lacks is left out, and with none the other language stands in. */
function inSides(sides: readonly Side[], read: (side: Side) => string): Partial<Record<Side, string>> {
  const text: Partial<Record<Side, string>> = {};
  for (const side of sides) {
    const words = read(side);
    if (words) text[side] = words;
  }
  if (Object.keys(text).length) return text;
  for (const side of ['en', 'zh'] as const) {
    const words = read(side);
    if (words) return { [side]: words };
  }
  return {};
}

export function referenceOfSource(source: SourceQuestion, sides: readonly Side[]): ReferenceText {
  return { label: source.label, kind: 'mc', text: inSides(sides, (side) => sourceText(source, side)) };
}

/** A real long question found for the key point (k-0797's finder): its words and its scheme. */
export function referenceOfExample(example: LqExample, sides: readonly Side[]): ReferenceText {
  return {
    label: example.label,
    kind: 'lq',
    ...(example.marks > 0 ? { marks: example.marks } : {}),
    parts: partsOf(example),
    // k-0970: an excerpt's empty part over sub-parts is shown as its sub-parts, as `parts` counts them.
    text: inSides(sides, (side) => {
      const question = { ...example.question, parts: exampleParts(example) };
      return hasSide(question, side) ? questionText(question, side) : '';
    }),
  };
}
