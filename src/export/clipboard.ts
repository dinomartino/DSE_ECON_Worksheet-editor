import { plainValue } from '@/model/safeValues';
import { plain, runLines } from '@/model/text';
import { figureLabelIndent, withLabelsAtFigure } from '@/render/figureLabel';
import { hasFraction, linearFraction, textSegments } from '@/model/fraction';
import { cssFontFamilies } from '@/model/fonts';
import { contentWidth, DEFAULT_PAGE_SETUP, pageSetupOf, twipsToPt } from '@/model/page';
import { answerGraphBox } from '@/render/answerGraph';
import type {
  BiText,
  InlineRun,
  LanguageMode,
  OutputMode,
  TabLeader,
  TextFormat,
  Worksheet,
} from '@/model/types';
import { cleanTabStops } from '@/model/tabStops';
import { documentShape } from '@/model/documentShape';
import { DEFAULT_LIST_INDENTS, listIndentScheme, type ListIndentScheme } from '@/model/numbering';
import {
  bandCellHasPageNumber,
  bandCellPieces,
  bandCellSides,
  bandZones,
  BLANK_LINE_PT,
  trailLabel,
  type ColumnsNode,
  type EditTarget,
  type RenderNode,
  type TextNode,
} from '@/render/ir';
import { spacedLineTwips } from '@/render/lineBox';
import { renderWorksheet } from '@/render/worksheet';
import type { DiagramImageMap } from './diagramImage';
import { answerColourCss } from '@/model/answerColour';

/**
 * Clipboard "Copy for Word" (§7.7).
 *
 * Consumes the same render IR as the .docx exporter, so content, ordering and
 * teacher-only filtering match exactly. Clipboard HTML cannot carry Word numbering
 * definitions, so numbering is written as literal text here — the PRD explicitly
 * accepts that, with the .docx remaining the fidelity gold standard.
 */

/**
 * The empty paragraph the `.docx` writes after every table, figure row and option grid
 * (Word requires one) and the preview draws as a 12pt line: without it a paste, the 題庫's and
 * the Past paper bank's cards set the next line flush on the table (user u-7gdr).
 */
const AFTER_TABLE = `<p style="height:${BLANK_LINE_PT}pt;margin:0">&nbsp;</p>`;

/** Where a page break element stood, for the start screen's card to cut its first page at. */
export const CLIPBOARD_PAGE_BREAK = '<!--page-break-->';

/**
 * A teacher's own page break, as Word writes one in its HTML: Word pastes it as an
 * ordinary page break character (Ctrl+Enter's), not a paragraph's "Page break before",
 * which Word marks with a black square.
 */
export const CLIPBOARD_MANUAL_BREAK = "<br clear=all style='page-break-before:always'>";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** One run as HTML (escaped text with its marks and per-run formatting). */
function runHtml(runItem: InlineRun): string {
  // A hard line break (Shift+Enter, stored as `\n`) has to become a real `<br/>`:
  // a literal newline is whitespace in HTML and would paste as a space.
  // Escaped first, so the tag inserted here is the only markup in the output.
  // A tab as Word's HTML spells one (`TAB_HTML`); left raw, the paste collapses it
  // to a space.
  let html = runLines(escapeHtml(runItem.text)).join('<br/>').replace(/\t/g, TAB_HTML);
  if (runItem.vertAlign === 'superscript') return `<sup>${html}</sup>`;
  if (runItem.vertAlign === 'subscript') return `<sub>${html}</sub>`;
  if (runItem.bold) html = `<b>${html}</b>`;
  if (runItem.italic) html = `<i>${html}</i>`;
  if (runItem.underline) html = `<u>${html}</u>`;
  // A run's own size, colour and font, matching `richTextRuns` in the .docx
  // backend — pasting into Word must carry the same per-run formatting the
  // exported file would.
  const styles: string[] = [];
  if (runItem.fontSize !== undefined) styles.push(`font-size:${plainValue(runItem.fontSize)}pt;`);
  if (runItem.color) styles.push(`color:#${plainValue(runItem.color)};`);
  if (runItem.fonts) {
    styles.push(`font-family:${cssFontFamilies(runItem.fonts, "'", ',')};`);
  }
  if (styles.length) html = `<span style="${styles.join('')}">${html}</span>`;
  return html;
}

/** A stacked fraction (k-0479) as an inline block: numerator over a rule over denominator. */
const FRACTION_BOX = 'display:inline-block;vertical-align:middle;text-align:center';

function runsHtml(runs: BiText['en']): string {
  if (!hasFraction(runs)) return runs.map(runHtml).join('');
  return textSegments(runs)
    .map((segment) =>
      segment.kind === 'runs'
        ? segment.runs.map(runHtml).join('')
        : `<span style="${FRACTION_BOX}"><span style="display:block;border-bottom:1px solid currentColor;padding:0 2px">${segment.num.map(runHtml).join('')}</span>` +
          `<span style="display:block;padding:0 2px">${segment.den.map(runHtml).join('')}</span></span>`,
    )
    .join('');
}

/** `plain()` for text/plain output: a fraction reads "ΔQ/Q" rather than "ΔQ⁄Q". */
function linearText(runs: BiText['en']): string {
  if (!hasFraction(runs)) return plain(runs);
  return textSegments(runs)
    .map((segment) => (segment.kind === 'runs' ? plain(segment.runs) : linearFraction(plain(segment.num), plain(segment.den))))
    .join('');
}

export function richHtml(text: BiText | undefined, language: LanguageMode): string {
  if (!text) return '';
  const side = runsHtml;

  if (language === 'en') return side(text.en);
  if (language === 'zh') return side(text.zh);

  const en = text.en.length ? side(text.en) : '';
  const zh = text.zh.length ? side(text.zh) : '';
  return en && zh ? `${en}<br/>${zh}` : en || zh;
}

