import type { AiErrorInfo } from '@/ai/types';
import type { LeafRef } from '@/diagramAnswer/target';
import type { StepNote } from '@/diagramAnswer/types';
import type { DiagramIssue } from '@/diagramGen/types';
import type { RecreateIssue, NotDrawable } from '@/diagramRecreate/types';
import type { Diagram } from '@/model/diagram';
import type { DiagramBlock } from '@/model/types';

/**
 * ✦ Make the diagrams for a question (k-0764, plan `docs/design/make-diagrams.md`). One click
 * reads the question with no AI (`triage.ts`), then runs the engines that already exist, in
 * order: ✦ Recreate as diagram for its pictures (k-0670), the diagram maker for a figure the
 * words point at but the paper lacks and for a model answer diagram (diagramGen), and ✦ Draw
 * from the answer for the red answer layer (k-0654). Each diagram is a proposal; nothing
 * touches the paper until the teacher accepts it (`write.ts`).
 */

/** What an answer drawing goes on: a diagram already in the paper, or the result of an earlier job. */
export type FigureOn = { kind: 'diagram'; blockId: string } | { kind: 'job'; jobId: string };

export type Job =
  /** A picture of a diagram → an editable copy in its place (k-0670). */
  | { id: string; kind: 'recreate'; questionId: string; pictureId: string; part: string; inAnswer: boolean }
  /** The question points at a figure it does not have → its blank figure, printed with the question. */
  | { id: string; kind: 'figure'; questionId: string; afterBlockId: string; label: string; words: string; part: string }
  /** The answer draws on a figure → the red answer layer on it (`inPlace`), or on a copy in this part's answer (`copy`). */
  | { id: string; kind: 'answer'; questionId: string; leaf: LeafRef; part: string; on: FigureOn; mode: 'inPlace' | 'copy' }
  /**
   * The answer needs a diagram the question does not give → the model answer diagram in the part's
   * answer (the starting position, and the change as the red layer). `referenceId`: a figure of a
   * kind with no answer layer (Lorenz, flow, chart) it answers on, drawn whole (plan choice 6).
   */
  | { id: string; kind: 'model'; questionId: string; leaf: LeafRef; part: string; referenceId?: string };

export type JobKind = Job['kind'];

/** Why the reading left something alone, said on its own row; no credits spent. */
export type SkipReason =
  /** The part already has a model diagram (k-0654 rule 3a). */
  | 'hasModel'
  /** The question asks for a diagram but the part has no answer or marking points to draw from. */
  | 'noAnswer'
  /** Several figures where the drawing would go: ✦ Draw on the diagram asks which. */
  | 'severalFigures'
  /** A picture that is plainly not a diagram (a tiny picture, a blank box, page furniture). */
  | 'notDiagram'
  /** Empty, untitled axes for the student's drawing: not copied (k-0764 live set). */
  | 'blankAxes'
  /** The diagram already carries this part's answer, or another engine refused it. */
  | 'refused';

export interface Skip {
  questionId: string;
  part: string;
  reason: SkipReason;
  pictureId?: string;
}

export interface Triage {
  questionId: string;
  questionNo: number;
  jobs: Job[];
  skips: Skip[];
}

/** A finding on a proposal, from whichever engine made it. `level` error = needs editing (red); look = check this (amber). */
export type Finding =
  | { level: 'error' | 'look'; from: 'recreate'; issue: RecreateIssue }
  | { level: 'error' | 'look'; from: 'diagram'; issue: DiagramIssue }
  | { level: 'error' | 'look'; from: 'answer'; note: StepNote }
  | { level: 'error' | 'look'; from: 'make'; code: MakeNote; vars?: Record<string, string> };

export type MakeNote =
  /** A kind with no red answer layer (Lorenz, flow, pie, chart): the model diagram is drawn whole. */
  | 'drawnWhole'
  /** The diagram maker drew the model answer but no part of it as the red layer. */
  | 'noLayer'
  /** Some steps of the answer drawing could not be drawn. */
  | 'stepsFailed'
  /** A label the answer names is not on the drawing. */
  | 'labelMissing'
  /** A curve moves the other way from what the answer says. */
  | 'direction'
  /** The paper's figure is only partly drawn (empty axes, or one curve): the model answer is drawn whole on it. */
  | 'completed'
  /** The answer returns the economy to full employment, but no new point is on LRAS. */
  | 'offLras'
  /** The same label is printed twice on the drawing. */
  | 'labelTwice';

/** How Accept writes a proposal; every write checks that what it was made from is still there, unchanged. */
export type Write =
  | { kind: 'replacePicture'; pictureId: string; stamp: string }
  | { kind: 'insertFigure'; afterBlockId: string; stamp: string }
  /** k-0654's accept on a diagram already in the paper. */
  | { kind: 'answerOnDiagram'; blockId: string; leaf: LeafRef; mode: 'inPlace' | 'copy'; stamp: string }
  /** On the diagram an earlier proposal writes (`baseJobId`): in place on it, or a copy in this part's answer. */
  | { kind: 'answerOnJob'; baseJobId: string; leaf: LeafRef; mode: 'inPlace' | 'copy'; stamp: string; base: Diagram }
  | { kind: 'model'; leaf: LeafRef; stamp: string };

export type ProposalState = 'waiting' | 'running' | 'ready' | 'notDrawn' | 'error' | 'notRun' | 'accepted' | 'discarded';

/** Why nothing was drawn: the picture is not a drawable diagram, the AI found nothing to draw, or its base was not drawn. */
export type NotDrawnWhy =
  | { kind: 'picture'; drawable: NotDrawable | 'empty'; what?: { en: string; zh: string } }
  | { kind: 'nothing' }
  | { kind: 'noFigure' }
  | { kind: 'baseNotDrawn' }
  /** The figure it would go on is a kind with no answer layer. */
  | { kind: 'unsupportedKind' }
  | { kind: 'noVision' };

export interface Proposal {
  job: Job;
  state: ProposalState;
  /** ok: every check passed; look: something to check; failed: a check failed (Accept only with editing). */
  status?: 'ok' | 'look' | 'failed';
  /** The diagram block Accept writes (for an answer drawing: the diagram after the drawing, at the base's size). */
  block?: DiagramBlock;
  findings: Finding[];
  write?: Write;
  /** The job this one draws on: discarded with it, accepted with it. */
  dependsOn?: string;
  /** Credits the relay charged for this proposal's calls. */
  charged?: number;
  why?: NotDrawnWhy;
  error?: AiErrorInfo;
}
