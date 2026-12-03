import type { AiErrorInfo } from '@/ai/types';
import type { DiagramIssue, DiagramSpec, ReferenceImage, SpecText } from '@/diagramGen/types';
import type { Side } from '@/model/textSlots';
import type { DiagramBlock, PictureLine } from '@/model/types';
import type { Direction } from './lines';

/**
 * ✦ Recreate a picture as an editable diagram (k-0670, `docs/design/recreate-diagram.md`).
 * The model sees the picture (an imported figure) and the question it sits in, and returns
 * diagramGen's spec (names, never coordinates), what it read on the picture, and whether the
 * picture is a diagram the editor can draw at all. Code compiles and checks it; the result
 * is a proposal, written only when the teacher accepts it.
 */

/** Why a picture is not drawn: said plainly to the teacher instead of guessing. */
export const NOT_DRAWABLE = ['photo', 'table', 'text', 'notEconomics', 'notSupported'] as const;
export type NotDrawable = (typeof NOT_DRAWABLE)[number];
export const DRAWABLE = ['yes', ...NOT_DRAWABLE] as const;
export type Drawable = (typeof DRAWABLE)[number];

export interface RecreateInput {
  /** The picture, `data:image/…;base64,…`. */
  image: ReferenceImage;
  /** The words the PDF printed inside the picture's box, when the importer kept them (`ImageBlock.pictureWords`). */
  pictureWords: readonly string[];
  /**
   * The lines the PDF drew inside the picture (`ImageBlock.pictureLines`, k-0670b): sent as a
   * summary and checked against the copy. Absent: not from a PDF's text layer (a scan).
   */
  pictureLines?: readonly PictureLine[];
  /** The whole page the picture was cut from, small (k-0670b): context only, sent after the picture. */
  page?: ReferenceImage;
  /** The question as printed: stem, statements, options, parts. Context, not the figure. */
  question: string;
  /** The picture's own part ("(b)"), so a long question is cut around it. */
  part?: string;
  sides: readonly Side[];
  /** Where the picture sits: with the question, or in an answer (a model answer's diagram). */
  placement: 'question' | 'answer';
  /** The picture's printed width: the copy takes it. */
  widthPx: number;
}

export interface RecreateReply {
  /** Every label, number and word printed on the picture, as the model read it. */
  seen: string[];
  drawable: Drawable;
  /**
   * The arrows the picture draws: the ids of the shifts with an arrow beside them, and "axes" for
   * arrows along the axes (k-0670c); the copy drops every other arrow code adds. 'all': a reply
   * from before k-0670c that said it draws arrows.
   */
  arrows: string[] | 'all';
  /** A few words on what the picture is, both languages. */
  what: SpecText;
  spec: DiagramSpec | null;
}

/** One of the picture's lines, as a finding names it: its direction, shape and whether it starts at the origin. */
export interface LineName {
  dir: Direction;
  curved: boolean;
  fromOrigin: boolean;
}

/** A recreate check's finding: `vars.names` = the labels or words it is about; `vars.lines` = the picture's lines. */
export interface RecreateIssue extends DiagramIssue {
  vars?: { names: string[]; lines?: LineName[] };
}

export const RECREATE_CODES = ['recreate.labelMissing', 'recreate.labelUnsure', 'recreate.labelExtra', 'recreate.wordMissing', 'recreate.lineMissing', 'recreate.lineExtra'] as const;

/**
 * Whether the copy's lines were checked against the PDF's own (k-0670b), and if not, why — said
 * to the teacher either way. `notPdf`: the picture has no lines from a PDF (a scan, a pasted
 * picture, an older import). `noLines`: the PDF draws none to check here (the figure is an
 * image inside the PDF). `notAxes`: the copy is a chart, pie or flow, whose lines are not compared.
 */
export type LineCheck = { state: 'checked'; lines: number } | { state: 'notPdf' } | { state: 'noLines' } | { state: 'notAxes' };

/** What the model said on the repair turn when it refused a picture its first reply drew (k-0670c). */
export interface SecondLook {
  drawable: Exclude<Drawable, 'yes'>;
  what: SpecText;
}

export type RecreateOutcome =
  | {
      kind: 'drawn';
      /** ok: every check passed; look: drawn, something to check; failed: drawn but a check failed (edit before use). */
      status: 'ok' | 'look' | 'failed';
      block: DiagramBlock;
      spec: DiagramSpec;
      issues: RecreateIssue[];
      /** The line check (k-0670b): done, or why not. */
      lines: LineCheck;
      reply: RecreateReply;
      calls: number;
      repaired: boolean;
      /** The copy is wider than the picture (this many px) so its names fit (k-0670e); absent: the picture's width. */
      widened?: number;
      /** The repair turn said the picture cannot be drawn faithfully: shown with the failed copy. */
      refusal?: SecondLook;
      charged?: number;
    }
  | { kind: 'notDrawable'; reply: RecreateReply; calls: number; charged?: number }
  /** Nothing could be drawn from the reply (an empty or broken spec), after the repair turn. */
  | { kind: 'empty'; reply: RecreateReply | null; issues: RecreateIssue[]; calls: number; charged?: number }
  /** The chosen AI cannot read pictures (a custom server, Ollama): nothing was sent. */
  | { kind: 'noVision' }
  | { kind: 'error'; error: AiErrorInfo; charged?: number };
