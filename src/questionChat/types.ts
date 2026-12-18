import type { AiClient, AiErrorInfo, ProviderPreset } from '@/ai/types';
import type { AnswerMode, ProposedAnswer } from '@/answers/propose';
import type { AnswerPlan, AnswerWrite } from '@/answers/types';
import type { ItemDraft } from '@/generate/types';
import type { Glossary } from '@/glossary/types';
import type { DraftSize } from '@/lqDraft/size';
import type { Side, SlotKind } from '@/model/textSlots';
import type { TurnPart } from '@/questionStudio/understand';
import type { OutlineItem } from '@/lqDraft/layoutEdit';
import type { StructuredQuestion } from '@/model/types';
import type { MarkChange } from '@/rewrite/marks';
import type { DiagramChange } from '@/rewrite/diagrams';
import type { TableChange } from '@/rewrite/tables';
import type { RewriteChange, RewriteFieldKind, RewriteMode, RewriteQuestion, RewriteWarning } from '@/rewrite/types';

/**
 * ✦ Draft this question / ✦ Modify this question (u-x2xl): a chat about the one selected
 * question. Every reply is a proposal for that same question, shown before anything lands;
 * Accept writes it in place (one commit, one Undo). It never adds a question.
 *
 * - Draft: an empty or near-empty question written whole from what the teacher asks (the
 *   question's own type, the paper's languages). Pictures, tables and diagrams already in it stay.
 * - Modify: the question's own texts changed as the teacher asks, one for one (the Rewrite
 *   engine's fields, its answer, explanation and marking points included), an MC key moved
 *   when the AI says so, and a long question's marks (each part's, sub-part's and marking
 *   point's, `rewrite/marks.ts`, u-qjry). Formatting, tables and figures are kept.
 * - Modify's quick actions (k-0808, u-8hko): Change the focus and Reword, Rewrite question's two
 *   modes folded in. They run the Rewrite engine on the one question (`quickOnce`), so its
 *   safeguards come along: EDB terms and the teacher's wordings kept, the answer and marking
 *   scheme sent read-only with a warning when they may no longer fit, an MC key the AI reads as
 *   moved flagged (never moved), and for Reword a number or the order of the options that moved.
 */

/**
 * `answer` (k-0971): Write the answer, the answers the question lacks (`answers/propose.ts`).
 * `layout` (k-0970): a long question's layout changed on the computer, no AI (`./layout.ts`).
 */
export type ChatMode = 'draft' | 'modify' | 'answer' | 'layout';

/** One earlier exchange, sent so a follow-up reads in context. */
export interface ChatExchange {
  teacher: string;
  /** The AI's one-line account of what it did, in the interface language's side first. */
  ai: string;
}

/** What one message asks for, with what came before it. */
export interface ChatAsk {
  /** The teacher's newest message. Change the focus: what to test instead; Reword: ''. */
  message: string;
  /** One of Modify's quick actions (k-0808): Rewrite question's mode, run on this one question. */
  quick?: RewriteMode;
  /** Earlier exchanges in this chat, oldest first (the last few). */
  history: ChatExchange[];
  /** The parts the teacher picked on the target chips (k-0964 B): a Modify is cut to them (`scope.ts`). */
  scope?: ChatScope;
  /** Write the answer's button (k-0971): the answers the question lacks, whatever `message` says. */
  answer?: true;
}

/** What a Modify may touch (k-0964 B): these parts ([] = all), the options by index (0 = A; none = all). */
export interface ChatScope {
  parts: TurnPart[];
  options?: number[];
}

/** A change the model sent that was outside the parts picked, left as it was (named on the card). */
export interface OutsideChange {
  kind: RewriteFieldKind;
  /** The field's label, as the card names it ('' for the key letter, a table's or a figure's reshape). */
  label: string;
  slotKind?: SlotKind;
}

export interface DraftProposal {
  kind: 'draft';
  questionId: string;
  draft: ItemDraft;
  summary: { en: string; zh: string };
}

export interface ModifyProposal {
  kind: 'modify';
  questionId: string;
  changes: RewriteChange[];
  /** MC: the key moves, from → to ("C" → "B"). */
  answer?: { from: string; to: string };
  /** LQ: marks of parts, sub-parts and marking points that change. */
  marks: MarkChange[];
  /** Rows and columns added or removed (k-0887); a table's cell words are in `changes`. Absent = none. */
  tables?: TableChange[];
  /** Figures moved, reshaped, added to or removed from (k-0887); a figure's words are in `changes`. Absent = none. */
  diagrams?: DiagramChange[];
  summary: { en: string; zh: string };
  warnings: RewriteWarning[];
  termFixes: Array<{ from: string; to: string }>;
  /** Made by a quick action (k-0808), or a follow-up to one: shown as before / after, held to its checks. */
  quick?: RewriteMode;
  /** What the model changed outside the parts picked, left as it was (k-0964 B). Absent = nothing. */
  outside?: OutsideChange[];
}

