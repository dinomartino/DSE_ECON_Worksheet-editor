/**
 * ✦ Draft a long question (k-0797, user u-bbhy / u-qjry): the teacher says what they want in
 * their own words, the AI picks the EDB key point (u-lm1c: no topic picker), real long
 * questions on it are read as models (the Past paper bank's LQ and the teacher's own), and one
 * request writes a whole HKDSE Paper 2 style question: a stem with its data, parts and
 * sub-parts with marks, and an HKEAA-notation marking scheme for every part. Point-marked
 * parts only (u-qjry: no essay, no levels, no EC). Types only; the engine is pure over
 * injected deps, like `src/generate`.
 */
import type { AiClient, AiErrorInfo, ProviderPreset } from '@/ai/types';
import type { BiDraft } from '@/generate/types';
import type { Glossary } from '@/glossary/types';
import type { Side } from '@/model/textSlots';
import type { StructuredQuestion } from '@/model/types';
import type { CorpusDoc } from '@/questionStudio/nearCopy';
import type { LqEdit } from './change';
import type { DraftSize } from './size';

export type { BiDraft };

/** One marking point as the model returns it. */
export interface PointDraft {
  text: BiDraft;
  marks: number;
  /** HKEAA's `/`: other wordings that earn the same mark. */
  alternatives: BiDraft[];
}

/** Points marked together under one rule: `n@` (each), "any N" (take), `max: N`. 0 = no rule. */
export interface GroupDraft {
  heading: BiDraft;
  each: number;
  take: number;
  max: number;
  points: PointDraft[];
}

/** A leaf's scheme: one route (a second approach is rare enough to leave to the teacher). */
export interface SchemeDraft {
  groups: GroupDraft[];
}

export interface SubPartDraft {
  text: BiDraft;
  marks: number;
  scheme: SchemeDraft;
}

export interface PartDraft {
  text: BiDraft;
  /** The leaf's marks; ignored (derived) when the part has sub-parts. */
  marks: number;
  scheme: SchemeDraft;
  subParts: SubPartDraft[];
}

/**
 * A whole long question. `stem` is the lead-in and its data: a table is written as
 * pipe rows (`| Year | 2023 | 2024 |`), drawn as a table on the paper (`questionStudio/stemTable.ts`).
 */
export interface LqDraft {
  stem: BiDraft;
  parts: PartDraft[];
}

/** Where an example came from: the public Past paper bank, or the teacher's own papers. */
export type ExampleFrom = 'bank' | 'mine';

/** A real long question shown to the model as a model of style, structure and scheme notation. */
export interface LqExample {
  /** `DSE2015/P2/Q11(c)`, or `mine:<doc>/<question>`. */
  id: string;
  from: ExampleFrom;
  /** What the teacher reads: the source line, or the paper's name and number. */
  label: string;
  question: StructuredQuestion;
  /** The excerpt's total marks. */
  marks: number;
  /** Our LQ topic it is filed under (k-0840, `@lq:<key>`): a bank question's topic file; absent when not known. */
  topic?: string;
}

export interface LqDraftRequest {
  /** What the teacher typed. */
  text: string;
  /** The total ⚙ is set to; undefined = Any. */
  marks?: number;
  /** The number of parts ⚙ is set to; undefined = Any. */
  parts?: number;
  /**
   * The size to write (u-28of, `./size.ts:draftSize`): the teacher's typed words, else ⚙, else
   * the shape of the long questions they picked. Absent: `marks` and `parts` exactly, and with
   * those on Any the model fits the request (never a fixed 8–12).
   */
  size?: DraftSize;
  /** How many of `examples`, from the first, the teacher picked (the rest are the finder's). */
  picked?: number;
  /**
   * Our LQ topic (k-0840), as its tag `@lq:<key>`: the question is on it, and `keyPoints` are its
   * EDB key points. Absent on a request built before k-0840's pick (key points only).
   */
  topic?: string;
  /** The EDB key point(s), main first (the topic's, or from the AI's pick or the teacher's change). */
  keyPoints: string[];
  /** The sides the paper prints: the model writes exactly these. */
  sides: Side[];
  examples: LqExample[];
  /**
   * MC questions the teacher picked as references (u-hojd: mixed references; with the teacher's
   * own long references at most 3): each one's words with its options and key, per side. Read
   * for the concept, the context and the data, never for their shape.
   */
  mcReferences?: Array<{ text: Partial<Record<Side, string>> }>;
  /**
   * The same question with new figures (u-e05m, `sameQuestion.ts`): the picked question(s) to
   * repeat, as the near-copy check knows them. The writer keeps the case, parts, marks and
   * wording of `examples[0]` (else of the MC references) and changes the figures; the draft is
   * not compared with these. Absent = a new question in their style, never a copy. Not sent.
   */
  repeats?: readonly CorpusDoc[];
  /** The previous try, sent again on Try again so the next one differs. */
  previous?: LqDraft;
  /**
   * A change to this draft (k-0906): `text` says what to change, and the reply is the same
   * question with that change made (`change.ts`). Never sent with `previous`.
   */
  edit?: LqEdit;
}

export interface LqDraftDeps {
  client: AiClient;
  preset: ProviderPreset;
  /** null → no pins or term notes. */
  glossary: Glossary | null;
}

/** One finding the teacher should read before adding the question. Never hides the draft (k-0531). */
export interface DraftNote {
  code: 'total' | 'parts' | 'scheme' | 'noScheme' | 'term' | 'nearCopy' | 'empty' | 'levels' | 'figures';
  /** `(b)(ii)` when it is about one part. */
  where?: string;
  /** Plain words in English (the dialog shows its own catalogue text by code; this is the detail). */
  detail: string;
}

export interface CheckedDraft {
  draft: LqDraft;
  /** Problems that mean the question cannot be built at all (no parts, empty text). */
  fails: string[];
  notes: DraftNote[];
}

export type LqDraftOutcome =
  | { ok: true; draft: LqDraft; notes: DraftNote[]; model: string; usage: { input: number; output: number } }
  | { ok: false; error: AiErrorInfo }
  | { ok: false; fails: string[]; model: string };

/**
 * Totals the teacher may ask for; undefined = Any (u-28of: Any is the request's own size, or
 * the picked references'). A short LQ of 2–4 marks is common, Section B runs 8–12.
 */
export const MARK_CHOICES = [2, 3, 4, 6, 8, 10, 12] as const;
/** Numbers of parts the teacher may ask for; undefined = Any. One part = the task under the stem, no (a). */
export const PART_CHOICES = [1, 2, 3, 4] as const;
/** The most bank examples sent, and of the teacher's own. */
export const MAX_BANK_EXAMPLES = 3;
export const MAX_MINE_EXAMPLES = 2;
