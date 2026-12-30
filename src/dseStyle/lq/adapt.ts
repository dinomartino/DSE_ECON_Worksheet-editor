import type { BiText, ContentBlock, RichText, StructuredQuestion } from '@/model/types';
import type { StyleSide } from '../check';
import type { LqStyleBlock, LqStylePart, LqStyleQuestion } from './check';

/**
 * An editor long question (`StructuredQuestion`) as the long-question style check reads it (k-0837):
 * the stem's paragraphs and tables, then the parts as "a", "b", "b(i)" … with their marks, their words
 * and any tables of their own (k-1198). Only the question's printed words go in: answers and marking
 * schemes never do (u-8gcg 3: Improve wording changes the question's words only, for now). Bold is
 * `**…**`, a table row "a | b".
 *
 * Labels are the paper's order (the editor numbers parts itself). Sub-parts that carry no marks of
 * their own share their part's (a group marked once, as real papers do): the part is then one leaf
 * with the sub-parts' words after its lead-in, so no "marks missing" note is raised for them.
 */

const SIDES: readonly StyleSide[] = ['en', 'zh'];
const LETTERS = 'abcdefgh';
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii'];

const runsText = (runs: RichText | undefined): string =>
  (runs ?? []).map((r) => (r.bold && r.text.trim() ? `**${r.text}**` : r.text)).join('');

const bi = (t: BiText | undefined) => ({ en: runsText(t?.en), zh: runsText(t?.zh) });

/** The paragraphs of some blocks, one text a side ("\n" between paragraphs). */
function paragraphs(blocks: readonly ContentBlock[]) {
  const texts = blocks.flatMap((b) => (b.kind === 'paragraph' ? [bi(b.text)] : []));
  return { en: texts.map((t) => t.en).filter(Boolean).join('\n'), zh: texts.map((t) => t.zh).filter(Boolean).join('\n') };
}

/** The paragraphs and tables of a stem or a part, in paper order. */
function styleBlocks(blocks: readonly ContentBlock[]): LqStyleBlock[] {
  return blocks.flatMap((b): LqStyleBlock[] => {
    if (b.kind === 'paragraph') return [{ text: bi(b.text) }];
    if (b.kind === 'table') {
      const lines = (side: StyleSide) => b.rows.map((row) => row.cells.map((c) => runsText(c.text?.[side]).replace(/\|/g, '/')).join(' | '));
      return [{ lines: { en: lines('en'), zh: lines('zh') } }];
    }
    return [];
  });
}

/** A part's (or sub-part's) words, and its blocks in paper order when a table is among them. */
function partWords(blocks: readonly ContentBlock[]): Pick<LqStylePart, 'text' | 'blocks'> {
  return { text: paragraphs(blocks), ...(blocks.some((b) => b.kind === 'table') ? { blocks: styleBlocks(blocks) } : {}) };
}

export function lqStyleQuestionOf(question: StructuredQuestion): LqStyleQuestion {
  const parts: LqStylePart[] = [];
  question.parts.forEach((part, i) => {
    const letter = LETTERS[i] ?? String(i + 1);
    const own = [...(part.blocksBefore ?? []), ...part.blocks];
    const subs = part.subParts ?? [];
    if (subs.length && subs.some((s) => s.marks !== undefined)) {
      parts.push({ label: letter, marks: null, ...partWords(own) });
      subs.forEach((sub, j) => parts.push({ label: `${letter}(${ROMAN[j] ?? j + 1})`, marks: sub.marks ?? null, ...partWords(sub.blocks) }));
      return;
    }
    parts.push({ label: letter, marks: part.marks ?? null, ...partWords([...own, ...subs.flatMap((s) => s.blocks)]) });
  });
  const blocks = styleBlocks(question.blocks);
  const has = (side: StyleSide) =>
    // As the skill: the languages of the stem's paragraphs and the parts (a table alone does not count).
    blocks.some((b) => 'text' in b && !!b.text[side]?.trim()) ||
    parts.some((p) => !!p.text[side]?.trim());
  return {
    sides: SIDES.filter(has),
    // With parts the total is derived from them, so it always adds up; without, the question's own marks.
    marks: question.parts.length ? null : (question.marks ?? null),
    blocks,
    parts,
  };
}
