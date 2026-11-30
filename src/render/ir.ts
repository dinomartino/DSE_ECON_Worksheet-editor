import type { Diagram } from '@/model/diagram';
import { hasAnswerLayer } from '@/model/diagramAnswers';
import type { ListIndentScheme } from '@/model/numbering';
import { contentWidth, DEFAULT_PAGE_SETUP, pageSetupOf } from '@/model/page';
import { bodyTextSizeOf, DEFAULT_BODY_TEXT_SIZE } from '@/model/fonts';
import type {
  BandFieldSide,
  BiText,
  CaptionPlacement,
  CellAlign,
  CellShade,
  CellVAlign,
  CellImage,
  CellPadding,
  ContentBlock,
  DiagramBlock,
  ImageBlock,
  LanguageMode,
  OutputMode,
  RichText,
  TableAlign,
  TableBlock,
  TableBorders,
  TextFormat,
  Worksheet,
  FigureGridBlock,
} from '@/model/types';
import { isBiTextEmpty, plain, runLines, trailingBlankLines } from '@/model/text';
import { defaultFramed } from '@/model/edits';
import { cellWidthPx, fitToCell } from './cellFit';
import { isFigureNumberLabel } from './figureLabel';
import {
  cellAlignOf,
  resolveCellEdges,
  resolveCellPadding,
  resolveColumnWidths,
  resolveTableBox,
} from '@/model/table';

/**
 * Neutral render IR: a question type emits this once; preview, .docx and clipboard
 * consume it. `listRef` carries native Word numbering — the docx backend maps each
 * distinct `stream` to a `w:num`; preview/clipboard fall back to the literal marker.
 */

export type NodeStyle =
  | 'Question Stem'
  | 'MCQ Option'
  | 'Statement'
  | 'Sub-question'
  | 'Sub-sub-question'
  | 'Marks'
  | 'Table Caption'
  | 'Image Caption'
  | 'Section Heading'
  | 'Answer'
  | 'Marking Scheme'
  | 'Worksheet Title'
  | 'Instructions'
  | 'Body';

/**
 * Where a piece of rendered text came from — what makes the preview directly
 * editable. Targets address by **id**, never position. Only authored text gets one
 * (derived text has nowhere to write to). Inert in export.
 */
export type EditTarget =
  | { kind: 'worksheetTitle' }
  | { kind: 'worksheetInstructions' }
  /**
   * The answer key's own title and subtitle lines (`Worksheet.answerKeyLayout`), typed
   * on the page in the Marking scheme view. The paper never prints them.
   */
  | { kind: 'answerKeyTitle' }
  | { kind: 'answerKeySubtitle' }
  /** A paragraph block anywhere — question stem, part, or sub-part. */
  | { kind: 'blockText'; blockId: string }
  /** A table or image block's caption. */
  | { kind: 'blockCaption'; blockId: string }
  /** One cell of a table block. */
  | { kind: 'tableCell'; blockId: string; cellId: string }
  | { kind: 'mcqOption'; questionId: string; optionId: string }
  | { kind: 'mcqStatement'; questionId: string; index: number }
  | { kind: 'mcqExplanation'; questionId: string }
  /** Teacher-only MCQ notes: one option's rationale, and the question's source note. */
  | { kind: 'mcqRationale'; questionId: string; optionId: string }
  | { kind: 'mcqProvenance'; questionId: string }
  /** A whole-question answer (an essay with no parts, § `StructuredQuestion.answer`). */
  | { kind: 'questionAnswer'; questionId: string }
  | { kind: 'partAnswer'; questionId: string; partId: string }
  | { kind: 'subPartAnswer'; questionId: string; partId: string; subPartId: string }
  /**
   * Marking-scheme text (§ `model/markSchemeTypes.ts`), addressed through the leaf that
   * owns the scheme: a part, one of its sub-parts when `subPartId` is set, or the question
   * itself when `partId` is absent (an essay). A point's
   * wording, one of its `/` alternatives (by position, as `mcqStatement`), a level's
   * descriptor and an EC row's descriptor. Everything else a scheme prints is derived.
   */
  | (SchemeAddress & { kind: 'schemePoint'; pointId: string })
  | (SchemeAddress & { kind: 'schemeAlternative'; pointId: string; index: number })
  | (SchemeAddress & { kind: 'schemeLevel'; levelId: string })
  | (SchemeAddress & { kind: 'schemeEc'; descriptorId: string })
  | (SchemeAddress & { kind: 'schemeHeading'; groupId: string })
  /** A text-bearing layout element — heading, note, part header, section heading. */
  | { kind: 'layoutText'; elementId: string }
  /**
   * A source panel's own two lines (§`SourceBlock`) — the label above the frame and
   * the footnote below it. Both are authored text on the page, so both are clicked
   * and typed where they print, like every other visible string.
   */
  | { kind: 'sourceLabel'; blockId: string }
  | { kind: 'sourceFootnote'; blockId: string }
  /**
   * The authored wording of a band field. `side` names which authored half is meant
   * (the derived value between them carries no target); omitted means `prefix`.
   */
  | { kind: 'bandField'; fieldId: string; side?: BandFieldSide }
  /** One label/value row of a label-list element. */
  | {
      kind: 'labelListCell';
      elementId: string;
      rowId: string;
      column: 'label' | 'value';
    }
  /** One line of a cover region, addressed by its own id. */
  | { kind: 'coverLine'; lineId: string }
  /** A cover's single-value fields, which are not lists and so have no line id. */
  | {
      kind: 'coverField';
      field: 'instructionsHeading' | 'panelNote' | 'panelFieldLabel' | 'footNote';
    };

/** The leaf a marking scheme belongs to: a part, a sub-part of it, or (no `partId`) the question. */
export interface SchemeAddress {
  questionId: string;
  partId?: string;
  subPartId?: string;
}

/**
 * One piece of a `TextNode.segments` side: derived wording (`runs`), or an authored
 * field shown as its own `value[side]` and written back through `edit`.
 */
export type EditSegment = { runs: RichText } | { edit: EditTarget; value: BiText };

export interface ListRef {
  /** Identifies the numbering stream; each distinct id becomes one `w:num`. */
  stream: string;
  /** Which abstract numbering definition the stream instantiates. */
  definition: 'question' | 'option' | 'statement';
  /** 0-based level within the multilevel definition. */
  level: number;
  /** Literal fallback for preview/clipboard, e.g. "3." or "(a)" or "A." */
  marker: string;
}

