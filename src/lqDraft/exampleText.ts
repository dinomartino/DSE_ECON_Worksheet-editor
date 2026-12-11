import { groupHeading, groupPoints, routeGroups, schemeRoutes } from '@/model/markScheme';
import type { MarkGroup, MarkScheme } from '@/model/markSchemeTypes';
import { plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import type { BiText, ContentBlock, QuestionPart, QuestionSubPart, StructuredQuestion } from '@/model/types';

/**
 * A real long question as the model reads it (k-0797): one side's words in print order, the
 * stem's tables as pipe rows (the same notation the model writes back, `stemTable.ts`), a
 * picture as `[picture]`, each part and sub-part with its letter and marks, and its marking
 * scheme in HKEAA notation, the group rules spelled out (`2@`, `any 2`, `max: 4`, `/`).
 * Read-only: nothing here changes the question.
 */

const LETTERS = 'abcdefghijklmnop';
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];

const side = (text: BiText | undefined, s: Side): string => (text ? plain(text[s]).replace(/\s+/g, ' ').trim() : '');

function blockLines(block: ContentBlock, s: Side): string[] {
  switch (block.kind) {
    case 'paragraph': {
      const text = side(block.text, s);
      return text ? [text] : [];
    }
    case 'table': {
      const rows = block.rows.map((row) => `| ${row.cells.map((cell) => side(cell.text, s) || ' ').join(' | ')} |`);
      const caption = side(block.caption, s);
      return caption ? [caption, ...rows] : rows;
    }
    case 'source': {
      const label = side(block.label, s);
      return [...(label ? [label] : []), ...block.blocks.flatMap((b) => blockLines(b, s)), ...(side(block.footnote, s) ? [side(block.footnote, s)] : [])];
    }
    case 'diagram':
      return ['[diagram]'];
    default:
      return ['[picture]'];
  }
}

export const blocksText = (blocks: readonly ContentBlock[] | undefined, s: Side): string[] => (blocks ?? []).flatMap((b) => blockLines(b, s));

function ruleLine(group: MarkGroup): string {
  const rules: string[] = [];
  if (group.take !== undefined) rules.push(`any ${group.take}${group.firstOnly ? ', first only' : ''}`);
  if (group.each !== undefined) rules.push(`${group.each}@`);
  if (group.max !== undefined) rules.push(`max: ${group.max}`);
  return rules.length ? `  [${rules.join('; ')}]` : '';
}

/** A scheme in HKEAA notation, one line per point; '' when it has no points. */
export function schemeText(scheme: MarkScheme | undefined, s: Side): string[] {
  const routes = schemeRoutes(scheme);
  const lines: string[] = [];
  routes.forEach((route, r) => {
    if (r > 0) lines.push('  OR');
    for (const group of routeGroups(route)) {
      const heading = side(groupHeading(group), s);
      if (heading) lines.push(`  ${heading}`);
      const rule = ruleLine(group);
      if (rule) lines.push(rule);
      for (const point of groupPoints(group)) {
        const words = [side(point.text, s), ...(point.alternatives ?? []).map((alt) => side(alt, s))].filter(Boolean).join(' / ');
        const figures = point.blocks?.length ? ' [diagram]' : '';
        const marks = group.each === undefined && point.marks !== undefined ? ` (${point.marks})` : '';
        if (words || figures) lines.push(`  - ${words}${figures}${marks}`);
      }
    }
  });
  return lines;
}

function leafLines(label: string, leaf: QuestionPart | QuestionSubPart, s: Side): string[] {
  // A table in a part keeps its rows on their own lines; the marks close the part's last line.
  const text = blocksText(leaf.blocks, s).join('\n');
  const marks = leaf.marks !== undefined ? ` (${leaf.marks} marks)` : '';
  const lines = [`${label} ${text}`.trimEnd() + marks];
  const scheme = schemeText(leaf.scheme, s);
  if (scheme.length) lines.push(' Marking scheme:', ...scheme);
  else if (leaf.answer && side(leaf.answer, s)) lines.push(` Answer: ${side(leaf.answer, s)}`);
  return lines;
}

/** One side of a long question, as the model reads it. */
export function questionText(question: StructuredQuestion, s: Side): string {
  const lines = [...blocksText(question.blocks, s)];
  question.parts.forEach((part, i) => {
    const letter = `(${LETTERS[i] ?? i + 1})`;
    lines.push(...blocksText(part.blocksBefore, s));
    if (part.subParts?.length) {
      const lead = blocksText(part.blocks, s).join('\n');
      lines.push(`${letter} ${lead}`.trimEnd());
      part.subParts.forEach((sub, j) => lines.push(...leafLines(`  (${ROMAN[j] ?? j + 1})`, sub, s)));
    } else {
      lines.push(...leafLines(letter, part, s));
    }
  });
  if (!question.parts.length) lines.push(...schemeText(question.scheme, s));
  return lines.join('\n');
}

/** Whether a side of a question has words at all (a bank excerpt carries both, a teacher's may carry one). */
export const hasSide = (question: StructuredQuestion, s: Side): boolean => questionText(question, s).replace(/\[(picture|diagram)\]|\(\w+\)|\(\d+ marks\)|Marking scheme:|[\s|-]/g, '').length > 0;