/**
 * Where the `Marking Scheme` style's colour goes in the HTML below: every way out
 * (`worksheetClipboardHtml`, `questionClipboardNodes`) swaps it for the document's answer
 * colour (u-7vm4, `model/answerColour.ts`), so a paste prints answers as the page does.
 */
const ANSWER_COLOUR_TOKEN = '#ANSWER-COLOUR';

function withAnswerColour(html: string, worksheet: Worksheet): string {
  return html.replaceAll(ANSWER_COLOUR_TOKEN, answerColourCss(worksheet));
}

/** Inline styles per node style; Word's HTML paste honours these. */
const NODE_CSS: Record<string, string> = {
  'Worksheet Title': 'font-size:16pt;font-weight:bold;text-align:center;',
  Instructions: 'font-style:italic;',
  'Section Heading': 'font-size:14pt;font-weight:bold;',
  'Question Stem': '',
  Statement: 'margin-left:24pt;',
  'MCQ Option': 'margin-left:24pt;',
  'Sub-question': 'margin-left:24pt;',
  'Sub-sub-question': 'margin-left:48pt;',
  Marks: 'text-align:right;',
  'Table Caption': 'font-size:10pt;font-style:italic;text-align:center;',
  'Image Caption': 'font-size:10pt;font-style:italic;text-align:center;',
  Answer: 'font-weight:bold;color:#C00000;',
  // A token, made the document's answer colour by `withAnswerColour` at each way out.
  'Marking Scheme': `color:${ANSWER_COLOUR_TOKEN};margin-left:18pt;`,
  Body: '',
};

/** Shown once in bilingual mode, in English (§ `marksRuns` in the .docx exporter). */
function marksLabel(marks: number, language: LanguageMode): string {
  const en = `(${marks} ${marks === 1 ? 'mark' : 'marks'})`;
  return language === 'zh' ? `（${marks}分）` : en;
}

/** The right-hand label: the marks, else a scheme's `trail` (§ `TextNode.trail`). */
function textNodeLabel(node: TextNode, language: LanguageMode): string {
  if (node.marks !== undefined) return marksLabel(node.marks, language);
  return node.trail ? trailLabel(node.trail, language) : '';
}

/** Word's HTML names for a tab leader, as its own copied HTML writes them. */
const CSS_LEADER: Record<TabLeader, string> = { dot: 'dotted', hyphen: 'dashed', underscore: 'lined' };

/** Per-element overrides as inline CSS, mirroring the docx direct formatting. */
export function formatCss(format: TextFormat | undefined): string {
  if (!format) return '';
  const parts: string[] = [];
  if (format.fontSize !== undefined) parts.push(`font-size:${plainValue(format.fontSize)}pt;`);
  if (format.bold !== undefined) parts.push(`font-weight:${format.bold ? 'bold' : 'normal'};`);
  if (format.italic !== undefined) parts.push(`font-style:${format.italic ? 'italic' : 'normal'};`);
  if (format.underline !== undefined)
    parts.push(`text-decoration:${format.underline ? 'underline' : 'none'};`);
  if (format.align) parts.push(`text-align:${plainValue(format.align)};`);
  if (format.color) parts.push(`color:#${plainValue(format.color)};`);
  if (format.spaceBefore !== undefined) parts.push(`margin-top:${plainValue(format.spaceBefore)}pt;`);
  if (format.spaceAfter !== undefined) parts.push(`margin-bottom:${plainValue(format.spaceAfter)}pt;`);
  if (format.fonts) parts.push(`font-family:${cssFontFamilies(format.fonts, "'", ',')},serif;`);
  const stops = cleanTabStops(format.tabStops);
  if (stops.length) {
    parts.push(
      `tab-stops:${stops
        .map((stop) => [stop.align === 'left' ? '' : stop.align, stop.leader ? CSS_LEADER[stop.leader] : '', `${twipsToPt(stop.pos)}pt`].filter(Boolean).join(' '))
        .join(' ')};`,
    );
  }
  return parts.join('');
}

/** A numbered paragraph's geometry in the document's scheme, as the `.docx` numbering states it. */
function listIndentOf(node: TextNode, indents: ListIndentScheme): { left: number; hanging: number } | undefined {
  const ref = node.listRef;
  if (!ref) return undefined;
  if (ref.definition === 'option') return indents.option;
  if (ref.definition === 'statement') return indents.statement;
  return indents.question[ref.level] ?? indents.question[0];
}

/**
 * A spaced line (`TextNode.lineSpacing`, k-0468) as Word's HTML writes an exact line:
 * the box the `.docx` states (`spacedLineTwips`), which Word keeps only with its
 * `mso-line-height-rule`. Nothing for a single-spaced paragraph, so its HTML is unchanged.
 */
function spacedLineCss(twips: number): string {
  return `line-height:${twips / 20}pt;mso-line-height-rule:exactly;`;
}

