import { partRootOf, rootIdOf } from '@/model/lineage';
import type { Question, StructuredQuestion } from '@/model/types';

/**
 * What a copy taken from the Past paper bank is the same question as (design § 3.2 item 3 of
 * docs/design/pastpaper-bank.md § Long questions).
 *
 * An MC question is one question, known by its `lineage.rootId`, as before. A long question
 * is filed by topic in excerpts: the stem plus only the parts of that topic, so the same
 * question (one `rootId`, `pp:DSE2014/P2/Q2`) sits in several topic files with different
 * parts. Its identity is therefore its parts' root ids (`pp:DSE2014/P2/Q2/c`, a sub-part's
 * `…/c/ii`), which every copy keeps (`model/lineage.ts:freshIdsKeepingParts`): Q2(a) and
 * Q2(c) are two picks, and a paper holding Q2(a) does not hold Q2(c).
 */

/** The leaves a structured question holds: each sub-part, or the part when it has none. Empty for MC and a question with no parts. */
export function leafRoots(question: Question): string[] {
  if (question.type !== 'structured') return [];
  const parts = (question as StructuredQuestion).parts;
  if (!Array.isArray(parts)) return [];
  return parts.flatMap((part) => (part.subParts && part.subParts.length > 0 ? part.subParts.map(partRootOf) : [partRootOf(part)]));
}

/** One key per distinct pick: the root id, and for a question with parts its leaves too. */
export function copyKey(question: Question): string {
  const leaves = leafRoots(question);
  return leaves.length > 0 ? `${rootIdOf(question)}#${[...leaves].sort().join('+')}` : rootIdOf(question);
}

/**
 * Whether a paper (or the teacher's bank) holding `questions` already holds a question: by
 * root id, and for one with parts only when it holds every one of its leaves.
 */
export function heldBy(questions: readonly Question[]): (question: Question) => boolean {
  const roots = new Set(questions.map(rootIdOf));
  const leaves = new Set(questions.flatMap(leafRoots));
  return (question) => {
    const own = leafRoots(question);
    return own.length > 0 ? own.every((leaf) => leaves.has(leaf)) : roots.has(rootIdOf(question));
  };
}

/** How many of a question's leaves `questions` hold, of how many (both 0 for MC or no parts). */
export function leavesHeld(question: Question, questions: readonly Question[]): { held: number; of: number } {
  const own = leafRoots(question);
  if (own.length === 0) return { held: 0, of: 0 };
  const leaves = new Set(questions.flatMap(leafRoots));
  return { held: own.filter((leaf) => leaves.has(leaf)).length, of: own.length };
}

/** What `wholeQuestionParts` reads of a source or an index row: its tag and the parts it takes. */
interface TaggedParts {
  tag: string;
  parts?: readonly string[];
}

/**
 * Per question tag, the top-level part letters its excerpts take, from the list's long-question
 * index (`lq.search`, one row per excerpt): `c/ii` counts as `c`. Every part of a question is
 * filed under some topic, so the letters of all a tag's rows are the whole question's parts.
 */
export function partLettersByTag(rows: readonly { source: TaggedParts }[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const { source } of rows) {
    if (!source.tag || !source.parts) continue;
    const letters = out.get(source.tag) ?? new Set<string>();
    for (const part of source.parts) letters.add(part.split('/')[0]);
    out.set(source.tag, letters);
  }
  return out;
}

/**
 * An excerpt that is only some of its question ("part of a 3-part question", design § 3.2
 * item 1): how many parts the whole question has. Undefined for MC, a whole question, an
 * excerpt taking every part the index names, or a tag the index does not know.
 */
export function wholeQuestionParts(source: TaggedParts, letters: ReadonlyMap<string, ReadonlySet<string>>): number | undefined {
  if (!source.parts || source.parts.length === 0) return undefined;
  const all = letters.get(source.tag);
  if (!all) return undefined;
  const own = new Set(source.parts.map((part) => part.split('/')[0]));
  const takesSome = [...all].some((letter) => !own.has(letter)) || source.parts.some((part) => part.includes('/'));
  return takesSome && all.size > 1 ? all.size : undefined;
}
