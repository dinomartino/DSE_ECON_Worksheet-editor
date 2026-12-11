import { isSchemeEmpty } from '@/model/markScheme';
import type { QuestionPart, QuestionSubPart, StructuredQuestion } from '@/model/types';

/** The question's answer leaves in print order: each part without sub-parts, and each sub-part. */
export function leavesOf(question: StructuredQuestion): Array<QuestionPart | QuestionSubPart> {
  return question.parts.flatMap((part) => (part.subParts?.length ? part.subParts : [part]));
}

export const leafCount = (question: StructuredQuestion): number => leavesOf(question).length;

/** Leaves whose marking scheme a co-marker could read. */
export const schemedLeaves = (question: StructuredQuestion): number => leavesOf(question).filter((leaf) => !isSchemeEmpty(leaf.scheme)).length;
