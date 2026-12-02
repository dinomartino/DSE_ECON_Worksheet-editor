import type { AiErrorInfo } from '@/ai/types';
import type { DiagramIssue, DiagramSpec, ReferenceImage, SpecText } from '@/diagramGen/types';
import type { Side } from '@/model/textSlots';
import type { DiagramBlock } from '@/model/types';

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
  /** The question as printed: stem, statements, options, parts. Context, not the figure. */
  question: string;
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
  /** Whether the picture draws arrows (a shift's arrow, arrows along the axes): none = the copy drops the ones code adds. */
  arrows: boolean;
  /** A few words on what the picture is, both languages. */
  what: SpecText;
  spec: DiagramSpec | null;
}

/** A recreate check's finding: `vars.names` = the labels or words it is about. */
export interface RecreateIssue extends DiagramIssue {
  vars?: { names: string[] };
}

export const RECREATE_CODES = ['recreate.labelMissing', 'recreate.labelUnsure', 'recreate.labelExtra', 'recreate.wordMissing'] as const;

export type RecreateOutcome =
  | {
      kind: 'drawn';
      /** ok: every check passed; look: drawn, something to check; failed: drawn but a check failed (edit before use). */
      status: 'ok' | 'look' | 'failed';
      block: DiagramBlock;
      spec: DiagramSpec;
      issues: RecreateIssue[];
      reply: RecreateReply;
      calls: number;
      repaired: boolean;
      charged?: number;
    }
  | { kind: 'notDrawable'; reply: RecreateReply; calls: number; charged?: number }
  /** Nothing could be drawn from the reply (an empty or broken spec), after the repair turn. */
  | { kind: 'empty'; reply: RecreateReply | null; issues: RecreateIssue[]; calls: number; charged?: number }
  /** The chosen AI cannot read pictures (a custom server, Ollama): nothing was sent. */
  | { kind: 'noVision' }
  | { kind: 'error'; error: AiErrorInfo; charged?: number };