export interface TextNode {
  kind: 'text';
  style: NodeStyle;
  text: BiText;
  listRef?: ListRef;
  /** Trailing "(4 marks) / （4分）" appended on the same line, right-aligned via tab. */
  marks?: number;
  /**
   * A label in the marks position with other wording — a marking scheme's "(1)" or
   * "max: 4". Derived, never edited; `marks` wins when both are set. Every backend
   * prints `trailLabel()`.
   */
  trail?: BiText;
  /**
   * The `trail` goes on a line of its own, still at the right, decided once in the IR: the
   * `.docx` writes a break before its tab, the preview the same extra line it draws for a
   * label that cannot fit. For a label too long to trust to each backend's own wrap (a
   * question's source rode here until it got a line of its own above the question, u-tchj).
   */
  trailOwnLine?: true;
  /**
   * A right-hand Marks column this many twips wide (the HKEAA scheme layout): the text
   * stops short of it (`w:ind w:right`), and the marks or `trail` label sits in it, on
   * the same right tab at the content edge. Absent = the text runs the full width.
   */
  marksColumn?: number;
  /**
   * Keep with the following node so a question is not split: the preview's paginator
   * offers no break after it (`breakAfterNodes`). The `.docx` writes no `w:keepNext` —
   * it breaks its pages where the preview does (§ `joinWithPageBreaks`).
   */
  keepNext?: boolean;
  /**
   * Keep this paragraph's own lines on one page. Read by no backend since the `.docx`
   * stopped writing `w:keepLines` (2026-10-19); the preview never breaks inside a node.
   */
  keepLines?: boolean;
  /** Teacher-version-only content; stripped entirely from student output (§11.8). */
  teacherOnly?: boolean;
  /**
   * A line that exists only to be typed in: an empty mark point, so the point Enter just
   * made has a place for the caret (k-0200). Emitted only for an editing page
   * (`OutputMode.editing`, `answerKeyView`'s `editing`), which draws it `data-print-hide`;
   * no export ever receives one, so nothing prints it.
   */
  editOnly?: true;
  /** Extra left indent in twips beyond the style default (used for non-list nesting). */
  indent?: number;
  /** Where this text lives in the model, so the preview can edit it in place. */
  edit?: EditTarget;
  /**
   * A paragraph joining several authored fields with derived wording (a scheme point
   * and its `/` alternatives; "Level 1: " and its descriptor): per side, its pieces in
   * print order, each field editable on its own. Joined, a side's pieces are exactly
   * `text`'s side. Set instead of `edit`, or beside it for a cover line printed once.
   * Preview only; inert in export.
   */
  segments?: { en: EditSegment[]; zh: EditSegment[] };
  /**
   * This paragraph's `format.spaceBefore` is a *boundary* gap — air between two
   * top-level items — rather than spacing anyone authored (§ `withLeadingGap`). The
   * preview drops it when the item leads a sheet; Word does the same to `w:before` by
   * itself. Marked explicitly so a teacher's own spacing is never mistaken for it.
   */
  boundaryGap?: boolean;
  /**
   * Per-element overrides on top of `style`. All three backends apply these as
   * direct formatting, so the named style keeps supplying every value not set here.
   */
  format?: TextFormat;
  /**
   * The document's line spacing (`Worksheet.lineSpacing`, k-0468): each line of this
   * paragraph is this many times its single height. Stamped by `withSpacedLines`; absent
   * is single, as every paragraph was before.
   */
  lineSpacing?: number;
}

/**
 * Which of a cell's own edges are ruled. Explicit `false` matters: Word inherits an
 * unstated border from the table style, so omitting an edge draws the very rule the
 * shape exists to suppress.
 */
export interface TableCellEdges {
  top: boolean;
  left: boolean;
  bottom: boolean;
  right: boolean;
}

export interface TableNodeCell {
  text: BiText;
  colSpan: number;
  rowSpan: number;
  align: CellAlign;
  covered: boolean;
  /**
   * The padding in effect, in twips, resolved once here — three backends re-deriving
   * it is three chances to draw a different table.
   */
  padding: Required<CellPadding>;
  /**
   * Ruled edges, resolved from border mode + grid position. Only `headerRule`
   * populates it; `all` and `box` are uniform and say so on the table.
   */
  edges?: TableCellEdges;
  /** A diagonal ruled across the cell; see `TableCell.diagonal` for the direction. */
  diagonal?: boolean;
  /** Direct formatting for the cell's text, over the Body style. */
  format?: TextFormat;
  /** A picture printed under the cell's text; see `TableCell.image`. */
  image?: CellImage;
  /**
   * The cell's text is a diagram's number ("(1)") over its `image`: it prints left-aligned at
   * the picture's upper-left corner whatever `align` says, as on the papers (k-0555,
   * `render/figureLabel.ts`). The past paper bank's (1)–(4) tables arrive centred.
   */
  labelAtImage?: true;
  /** Where the text sits vertically (`w:vAlign`); absent = centred, as ever. */
  vAlign?: CellVAlign;
  /** A grey fill behind the cell (`w:shd w:fill`), as hex without `#`; absent = none. */
  shading?: CellShade;
  edit?: EditTarget;
  /**
   * A cell joining several authored fields with derived wording, as `TextNode.segments`
   * (a scheme point and its `/` alternatives; an MC's option reasons). Set instead of
   * `edit`. Preview only; inert in export.
   */
  segments?: { en: EditSegment[]; zh: EditSegment[] };
  /** The question a key cell answers (an MC table's number and letter); a click selects it. Preview only; inert in export. */
  questionId?: string;
}

export interface TableNode {
  kind: 'table';
  rows: TableNodeCell[][];
  caption?: BiText;
  keepNext?: boolean;
  teacherOnly?: boolean;
  columnCount: number;
  /**
   * Column widths as fractions of the content width, summing to 1. Always resolved,
   * so no backend decides what "not stored" means.
   */
  columnWidths: number[];
  /**
   * The table's own box, always resolved. `columnWidths` are fractions of `width`,
   * not of the page.
   */
  width: number;
  indent: number;
  /**
   * `w:jc` on the table; `indent` is already zeroed for a centred table, so backends
   * need not know the two are alternatives.
   */
  align: TableAlign;
  /** Which rules the table draws. Always resolved. */
  borders: TableBorders;
  /** A floor on each row's height in twips, in row order; undefined means content-sized. */
  rowHeights: (number | undefined)[];
  /** Which block this came from, so the preview can resize its columns. */
  blockId: string;
  /**
   * Part of a model answer or a marking point (k-0638): its text and its rules print in the
   * document's answer colour (`model/answerColour.ts`), as the answer's words do. A cell's
   * or a run's own colour still wins. Every backend resolves the colour from the document.
   */
  inAnswer?: true;
  /** Edit target for the caption. */
  captionEdit?: EditTarget;
  /** Which side the caption prints on. Always resolved. */
  captionPlacement: CaptionPlacement;
  /**
   * The first this-many rows are a heading that repeats at the top of every page the
   * table runs onto (`w:tblHeader`; the preview draws them on the sheet a continuation
   * opens). Absent = no heading row.
   */
  headerRows?: number;
  /**
   * Per row: keep it on the same page as the next (`w:keepNext` on the row's paragraphs).
   * Present = **the table may break between rows**, and the preview packs it row by row
   * where these allow, as Word does; absent = the preview keeps the table whole.
   */
  rowKeepNext?: boolean[];
  /**
   * Preview only: this node is one run of rows cut from a longer table (`pageNodes`), so
   * the paginator can break between rows where Word does. Never built for export — the
   * `.docx` and clipboard always see whole tables.
   */
  piece?: TablePiece;
}

/** Where a preview table piece sits in the table it was cut from (`TableNode.piece`). */
export interface TablePiece {
  /** The whole table; every piece of one table shares this identity. */
  source: TableNode;
  /** Index in `source.rows` of the piece's first row. */
  rowOffset: number;
  first: boolean;
  last: boolean;
}

export interface ImageNode {
  kind: 'image';
  src: string;
  widthPx: number;
  heightPx: number;
  altText: BiText;
  caption?: BiText;
  keepNext?: boolean;
  teacherOnly?: boolean;
  /** Edit target for the caption. */
  captionEdit?: EditTarget;
  /** Which side the caption prints on; always resolved. See `TableNode`. */
  captionPlacement: CaptionPlacement;
  /** How the picture sits in the content column (`w:jc` on its paragraph). Always resolved. */
  align: TableAlign;
  /** Which block this came from, so the preview can select and resize it. */
  blockId: string;
}

