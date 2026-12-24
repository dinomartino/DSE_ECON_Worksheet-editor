/**
 * The DRQ writer's engine (k-0855, plan k-0830 § 2 Phase 2a; user u-27t8, u-z26m, D5, D7, D8):
 * a whole HKDSE Paper 2 data-response question in two AI steps and one local one, like
 * `src/lqDraft/`:
 *
 * 1. **plan**: what the teacher asked → Sources A, B, C… (kind, caption, where the figures come
 *    from) and the parts (key point, the sources each refers to, marks), the essay last. The
 *    AI picks the key points (u-lm1c); the teacher may edit the plan before step 2.
 * 2. **write**: the plan → every source's content and every part's words, EN and 中, with
 *    HKEAA-notation schemes for the point-marked parts and, for the essay (D5), its question,
 *    the two-strategy table and an unmarked comparison grid only (each criterion: strategy 1,
 *    strategy 2, which does better; k-0830): no marks, no levels, no EC wording from the model
 *    (the essay's content max and HKEAA's standard EC rows are set here).
 * 3. **check** (on the computer, free): every "Refer to Source X" letter exists and every source
 *    is used; total 26–30, essay 13–14; each Source figure traces to a fact or is marked
 *    illustrative (D7: none with news input); EN and 中 numbers agree; no sentence copied
 *    from an article or a bank DRQ; EDB terms (the glossary). Since k-0830: the essay is a real
 *    choice, every part needs its sources, the key answers what is asked (`answers.ts`), the data
 *    adds up (`data.ts`) and is credited.
 *
 * The draft is built with today's DRQ builders (`model/drq.ts`): an ordinary structured
 * question whose stem holds `source` blocks, so nothing new is stored. Types only here; the
 * engine is pure over injected deps. No UI (the chat door is 2c), no MCP (2b).
 */
import type { AiErrorInfo, AiClient, ProviderPreset } from '@/ai/types';
import type { Glossary } from '@/glossary/types';
import type { SchemeDraft, SubPartDraft } from '@/lqDraft/types';
import type { BiDraft } from '@/generate/types';
import type { SourceKind } from '@/model/drq';
import type { Side } from '@/model/textSlots';
import type { StructuredQuestion } from '@/model/types';

export type { BiDraft, SchemeDraft, SubPartDraft };

/**
 * What a Source can be: today's DRQ source kinds (`model/drq.ts:SOURCE_KINDS`, no pie) and a
 * picture, which the model only describes: the teacher adds it (no AI picture, no redrawing).
 * The panel's ninth kind, an empty frame, is nothing a writer would choose.
 */
export type DrqSourceKind = SourceKind | 'picture';

/**
 * Where a fact comes from. `brief`: the teacher's own words or facts; `article`: an article the
 * teacher gave (news input); `official`: official statistics the model names in `from`, for the
 * teacher to check; `illustrative`: made up for teaching (D7: only when marked, never with news).
 */
export type FactOrigin = 'brief' | 'article' | 'official' | 'illustrative';

export const FACT_ORIGINS: readonly FactOrigin[] = ['brief', 'article', 'official', 'illustrative'];

export interface FactDraft {
  /** `F1`, `F2`…: what a source's `facts` name. */
  id: string;
  text: BiDraft;
  origin: FactOrigin;
  /** The outlet and date, the official table, or '' (brief, illustrative). */
  from: string;
}

export interface ChartDraft {
  categories: BiDraft[];
  series: Array<{ label: BiDraft; values: number[] }>;
  yTitle: BiDraft;
  xTitle: BiDraft;
}

/** One person's view: a views table row, a forum bubble, or a stakeholder box. */
export interface ViewDraft {
  who: BiDraft;
  says: BiDraft;
}

/**
 * One Source as the model writes it. Flat, every field present (a strict JSON schema has no
 * unions); only the fields its `kind` reads are used.
 */
export interface SourceDraft {
  /** `A`, `B`…: printed in the caption and named by the parts. */
  letter: string;
  kind: DrqSourceKind;
  /** The caption after "Source A: " / "資料A：". */
  caption: BiDraft;
  /** `text`: the extract, one paragraph each, in our own words. */
  paragraphs: BiDraft[];
  /** `table`: rows of cells, the heading row first. */
  table: BiDraft[][];
  /** `barChart`, `lineChart`. */
  chart: ChartDraft;
  /** `views`, `forum`, `stakeholders`. */
  views: ViewDraft[];
  /** `stakeholders`: the issue in the middle. */
  issue: BiDraft;
  /** `picture`: what the teacher should put there, in English. Never printed. */
  picture: string;
  /** "Adapted from …" or "Source: department, year", printed under the frame; empty when none. */
  credit: BiDraft;
  /** The facts this source's figures come from. */
  facts: string[];
  /** Its figures are made up for teaching (D7). */
  illustrative: boolean;
}

