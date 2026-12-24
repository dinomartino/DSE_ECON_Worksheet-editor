import type { StructuredQuestion } from '@/model/types';
import type { Side } from '@/model/textSlots';
import type { CorpusDoc } from '@/questionStudio/nearCopy';
import { corpusDocOfSource } from '@/questionStudio/source';
import type { SourceQuestion } from '@/questionStudio/types';
import { blocksText } from './exampleText';
import type { LqExample } from './types';

/**
 * The same long question with new figures (u-e05m): "New long question. Yeah, but change the
 * number." on HKDSE 2025 Q1 wants that question again, other numbers in its table, and its
 * marking scheme worked out from them. The writer's usual rule ("never copy their scenario,
 * names, numbers or sentences") made that impossible. Only such a request carries these rules;
 * every other one is sent as before. (Not the Twin set's rule, k-0983: a twin is for a class that
 * has seen the question, so it changes the case and every sentence.)
 */
export const LQ_SAME_QUESTION_RULES = [
  'The same question, new figures: `sameQuestion` is true. The teacher wants the question with "picked": true in `examples` again with other figures (with none picked, the question in `mcReferences`, its case and data kept, written as a long question). These rules win over the ones above about a new case:',
  '- Keep its case, names, wording, table layout, parts, sub-parts, the marks of each, command words, and its marking scheme\'s groups, rules and points. Copy every sentence that holds no figure as it is. Do not move to another topic, good or setting.',
  '- Change the given figures the answers are worked from, all of them where you can. Labels that only count (1, 2, 3 units; Year 1, Year 2) may stay. Keep the units, a realistic size, and answers as round as the original\'s.',
  '- Before you write, work out every derived figure from your new ones (totals, marginal and average values, percentages, revenue, opportunity costs), row by row. Then write each scheme point from those results: every figure in it, and every place it points to in the data ("from 3 units to 4 units"), must be right for the new figures.',
  '- The economics stays true and keeps its conclusion: data that illustrate a law still illustrate it, an inelastic demand stays inelastic, the party with the lower opportunity cost still has it, unless `request` asks otherwise. Example: a table of the average output of labour that shows the law of diminishing marginal returns: total output = average output × labour, marginal product = the change in total output, and the marginal product must first rise or hold and then fall exactly where the scheme says it falls.',
  '- A question with no figure to change: change one small fact its answer turns on, and keep the rest.',
  '- [picture] or [diagram] in it: give what it shows in words or a table.',
  '- Examples without "picked" show style only: never copy their case, figures or sentences.',
  '- Anything more `request` asks for (harder, another language, other marks) is done as well.',
  '- `previous`, when given, is an earlier version of this same question: use figures that differ from both it and the original.',
].join('\n');

/** The words a question prints (no marks, no scheme): what a near copy is judged on. */
export function printedText(question: StructuredQuestion, side: Side): string {
  return [
    ...blocksText(question.blocks, side),
    ...question.parts.flatMap((part) => [
      ...blocksText(part.blocksBefore, side),
      ...blocksText(part.blocks, side),
      ...(part.subParts ?? []).flatMap((sub) => blocksText(sub.blocks, side)),
    ]),
  ].join('\n');
}

/** A long question to repeat, as the near-copy check knows it: the bank names an excerpt by its question's tag alone. */
export function repeatedQuestion(example: LqExample): CorpusDoc {
  return {
    id: example.from === 'bank' ? example.id.replace(/\(.*$/, '') : example.id,
    kind: 'example',
    en: printedText(example.question, 'en'),
    zh: printedText(example.question, 'zh'),
  };
}

/** The same for an MC question a long question is made from. */
export const repeatedMc = (source: SourceQuestion): CorpusDoc => corpusDocOfSource(source);