/**
 * Write the answer (k-0971, u-sz5w): the answers the question lacks, each beside where it goes.
 * Accept writes only into what is still empty (`answers/apply.ts`), never over an answer. A
 * change (u-ud5k, `mode: 'change'`): the parts the teacher asked to change, before and after;
 * Accept replaces those, unless the part changed meanwhile.
 */
export interface AnswerProposal {
  kind: 'answer';
  questionId: string;
  worksheetId: string;
  /** `write`: what the question lacked; `change`: what the teacher asked to change. */
  mode: AnswerMode;
  /** The plan the run read (a follow-up refines these same targets). */
  plan: AnswerPlan;
  answers: ProposedAnswer[];
  /** What Accept writes, each with its stale guard. */
  writes: AnswerWrite[];
  /** Parts that already had their answer, left as they are ('' = the whole question). */
  kept: string[];
  /** MC: the AI reads another option as correct. The key is never moved. */
  keyCheck?: { key: string; ai: string };
  summary: { en: string; zh: string };
}

/**
 * A long question's layout changed (k-0970, u-uepu): parts opened out, nested, merged, removed,
 * moved, or given new marks, made on the computer with their words, marks, schemes and answer
 * lines (`./layout.ts`). Accept writes `next` only while the question still reads as it did.
 */
export interface LayoutProposal {
  kind: 'layout';
  questionId: string;
  /** The question as Accept writes it. */
  next: StructuredQuestion;
  /** The layout now and after Accept, leaf by leaf. */
  before: OutlineItem[];
  after: OutlineItem[];
  summary: { en: string; zh: string };
  /** A split the AI wrote (k-0970): each new place's words, in the paper's languages, to read before Accept. */
  wrote?: Array<{ label: string; text: { en: string; zh: string } }>;
  /** New places whose marking points do not add up to their marks: the card says to check them. */
  schemeOff?: string[];
}

export type ChatProposal = DraftProposal | ModifyProposal | AnswerProposal | LayoutProposal;

export type ChatResult =
  | { kind: 'proposal'; proposal: ChatProposal }
  /** The AI changed nothing; its words say why (a question it could not do, say). */
  | {
      kind: 'unchanged';
      summary: { en: string; zh: string };
      outside?: boolean;
      /**
       * Write the answer's card as a kept thread saves it (k-0971): what it proposed, to show. A
       * build before it reads the summary alone (it knows no answer proposal).
       */
      answered?: Pick<AnswerProposal, 'answers' | 'kept' | 'keyCheck'> & { mode?: AnswerMode };
      /** A layout card as a kept thread saves it (k-0970): before and after, to show. Older builds read the summary alone. */
      layout?: Pick<LayoutProposal, 'before' | 'after'>;
    }
  | { kind: 'failed'; error?: AiErrorInfo };

export interface ChatDeps {
  client: AiClient;
  preset: ProviderPreset;
  /** The EDB glossary under the teacher's term choices; null = no pins or term checks. */
  glossary: Glossary | null;
}

/** The selected question, read for a chat. */
export interface ChatQuestion {
  questionId: string;
  mc: boolean;
  /** "Question 3" / "第 3 題". */
  where: string;
  /** The languages the paper is written in: Draft writes exactly these. */
  paperSides: Side[];
  /** Modify's view: every text the AI may change, its key included. Null: no words yet. */
  rewrite: RewriteQuestion | null;
  /** Characters of printed words (stem, parts, statements, options), the longer side. */
  printedChars: number;
  /** Pictures, diagrams, tables and sources already in it (kept by Draft). */
  figures: number;
}

/** A question the teacher picked to follow (Past papers · My questions, or a real long question found for them), as text. */
export interface ReferenceText {
  /** "DSE2019/P1/Q12", or the teacher's paper and number. */
  label: string;
  /**
   * What it is (u-hojd: references may be of either kind, whatever is being written): an MC
   * (stem, options, key) or a long question (parts, marks, scheme). The prompt reads a
   * reference of the other kind for its concept and context, not its shape. Absent = 'mc'.
   */
  kind?: 'mc' | 'lq';
  /** A long question's total and parts (a question with no parts is one), sent with it (u-28of). */
  marks?: number;
  parts?: number;
  /** Its words in the paper's languages (a language it lacks is left out). */
  text: Partial<Record<Side, string>>;
}

/**
 * What the teacher set in the ✦ Write tab for drafting this question (u-cq0j): prefilled from
 * the question and the paper, every part editable, none required. The message overrides it.
 */
export interface DraftBrief {
  /** The EDB key point it is on, "C3 · Price elasticity of demand"; absent = the AI reads it from the words and references. */
  keyPoint?: string;
  level: 'easier' | 'same' | 'harder';
  /** MC: plain options or a combination item (statements); 'any' = the AI's choice. */
  form: 'any' | 'plain' | 'combination';
  /** A long question's total, exactly; absent = the paper's usual. */
  marks?: number;
  /** A long question's number of parts; absent = the AI's choice. */
  parts?: number;
  /**
   * u-28of: with ⚙ on Any, the size of the long questions the teacher picked (a range such as
   * 2–3 marks, one part); `marks` / `parts` win where set.
   */
  size?: DraftSize;
  /** Questions to follow (style and idea, never copied). */
  references: ReferenceText[];
}