function textNodeHtml(node: TextNode, language: LanguageMode, fontCss: string, indents: ListIndentScheme = DEFAULT_LIST_INDENTS): string {
  /*
   * A numbered paragraph hangs as the `.docx` and the preview lay it out (§ `listIndentScheme`):
   * every line of its text, wrapped ones too, at `left`, the marker alone back in the gutter
   * (user u-7gdr: a long stem's second line fell back under its "3."). Its geometry is the
   * scheme's, never `node.indent` or the style's margin, as Word's numbering overrides both.
   * The marker sits in a box the hang's width (it grows, never overprints, if a marker is
   * wider); Word ignores the box and takes the tab span to the hanging indent instead.
   */
  const list = listIndentOf(node, indents);
  const geometry = list
    ? `margin-left:${list.left / 20}pt;text-indent:-${list.hanging / 20}pt;`
    : `${NODE_CSS[node.style] ?? ''}${node.indent ? `margin-left:${node.indent / 20}pt;` : ''}`;
  // Overrides come last so they win over the named style's defaults.
  const css = `${fontCss}${list ? (NODE_CSS[node.style] ?? '').replace(/margin-left:[^;]*;/g, '') : ''}${geometry}${
    node.marksColumn ? `padding-right:${node.marksColumn / 20}pt;` : ''
  }${formatCss(node.format)}${node.lineSpacing !== undefined ? spacedLineCss(spacedLineTwips(node.style, node.format?.fontSize, node.lineSpacing)) : ''}`;
  // Numbering becomes literal text, which is the accepted tradeoff for clipboard.
  const marker =
    node.listRef && list
      ? `<span style="display:inline-block;min-width:${list.hanging / 20}pt;text-indent:0">${escapeHtml(node.listRef.marker)}${TAB_HTML}</span>`
      : '';
  const body = richHtml(node.text, language);
  const label = textNodeLabel(node, language);
  // In a Marks column the label floats into the paragraph's right padding.
  const column = node.marksColumn ? `;margin-right:-${node.marksColumn / 20}pt` : '';
  const marks = label ? `<span style="float:right${node.format?.bold ? ';font-weight:normal' : ''}${column}">${escapeHtml(label)}</span>` : '';
  // A label on its own line (`TextNode.trailOwnLine`) follows the text, after a break.
  if (label && node.trailOwnLine && node.marks === undefined) return `<p style="${css}">${marker}${body}<br>${marks}</p>`;
  return `<p style="${css}">${marks}${marker}${body}</p>`;
}

