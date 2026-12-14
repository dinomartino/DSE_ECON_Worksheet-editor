import type { CreditJob } from '@/ai/credits';
import type { AiErrorInfo } from '@/ai/types';
import type { OutputMode, SavedCoverageReport, Worksheet } from '@/model/types';
import type { TranslateScope } from '@/translate/types';

/**
 * The AI door's contract: every AI action is an `AiVerb` registered in `./registry`,
 * offered by the one menu, run by `useAiRun`. Results are inserted directly (one commit,
 * one ⌘Z); review happens after, on the page and in the bar. Nothing here is persisted.
 */

/** What a verb acts on. Same union the translation engine already takes. */
export type AiScope = TranslateScope;

export type VerbGroup = 'translate' | 'check' | 'write' | 'create';

export interface VerbContext {
  worksheet: Worksheet;
  mode: OutputMode;
  scope: AiScope;
  /** Human label of the scope: "Whole paper", "Question 2", "3 questions", "This text". */
  scopeLabel: string;
  /**
   * The open paper's set, when it is in one and its papers are read (k-0489): every paper
   * with questions, in set order, the open one as the editor holds it. Read by the whole
   * set's coverage check only.
   */
  paperSet?: { name: string; papers: Worksheet[] };
}

export interface VerbAvailability {
  /** Right-hand count in the menu ("52 texts"); absent = no count shown. */
  count?: number;
  /** Unit after the count, e.g. "texts", "parts". */
  unit?: string;
  /** Greyed with this reason instead of runnable (e.g. "Nothing to fill here"). */
  disabledReason?: string;
}

export interface VerbInput {
  kind: 'text';
  label: string;
  placeholder: string;
  minChars: number;
}

export interface AiVerb {
  /** Stable id, 'translate.fill', 'check.terms', 'write.answers', 'create.fromSource', 'check.quality'. */
  id: string;
  group: VerbGroup;
  /** Menu order within its group (lower first). */
  order: number;
  label(ctx: VerbContext): string;
  /** null = not offered in this context (hidden). */
  available(ctx: VerbContext): VerbAvailability | null;
  /** True: needs a configured provider; the menu shows SetupCard first when none is set. */
  needsKey: boolean;
  /** One line under the label while highlighted, e.g. "Sends 52 texts to Gemini with your key". */
  sendsLine?(ctx: VerbContext, providerLabel: string): string;
  /**
   * What a run would send, in tokens, for "Uses about N credits" on the DSEcon Mentor
   * account (k-0519). Absent or null: no estimate shown.
   */
  estimate?(ctx: VerbContext): CreditJob | null;
  /**
   * False: never listed in the ✦ AI menu, still run by `useAiRun.startVerb` from its own door
   * (Regenerate explanation: the ✦ Write chat's New explanation button and ⌘K, k-0827 step 5).
   */
  menu?: false;
  /** Present when the teacher must give input before running (E3's pasted source). */
  input?: VerbInput;
  run(ctx: VerbContext, io: VerbIO, input?: string): Promise<VerbOutcome>;
}

export interface VerbIO {
  signal: AbortSignal;
  progress(done: number, total: number, label?: string): void;
  /**
   * Credits a request was charged, from DSEcon Mentor's receipt (`spentClient`): the bar says
   * what the run cost, as a chat reply's footer does (k-0907). A verb that never calls it shows
   * no cost line; an own key has no receipts.
   */
  spent?(credits: number): void;
}

/** How a reviewed thing shows on the page and in the bar. */
export type ReviewTone = 'inserted' | 'look' | 'failed' | 'finding';

export interface ReviewItem {
  id: string;
  tone: ReviewTone;
  /** `editTargetKey(target)` of the page text it lives on — highlight + scroll. */
  targetKey?: string;
  /** Scroll/select fallback when there is no text target (whole question). */
  questionId?: string;
  /** Card header: "Question 2 (b)". */
  where: string;
  /** Source text for context (translation), plain. */
  source?: string;
  /** Card lines: "EDB: 物價水平", "Bold not kept", "Two options are defensible". */
  notes: string[];
  /** The card's heading in place of the tone's ("Suggested wording"); the tone still colours it. */
  kicker?: string;
  /**
   * A proposed rewording (k-0549), per language it changes: the card shows the words taken
   * out and put in. Plain text, display only.
   */
  diff?: ReadonlyArray<{ side: 'en' | 'zh'; before: string; after: string }>;
  /** One-click action in the card: "Replace with 稅收承擔", "Remove". Commits once;
   *  `false` = nothing changed (the text moved on), so the item stays open. */
  action?: { label: string; run(): boolean | void };
  /** Its action ran: the card reads Done, no chip counts it. Set by `useAiRun.act`; taken off
   *  again by an Undo of that action (k-0809), so the suggestion is open again. */
  resolved?: true;
  /** Resolved, but its question has changed since by something else (another AI tool, typing):
   *  the page text is no longer what this card wrote, so it marks nothing (k-0809). Set by `useAiRun`. */
  faded?: true;
}

/** A findings outcome's bar after a card's action, re-read from the paper as it is now. */
export interface FindingsRefresh {
  summary: string;
  applyAll?: { label: string; run(): void };
  dismissLabel?: string;
}

export type VerbOutcome =
  /** Something was written: `undo` reverts exactly that one commit (null once stale). */
  | { kind: 'inserted'; summary: string; items: ReviewItem[]; undo: { run(): void; live(): boolean } | null; showSide?: 'en' | 'zh'; showTeacher?: boolean }
  /** Nothing written, things to look at (Check terms, Quality check). */
  | {
      kind: 'findings';
      summary: string;
      items: ReviewItem[];
      applyAll?: { label: string; run(): void };
      refresh?(): FindingsRefresh;
      /** The bar's closing button in place of Done ("Discard": nothing accepted is kept otherwise). */
      dismissLabel?: string;
      /** The cards sit by teacher-only text: switch the page to the teacher version (k-0801). */
      showTeacher?: boolean;
      /** Open the first card as the bar appears: the run is a comparison to read (k-0801). */
      openFirst?: boolean;
    }
  | { kind: 'nothing'; summary: string }
  /**
   * A report to read (Check syllabus coverage): the saved check `record` (k-0489 v2). `fresh`:
   * this run made it, so it is kept with the paper (`keepCoverageReport`) as the bar opens;
   * otherwise it is the one already kept, reopened (Last coverage report).
   */
  | { kind: 'report'; summary: string; record: SavedCoverageReport; fresh: boolean }
  | { kind: 'error'; error: AiErrorInfo };