/**
 * An economics diagram, carried as geometry. Exports as **exactly one image** (a
 * multi-shape diagram could be pulled apart in Word). The geometry rides in the IR so
 * the preview draws live SVG; rasterizing needs a canvas and happens in
 * `export/diagramImage.ts`, keeping this module pure. Deliberately no caption —
 * a diagram's words are `diagram.title`, drawn inside the image.
 */
export interface DiagramNode {
  kind: 'diagram';
  diagram: Diagram;
  widthPx: number;
  heightPx: number;
  altText: BiText;
  keepNext?: boolean;
  teacherOnly?: boolean;
  /** How the picture sits in the content column; always resolved. See `ImageNode`. */
  align: TableAlign;
  /** Which block this came from, so the preview can select and edit it. */
  blockId: string;
  /**
   * Draw the diagram's answer layer (`model/diagramAnswers.ts`) — set by the walker in
   * the teacher version and by the answer key, only on a diagram that has one. Absent,
   * every backend leaves the layer out (`diagramSvg`'s `answers`).
   */
  answers?: true;
  /**
   * Part of a model answer or a marking point (u-bs1l, after k-0638's tables): its black
   * ink (lines, curves, letters) prints in the document's answer colour, as the answer's
   * words do. Other colours keep theirs: shading, coloured areas, the red answer layer.
   * Every backend resolves the colour from the document (`diagramSvg`'s `ink`).
   */
  inAnswer?: true;
}

/**
 * A figure with a companion table beside it (§ `FigureRowBlock`). The children are
 * ordinary nodes, so every backend reuses its picture and table emitters; only the
 * side-by-side frame is new. Word gets a borderless two-cell layout table with the
 * real table nested in one cell; the preview a flex row; both centre vertically,
 * which is the reference's own alignment.
 */
export interface FigureRowNode {
  kind: 'figureRow';
  figure: ImageNode | DiagramNode;
  table: TableNode;
  /** Which side the table sits. Always resolved; `right` is the reference's shape. */
  tableSide: 'left' | 'right';
  keepNext?: boolean;
  teacherOnly?: boolean;
  /** Which block this came from, so the preview can select and edit it. */
  blockId: string;
}

/**
 * A row of MCQ options that carry figures (§ the reference's 2×2 diagram grid: each
 * letter above its own graph, two per row). The side-by-side text layouts are one
 * paragraph with tab stops, and a tab cell cannot hold a picture — so this is the
 * block-bearing counterpart: Word gets a borderless equal-cell layout table (the
 * construction `figureRowXml` proved), the preview a flex row. Each cell's content is
 * ordinary nodes — the option's own lettered line, then its blocks — so every backend
 * reuses its emitters and only the grid frame is new. Like every side-by-side layout,
 * the letters are literal markers, not native `w:num`.
 */
export interface OptionRowNode {
  kind: 'optionRow';
  /** One entry per option in the row. An empty cell squares off an odd last row. */
  cells: RenderNode[][];
  /**
   * Present on a text grid: options too long for their tab-stop row (§ `printedOptionLayout`).
   * The cells flow `perRow` to a row, all rows in one table indented `indent` twips, `gap`
   * twips kept clear after every column but the last. Its trailing blank is a spent line
   * (`endsInBlankLine`). Absent on a figure grid, which is one row and spends nothing.
   */
  textGrid?: { perRow: number; indent: number; gap: number };
  /**
   * A stem's figure grid (§ `FigureGridBlock`): each cell is its label line, then its figure.
   * The label sits at the figure's upper-left corner, as "(1)" does on the papers (k-0555,
   * `render/figureLabel.ts`); each backend measures that against its own cell, so the
   * figure stays where it was. Absent on option grids: their letters keep the cell's edge.
   */
  figureLabels?: true;
  keepNext?: boolean;
  teacherOnly?: boolean;
}

/**
 * A labelled source panel (§`SourceBlock`) — the data-response question's unit.
 *
 * The body is ordinary nodes one level down, so every backend reuses its own
 * paragraph/table/picture emitters and only the frame is new: Word gets a one-cell
 * layout table with borders on, the preview a bordered `div` (deliberately *not* a
 * `<table>`, which would join the cell-selection and marquee queries and confuse a
 * sweep between the frame and a real table inside it).
 *
 * The label and footnote are nodes of their own rather than fields on the frame, so
 * they carry their own edit targets and keep-chains: the label must hold to the body
 * below it, the footnote to the body above.
 */
export interface SourceNode {
  kind: 'source';
  /** The body, already expanded. Empty means the frame renders nothing at all. */
  nodes: RenderNode[];
  /** Whether the panel draws its frame; resolved, never left to a backend. */
  framed: boolean;
  /**
   * The frame's left edge, in twips from the content column — the text column its own
   * label sits in, never the page margin. The reference aligns "11.", the stem
   * sentence, every "Source X:" line and every frame edge on one column, with only the
   * question number hanging out in the gutter.
   */
  indent?: number;
  keepNext?: boolean;
  teacherOnly?: boolean;
  /** Which block this came from, so the preview can select and edit it. */
  blockId: string;
}

export interface PageBreakNode {
  kind: 'pageBreak';
}

/**
 * Several pieces of text sharing one line — the primitive behind every side-by-side
 * layout. Exports as one paragraph with tab stops, never a table. Positions are
 * fractions (0..1) of the row's own width after `indent`, so they survive
 * paper/margin changes.
 */
export interface ColumnsNode {
  kind: 'columns';
  style: NodeStyle;
  cells: Array<{
    text: BiText;
    /** Left edge as a fraction of the row's width, after `indent`. */
    at: number;
    /** How the text sits relative to `at`. */
    align?: 'left' | 'center' | 'right';
    /** Literal marker printed before the text, e.g. "A." — derived, never stored. */
    marker?: string;
    edit?: EditTarget;
    /** Several authored fields in one cell, as `TextNode.segments`. Preview only. */
    segments?: { en: EditSegment[]; zh: EditSegment[] };
    format?: TextFormat;
    /**
     * The cell's interior when it mixes authored text with computed values (a band
     * field). Parts are not separate cells (a cell is a tab stop); `text` above stays
     * the whole string for consumers that don't care. Absent = entirely `text`.
     */
    parts?: Array<{
      text: BiText;
      /** Present on authored text: where to write an edit back to. */
      edit?: EditTarget;
      /** Present on a derived value, naming what computed it. Never editable. */
      token?: 'totalMarks' | 'page' | 'pageCount' | 'rule';
    }>;
  }>;
  /** Extra left indent in twips before the first cell. */
  indent?: number;
  /**
   * Pull the row's first line back by this many twips (`w:ind w:hanging`). Without it
   * a wrapped cell's continuation returns to `indent` — under the marker, not the
   * text. Long rows (cover instructions) need it.
   */
  hanging?: number;
  /** Hairline rule under the row, used by masthead bands. */
  rule?: boolean;
  /**
   * A band row (§ Bands and zones): each cell is a field placed by its zone (`at` 0, 0.5
   * or 1), fields sharing a zone print one space apart, and every backend lays the row
   * out as Word lays out the tab-stop paragraph, not as columns between the `at`s.
   */
  band?: boolean;
  /**
   * Air above the row in points (`w:before`), when this row leads an item and carries
   * its boundary gap (§ `withLeadingGap`). A row-level property because a `ColumnsNode`
   * has no `format` of its own — its formatting is per cell, and the gap belongs to the
   * whole paragraph.
   */
  spaceBefore?: number;
  /** `spaceBefore` here is a boundary gap, not authored spacing. See `TextNode`. */
  boundaryGap?: boolean;
  /** As `TextNode.lineSpacing`: a row of MC options is a line of the question. */
  lineSpacing?: number;
  keepNext?: boolean;
  /** Keep the row's wrapped lines on one page. Read by no backend; see `TextNode`. */
  keepLines?: boolean;
  teacherOnly?: boolean;
}

