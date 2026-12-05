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
