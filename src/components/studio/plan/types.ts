import type { CreditJob } from '@/ai/credits';
import type { LanguageMode } from '@/model/types';
import type { Level, StudioDeps } from '@/questionStudio/types';
import type { TurnPart } from '@/questionStudio/understand';

/**
 * The contract between the ✦ Write chat's reader and its screens (k-0876 step 3,
 * `Outbox/k-0876/step3-interface.md`, DESIGN.md § 3). The reader (`plan/read.ts`, built by the
 * editor-chat-read worker) turns a message and what it is about into a plan or a question back;
 * the chat (`chatStore.ts`, `WritePanel.tsx`, `PlanCard.tsx`) shows it, says its cost, and runs it
 * on Go. Nothing here spends a credit.
 *
 * Change this file only by agreement in the interface note: both sides build against it.
 */

/**
 * A question as the teacher sees it on the page, in one number space (decision 3a): a question
 * of the paper by the number it prints as, or a draft on the page by the number it would print
 * as ("Q16 (draft)"). A draft added to the paper is a `question` from then on.
 */
export type Target =
  | { kind: 'question'; questionId: string; number: string }
  /** An MC draft of the paper chat (`ChatDraft.id`), not yet in the paper. */
  | { kind: 'draft'; draftId: string; number: string }
  /** A long-question draft of the paper chat (`ChatLongDraft.id`), not yet in the paper. */
  | { kind: 'longDraft'; draftId: string; number: string };

/** One line of the paper's question list the reader is given (DESIGN.md § 3). */
export interface PaperItem {
  target: Target;
  /** A long question with lettered Sources: a DRQ (k-1029). */
  drq?: true;
  /** MC (or a draft of one) rather than a long question. */
  mc: boolean;
  /** No words yet (Draft would fill it). */
  empty: boolean;
  /** Its first ~80 characters, in the paper's first language. */
  text: string;
  /** Its key point tag, when it has one. */
  keyPoint?: string;
}

/** Everything a message is read with. Built by the chat (`chatStore.ts`), never by the reader. */
export interface ReadContext {
  text: string;
  /** Chips: what a door or Ask about this attached, in order. */
  attached: readonly Target[];
  /** The dashed "selected on the page" chip: a hint the reader may use, not an attachment. */
  selected?: Target;
  /** What the last plan worked on (replaces "recent drafts"). */
  focus: readonly Target[];
  /** References in the composer (a reference alone never means New). */
  refs: number;
  /** Every reference in the composer is a whole DRQ (k-1092): an empty box then plans one. */
  refsDrq?: boolean;
  /** ⚙ pinned MC or LQ (decision 4a); undefined = Auto. ⌘K "Draft an LQ" sets 'lq'. */
  kind?: 'mc' | 'lq';
  /** Paper 1 is MC only. */
  paper: 'paper1' | 'other';
  /** The section at the cursor holds long questions (Auto then leans LQ). */
  cursorLq: boolean;
  /** Every question and draft on the page, in page order. */
  items: readonly PaperItem[];
}

/** How a change goes (the question chat's quick words and a typed change). */
export type ChangeHow = 'harder' | 'easier' | 'reword' | 'focus' | 'change';

/**
 * What the chat would do (DESIGN.md § 3 "What it can decide"). The reader fills what the words
 * say; the chat fills the rest from the paper and ⚙ (where new questions go, language, level).
 */
export type Plan =
  | {
      kind: 'new';
      qtype: 'mc' | 'lq';
      /** From the words; 1 when they don't say. */
      count: number;
      /** "one more like Q3": that question or draft as the example. */
      like?: Target;
      level?: Level;
      language?: LanguageMode;
      marks?: number;
      parts?: number;
      /**
       * A whole data-response question (k-1029, develop builds): with `qtype: 'lq'`, which is what
       * a build before it shows and runs. Go makes its plan; the teacher's Write makes the rest.
       */
      drq?: true;
    }
  /**
   * One question or draft; an empty paper question is drafted into. `parts`: what it may touch
   * ([] = the whole question); `options` (k-0964): which options, 0 = A, when the words or the
   * chips name them (absent = whichever the change needs).
   */
  | { kind: 'change'; target: Target; how: ChangeHow; parts: TurnPart[]; options?: number[] }
  /** Several questions or drafts, one card each ("make them all easier"); `parts` and `options` as for a change. */
  | { kind: 'rewrite'; targets: Target[]; how: ChangeHow; parts: TurnPart[]; options?: number[] }
  /** Regenerate these MCs' explanations (`write.explanation`; a draft's in its new version). */
  | { kind: 'explanation'; targets: Target[] }
  /** Improve wording (`check.wording`) on these questions; a draft's language in its new version. */
  | { kind: 'wording'; targets: Target[] }
  /** Nothing changes: a short answer about these (the answer read, `studio.pick` with no syllabus). `reply` when the read already wrote it. */
  | { kind: 'answer'; targets: Target[]; reply?: string };

export type PlanKind = Plan['kind'];

/** Who decided: the rules on this computer, Jev (`studio.read`), or the intent-only main read. */
export type ReadBy = 'rules' | 'jev' | 'main';

/** The rules' read, run as the teacher types (free, instant): the live plan line under the box. */
export interface RulesRead {
  /** The plan the words name; undefined when the rules can't tell. */
  plan?: Plan;
  /** Sure enough to run on Send with no plan card (decision 1a: the plan was on screen first). */
  sure: boolean;
  /** Other readings, for "Not right?" and "Not that ▾", most likely first. */
  others: Plan[];
  /**
   * Sure of the question and the action, not of the part (k-0964 D: "the explanation of option
   * D", its words or the explanation?): Send shows the plan card with the other parts one tap
   * away, and reads nothing (nothing is spent).
   */
  confirm?: boolean;
  /** MC or LQ can't be told from the words (k-1137): `others` holds one of each; Send asks, and reads nothing. */
  askKind?: boolean;
}

/** What Send's read ends in: a plan card (Go / Not that), or a question back. */
export type ReadResult =
  | { route: 'plan'; plan: Plan; others: Plan[]; by: ReadBy }
  /** The reader can't tell: one button per reading. `about`: the questions it is unsure between. */
  | { route: 'ask'; choices: Plan[]; about: Target[]; by: ReadBy };

/** What the reader needs to call Jev or the main model. Jev only on DSEcon Mentor credits. */
export type ReadDeps = Pick<StudioDeps, 'client' | 'preset'> & { jev: boolean };

/** `plan/read.ts`'s two entry points (the reader worker's side). */
export interface Reader {
  /** Free and synchronous: the rules only. */
  rules(ctx: ReadContext): RulesRead;
  /** Send: the rules, then Jev, then the intent-only main read (no syllabus). Never writes anything. */
  read(ctx: ReadContext, deps: ReadDeps, signal: AbortSignal): Promise<ReadResult>;
  /** What the read itself would cost when the rules aren't sure, for "I'll read this first · under 1 credit". */
  readJob(ctx: ReadContext, deps: Pick<ReadDeps, 'jev'>): CreditJob | null;
}