/** Fixed vertical whitespace, e.g. room to write an answer. Height in points. */
export interface SpacerNode {
  kind: 'spacer';
  heightPt: number;
  /** The layout element this came from, so the preview can size it in place. Inert in export. */
  elementId?: string;
  /**
   * Keep this gap with what follows: inside a stem → gap → table chain, a plain blank
   * is exactly where Word would break.
   */
  keepNext?: boolean;
}

/** A horizontal rule across the text column. */
export interface DividerNode {
  kind: 'divider';
}

/** Ruled writing lines. Exported as empty bottom-bordered paragraphs. */
export interface AnswerLinesNode {
  kind: 'answerLines';
  lines: number;
  /** The layout element this came from, so the preview can size it in place. */
  elementId?: string;
}

/**
 * Dotted writing lines — the QAB's answer space. One paragraph per line: a
 * right-aligned tab wearing a dotted underline. Not `answerLines` with a flag; the
 * pitch, mechanism and Word style all differ.
 */
export interface AnswerSpaceNode {
  kind: 'answerSpace';
  lines: number;
  /** The layout element this came from, so the preview can size it in place. */
  elementId?: string;
  /**
   * The count is paginator-resolved, not authored; the preview withholds the resize
   * handle. Inert in export.
   */
  fill?: boolean;
}

/**
 * Blank axes for a drawn answer (§ `AnswerGraph`), resolved by
 * `render/answerGraph.ts:answerGraphNode`. Exports as one rasterised PNG in one
 * paragraph exactly `lines` × 12pt tall, keyed by `key` in the diagram image map.
 */
export interface AnswerGraphNode {
  kind: 'answerGraph';
  /** Content-derived: identical boxes share one image, different ones never collide. */
  key: string;
  /** Whole 12pt lines, clamped. */
  lines: number;
  /** Share of the text column: 1 or 0.5. A half box is centred. */
  widthShare: number;
  grid: boolean;
  showOrigin: boolean;
  xTitle?: BiText;
  yTitle?: BiText;
  /**
   * The leaf that owns the box, so the page can select it and drag its height
   * (`answerGraph.lines`). Inert in export: never part of `key`.
   */
  owner?: SchemeAddress;
}

/**
 * The cover page: a two-column sheet of regions. Deliberately **not** a `RenderNode`
 * (nothing in that union is a whole page); regions hold `RenderNode[]` so backends
 * reuse their emitters — only the frame is new.
 */
export interface CoverRenderNode {
  kind: 'cover';
  /** Column widths in twips, mirroring `w:cols w:equalWidth="0"`. */
  columns: { left: number; gap: number; right: number };
  /** Top-left code block, hung above the identity lines. */
  corner: RenderNode[];
  /** Diagonal rule across the corner block. */
  cornerRule: boolean;
  /** Identity lines: school, examination, paper name, timing. */
  head: RenderNode[];
  /** "INSTRUCTIONS" plus the numbered list, already numbered. */
  instructions: RenderNode[];
  /** The right column. Empty means the sheet prints as one wide column. */
  panel: CoverPanelRender;
  /** Footer block at the bottom of the left column. */
  foot: RenderNode[];
  /** Boxed note at the bottom-right (the reference's P1 carries one). */
  footNote?: RenderNode;
  /** The "For examiner's use" marks grid, when the cover asks for it. */
  examinerGrid?: CoverGridRender;
}

/**
 * The "For examiner's use" grid (§ `CoverPage.examinerGrid`), resolved to twips so the
 * backends only draw it: a bordered table per band, a blank line after each (the
 * paragraph Word requires after a table) but where `trailingBlank` says otherwise. Its numbers are derived, so no
 * cell carries an edit target.
 */
export interface CoverGridRender {
  /**
   * `panel`: under the candidate boxes in the right column. `main`: after the
   * instructions, on a cover with no panel. Decided here so the backends agree.
   */
  placement: 'panel' | 'main';
  /** What prints above the bands: a blank line where the region needs one, then the heading. */
  heading: RenderNode[];
  /** The table's indent into its column, in twips. */
  indent: number;
  /**
   * Whether the last band is followed by a blank line too. After the instructions it is
   * not: the cover's section-break paragraph follows the table there, and the extra
   * line tipped a bilingual Paper 1 cover onto a second sheet. In the panel it is:
   * without it LibreOffice pushed a table that ends a two-column section onto the
   * next page, though the column had room.
   */
  trailingBlank: boolean;
  bands: CoverGridBand[];
}

export interface CoverGridBand {
  /** Column widths in twips, the label column first. */
  columns: number[];
  /** Question numbers, full marks, the marker's boxes — each cell a text node (empty for a box). */
  rows: Array<{ height: number; cells: TextNode[] }>;
}

export interface CoverPanelRender {
  /** Framed note at the top of the right column. */
  note?: RenderNode;
  /** Label beside the boxed grid. */
  fieldLabel?: RenderNode;
  /** How many write-in boxes the grid draws. */
  boxes: number;
  /** False when nothing in the panel would print. */
  present: boolean;
}

export type RenderNode =
  | TextNode
  | ColumnsNode
  | TableNode
  | ImageNode
  | DiagramNode
  | FigureRowNode
  | OptionRowNode
  | SourceNode
  | PageBreakNode
  | SpacerNode
  | DividerNode
  | AnswerLinesNode
  | AnswerSpaceNode
  | AnswerGraphNode;

/** Context handed to a question type's `render` function. */
export interface RenderContext {
  mode: OutputMode;
  /** Derived display number for this question (§4). */
  questionNumber: number;
  /** Unique per question; used to build restart-per-question numbering streams. */
  questionId: string;
  /**
   * Numbering stream for the question/part/sub-part list. Sections configured to
   * restart get their own stream so Word restarts at 1 natively rather than
   * relying on a number we typed in (§4, §7.2).
   */
  questionStream: string;
  /**
   * The document's list geometry (§ `listIndentScheme`) — the exam paper carries its
   * own. Question types take continuation indents from here, never from the module
   * constants directly, so one document renders on one scheme throughout.
   */
  indents: ListIndentScheme;
  /** The text column a question prints in; absent reads as `DEFAULT_PAGE_METRICS`. */
  page?: PageMetrics;
}

/**
 * What a question type may know of the page: enough to tell whether a line of text fits
 * its slot, so every backend inherits one decision from the IR.
 */
export interface PageMetrics {
  /** Text column width, twips (`contentWidth`). */
  textWidth: number;
  /** Body text size, points (`bodyTextSizeOf`). */
  fontSize: number;
  /** The document's Latin face (`Worksheet.fonts.latin`). */
  latinFont: string;
}

