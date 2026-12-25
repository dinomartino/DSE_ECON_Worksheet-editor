import { plainValue } from '@/model/safeValues';
import { hasFraction } from '@/model/fraction';
import type {
  BiText,
  CaptionPlacement,
  CellAlign,
  FontPair,
  LanguageMode,
  TableAlign,
  TabStop,
  TextAlign,
  TextFormat,
} from '@/model/types';
import { cleanTabStops } from '@/model/tabStops';
import type {
  AnswerGraphNode,
  ColumnsNode,
  CoverGridRender,
  CoverPanelRender,
  CoverRenderNode,
  DiagramNode,
  FigureRowNode,
  OptionRowNode,
  SourceNode,
  ImageNode,
  NodeStyle,
  RenderNode,
  TableNode,
  TextNode,
} from '@/render/ir';
import { spacedLineTwips } from '@/render/lineBox';
import {
  biTextRuns,
  formatRunOptions,
  lineBreak,
  marksRuns,
  richTextRuns,
  run,
  runProperties,
} from './runs';
import { fieldRuns } from './package';
import {
  ANSWER_LINE_STYLE_ID,
  LQ_ANSWER_LINE_STYLE_ID,
  FIXED_LINE_TWIPS,
  STYLE_IDS,
  exactLineFor,
} from './styles';
import { marksAnchorRuns, trailingBlankLines } from '@/model/text';
import {
  bandCellHasPageNumber,
  bandCellPieces,
  bandCellSides,
  bandZones,
  trailLabel,
} from '@/render/ir';
import { answerGraphBox, answerGraphLineTwips } from '@/render/answerGraph';
import { COVER_GRID, COVER_PANEL } from '@/model/cover';
import { attrs, escapeXml } from './xml';
import { figureLabelIndent, withLabelsAtFigure } from '@/render/figureLabel';

/**
 * Document body construction: paragraphs, tables and inline images (§7.5, §7.6).
 */

/**
 * A4 portrait content width at 2.54cm margins, in twips.
 *
 * Only the fallback for a context that predates configurable page setup; live code
 * reads `BodyContext.contentWidth`, which follows the worksheet's paper and margins.
 */
export const CONTENT_WIDTH_TWIPS = 9026;
const EMU_PER_PX = 9525; // 96 dpi

export interface BodyContext {
  fonts: FontPair;
  language: LanguageMode;
  /** Live text-column width in twips, so tab stops track the page setup. */
  contentWidth: number;
  /** stream id -> concrete w:numId. */
  numIds: Map<string, number>;
  /** Allocates a relationship id for an embedded image. */
  imageRelId: (src: string) => string | undefined;
  /**
   * The rasterized PNG for a diagram block, produced by the export pre-pass.
   * Absent means the diagram could not be rendered, and it is skipped rather than
   * emitting a broken drawing.
   */
  diagramSrc?: (blockId: string) => string | undefined;
  /** Allocates the unique docPr id every drawing needs. */
  nextDrawingId: () => number;
  /**
   * The style ids styles.xml justifies (`justifiedStyleIds`, a `justifyText` document).
   * A paragraph in one leaves its justification to the style and states any other.
   */
  justifiedStyles?: ReadonlySet<string>;
  /**
   * The document's answer colour, six hex digits (`answerColourOf`): an answer's table
   * (`TableNode.inAnswer`) writes its words and rules in it (k-0638). Absent = black.
   */
  answerColour?: string;
}

/**
 * A paragraph's format against a justified style: `justify` is the style's own, so it
 * is dropped; no alignment at all means the IR left this paragraph unjustified (a
 * figure grid's option), so it is stated as `left`. Unchanged for every other style.
 */
function againstStyle(format: TextFormat | undefined, styleId: string, context: BodyContext): TextFormat | undefined {
  if (!context.justifiedStyles?.has(styleId)) return format;
  if (format?.align === 'justify') {
    const { align: _style, ...rest } = format;
    void _style;
    return Object.keys(rest).length > 0 ? rest : undefined;
  }
  return format?.align ? format : { ...format, align: 'left' };
}

/**
 * Paragraph-level direct formatting from a `TextFormat`.
 *
 * Only the fields the teacher set are emitted, so everything else keeps coming from
 * the named style — a style change still reaches every element that never overrode it.
 */
/**
 * A paragraph's `w:tabs`: the teacher's stops (`TextFormat.tabStops`) plus any the layout
 * adds (the marks' right stop). One element, since Word reads only the first; a layout
 * stop wins its position. Positions are already from the margin, as Word measures them.
 */
export function tabsElement(format: TextFormat | undefined, layout: readonly TabStop[] = []): string {
  const own = cleanTabStops(format?.tabStops).filter((stop) => !layout.some((fixed) => fixed.pos === stop.pos));
  const stops = [...own, ...layout].sort((a, b) => a.pos - b.pos);
  if (stops.length === 0) return '';
  return `<w:tabs>${stops
    .map(
      (stop) =>
        `<w:tab w:val="${stop.align}"${stop.leader ? ` w:leader="${stop.leader}"` : ''} w:pos="${Math.round(stop.pos)}"/>`,
    )
    .join('')}</w:tabs>`;
}

/**
 * A text alignment as `w:jc` spells it. OOXML calls the two ends "left"/"right" in the
 * compatibility vocabulary Word still writes, and full justification "both": "justify" is
 * not one of its values.
 */
function jcValue(align: TextAlign): string {
  return align === 'justify' ? 'both' : align;
}

export function formatParagraphProps(
  format: TextFormat | undefined,
  /** The document's line spacing on this paragraph (`TextNode.lineSpacing`), with its style. */
  spaced?: { style: NodeStyle; spacing: number },
  /**
   * The paragraph holds a stacked fraction (k-0479): its line is `atLeast`, not `exact`,
   * so a two-storey fraction is not clipped. Same `w:line` value either way.
   */
  growing = false,
): string {
  if (!format && !spaced && !growing) return '';
  const parts: string[] = [];
  // A `w:spacing` is emitted when the teacher set paragraph spacing, and also when they
  // only enlarged the text: an exact line box does not grow to fit, so a font size the
  // style's box cannot hold would be clipped unless the box is restated with it. A
  // spaced document states each spaced line's box (`spacedLineTwips`, as the page does).
  const needsLine = format?.fontSize !== undefined || spaced !== undefined || growing;
  if (format?.spaceBefore !== undefined || format?.spaceAfter !== undefined || needsLine) {
    // Word measures paragraph spacing in twentieths of a point.
    //
    // `w:line` is restated even when only the before/after was overridden: direct
    // formatting replaces the style's `w:spacing` *element* wholesale rather than
    // merging attribute by attribute, so emitting before/after alone would silently
    // drop the fixed 12pt line and drop that one paragraph off the page's rhythm —
    // visible as a single stem set looser than everything around it.
    parts.push(
      `<w:spacing${attrs({
        'w:before': format?.spaceBefore !== undefined ? String(Math.round(format.spaceBefore * 20)) : undefined,
        'w:after': format?.spaceAfter !== undefined ? String(Math.round(format.spaceAfter * 20)) : undefined,
        'w:line': String(
          spaced ? spacedLineTwips(spaced.style, format?.fontSize, spaced.spacing) : exactLineFor(format?.fontSize),
        ),
        'w:lineRule': growing ? 'atLeast' : 'exact',
      })}/>`,
    );
  }
  if (format?.align) parts.push(`<w:jc w:val="${jcValue(format.align)}"/>`);
  return parts.join('');
}

function paragraph(options: {
  styleId: string;
  runs: string;
  numId?: number;
  level?: number;
  indent?: number;
  /** A right indent (`TextNode.marksColumn`); the right tab stays at the content edge. */
  indentRight?: number;
  tabRight?: boolean;
  tabRightAt?: number;
  format?: TextFormat;
  /** `TextNode.lineSpacing`, with the node's style (§ `formatParagraphProps`). */
  spaced?: { style: NodeStyle; spacing: number };
  /** The runs hold a stacked fraction: an `atLeast` line (§ `formatParagraphProps`). */
  growing?: boolean;
}): string {
  const props: string[] = [`<w:pStyle w:val="${options.styleId}"/>`];

  // No `w:keepNext` / `w:keepLines` anywhere in the file: the pages break where the
  // preview breaks them, as plain page breaks (§ `joinWithPageBreaks`).

  if (options.numId !== undefined) {
    props.push(
      `<w:numPr><w:ilvl w:val="${options.level ?? 0}"/>` +
        `<w:numId w:val="${options.numId}"/></w:numPr>`,
    );
  } else if (options.indent || options.indentRight) {
    // One `w:ind`: Word merges the element whole, so `left` and `right` share it.
    props.push(
      `<w:ind${options.indent ? ` w:left="${options.indent}"` : ''}${
        options.indentRight ? ` w:right="${options.indentRight}"` : ''
      }/>`,
    );
  }

  // A right-aligned tab stop at the content edge puts "(4 marks)" in the
  // conventional right-hand position without a second paragraph (§3.5).
  props.push(
    tabsElement(
      options.format,
      options.tabRight ? [{ pos: options.tabRightAt ?? CONTENT_WIDTH_TWIPS, align: 'right' }] : [],
    ),
  );

  props.push(formatParagraphProps(options.format, options.spaced, options.growing));

  return `<w:p><w:pPr>${props.join('')}</w:pPr>${options.runs}</w:p>`;
}

/**
 * A row of text at fixed horizontal positions, as one paragraph with tab stops.
 *
 * Word has no "columns within a paragraph" primitive, so the idiom is a tab stop per
 * cell and a `w:tab` run between them. A borderless table would also look right but
 * would be a table to edit, and it could not sit inside a numbered list item.
 *
 * The first cell is emitted without a leading tab so it starts at the paragraph indent.
 */
/**
 * A band row's stops: one per occupied centre or right zone, as the header paragraph has
 * (§ `headerFooterParagraph`). Every zone after the left one is reached by a single tab.
 */
function bandStops(node: ColumnsNode, width: number): string {
  const indent = node.indent ?? 0;
  return bandZones(node)
    .map((cells) => cells[0])
    .filter((cell) => cell.align === 'center' || cell.align === 'right')
    .map((cell) => `<w:tab w:val="${cell.align}" w:pos="${Math.round(indent + cell.at * width)}"/>`)
    .join('');
}

