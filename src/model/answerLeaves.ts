/**
 * What the AI answer writer (`src/answers/`) may fill on a question, through the registry
 * hook `mapAnswers`. Shapes, not question types: a `written` leaf takes a model answer and
 * a mark scheme; a `choice` leaf takes one rationale per option.
 */
import type { EditTarget } from '@/render/ir';
import { isSchemeEmpty } from './markScheme';
import type { MarkScheme } from './markSchemeTypes';
import { isBiTextEmpty } from './text';
import { patch } from './textSlots';
import type { BiText } from './types';

interface LeafBase {
  /** Unique within its question ("part:P1/sub:S2"). Request-local; never stored. */
  key: string;
  /** "(b)(ii)", as the text walker labels the leaf's own text; '' for the whole question. */
  label: string;
  /** Identity changes whenever the leaf or the text it answers does: the stale guard. */
  stamp: object;
}

export interface WrittenLeaf extends LeafBase {
  shape: 'written';
  /** The marks the paper prints on this leaf; absent = none (no scheme is written). */
  marks?: number;
  /** The leaf's own question text is empty: nothing to answer. */
  blank: boolean;
  answer?: BiText;
  scheme?: MarkScheme;
  /** Where the answer prints in the teacher version. */
  answerTarget: EditTarget;
}

export interface ChoiceOptionLeaf {
  id: string;
  /** "A", as printed in version A. */
  letter: string;
  rationale?: BiText;
  /** No text and no figure. */
  blank: boolean;
  /** Where its rationale prints in the teacher version. */
  target: EditTarget;
}

export interface ChoiceLeaf extends LeafBase {
  shape: 'choice';
  options: ChoiceOptionLeaf[];
  /** Index into `options`; out of range = no key set. */
  answerIndex: number;
  /**
   * The question's own explanation (why the key is correct), where the type has one; written
   * only by a `replace` fill (Regenerate explanation, k-0801). Absent = none written.
   */
  explanation?: BiText;
  /** Where that explanation prints in the teacher version; absent = the type has none. */
  explanationTarget?: EditTarget;
}

export type AnswerLeaf = WrittenLeaf | ChoiceLeaf;

export type AnswerFill =
  /**
   * `replace` (k-0971 follow-up, u-ud5k: the teacher asked the question chat to change an answer
   * or its marking scheme): the given answer and scheme replace what is there; the old scheme's
   * print style (`display`) stays. Without it only empty fields are written.
   */
  | { shape: 'written'; answer?: BiText; scheme?: MarkScheme; replace?: true }
  /**
   * Option id → rationale. `replace` (k-0801, Regenerate explanation): the given rationales and
   * `explanation` replace what is there; without it only empty fields are written.
   */
  | { shape: 'choice'; rationales: Readonly<Record<string, BiText>>; explanation?: BiText; replace?: true };

/** Return a fill to write, or undefined to leave the leaf. */
export type AnswerVisitor = (leaf: AnswerLeaf) => AnswerFill | undefined;

/**
 * A written fill onto its stored leaf. Only an empty answer or scheme is written, so
 * nothing a teacher wrote is ever replaced unless the teacher asked for the change (`replace`,
 * accepted from a card that showed before and after); `leaf` itself when nothing was.
 */
export function fillWritten<T extends { answer?: BiText; scheme?: MarkScheme }>(leaf: T, fill: AnswerFill | undefined): T {
  if (!fill || fill.shape !== 'written') return leaf;
  const changes: Partial<T> = {};
  if (fill.answer && (fill.replace || isBiTextEmpty(leaf.answer))) changes.answer = fill.answer;
  if (fill.scheme && (fill.replace || isSchemeEmpty(leaf.scheme))) {
    const display = leaf.scheme?.display;
    changes.scheme = display && !fill.scheme.display ? { ...fill.scheme, display } : fill.scheme;
  }
  return patch(leaf, changes);
}

/** A choice fill onto one option: only an empty rationale is written, unless the fill replaces. */
export function fillRationale<T extends { id: string; rationale?: BiText }>(option: T, fill: AnswerFill | undefined): T {
  if (!fill || fill.shape !== 'choice') return option;
  const next = fill.rationales[option.id];
  return next && (fill.replace || isBiTextEmpty(option.rationale)) ? patch(option, { rationale: next } as Partial<T>) : option;
}

/** A choice fill onto the question's explanation: the same rule as `fillRationale`. */
export function fillExplanation<T extends { explanation?: BiText }>(question: T, fill: AnswerFill | undefined): T {
  if (!fill || fill.shape !== 'choice' || !fill.explanation) return question;
  return fill.replace || isBiTextEmpty(question.explanation) ? patch(question, { explanation: fill.explanation } as Partial<T>) : question;
}