/** The page a document's questions print on. */
export function pageMetricsOf(worksheet: Worksheet): PageMetrics {
  return {
    textWidth: contentWidth(pageSetupOf(worksheet)),
    fontSize: bodyTextSizeOf(worksheet),
    latinFont: worksheet.fonts.latin,
  };
}

/** A4 portrait at the default margins, 11pt Times New Roman. */
export const DEFAULT_PAGE_METRICS: PageMetrics = {
  textWidth: contentWidth(DEFAULT_PAGE_SETUP),
  fontSize: DEFAULT_BODY_TEXT_SIZE,
  // `DEFAULT_FONTS.latin`, restated: `model/factories` pulls in the diagram renderer.
  latinFont: 'Times New Roman',
};

/**
 * A `trail` as one line of text, for all three backends. Bilingual mode joins the two
 * sides with a no-break space (as the marks label does), but prints a side once when
 * the other is empty or the same — "(1)" is not language text.
 */
export function trailLabel(trail: BiText, language: LanguageMode): string {
  const en = plain(trail.en);
  const zh = plain(trail.zh);
  if (language === 'en') return en || zh;
  if (language === 'zh') return zh || en;
  if (!en || !zh || en === zh) return en || zh;
  return `${en}\u00a0${zh}`;
}

type BandCell = ColumnsNode['cells'][number];

/**
 * A band row's cells grouped by zone, left · centre · right, empty zones dropped. Both
 * exporters lay a row out from this: one tab stop per occupied centre or right zone, a
 * tab before every zone but a left one, fields in a zone one space apart.
 */
export function bandZones(node: ColumnsNode): BandCell[][] {
  return (['left', 'center', 'right'] as const)
    .map((align) => node.cells.filter((cell) => (cell.align ?? 'left') === align))
    .filter((cells) => cells.length > 0);
}

/**
 * A page number placed in a band cell: its `parts` carry the `#`/`N` placeholders that
 * an exporter turns into `PAGE`/`NUMPAGES` fields, where `text` would print them raw.
 */
export function bandCellHasPageNumber(cell: BandCell): boolean {
  return Boolean(cell.parts?.some((part) => part.token === 'page' || part.token === 'pageCount'));
}

/** The language lines a band cell prints, as `biTextRuns` decides them from its `text`. */
export function bandCellSides(cell: BandCell, language: LanguageMode): Array<'en' | 'zh'> {
  if (language !== 'bilingual') return [language];
  return (['en', 'zh'] as const).filter((side) => plain(cell.text[side]).trim().length > 0);
}

/** One piece of a band cell's line: a live page field, or text to print as written. */
export type BandCellPiece =
  | { field: 'PAGE' | 'NUMPAGES' }
  | { text: RichText };

/**
 * A page-number cell's line for `side`, split where a native field belongs. Only a real
 * placeholder is a field: a pattern's literal ("P.", "Page ") rides as a `page` part too.
 */
export function bandCellPieces(cell: BandCell, side: 'en' | 'zh'): BandCellPiece[] {
  return (cell.parts ?? []).map((part) => {
    if (part.token === 'pageCount') return { field: 'NUMPAGES' };
    if (part.token === 'page' && plain(part.text[side]) === '#') return { field: 'PAGE' };
    return { text: part.text[side] };
  });
}

/**
 * A band cell's printed text for a sheet that knows its page: the `.docx` pieces with
 * each field replaced by its number, so the page prints what Word computes. Without a
 * page, or for a cell with no page number, the cell's own `text`.
 */
export function bandCellPageText(
  cell: BandCell,
  language: LanguageMode,
  page?: { number: number; count: number },
): BiText {
  if (!page || !bandCellHasPageNumber(cell)) return cell.text;
  const sides = bandCellSides(cell, language);
  const line = (side: 'en' | 'zh'): RichText =>
    sides.includes(side)
      ? bandCellPieces(cell, side).flatMap((piece) =>
          'field' in piece
            ? [{ text: String(piece.field === 'PAGE' ? page.number : page.count) }]
            : piece.text,
        )
      : [];
  return { en: line('en'), zh: line('zh') };
}

/** Writing room: the primitives `OutputMode.omitAnswerSpace` leaves out. */
export function isWritingRoom(node: { kind: string }): boolean {
  return node.kind === 'answerSpace' || node.kind === 'answerLines' || node.kind === 'answerGraph';
}

/** Convenience: does this node survive in the current output mode? */
export function includeNode(node: RenderNode, mode: OutputMode): boolean {
  if (mode.omitAnswerSpace && isWritingRoom(node)) return false;
  if (mode.version === 'teacher') return true;
  return !('teacherOnly' in node && node.teacherOnly);
}

/**
 * The teacher version's nodes: every diagram carrying an answer layer, nested ones
 * included, marked to draw it. The same array back when nothing changes, so an
 * untouched document's IR keeps its identity and its bytes.
 */
export function withAnswerLayers(nodes: RenderNode[], mode: OutputMode): RenderNode[] {
  if (mode.version !== 'teacher') return nodes;
  let changed = false;
  const mark = <T extends RenderNode>(node: T): T => {
    let next: RenderNode = node;
    if (node.kind === 'diagram') {
      if (!node.answers && hasAnswerLayer(node.diagram)) next = { ...node, answers: true };
    } else if (node.kind === 'figureRow') {
      const figure = mark(node.figure);
      if (figure !== node.figure) next = { ...node, figure };
    } else if (node.kind === 'optionRow') {
      const cells = node.cells.map((cell) => withAnswerLayers(cell, mode));
      if (cells.some((cell, i) => cell !== node.cells[i])) next = { ...node, cells };
    } else if (node.kind === 'source') {
      const inner = withAnswerLayers(node.nodes, mode);
      if (inner !== node.nodes) next = { ...node, nodes: inner };
    }
    if (next !== node) changed = true;
    return next as T;
  };
  const marked = nodes.map(mark);
  return changed ? marked : nodes;
}

/**
 * The body text a document's "Justify text" setting justifies (`Worksheet.justifyText`):
 * stems, statements, stacked options, parts, sub-parts and free prose. Titles, headings,
 * captions, marks, answers and schemes keep their own alignment.
 */
export const JUSTIFIED_BODY_STYLES: ReadonlySet<NodeStyle> = new Set<NodeStyle>([
  'Question Stem',
  'Statement',
  'MCQ Option',
  'Sub-question',
  'Sub-sub-question',
  'Body',
]);

/**
 * A flow item's nodes with its body paragraphs justified: every `TextNode` in a
 * `JUSTIFIED_BODY_STYLES` style without an `align` of its own, inside source panels
 * too. Tab-stop rows, grids, tables and figures are left alone. Stamped on the IR so
 * every backend agrees; the .docx moves it back onto the named styles (`justifiedStyleIds`).
 * The same array back when nothing changes.
 */
export function withJustifiedBody(nodes: RenderNode[]): RenderNode[] {
  let changed = false;
  const justified = nodes.map((node): RenderNode => {
    if (node.kind === 'text') {
      if (!JUSTIFIED_BODY_STYLES.has(node.style) || node.format?.align) return node;
      changed = true;
      return { ...node, format: { ...node.format, align: 'justify' } };
    }
    if (node.kind === 'source') {
      const inner = withJustifiedBody(node.nodes);
      if (inner === node.nodes) return node;
      changed = true;
      return { ...node, nodes: inner };
    }
    return node;
  });
  return changed ? justified : nodes;
}

