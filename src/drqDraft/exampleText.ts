import { questionText } from '@/lqDraft/exampleText';
import { createParagraphBlock } from '@/model/factories';
import { plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import type { BiText, ContentBlock, StructuredQuestion } from '@/model/types';

/**
 * A whole DRQ as the model reads it (k-0855): `lqDraft`'s text of a long question (sources
 * with their captions, tables as pipe rows, parts with marks, schemes in HKEAA notation), with
 * each Source's chart, forum or stakeholder diagram written out as words first, so the model
 * sees the figures a real Source gives and not only "[diagram]". Read-only.
 */

const side = (text: BiText | undefined, s: Side): string => (text ? plain(text[s]).trim() : '');
const words = (en: string, zh: string): BiText => ({ en: [{ text: en }], zh: [{ text: zh }] });

/** One diagram as a line of words in both sides; the block itself when it is no data figure. */
function figureWords(block: ContentBlock): ContentBlock {
  if (block.kind !== 'diagram') return block;
  const d = block.diagram;
  const line = (s: Side): string => {
    if (d.chart) {
      const cats = d.chart.categories.map((c) => side(c, s)).join(', ');
      const series = d.chart.series.map((x) => `${side(x.label, s)}: ${x.values.map((v) => (v === null ? '–' : String(v))).join(', ')}`).join('; ');
      const unit = side(d.chart.yTitle, s);
      return `[${d.chart.kind} chart${unit ? ` (${unit})` : ''}: ${cats} | ${series}]`;
    }
    if (d.forum) return `[forum: ${d.forum.bubbles.map((b) => `${side(b.speaker, s)} "${side(b.text, s)}"`).join('; ')}]`;
    if (d.stakeholder) return `[stakeholders on "${side(d.stakeholder.issue, s)}": ${d.stakeholder.stakeholders.map((x) => `${side(x.label, s)}: "${side(x.view, s)}"`).join('; ')}]`;
    return '[diagram]';
  };
  return createParagraphBlock(words(line('en'), line('zh')));
}

/** One side of a whole DRQ, as the model reads it. */
export function drqText(question: StructuredQuestion, s: Side): string {
  const blocks = question.blocks.map((b) => (b.kind === 'source' ? { ...b, blocks: b.blocks.map(figureWords) } : figureWords(b)));
  return questionText({ ...question, blocks }, s);
}
