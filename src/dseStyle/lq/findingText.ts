import { styleFindingText } from '../messages';
import type { LqStyleFinding } from './check';
import type { LqStyleMessages } from './messages';

/**
 * A long-question style finding as a sentence in one language (k-0837): `m` = `useMessages(LQ_STYLE_MESSAGES)`
 * or `resolveMessages(LQ_STYLE_MESSAGES, lang)`. The MC rules that also run on long questions read their own
 * words (`styleFindingText`). Kept apart from the catalogue file, which defines only the catalogue.
 */
const str = (v: string | number | undefined): string => (v === undefined ? '' : String(v));
const num = (v: string | number | undefined): number => (typeof v === 'number' ? v : Number(v) || 0);

/** A long-question style finding as a sentence in one language (`m` = `useMessages(LQ_STYLE_MESSAGES)` or resolved). */
export function lqFindingText(finding: LqStyleFinding, m: LqStyleMessages): string | null {
  const p = finding.params ?? {};
  const side = p.side === 'zh' ? m.styleSideZh : m.styleSideEn;
  switch (finding.id) {
    case 'lq.marksMissing':
      return m.lqMarksMissing(str(p.label));
    case 'lq.marksTotal':
      return m.lqMarksTotal(num(p.sum), num(p.total));
    case 'lq.labelOrder':
      return m.lqLabelOrder(str(p.labels));
    case 'lq.noCommand':
      return m.lqNoCommand(str(p.label));
    case 'lq.commandMarks':
      return m.lqCommandMarks(str(p.label), m.lqCommand(str(p.command)), num(p.low), num(p.high), num(p.median), num(p.marks));
    case 'lq.countMarks':
      return m.lqCountMarks(str(p.label), num(p.points), num(p.marks));
    case 'lq.never':
      return m.lqNever(str(p.example), side);
    case 'lq.explainCue':
      return m.lqExplainCue(str(p.paper), str(p.example));
    case 'lq.quotes':
      return m.lqQuotesText(m.lqQuotes(str(p.quotes)), side);
    default:
      return styleFindingText(finding, m);
  }
}