/**
 * A flow item's nodes with the document's line spacing (`Worksheet.lineSpacing`, k-0468)
 * on every line of text: each `TextNode` and tab-stop row, inside source panels and MC
 * option grids too. What is not a line of text keeps its height: tables (their rows are
 * the table's), pictures, dotted answer lines and blank axes (writing room, on their own
 * pitch), and the blank lines and gaps between items (separators, set in lines of their
 * own). Stamped on the IR so every backend agrees. `spacing` 1 (or less) changes nothing,
 * and the same array comes back when nothing changes.
 */
export function withSpacedLines(nodes: RenderNode[], spacing: number): RenderNode[] {
  if (!(spacing > 1)) return nodes;
  let changed = false;
  const spaced = nodes.map((node): RenderNode => {
    if (node.kind === 'text' || (node.kind === 'columns' && !node.band)) {
      changed = true;
      return { ...node, lineSpacing: spacing };
    }
    if (node.kind === 'source') {
      const inner = withSpacedLines(node.nodes, spacing);
      if (inner === node.nodes) return node;
      changed = true;
      return { ...node, nodes: inner };
    }
    if (node.kind === 'optionRow') {
      const cells = node.cells.map((cell) => withSpacedLines(cell, spacing));
      if (cells.every((cell, index) => cell === node.cells[index])) return node;
      changed = true;
      return { ...node, cells };
    }
    return node;
  });
  return changed ? spaced : nodes;
}

/**
 * One blank body line, the separator every gap on the page goes through. A real node,
 * not a style property — on the fixed 12pt line a spent line is the only way to open
 * air. Carries no `elementId`: it belongs to the question, not to a `spacer` element.
 */
export const BLANK_LINE_PT = 12;

export function blankLine(): SpacerNode {
  return { kind: 'spacer', heightPt: BLANK_LINE_PT };
}

/**
 * Push a separating blank line, unless the stream already ends in one. A gap counts
 * what is already there: a trailing hard break counts *as* the gap instead of adding
 * to it, so every gap is exactly one line however the text was typed.
 */
export function pushGap(nodes: RenderNode[]): void {
  if (!endsInBlankLine(nodes)) nodes.push(blankLine());
}

/**
 * A boundary gap is air *between* two items, not part of either — so it must vanish
 * when the boundary falls on a page break. A gap at the top of a sheet is only a
 * shifted top margin, and on the exam paper's three-line boundary it reads as a
 * missing question.
 *
 * The gap therefore rides on the item's first paragraph as `spaceBefore` rather than
 * as leading `blankLine()` spacers. That is the one separation in this document not
 * spelled as a spent line, and it is deliberate: **Word discards `w:before` at the top
 * of a page and honours it everywhere else**, which is exactly the rule, applied by
 * the one party that knows where the .docx's pages actually break. Spacer paragraphs
 * cannot express it — an empty paragraph occupies its line wherever it lands.
 *
 * The preview owns the same rule on its own side: it knows which item leads each
 * sheet, so `Preview.tsx` drops the gap there (§ *A boundary gap dies at a page top*).
 *
 * Returns the nodes unchanged when there is no gap to apply, so an untouched document
 * keeps emitting byte-identical XML.
 */
export function withLeadingGap(nodes: RenderNode[], lines: number): RenderNode[] {
  if (lines <= 0 || nodes.length === 0) return nodes;
  const [first, ...rest] = nodes;
  const spaceBefore = lines * BLANK_LINE_PT;

  // Only a paragraph carries `w:spacing`. A leading table, picture or rule has no
  // paragraph properties of its own, so those keep a real spacer — which is correct
  // for them anyway: none of the three can lead a question on the exam paper, and a
  // classroom worksheet's single line above a table is the ordinary spent line.
  if (first.kind === 'text') {
    return [
      { ...first, boundaryGap: true, format: { ...first.format, spaceBefore } },
      ...rest,
    ];
  }
  if (first.kind === 'columns') {
    return [{ ...first, boundaryGap: true, spaceBefore }, ...rest];
  }
  return [...Array.from({ length: lines }, blankLine), ...nodes];
}

/**
 * Does this node stream already end in a spent line? Deliberately language-neutral
 * (a trailing break on either side counts) — one IR feeds all backends, and the
 * paginator measures these boxes.
 */
export function endsInBlankLine(nodes: RenderNode[]): boolean {
  const last = nodes[nodes.length - 1];
  if (!last) return false;
  if (last.kind === 'spacer') return true;
  // A text grid's trailing paragraph is a blank line like any spacer (§ `OptionRowNode`).
  if (last.kind === 'optionRow') return last.textGrid !== undefined;
  // A text node ending in a hard break leaves an empty final line, which is the same
  // spent line a spacer would have contributed.
  if (last.kind === 'text') {
    return trailingBlankLines(last.text.en) > 0 || trailingBlankLines(last.text.zh) > 0;
  }
  return false;
}

/**
 * A picture or graph: what the question-text gap sits around (§ `renderContentBlocks`).
 * A figure row and a figure grid are pictures too; they already take the table's line above.
 */
function isFigureBlock(block: ContentBlock): boolean {
  return block.kind === 'image' || block.kind === 'diagram' || block.kind === 'figureRow' || block.kind === 'figureGrid';
}

/**
 * The sides of a text the paper prints that have words, in reading order. Without a
 * language (a caller that does not say) both sides count, as `endsInBlankLine` counts them.
 */
function printedSides(text: BiText, language: LanguageMode | undefined): RichText[] {
  const sides = language === 'en' ? [text.en] : language === 'zh' ? [text.zh] : [text.en, text.zh];
  return sides.filter((side) => plain(side).trim().length > 0);
}

/** Does this text print any words in the paper's language? */
export function hasPrintedText(text: BiText, language: LanguageMode | undefined): boolean {
  return printedSides(text, language).length > 0;
}

const opensWithBreak = (runs: RichText): boolean => {
  const lines = runLines(runs.map((run) => run.text).join(''));
  return lines.length > 1 && lines[0].trim() === '';
};

/** Does this block print as, or open with, a blank line: an empty paragraph, or text after a leading break? */
function opensWithBlankLine(block: ContentBlock, language: LanguageMode | undefined): boolean {
  if (block.kind !== 'paragraph') return false;
  const sides = printedSides(block.text, language);
  if (sides.length === 0) return true;
  return language === undefined ? sides.some(opensWithBreak) : opensWithBreak(sides[0]);
}

/**
 * `endsInBlankLine`, plus an empty paragraph (it prints as one blank line), read in the
 * paper's language when the caller gives it: a break only the English side ends in is no
 * blank line on the Chinese paper. A numbered empty line is the question's number, not a gap.
 */
function endsInSpentLine(nodes: RenderNode[], language: LanguageMode | undefined): boolean {
  const last = nodes[nodes.length - 1];
  if (last?.kind === 'text') {
    const sides = printedSides(last.text, language);
    if (sides.length === 0) return !last.listRef;
    if (language !== undefined) return trailingBlankLines(sides[sides.length - 1]) > 0;
  }
  return endsInBlankLine(nodes);
}

export interface ContentBlockOptions {
  keepNext?: boolean;
  teacherOnly?: boolean;
  indent?: number;
  /** The paper's language, so the picture gap reads the blank lines that side prints. */
  language?: LanguageMode;
  /**
   * The caller's stream already holds this text's opening words (the stem's numbered first
   * paragraph, an option's letter line with words on it), so a picture at the head of
   * `blocks` sits *between* parts of the text and takes its line above. Absent = it opens the text.
   */
  afterText?: boolean;
}