/**
 * A band row's runs: a tab before each zone but a left one (so a row starting in the
 * centre or on the right is not printed at the margin), fields in a zone one space apart.
 */
function bandCellRuns(node: ColumnsNode, context: BodyContext): string {
  return bandZones(node)
    .map((cells) => {
      const lead = cells[0].align === 'center' || cells[0].align === 'right' ? '<w:r><w:tab/></w:r>' : '';
      const fields = cells
        .map((cell) => {
          const fonts = cell.format?.fonts ?? context.fonts;
          const base = formatRunOptions(cell.format);
          return bandCellHasPageNumber(cell)
            ? pageNumberCellRuns(cell, fonts, context.language, base)
            : biTextRuns(cell.text, fonts, context.language, base);
        })
        .filter(Boolean)
        .join(run(' ', context.fonts));
      return lead + fields;
    })
    .join('');
}

/**
 * A masthead page number as live `PAGE`/`NUMPAGES` fields, the header's shape
 * (`zoneRuns`): `text` holds the raw placeholders, so it would print "#". Cached as 1;
 * Word and LibreOffice recompute the field on layout.
 */
function pageNumberCellRuns(
  cell: ColumnsNode['cells'][number],
  fonts: FontPair,
  language: LanguageMode,
  base: ReturnType<typeof formatRunOptions>,
): string {
  const props = runProperties(fonts, base);
  return bandCellSides(cell, language)
    .map((side) =>
      bandCellPieces(cell, side)
        .map((piece) =>
          'field' in piece ? fieldRuns(piece.field, props, '1') : richTextRuns(piece.text, fonts, base),
        )
        .join(''),
    )
    .join(lineBreak());
}

function columnsNodeXml(node: ColumnsNode, context: BodyContext): string {
  // `at` is relative to the row, so stops are measured from the paragraph indent.
  const indent = node.indent ?? 0;
  const width = Math.max(720, context.contentWidth - indent);

  const stops = node.band
    ? bandStops(node, width)
    : node.cells
        .slice(1)
        .map((cell, index) => {
          const value = cell.align === 'right' ? 'right' : cell.align === 'center' ? 'center' : 'left';
          /*
           * With a hang, the *second* cell is the text column: it starts at `indent`, which
           * is where Word returns every wrapped line to. Placing it from `at` instead would
           * put the stop somewhere inside the text column and the wrap would not line up
           * (§ ColumnsNode.hanging). Later cells still measure from `at`.
           */
          const pos =
            node.hanging && index === 0 ? indent : indent + cell.at * width;
          return `<w:tab w:val="${value}" w:pos="${Math.round(pos)}"/>`;
        })
        .join('');

  const runs = node.band
    ? bandCellRuns(node, context)
    : node.cells
        .map((cell, index) => {
          const fonts = cell.format?.fonts ?? context.fonts;
          const marker = cell.marker
            ? run(`${cell.marker} `, fonts, formatRunOptions(cell.format))
            : '';
          const body = biTextRuns(cell.text, fonts, context.language, formatRunOptions(cell.format));
          return (index > 0 ? '<w:r><w:tab/></w:r>' : '') + marker + body;
        })
        .join('');

  // A masthead row's line box follows its largest field, as the page draws it (§ An
  // enlarged line box follows its font size); every other row keeps the fixed line.
  const sizes = node.band
    ? node.cells.map((cell) => cell.format?.fontSize).filter((size): size is number => size !== undefined)
    : [];
  const bandLine =
    node.lineSpacing !== undefined
      ? // A row of MC options at the document's line spacing (§ `withSpacedLines`).
        spacedLineTwips(node.style, undefined, node.lineSpacing)
      : exactLineFor(sizes.length > 0 ? Math.max(...sizes) : undefined);
  // A row holding a stacked fraction (k-0479) grows its line as a paragraph does: `atLeast`,
  // the same `w:line`, or Word clips the two storeys to one exact line (k-0483: the answer
  // key's hung notes and bullets are rows, and a fraction typed into an explanation was cut).
  const growing = !node.band && node.cells.some((cell) => hasFraction(cell.text.en) || hasFraction(cell.text.zh));
  const props =
    `<w:pStyle w:val="${STYLE_IDS[node.style]}"/>` +
    // The boundary gap, when this row leads its item (§ `withLeadingGap`). The fixed
    // line is restated with it for the reason `formatParagraphProps` restates it:
    // direct formatting replaces the style's `w:spacing` element wholesale, so a bare
    // `w:before` would drop this one row off the page's 12pt rhythm.
    (node.spaceBefore !== undefined || bandLine !== FIXED_LINE_TWIPS || growing
      ? '<w:spacing' +
        (node.spaceBefore !== undefined ? ` w:before="${Math.round(node.spaceBefore * 20)}"` : '') +
        ` w:line="${bandLine}" w:lineRule="${growing ? 'atLeast' : 'exact'}"/>`
      : '') +
    (stops ? `<w:tabs>${stops}</w:tabs>` : '') +
    // One `w:ind`, since Word merges the element as a whole — emitting `left` and
    // `hanging` separately would drop whichever came first.
    (node.indent || node.hanging
      ? `<w:ind${node.indent ? ` w:left="${node.indent}"` : ''}${
          node.hanging ? ` w:hanging="${node.hanging}"` : ''
        }/>`
      : '') +
    (node.rule
      ? '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="808080"/></w:pBdr>'
      : '') +
    // A tab-stop row is never justified: in a justified style it says so (§ `againstStyle`).
    (context.justifiedStyles?.has(STYLE_IDS[node.style]) ? '<w:jc w:val="left"/>' : '');

  return `<w:p><w:pPr>${props}</w:pPr>${runs}</w:p>`;
}

function textNodeXml(node: TextNode, context: BodyContext): string {
  const styleId = STYLE_IDS[node.style];
  // A per-element font override applies to this node's runs only.
  const fonts = node.format?.fonts ?? context.fonts;
  let runs = biTextRuns(node.text, fonts, context.language, formatRunOptions(node.format));

  // A scheme's "(1)" / "max: 4" rides the same tab as a marks label (§ `TextNode.trail`).
  const trail =
    node.marks === undefined && node.trail ? trailLabel(node.trail, context.language) : '';
  const labelled = node.marks !== undefined || trail !== '';
  // In a Marks column the label sits on the paragraph's first line (HKEAA), which no tab
  // can reach once the text wraps: it rides an anchored box at the paragraph's top.
  const firstLine = labelled && node.marksColumn !== undefined;
  if (firstLine) {
    const label =
      node.marks !== undefined
        ? marksRuns(node.marks, context.fonts, context.language)
        : richTextRuns([{ text: trail }], context.fonts, {});
    runs =
      marksColumnLabelXml(
        label,
        styleId,
        node.marksColumn!,
        context,
        node.lineSpacing !== undefined ? spacedLineTwips(node.style, node.format?.fontSize, node.lineSpacing) : undefined,
      ) + runs;
  } else if (labelled) {
    const marks =
      (node.trailOwnLine && node.marks === undefined ? lineBreak() : '') +
      '<w:r><w:tab/></w:r>' +
      (node.marks !== undefined
        ? marksRuns(node.marks, context.fonts, context.language)
        : richTextRuns([{ text: trail }], context.fonts, {}));
    /*
     * The marks go on the last line that has text, not after a trailing hard break.
     *
     * A trailing Shift+Enter is a real blank line and still prints, but appending the tab
     * run after its `<w:br/>` lands "(3 marks)" on the empty line — reading as though the
     * marks sit below the part rather than on it. So the trailing breaks are moved to
     * *after* the marks: the label joins the last text line, then the blank lines follow.
     *
     * The preview lifts its label by the same count (`trailingBlankLines`), which is why
     * that helper is shared rather than counted here — the page and the .docx must place
     * the marks on the same line.
     */
    const blanks = trailingBlankLines(marksAnchorRuns(node.text, context.language));
    if (blanks > 0) {
      const trailing = lineBreak().repeat(blanks);
      // Only a run-final break can be hoisted; `biTextRuns` emits the trailing breaks as
      // the last thing in the string, so this is a suffix swap rather than a re-render.
      if (runs.endsWith(trailing)) {
        runs = runs.slice(0, -trailing.length) + marks + trailing;
      } else {
        runs += marks;
      }
    } else {
      runs += marks;
    }
  }

  // Word drops a completely empty numbered paragraph's usefulness, but the number
  // still renders, which is what we want for a stem that opens with a table.
  const numId = node.listRef ? context.numIds.get(node.listRef.stream) : undefined;

  return paragraph({
    styleId,
    runs,
    numId,
    level: node.listRef?.level,
    indent: node.indent,
    /*
     * The Marks column: the text stops short of it while the marks' right tab stays at
     * the content edge, beyond the right indent. Word (and LibreOffice's TabOverMargin)
     * honour a tab stop past the right indent, so the label lands in the column.
     */
    indentRight: node.marksColumn,
    tabRight: labelled && !firstLine,
    tabRightAt: context.contentWidth,
    format: againstStyle(node.format, styleId, context),
    ...(node.lineSpacing !== undefined ? { spaced: { style: node.style, spacing: node.lineSpacing } } : {}),
    ...(hasFraction(node.text.en) || hasFraction(node.text.zh) ? { growing: true } : {}),
  });
}

/**
 * A Marks column label as a borderless text box anchored at the top of its paragraph,
 * spanning the column and right-aligned in it: the first line's height and style, so it
 * sits on that line's baseline. `wrapNone`: the right indent already keeps text clear.
 *
 * `spaced`: the paragraph's own line box in twips when the document's Line spacing is on
 * (`TextNode.lineSpacing`, k-0483). An exact line puts its extra height above the text, so
 * the box and its paragraph state the same line or the label rides above the first line's
 * baseline. Absent, the fixed line, and the box is written exactly as it always was.
 */
