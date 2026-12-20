/**
 * Core document model.
 *
 * Rules the rest of the codebase depends on:
 *  - Every user-visible string is a `BiText` (en + zh), each side a run array.
 *  - Numbering and marks totals are NEVER stored; both are derived at render time.
 *  - `Question` is a discriminated union on `type`; new variants are added via the
 *    registry without touching numbering / persistence / export plumbing.
 */

import type { CoverPage } from './coverTypes';
import type { Diagram } from './diagram';
import type { MarkScheme } from './markSchemeTypes';

export type VertAlign = 'superscript' | 'subscript';

/**
 * One stretch of text that shares formatting — Word's run (`w:r`/`w:rPr`).
 * Every field is optional and means "inherit" (run ← element TextFormat ← named style).
 */
export interface InlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  vertAlign?: VertAlign;
  /** Point size, e.g. 14. Word stores half-points, so the exporter doubles it. */
  fontSize?: number;
  /** Six-digit hex, no leading "#", matching OOXML's `w:color`. */
  color?: string;
  /** Override the element's font pair for this run only. */
  fonts?: FontPair;
  /**
   * Part of a stacked fraction (k-0479, GitHub #8): the numerator's runs, then the
   * denominator's, the first of which starts with U+2044. Optional and tolerant, so no
   * schema bump: an older build prints "ΔQ⁄Q" inline. Rules: `model/fraction.ts`.
   */
  fraction?: 'num' | 'den';
}

/**
 * Run attributes without the text — what a toolbar applies to a selection.
 * In a patch, `null` clears back to inherited; `undefined` cannot (indistinguishable
 * from "not mentioned" once spread).
 */
export type RunFormat = Omit<InlineRun, 'text'>;

export type RunFormatPatch = {
  [K in keyof RunFormat]?: RunFormat[K] | null;
};

export type RichText = InlineRun[];

export interface BiText {
  en: RichText;
  zh: RichText;
}

/**
 * Where a cell's text sits across the cell, as the page, the `.docx` and the T⇤ T↔ T⇥ T≡
 * buttons read it. A cell *stores* only the first three in `align`; justify is its own flag
 * (`TableCell.justify`), so a build from before it (≤ 0.8.5) reads a justified cell as flush
 * left and never writes `justify` into a `w:jc` (`cellAlignOf`, `cellAlignPatch`).
 */
export type CellAlign = 'left' | 'center' | 'right' | 'justify';

/** The alignments a cell stores in `align`: every `CellAlign` an older build can print. */
export type StoredCellAlign = Exclude<CellAlign, 'justify'>;

/**
 * Where a cell's text sits vertically — `w:vAlign`. Centred is the unstored default (what
 * every table printed before this existed), so only the other two are written.
 */
export type CellVAlign = 'top' | 'bottom';

/**
 * The fills a cell may take, as `w:shd w:fill` hex. Greys only: a paper prints in black
 * and white, and a grey a photocopier keeps is the one shading a past paper ever shows.
 */
export type CellShade = 'F2F2F2' | 'D9D9D9' | 'BFBFBF';

/**
 * Where a whole table sits in the content column — `w:jc` on `w:tblPr`.
 * Distinct from `CellAlign`, which places text inside one cell.
 */
export type TableAlign = 'left' | 'center' | 'right';

export type TextAlign = 'left' | 'center' | 'right' | 'justify';

/**
 * Per-element formatting overrides. Named styles supply every default; this records
 * only the deltas, so an untouched document exports byte-identically. Every field is
 * optional and means "leave the style's value alone".
 */
export interface TextFormat {
  /** Point size, e.g. 18. Word stores half-points, so the exporter doubles it. */
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  align?: TextAlign;
  /** Six-digit hex, no leading "#", matching OOXML's `w:color`. */
  color?: string;
  /** Space above/below the paragraph, in points. */
  spaceBefore?: number;
  spaceAfter?: number;
  /** Override the worksheet font pair for this element only. */
  fonts?: FontPair;
  /**
   * Word's custom tab stops (`w:tabs`), left to right. A typed tab (`\t` in a run) goes
   * to the first stop past it, then to the 0.5 in default grid (`model/tabStops.ts`).
   * Nested and additive: an older build keeps the stops and prints every word, only
   * on the default grid, so this does not raise `writtenSchemaVersion`.
   */
  tabStops?: TabStop[];
}

export type TabStopAlign = 'left' | 'center' | 'right' | 'decimal';

/** What fills the gap before the stop: Word's `dot`, `hyphen` and `underscore` leaders. */
export type TabLeader = 'dot' | 'hyphen' | 'underscore';

export interface TabStop {
  /** Twips from the text column's left edge (the page margin, or a cell's text edge). */
  pos: number;
  align: TabStopAlign;
  leader?: TabLeader;
}

export interface ParagraphBlock {
  kind: 'paragraph';
  id: string;
  text: BiText;
  format?: TextFormat;
}

/**
 * Padding inside a cell's borders, per edge, in **twips** (what `w:tcMar` takes).
 * An absent edge inherits the next level up; 0 is a real value, distinct from absent.
 */