/** The figure or sentence of one Source a part can't be answered without. Never printed. */
export interface NeedDraft {
  /** The source's letter. */
  source: string;
  /** Its words or figures, copied from the source. */
  words: BiDraft;
}

/** A point-marked part: `lqDraft`'s part with the sources it refers to and its key point. */
export interface DrqPartDraft {
  /** Letters of the sources its "Refer to …" names; the paper writes that sentence, not the model. */
  sources: string[];
  /** What the answer must use from them, one or more. */
  needs: NeedDraft[];
  /** The EDB key point code it tests. */
  keyPoint: string;
  text: BiDraft;
  marks: number;
  scheme: SchemeDraft;
  subParts: SubPartDraft[];
}

/** What one strategy does under one criterion, its points unmarked (D5). */
export interface CriterionSideDraft {
  points: BiDraft[];
  /** Letters of the sources these points use. */
  sources: string[];
}

/** One row of the essay key's comparison grid. */
export interface CriterionDraft {
  /** "price level": one of the criteria the question names. */
  name: BiDraft;
  /** The first strategy, then the second. */
  options: CriterionSideDraft[];
  /** 1 or 2 = that strategy does better here; 0 = it depends. */
  better: 0 | 1 | 2;
  /** Why, or on what it depends. */
  why: BiDraft;
}

/**
 * The essay part (D5): a real choice between two strategies for a stated aim, judged by stated
 * criteria. The model writes the question, the two-strategy table and the unmarked comparison
 * grid; never marks, levels or EC wording.
 */
export interface EssayDraft {
  sources: string[];
  keyPoint: string;
  /** 13 or 14 (HKEAA's); the content max is this less EC's 2. */
  marks: number;
  /** What the strategies are for, in the words the lead prints. */
  aim: BiDraft;
  /** "Suppose the Government is considering two strategies to …" */
  lead: BiDraft;
  /** The table's rows: label ("Strategy 1") | what it does. Two, as 2022–2025 set. */
  options: ViewDraft[];
  /** What follows "…your own knowledge in Economics, discuss"; it names every criterion. */
  discuss: BiDraft;
  criteria: CriterionDraft[];
  /** The case for the first strategy, then for the second: the key accepts either, well argued. */
  either: BiDraft[];
}

export interface DrqDraft {
  /** The opening line above the sources: "Study the following sources about …". */
  intro: BiDraft;
  facts: FactDraft[];
  sources: SourceDraft[];
  /** The point-marked parts before the essay. */
  parts: DrqPartDraft[];
  essay: EssayDraft;
  /** A short part after the essay (2020, 2021 end with a 2-mark (f)); usually none. */
  after: DrqPartDraft[];
}

// ---- the plan (step 1) ----

export interface PlanSource {
  letter: string;
  kind: DrqSourceKind;
  caption: BiDraft;
  /** One line, English: what it shows. */
  shows: string;
  /** Where its figures will come from. */
  origin: FactOrigin;
}

export interface PlanPart {
  keyPoint: string;
  sources: string[];
  marks: number;
  /** One line, English: what the part asks. */
  asks: string;
  /** One line, English: the figure or sentence of its sources the answer must use. */
  needs: string;
}

/** The essay in the plan: what the choice is for, and what it is judged by. */
export interface PlanEssay extends PlanPart {
  aim: BiDraft;
  criteria: BiDraft[];
}

export interface DrqPlan {
  /** The case in a few words, EN and 中. */
  theme: BiDraft;
  sources: PlanSource[];
  parts: PlanPart[];
  essay: PlanEssay;
  after: PlanPart[];
}

// ---- requests ----

/** A whole DRQ shown to the model as a model of shape (1b's whole DRQs; up to 2 per call). */
export interface DrqExample {
  /** `DSE2022/P2/Q11`, or `mine:<doc>/<question>`. */
  id: string;
  label: string;
  question: StructuredQuestion;
  marks: number;
}

/** An article the teacher gave (news input, Phase 3 or the MCP pair): its words are never copied. */
export interface DrqArticle {
  /** "Outlet, date". */
  label: string;
  text: string;
  /** `text` is the facts the teacher confirmed from it, in our own words (k-1038): these may be used as they stand. */
  confirmed?: true;
}

export interface DrqRequest {
  /** What the teacher typed. */
  text: string;
  /** The total asked; undefined = 26–30, as the papers set. */
  marks?: number;
  /** The sides the paper prints: the model writes exactly these. */
  sides: Side[];
  examples: DrqExample[];
  /** Facts the teacher gave, one a line (origin `brief`). */
  brief?: string[];
  /** News input; when any, no figure may be illustrative (D7). */
  articles?: DrqArticle[];
  /**
   * The articles themselves, while they are open (k-1038): never sent, only never copied from.
   * Absent with confirmed `articles` = they are gone, and the checks say nothing was compared.
   */
  neverCopy?: DrqArticle[];
  /** Key points the teacher wants, main first; the model picks otherwise (u-lm1c). */
  keyPoints?: string[];
  /** The teacher's own notes may come with it ("Use my notes", k-1077): the prompt then says what they are for. Absent: the request is as it always was. */
  notes?: true;
}