function marksColumnLabelXml(
  label: string,
  styleId: string,
  column: number,
  context: BodyContext,
  spaced?: number,
): string {
  const id = context.nextDrawingId();
  const cx = column * EMU_PER_TWIP;
  const cy = (spaced ?? FIXED_LINE_TWIPS) * EMU_PER_TWIP;
  return (
    '<w:r><w:drawing>' +
    '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" ' +
    'relativeHeight="251660288" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
    '<wp:simplePos x="0" y="0"/>' +
    `<wp:positionH relativeFrom="column"><wp:posOffset>${(context.contentWidth - column) * EMU_PER_TWIP}</wp:posOffset></wp:positionH>` +
    '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>' +
    `<wp:extent cx="${cx}" cy="${cy}"/>` +
    '<wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>' +
    `<wp:docPr id="${id}" name="Marks ${id}"/>` +
    '<wp:cNvGraphicFramePr/>' +
    '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' +
    '<wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr bwMode="auto">' +
    `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr>' +
    '<wps:txbx><w:txbxContent><w:p><w:pPr>' +
    `<w:pStyle w:val="${styleId}"/>` +
    (spaced !== undefined ? `<w:spacing w:line="${spaced}" w:lineRule="exact"/>` : '') +
    `<w:ind w:left="0" w:right="0" w:firstLine="0"/><w:jc w:val="right"/>` +
    `</w:pPr>${label}</w:p></w:txbxContent></wps:txbx>` +
    '<wps:bodyPr rot="0" vert="horz" wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t" anchorCtr="0">' +
    '<a:noAutofit/></wps:bodyPr></wps:wsp>' +
    '</a:graphicData></a:graphic></wp:anchor>' +
    '</w:drawing></w:r>'
  );
}

function cellParagraph(cellText: string, align: CellAlign, format?: TextFormat, indentLeft = 0): string {
  // No `w:spacing` override: the cell paragraph takes the Body style's fixed 12pt line
  // and zero padding like every other paragraph, so a table's rows sit on the same
  // rhythm as the text around it. The breathing room a cell needs is horizontal and
  // vertical *cell* margin (`w:tcMar` per cell), which is a table concern — paragraph
  // spacing here would put the gap inside the cell's text flow instead and desynchronise
  // the row from the page's line grid.
  //
  // The cell's own alignment wins over any `align` in its format: `CellAlign` is the
  // thing the panel and the page both set, and a `TextFormat.align` arriving from the
  // shared toolbar must not quietly overrule the control that names the cell.
  return (
    '<w:p><w:pPr>' +
    `<w:pStyle w:val="${STYLE_IDS.Body}"/>` +
    tabsElement(format) +
    // A diagram's number over its picture (§ `TableNodeCell.labelAtImage`); `w:ind` precedes `w:jc`.
    (indentLeft > 0 ? `<w:ind w:left="${indentLeft}"/>` : '') +
    `<w:jc w:val="${jcValue(align)}"/>` +
    // A cell holding a stacked fraction grows its line, as a paragraph does (k-0479).
    formatParagraphProps(format ? { ...format, align: undefined } : undefined, undefined, cellText.includes('<m:f>')) +
    '</w:pPr>' +
    cellText +
    '</w:p>'
  );
}

/**
 * The per-cell margins, written onto every `w:tc`.
 *
 * Word has table-level `w:tblCellMar` and cell-level `w:tcMar` and **nothing in
 * between** — no row or column margin exists in OOXML. So the resolver's winner is
 * flattened onto each cell here; a teacher's "this row is roomy" survives as an editable
 * statement in the model and reaches Word as the only thing Word can express.
 */
function cellMargins(padding: TableNode['rows'][number][number]['padding']): string {
  return (
    '<w:tcMar>' +
    `<w:top w:w="${Math.round(padding.top)}" w:type="dxa"/>` +
    `<w:left w:w="${Math.round(padding.left)}" w:type="dxa"/>` +
    `<w:bottom w:w="${Math.round(padding.bottom)}" w:type="dxa"/>` +
    `<w:right w:w="${Math.round(padding.right)}" w:type="dxa"/>` +
    '</w:tcMar>'
  );
}

function tableNodeXml(node: TableNode, context: BodyContext): string {
  /*
   * Column widths in twips, from the IR's fractions.
   *
   * The last column takes the rounding remainder rather than being rounded on its own,
   * so the columns always sum to exactly `CONTENT_WIDTH_TWIPS`. Rounding each
   * independently leaves the grid a few twips short or long, and Word resolves that
   * disagreement by stretching the final column — visibly, on a table with many columns.
   */
  // The table's own box. `columnWidths` are fractions of *this*, not of the page, so a
  // narrowed table keeps its column proportions.
  const tableWidth = Math.max(1, Math.round(node.width * CONTENT_WIDTH_TWIPS));
  const tableIndent = Math.round(node.indent * CONTENT_WIDTH_TWIPS);

  const columnWidths = (() => {
    const widths = node.columnWidths.map((fraction) =>
      Math.max(1, Math.round(fraction * tableWidth)),
    );
    if (widths.length === 0) return widths;
    const drift = tableWidth - widths.reduce((sum, value) => sum + value, 0);
    widths[widths.length - 1] += drift;
    return widths;
  })();

  /** The width of a cell spanning `span` columns from `index`. */
  const spanWidth = (index: number, span: number) =>
    columnWidths.slice(index, index + span).reduce((sum, value) => sum + value, 0) ||
    columnWidths[index] ||
    Math.floor(tableWidth / Math.max(1, node.columnCount));

  const grid =
    '<w:tblGrid>' +
    columnWidths.map((width) => `<w:gridCol w:w="${width}"/>`).join('') +
    '</w:tblGrid>';

  // An answer's table rules in the answer colour, as its words print (k-0638).
  const ink = node.inAnswer ? context.answerColour : undefined;
  const border = (side: string) =>
    `<w:${side} w:val="single" w:sz="6" w:space="0" w:color="${ink ?? '000000'}"/>`;
  const noBorder = (side: string) => `<w:${side} w:val="none" w:sz="0" w:space="0" w:color="auto"/>`;

  /*
   * A T-account rules per cell, so the table itself must draw nothing at all.
   *
   * `none` on all six rather than omitting them: an unstated border is *inherited* from
   * the table style, which would put the grid back underneath the cells' own edges —
   * the same trap the `box` note above records, and the reason that mode spells its
   * inner rules out too.
   */
  const perCellBorders = node.borders === 'headerRule';
  // A placing grid (`none`, k-0444) draws nothing, spelled out on all six for the same reason.
  const noRules = node.borders === 'none';

  const tblPr =
    '<w:tblPr>' +
    '<w:tblStyle w:val="TableNormal"/>' +
    `<w:tblW w:w="${tableWidth}" w:type="dxa"/>` +
    /*
     * Alignment and indent are alternatives, and the IR has already made them exclusive:
     * `resolveTableBox` reports indent 0 for anything but `left`, so at most one of these
     * two lines emits. That is what Q19 of the reference paper does — `w:jc` with no
     * `w:tblInd` — while its six sibling tables carry the indent and no `w:jc`.
     *
     * `left` writes nothing at all, being Word's own default, so a table nobody has
     * aligned exports byte-identically to what it did before alignment existed.
     */
    (node.align !== 'left' ? `<w:jc w:val="${plainValue(node.align)}"/>` : '') +
    // Emitted only when the table is actually inset, so a full-width table's XML is
    // unchanged from before outer edges could be dragged.
    (tableIndent > 0 ? `<w:tblInd w:w="${tableIndent}" w:type="dxa"/>` : '') +
    '<w:tblLayout w:type="fixed"/>' +
    '<w:tblBorders>' +
    /*
     * A boxed stimulus rules its frame and nothing inside it.
     *
     * `w:val="none"` rather than omitting the inner elements: Word inherits an unstated
     * border from the table style, so leaving them out draws the grid the box exists to
     * suppress. The frame's four sides are unchanged, which is what keeps an ordinary
     * table byte-identical.
     */
    ['top', 'left', 'bottom', 'right']
      .map((side) => (perCellBorders || noRules ? noBorder(side) : border(side)))
      .join('') +
    ['insideH', 'insideV']
      .map((side) =>
        node.borders === 'box' || perCellBorders || noRules ? noBorder(side) : border(side),
      )
      .join('') +
    '</w:tblBorders>' +
    '</w:tblPr>';

  const rows = node.rows
    .map((row, rowIndex) => {
      // No shading or bold of its own: an HKDSE table is uniform, plain-ruled cells
      // (§tables). Emphasis and fills are per-cell, set by the teacher; a heading row
      // (`headerRows`) only repeats.
      const minHeight = node.rowHeights[rowIndex];
      /*
       * `w:trHeight` measures the row **without** its cell margins: Word lays the row
       * out at `trHeight + w:tcMar top + bottom`, so writing the stored height straight
       * out made every dragged row print that much taller than it appears on the page.
       * On the reference document a 373tw row (18.65pt) rendered at 25.44pt — two such
       * rows pushed a full sheet of answer lines past the page, so the preview offered
       * one more line than Word would take.
       *
       * The stored value is the *rendered* box, because that is what the drag measured
       * off the page, so the margins come back off here. The tallest pair on the row
       * wins, matching Word: one `w:trHeight` covers a row whose cells may pad
       * differently, and the roomiest cell is the one that sets the row's floor.
       */
      const marginTwips = row.reduce(
        (max, cell) => Math.max(max, cell.padding.top + cell.padding.bottom),
        0,
      );
      const trHeight =
        minHeight === undefined
          ? undefined
          : // Never below zero: a row dragged to its floor is shorter than its own
            // padding, and a negative `w:trHeight` is not valid OOXML.
            Math.max(0, Math.round(minHeight - marginTwips));
      const trPr =
        '<w:trPr>' +
        // Never split a row across pages (§7.6).
        '<w:cantSplit/>' +
        // `atLeast`, never `exact`: a dragged height is a floor, so a row whose text
        // needs more space still grows and nothing typed later is clipped.
        (trHeight !== undefined
          ? `<w:trHeight w:val="${trHeight}" w:hRule="atLeast"/>`
          : '') +
        // A heading row repeats on every page the table runs onto (`TableNode.headerRows`).
        (rowIndex < (node.headerRows ?? 0) ? '<w:tblHeader/>' : '') +
        '</w:trPr>';
      // A row the preview keeps with the next (`rowKeepNext`, a table in a keep chain)
      // carries no `w:keepNext`: the page breaks are written out (§ `joinWithPageBreaks`).

      const cells = row
        .map((cell, cellIndex) => {
          // A cell covered by a horizontal merge is absorbed by its gridSpan and
          // emits nothing; a cell covered vertically must still emit a `vMerge`
          // continuation cell or Word's grid geometry breaks.
          const mergedFrom = cell.covered
            ? verticalMergeSource(node, rowIndex, cellIndex)
            : undefined;
          const coveredVertically = mergedFrom !== undefined;
          if (cell.covered && !coveredVertically) return '';
          // A continuation spans the columns its merge does: a 2×2 merge continues as
          // one two-column cell, or Word's grid comes out one column short on that row.
          const colSpan = mergedFrom ? mergedFrom.colSpan : cell.colSpan;

          const props: string[] = [
            `<w:tcW w:w="${spanWidth(cellIndex, colSpan)}" w:type="dxa"/>`,
          ];
          if (colSpan > 1) props.push(`<w:gridSpan w:val="${colSpan}"/>`);
          if (coveredVertically) props.push('<w:vMerge/>');
          else if (cell.rowSpan > 1) props.push('<w:vMerge w:val="restart"/>');
          /*
           * A T-account's rules, per cell (§`TableCellEdges`). The edges are resolved in
           * the IR, so this only spells them.
           *
           * Placed here deliberately: `CT_TcPr` is a *sequence*, and `w:tcBorders` must
           * precede `w:tcMar` and `w:vAlign` — a `w:tcPr` in the wrong order is the kind
           * of malformed XML Word reports as a repair error on the whole file rather
           * than as one wrong table.
           */
          if (cell.edges || cell.diagonal) {
            const edges = cell.edges
              ? (['top', 'left', 'bottom', 'right'] as const)
                  .map((side) => (cell.edges![side] ? border(side) : noBorder(side)))
                  .join('')
              : '';
            // The diagonal comes *last*: `CT_TcBorders` is itself a sequence, and the
            // two diagonals follow the four sides and insideH/insideV. Bottom-left to
            // top-right is `tr2bl`, not `tl2br` (§`TableCell.diagonal`).
            const diagonal = cell.diagonal ? border('tr2bl') : '';
            props.push('<w:tcBorders>' + edges + diagonal + '</w:tcBorders>');
          }
          // A grey fill (`TableCell.shading`): `w:shd` follows `w:tcBorders` and precedes
          // `w:tcMar` in the `CT_TcPr` sequence. A covered continuation takes its merge's
          // fill, or Word paints the merged block's lower half white.
          const shading = mergedFrom ? mergedFrom.shading : cell.shading;
          if (shading) props.push(`<w:shd w:val="clear" w:color="auto" w:fill="${plainValue(shading)}"/>`);
          props.push(cellMargins(cell.padding));
          props.push(`<w:vAlign w:val="${plainValue(cell.vAlign ?? 'center')}"/>`);

          const runs = coveredVertically
            ? ''
            : biTextRuns(
                cell.text,
                context.fonts,
                context.language,
                // The cell's own colour wins over the answer's, as a run's wins over both.
                formatRunOptions(ink && !cell.format?.color ? { ...cell.format, color: ink } : cell.format),
              );

          // A picture inside the cell, as its own paragraph under the text — a cell's
          // first paragraph carries the words, and a drawing needs the `lineRule="auto"`
          // that `pictureXml` sets and `cellParagraph` cannot.
          const picture =
            !coveredVertically && cell.image
              ? pictureXml(
                  {
                    src: cell.image.src,
                    widthPx: cell.image.widthPx,
                    heightPx: cell.image.heightPx,
                    altText: cell.image.altText,
                    align: 'center',
                  },
                  context,
                )
              : '';

          return (
            `<w:tc><w:tcPr>${props.join('')}</w:tcPr>` +
            (cell.labelAtImage && cell.image && !coveredVertically
              ? // A diagram's number at its picture's upper-left corner (k-0555): left-aligned,
                // indented to where the centred picture starts inside the cell's margins.
                cellParagraph(
                  runs,
                  'left',
                  cell.format,
                  figureLabelIndent(
                    spanWidth(cellIndex, colSpan) - cell.padding.left - cell.padding.right,
                    cell.image.widthPx,
                  ),
                )
              : cellParagraph(runs, cell.align, cell.format)) +
            picture +
            '</w:tc>'
          );
        })
        .join('');

      return `<w:tr>${trPr}${cells}</w:tr>`;
    })
    .join('');

  const above = node.captionPlacement === 'above';

  const caption = node.caption
    ? paragraph({
        styleId: STYLE_IDS['Table Caption'],
        runs: biTextRuns(node.caption, context.fonts, context.language),
      })
    : '';

  // A table must be followed by a paragraph; Word requires it. This stays *after* the
  // table whichever side the caption takes — it is a structural requirement of the
  // format, not part of the caption group.
  const spacer = paragraph({
    styleId: STYLE_IDS.Body,
    runs: '',
  });

  const table = `<w:tbl>${tblPr}${grid}${rows}</w:tbl>`;
  return above ? `${caption}${table}${spacer}` : `${table}${caption}${spacer}`;
}

/**
 * The cell a covered cell continues when it is covered from above (a vertical merge),
 * or undefined when it is covered from the left and emits nothing.
 */
function verticalMergeSource(
  node: TableNode,
  rowIndex: number,
  cellIndex: number,
): TableNode['rows'][number][number] | undefined {
  for (let r = rowIndex - 1; r >= 0; r -= 1) {
    const candidate = node.rows[r]?.[cellIndex];
    if (!candidate) continue;
    if (candidate.covered) continue;
    return candidate.rowSpan > 1 && r + candidate.rowSpan > rowIndex ? candidate : undefined;
  }
  return undefined;
}

/** One `w:drawing` placed "inline with text" (§7.5), for an already-related image. */
function inlineDrawingXml(
  relId: string,
  node: { widthPx: number; heightPx: number; altText: BiText },
  context: BodyContext,
): string {
  const cx = Math.round(node.widthPx * EMU_PER_PX);
  const cy = Math.round(node.heightPx * EMU_PER_PX);
  const drawingId = context.nextDrawingId();
  const altText = escapeXml(
    node.altText.en.map((r) => r.text).join('') ||
      node.altText.zh.map((r) => r.text).join('') ||
      'Image',
  );

  return (
    '<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
    `<wp:extent cx="${cx}" cy="${cy}"/>` +
    '<wp:effectExtent l="0" t="0" r="0" b="0"/>' +
    `<wp:docPr${attrs({ id: drawingId, name: `Picture ${drawingId}`, descr: altText })}/>` +
    '<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
    '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
    '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:nvPicPr>' +
    `<pic:cNvPr${attrs({ id: drawingId, name: `Picture ${drawingId}`, descr: altText })}/>` +
    '<pic:cNvPicPr/></pic:nvPicPr>' +
    `<pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    '<pic:spPr>' +
    `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
    '</pic:spPr></pic:pic></a:graphicData></a:graphic>' +
    '</wp:inline></w:drawing>'
  );
}

/**
 * Blank axes for a drawn answer (§ `AnswerGraphNode`): its PNG in one paragraph whose
 * line box is exactly `lines` × 12pt, so the page's rhythm resumes below it.
 *
 * `atLeast` rather than `exact`: `exact` clips a picture that meets the box, and the
 * picture is `ANSWER_GRAPH_INSET_PX` shorter than the box, so the line never has to
 * grow. The 1pt run size keeps the font descent the picture sits on negligible.
 */
function answerGraphXml(node: AnswerGraphNode, context: BodyContext): string {
  const src = context.diagramSrc?.(node.key);
  const relId = src ? context.imageRelId(src) : undefined;
  if (!relId) return '';
  const box = answerGraphBox(node, context.contentWidth);
  const drawing = inlineDrawingXml(
    relId,
    { widthPx: box.widthPx, heightPx: box.imageHeightPx, altText: ANSWER_GRAPH_ALT },
    context,
  );
  const tiny = '<w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr>';
  return (
    '<w:p><w:pPr>' +
    `<w:pStyle w:val="${STYLE_IDS.Body}"/>` +
    // Schema order: spacing, then jc, then the paragraph mark's rPr.
    `<w:spacing w:line="${answerGraphLineTwips(node)}" w:lineRule="atLeast"/>` +
    `<w:jc w:val="${node.widthShare < 1 ? 'center' : 'left'}"/>` +
    tiny +
    '</w:pPr>' +
    `<w:r>${tiny}${drawing}</w:r>` +
    '</w:p>'
  );
}

const ANSWER_GRAPH_ALT: BiText = {
  en: [{ text: 'Blank axes for your diagram' }],
  zh: [{ text: '繪圖用的空白座標軸' }],
};

/**
 * One inline picture plus its optional caption.
 *
 * Shared by image blocks and diagrams: a diagram arrives here as a single rasterized
 * PNG and is emitted as one `w:drawing`, so in Word it is one object to select, move
 * and resize rather than a group of shapes that a stray click can pull apart.
 */
function pictureXml(
  args: {
    src: string;
    widthPx: number;
    heightPx: number;
    altText: BiText;
    caption?: BiText;
    captionPlacement?: CaptionPlacement;
    align?: TableAlign;
  },
  context: BodyContext,
): string {
  const node = args;
  const relId = context.imageRelId(node.src);
  if (!relId) return '';

  const drawing = inlineDrawingXml(relId, node, context);
  const above = node.captionPlacement === 'above';

  const imageParagraph =
    '<w:p><w:pPr>' +
    `<w:pStyle w:val="${STYLE_IDS.Body}"/>` +
    // CT_PPr is a sequence: spacing, then jc.
    // The picture's line must be allowed to grow to the picture.
    //
    // Every other paragraph carries the document's fixed 12pt line
    // (`w:line="240" w:lineRule="exact"`, inherited from the Body style) because that
    // exact box is what keeps a bilingual page on one rhythm through CJK glyphs and
    // mixed run sizes. `exact` does not grow — it *clips* — and a picture is the one
    // thing in the document that is taller than a line by design: a 300px diagram is
    // ~225pt asking to live in a 12pt box. Word drew the 12pt slice and painted the
    // rest behind the text above it, so the figure was invisible on the page while
    // still selectable at full size — the geometry, the PNG bytes and the relationship
    // were all correct, and only the line box was wrong.
    //
    // `auto` is also what Word itself writes for an inline picture, so a teacher who
    // edits and re-saves the file round-trips this paragraph unchanged. The vertical
    // rhythm around the figure is unaffected: separation is a blank line either side
    // (§one fixed line, no paragraph spacing), never spacing on this paragraph.
    '<w:spacing w:line="240" w:lineRule="auto"/>' +
    // A picture is placed by `w:jc` on its own paragraph — there is no alignment
    // property on the drawing itself. Centre is the default rather than `left` because
    // every figure in the reference papers is centred; `align` only records a teacher
    // who chose otherwise, so untouched documents keep exporting exactly as before.
    `<w:jc w:val="${plainValue(node.align ?? 'center')}"/>` +
    '</w:pPr>' +
    `<w:r>${drawing}</w:r>` +
    '</w:p>';

  const caption = node.caption
    ? paragraph({
        styleId: STYLE_IDS['Image Caption'],
        runs: biTextRuns(node.caption, context.fonts, context.language),
      })
    : '';

  return above ? caption + imageParagraph : imageParagraph + caption;
}

function imageNodeXml(node: ImageNode, context: BodyContext): string {
  return pictureXml(node, context);
}

/** Twips per CSS pixel at 96dpi (1440 / 96). */
const TWIPS_PER_PX = 15;

/** Air between a figure-row's figure column and its table column, in twips. */
const FIGURE_ROW_GUTTER_TWIPS = 240;

/**
 * A figure with its companion table beside it (§ `FigureRowNode`) — a borderless
 * two-cell layout table, the picture in one cell and the *real* table nested in the
 * other, both `w:vAlign` centred as the reference sits them. A layout table because
 * nothing else in OOXML can put a bordered table beside a picture: a tab stop cannot
 * hold a table, and an anchored float would put the pair outside the flow the
 * paginator measures.
 */
function figureRowXml(node: FigureRowNode, context: BodyContext): string {
  // The figure column takes the figure's own printed width plus breathing room,
  // capped so a page-wide figure cannot squeeze the table to nothing.
  const figureTwips = Math.min(
    Math.round(node.figure.widthPx * TWIPS_PER_PX) + FIGURE_ROW_GUTTER_TWIPS,
    Math.round(context.contentWidth * 0.72),
  );
  const tableTwips = Math.max(1, context.contentWidth - figureTwips);

  // The nested table fills its cell: its width is respelled as the fraction of the
  // full content width that equals the cell, because `tableNodeXml` resolves every
  // table against that one base. Indent and alignment are cell-relative here and
  // deliberately dropped.
  const nested = tableNodeXml(
    {
      ...node.table,
      width: tableTwips / CONTENT_WIDTH_TWIPS,
      indent: 0,
      align: 'left',
    },
    context,
  );

  const figure =
    node.figure.kind === 'diagram'
      ? diagramNodeXml(node.figure, context)
      : pictureXml(node.figure, context);
  // A cell must end in a paragraph; an empty figure (a diagram with no raster) still
  // needs one or the whole file reports as damaged.
  const figureCellContent =
    figure || paragraph({ styleId: STYLE_IDS.Body, runs: '' });

  const noBorder = (side: string) =>
    `<w:${side} w:val="none" w:sz="0" w:space="0" w:color="auto"/>`;
  const cell = (widthTwips: number, content: string) =>
    `<w:tc><w:tcPr><w:tcW w:w="${widthTwips}" w:type="dxa"/>` +
    '<w:vAlign w:val="center"/></w:tcPr>' +
    content +
    '</w:tc>';

  const cells =
    node.tableSide === 'left'
      ? cell(tableTwips, nested) + cell(figureTwips, figureCellContent)
      : cell(figureTwips, figureCellContent) + cell(tableTwips, nested);
  const grid =
    node.tableSide === 'left'
      ? `<w:gridCol w:w="${tableTwips}"/><w:gridCol w:w="${figureTwips}"/>`
      : `<w:gridCol w:w="${figureTwips}"/><w:gridCol w:w="${tableTwips}"/>`;

  const table =
    '<w:tbl><w:tblPr>' +
    '<w:tblStyle w:val="TableNormal"/>' +
    `<w:tblW w:w="${context.contentWidth}" w:type="dxa"/>` +
    '<w:tblLayout w:type="fixed"/>' +
    // Zero cell margins: the layout table is invisible geometry, and inherited
    // margins would inset the nested table twice.
    '<w:tblCellMar>' +
    ['top', 'left', 'bottom', 'right']
      .map((side) => `<w:${side} w:w="0" w:type="dxa"/>`)
      .join('') +
    '</w:tblCellMar>' +
    // `none` on all six, never omitted — an unstated border inherits from the table
    // style and would frame the invisible scaffolding (§ box mode's own rule).
    '<w:tblBorders>' +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(noBorder).join('') +
    '</w:tblBorders>' +
    '</w:tblPr>' +
    `<w:tblGrid>${grid}</w:tblGrid>` +
    `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells}</w:tr>` +
    '</w:tbl>';

  // A table must be followed by a paragraph (Word's rule; also where keep-next rides).
  return table + paragraph({ styleId: STYLE_IDS.Body, runs: '' });
}

/**
 * A row of figure-bearing MCQ options (§ `OptionRowNode`) — a borderless equal-cell
 * layout table, each cell holding the option's own nodes: its lettered line, then the
 * figure that answers it. The same construction `figureRowXml` proved; top-aligned
 * (Word's default, so no `w:vAlign`) because the letters must sit level across the row
 * whatever their figures' heights, which is the reference grid's own shape.
 */
function optionRowXml(node: OptionRowNode, context: BodyContext): string {
  // A text grid flows its cells `perRow` to a row, indented; a figure grid is one row.
  const grid = node.textGrid;
  const indent = grid?.indent ?? 0;
  const tableWidth = context.contentWidth - indent;
  const count = Math.max(1, grid ? grid.perRow : node.cells.length);
  const base = Math.floor(tableWidth / count);
  // The last cell takes the rounding remainder — the same rule table columns follow.
  const columnWidths = Array.from({ length: count }, (_, index) =>
    index === count - 1 ? tableWidth - base * (count - 1) : base,
  );
  const widths = node.cells.map((_, index) => columnWidths[index % count]);

  const noBorder = (side: string) =>
    `<w:${side} w:val="none" w:sz="0" w:space="0" w:color="auto"/>`;

  const cells = node.cells
    .map((cellNodes, index) => {
      // A figure grid's label starts at its figure's left edge (§ `OptionRowNode.figureLabels`).
      const placed = node.figureLabels ? withLabelsAtFigure(cellNodes, widths[index]) : cellNodes;
      const inner = placed
        .map((child) =>
          child.kind === 'table'
            ? // A table inside the cell resolves its fractional width against the one
              // content-width base every table uses, so it is respelled as the fraction
              // this cell occupies — the identical rule `figureRowXml` applies. Indent
              // and alignment are cell-relative and deliberately dropped.
              tableNodeXml(
                { ...child, width: (child.width * widths[index]) / CONTENT_WIDTH_TWIPS, indent: 0, align: 'left' },
                context,
              )
            : renderNodeXml(child, context),
        )
        .join('');
      // A cell must end in a paragraph, and an empty cell still needs one, or Word
      // reports the whole file as damaged.
      const content =
        inner.endsWith('</w:tbl>') || inner === ''
          ? inner + paragraph({ styleId: STYLE_IDS.Body, runs: '' })
          : inner;
      // A text grid keeps its gap clear after every column but the last.
      const gap =
        grid && index % count < count - 1
          ? `<w:tcMar><w:right w:w="${grid.gap}" w:type="dxa"/></w:tcMar>`
          : '';
      return (
        `<w:tc><w:tcPr><w:tcW w:w="${widths[index]}" w:type="dxa"/>${gap}</w:tcPr>` +
        content +
        '</w:tc>'
      );
    });
  const rows: string[] = [];
  for (let start = 0; start < cells.length; start += count) {
    rows.push(`<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells.slice(start, start + count).join('')}</w:tr>`);
  }

  const table =
    '<w:tbl><w:tblPr>' +
    '<w:tblStyle w:val="TableNormal"/>' +
    `<w:tblW w:w="${tableWidth}" w:type="dxa"/>` +
    (indent ? `<w:tblInd w:w="${indent}" w:type="dxa"/>` : '') +
    '<w:tblLayout w:type="fixed"/>' +
    // Zero cell margins and `none` on all six borders: invisible geometry, exactly as
    // `figureRowXml` spells it (an unstated border inherits from the table style).
    '<w:tblCellMar>' +
    ['top', 'left', 'bottom', 'right']
      .map((side) => `<w:${side} w:w="0" w:type="dxa"/>`)
      .join('') +
    '</w:tblCellMar>' +
    '<w:tblBorders>' +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(noBorder).join('') +
    '</w:tblBorders>' +
    '</w:tblPr>' +
    `<w:tblGrid>${columnWidths.map((width) => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>` +
    rows.join('') +
    '</w:tbl>';

  // A table must be followed by a paragraph (Word's rule; also where keep-next rides).
  return table + paragraph({ styleId: STYLE_IDS.Body, runs: '' });
}

/**
 * A labelled source panel (§`SourceNode`) — a one-cell table whose cell holds the
 * body's ordinary nodes. The same construction `figureRowXml` proved: a cell is the
 * one container in OOXML that holds a *nested table* beside prose, which is exactly
 * what 2025 Source A needs (paragraph → table → paragraph in one frame).
 *
 * Framed draws the four sides and nothing inside; bare draws nothing at all and exists
 * only to group the label, body and footnote (2025 Source B, whose table is its own
 * box).
 *
 * The row is `cantSplit`: a frame that broke across a page would print half a box. That
 * makes a source atomic, which is the deliberate trade — the preview's paginator honours
 * it by never offering a break inside one (a source's own nodes `keepNext` to each other,
 * and the break candidates are derived from that chain), so a question holding one breaks
 * around it. A source taller than a whole page is the one case with no good answer: both
 * backends cut it rather than lose what follows.
 */
function sourceXml(node: SourceNode, context: BodyContext): string {
  const border = (side: string) =>
    `<w:${side} w:val="single" w:sz="6" w:space="0" w:color="000000"/>`;
  const noBorder = (side: string) =>
    `<w:${side} w:val="none" w:sz="0" w:space="0" w:color="auto"/>`;

  // The frame lines up with its own label, not the page margin: the reference aligns
  // the stem sentence, every "Source X:" line and every frame edge on one column, with
  // only the question number hanging out in the gutter.
  const indent = Math.max(0, Math.min(node.indent ?? 0, context.contentWidth - 1));
  const frameWidth = Math.max(1, context.contentWidth - indent);

  // The body's own nodes, one level down. A nested table resolves its width against
  // the one content-width base every table uses, so it is respelled as the fraction
  // this *cell* occupies — the identical rule `figureRowXml` applies. The cell is
  // narrower than the column by the indent, so that has to divide out too, or an
  // indented frame's table overhangs its own right rule.
  const inner = node.nodes
    .map((child) =>
      child.kind === 'table'
        ? tableNodeXml(
            {
              ...child,
              width: (child.width * frameWidth * SOURCE_BODY_SHARE) / context.contentWidth,
              // Cell-relative, and dropped for the same reason `figureRowXml` drops it.
              indent: 0,
            },
            context,
          )
        : renderNodeXml(child.kind === 'image' || child.kind === 'diagram' ? withinFrame(child, frameWidth) : child, context),
    )
    .join('');

  // A cell must end in a paragraph, and an empty cell still needs one, or Word reports
  // the whole file as damaged rather than this one table as wrong.
  const content = inner.endsWith('</w:tbl>') || inner === ''
    ? inner + paragraph({ styleId: STYLE_IDS.Body, runs: '' })
    : inner;

  const sides = ['top', 'left', 'bottom', 'right'];
  const table =
    '<w:tbl><w:tblPr>' +
    '<w:tblStyle w:val="TableNormal"/>' +
    `<w:tblW w:w="${frameWidth}" w:type="dxa"/>` +
    (indent > 0 ? `<w:tblInd w:w="${indent}" w:type="dxa"/>` : '') +
    '<w:tblLayout w:type="fixed"/>' +
    // Explicit on every side, `none` included: an unstated border inherits from the
    // table style, which would frame a panel that asked not to be framed.
    '<w:tblBorders>' +
    sides.map((side) => (node.framed ? border(side) : noBorder(side))).join('') +
    ['insideH', 'insideV'].map(noBorder).join('') +
    '</w:tblBorders>' +
    '</w:tblPr>' +
    `<w:tblGrid><w:gridCol w:w="${frameWidth}"/></w:tblGrid>` +
    '<w:tr><w:trPr><w:cantSplit/></w:trPr>' +
    `<w:tc><w:tcPr><w:tcW w:w="${frameWidth}" w:type="dxa"/>` +
    SOURCE_CELL_MARGINS +
    '</w:tcPr>' +
    content +
    '</w:tc></w:tr>' +
    '</w:tbl>';

  return table + paragraph({ styleId: STYLE_IDS.Body, runs: '' });
}

/**
 * A picture or diagram wider than the frame's inside, scaled down to it, as the preview's
 * `max-width: 100%` draws it: a fixed table cell cuts off what overhangs (k-0830). One that
 * fits is untouched.
 */
function withinFrame<N extends { widthPx: number; heightPx: number }>(node: N, frameWidth: number): N {
  const room = Math.floor((frameWidth - 2 * SOURCE_CELL_MARGIN_TWIPS) / TWIPS_PER_PX);
  if (node.widthPx <= room || room < 1) return node;
  return { ...node, widthPx: room, heightPx: Math.max(1, Math.round((node.heightPx * room) / node.widthPx)) };
}

/**
 * How much of the content width a table inside a source panel may take, after the
 * frame's own cell margins. The reference indents its inner table clear of the frame.
 */
const SOURCE_BODY_SHARE = 0.94;

/** Breathing room inside the frame, so the body does not touch the rule. */
const SOURCE_CELL_MARGIN_TWIPS = 113;
const SOURCE_CELL_MARGINS =
  '<w:tcMar>' +
  // One template: the build's minifier drops the end of a constant one with another added after it
  // (`scripts/check-minify.mjs`), and Word could not open the file.
  `<w:top w:w="${SOURCE_CELL_MARGIN_TWIPS}" w:type="dxa"/><w:left w:w="${SOURCE_CELL_MARGIN_TWIPS}" w:type="dxa"/><w:bottom w:w="${SOURCE_CELL_MARGIN_TWIPS}" w:type="dxa"/><w:right w:w="${SOURCE_CELL_MARGIN_TWIPS}" w:type="dxa"/>` +
  '</w:tcMar>';

/** A diagram: its pre-rendered PNG, emitted through the one picture path. */
function diagramNodeXml(node: DiagramNode, context: BodyContext): string {
  const src = context.diagramSrc?.(node.blockId);
  if (!src) return '';
  return pictureXml({ ...node, src }, context);
}

export function renderNodeXml(node: RenderNode, context: BodyContext): string {
  switch (node.kind) {
    case 'text':
      return textNodeXml(node, context);
    case 'table':
      return tableNodeXml(node, context);
    case 'columns':
      return columnsNodeXml(node, context);
    case 'image':
      return imageNodeXml(node, context);
    case 'diagram':
      return diagramNodeXml(node, context);
    case 'answerGraph':
      return answerGraphXml(node, context);
    case 'figureRow':
      return figureRowXml(node, context);
    case 'optionRow':
      return optionRowXml(node, context);
    case 'source':
      return sourceXml(node, context);
    case 'pageBreak':
      return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    case 'spacer':
      // An empty paragraph whose exact-height line gives the requested gap. Using
      // `w:line`/`exact` rather than a run of blank paragraphs keeps the space stable
      // at any font size.
      //
      // It carries the Body style like every other paragraph — the gap is expressed by
      // the height override alone. Without a `w:pStyle` it would inherit whatever style
      // Word considers current, which is both a restyling hazard and a break in the
      // "every paragraph is attached to a named style" invariant (§7.3).
      return (
        '<w:p><w:pPr>' +
        `<w:pStyle w:val="${STYLE_IDS.Body}"/>` +
        `<w:spacing w:line="${Math.max(1, Math.round(node.heightPt * 20))}" w:lineRule="exact"/>` +
        '</w:pPr></w:p>'
      );
    case 'divider':
      // A bottom-bordered empty paragraph is how Word itself draws a horizontal rule.
      return (
        '<w:p><w:pPr><w:pBdr>' +
        '<w:bottom w:val="single" w:sz="6" w:space="1" w:color="808080"/>' +
        '</w:pBdr></w:pPr></w:p>'
      );
    case 'answerLines':
      // One bottom-bordered paragraph per writing line, so the teacher gets real
      // ruled lines that survive editing in Word rather than a row of underscores.
      //
      // The rule and the writing height come from the `Answer Line` style, so these
      // paragraphs carry no direct formatting at all — Word marks a directly
      // formatted paragraph in the left margin, and a block of forty read as editing
      // chrome rather than as a page to write on.
      //
      // The style declares both `w:between` and `w:bottom`. Word *collapses*
      // consecutive paragraphs sharing one border set into a single bordered block,
      // drawing the bottom rule once — under the last paragraph — so N ruled lines
      // printed as one. `w:between` is the border drawn at every interior boundary of
      // such a group, which is precisely one rule per line.
      return Array.from(
        { length: Math.max(1, node.lines) },
        () => `<w:p><w:pPr><w:pStyle w:val="${ANSWER_LINE_STYLE_ID}"/></w:pPr></w:p>`,
      ).join('');
    case 'answerSpace': {
      // The QAB's dotted line, the reference booklet's own mechanism: a dotted
      // underline drawn over a single right-aligned tab, one paragraph per line. The
      // underline and the exact pitch live in the `Answer Space Line` style; only the
      // tab stop is per-paragraph, because it sits at the live content width (the
      // reference's own 9300 is nothing but *its* content width) and must follow the
      // document's paper and margins.
      //
      // The tab run restates `w:u` even though the style already declares it: Word
      // underlines a tab only when the *run* wearing it is underlined — the style
      // alone dots nothing, which is invisible in the XML and obvious on the page.
      const dotted =
        '<w:p><w:pPr>' +
        `<w:pStyle w:val="${LQ_ANSWER_LINE_STYLE_ID}"/>` +
        `<w:tabs><w:tab w:val="right" w:pos="${context.contentWidth}"/></w:tabs>` +
        '</w:pPr>' +
        '<w:r><w:rPr><w:u w:val="dotted"/></w:rPr><w:tab/></w:r>' +
        '</w:p>';
      return Array.from({ length: Math.max(1, node.lines) }, () => dotted).join('');
    }
    default:
      return '';
  }
}

export { paragraph, richTextRuns };

/**
 * The cover as a two-column Word section: `w:cols w:equalWidth="0"` carried by a
 * `sectPr` in the last cover paragraph (the section a paragraph *ends*), a
 * `w:br w:type="column"` moving to the right column (columns are a flow — order of
 * emission is placement), and a `nextPage` break returning the body to one column on
 * the next sheet.
 */
export function coverXml(
  cover: CoverRenderNode,
  context: BodyContext,
  /**
   * The document's `w:pgSz` + `w:pgMar`, restated verbatim (§ `pageGeometryXml`). A
   * `sectPr` that omits them gets Word's application default — Letter on a US-locale
   * install — so the cover printed on a different paper size than the body it fronts.
   */
  sectionGeometry: string,
  /**
   * A `<w:footerReference/>` naming the cover's own footer part, or ''. The foot block
   * prints there, not in the flow — a footer is what pins it to the bottom of the page
   * whatever the columns above it do, which is the reference's own mechanism
   * (its authority lines and paper code are `footer1.xml`, not body paragraphs).
   */
  footerRef: string,
): string {
  const chunks: string[] = [];

  const region = (nodes: RenderNode[]) => {
    for (const node of nodes) chunks.push(renderNodeXml(node, context));
  };

  // ---- left column -------------------------------------------------------
  /*
   * The corner block **floats**; it is not in the text flow.
   *
   * The reference anchors a `wgp` group at (-0.65in, -0.25in) — outside the text column,
   * in the page's top-left corner — holding a textbox of the code lines and the diagonal
   * beside it. That position is the point of the block: it hangs off the corner of the
   * sheet, above and left of where any paragraph could start.
   *
   * Emitting the lines as ordinary paragraphs (which this did first) put them *in* the
   * column, so they pushed the identity lines down the page and could never reach the
   * corner. One anchored group reproduces it and costs the flow nothing.
   */
  if (cover.corner.length > 0) {
    chunks.push(cornerGroupXml(cover, context));
    /*
     * Headroom for the floated block.
     *
     * A `wrapNone` anchor reserves no space, which is the point — but it also means the
     * flow starts at the top of the column and the identity lines print *through* the
     * corner block. The reference leaves the same room with blank paragraphs (its cover
     * has eight before the authority lines). Sized to the group's own height so the two
     * always agree.
     */
    for (let i = 0; i < CORNER_CLEARANCE_LINES; i += 1) chunks.push(blankParagraph(context));
  }

  // The gap between the head and INSTRUCTIONS is the last head line's own `gapAfter`
  // (six blanks in the reference), already in the IR — a structural blank here doubled
  // it, and doubled it differently from the preview's CSS margin.
  region(cover.head);

  region(cover.instructions);
  if (cover.examinerGrid?.placement === 'main') chunks.push(examinerGridXml(cover.examinerGrid, context));

  // ---- right column ------------------------------------------------------
  if (cover.panel.present) {
    // The column break is what puts the panel on the right; nothing else can.
    chunks.push('<w:p><w:r><w:br w:type="column"/></w:r></w:p>');
    // The rule dividing the two columns, drawn as a shape (§ `coverRuleXml`).
    chunks.push(coverRuleXml(cover, context));
    if (cover.panel.note) {
      // A bordered single-cell table is how a framed note is drawn — the same `box`
      // treatment a stimulus gets, so it needs no new vocabulary.
      chunks.push(framedNoteXml(cover.panel.note, context, cover.columns.right));
      chunks.push(blankParagraph(context));
    }
    if (cover.panel.fieldLabel || cover.panel.boxes > 0) {
      chunks.push(panelBoxesXml(cover.panel, context));
    }
    if (cover.examinerGrid?.placement === 'panel') {
      chunks.push(examinerGridXml(cover.examinerGrid, context));
    }
  }

  /*
   * `w:type="nextPage"`: the section break IS the page transition. `continuous` plus
   * a separate page break stacked and left a blank sheet 2; relying on the column
   * change to force the transition works only while the counts differ, so the intent
   * is stated here.
   */
  const columns =
    `<w:cols w:num="2" w:equalWidth="0" w:space="${cover.columns.gap}">` +
    `<w:col w:w="${cover.columns.left}" w:space="${cover.columns.gap}"/>` +
    `<w:col w:w="${cover.columns.right}"/>` +
    '</w:cols>';

  // Children in schema order: references, type, pgSz, pgMar, cols.
  chunks.push(
    '<w:p><w:pPr><w:sectPr>' +
      footerRef +
      '<w:type w:val="nextPage"/>' +
      sectionGeometry +
      (cover.panel.present ? columns : '<w:cols w:space="708"/>') +
      '</w:sectPr></w:pPr></w:p>',
  );

  return chunks.join('');
}

/** The boxed foot note's width — sized from the reference's own box (~2.2in). */
const COVER_FOOT_NOTE_WIDTH = 3200;

/**
 * The cover footer's body: the foot lines, and beside them the boxed note when there
 * is one (the reference's P1 places its "not to be taken away" box bottom-right, level
 * with the authority lines).
 *
 * A one-row borderless table is what puts the two side by side inside a footer — the
 * `ColumnsNode` tab-stop mechanism cannot hold a multi-line bordered box, and a footer
 * is not a numbered list item, so the "never a table" rule for rows does not bind here.
 * Only the note's own cell draws a frame.
 */
export function coverFooterBodyXml(cover: CoverRenderNode, context: BodyContext): string {
  const lines = cover.foot.map((node) => renderNodeXml(node, context)).join('');
  if (!cover.footNote) return lines || blankParagraph(context);

  const leftWidth = Math.max(0, context.contentWidth - COVER_FOOT_NOTE_WIDTH);
  const note = renderNodeXml(cover.footNote, context);
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${context.contentWidth}" w:type="dxa"/>` +
    '<w:tblBorders>' +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
      .map((edge) => `<w:${edge} w:val="none" w:sz="0" w:space="0" w:color="auto"/>`)
      .join('') +
    '</w:tblBorders>' +
    '<w:tblLayout w:type="fixed"/></w:tblPr>' +
    '<w:tr>' +
    `<w:tc><w:tcPr><w:tcW w:w="${leftWidth}" w:type="dxa"/><w:vAlign w:val="bottom"/></w:tcPr>` +
    (lines || blankParagraph(context)) +
    '</w:tc>' +
    `<w:tc><w:tcPr><w:tcW w:w="${COVER_FOOT_NOTE_WIDTH}" w:type="dxa"/>` +
    '<w:tcBorders>' +
    ['top', 'left', 'bottom', 'right']
      .map((edge) => `<w:${edge} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`)
      .join('') +
    '</w:tcBorders><w:vAlign w:val="bottom"/></w:tcPr>' +
    note +
    '</w:tc></w:tr></w:tbl>' +
    // Word requires a paragraph after a table, even at the end of a footer part.
    blankParagraph(context)
  );
}