function nodeHtml(
  node: RenderNode,
  language: LanguageMode,
  fontCss: string,
  diagramImages: DiagramImageMap = new Map(),
  /** The live text column; only a graph answer space reads it (§ `answerGraphBox`). */
  textWidthTwips: number = contentWidth(DEFAULT_PAGE_SETUP),
  /** The document's list geometry (§ `listIndentScheme`): the exam paper hangs its own. */
  indents: ListIndentScheme = DEFAULT_LIST_INDENTS,
): string {
  if (node.kind === 'text') return textNodeHtml(node, language, fontCss, indents);

  if (node.kind === 'answerGraph') {
    // Its PNG from the same pre-pass map, at the size the `.docx` places it; the
    // paragraph is the box's full height, so the paste keeps the room.
    const src = diagramImages.get(node.key);
    if (!src) return '';
    const box = answerGraphBox(node, textWidthTwips);
    return (
      `<p style="text-align:${node.widthShare < 1 ? 'center' : 'left'};margin:0;` +
      `line-height:${(box.boxHeightPx * 3) / 4}pt"><img src="${src}" width="${box.widthPx}" ` +
      `height="${box.imageHeightPx}" alt="Blank axes"/></p>`
    );
  }

  if (node.kind === 'table') {
    // An answer's table: its words and rules in the answer colour (k-0638), resolved from
    // the document where the HTML leaves this function (`withAnswerColour`).
    const rule = node.inAnswer ? ANSWER_COLOUR_TOKEN : '#000';
    const rows = node.rows
      .map((row, rowIndex) => {
        const cells = row
          .map((cell, cellIndex) => {
            if (cell.covered) return '';
            // Every cell is a plain `td`: uniform borders, no shading or bold of the
            // table's own, which is what an HKDSE table looks like (§tables). A `th` would also re-introduce
            // the browser's own bold-and-centred default on paste.
            //
            // Padding comes from the IR already resolved, so a row's or column's setting
            // reaches the clipboard as the same winner the `.docx` flattens onto `w:tcMar`.
            const pad = cell.padding;
            /*
             * A T-account's own edges (§`TableCellEdges`), resolved in the IR so this
             * paints the identical table the `.docx` and the preview draw. Every side is
             * stated, `none` included: a pasted table lands in a document with its own
             * table styling, and an unstated edge inherits it.
             */
            const edges = cell.edges;
            const style =
              (edges
                ? `border-top:${edges.top ? `1px solid ${rule}` : 'none'};` +
                  `border-left:${edges.left ? `1px solid ${rule}` : 'none'};` +
                  `border-bottom:${edges.bottom ? `1px solid ${rule}` : 'none'};` +
                  `border-right:${edges.right ? `1px solid ${rule}` : 'none'};`
                : // A boxed stimulus rules its frame only; the frame itself is on the
                  // `<table>` below, so the cells inside carry no rule of their own.
                  node.borders === 'box' || node.borders === 'none'
                  ? 'border:none;'
                  : `border:1px solid ${rule};`) +
              `padding:${twipsToPt(pad.top)}pt ${twipsToPt(pad.right)}pt ` +
              `${twipsToPt(pad.bottom)}pt ${twipsToPt(pad.left)}pt;` +
              // The "does not apply" slash, bottom-left to top-right as everywhere else
              // (§`TableCell.diagonal`). Word keeps a pasted background gradient, so this
              // survives the paste that matters.
              (cell.diagonal
                ? 'background-image:linear-gradient(to bottom right,transparent calc(50% - 0.5px),' +
                  `${rule} calc(50% - 0.5px),${rule} calc(50% + 0.5px),transparent calc(50% + 0.5px));`
                : '') +
              // A teacher's grey fill (`TableCell.shading`), as `w:shd` writes it.
              (cell.shading ? `background-color:#${plainValue(cell.shading)};` : '') +
              // `CellAlign` wins over a stored `format.align`, as `cellParagraph` writes it.
              `text-align:${plainValue(cell.align)};${cell.vAlign ? `vertical-align:${plainValue(cell.vAlign)};` : ''}` +
              // The cell's own colour, set below, wins over the answer's.
              (node.inAnswer && !cell.format?.color ? `color:${ANSWER_COLOUR_TOKEN};` : '') +
              formatCss(cell.format && { ...cell.format, align: undefined });
            const span =
              (cell.colSpan > 1 ? ` colspan="${plainValue(cell.colSpan)}"` : '') +
              (cell.rowSpan > 1 ? ` rowspan="${plainValue(cell.rowSpan)}"` : '');
            // A picture inside the cell prints under its words, centred — the boxed
            // stimulus that frames an extract and a photograph together.
            const cellImage = cell.image
              ? `<p style="text-align:center;margin:0"><img src="${escapeHtml(cell.image.src)}" ` +
                `width="${plainValue(cell.image.widthPx)}" height="${plainValue(cell.image.heightPx)}" ` +
                `alt="${escapeHtml(plain(cell.image.altText.en) || plain(cell.image.altText.zh) || 'Image')}"/></p>`
              : '';
            // A diagram's number at its picture's upper-left corner (k-0555, § `TableNodeCell.labelAtImage`):
            // left-aligned, indented to where the centred picture starts, as the `.docx` puts it.
            const labelIndent =
              cell.labelAtImage && cell.image
                ? figureLabelIndent(
                    node.columnWidths
                      .slice(cellIndex, cellIndex + cell.colSpan)
                      .reduce((sum, share) => sum + share * node.width * textWidthTwips, 0) -
                      pad.left -
                      pad.right,
                    cell.image.widthPx,
                  )
                : undefined;
            const label = richHtml(cell.text, language);
            const body =
              (labelIndent !== undefined && label
                ? `<p style="text-align:left;margin:0 0 0 ${twipsToPt(labelIndent)}pt">${label}</p>`
                : label || (cellImage ? '' : '&nbsp;')) + cellImage;
            return `<td style="${style}"${span}>${body}</td>`;
          })
          .join('');
        const minHeight = node.rowHeights[rowIndex];
        // A floor, matching `w:trHeight hRule="atLeast"`, so pasted content can still
        // grow the row rather than being clipped by it.
        const height =
          minHeight !== undefined ? ` style="height:${twipsToPt(minHeight)}pt"` : '';
        return `<tr${height}>${cells}</tr>`;
      });
    const caption = node.caption
      ? `<p style="${fontCss}${NODE_CSS['Table Caption']}">${richHtml(node.caption, language)}</p>`
      : '';
    // A `colgroup` carries the widths, which is what Word's paste path reads to set the
    // grid; percentages so the table keeps its proportions in whatever document it lands
    // in, since the clipboard deliberately carries no page setup of its own.
    const colgroup =
      '<colgroup>' +
      node.columnWidths
        .map((fraction) => `<col style="width:${(fraction * 100).toFixed(3)}%"/>`)
        .join('') +
      '</colgroup>';
    // The table's own box as a percentage and a left margin. Percentages rather than
    // absolute widths because the clipboard carries no page setup of its own, so the
    // table has to keep its proportions in whatever document it is pasted into.
    // Alignment rides as `auto` margins, the same shape the preview uses and the same
    // thing Word means by `w:jc` — placed from the column's edges rather than from a
    // stored offset. `indent` is already 0 for anything but `left`, so only one applies.
    const box =
      `width:${(node.width * 100).toFixed(3)}%;` +
      (node.align === 'center'
        ? 'margin-left:auto;margin-right:auto;'
        : node.align === 'right'
          ? 'margin-left:auto;margin-right:0;'
          : node.indent > 0
            ? `margin-left:${(node.indent * 100).toFixed(3)}%;`
            : '');
    // The frame of a boxed stimulus. On the table rather than on the edge cells, so it
    // stays one unbroken rectangle however the rows are merged or spanned.
    const frame = node.borders === 'box' ? `border:1px solid ${rule};` : '';
    // Heading rows go in a `thead`, which Word's paste turns into rows that repeat on
    // each page (`TableNode.headerRows`); a table without them is unchanged.
    const heading = node.headerRows ?? 0;
    const head = heading > 0 ? `<thead>${rows.slice(0, heading).join('')}</thead>` : '';
    const table =
      `<table style="border-collapse:collapse;${frame}${box}table-layout:fixed;${fontCss}">` +
      `${colgroup}${head}<tbody>${rows.slice(heading).join('')}</tbody></table>`;
    return (node.captionPlacement === 'above' ? caption + table : table + caption) + AFTER_TABLE;
  }

  if (node.kind === 'columns') return columnsHtml(node, language, fontCss, textWidthTwips);

  if (node.kind === 'spacer') {
    return `<p style="height:${node.heightPt}pt;margin:0">&nbsp;</p>`;
  }

  if (node.kind === 'divider') {
    return '<hr style="border:none;border-top:1px solid #808080"/>';
  }

  if (node.kind === 'answerLines') {
    return Array.from(
      { length: Math.max(1, node.lines) },
      () => `<p style="${fontCss}border-bottom:1px solid #A6A6A6;margin:0 0 12pt 0">&nbsp;</p>`,
    ).join('');
  }

  if (node.kind === 'answerSpace') {
    // The dotted QAB line. Clipboard HTML cannot carry a Word underline-over-tab, so a
    // dotted bottom border is the nearest paste-safe spelling; the pitch matches the
    // .docx's exact line box (§ LQ_LINE_PITCH_TWIPS: 442tw ≈ 22.1pt → ~10pt of body
    // plus the border leaves the same rhythm once margins collapse).
    return Array.from(
      { length: Math.max(1, node.lines) },
      () => `<p style="${fontCss}border-bottom:1px dotted #000000;margin:0 0 10pt 0">&nbsp;</p>`,
    ).join('');
  }

  if (node.kind === 'pageBreak') {
    // A copy has no pages of its own, so only the break a teacher put there travels, as
    // a page break character. A paragraph's `page-break-before` arrived in Word as
    // "Page break before", marked with a black square (§ `joinWithPageBreaks`).
    return CLIPBOARD_PAGE_BREAK + CLIPBOARD_MANUAL_BREAK;
  }

  if (node.kind === 'image' || node.kind === 'diagram') {
    // A diagram pastes as its rasterized PNG — one <img>, exactly like a picture — so
    // Word receives a single object rather than something it would have to reassemble.
    const src = node.kind === 'image' ? node.src : diagramImages.get(node.blockId);
    if (!src) return '';

    // A data: URI survives the paste into Word as an embedded image.
    const alt = escapeHtml(plain(node.altText.en) || plain(node.altText.zh) || 'Image');
    const picture =
      `<p style="text-align:${plainValue(node.align)}"><img src="${escapeHtml(src)}" width="${plainValue(node.widthPx)}" ` +
      `height="${plainValue(node.heightPx)}" alt="${alt}"/></p>`;

    // Only a picture has a caption beside it. A diagram's words are drawn inside its own
    // PNG, so it pastes as the image alone — there is nothing here that could arrive in
    // Word as a separate paragraph.
    if (node.kind === 'diagram') return picture;

    const caption = node.caption
      ? `<p style="${fontCss}${NODE_CSS['Image Caption']}">${richHtml(node.caption, language)}</p>`
      : '';
    return node.captionPlacement === 'above' ? caption + picture : picture + caption;
  }

  if (node.kind === 'source') {
    // A labelled source panel: a one-cell table, framed or not — the same shape the
    // .docx builds, and the only HTML that keeps a frame around mixed content when
    // pasted into Word.
    const body = node.nodes
      .map((child) => nodeHtml(child, language, fontCss, diagramImages))
      .join('');
    const frame = node.framed ? '1px solid #000' : 'none';
    // Lined up with its own label, not the page margin (§`SourceNode.indent`).
    const indent = node.indent ? `margin-left:${twipsToPt(node.indent)}pt;` : '';
    return (
      `<table style="border-collapse:collapse;border:${frame};${indent}">` +
      `<tr><td style="border:none;padding:6pt">${body}</td></tr></table>`
    );
  }

  if (node.kind === 'optionRow') {
    // A row of figure-bearing MCQ options: a borderless equal-cell table, top aligned
    // so the letters sit level — the same shape the .docx builds, and the only HTML
    // Word pastes side by side.
    // A text grid flows `perRow` cells to a row from its indent (§ `OptionRowNode.textGrid`).
    const grid = node.textGrid;
    const perRow = grid ? grid.perRow : Math.max(1, node.cells.length);
    const share = `${100 / perRow}%`;
    const cells = node.cells.map((cell, index) => {
      const gap = grid && index % perRow < perRow - 1 ? `padding-right:${grid.gap / 20}pt;` : '';
      return (
        `<td style="border:none;vertical-align:top;padding:0;${gap}width:${share}">` +
        // A figure grid's label starts at its figure's left edge (§ `OptionRowNode.figureLabels`).
        (node.figureLabels ? withLabelsAtFigure(cell, (textWidthTwips - (grid?.indent ?? 0)) / perRow) : cell)
          .map((child) => nodeHtml(child, language, fontCss, diagramImages))
          .join('') +
        '</td>'
      );
    });
    const rows: string[] = [];
    for (let start = 0; start < cells.length; start += perRow) {
      rows.push(`<tr>${cells.slice(start, start + perRow).join('')}</tr>`);
    }
    // Indented, a grid is stated in points: the text column less its indent.
    const box = grid
      ? `margin-left:${grid.indent / 20}pt;width:${(textWidthTwips - grid.indent) / 20}pt`
      : 'width:100%';
    return (
      `<table style="border-collapse:collapse;border:none;${box}">` +
      `${rows.join('')}</table>` +
      AFTER_TABLE
    );
  }

  if (node.kind === 'figureRow') {
    // A borderless two-cell layout table, vertically centred — the same shape the
    // .docx builds, because it is the only HTML Word pastes side by side.
    const figure = nodeHtml(node.figure, language, fontCss, diagramImages);
    const table = nodeHtml(node.table, language, fontCss, diagramImages);
    const cell = (content: string) =>
      `<td style="border:none;vertical-align:middle;padding:0">${content}</td>`;
    const cells =
      node.tableSide === 'left' ? cell(table) + cell(figure) : cell(figure) + cell(table);
    return (
      '<table style="border-collapse:collapse;border:none;width:100%">' +
      `<tr>${cells}</tr></table>` +
      AFTER_TABLE
    );
  }

  return '';
}