export interface CellPadding {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

export interface TableCell {
  id: string;
  text: BiText;
  /**
   * A picture printed inside the cell, under its text (an extract boxed with its
   * photograph in one frame). An image, not `ContentBlock[]`: a cell is one `w:p`,
   * and a picture is the one thing that joins those runs without making the cell
   * recursive for every backend.
   */
  image?: CellImage;
  colSpan?: number;
  rowSpan?: number;
  /** Absent reads as left. Never `justify`: that is `justify` below. */
  align?: StoredCellAlign;
  /**
   * The cell's text is justified (`w:jc both`); `align` is then absent. Its own flag, not an
   * `align` value, so 0.8.5 and older, which write `align` straight into `w:jc`, ignore it,
   * print the cell flush left and keep their `.docx` valid. `true` or absent.
   */
  justify?: true;
  /** Vertical placement of the text; undefined means centred, as before it existed. */
  vAlign?: CellVAlign;
  /**
   * A grey fill behind the cell (`w:shd`). Optional by design: an HKDSE table is uniform,
   * and this is for the worksheet that wants one row picked out, not a styling system.
   */
  shading?: CellShade;
  /** True when this cell is covered by a merge from above/left and must not render. */
  covered?: boolean;
  /**
   * Rule a diagonal across the cell — the syllabus's mark for "this figure does not
   * apply" (2025 Q11 Source A slashes the private-housing eligibility cell). The
   * papers' other spelling of the same idea is to omit the cell entirely, which
   * ragged rows already express; this is the bordered variant, and it is the one a
   * uniform grid cannot reach.
   *
   * The slash runs **bottom-left to top-right**, which is `w:tr2bl` in OOXML and
   * `to bottom right` in a CSS gradient — both the opposite of the obvious guess, the
   * same trap the cover's corner diagonal documents.
   */
  diagonal?: boolean;
  /** Padding for this cell alone — the innermost level. */
  padding?: CellPadding;
  /**
   * Formatting for the cell's text, layered over Body like any element. Per-cell
   * emphasis is the only mechanism an HKDSE table has (no header rows).
   */
  format?: TextFormat;
}

export interface TableRow {
  id: string;
  cells: TableCell[];
  /** Padding for every cell in this row, unless a cell overrides it. */
  cellPadding?: CellPadding;
  /**
   * A floor on the row's height, in twips — never a ceiling. Exports as
   * `w:trHeight hRule="atLeast"`, so a dragged height can never clip later typing.
   */
  minHeight?: number;
}

/**
 * Which side of its block a caption prints on. `below` is the default and stays
 * unstored. Per block, not per document — a table's heading sits above, a figure's
 * caption below, and one paper legitimately uses both.
 */
export type CaptionPlacement = 'above' | 'below';

/**
 * Which rules a table draws. Three named modes, deliberately not per-edge control
 * (removed once already for being wrong about real papers):
 *  - `all` — the ordinary ruled grid; unstored default.
 *  - `box` — one frame, nothing ruled inside (a boxed stimulus).
 *  - `headerRule` — the T-account: frame, one rule under the top row, one down the
 *    middle (a bank's balance sheet). Neither `all` nor `box` can reach it.
 *  - `none` — no rules at all: a grid that only places things, as a paper sets four
 *    numbered diagrams (1) to (4) two by two, each label above its picture (k-0444).
 *    Additive: a build before it draws such a table fully ruled, and keeps the value.
 * A mode earns its place by being a shape the syllabus draws the same way every year.
 */
export type TableBorders = 'all' | 'box' | 'headerRule' | 'none';

/**
 * A picture inside a table cell. Its own type rather than `ImageBlock`: no caption,
 * no placement, and no id anything else addresses.
 */
export interface CellImage {
  /** data: URL or app-managed asset id. Never a remote URL. */
  src: string;
  /**
   * Optional picture for Chinese output, as `ImageBlock.srcZh` (k-0444): printed in place
   * of `src` in Chinese only. Nested in a block, so no `KNOWN_KEYS` entry; additive.
   */
  srcZh?: string;
  widthPx: number;
  heightPx: number;
  altText: BiText;
}

export interface TableBlock {
  kind: 'table';
  id: string;
  rows: TableRow[];
  caption?: BiText;
  captionPlacement?: CaptionPlacement;
  /** Which rules the table draws. Undefined means `all`. */
  borders?: TableBorders;
  /** The table's own default padding, under every row, column and cell. */
  cellPadding?: CellPadding;
  /**
   * Padding by column index, between the row's and the cell's. Sparse by design; a
   * hole says nothing. Word has no column margin, so this flattens onto `w:tcMar`.
   */
  columnPadding?: (CellPadding | undefined)[];
  /**
   * Column widths as fractions of the *table's* width (undefined = equal), so
   * proportions survive paper/margin changes and stay independent of box resizes.
   */
  columnWidths?: number[];
  /** Fraction of the content width the table spans. Undefined means all (`w:tblW`). */
  width?: number;
  /**
   * The table's left edge, as a fraction of content width (`w:tblInd`). Only
   * meaningful while `align` is `left` — the two are alternative answers to the same
   * question (see `align`).
   */
  indent?: number;
  /**
   * How the table sits in the content column (`w:jc`). Undefined means `left`.
   * Genuinely not an indent: a centred table stays centred when margins change.
   * Mutually exclusive with `indent` by construction — choosing centre/right drops
   * `indent`; dragging the left edge returns `align` to `left`.
   */
  align?: TableAlign;
  /**
   * The first this-many rows are a heading that repeats at the top of every page the
   * table runs onto (`w:tblHeader`, Word's "Repeat as header row"). Undefined means none.
   * Repeating only — the rows print exactly as typed, with no styling of their own.
   */
  headerRows?: number;
}

export interface ImageBlock {
  kind: 'image';
  id: string;
  /** data: URL or app-managed asset id. Never a remote URL. */
  src: string;
  /**
   * Optional second picture for Chinese output: the same diagram with Chinese labels.
   * Printed in place of `src` when the output language is Chinese (never in English or
   * bilingual output); it takes the block's size and alt text. Absent = `src` serves both.
   * Nested in a block, so it needs no `KNOWN_KEYS` entry; no schema bump (additive).
   */
  srcZh?: string;
  widthPx: number;
  heightPx: number;
  /** Intrinsic size, used to keep the aspect ratio locked while resizing. */
  naturalWidthPx?: number;
  naturalHeightPx?: number;
  caption?: BiText;
  captionPlacement?: CaptionPlacement;
  /**
   * How the picture sits in the content column; undefined means `left`. Word models
   * this as `w:jc` on the paragraph holding the drawing, hence on the block. No
   * `indent` companion — "centre" is the whole answer for a picture.
   */
  align?: TableAlign;
  altText: BiText;
  /**
   * The words a PDF printed inside the picture's box (axis titles, curve names, ticks), as
   * the importer read them from the file (k-0670). Never printed: the picture already shows
   * them. ✦ Recreate as diagram checks its copy against them. Absent for a picture that was
   * not cut from a PDF's text layer. Nested in a block: no `KNOWN_KEYS` entry, no schema bump.
   */
  pictureWords?: string[];
  /**
   * The lines the PDF drew inside the picture's box (k-0670b): axes, curves, guides, as the
   * importer read them from the file, so ✦ Recreate as diagram can check its copy draws each
   * one. Empty: cut from a PDF's text layer but nothing drawn as lines (a picture inside the
   * PDF). Absent: not from a PDF's text layer (a scan, a pasted picture, an older import).
   * Never printed. Nested in a block: no `KNOWN_KEYS` entry, no schema bump.
   */
  pictureLines?: PictureLine[];
  /**
   * The whole page the picture was cut from (k-0670b), as a key into the page-picture store
   * (`src/components/diagramRecreate/pagePictures.ts`), never the picture itself: ✦ Recreate as diagram sends it as
   * context. Absent, or gone from the store, the picture is sent alone.
   */
  pagePicture?: string;
  /**
   * The figure's size on the PDF page, in points (k-0670c), so ✦ Recreate can tell a mark or a
   * banner from a figure before any AI call (the crop's pixels no longer say: small figures are
   * cropped finer). Never printed. Nested in a block: no `KNOWN_KEYS` entry, no schema bump.
   */
  pictureSizePt?: { w: number; h: number };
}

/**
 * One stroked line inside an imported picture (k-0670b): flat `x, y, x, y…` points, scaled so
 * the picture box's longer side runs 0–1000, y down from its top edge (as the picture).
 */
export interface PictureLine {
  d: number[];
  /** Drawn with a dash pattern: a guide. */
  dashed?: true;
}

/**
 * An economics diagram, stored as geometry rather than pixels. Exports as a single
 * image (one `w:drawing`, one `<img>`); the raster is derived at export, never saved,
 * which is what keeps the diagram re-labellable.
 */
export interface DiagramBlock {
  kind: 'diagram';
  id: string;
  diagram: Diagram;
  /** Printed size. Height follows from the diagram's own aspect ratio. */
  widthPx: number;
  heightPx: number;
  /**
   * Deliberately no `caption`, alone among captionable blocks: `Diagram.title` draws
   * the words inside the exported image, so nothing can come unstuck from the figure.
   */
  altText: BiText;
  /** How the picture sits in the content column. Undefined means `left`; see `ImageBlock`. */
  align?: TableAlign;
  /**
   * The picture this diagram was recreated from (k-0670, ✦ Recreate as diagram), kept whole
   * so the figure bar's "Restore picture" can put it back. Never printed. Nested in a block:
   * no `KNOWN_KEYS` entry, no schema bump; an older build keeps or drops it and the diagram
   * prints either way.
   */
  fromPicture?: ImageBlock;
}

/**
 * A figure with a companion table beside it — the reference pie chart's glossary
 * (`real_life_reference/Pie_chart.png`) sits bordered and vertically centred to the
 * right of the chart. Word cannot put a bordered table beside a picture with tab
 * stops (a tab cell holds no table), so this exports as a borderless two-cell layout
 * table with the real table nested inside one cell.
 *
 * Exactly one figure and one table, deliberately not `ContentBlock[][]` columns: the
 * bounded shape is what keeps every backend's recursion one level deep. The children
 * are whole blocks with their own ids, so every existing block edit — cell typing,
 * table structure, resize, the drawing canvas — reaches them by the same routes.
 */
export interface FigureRowBlock {
  kind: 'figureRow';
  id: string;
  figure: ImageBlock | DiagramBlock;
  table: TableBlock;
  /** Which side the table sits. Undefined means `right`, the reference's shape. */
  tableSide?: 'left' | 'right';
}

/**
 * A grid of small labelled figures in a stem, "(1) (2) (3) (4)", the reference's
 * "Which of the following diagrams…" (HKDSE 2023 Paper 1 Q36, k-0545). Each cell is its
 * own label above its own figure, an editable diagram (or a picture), so a teacher
 * re-draws one graph in the diagram editor like any other.
 *
 * A block, not table cells: a cell is one `w:p` and cannot hold a diagram
 * (§ `TableCell.image`). It prints as the MC options' figure grid does (`OptionRowNode`,
 * one borderless row of `columns` cells per row), so every backend reuses that frame.
 *
 * **Schema v4** (`migrations.ts` § V4_FIGURE_GRID_VERSION): a build before it has no such
 * kind, so a document holding one is written at 4 and opens read-only there.
 */
export interface FigureGridBlock {
  kind: 'figureGrid';
  id: string;
  /** Figures per row, 1–4. Undefined means 2, the reference's 2 × 2. */
  columns?: number;
  cells: FigureGridCell[];
  /**
   * Only for builds before v4, which draw a block kind they do not know as a picture: a small
   * notice to update (`figureGridFallback.ts`). Set when stored; this build never reads them.
   */
  src?: string;
  widthPx?: number;
  heightPx?: number;
  altText?: BiText;
}

export interface FigureGridCell {
  /** "(1)", printed above the figure. Authored, like a source's letter: the stem names it. */
  label: BiText;
  figure: DiagramBlock | ImageBlock;
}

/**
 * A labelled source panel — the data-response question's unit ("Source A: Basic
 * information about housing in Hong Kong", DSE 2025 Q11 / 2019 Q12).
 *
 * The papers build every source the same way: a label line, a body, and sometimes a
 * footnote. What no existing block can make is the *body*, because a real source is
 * regularly a **mix** — 2025 Source A frames a paragraph, a table and another
 * paragraph together, and a `box` table cannot hold it (a cell is one `w:p`, which is
 * why `TableCell.image` exists instead of nested blocks).
 *
 * A `ContentBlock` and not a layout element: a source belongs to *one* question and
 * must move, duplicate and delete with it. `stimulus` is the opposite case — content
 * two questions *share*, positioned by the flow, whose whole point is a derived
 * question range.
 *
 * **The label is authored, not derived from position.** Every derived number in this
 * app prints inside a slot the app controls, so re-deriving updates every occurrence.
 * A source letter is referenced from *free prose* in the parts below ("Refer to
 * Sources B and C."), which nothing can renumber — so deriving one end of a two-ended
 * reference would silently relabel the panel while the question kept naming the old
 * letter. The insert seeds the next free letter as a convenience and stores no index.
 */
export interface SourceBlock {
  kind: 'source';
  id: string;
  /** "Source A: Basic information about housing in Hong Kong" — the whole line. */
  label?: BiText;
  /**
   * Undefined means framed, which is the common case. `false` is the bare source
   * (2025 Source B) whose table draws its own only box — the label and footnote still
   * belong to it, which is why the wrapper is worth having with no frame at all.
   */
  framed?: boolean;
  /**
   * The body. May not contain another `source` — nor a `figureRow` or `figureGrid`, each itself a
   * layout table: nesting one inside a framed source would put three levels of `w:tbl`
   * in the file, past the one level `FigureRowBlock` proved safe.
   */
  blocks: ContentBlock[];
  /** The italic "* Waiting time refers to…" line, printed below and outside the frame. */
  footnote?: BiText;
  format?: TextFormat;
}

export type ContentBlock =
  | ParagraphBlock
  | TableBlock
  | ImageBlock
  | DiagramBlock
  | FigureRowBlock
  | FigureGridBlock
  | SourceBlock;

export interface QuestionBase {
  id: string;
  type: string;
  /** The stem: paragraphs, tables, images, in order. */
  blocks: ContentBlock[];
  /** Flat marks for question types that carry their own (e.g. MCQ). */
  marks?: number;
  /**
   * Blank lines above this question, overriding the paper's between-question gap for
   * this one boundary. Absent = the paper's number (§ `Worksheet.examGapLines`, then the
   * shape's default: the type's own measured number on a Paper 1, one line elsewhere).
   * Read on every paper shape, but only straight under a question of the same type
   * (§ `boundaryGapLines`): never on the first item, under a heading, note or page break,
   * or under an unlike neighbour.
   */
  gapBefore?: number;
  /**
   * Keep this question on one page: when it does not fit what is left of a page it moves
   * to the next one whole, instead of starting where it is and running over. Stored as
   * `true` or absent, never `false`. Only a question that is not already kept whole needs
   * it — an MC always is, and so is every question of a Paper 1 — so the editor offers it
   * on the rest (§ `render/pageFlow.ts`). One taller than a page is still split where the
   * page ends. Placement, not content: `contentKey` ignores it.
   */
  keepOnOnePage?: boolean;
  /**
   * Start this question on a new page. The page that holds the question above ends there,
   * and the heading, lead-in or source above it travels with it (with any rubric under the
   * heading), so a page never begins under a stranded heading. Stored as `true` or absent.
   * Nothing happens where a page already begins (the first question, or straight under a
   * page break). Placement, not content: `contentKey` ignores it, and a copy taken into
   * another document leaves it behind (`copyQuestion`).
   */
  startOnNewPage?: boolean;
  /**
   * Written by the Question studio and not yet read by a teacher (k-0499, decision 5): the
   * editor says so beside it (a chip on the page, a note in the Edit panel, a mark in the
   * outline) until the teacher presses Checked, which clears it. Stored as `true` or
   * absent, never `false`. Review state, not content: `contentKey` ignores it, so pressing
   * Checked never makes a new version; a copy keeps it (`copyQuestion`), so an unchecked
   * question stays marked wherever it travels. Screen only: no backend reads it, so the
   * printed page, `.docx`, PDF and clipboard are the same with or without it.
   */
  aiMade?: boolean;
  /** Machine identity across copies (`model/lineage.ts`); never printed. Absent = an original. */
  lineage?: QuestionLineage;
  /**
   * Topic codes (`model/topics.ts`, e.g. 'C', 'C.ped') plus free-text tags. Never printed;
   * codes are stored, names looked up. Absent = untagged. On a question whose type tags
   * per part (`model/tagSlots.ts`) this holds free and system tags once written by a
   * per-part build; older whole-question topics here are every untagged part's default.
   */
  tags?: string[];
  /**
   * ISO time `tags` was last written by a tag edit (the bank, the Topic row, topic sync),
   * set on removal too. One stamp for every tag list the question holds (its own, each
   * part's, each sub-part's). The copy stamped last gives every copy its topics
   * (`library/sharedTags.ts:sharedState`). Metadata, never content (`contentKey` ignores it).
   */
  tagsAt?: string;
}

export interface QuestionLineage {
  /** The first ancestor's id; a question copied from an original names that original. */
  rootId: string;
  /** The document the copy was taken from. */
  fromDocId?: string;
  /** ISO timestamp of the copy. */
  copiedAt?: string;
  /**
   * Set on a copy taken from the Past paper bank into a paper (k-0559): its source tag and
   * the `contentKey` it had as it went in. While the copy still says exactly that, it is the
   * past paper's question, not the teacher's, and the 題庫 leaves it out
   * (`library/pastPaperCopies.ts`); once edited it is the teacher's own, adapted from `tag`.
   * Travels with every copy (`copyQuestion` keeps unknown lineage fields). Absent on
   * everything else, and on copies made before k-0559.
   */
  pastPaper?: PastPaperOrigin;
}

/** Where a past-paper copy came from, and what it said then (`QuestionLineage.pastPaper`). */
export interface PastPaperOrigin {
  /** The bank's source tag, `DSE2024/P1/Q38`. */
  tag: string;
  /** `contentKey` of the question as it was copied in. */
  key: string;
}

export interface McqOption {
  id: string;
  text: BiText;
  /**
   * Content printed under the option's own line — for questions whose options are
   * figures. A blocks-bearing option is always forced `stacked`
   * (`resolveOptionLayout`): a tab-stop row cannot hold a picture per cell and would
   * drop the figures silently.
   */
  blocks?: ContentBlock[];
  /** Stays at its own letter in every paper version (§ `Worksheet.versions`). */
  pinned?: boolean;
  /**
   * Teacher-only: why this option is the key, or why it is wrong. On the option, not the
   * question, so it follows its option through a version's shuffle. Absent = none.
   */
  rationale?: BiText;
}

/**
 * How the four options are arranged. `undefined` means stacked, the layout every document
 * was authored against; nothing decides it from the option text at render time. Real papers
 * mix short inline runs and stacked sentences, so the MC panel's Fit to content button and
 * Setup's Fit each question write the layout that suits the text
 * (`registry/mcq.ts:suggestOptionLayout`).
 */
export type McqOptionLayout = 'stacked' | 'inline' | 'columns2';

export interface McqQuestion extends QuestionBase {
  type: 'mcq';
  /** Optional HKDSE combination-MCQ statements, rendered as (1)(2)(3)(4). */
  statements?: BiText[];
  options: McqOption[];
  answerIndex: number;
  explanation?: BiText;
  /**
   * Omitted means stacked. Set per question in its panel, or for every MC question at once in
   * Setup (`registry/mcqLayouts.ts`, which stores stacked as absence).
   */
  optionLayout?: McqOptionLayout;
  /**
   * Alignment of every option line, set from the format bar on any option. On the
   * question so a version's shuffle cannot split it. Applies only when the options
   * stack: a tab-stop row ignores it (and keeps it). Absent = the style's own.
   */
  optionAlign?: TextAlign;
  /**
   * The same for the (1)(2)(3) statements: one alignment for all of them, set from the
   * format bar on any statement. Absent = the style's own (or the document's Justify text).
   */
  statementAlign?: TextAlign;
  /** Teacher-only source / adaptation note, e.g. "Modelled on DSE 2023 Q1". Absent = none. */
  provenance?: BiText;
}

export interface QuestionSubPart {
  id: string;
  blocks: ContentBlock[];
  /**
   * Omitted when this sub-part is not separately marked — real papers give one marks
   * label to a *group* of sub-parts. Absent prints nothing; `0` prints "(0 marks)".
   * When no sub-part carries marks the total comes from the part's own `marks`.
   */
  marks?: number;
  answer?: BiText;
  /** HKEAA marking points, levels and EC (`model/markSchemeTypes.ts`); teacher-only. */
  scheme?: MarkScheme;
  /**
   * Dotted writing lines printed after this sub-part (the QAB's answer space) — on
   * the sub-part because that is where the booklet puts the room, and a flow element
   * cannot sit inside a question. Absent prints nothing.
   */
  answerSpace?: number;
  /** Blank axes printed before this sub-part's dotted lines (§ `AnswerGraph`). */
  answerGraph?: AnswerGraph;
  /**
   * The model answer to a "draw a diagram" leaf: a teacher-only figure, printed after
   * the answer text and before the marking scheme, and in the answer key. Read through
   * `answerBlocksOf` (`model/answerBlocks.ts`): it is the answer's first block.
   */
  answerDiagram?: DiagramBlock;
  /** The rest of the answer (§ `QuestionPart.answerBlocks`). */
  answerBlocks?: ContentBlock[];
  /**
   * Its own topic codes and 題型 (`model/tagSlots.ts`); absent = the same as its part's.
   * Replaces the part's list, never adds to it. Never printed, never content.
   */
  tags?: string[];
  /** As `QuestionPart.rootId`. */
  rootId?: string;
}

/**
 * A blank pair of axes for the student to draw on — the answer room of a "draw a
 * diagram to illustrate…" part. Printed after its owner's text and before its dotted
 * lines. Blank axes, an optional grid and labels only: a pre-drawn curve is a diagram.
 */
export interface AnswerGraph {
  /** Height in 12pt body lines, so the box keeps the page's fixed line rhythm. */
  lines: number;
  /** Absent = the full text column. */
  width?: 'half';
  /** Light grey squares over the plot. Absent = plain axes. */
  grid?: boolean;
  /** Printed above the y-axis ("Price" / "價格"). Absent or empty prints nothing. */
  yTitle?: BiText;
  /** Printed past the x-axis arrow ("Quantity" / "數量"). */
  xTitle?: BiText;
  /** The "0" at the origin. Absent prints nothing, as on `Diagram`. */
  showOrigin?: boolean;
}

export interface QuestionPart {
  id: string;
  /**
   * Unnumbered blocks printed *above* this part's number, at the stem's text column —
   * the mid-question interlude that revises the scenario for the parts below. It
   * belongs to the part below it (deleting/moving that part carries its lead-in).
   * A full `ContentBlock[]`: interludes are regularly tables or figures.
   */
  blocksBefore?: ContentBlock[];
  blocks: ContentBlock[];
  /**
   * The part's own marks. Normally omitted with sub-parts (the total derives from
   * them) — still read when the sub-parts share a single label and carry none.
   */
  marks?: number;
  subParts?: QuestionSubPart[];
  answer?: BiText;
  /** HKEAA marking points, levels and EC; with sub-parts it prints after the group. */
  scheme?: MarkScheme;
  /**
   * Dotted writing lines after this part. On a part with sub-parts it prints after
   * the whole group.
   */
  answerSpace?: number;
  /** Blank axes printed before the part's dotted lines (§ `AnswerGraph`). */
  answerGraph?: AnswerGraph;
  /**
   * The model answer to a "draw a diagram" part: a teacher-only figure, printed after
   * the answer text and before the marking scheme (with sub-parts, after the group).
   * Read through `answerBlocksOf`: it is the answer's first block.
   */
  answerDiagram?: DiagramBlock;
  /**
   * The rest of the model answer after its text (u-0c5q): paragraphs, tables, pictures,
   * diagrams, in any order, teacher-only like `answer`, printed between the answer text
   * and the marking scheme. `answer` stays the answer's opening text, so the AI writer,
   * the answer-sheet import and every older build keep reading it. Never stored empty, and
   * never as a lone diagram (that is `answerDiagram`, which every build since 0.4.0
   * reads): `withAnswerBlocks` keeps the oldest shape. A document holding one is written
   * at schema v4 (`model/migrations.ts`). Read through `answerBlocksOf`.
   */
  answerBlocks?: ContentBlock[];
  /**
   * Topic codes and 題型 this part tests (`model/tagSlots.ts`). Never printed, never
   * content (`contentKey` ignores it). Absent = none of its own: the part takes the
   * question's older whole-question topics, if any. Free tags never live here; they stay
   * on the question.
   */
  tags?: string[];
  /**
   * This part's id in the question's first ancestor (`copyQuestion` stamps it). Absent =
   * the part is its own root (`id`). How copies agree on "part (b)" whatever was
   * reordered. Never printed; `contentKey` ignores it.
   */
  rootId?: string;
}

export interface StructuredQuestion extends QuestionBase {
  type: 'structured';
  parts: QuestionPart[];
  /**
   * Dotted writing room under the stem, for a whole-question essay with no parts.
   * Only rendered when the question has **no parts**.
   */
  answerSpace?: number;
  /** Blank axes under the stem; like `answerSpace`, only when there are no parts. */
  answerGraph?: AnswerGraph;
  /** The model answer diagram (§ `QuestionPart.answerDiagram`); only when there are no parts. */
  answerDiagram?: DiagramBlock;
  /** The rest of the essay's answer (§ `QuestionPart.answerBlocks`); only when there are no parts. */
  answerBlocks?: ContentBlock[];
  /** The essay's model answer, teacher-only, as `QuestionPart.answer`; only when there are no parts. */
  answer?: BiText;
  /** The essay's HKEAA marking scheme, as `QuestionPart.scheme`; only when there are no parts. */
  scheme?: MarkScheme;
  /**
   * Print the trailing "(Total: N marks)" line. Off by default (per-part marking is
   * the norm); stored as opt-in so the absent field means the default. The total
   * itself is still derived, never stored.
   */
  showTotalMarks?: boolean;
}

export type Question = McqQuestion | StructuredQuestion;

/**
 * A design element that is not a question. Deliberately outside the `Question` union:
 * these take no number and no marks, so registering them would force numbering and
 * marks totalling to learn about types that have neither.
 */
export type LayoutElement =
  /** A free-standing heading, independent of the section heading. */
  | { kind: 'heading'; id: string; text: BiText; format?: TextFormat }
  /** A note, rubric line, or any prose that is not part of a question. */
  | { kind: 'text'; id: string; text: BiText; format?: TextFormat }
  /** Vertical whitespace, e.g. an answer area. Height in points. */
  | { kind: 'spacer'; id: string; heightPt: number }
  /** A horizontal rule. */
  | { kind: 'divider'; id: string }
  /** Forces the following content onto a new page. */
  | { kind: 'pageBreak'; id: string }
  /** Ruled writing lines for a handwritten answer. */
  | { kind: 'answerLines'; id: string; lines: number }
  /**
   * Dotted writing lines, the QAB's answer space. A different primitive from
   * `answerLines`, not a variant: different mechanism, pitch and Word style, and a
   * variant flag would change what existing documents mean.
   */
  | {
      kind: 'answerSpace';
      id: string;
      /**
       * The printed line count. For a `fill` element this is the **resolved** value
       * the paginator last wrote, kept in the model so every backend reads the same
       * number the preview showed.
       */
      lines: number;
      /**
       * Fill the rest of the sheet: `lines` becomes the paginator's output, not the
       * author's input. A fill element always ends its sheet, which is what makes
       * resolution a single pass.
       */
      fill?: boolean;
    }
  /**
   * A part header: "Part A: Multiple-choice questions (19 marks)". The marks total is
   * derived from the enclosing section's questions.
   */
  | { kind: 'partHeader'; id: string; text: BiText; showMarks?: boolean; format?: TextFormat }
  /**
   * The MCQ paper's lead-in ("There are 45 questions in this paper. …"). The count is
   * derived from the document; the wording is authored `prefix`/`suffix` around it,
   * the same decomposition a `BandField` uses.
   */
  | {
      kind: 'questionCount';
      id: string;
      /** Wording before the number. Absent falls back to the reference's own phrasing. */
      prefix?: BiText;
      /** Wording after the number, carrying the rest of the sentence. */
      suffix?: BiText;
      format?: TextFormat;
    }
  /**
   * A section heading, and the point at which question numbering may restart.
   * A section is a **marker in the flow, not a container** — the questions live in
   * the one document-wide flow, which is what lets a section begin mid-sheet.
   */
  | {
      kind: 'section';
      id: string;
      text: BiText;
      restartNumbering?: boolean;
      /** Append the derived "(44 marks)" suffix, as `partHeader` does. Opt-in. */
      showMarks?: boolean;
      /**
       * "Answer any ONE question": candidates answer this many of the section's questions,
       * so its totals count the best this many (`model/marks.ts:answerCountOf`). Absent = all.
       */
      answerCount?: number;
      /** The marks this section should carry, for the paper check. Absent = no target. */
      targetMarks?: number;
      format?: TextFormat;
    }
  /**
   * A shared stimulus: content two or more consecutive questions refer to ("Study the
   * following diagram and answer Questions 8 and 9."). The lead-in is authored
   * `prefix`/`suffix` around a **derived** question range — the numbers come from the
   * questions that follow, so reordering or inserting questions renumbers the sentence.
   * The stimulus itself is a full `ContentBlock[]`: real ones are regularly a figure
   * plus a glossary table.
   */
  | {
      kind: 'stimulus';
      id: string;
      /** Wording before the range. Absent falls back to the default phrasing. */
      prefix?: BiText;
      /** Wording after the range, carrying the rest of the sentence. */
      suffix?: BiText;
      /** How many following questions share the stimulus. Absent means 2. */
      span?: number;
      blocks: ContentBlock[];
      format?: TextFormat;
    }
  /**
   * A borderless label/value list: "First preference:  Watching a movie".
   * Exports as tab stops, not a table.
   */
  | {
      kind: 'labelList';
      id: string;
      rows: Array<{ id: string; label: BiText; value: BiText }>;
      /** Where the value column starts, as a fraction of the row width. */
      valueAt?: number;
      indent?: number;
      /**
       * Hang the value column so a wrapped value stays in its own column (numbered
       * instructions). When set it supersedes `valueAt`.
       */
      hanging?: number;
      format?: TextFormat;
    };

/**
 * One component inside a band zone. Kinds that print a number derive it at render
 * time — which is why they are their own kind rather than text a teacher retypes.
 */
export type BandField =
  /** Authored text: a title, a subtitle, "Time allowed: 60 minutes". */
  | { kind: 'text'; id: string; text: BiText; format?: TextFormat }
  /** "Full marks: 45 marks", with the total derived from the whole worksheet. */
  | {
      kind: 'totalMarks';
      id: string;
      /**
       * @deprecated Superseded by `prefix`. Read only by `migrateFieldWording`
       * (v5→v6); nothing else may consult it.
       */
      label?: BiText;
      prefix?: BiText;
      suffix?: BiText;
      format?: TextFormat;
    }
  /** A ruled fill-in field: "Name: ______". */
  | {
      kind: 'fillIn';
      id: string;
      /** @deprecated Superseded by `prefix`; see the note on `totalMarks.label`. */
      label?: BiText;
      prefix?: BiText;
      suffix?: BiText;
      widthCh?: number;
      format?: TextFormat;
    }
  /**
   * A live page number, printed to a pattern. One field, not a three-part assembly —
   * the numbers stay Word `PAGE`/`NUMPAGES` fields whichever pattern is chosen.
   */
  | {
      kind: 'pageNumber';
      id: string;
      /** `plain` → "5", `pDot` → "P.5", `longForm` → "Page 5 of 12". */
      pattern?: 'plain' | 'pDot' | 'longForm';
      prefix?: BiText;
      suffix?: BiText;
      format?: TextFormat;
    };

/**
 * Which authored side of a band field a target names. Every band field is
 * *authored text · derived value · authored text*; `longForm` page numbers interleave
 * two values, which is why segments are a list.
 */
export type BandFieldSide = 'prefix' | 'suffix';

/** Left / centre / right zones of one band. */
export interface BandZones {
  left: BandField[];
  center: BandField[];
  right: BandField[];
}

/**
 * A horizontal band of three drop zones — the constrained alternative to free
 * positioning. Every arrangement maps onto one Word paragraph with tab stops.
 */
export interface Band {
  id: string;
  zones: BandZones;
  /** Hairline rule under the band. */
  rule?: boolean;
}

/**
 * One entry in the document's flow: either a question or a layout element.
 * `questions` stays the numbering-relevant list; `flow` interleaves layout elements.
 */
export type FlowItem =
  | { type: 'question'; id: string }
  | { type: 'layout'; id: string };

/**
 * A section as authored before v5, when it was a container. Kept only so `migrate`
 * can read documents written by older builds; nothing produces these any more.
 */
export interface LegacySection {
  id: string;
  heading?: BiText;
  headingFormat?: TextFormat;
  restartNumbering?: boolean;
  questions: Question[];
  layout?: LayoutElement[];
  flow?: FlowItem[];
}

export interface FontPair {
  latin: string;
  eastAsia: string;
}

export type PaperSize = 'A4' | 'A3' | 'Letter' | 'Legal';
export type Orientation = 'portrait' | 'landscape';

/** Page margins in twips (1/1440 inch), matching Word's `w:pgMar`. */
export interface PageMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PageSetup {
  paper: PaperSize;
  orientation: Orientation;
  margins: PageMargins;
}

/**
 * Header/footer content as authored before v6. Kept only so `migrate` can read
 * documents written by older builds; a header is `Band[]` now.
 */
export type HeaderFooterPart =
  | { kind: 'text'; id: string; text: BiText }
  | { kind: 'pageNumber'; id: string }
  | { kind: 'pageCount'; id: string };

/** Left / centre / right, as authored before v6. See `HeaderFooterPart`. */
export interface HeaderFooterSlots {
  left: HeaderFooterPart[];
  center: HeaderFooterPart[];
  right: HeaderFooterPart[];
}

/**
 * A page header or footer: a list of printed rows — deliberately the **same** `Band`
 * the masthead uses (real papers stack rows), so there is one editing surface, one
 * drag interaction and one exporter path.
 */
export interface HeaderFooter {
  enabled: boolean;
  /** One `Band` per printed row. */
  bands: Band[];
  /** Hairline rule under a header / above a footer. */
  rule?: boolean;
  /** When false, the first page omits it (title pages usually should). */
  showOnFirstPage?: boolean;
  /**
   * Rows printed on page 1 *instead of* `bands` (Word: `w:titlePg` + a
   * `w:type="first"` part). Three states:
   *   - absent, `showOnFirstPage !== false` → page 1 shows `bands`;
   *   - `showOnFirstPage: false`            → page 1 shows nothing;
   *   - `firstPage` present                 → page 1 shows these rows.
   */
  firstPage?: {
    bands: Band[];
    /** Rule on the page-1 variant. Falls back to the main `rule` when absent. */
    rule?: boolean;
  };
}

/**
 * Per-page furniture: the QAB's page frame and rotated margin notes. Geometry lives
 * in `model/pageFurniture.ts`; the type sits here because `Worksheet` carries it.
 */
export interface PageFurniture {
  /** Draw the page frame rectangle on every sheet. */
  frame?: boolean;
  /** Rotated note down both vertical margins. Absent draws no notes. */
  marginNote?: BiText;
}

/**
 * A paper's membership of a set (`Worksheet.paperSet`, k-0299). Every member holds its own
 * copy; the newest member's name wins on display (`model/paperSet.ts`). Keys a later build
 * adds here are kept by every writer (`{ ...set, name }`), as `__unknown` keeps top-level ones.
 */
export interface PaperSet {
  /** Shared by every paper in the set. */
  id: string;
  /** "S6 Mock 2026-27": what the dashboard frame and the editor strip call the set. */
  name: string;
}

/**
 * A faint picture behind the paper's pages: a school logo, or a line of text drawn as a
 * picture (k-0242). Rules and geometry in `model/watermark.ts`.
 *
 * The paper keeps its **own copy** of the picture, not a pointer into the app's library
 * (`settings/watermarks.ts`): the file prints the same on another computer, after a sync,
 * and after the library entry is renamed or deleted. `libraryId` only says which entry it
 * came from, so the menu can tick it.
 */
export interface Watermark {
  /** The paper's own switch: every page carries it unless the page says otherwise. */
  on: boolean;
  /** The picture, a PNG or JPEG `data:` URL (a text watermark is rasterised to PNG). */
  src: string;
  /** The picture's pixel size, for its shape. */
  widthPx: number;
  heightPx: number;
  /** What the teacher called it in the library ("St Mary's logo"). Never printed. */
  name?: string;
  /** The library entry this copy came from. */
  libraryId?: string;
  /** 0.05–1; absent = `WATERMARK_DEFAULT_OPACITY`. */
  opacity?: number;
  /**
   * `'margins'` (k-0557): placed by the margin-box rule. An absent `size` fills the margin
   * box (shape kept), an absent centre is the margin box's centre, and it is never taller
   * than the box. Absent (placed before k-0557): an absent `size` is
   * `WATERMARK_DEFAULT_SIZE`, an absent centre the page's, and never taller than 80% of
   * the text height. Kept when the teacher resizes or moves it.
   */
  fit?: 'margins';
  /**
   * Width as a share of the text column, 0.2–1.4; absent: see `fit`. Set by Setup's Size
   * slider or by dragging a corner on the page.
   */
  size?: number;
  /**
   * Where the teacher dragged it: its centre as a share of the page's width and height
   * (0–1), so it stays put across a paper size or orientation change. Absent: see `fit`;
   * `watermarkBox` keeps the whole picture on the page.
   */
  centerX?: number;
  centerY?: number;
  /**
   * A page's own choice, overriding `on`, keyed by a flow id on that page (or
   * `WATERMARK_FIRST_PAGE` for a first page with no flow item). Pages are derived, so the
   * choice rides on the content and follows it to whatever sheet it lands on
   * (§ `sheetWatermarks`).
   */
  pages?: Record<string, boolean>;
  /** The cover sheet's own choice; absent follows `on`. */
  cover?: boolean;
}

/** How a question's source prints (`Worksheet.questionSourceFormat`); `full` is never stored. */
export type QuestionSourceFormat = 'full' | 'short' | 'shortRoman';

export interface Worksheet {
  schemaVersion: number;
  id: string;
  /**
   * What to **call** this document — the file list, the toolbar and the `.docx`
   * filename. Never printed.
   *
   * Separate from `title` because the two answer different questions and only look like
   * one field on a plain worksheet. `title` is the heading that prints on page 1;
   * this is what the file is called for filing. Naming a document "DSE Mock 2026 (final
   * version)" is a filing decision, and stamping it across the top of the paper is not
   * what anyone asking for it wants — but it *was* what happened while renaming wrote
   * `title`.
   *
   * Optional, and absent means the old behaviour exactly: `worksheetTitle()` falls back
   * to `title`, so every document saved before this field existed keeps naming itself
   * the way it always did. Only renaming writes it.
   */
  name?: string;
  /** The heading printed at the top of page 1. A title block supersedes it. */
  title: BiText;
  titleFormat?: TextFormat;
  instructions?: BiText;
  instructionsFormat?: TextFormat;
  /**
   * Every question in the document, in printed order — the authority on question
   * order and the list numbering walks.
   */
  questions: Question[];
  /** Non-question design elements, addressed by id from `flow`. */
  layout: LayoutElement[];
  /**
   * Display order of everything, questions and layout interleaved. Ids missing from
   * the flow are appended, so adding a question never depends on the flow.
   */
  flow: FlowItem[];
  fonts: FontPair;
  /**
   * The document's body text size, in points; absent means 11 (Document setup offers
   * 10, 11 or 12, storing 11 as absence: `withBodyTextSize`). A *document*
   * property, not a style override — the QAB's whole body is 10pt, and per-element
   * seeding would revert on the first typed question. The fixed 12pt line is
   * untouched.
   */
  baseFontSize?: number;
  /**
   * The size, in points, a *section* heading ("Section A: Multiple Choice") prints at
   * when the section sets none of its own (u-wlo0). Absent means the Section Heading
   * style's 14pt, so every document saved before this field keeps its headings; a
   * worksheet made from New worksheet carries 12. A document property rather than a
   * format on each section, so a default section still stores no direct formatting.
   */
  sectionHeadingSize?: number;
  /**
   * Print the body text justified (Document setup): stems, paragraphs, statements, part
   * text and stacked options. An element's own `align` (or `optionAlign`) wins. Absent =
   * off, stored only as `true` (`withJustifyText`). Applied at render (`withJustifiedBody`).
   */
  justifyText?: boolean;
  /**
   * The colour answers print in (u-7vm4): model answers and marking schemes on the teacher
   * copy, the Marking scheme view and the `.docx` (its `Marking Scheme` style). Six hex
   * digits, no `#`. Absent = `DEFAULT_ANSWER_COLOUR`; stored only when it differs
   * (`withAnswerColour`). Read through `answerColourOf` (`model/answerColour.ts`), which
   * reads anything unreadable as the default.
   */
  answerColor?: string;
  /**
   * Line spacing (Document setup, k-0468): every line of the questions and the elements
   * between them is this many times its single 12pt line, as Word's "Multiple" (1.15, 1.5,
   * 2). Tables, dotted answer lines, blank axes, the gaps between questions, the cover,
   * masthead, title and header/footer keep their own heights. Absent = single, stored only
   * above 1 (`withLineSpacing`); read through `lineSpacingOf`, which prints a value outside
   * (1, 3] single. Applied at render (`withSpacedLines`).
   */
  lineSpacing?: number;
  /**
   * Start every question on a new page (Document setup → Page), for the papers whose questions
   * each want a page of their own (a long-question paper). Stored as `true` or absent, never
   * `false`; off by default, so a saved paper does not move. It asks of each question what its
   * own "Start on a new page" does (§ `render/pageFlow.ts`: the heading, lead-in or source above
   * travels with it; the first question and one under a Page break element open nothing), and a
   * question's own boxes still work beside it. Ignored on a Paper 1, where forty-five MC
   * questions on forty-five pages is never what the switch means.
   */
  startEveryQuestionOnNewPage?: boolean;
  /**
   * Print each question's source (its `provenance`, "HKDSE 2019 Paper 1 Q12") on the paper,
   * in brackets at the right of its numbered first line, where a structured question's marks
   * go (`render/questionSource.ts`). Stored as `true` or absent; off by default, so a saved
   * paper prints as before. Set by the past paper bank's "Show source" when questions go in,
   * and by Setup → Page. The answer key is untouched (its own `showSources`).
   */
  showQuestionSources?: boolean;
  /**
   * How `showQuestionSources` writes each source (user u-z6ft): absent is the full form,
   * "(HKDSE 2019 Paper 1 Q12)"; `short` is "(DSE2019/P1/Q12)" and `shortRoman`
   * "(DSE2019/I/Q12)", the same on every language (`render/questionSource.ts`). Stored only
   * when not full, so a saved paper prints as before.
   */
  questionSourceFormat?: QuestionSourceFormat;
  /**
   * Blank lines between two MC questions (Setup → Between MC questions), on every paper
   * shape, overriding the shape's default: the question type's own `examGapLines` on a
   * Paper 1 (the MCQ paper's measured 3), one line elsewhere. Absent means that default;
   * floored at 1. Read only straight under a question of the same type
   * (§ `boundaryGapLines`), and only for a type that is not a long question
   * (§ `paperGapLines`): long questions read `longGapLines`.
   *
   * Before k-0835 this one number spaced long questions too. A file from such a build that
   * holds it and no `longGapLines` keeps that spacing: loading copies it across
   * (`migrate`), and saving writes the pair so it reloads the same (`serializeWorksheet`).
   */
  examGapLines?: number;
  /**
   * Blank lines between two long (structured) questions in a row (Setup → Between long
   * questions, k-0835, u-sgko). Absent means one line on every paper shape, so the next
   * question starts a line under the answer lines of the one before; floored at 1. Read
   * only straight under a question of the same type (§ `boundaryGapLines`).
   */
  longGapLines?: number;
  /** The masthead: bands printed above the instructions. Absent renders `title`. */
  bands?: Band[];
  /**
   * A mock-exam cover page, printed before everything else. Its own field because a
   * cover is a two-column page of regions no stack of rows can express.
   */
  cover?: CoverPage;
  /**
   * The QAB's per-page furniture: frame and margin notes via one running header.
   * Absent draws nothing.
   */
  pageFurniture?: PageFurniture;
  /** A watermark behind the pages (k-0242). Absent draws nothing. */
  watermark?: Watermark;
  /** Paper, orientation and margins. Optional for documents saved before v3. */
  pageSetup?: PageSetup;
  header?: HeaderFooter;
  footer?: HeaderFooter;
  /**
   * Shuffled paper versions A, B, C… (`model/versions.ts`). Only the count and seed are
   * stored; every option order is derived from them. Absent or `count` 1 = off.
   */
  versions?: PaperVersions;
  /**
   * The teacher's blueprint for the paper (`model/paperSummary.ts`): what the summary bar
   * and the paper check measure the derived totals against. Absent = no target.
   */
  target?: PaperTarget;
  /** A question bank (`src/library/`) rather than a paper. Absent = a paper. */
  kind?: 'bank';
  /**
   * The classes that sat this paper ("5A", "5B"), for the question bank's "used with".
   * Absent = a draft, which never counts as a use (`model/classes.ts`). Never printed.
   */
  classes?: string[];
  /** When the paper was sat or set, `YYYY-MM-DD`. Absent = `createdAt` stands in. */
  satOn?: string;
  /** Keep this document's questions out of the question bank. Absent = indexed. */
  bankHidden?: boolean;
  /**
   * The set this exam paper sits in (k-0299): the papers of one mock, test or quiz, e.g.
   * Paper 1 and Paper 2. No set file exists: a set is the papers carrying the same `id`, so
   * the link travels with the paper (sync, `.json`, backups, older builds keep it). Absent =
   * in no set. Read it through `paperSetOf` (`model/paperSet.ts`); never printed.
   */
  paperSet?: PaperSet;
  /**
   * The syllabus topics this paper is meant to cover (k-0689): topic codes, `C` = the whole
   * topic, `C.ped` = one sub-topic. Absent = all topics. The checks and the coverage report
   * measure the paper against it; never printed. Read it through `topicScopeOf`
   * (`model/topicScope.ts`), which drops anything malformed.
   */
  topicScope?: string[];
  /**
   * How the answer key (the Marking scheme view, `render/answerKey.ts`) is laid out:
   * a preset plus the teacher's changes to it (`model/answerKeyLayout.ts`). Presentation
   * of the key only; the paper never reads it. Absent = the Classic key, unchanged.
   */
  answerKeyLayout?: AnswerKeyLayout;
  /**
   * How the candidates did, entered after the exam (k-0471): each MC question's % correct
   * and comments on the MC and structured questions, printed in the answer key only
   * (`model/examResults.ts`). Absent = nothing entered; the key prints as before.
   */
  examResults?: ExamResults;
  /**
   * Saved syllabus coverage checks (k-0489 v2): this paper's latest check, the one record
   * (`MAX_COVERAGE_REPORTS`) this build can read, a new check replacing it: what each check read and what the AI said,
   * so a report reopens exactly as it was run. Never printed. Typed loosely on purpose:
   * read only through `savedCoverageReports` (`model/coverageReports.ts`), which skips a
   * newer build's records and keeps them untouched. Absent = never checked.
   */
  coverageReports?: unknown[];
  /**
   * A random id (UUID v4) written into every exported file's hidden metadata, so a teacher
   * can later tell a `.docx` or PDF came from this document (k-0558, `model/origin.ts`).
   * Minted once, at the document's first save from the editor or first export, and kept by
   * every save after; a duplicate gets its own. Anonymous: random, nothing about the teacher or
   * the machine. Never printed. Absent = never opened or exported since k-0558.
   */
  originId?: string;
  createdAt: string;
  updatedAt: string;
  /**
   * Fields written by a NEWER app version. Preserved verbatim through load/save so
   * round-tripping never drops data.
   */
  __unknown?: Record<string, unknown>;
}

export type LanguageMode = 'en' | 'zh' | 'bilingual';
export type VersionMode = 'student' | 'teacher';

export interface OutputMode {
  language: LanguageMode;
  version: VersionMode;
  /** Export-time only, never stored: leave the cover page out. Absent = print it. */
  omitCover?: boolean;
  /**
   * Export-time only, never stored: leave out the writing room — dotted answer space
   * (fill elements included) and ruled answer lines. Absent = print it.
   */
  omitAnswerSpace?: boolean;
  /** The paper version letter ("A", "B"…) when `Worksheet.versions` is on; absent = A. */
  variant?: string;
  /**
   * Page-only, never stored or exported: the page being typed on, which also draws the
   * lines that exist only to be typed in (`TextNode.editOnly`, an empty mark point).
   */
  editing?: boolean;
}

/** `count` 1–4 (`MAX_VERSIONS`); `seed` picks every version's option order. */
export interface PaperVersions {
  count: number;
  seed: number;
}

/** A whole-key style: its section layouts and switches (`model/answerKeyLayout.ts`). */
export type AnswerKeyPreset = 'classic' | 'hkeaa' | 'suggested' | 'detailed';
/**
 * The MC answers: a grid of "number. letter" cells, the HKEAA two-pair table, a list, or a
 * table with each question's explanation and why the other options are wrong.
 */
export type McKeyLayout = 'grid' | 'hkeaaTable' | 'list' | 'rationaleTable';
/**
 * The long questions: marks at the line end, a right-hand Marks column (HKEAA), a
 * Question | Answer | Marks | Guidance table, or answers with no marking notation (the
 * Suggested answers preset fixes it; the panel never offers it).
 */
export type LqKeyLayout = 'compact' | 'marksColumn' | 'table' | 'answers';

/**
 * The answer key's layout, stored as **deltas**: `preset` (absent = Classic) and only
 * the settings the teacher changed from that preset. A value equal to the preset's is
 * not stored, so an untouched document has no field at all and exports byte-identically.
 * Read through `resolveAnswerKeyLayout`, which ignores anything it does not recognise
 * (a preset or layout from a newer build prints as Classic here, and is kept).
 */
export interface AnswerKeyLayout {
  preset?: AnswerKeyPreset;
  mcLayout?: McKeyLayout;
  lqLayout?: LqKeyLayout;
  /** Replaces the derived "… Answer key" title; an empty side falls back to it. */
  title?: BiText;
  /** A line under the title (school, exam, date). Present = printed, even empty. */
  subtitle?: BiText;
  /** The notation legend (`/`, `n@`, `max`, OR). */
  showLegend?: boolean;
  /** "For markers' reference, not model answers…" above the key. */
  showDisclaimer?: boolean;
  /** Question and part wording before each answer, rather than numbers only. */
  showStems?: boolean;
  /** Suggested answers: MC question wording, the MC answers then printed as a list. */
  showMcStems?: boolean;
  /** MC: the explanation, each option's rationale, the source note. */
  showExplanations?: boolean;
  showRationales?: boolean;
  showSources?: boolean;
  /** Suggested answers: "(3 marks)" on each part, as the paper prints it. */
  showPartMarks?: boolean;
  /** Suggested answers: the marking points as plain bullets, with no marks or notation. */
  schemeAsPoints?: boolean;
  /** "(Total: n marks)" after each long question. */
  questionTotals?: boolean;
  /** Each section heading carries its marks. */
  sectionTotals?: boolean;
  /** "Total: n marks" at the end of the key. */
  paperTotal?: boolean;
  /** Each MC answer's % correct, when entered ("A (65%)", `Worksheet.examResults`). */
  showMcPercent?: boolean;
  /** The candidates' performance comments at the end of the key, when entered. */
  showPerformance?: boolean;
  /**
   * A blank line between MC explanations, under each long question's number, between its
   * parts and sub-parts, and above a marking scheme's group headings (u-a25c). Absent = on
   * in every style; `false` = the key's lines run together, as before u-a25c.
   */
  blankLines?: boolean;
}

/**
 * After the exam (`Worksheet.examResults`, `model/examResults.ts`). Every field optional;
 * empty ones are never stored.
 */
export interface ExamResults {
  /** By MC question id: the % of candidates who chose the key, 0–100 ("A (65%)"). */
  mcPercent?: Record<string, number>;
  /** Candidates' performance on the MC questions (as an HKEAA examination report). */
  mcComments?: BiText;
  /** Candidates' performance on the structured (short and long) questions. */
  sqComments?: BiText;
}

/** Every field optional; a missing or non-positive one is no target for that measure. */
export interface PaperTarget {
  marks?: number;
  minutes?: number;
  /** Items wanted per question type id (`mcq`: 45). */
  counts?: Record<string, number>;
}

/**
 * One saved syllabus coverage check (k-0489 v2, `model/coverageReports.ts`): enough to
 * build the report again exactly as it was run, in the language it was written in, even
 * after the paper changes. `v` is the record's own format: a build reads the versions it
 * knows and keeps the others as they are.
 */
export interface SavedCoverageReport {
  v: 1;
  id: string;
  /** ISO time the check finished: the report's date. */
  at: string;
  scope: 'paper' | 'part' | 'set';
  language: 'en' | 'zh';
  /** The paper's title, or the set's name, as the report prints it. */
  title: string;
  /** The printed report's sheet size. */
  pageSize: PaperSize;
  /** The syllabus the codes belong to (`SYLLABUS.id`). */
  syllabus: string;
  /** A whole set's check: the set it checked. */
  setId?: string;
  /**
   * The topic scope the check counted within (k-0689, topic codes as `Worksheet.topicScope`);
   * absent = all topics, the usual rule. Kept with the check so it reopens as it was run.
   * Older builds keep the field and read the report by the usual rule.
   */
  topics?: string[];
  /** What was checked: one paper's run, or each paper of the set in set order. */
  runs: SavedCoverageRun[];
}

export interface SavedCoverageRun {
  worksheetId: string;
  /** Paper 1, Paper 2: a whole set's check only. */
  paper?: number;
  title: string;
  /** Questions with words sent. */
  sent: number;
  /** What the check read of the whole paper (`coverage/fingerprint.ts`): tells "changed since". */
  fingerprint: string;
  results: SavedQuestionResult[];
}

export interface SavedQuestionResult {
  number: string;
  ok: boolean;
  units: Array<{ label: string; marks: number; picks: SavedPick[] }>;
}

export interface SavedPick {
  code: string;
  w: 1 | 2;
  band: 'know' | 'apply' | 'evaluate';
  conf: 'high' | 'medium' | 'low';
  why: string;
}