/** An empty paragraph on the page's own line box — the one way to open vertical air. */
function blankParagraph(context: BodyContext): string {
  return renderNodeXml({ kind: 'text', style: 'Body', text: { en: [], zh: [] } }, context);
}

/**
 * A framed note: one bordered cell, the `box` treatment a boxed stimulus already uses.
 *
 * Width is **pinned to the column**, not `auto`. A table inside a Word column still
 * measures itself against the section's full text width unless told otherwise, so `auto`
 * drew a frame that ran off the right edge of the page.
 */
function framedNoteXml(note: RenderNode, context: BodyContext, columnWidth: number): string {
  // Inset by the panel indent and held to the reference's minimum height — this box is
  // the structural slot its barcode box occupies, and at text height it read as a
  // caption rather than as a panel.
  const width = columnWidth - COVER_PANEL.indent;
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/>` +
    `<w:tblInd w:w="${COVER_PANEL.indent}" w:type="dxa"/>` +
    '<w:tblLayout w:type="fixed"/>' +
    '<w:tblBorders>' +
    ['top', 'left', 'bottom', 'right']
      .map((edge) => `<w:${edge} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`)
      .join('') +
    '</w:tblBorders></w:tblPr>' +
    `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${COVER_PANEL.noteMinHeight}"/></w:trPr>` +
    `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>` +
    renderNodeXml(note, context) +
    '</w:tc></w:tr></w:tbl>' +
    // Word requires a paragraph after a table, or the next one merges into it.
    blankParagraph(context)
  );
}