/**
 * One tab, as Word's HTML spells it. Word replaces the span with a tab; the tab character
 * inside is for apps that ignore `mso-tab-count` (LibreOffice pastes it as a tab).
 */
const TAB_HTML = "<span style='mso-tab-count:1'>&#9;</span>";

/**
 * A page number as a Word simple field (`mso-field-code`) whose shown text is 1: Word
 * pastes a live field, as the `.docx` exports one; any other app pastes the 1.
 */
function fieldHtml(field: 'PAGE' | 'NUMPAGES'): string {
  return `<span style='mso-field-code:" ${field} "'>1</span>`;
}

/** A field's text, page numbers as fields (§ `bandCellPieces`). */
function bandCellHtml(cell: ColumnsNode['cells'][number], language: LanguageMode): string {
  if (!bandCellHasPageNumber(cell)) return richHtml(cell.text, language);
  return bandCellSides(cell, language)
    .map((side) =>
      bandCellPieces(cell, side)
        .map((piece) =>
          'field' in piece ? fieldHtml(piece.field) : richHtml({ en: piece.text, zh: [] }, 'en'),
        )
        .join(''),
    )
    .join('<br/>');
}

/** A tab stop as Word's `tab-stops` spells it: a left stop is a bare position. */
function tabStopCss(align: 'left' | 'center' | 'right', twips: number): string {
  const pos = `${twipsToPt(Math.round(twips))}pt`;
  return align === 'left' ? pos : `${align} ${pos}`;
}