/**
 * Expand content blocks into IR nodes, appending to the caller's stream — appends
 * rather than returns so the table-gap rule can see what the stream already ends in.
 *
 * **A picture inside question text takes one blank line above and below it** (k-0576,
 * the Mentor site's rule from k-0575): a spent line, like every gap on the fixed-line page,
 * so all backends space it alike. Only *between* parts of the text: nothing above a picture
 * that opens it (`afterText`), nothing below one that ends it, one line between two
 * pictures in a row, and none where the text already prints a blank line there (a
 * trailing or leading break, an empty paragraph). A picture-only option opens and ends
 * its text, so it gets nothing. Rendering only; the stored blocks never change.
 */
export function renderContentBlocks(
  nodes: RenderNode[],
  blocks: ContentBlock[],
  style: NodeStyle,
  options: ContentBlockOptions = {},
): void {
  let textBefore = options.afterText ?? false;
  let afterFigure = false;
  for (const block of blocks) {
    const start = nodes.length;
    const figure = isFigureBlock(block);
    const wantsGap =
      (afterFigure || (figure && textBefore)) &&
      !opensWithBlankLine(block, options.language) &&
      !endsInSpentLine(nodes, options.language);
    renderContentBlock(nodes, block, style, options);
    // A table with no cells renders nothing, and is no part of the text either side.
    if (nodes.length === start) continue;
    // A table, figure row or grid has already opened with its own line.
    if (wantsGap && nodes[start].kind !== 'spacer') {
      nodes.splice(start, 0, { ...blankLine(), keepNext: options.keepNext });
    }
    textBefore = true;
    afterFigure = figure;
  }
}

/**
 * Mark the tables and diagrams among `nodes` (a figure row's and a figure grid's too) as
 * part of an answer, so their words, rules and ink print in the answer colour
 * (`TableNode.inAnswer` k-0638, `DiagramNode.inAnswer` u-bs1l), as the answer's own text
 * does. In place, on nodes the caller has just built.
 *
 * Pictures keep their own colours: a photo or a scan cannot be recoloured faithfully. The
 * students' handout never calls this, so its diagrams stay black (`suggestedAnswers.test`).
 */
export function markInAnswer(nodes: RenderNode[]): void {
  for (const node of nodes) {
    if (node.kind === 'table' || node.kind === 'diagram') node.inAnswer = true;
    else if (node.kind === 'figureRow') {
      node.table.inAnswer = true;
      if (node.figure.kind === 'diagram') node.figure.inAnswer = true;
    } else if (node.kind === 'optionRow') {
      for (const cell of node.cells) markInAnswer(cell);
    }
  }
}

function renderContentBlock(
  nodes: RenderNode[],
  block: ContentBlock,
  style: NodeStyle,
  options: ContentBlockOptions,
): void {
  if (block.kind === 'paragraph') {
    nodes.push({
      kind: 'text',
      style,
      text: block.text,
      keepNext: options.keepNext,
      teacherOnly: options.teacherOnly,
      indent: options.indent,
      edit: { kind: 'blockText', blockId: block.id },
      format: block.format,
    });
  } else if (block.kind === 'table') {
    const table = tableNodeFor(block, options);
    // A table with rows but no cells emits no node at all — an empty <table>
    // measures zero in the probe but occupies a line on the sheet, so pagination
    // oscillated forever. Skipped here so *nothing* renders it; the block stays in
    // the document and the sidebar offers a column back.
    if (!table) return;
    // One blank line before every table, via the gap-counting rule; skipped at the
    // head of the stream. Carries the caller's keepNext (a plain blank is exactly
    // where Word would break the stem → gap → table chain).
    if (nodes.length > 0 && !endsInBlankLine(nodes)) {
      nodes.push({ ...blankLine(), keepNext: options.keepNext });
    }
    nodes.push(table);
  } else if (block.kind === 'diagram') {
    nodes.push(diagramNodeFor(block, options));
  } else if (block.kind === 'figureRow') {
    // The figure and its companion table, side by side. The row takes the table's
    // own separating blank line — it contains one, and flush under a paragraph the
    // frame reads as part of the text above.
    const table = tableNodeFor(block.table, options);
    const figure =
      block.figure.kind === 'diagram'
        ? diagramNodeFor(block.figure, options)
        : imageNodeFor(block.figure, options);
    if (nodes.length > 0 && !endsInBlankLine(nodes)) {
      nodes.push({ ...blankLine(), keepNext: options.keepNext });
    }
    // A row whose table has lost every cell renders as the bare figure — same rule
    // as a standalone empty table: nothing may render an unmeasurable box.
    if (!table) {
      nodes.push(figure);
      return;
    }
    nodes.push({
      kind: 'figureRow',
      figure,
      table,
      tableSide: block.tableSide ?? 'right',
      keepNext: options.keepNext,
      teacherOnly: options.teacherOnly,
      blockId: block.id,
    });
  } else if (block.kind === 'figureGrid') {
    renderFigureGrid(nodes, block, options);
  } else if (block.kind === 'source') {
    renderSource(nodes, block, style, options);
  } else {
    nodes.push(imageNodeFor(block, options));
  }
}

/**
 * A stem's figure grid (§ `FigureGridBlock`, k-0545): `columns` cells to a row, each its
 * label line at its own figure's upper-left corner (k-0555, `figureLabels`), printed by the MC options' figure-grid frame
 * (§ `OptionRowNode`), so every backend draws it with the emitters it already has. Each row
 * is one borderless layout table; a row keeps with the next so the grid never parts.
 * Figures wider than their cell are fitted to it as printed (`fitToCell`).
 */
function renderFigureGrid(nodes: RenderNode[], block: FigureGridBlock, options: BlockNodeOptions): void {
  const cells = Array.isArray(block.cells) ? block.cells.filter((cell) => cell?.figure) : [];
  if (cells.length === 0) return;
  const perRow = Math.min(4, Math.max(1, Math.round(block.columns ?? 2)));
  const cellPx = cellWidthPx(DEFAULT_PAGE_METRICS.textWidth, perRow);
  if (nodes.length > 0 && !endsInBlankLine(nodes)) {
    nodes.push({ ...blankLine(), keepNext: options.keepNext });
  }
  for (let start = 0; start < cells.length; start += perRow) {
    const row = cells.slice(start, start + perRow).map((cell) => {
      const out: RenderNode[] = [];
      if (cell.label && !isBiTextEmpty(cell.label)) {
        out.push({ kind: 'columns', style: 'MCQ Option', keepNext: true, cells: [{ text: cell.label, at: 0 }] });
      }
      renderContentBlocks(out, fitToCell([cell.figure], cellPx), 'MCQ Option', { teacherOnly: options.teacherOnly });
      return out;
    });
    // A short last row keeps its cells the width of the rows above.
    while (row.length < perRow) row.push([]);
    nodes.push({
      kind: 'optionRow',
      cells: row,
      figureLabels: true,
      keepNext: start + perRow < cells.length || options.keepNext,
      teacherOnly: options.teacherOnly,
    });
  }
}