export interface DrqWriteRequest extends DrqRequest {
  /** The plan, as the teacher left it. */
  plan: DrqPlan;
  /** The previous try, sent again on Try again so the next one differs. */
  previous?: DrqDraft;
}

/**
 * A change to a written DRQ in the teacher's words (k-1037). The model replies with the pieces
 * that change and the computer puts them in (`edit.ts`), so every other piece stays word for word.
 */
export interface DrqEditRequest extends Omit<DrqRequest, 'examples' | 'keyPoints'> {
  /** The DRQ as it is on the card. */
  draft: DrqDraft;
  /** What the teacher wants different; `text` is still what the DRQ was written for. */
  words: string;
  /** The DRQs it was shaped like: not sent, only never copied from. */
  examples: DrqExample[];
  /** The question on the teacher's paper it is, if it is on one (`doc/question`): not sent, only never held to be a copy of itself (k-1058). */
  self?: string;
  /** What the last reply to this same change left out of step, for the one time it is asked again (k-1058). */
  fix?: string[];
}

/** A changed DRQ, with where each of its pieces was before (`edit.ts:DrqCame`). */
export type DrqEditOutcome = Extract<DrqDraftOutcome, { ok: false }> | (Extract<DrqDraftOutcome, { ok: true }> & { came: { sources: string[]; parts: string[] } });

export interface DrqDeps {
  client: AiClient;
  preset: ProviderPreset;
  /** null → no pins or term notes. */
  glossary: Glossary | null;
}

// ---- what the teacher reads ----

export type DrqNoteCode =
  | 'refer'
  | 'unused'
  | 'letters'
  | 'total'
  | 'essay'
  | 'choice'
  | 'evidence'
  | 'answer'
  | 'credit'
  | 'sum'
  | 'percent'
  | 'units'
  | 'clash'
  /** A table or chart whose every figure another Source prints too. */
  | 'repeat'
  | 'figure'
  | 'illustrative'
  /** A news Source whose figures the teacher had changed: its credit says so (k-1058). */
  | 'changed'
  | 'official'
  | 'origin'
  | 'numbers'
  | 'copied'
  | 'notCompared'
  | 'nearCopy'
  | 'scheme'
  | 'noScheme'
  | 'empty'
  | 'term'
  | 'keyPoint'
  | 'chart'
  | 'picture';

/**
 * One finding beside the draft, never a reason to hide it (k-0531). `warn` = a rule broken
 * (red); `check` = something the teacher should look at (amber: an illustrative or official
 * figure, a picture to add).
 */
export interface DrqNote {
  code: DrqNoteCode;
  severity: 'warn' | 'check';
  /** `Source B`, `(c)(ii)`, `F3` when it is about one thing. */
  where?: string;
  /** What was found, in plain English. */
  detail: string;
  /** The same in 中文 (k-1037): a card shows the interface language's. Absent on a note saved before that. */
  zh?: string;
}

export interface CheckedPlan {
  plan: DrqPlan;
  /** Why it can't be built, English; `failsZh` says the same in 中文, line for line. */
  fails: string[];
  failsZh: string[];
  notes: DrqNote[];
}

export interface CheckedDrq {
  draft: DrqDraft;
  /** Why it can't be built, English; `failsZh` says the same in 中文, line for line. */
  fails: string[];
  failsZh: string[];
  notes: DrqNote[];
}

export type Usage = { input: number; output: number };

export type DrqPlanOutcome =
  | { ok: true; plan: DrqPlan; notes: DrqNote[]; model: string; usage: Usage }
  | { ok: false; error: AiErrorInfo }
  | { ok: false; fails: string[]; failsZh: string[]; model: string };

export type DrqDraftOutcome =
  | { ok: true; draft: DrqDraft; notes: DrqNote[]; model: string; usage: Usage }
  | { ok: false; error: AiErrorInfo }
  | { ok: false; fails: string[]; failsZh: string[]; model: string };

/** HKDSE DRQs 2020–2025 carry 26–30 marks; the essay 13 or 14. */
export const DRQ_TOTAL = { min: 26, max: 30 } as const;
export const ESSAY_MARKS = { min: 13, max: 14 } as const;
/** The criteria an essay's two strategies are compared by. */
export const ESSAY_CRITERIA = { min: 2, max: 4 } as const;
/** The most whole DRQs sent as models (the plan: 2 per call, as `lqDraft` sends bank LQs). */
export const MAX_DRQ_EXAMPLES = 2;