/**
 * The label and its row of write-in boxes.
 *
 * A real table, unlike everything else on the cover: the boxes are *cells with borders*,
 * which is the one thing tab stops cannot draw.
 */
function panelBoxesXml(panel: CoverPanelRender, context: BodyContext): string {
  if (panel.boxes <= 0) {
    return panel.fieldLabel ? renderNodeXml(panel.fieldLabel, context) : '';
  }

  // The reference's own grid: label cell 1558, write-in cells 290 wide in a 504-high
  // exact row, the table indented 340 into the column (§ `COVER_PANEL`).
  const label = panel.fieldLabel
    ? `<w:tc><w:tcPr><w:tcW w:w="${COVER_PANEL.labelWidth}" w:type="dxa"/><w:tcBorders>` +
      ['top', 'left', 'bottom', 'right']
        .map((edge) => `<w:${edge} w:val="nil"/>`)
        .join('') +
      '</w:tcBorders></w:tcPr>' +
      renderNodeXml(panel.fieldLabel, context) +
      '</w:tc>'
    : '';

  const boxes = Array.from({ length: panel.boxes })
    .map(
      () =>
        `<w:tc><w:tcPr><w:tcW w:w="${COVER_PANEL.boxWidth}" w:type="dxa"/></w:tcPr>` +
        blankParagraph(context) +
        '</w:tc>',
    )
    .join('');

  const width =
    (panel.fieldLabel ? COVER_PANEL.labelWidth : 0) + panel.boxes * COVER_PANEL.boxWidth;

  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/>` +
    `<w:tblInd w:w="${COVER_PANEL.indent}" w:type="dxa"/>` +
    '<w:tblBorders>' +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
      .map((edge) => `<w:${edge} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`)
      .join('') +
    '</w:tblBorders>' +
    '<w:tblLayout w:type="fixed"/></w:tblPr>' +
    `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:hRule="exact" w:val="${COVER_PANEL.boxHeight}"/></w:trPr>` +
    `${label}${boxes}</w:tr></w:tbl>` +
    blankParagraph(context)
  );
}

/**
 * The "For examiner's use" grid (§ `CoverGridRender`): its heading, then one ruled
 * table per band at the IR's own twip widths, each followed by the blank paragraph Word
 * requires after a table — which is also the air between two bands — except where the
 * IR says the last band needs none (`CoverGridRender.trailingBlank`).
 *
 * A real table for the reason the candidate boxes are one: the boxes are cells with
 * borders. Rows are `atLeast`, never `exact`, so a label that needs more room grows
 * the row rather than being clipped.
 */
function examinerGridXml(grid: CoverGridRender, context: BodyContext): string {
  const heading = grid.heading.map((node) => renderNodeXml(node, context)).join('');
  const margin = COVER_GRID.cellMargin;
  const bands = grid.bands.map((band, bandIndex) => {
    const width = band.columns.reduce((sum, value) => sum + value, 0);
    const rows = band.rows
      .map(
        (row) =>
          `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${row.height}" w:hRule="atLeast"/></w:trPr>` +
          row.cells
            .map(
              (cell, index) =>
                `<w:tc><w:tcPr><w:tcW w:w="${band.columns[index]}" w:type="dxa"/>` +
                '<w:vAlign w:val="center"/></w:tcPr>' +
                renderNodeXml(cell, context) +
                '</w:tc>',
            )
            .join('') +
          '</w:tr>',
      )
      .join('');
    return (
      '<w:tbl><w:tblPr>' +
      `<w:tblW w:w="${width}" w:type="dxa"/>` +
      (grid.indent > 0 ? `<w:tblInd w:w="${grid.indent}" w:type="dxa"/>` : '') +
      '<w:tblBorders>' +
      ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
        .map((edge) => `<w:${edge} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`)
        .join('') +
      '</w:tblBorders>' +
      '<w:tblLayout w:type="fixed"/>' +
      '<w:tblCellMar>' +
      `<w:left w:w="${margin}" w:type="dxa"/><w:right w:w="${margin}" w:type="dxa"/>` +
      '</w:tblCellMar>' +
      '</w:tblPr>' +
      '<w:tblGrid>' +
      band.columns.map((value) => `<w:gridCol w:w="${value}"/>`).join('') +
      '</w:tblGrid>' +
      rows +
      '</w:tbl>' +
      (grid.trailingBlank || bandIndex < grid.bands.length - 1 ? blankParagraph(context) : '')
    );
  });
  return heading + bands.join('');
}

