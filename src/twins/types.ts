/**
 * Twin set 變式題 (k-0983, `docs/design/past-paper-twins.md`): new questions that teach exactly the
 * concept of past-paper questions the teacher picked, for students who already went through
 * those questions in class. Types only. The engine is pure over injected deps, like the
 * Question studio's (`src/questionStudio/`), whose writer, checks and blind solve it reuses:
 * no React, no store, no Settings.
 */
import type { BiDraft } from '@/generate/types';
import type { Side } from '@/model/textSlots';
import type { SourceQuestion, TwinTrap } from '@/questionStudio/types';

/**
 * A question the teacher picked. Its words go to the AI whole (decisions u-jwwy, u-49it); its
 * `source.label` ("2019 Mock P1 Q3") never does: the model is never told a year, paper or number.
 */
export interface TwinOriginal {
  /** Unique in the set: the source's own id (a bank tag, or a question id). */
  id: string;
  source: SourceQuestion;
  /** The key point the question is filed under (a bank or teacher tag), when known: the card read's fallback. */
  keyPoint?: string;
}

/**
 * What a twin must keep (plan § 2): the key point, the exact concept, the slip behind each
 * wrong option, and what the teacher said in class. Read by the AI (`card.ts`), changed by the
 * teacher on the Set up step.
 */
export interface ConceptCard {
  /** A key point code, `C.ped`; '' = none known (the twin cannot be written until one is). */
  keyPoint: string;
  /** The one idea the question makes a student work out; '' on a side = none read. */
  concept: BiDraft;
  /** One per wrong option of the original, by its index there. */
  traps: TwinTrap[];
  /** What the teacher said about the question in class ('' = nothing). */
  note: string;
  /** `ai`: read by the AI; `computer`: the AI gave none, so only what the computer knows (the question's tag). */
  by: 'ai' | 'computer';
}

/** The Set up step's choices that reach the writer (plan § 1). */
export interface TwinOptions {
  /** The sides the twins are written in. */
  sides: readonly Side[];
  /** Draw a diagram where the original has one (the studio's diagram path). */
  diagrams: boolean;
  /** Send each wrong option's slip, so the twin's wrong options rest on the same ones. */
  traps: boolean;
}
