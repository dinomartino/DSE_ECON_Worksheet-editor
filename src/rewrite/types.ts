import type { AiClient, AiErrorInfo, ProviderPreset } from '@/ai/types';
import type { Glossary } from '@/glossary/types';
import type { Side, SlotKind, TextPath } from '@/model/textSlots';
import type { BiText, Question, TableBlock } from '@/model/types';
import type { DiagramView } from './diagrams';
import type { EditTarget } from '@/render/ir';

/**
 * ✦ Rewrite question (k-0687, user u-5gxb): one of the teacher's questions, MC or long, sent
 * to the AI to be written again, either about something else ("Change the focus": the
 * teacher says what) or in other words with the same meaning ("Reword"). The proposal is
 * the whole question beside the original; nothing is written until the teacher accepts.
 */

export type RewriteMode = 'focus' | 'reword';

/** `key`: a teacher-only text (answer, explanation, marking point), editable only when the
 *  collector is asked for it (`keyFields`, Modify this question, u-x2xl); Rewrite question sends
 *  them as read-only `key` lines instead. */
export type RewriteFieldKind = 'stem' | 'part' | 'statement' | 'option' | 'key' | 'cell' | 'diagram';

/**
 * `cell` (k-0887): the text of one table cell, only when the collector is asked for `figureFields`
 * (Modify this question). Its key is "T<table>r<row>c<column>", each counted from 1. `diagram`: a text
 * printed in a figure (curve name, axis title, point name, a pie slice or bar's name), key "G<figure>t<n>".
 */

/** One printed text the AI may rewrite: a paragraph of the stem or a part, a statement, an option. */
export interface RewriteField {
  /** Request-local: "stem1", "a1", "b.ii1", "s2", "B". Never an app id. */
  key: string;
  kind: RewriteFieldKind;
  path: TextPath;
  target?: EditTarget;
  /** "Stem", "(a)", "Option B": where it sits, as the review shows it. */
  label: string;
  /** The stored text as read (the stale guard). */
  text: BiText;
  /** Kind `key` and `cell`: which text it is (answer, explanation, marking point…; a table cell). */
  slotKind?: SlotKind;
}

/** Teacher-only words the rewrite must still fit: a model answer, a marking point, an explanation. */
export interface RewriteKeyLine {
  /** "(a) Answer", "(b) Marking point", "Explanation". */
  where: string;
  en: string;
  zh: string;
}

/** A table of the question as the AI is told of it: its key, size and whether merged cells hold it to cell text. */
export interface TableView {
  key: string;
  blockId: string;
  rows: number;
  columns: number;
  /** A merge (a spanned or covered cell) anywhere: rows and columns stay, only cell text changes. */
  merged: boolean;
  /** The table as stored when read, and its baseline (the same, as a string): Accept writes only while it still reads so. */
  table: TableBlock;
  baseline: string;
}

export interface RewriteQuestion {
  questionId: string;
  question: Question;
  /** "Question 3". */
  where: string;
  fields: RewriteField[];
  /** Languages the question is written in (a side with words in any field). */
  sides: Side[];
  /** MC only: the key as a letter, "C". */
  answer?: string;
  /** Modify (k-0887): each table the AI may add or remove rows and columns of, by key "T1" … */
  tables?: TableView[];
  /** Modify (k-0887): each figure of the question the AI may change, by key "G1" … */
  diagrams?: DiagramView[];
  /** Read-only context: a table in the question, cells split by " | ". */
  table: Partial<Record<Side, string[]>>;
  /** The answer, marking scheme and explanation, read-only. Empty when the teacher wrote none. */
  key: RewriteKeyLine[];
}

export interface RewriteRequest {
  mode: RewriteMode;
  /** Change the focus: what the teacher wants it to be about. Ignored for Reword. */
  focus: string;
}

export interface RewriteChange {
  path: TextPath;
  target?: EditTarget;
  key: string;
  kind: RewriteFieldKind;
  slotKind?: SlotKind;
  label: string;
  before: BiText;
  after: BiText;
  /** The sides that differ. */
  sides: Side[];
}

/** Something the teacher should look at before accepting. Never hides the proposal. */
export type RewriteWarning =
  /** Reword: a number of a text was lost or added. */
  | { code: 'numbers'; label: string; detail: string }
  /** Reword: options or statements read as moved. */
  | { code: 'order' }
  /** MC: the AI reads a different correct option now. */
  | { code: 'key'; from: string; to: string }
  /** The answer / marking scheme may no longer fit (the AI's reading). */
  | { code: 'answer'; why: { en: string; zh: string } }
  /** An EDB term (or the teacher's chosen one) the rewritten 中文 does not use. */
  | { code: 'term'; label: string; en: string; expected: string; found?: string };

export interface RewriteProposal {
  questionId: string;
  changes: RewriteChange[];
  /** The AI's one-line account of what it changed, in English and 中文. */
  summary: { en: string; zh: string };
  warnings: RewriteWarning[];
  /** EDB forms put in place of a wrong one in the rewritten 中文 (Check terms' safe fixes). */
  termFixes: Array<{ from: string; to: string }>;
}

export type RewriteResult =
  | { kind: 'proposal'; questionId: string; proposal: RewriteProposal }
  /** The AI changed nothing (or nothing readable came back). */
  | { kind: 'unchanged'; questionId: string; summary: { en: string; zh: string } }
  | { kind: 'failed'; questionId: string; error?: AiErrorInfo };

export interface RewriteDeps {
  client: AiClient;
  preset: ProviderPreset;
  /** The EDB glossary under the teacher's term choices; null = no term pins or checks. */
  glossary: Glossary | null;
}