/**
 * A labelled source panel: its label line, the framed body, then its footnote.
 *
 * The body recurses through `renderContentBlocks`, into a **fresh stream** — so the
 * head-of-stream skip in the table gap rule applies again inside the frame, and the
 * frame's first table does not open with a stray blank line. Reusing the function is
 * the point: a second spelling of the gap rule is a second thing to drift.
 *
 * Nothing renders an unmeasurable box, so a source whose body comes to nothing emits
 * only what it still has to say — its label, if it has one. An empty frame would
 * measure zero in the probe and occupy a line on the sheet, which is the oscillation
 * `tableNodeFor` already guards against.
 */
function renderSource(
  nodes: RenderNode[],
  block: Extract<ContentBlock, { kind: 'source' }>,
  style: NodeStyle,
  options: ContentBlockOptions,
): void {
  const body: RenderNode[] = [];
  renderContentBlocks(body, block.blocks, style, {
    ...options,
    // The frame opens its own text: what precedes the panel is not this text's words.
    afterText: undefined,
    // The frame is the boundary: nothing inside it needs to keep with what follows,
    // and the panel as a whole carries the caller's chain.
    keepNext: undefined,
    // The *frame* carries the indent, so the body starts from the frame's own edge —
    // inheriting it here would indent the content a second time, inside a box that had
    // already moved right by the same amount.
    indent: undefined,
  });

  const hasLabel = !isBiTextEmpty(block.label);
  const hasFootnote = !isBiTextEmpty(block.footnote);
  if (body.length === 0 && !hasLabel && !hasFootnote) return;

  // The panel stands off from the text above it, like a table.
  if (nodes.length > 0 && !endsInBlankLine(nodes)) {
    nodes.push({ ...blankLine(), keepNext: options.keepNext });
  }

  if (hasLabel) {
    nodes.push({
      kind: 'text',
      style,
      text: block.label!,
      // The label introduces the panel: it must not strand at a page bottom.
      keepNext: true,
      teacherOnly: options.teacherOnly,
      indent: options.indent,
      format: block.format,
      edit: { kind: 'sourceLabel', blockId: block.id },
    });
  }

  if (body.length > 0) {
    nodes.push({
      kind: 'source',
      nodes: body,
      framed: block.framed ?? defaultFramed(block.blocks),
      // The frame lines up with its own label, not with the page margin.
      indent: options.indent,
      // A footnote below must keep with the frame above it, or it widows at a page top.
      keepNext: hasFootnote ? true : options.keepNext,
      teacherOnly: options.teacherOnly,
      blockId: block.id,
    });
  }

  if (hasFootnote) {
    // The footnote clears the frame, as the reference prints it — flush against the
    // rule it reads as a row of the panel rather than a note about it. A blank line is
    // how every gap is spelled here, so all three backends space it identically.
    if (body.length > 0) nodes.push({ ...blankLine(), keepNext: true });
    nodes.push({
      kind: 'text',
      style,
      text: block.footnote!,
      keepNext: options.keepNext,
      teacherOnly: options.teacherOnly,
      indent: options.indent,
      // The reference sets its footnote in italic, and it is the panel's own voice
      // rather than the document's, so it carries the format the block was given.
      format: { italic: true, ...block.format },
      edit: { kind: 'sourceFootnote', blockId: block.id },
    });
  }

  // And air below the panel, so the part that follows does not sit on the frame. A
  // table takes its gap only *before* itself because a paragraph after one is rare;
  // a source is followed by the question's parts every time.
  pushGap(nodes);
}

export type BlockNodeOptions = { keepNext?: boolean; teacherOnly?: boolean };

/**
 * A table block's IR node, or undefined for a table with no cells at all. Shared by
 * the standalone case and the figure row, so the two cannot resolve widths or edges
 * differently.
 */
function tableNodeFor(block: TableBlock, options: BlockNodeOptions): TableNode | undefined {
  if (block.rows.every((row) => row.cells.length === 0)) return undefined;
  const columnCount = Math.max(
    1,
    ...block.rows.map((row) =>
      row.cells.reduce((sum, cell) => sum + (cell.covered ? 0 : cell.colSpan ?? 1), 0),
    ),
  );
  return {
    kind: 'table',
    columnCount,
    // Resolved once, here, so the preview's colgroup and the exporter's w:gridCol
    // divide the identical numbers — the paginator measures boxes Word must reproduce.
    columnWidths: resolveColumnWidths(block, columnCount),
    ...resolveTableBox(block),
    rowHeights: block.rows.map((row) => row.minHeight),
    borders: block.borders ?? 'all',
    blockId: block.id,
    caption: block.caption,
    captionPlacement: block.captionPlacement ?? 'below',
    keepNext: options.keepNext,
    teacherOnly: options.teacherOnly,
    captionEdit: { kind: 'blockCaption', blockId: block.id },
    // Clamped, so a heading count left over from deleted rows never names rows that
    // are not there.
    ...(Math.min(block.headerRows ?? 0, block.rows.length) > 0
      ? { headerRows: Math.min(block.headerRows ?? 0, block.rows.length) }
      : {}),
    rows: block.rows.map((row, rowIndex) =>
      row.cells.map((cell, cellIndex) => ({
        text: cell.text,
        colSpan: cell.colSpan ?? 1,
        rowSpan: cell.rowSpan ?? 1,
        align: cellAlignOf(cell),
        covered: Boolean(cell.covered),
        padding: resolveCellPadding(block, rowIndex, cellIndex),
        // Only the T-account rules by position; `all` and `box` are uniform and say
        // so on the table itself (§`TableCellEdges`).
        edges:
          block.borders === 'headerRule'
            ? resolveCellEdges(block, rowIndex, cellIndex, columnCount)
            : undefined,
        // Unstored unless ruled, so a table without one stays byte-identical.
        ...(cell.diagonal ? { diagonal: true } : {}),
        // Each unstored unless set, so an untouched table stays byte-identical.
        ...(cell.vAlign ? { vAlign: cell.vAlign } : {}),
        ...(cell.shading ? { shading: cell.shading } : {}),
        format: cell.format,
        image: cell.image,
        // A diagram's number over its picture sits at the picture's corner (k-0555); a
        // right-aligned label is the teacher's own choice and stays.
        ...(cell.image && cellAlignOf(cell) !== 'right' && isFigureNumberLabel(cell.text)
          ? { labelAtImage: true as const }
          : {}),
        edit: { kind: 'tableCell', blockId: block.id, cellId: cell.id },
      })),
    ),
  };
}

/** A diagram block's IR node — also a model answer's diagrams (§ `QuestionPart.answerBlocks`). */
export function diagramNodeFor(block: DiagramBlock, options: BlockNodeOptions): DiagramNode {
  return {
    kind: 'diagram',
    diagram: block.diagram,
    widthPx: block.widthPx,
    heightPx: block.heightPx,
    altText: block.altText,
    keepNext: options.keepNext,
    teacherOnly: options.teacherOnly,
    align: block.align ?? 'center',
    blockId: block.id,
  };
}

function imageNodeFor(block: ImageBlock, options: BlockNodeOptions): ImageNode {
  return {
    kind: 'image',
    src: block.src,
    widthPx: block.widthPx,
    heightPx: block.heightPx,
    altText: block.altText,
    caption: block.caption,
    captionPlacement: block.captionPlacement ?? 'below',
    align: block.align ?? 'center',
    keepNext: options.keepNext,
    teacherOnly: options.teacherOnly,
    captionEdit: { kind: 'blockCaption', blockId: block.id },
    blockId: block.id,
  };
}