/** A row's tab stops and its pieces, each led by the tab span that reaches it. */
interface TabRow {
  stops: string[];
  pieces: string[];
}

/**
 * A band row (§ Bands and zones): a stop per occupied centre or right zone, a tab before
 * every zone but a left one, fields in a zone one space apart (`bandStops`, `bandCellRuns`).
 */
function bandRowParts(node: ColumnsNode, language: LanguageMode, width: number): TabRow {
  const indent = node.indent ?? 0;
  const zones = bandZones(node);
  const stops = zones
    .map((cells) => cells[0])
    .filter((cell) => cell.align === 'center' || cell.align === 'right')
    .map((cell) => tabStopCss(cell.align ?? 'left', indent + cell.at * width));
  const pieces = zones.map((cells) => {
    const align = cells[0].align ?? 'left';
    const lead = align === 'center' || align === 'right' ? TAB_HTML : '';
    const fields = cells
      .map((cell) => {
        const html = bandCellHtml(cell, language);
        const css = formatCss(cell.format);
        return html && css ? `<span style="${css}">${html}</span>` : html;
      })
      .filter(Boolean)
      .join(' ');
    // `data-zone` is inert in Word; the start screen's thumbnail places zones by it.
    return `${lead}<span data-zone="${align}">${fields}</span>`;
  });
  return { stops, pieces };
}

/**
 * Any other row, as `columnsNodeXml` writes it: a stop per cell after the first at
 * `indent + at × width` (hung, the second cell's stop is the indent itself), a tab before
 * every cell but the first, a marker as literal text. A cell's `--w` (its share up to the
 * next stop) and `--x` (a hang's pull-back) are inert in Word; the thumbnail lays cells
 * out by them. No `data-` hook: answer-key exports carry none.
 */
function cellRowParts(node: ColumnsNode, language: LanguageMode, width: number): TabRow {
  const indent = node.indent ?? 0;
  const hang = node.hanging ?? 0;
  const stops = node.cells
    .slice(1)
    .map((cell, index) =>
      tabStopCss(cell.align ?? 'left', hang && index === 0 ? indent : indent + cell.at * width),
    );
  const pieces = node.cells.map((cell, index) => {
    const next = node.cells[index + 1];
    const start = index === 0 || (hang && index === 1) ? 0 : cell.at;
    const box = !next
      ? ''
      : hang && index === 0
        ? `--w:${hang / 20}pt;--x:-${hang / 20}pt;`
        : `--w:${((next.at - start) * 100).toFixed(3)}%;`;
    const marker = cell.marker ? `${escapeHtml(cell.marker)}&nbsp;` : '';
    const style = `${formatCss(cell.format)}${box}`;
    return (
      (index > 0 ? TAB_HTML : '') +
      `<span${style ? ` style="${style}"` : ''}>${marker}${richHtml(cell.text, language)}</span>`
    );
  });
  return { stops, pieces };
}

/**
 * A `ColumnsNode` as the `.docx` writes it (§ ColumnsNode): one paragraph with Word's
 * `tab-stops` and `mso-tab-count` spans, never a table. Word's HTML paste reads both.
 */
function columnsHtml(
  node: ColumnsNode,
  language: LanguageMode,
  fontCss: string,
  textWidthTwips: number,
): string {
  const indent = node.indent ?? 0;
  const width = Math.max(720, textWidthTwips - indent);
  const { stops, pieces } = node.band
    ? bandRowParts(node, language, width)
    : cellRowParts(node, language, width);
  const css =
    `${fontCss}${NODE_CSS[node.style] ?? ''}` +
    (indent ? `margin-left:${indent / 20}pt;` : '') +
    (node.hanging ? `text-indent:-${node.hanging / 20}pt;` : '') +
    (node.rule ? 'border-bottom:1px solid #808080;' : '') +
    (stops.length ? `tab-stops:${stops.join(' ')};` : '') +
    (node.lineSpacing !== undefined ? spacedLineCss(spacedLineTwips(node.style, undefined, node.lineSpacing)) : '') +
    // Restated after `tab-stops`, which LibreOffice misreads as an alignment.
    'text-align:left;';
  // `data-band` is inert in Word; the thumbnail lays a band row out by it.
  return `<p${node.band ? ' data-band' : ''} style="${css}">${pieces.join('') || '&nbsp;'}</p>`;
}

/** The paste font, at the document's body size (11pt, the QAB's 10pt), as on the page. */
function fontCss(worksheet: Worksheet): string {
  return `font-family:${cssFontFamilies(worksheet.fonts, "'", ',')},serif;font-size:${plainValue(worksheet.baseFontSize ?? 11)}pt;`;
}