/**
 * Blank lines reserving room for the floated corner block.
 *
 * The group is 1.72in tall and hangs 0.25in above the text, so ~1.5in of it overlaps the
 * column — nine 12pt lines. Expressed in lines rather than a spacing value because the
 * page runs on a fixed line box and separation costs a line (§ one fixed line).
 */
const CORNER_CLEARANCE_LINES = 9;

/** EMU per twip: 914400 EMU per inch, 1440 twips per inch. */
const EMU_PER_TWIP = 635;

/**
 * The vertical rule dividing a cover's two columns: an anchored
 * `prstGeom prst="line"` connector, zero width by full page height, 1.5pt
 * (`a:ln w="19050"`), just left of the right column. Not `w:cols w:sep` (hairline at
 * Word's chosen position), `w:pgBorders` (frames the sheet) or `w:pBdr` (follows one
 * paragraph) — a shape is the only mechanism with a chosen weight down a column's
 * full height. The preview draws a `border-left` in the same place.
 */
function coverRuleXml(cover: CoverRenderNode, context: BodyContext): string {
  // Full text height: the page's own height less its margins is not known here, so the
  // reference's own 8.81in is the height a cover rule runs to.
  const heightEmu = 8058150;
  // Half the gap, so the rule sits midway between the columns rather than against either.
  const offsetEmu = Math.round((cover.columns.gap / 2) * EMU_PER_TWIP);

  return lineShapeXml(context, {
    x: -offsetEmu,
    y: 0,
    cx: 0,
    cy: heightEmu,
    // 19050 EMU = 1.5pt, the reference's own weight for the column divider.
    weight: 19050,
    name: 'Cover rule',
  });
}

