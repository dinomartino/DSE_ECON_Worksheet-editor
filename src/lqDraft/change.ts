import type { TurnPart } from '@/questionStudio/understand';
import { typedSize, type DraftSize } from './size';
import type { LqDraft } from './types';

/**
 * Changing a long-question draft in the ✦ Write chat (k-0906): the same request as a new draft
 * (`prompt.ts`), with the draft itself as `change` and the teacher's words as what to change. The
 * model returns that question with the change made, not a new one: case, data, parts and marks
 * stay unless the words ask otherwise. Only a change request carries these rules, so a new draft's
 * request is byte for byte as before.
 */

/** How the change goes (the chat's quick words, `plan/types.ts:ChangeHow`). */
export type LqChangeHow = 'harder' | 'easier' | 'reword' | 'focus' | 'change';

export interface LqEdit {
  /** The draft as it is now. */
  question: LqDraft;
  how: LqChangeHow;
  /** What the words touch, as the chat read them; [] = not said. */
  parts: readonly TurnPart[];
}

export const LQ_CHANGE_RULES = [
  'Changing a question: `change` is given. `change.question` is the teacher\'s current question with its scheme, in the shape you reply in. Do not write a new question: return that question with the change `request` asks for made, and everything else kept: the case, the data, the parts, the marks and every word the change does not need to touch.',
  '- `change.how`, when given: "harder" or "easier" = the same case made harder or easier for HKDSE candidates (command words, the reasoning a part asks for, the data); "reword" = the same ideas, parts and marks in new wording; "focus" = the same case turned to what `request` names.',
  '- `change.touch`, when given, names what the teacher asked to change (stem, table, numbers, marking scheme, language); leave the rest as it is.',
  '- Keep every scheme matching its part: when a part, its marks or its data change, rewrite its scheme to fit, in the same HKEAA notation.',
  '- `totalMarks` and `numberOfParts` are the question\'s size now; keep it unless `request` states another.',
  '- `previous` and the rule about it do not apply.',
].join('\n');

/** The words a chat part is told to the model as; a part an LQ doesn't have (options, statements, diagram) is left out. */
const TOUCH: Partial<Record<TurnPart, string>> = {
  stem: 'stem',
  table: 'table',
  numbers: 'numbers',
  answer: 'marking scheme',
  explanation: 'marking scheme',
  language: 'language',
};

/** `change` as the request sends it: the draft, and how and what only when said. */
export function changePayload(edit: LqEdit): Record<string, unknown> {
  const touch = [...new Set(edit.parts.flatMap((p) => (TOUCH[p] ? [TOUCH[p]] : [])))];
  return { question: edit.question, ...(edit.how !== 'change' ? { how: edit.how } : {}), ...(touch.length ? { touch } : {}) };
}

/** A draft's total (a part with sub-parts counts its sub-parts). */
const totalOf = (draft: LqDraft): number =>
  draft.parts.reduce((sum, p) => sum + (p.subParts.length ? p.subParts.reduce((s, sub) => s + Math.max(0, sub.marks), 0) : Math.max(0, p.marks)), 0);

/** The size a change keeps: what the words state ("make it 12 marks"), else the draft's own total and parts. */
export function changeSize(text: string, draft: LqDraft): DraftSize {
  const typed = typedSize(text);
  const marks = typed.marks ?? totalOf(draft);
  const parts = typed.parts ?? Math.max(1, draft.parts.length);
  return { ...(marks > 0 ? { marks: { min: marks, max: marks } } : {}), parts: { min: parts, max: parts } };
}