/** The whole worksheet as clipboard HTML: the start screen's thumbnail lays it out. */
export function worksheetClipboardHtml(
  worksheet: Worksheet,
  mode: OutputMode,
  diagramImages: DiagramImageMap = new Map(),
  /**
   * The caller draws page 1's running header itself (the start screen's card, k-0982),
   * so a version label that header carries is not repeated above question 1.
   */
  options: { pageHeader?: boolean } = {},
): string {
  const rendered = renderWorksheet(worksheet, mode);
  const css = fontCss(worksheet);
  const parts: string[] = [];
  const textWidth = contentWidth(pageSetupOf(worksheet));
  const indents = listIndentScheme(documentShape(worksheet));
  const html = (node: RenderNode) => nodeHtml(node, mode.language, css, diagramImages, textWidth, indents);

  /*
   * The cover is deliberately not copied, by the same rule that keeps page setup and
   * headers out of this backend: pasting must not impose this document's page furniture
   * on the destination. A cover is exactly that — and clipboard HTML cannot carry any of
   * its mechanisms (a section's unequal columns, the anchored corner group, the
   * column-rule shape), so it could only arrive as a stack of bare paragraphs that reads
   * as lost content. The .docx export is the fidelity path and carries it.
   */

  // A masthead replaces the bare title, which is one of its own fields.
  if (rendered.bands.length > 0) {
    for (const band of rendered.bands) parts.push(html(band));
  } else if (rendered.title) {
    parts.push(html(rendered.title));
  }
  // No running header here, so the label prints even where the page's header names it,
  // unless the caller draws that header.
  const versionLabel = options.pageHeader
    ? rendered.versionLabel
    : (rendered.versionLabel ?? rendered.headerVersionLabel);
  if (versionLabel) parts.push(html(versionLabel));
  if (mode.version === 'teacher') {
    parts.push(`<p style="${css}${NODE_CSS.Answer}text-align:center">Teacher Version / 教師版</p>`);
  }
  if (rendered.instructions) parts.push(html(rendered.instructions));

  for (const item of rendered.items) {
    const placed = item.type === 'question' ? item.question : item.layout;
    // A question that asked to start a new page (`startOnNewPage`) carries the same break a
    // Page break element does. A copy has no pages of its own to measure, so the break is
    // written here, ahead of the item that opens the sheet (the heading that travels with it).
    if (placed.startsPage) parts.push(CLIPBOARD_PAGE_BREAK + CLIPBOARD_MANUAL_BREAK);
    for (const node of placed.nodes) parts.push(html(node));
  }

  return withAnswerColour(wrapHtml(parts.join(''), css), worksheet);
}

/**
 * HTML for a single question (per-question copy button, §7.7). `printedNumber` replaces
 * the number this worksheet derives on the question's own line: a question rendered out
 * of a one-question copy of its paper keeps the number it has in the paper.
 */
export function questionClipboardHtml(
  worksheet: Worksheet,
  questionId: string,
  mode: OutputMode,
  diagramImages: DiagramImageMap = new Map(),
  printedNumber?: number,
  /** A reader's own change to the nodes before they become HTML (the bank card's, `rewriteNodes`). */
  rewriteNodes?: (nodes: RenderNode[]) => RenderNode[],
): string {
  const nodes = questionClipboardNodes(worksheet, questionId, mode, diagramImages, printedNumber, rewriteNodes);
  return wrapHtml(nodes.map((node) => node.html).join(''), fontCss(worksheet));
}

/** One top-level IR node of a question as clipboard HTML, and the id it names (`nodeTarget`). */
export interface ClipboardNodeHtml {
  html: string;
  target?: string;
}

/**
 * `questionClipboardHtml`'s body, node by node: joined, exactly its body. For a reader that
 * marks part of a question (the bank preview's "this part tests it" highlight, fed
 * `model/tagSlots.ts:slotHighlightIds` and `highlightedNodes`) without the clipboard ever
 * carrying the mark. Empty when the question is not in the worksheet.
 */
export function questionClipboardNodes(
  worksheet: Worksheet,
  questionId: string,
  mode: OutputMode,
  diagramImages: DiagramImageMap = new Map(),
  printedNumber?: number,
  /**
   * A display-only change a reader makes to the question's nodes (the bank card's scheme
   * notation, `pastpapers/schemeNotation.ts`). Absent, as for Word copy, the nodes are the
   * renderer's own.
   */
  rewriteNodes?: (nodes: RenderNode[]) => RenderNode[],
): ClipboardNodeHtml[] {
  const rendered = renderWorksheet(worksheet, mode);
  const css = fontCss(worksheet);
  const match = rendered.questions.find((entry) => entry.questionId === questionId);
  if (!match) return [];
  const numbered = printedNumber === undefined ? match.nodes : match.nodes.map((node) => withQuestionNumber(node, printedNumber));
  const nodes = rewriteNodes ? rewriteNodes(numbered) : numbered;
  const width = contentWidth(pageSetupOf(worksheet));
  const indents = listIndentScheme(documentShape(worksheet));
  return nodes.map((node) => {
    const target = nodeTarget(node);
    const html = withAnswerColour(nodeHtml(node, mode.language, css, diagramImages, width, indents), worksheet);
    return target === undefined ? { html } : { html, target };
  });
}

/** The block, part or sub-part an edit target belongs to. */
function targetOwner(edit: EditTarget | undefined): string | undefined {
  if (!edit) return undefined;
  switch (edit.kind) {
    case 'blockText':
    case 'blockCaption':
    case 'sourceLabel':
    case 'sourceFootnote':
    case 'tableCell':
      return edit.blockId;
    case 'partAnswer':
      return edit.partId;
    case 'subPartAnswer':
      return edit.subPartId;
    default:
      return undefined;
  }
}