/**
 * The corner code block: one floating `wpg:wgp` group (anchor −0.65in/−0.25in,
 * `chExt` 2725×2710) holding the code-lines textbox (`off 0,312 ext 1520×1350`,
 * noFill, no outline — a positioning device) and the diagonal (full child space).
 * A group, not two anchors: the diagonal is positioned relative to the text it
 * crosses, and moving the block must carry both.
 */
function cornerGroupXml(cover: CoverRenderNode, context: BodyContext): string {
  const id = context.nextDrawingId();
  // The reference's own extents, so the block sits where its does.
  const groupW = 1730375;
  const groupH = 1720850;
  const childW = 2725;
  const childH = 2710;

  const lines = cover.corner
    .map((node) => renderNodeXml(node, context))
    .join('');

  const textBox =
    '<wps:wsp><wps:cNvPr id="' +
    (id + 1) +
    '" name="Corner text"/><wps:cNvSpPr txBox="1"/>' +
    '<wps:spPr bwMode="auto">' +
    /*
     * The reference's own box: (0,312), 1520×1350 of the 2725-wide child space (~1.06in).
     * It once took 1900 because 18pt code lines wrapped at 1520 — but the reference sets
     * its corner block at the body size (11pt Arial bold), and at that size "2025-26"
     * and "PAPER 1" fit the reference's own width. The generator now matches
     * (§ `createCoverPage`), so the box does too, and the diagonal can span the full
     * group as the reference's does.
     */
    `<a:xfrm><a:off x="0" y="312"/><a:ext cx="1520" cy="1350"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
    // Invisible: the box positions the text, it is not itself drawn.
    '<a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr>' +
    `<wps:txbx><w:txbxContent>${lines}</w:txbxContent></wps:txbx>` +
    '<wps:bodyPr rot="0" vert="horz" wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" ' +
    'anchor="t" anchorCtr="0"><a:noAutofit/></wps:bodyPr></wps:wsp>';

  const diagonal = cover.cornerRule
    ? '<wps:wsp><wps:cNvPr id="' +
      (id + 2) +
      '" name="Corner rule"/><wps:cNvCnPr/>' +
      '<wps:spPr bwMode="auto">' +
      /*
       * Bottom-left to top-right, which takes **`flipV`**.
       *
       * A DrawingML `line` runs from its box's top-left corner to the bottom-right; a
       * flip in either axis mirrors that into the other diagonal. Which flag to use is
       * not worth reasoning about — it was settled by measuring both.
       *
       * Reference scan: as y goes 30 -> 130 (down the page), x goes 222 -> 122 (left).
       * `flipV` export: as y goes 140 -> 220, x goes 304 -> 231. Same direction, so
       * `flipV` is the one. (`flipH` produced the mirror image, which is what shipped
       * once and read as a backslash.)
       */
      // The reference's own span: the full child space, corner to corner. At the body
      // size the code lines occupy only the upper-left of the square, so the diagonal
      // clears them — it was a short stroke beside the text only while the text was
      // 18pt and left it no room. Its lower tail lands in the page margin, left of the
      // text column, so it cannot strike the identity lines either.
      `<a:xfrm flipV="1"><a:off x="0" y="0"/><a:ext cx="${childW}" cy="${childH}"/></a:xfrm>` +
      '<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:noFill/>' +
      // 38100 EMU = 3pt, twice the column rule's weight, as the reference has it.
      '<a:ln w="38100"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:round/></a:ln>' +
      '</wps:spPr><wps:bodyPr/></wps:wsp>'
    : '';

  return (
    `<w:p><w:pPr><w:pStyle w:val="${STYLE_IDS.Body}"/>` +
    '<w:spacing w:line="20" w:lineRule="exact"/></w:pPr>' +
    '<w:r><w:drawing>' +
    '<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" ' +
    'relativeHeight="251633664" behindDoc="0" locked="0" layoutInCell="0" allowOverlap="1">' +
    '<wp:simplePos x="0" y="0"/>' +
    // Outside the text column, in the corner of the sheet — the whole point of the block.
    '<wp:positionH relativeFrom="column"><wp:posOffset>-591185</wp:posOffset></wp:positionH>' +
    '<wp:positionV relativeFrom="paragraph"><wp:posOffset>-230505</wp:posOffset></wp:positionV>' +
    `<wp:extent cx="${groupW}" cy="${groupH}"/>` +
    '<wp:effectExtent l="19050" t="19050" r="22225" b="31750"/><wp:wrapNone/>' +
    `<wp:docPr id="${id}" name="Corner block ${id}"/>` +
    '<wp:cNvGraphicFramePr/>' +
    '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup">' +
    '<wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr bwMode="auto">' +
    `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${groupW}" cy="${groupH}"/>` +
    `<a:chOff x="0" y="0"/><a:chExt cx="${childW}" cy="${childH}"/></a:xfrm></wpg:grpSpPr>` +
    textBox +
    diagonal +
    '</wpg:wgp>' +
    '</a:graphicData></a:graphic></wp:anchor>' +
    '</w:drawing></w:r></w:p>'
  );
}

