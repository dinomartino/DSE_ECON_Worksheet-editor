import type { Diagram } from '@/model/diagram';
import type { ShadePresetId } from '@/model/diagramPresets';

/**
 * ✦ Draw the answer on the diagram (k-0654, plan the k-0654 notes (outside the repo)). The model reads
 * the diagram in words and the part's answer, and returns **steps by name, never
 * coordinates**; code draws each step with the hand tools' own rules and checks it. The
 * result is a proposal: nothing touches the document until the teacher accepts it, and
 * Accept is one commit of ordinary `answer: true` elements (no new stored field).
 */

/** One sentence of the answer or one marking point, with a request-local id ("a1", "m2"). */
export interface AnswerPiece {
  id: string;
  kind: 'answer' | 'point';
  /** The words, in the paper's language(s) joined by " / ". */
  text: string;
}

export const STEP_OPS = ['shift', 'meet', 'line', 'shade', 'bracket', 'change', 'label'] as const;
export type StepOp = (typeof STEP_OPS)[number];

export const STEP_DIRS = ['right', 'left', 'up', 'down', ''] as const;
export type StepDir = (typeof STEP_DIRS)[number];

export const STEP_SIZES = ['small', 'medium', 'large', ''] as const;
export type StepSize = (typeof STEP_SIZES)[number];

export const LINE_KINDS = ['level', 'vertical', ''] as const;
export const LINE_SIDES = ['through', 'above', 'below', 'left', 'right', ''] as const;

/** The Shade presets a step may name: the hand tool's own (`model/diagramPresets.ts`). */
export const STEP_PRESETS = [
  'consumerSurplus', 'producerSurplus', 'deadweightLoss', 'taxRevenue',
  'buyersBurden', 'sellersBurden', 'csLossTax', 'consumerBenefit', 'producerBenefit', 'subsidyDwl', 'tssLoss',
  'controlRevenue', 'controlGap', 'controlDwl', 'wageBill', 'ceilingCsGain', 'ceilingCsLoss',
  'tariffRevenue', 'tariffPsGain', 'tariffCsLoss', 'tariffDwl', 'quotaRent', 'monopolyDwl',
] as const satisfies readonly ShadePresetId[];
export type StepPreset = (typeof STEP_PRESETS)[number];

export const ROLE_KEYS = ['demand', 'supply', 'shifted', 'mr', 'mc', 'control', 'world', 'raised'] as const;
export type StepRoles = Partial<Record<(typeof ROLE_KEYS)[number], string>>;

/**
 * A step as the model writes it. Every field is a name the diagram prints (or an earlier
 * step makes): curves by their label ("D1", "S"), points by their name or a tick ("E1",
 * "Q1"). Only the fields its `op` reads matter.
 */
export type Step =
  /** A copy of `curve` moved `dir` by `size`, named `label`, with the shift arrow. */
  | { op: 'shift'; curve: string; dir: Exclude<StepDir, ''>; size: Exclude<StepSize, ''>; label: string; from: string[] }
  /** A marked point where curves `a` and `b` meet, with its name and ticks (dashed drops to the ticked axes). */
  | { op: 'meet'; a: string; b: string; label: string; xTick: string; yTick: string; from: string[] }
  /** A horizontal (`level`) or upright (`vertical`) line through point `of`, or beside it by `size`. */
  | { op: 'line'; kind: 'level' | 'vertical'; side: Exclude<(typeof LINE_SIDES)[number], ''>; of: string; size: Exclude<StepSize, ''>; label: string; from: string[] }
  /** A Shade preset; `roles` names curves/lines where the guess could go either way. */
  | { op: 'shade'; preset: StepPreset; roles: StepRoles; label: string; labelZh: string; from: string[] }
  /** A bracket between points `a` and `b` ("shortage"). */
  | { op: 'bracket'; a: string; b: string; label: string; labelZh: string; from: string[] }
  /** Arrows on the axes from point `a` to point `b`: "P₁ → P₂", "Q₁ → Q₂". */
  | { op: 'change'; a: string; b: string; axes: Array<'x' | 'y'>; from: string[] }
  /** Free words beside point or curve `of`. */
  | { op: 'label'; of: string; label: string; labelZh: string; from: string[] };

/** What the model said it did not draw, and why ("a verbal point"). */
export interface Skipped {
  from: string;
  why: string;
}

export interface AnswerReply {
  steps: Step[];
  skipped: Skipped[];
}

/**
 * How a step came out:
 *  - `ok` drawn, every check passed;
 *  - `look` drawn, with a note the teacher should read;
 *  - `failed` not drawn (the note says why);
 *  - `already` not drawn because the diagram already shows it (add only what is missing, pick 2a).
 */
export type StepStatus = 'ok' | 'look' | 'failed' | 'already';

/** Why a step or the proposal needs a look; the words are the catalogue's (`components/diagramAnswer/messages.ts`). */
export const NOTE_CODES = [
  'unknownName', 'noCrossing', 'offPlot', 'sameLine', 'already', 'direction', 'presetBlocked', 'presetAmbiguous',
  'noMove', 'priceClaim', 'quantityClaim', 'labelMissing', 'layoutClipped', 'layoutNameAway', 'layoutNamesTouch',
  'studentChanged', 'badStep',
] as const;
export type NoteCode = (typeof NOTE_CODES)[number];

/** A value shown inside a note: a name (the same in both languages) or words in both. */
export type NoteValue = string | { en: string; zh: string };

export interface StepNote {
  code: NoteCode;
  vars: Record<string, NoteValue>;
}

export interface StepOutcome {
  index: number;
  step: Step;
  status: StepStatus;
  notes: StepNote[];
  /** Ids of the elements this step added. */
  added: string[];
}

/** A note on the whole proposal (a label the answer names that nothing draws, a crowded label). */
export type ProposalNote = StepNote & { level: 'look' | 'failed' };

export interface DrawResult {
  /** The diagram with every drawn step, new elements flagged `answer: true`. */
  diagram: Diagram;
  outcomes: StepOutcome[];
  notes: ProposalNote[];
}