/**
 * The id a node names: the block it was rendered from, or for an answer the part or
 * sub-part it answers (`model/tagSlots.ts:TagSlotInfo`'s `blockIds` and `answerIds`).
 * Undefined for a node that names nothing (a gap, answer lines, a scheme).
 */
export function nodeTarget(node: RenderNode): string | undefined {
  switch (node.kind) {
    case 'text':
      return targetOwner(node.edit);
    case 'table':
    case 'image':
    case 'diagram':
    case 'figureRow':
    case 'source':
      return node.blockId;
    default:
      return undefined;
  }
}

/**
 * Which nodes a highlight covers, by each node's `target`: a node naming a highlighted id
 * starts or continues a run, a node naming nothing belongs with the node before it, and a
 * node naming anything else ends the run.
 */
export function highlightedNodes(targets: readonly (string | undefined)[], highlight: ReadonlySet<string>): boolean[] {
  let inRun = false;
  return targets.map((target) => {
    if (target !== undefined) inRun = highlight.has(target);
    return inRun;
  });
}

/** The question's own numbered line (`listRef.definition` 'question', level 0) carrying `number`. */
function withQuestionNumber(node: RenderNode, number: number): RenderNode {
  if (node.kind !== 'text' || node.listRef?.definition !== 'question' || node.listRef.level !== 0) return node;
  return { ...node, listRef: { ...node.listRef, marker: `${number}.` } };
}

function wrapHtml(body: string, css: string): string {
  // A full document with an explicit charset; Word's paste path is much happier
  // with this than with a bare fragment.
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"></head>' +
    `<body style="${css}">${body}</body></html>`
  );
}

/** One node as plain-text lines, pushed onto `lines`. */
function pushPlain(lines: string[], node: RenderNode, language: LanguageMode): void {
  if (node.kind === 'text') {
    const marker = node.listRef ? `${node.listRef.marker} ` : '';
    const en = linearText(node.text.en);
    const zh = linearText(node.text.zh);
    const body = language === 'en' ? en : language === 'zh' ? zh : [en, zh].filter(Boolean).join(' / ');
    const label = textNodeLabel(node, language);
    const marks = label ? ` ${label}` : '';
    if (marker || body || marks) lines.push(`${marker}${body}${marks}`.trim());
  } else if (node.kind === 'table') {
    for (const row of node.rows) {
      lines.push(
        row
          .filter((cell) => !cell.covered)
          .map((cell) => linearText(language === 'zh' ? cell.text.zh : cell.text.en))
          .join('\t'),
      );
    }
  } else if (node.kind === 'columns' && node.band) {
    // The band row's tabs (§ `bandRowHtml`): a page number prints its field's shown 1.
    const field = (cell: ColumnsNode['cells'][number]) =>
      bandCellSides(cell, language)
        .map((side) =>
          bandCellHasPageNumber(cell)
            ? bandCellPieces(cell, side)
                .map((piece) => ('field' in piece ? '1' : linearText(piece.text)))
                .join('')
            : linearText(cell.text[side]),
        )
        .join(' / ');
    lines.push(
      bandZones(node)
        .map((cells) => {
          const lead = cells[0].align === 'center' || cells[0].align === 'right' ? '\t' : '';
          return lead + cells.map(field).filter(Boolean).join(' ');
        })
        .join(''),
    );
  } else if (node.kind === 'columns') {
    // Tab-separated, matching how the docx lays the row out.
    lines.push(
      node.cells
        .map((cell) => {
          const text = linearText(language === 'zh' ? cell.text.zh : cell.text.en);
          return cell.marker ? `${cell.marker} ${text}` : text;
        })
        .join('\t'),
    );
  } else if (node.kind === 'image' || node.kind === 'diagram') {
    const fallback = node.kind === 'diagram' ? 'Diagram' : 'Image';
    lines.push(`[${plain(node.altText.en) || plain(node.altText.zh) || fallback}]`);
  } else if (node.kind === 'answerGraph') {
    lines.push('[Blank axes]');
  } else if (node.kind === 'divider') {
    lines.push('---');
  } else if (node.kind === 'answerLines' || node.kind === 'answerSpace') {
    for (let i = 0; i < Math.max(1, node.lines); i += 1) lines.push('');
  } else if (node.kind === 'spacer' || node.kind === 'pageBreak') {
    lines.push('');
  }
}

/** One node's clipboard HTML. Exposed for the tests that prove edit targets are inert. */
export { nodeHtml as clipboardNodeHtml };

/** The worksheet as plain text: the thumbnail counts its scripts to pick a language. */
export function worksheetPlainText(worksheet: Worksheet, mode: OutputMode): string {
  const rendered = renderWorksheet(worksheet, mode);
  const lines: string[] = [];
  const push = (node: RenderNode) => pushPlain(lines, node, mode.language);

  if (rendered.bands.length > 0) rendered.bands.forEach(push);
  else if (rendered.title) push(rendered.title);
  const versionLabel = rendered.versionLabel ?? rendered.headerVersionLabel;
  if (versionLabel) push(versionLabel);
  if (rendered.instructions) push(rendered.instructions);
  for (const item of rendered.items) {
    (item.type === 'question' ? item.question.nodes : item.layout.nodes).forEach(push);
  }

  return lines.join('\n');
}

/**
 * Write both flavours to the clipboard. Falls back to plain text where the async
 * Clipboard API's `write` (with an HTML flavour) is unavailable.
 */
export async function copyForWord(html: string, text: string): Promise<void> {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    const item = new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([text], { type: 'text/plain' }),
    });
    await navigator.clipboard.write([item]);
    return;
  }
  await navigator.clipboard.writeText(text);
}