/**
 * One straight line, as an anchored DrawingML shape.
 *
 * The cover's two rules — the column divider and the corner diagonal — are both lines of
 * a chosen weight at a chosen place, which is the one thing Word's border vocabulary
 * cannot express (§ `coverRuleXml`). A shape carries **no relationship**, unlike an
 * image, so an incorrect one prints wrong rather than making Word report the whole file
 * as needing repair.
 */
function lineShapeXml(
  context: BodyContext,
  shape: {
    x: number;
    y: number;
    cx: number;
    cy: number;
    weight: number;
    flipH?: boolean;
    name: string;
  },
): string {
  const id = context.nextDrawingId();
  return (
    `<w:p><w:pPr><w:pStyle w:val="${STYLE_IDS.Body}"/>` +
    '<w:spacing w:line="20" w:lineRule="exact"/></w:pPr>' +
    '<w:r><w:drawing>' +
    '<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" ' +
    'relativeHeight="251634688" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
    '<wp:simplePos x="0" y="0"/>' +
    `<wp:positionH relativeFrom="column"><wp:posOffset>${shape.x}</wp:posOffset></wp:positionH>` +
    `<wp:positionV relativeFrom="paragraph"><wp:posOffset>${shape.y}</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="${shape.cx}" cy="${shape.cy}"/>` +
    '<wp:effectExtent l="0" t="0" r="19050" b="19050"/><wp:wrapNone/>' +
    `<wp:docPr id="${id}" name="${shape.name} ${id}"/>` +
    '<wp:cNvGraphicFramePr><a:graphicFrameLocks/></wp:cNvGraphicFramePr>' +
    '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' +
    '<wps:wsp><wps:cNvCnPr/><wps:spPr bwMode="auto">' +
    `<a:xfrm${shape.flipH ? ' flipH="1"' : ''}>` +
    `<a:off x="0" y="0"/><a:ext cx="${shape.cx}" cy="${shape.cy}"/></a:xfrm>` +
    '<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:noFill/>' +
    `<a:ln w="${shape.weight}"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:round/></a:ln>` +
    '</wps:spPr><wps:bodyPr/></wps:wsp>' +
    '</a:graphicData></a:graphic></wp:anchor>' +
    '</w:drawing></w:r></w:p>'
  );
}
