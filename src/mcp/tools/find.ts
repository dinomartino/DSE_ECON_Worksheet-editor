import { computeNumbering, type NumberedQuestion } from '@/model/numbering';
import type { Worksheet } from '@/model/types';

/** A question named by its printed number or its id (both from get_paper). */
export interface QuestionRef {
  number?: number;
  id?: string;
}

export const QUESTION_REF_SCHEMA = {
  number: { type: 'integer', minimum: 1, description: 'The question number as printed (from get_paper).' },
  id: { type: 'string', description: 'The question id (from get_paper). Use this when numbers restart by section.' },
};

export function questionRefOf(args: Record<string, unknown>): QuestionRef {
  const number = typeof args.number === 'number' && Number.isInteger(args.number) ? args.number : undefined;
  const id = typeof args.id === 'string' && args.id ? args.id : undefined;
  return { number, id };
}

/**
 * The question a ref names, or why not. A number that more than one question carries
 * (numbering restarts by section) is ambiguous: the caller must use the id.
 */
export function findQuestion(worksheet: Worksheet, ref: QuestionRef): NumberedQuestion | 'missing' | 'ambiguous' | 'none' {
  if (ref.id === undefined && ref.number === undefined) return 'none';
  const all = computeNumbering(worksheet).questions;
  if (ref.id !== undefined) return all.find((n) => n.question.id === ref.id) ?? 'missing';
  const hits = all.filter((n) => n.number === ref.number);
  if (hits.length > 1) return 'ambiguous';
  return hits[0] ?? 'missing';
}
