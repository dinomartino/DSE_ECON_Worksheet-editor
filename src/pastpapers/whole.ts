import type { BiText, QuestionPart, StructuredQuestion } from '@/model/types';
import { questionMarks } from '@/model/marks';
import { plain } from '@/model/text';
import { rootIdOf } from '@/model/lineage';
import { sourceKey, sourceLabel, type PastPaperItem } from './pack';

/**
 * Taking a whole question of the Past paper bank (k-0830, `LqBlock.whole`), or some of its
 * parts: "Q12(a), (c)" keeps the opening line and every Source, as each part may name any of
 * them, and only the parts ticked. Ids and source line are an excerpt's of the same parts
 * (`pack.ts:excerptParts`), so everything that reads an excerpt reads this one too.
 */

export interface WholePart {
  /** The paper's letter, `c`. */
  letter: string;
  marks: number;
}

const letterOf = (question: StructuredQuestion, part: QuestionPart) => {
  const root = `${rootIdOf(question)}/`;
  return part.rootId?.startsWith(root) ? part.rootId.slice(root.length) : undefined;
};

/** The top-level parts of a question the bank holds whole, with their marks; empty for any other item. */
export function wholeParts(item: Pick<PastPaperItem, 'question' | 'source'>): WholePart[] {
  if (item.question.type !== 'structured' || item.source.parts) return [];
  const question = item.question as StructuredQuestion;
  return (question.parts ?? []).flatMap((part) => {
    const letter = letterOf(question, part);
    if (letter === undefined) return [];
    return [{ letter, marks: questionMarks({ ...question, marks: undefined, parts: [part] } as StructuredQuestion) }];
  });
}

/** The letters of a question's Sources, off their captions ("Source A: …", 資料A：…): `['A', 'B', 'C']`. */
export function drqSources(item: Pick<PastPaperItem, 'question'>): string[] {
  if (item.question.type !== 'structured') return [];
  return ((item.question as StructuredQuestion).blocks ?? []).flatMap((block) =>
    block.kind === 'source' ? (/^Source\s+([A-Z])\b/.exec(plain(block.label?.en ?? []).trim())?.[1] ?? []) : [],
  );
}

/** The item with only the parts named; the item itself when they are all of its parts, or none of them is one. */
export function takeParts(item: PastPaperItem, letters: readonly string[] | undefined): PastPaperItem {
  const all = wholeParts(item);
  const taken = all.map((part) => part.letter).filter((letter) => letters?.includes(letter));
  if (taken.length === 0 || taken.length === all.length) return item;
  const question = item.question as StructuredQuestion;
  const kept = new Set(taken);
  const parts: QuestionPart[] = [];
  // A lead-in printed above a part speaks for the parts under it too, so it moves to the first one kept.
  let lead: QuestionPart['blocksBefore'];
  for (const part of question.parts) {
    if (part.blocksBefore?.length) lead = part.blocksBefore;
    if (!kept.has(letterOf(question, part) ?? '')) continue;
    parts.push(lead && !part.blocksBefore?.length ? { ...part, blocksBefore: lead } : part);
    lead = undefined;
  }
  const source = { ...item.source, parts: taken };
  const label = sourceLabel(source);
  const provenance: BiText = { en: [{ text: label.en }], zh: [{ text: label.zh }] };
  const next = { ...question, id: `${question.id}_${taken.join('_')}`, parts, provenance } as StructuredQuestion;
  return {
    ...item,
    question: next,
    source,
    provenance: { en: plain(provenance.en), zh: plain(provenance.zh) },
    searchText: `${item.searchText} ${sourceKey(source)}`.toLowerCase(),
    marks: questionMarks(next),
  };
}

/**
 * Ticking one part of a whole question: `now` is what is ticked (undefined = the whole
 * question, none = nothing). Every part ticked reads as the whole question again.
 */
export function togglePart(all: readonly string[], now: readonly string[] | undefined, letter: string): string[] | undefined {
  const on = new Set(now ?? all);
  if (!on.delete(letter)) on.add(letter);
  const next = all.filter((x) => on.has(x));
  return next.length === all.length ? undefined : next;
}
