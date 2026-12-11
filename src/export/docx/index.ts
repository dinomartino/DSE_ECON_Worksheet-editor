import {
  BAND_ROW_TWIPS,
  bandFontSize,
  bandsAreEmpty,
  bandsHeight,
  contentWidth,
  defaultFooter,
  defaultHeader,
  firstPageHeaderFooter,
  headerFooterOf,
  headerFooterOffsets,
  isHeaderFooterActive,
  pageDimensions,
  pageSetupOf,
  versionRowStandsAlone,
} from '@/model/page';
import { zonesOf } from '@/model/bands';
import { documentShape } from '@/model/documentShape';
import { listIndentScheme } from '@/model/numbering';
import { bandFieldPrintSides, bandFieldSegments } from '@/model/bandSegments';
import { worksheetMarks } from '@/model/marks';
import { versionHeaderText } from '@/model/versions';
import { bandPrints, TEACHER_HEADER_JOIN, TEACHER_HEADER_MARK, teacherMarkPlacement } from '@/model/headerMarks';
import { furnitureHeaderXml } from './furniture';
import { watermarkHeaderXml, watermarkRunXml, withLeadingRun } from './watermark';
import { bakeWatermarkImage } from '@/export/watermarkImage';
import { coverWatermark, docxWatermarkPlan, watermarkOf } from '@/model/watermark';
import { bodyMargins } from '@/model/pageFurniture';
import { plain } from '@/model/text';
import type { Band, BandField, FontPair, HeaderFooter, LanguageMode, OutputMode, Worksheet } from '@/model/types';
import type { DiagramNode, RenderNode } from '@/render/ir';
import { bandFieldText, collectListStreams, renderWorksheet } from '@/render/worksheet';
import {
  answerKeyPartTitle,
  answerKeyParts,
  answerKeyRunningHead,
  answerKeyTitle,
  renderAnswerKey,
} from '@/render/answerKey';
import {
  collectAnswerGraphNodes,
  collectDiagramNodes,
  collectDiagramNodesIn,
  exportGround,
  renderDiagramImages,
  renderNodeDiagramImages,
  type DiagramImageMap,
} from '../diagramImage';
import { coverFooterBodyXml, coverXml, renderNodeXml, type BodyContext } from './body';
import { assignNumIds, buildNumberingXml } from './numbering';
import { exportOrigin } from '@/export/origin';
import type { KeyPageStart, PageStart } from '@/components/preview/pagination';
import { itemUnits, joinWithPageBreaks, keyBodyXml, pageStartId, type BodyUnit } from './pageBreaks';
import {
  buildCorePropsXml,
  buildCoverFooterXml,
  buildDocumentXml,
  buildSectionProperties,
  pageGeometryXml,
  REL_FOOTER_COVER,
  buildEmptyHeaderXml,
  buildFontTableXml,
  buildFooterXml,
  buildHeaderXml,
  fieldRuns,
  REL_IMAGE_BASE,
  zipPackage,
  zipPackageBuffer,
  type HeaderFooterLayout,
  type HeaderFooterParts,
  type ImageAsset,
  type PackageParts,
  type SectionOptions,
} from './package';
import { formatRunOptions, lineBreak, rFonts, richTextRuns, run, runProperties } from './runs';
import { buildStylesXml, DEFAULT_BASE_FONT_SIZE_PT, exactLineFor, FIXED_LINE_TWIPS, justifiedStyleIds, STYLE_IDS, withBodyStyleVariant } from './styles';
import { answerColourCss, answerColourOf } from '@/model/answerColour';

/**
 * .docx export orchestration (§7). Consumes the neutral render IR, so it does not
 * know about any specific question type — new types flow through unchanged (§9).
 */

const DATA_URL = /^data:(image\/(png|jpeg|jpg|gif));base64,(.+)$/i;

/**
 * Decode a base64 image payload without depending on any Node-only global.
 *
 * `atob` exists in browsers, in the Edge runtime and in modern Node, so this path
 * covers client-side export, a Vercel Edge/Node function, and the test runner
 * alike; the `Buffer` branch is a last resort for older Node and never reaches the
 * client bundle.
 */
function decodeBase64(base64: string): Uint8Array {
  const decode: ((input: string) => string) | undefined =
    typeof globalThis.atob === 'function' ? globalThis.atob : undefined;

  if (decode) {
    const binary = decode(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  const nodeBuffer = (globalThis as { Buffer?: { from(v: string, enc: string): Uint8Array } }).Buffer;
  if (nodeBuffer) return new Uint8Array(nodeBuffer.from(base64, 'base64'));

  throw new Error('No base64 decoder available in this runtime.');
}

/**
 * Collect every distinct image, decode it, and assign a relationship id.
 *
 * Walks the resolved flow rather than `section.questions`, so an image or diagram that
 * a teacher placed as a layout element between two questions is embedded too — reading
 * only the questions array left those pictures with no relationship, and the body
 * renderer then silently dropped them.
 *
 * A diagram contributes its rasterized PNG here like any other picture: by the time
 * this runs it is one `src` in `diagramImages`, which is what makes a diagram exactly
 * one embedded image in the package.
 */
function collectImages(
  worksheet: Worksheet,
  mode: OutputMode,
  diagramImages: DiagramImageMap,
  /** Pictures outside the items: the watermark's, when a page prints it. */
  extra: string[] = [],
): {
  assets: ImageAsset[];
  bySrc: Map<string, string>;
} {
  const rendered = renderWorksheet(worksheet, mode);
  /*
   * Only the items, deliberately — unlike `allNodes` in `diagramImage.ts`, which also
   * walks the bands, the title and the instructions.
   *
   * The difference is not a bug: those three cannot contain a picture. A band renders as
   * a `columns` node and the title and instructions as `text` nodes, so there is nothing
   * for `visit` to find in them. The pre-pass is broader because it is a generic node
   * walk; widening this to match would add two dead loops and imply a case that the
   * renderer cannot produce.
   */
  return collectNodeImages(
    rendered.items.flatMap((item) =>
      item.type === 'question' ? item.question.nodes : item.layout.nodes,
    ),
    diagramImages,
    extra,
  );
}

/**
 * Every distinct picture in these nodes, decoded, with a relationship id each, in
 * order. Shared by the paper and the answer key, so both package pictures identically.
 */
function collectNodeImages(
  nodes: RenderNode[],
  diagramImages: DiagramImageMap,
  /** Added after the nodes' own, so a document without them numbers its pictures as before. */
  extra: string[] = [],
): {
  assets: ImageAsset[];
  bySrc: Map<string, string>;
} {
  const assets: ImageAsset[] = [];
  const bySrc = new Map<string, string>();

  const add = (src: string) => {
    if (bySrc.has(src)) return;
    const match = DATA_URL.exec(src);
    if (!match) return;

    const contentType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const extension = contentType === 'image/png' ? 'png' : contentType === 'image/gif' ? 'gif' : 'jpeg';
    const relId = `rId${REL_IMAGE_BASE + assets.length}`;
    const fileName = `image${assets.length + 1}.${extension}`;

    assets.push({
      relId,
      fileName,
      data: decodeBase64(match[3]),
      contentType,
      extension,
    });
    bySrc.set(src, relId);
  };

  const visit = (node: RenderNode) => {
    if (node.kind === 'image') add(node.src);
    else if (node.kind === 'diagram') {
      const src = diagramImages.get(node.blockId);
      if (src) add(src);
    } else if (node.kind === 'answerGraph') {
      // Blank answer axes rasterise into the same map, keyed by their content.
      const src = diagramImages.get(node.key);
      if (src) add(src);
    } else if (node.kind === 'table') {
      // A picture inside a cell (§ a boxed stimulus with a photograph in it). Missed
      // here it would still be *emitted* by the body writer, leaving a `r:embed`
      // pointing at a relationship that does not exist — which Word reports as a
      // repair error on the whole file rather than as one missing picture.
      for (const row of node.rows) {
        for (const cell of row) if (cell.image) add(cell.image.src);
      }
    } else if (node.kind === 'figureRow') {
      // The children are ordinary nodes; the same rule about dangling `r:embed`
      // applies to the figure and to any picture inside the nested table's cells.
      visit(node.figure);
      visit(node.table);
    } else if (node.kind === 'optionRow') {
      // A figure-option grid's cells are ordinary nodes one level down — each holds
      // the picture that answers its letter, and an uncollected one dangles.
      for (const cell of node.cells) cell.forEach(visit);
    } else if (node.kind === 'source') {
      // A source panel's body is ordinary nodes one level down, and a picture inside
      // one is emitted by the body writer either way — so it must be collected here or
      // it dangles, which Word reports against the whole file.
      node.nodes.forEach(visit);
    }
  };

  nodes.forEach(visit);
  extra.forEach(add);

  return { assets, bySrc };
}

/**
 * Render one header/footer zone to runs.
 *
 * Page numbers become live PAGE / NUMPAGES fields rather than literal text, so they stay
 * correct on every page and after the teacher edits the file in Word. The pattern around
 * them ("P.5", "Page 5 of 12") comes from `pageNumberPlaceholder`, so the text Word
 * prints is assembled from the same template the preview shows rather than a second
 * spelling of it that could drift.
 */
function zoneRuns(
  fields: BandField[],
  fonts: FontPair,
  language: LanguageMode,
  totalMarks: number,
): string {
  return fields
    .map((field) => {
      // A field's own `TextFormat`, applied as direct formatting on top of the style —
      // the same layering body text uses (§ "Per-element formatting"), so a header whose
      // size was set on the page exports at that size instead of silently reverting.
      const base = formatRunOptions(field.format);
      const fieldFonts = field.format?.fonts ?? fonts;
      /*
       * The field runs carry the field's **whole** formatting, not just its fonts.
       *
       * A `PAGE` field is five runs (begin · instruction · separate · fallback · end)
       * and Word takes the displayed number's size from them — so building these from
       * fonts alone made a sized page number silently revert to the document default
       * while the authored wording beside it printed at the size the teacher set. The
       * QAB's footer is exactly that shape: "…-ECON 2–" at 9pt with the number after
       * it, and a 14pt number centred alone.
       */
      const runProps = runProperties(fieldFonts, base);

      /*
       * Walk the field's segments, which is the same decomposition the page edits.
       *
       * Page numbers stay live `PAGE`/`NUMPAGES` fields rather than literal text, so they
       * renumber per sheet and survive the teacher editing the file in Word. Everything
       * else — including the authored wording a teacher typed around a computed value —
       * exports as ordinary runs carrying the field's own formatting.
       *
       * Deriving the split from `bandFieldSegments` rather than re-splitting the pattern
       * here is what stops the exporter and the preview disagreeing about which
       * characters are authored: there is one answer, and both read it.
       *
       * Bilingual stacks **whole lines**, one per language side that prints — the
       * preview's shape — never each segment: per segment, the QAB's "…-ECON 2–" printed
       * twice around a single page number. Which sides print is `bandFieldPrintSides`,
       * so a line identical in both languages prints once.
       */
      const segments = bandFieldSegments(field, { totalMarks });
      return bandFieldPrintSides(field, { totalMarks }, language)
        .map((side) =>
          segments
            .map((segment) => {
              if (segment.kind === 'value') {
                if (segment.token === 'page') {
                  // A pattern literal ("Page ", " of ") rides as a `page` value too, so
                  // only an actual placeholder becomes a field; the rest stays text.
                  const text = plain(segment.text[side]);
                  return text === '#'
                    ? fieldRuns('PAGE', runProps, '1')
                    : run(text, fieldFonts, base);
                }
                if (segment.token === 'pageCount') return fieldRuns('NUMPAGES', runProps, '1');
              }
              return richTextRuns(segment.text[side], fieldFonts, base);
            })
            .join(''),
        )
        .join(lineBreak());
    })
    // Fields sharing a zone print one space apart, as on the page (§ Bands and zones);
    // run together, "…2025-2026" and "P.5" read as one word.
    .filter(Boolean)
    .join(run(' ', fonts));
}

/**
 * Lay out one set of header/footer rows.
 *
 * Takes `bands` and `rule` rather than the whole `HeaderFooter` because a document can
 * need **two** layouts from the same value — the running one and page 1's own, when
 * `firstPage` is set (§ `HeaderFooter.firstPage`).
 */
function headerFooterLayout(
  bands: Band[],
  rule: boolean | undefined,
  fonts: FontPair,
  language: LanguageMode,
  width: number,
  ruleEdge: 'top' | 'bottom',
  totalMarks: number,
  /** A row kept even when it prints nothing: the one the teacher marker is written into. */
  keepBandId?: string,
): HeaderFooterLayout {
  return {
    // A row that prints nothing is a zero-height line on the page; in Word it was a blank
    // line, so a header of empty rows printed blank lines the preview did not.
    rows: (bands ?? [])
      .filter((band) => band.id === keepBandId || bandPrints(band, { totalMarks }, language))
      .map((band) => {
        const zones = zonesOf(band);
        const line = exactLineFor(bandFontSize(band));
        return {
          left: zoneRuns(zones.left, fonts, language, totalMarks),
          center: zoneRuns(zones.center, fonts, language, totalMarks),
          right: zoneRuns(zones.right, fonts, language, totalMarks),
          ...(line !== FIXED_LINE_TWIPS ? { line } : {}),
        };
      }),
    contentWidth: width,
    rule,
    ruleEdge,
  };
}

function buildParts(
  worksheet: Worksheet,
  mode: OutputMode,
  diagramImages: DiagramImageMap = new Map(),
  /** Where the preview's sheets begin (§ `joinWithPageBreaks`); absent, Word paginates alone. */
  pageStarts: PageStart[] = [],
  /** Where each sheet carrying the watermark begins, when the sheets differ (§ `docxWatermarkPlan`). */
  watermarkHeads: PageStart[] = [],
  /** The watermark's picture with its strength drawn in (`bakeWatermarkImage`); absent, the original. */
  bakedWatermark?: string,
): PackageParts {
  const rendered = renderWorksheet(worksheet, mode);
  const streams = collectListStreams(rendered);
  const numIds = assignNumIds(streams);
  // The watermark (k-0242): in the running header when every body sheet has it, else at
  // the measured heads of those that do; the cover carries its own.
  const watermark = watermarkOf(worksheet);
  const watermarkPlan = docxWatermarkPlan(worksheet);
  const coverMarked = Boolean(rendered.cover) && coverWatermark(watermark);
  const watermarkUsed = Boolean(watermark) && (watermarkPlan !== 'none' || coverMarked);
  const { assets, bySrc } = collectImages(
    worksheet,
    mode,
    diagramImages,
    watermark && watermarkUsed ? [bakedWatermark ?? watermark.src] : [],
  );
  const fonts = worksheet.fonts;

  const setup = pageSetupOf(worksheet);
  const { width: pageWidth, height: pageHeight } = pageDimensions(setup);
  const textWidth = contentWidth(setup);

  let drawingId = 1;
  const watermarkRelId = watermark && watermarkUsed ? bySrc.get(bakedWatermark ?? watermark.src) : undefined;
  const watermarkRun = () =>
    watermark && watermarkRelId
      ? watermarkRunXml(watermarkRelId, watermark, setup, (drawingId += 1), Boolean(bakedWatermark))
      : '';
  const context: BodyContext = {
    fonts,
    language: mode.language,
    contentWidth: textWidth,
    numIds,
    imageRelId: (src) => bySrc.get(src),
    diagramSrc: (blockId) => diagramImages.get(blockId),
    nextDrawingId: () => (drawingId += 1),
    answerColour: answerColourOf(worksheet),
    // Justified through the named styles, so Word's own paragraphs in them follow.
    ...(worksheet.justifyText ? { justifiedStyles: justifiedStyleIds() } : {}),
  };

  const chunks: string[] = [];

  /*
   * The cover comes first, and owns its own sheet.
   *
   * `coverXml` ends it with a `nextPage` section break carrying its own column
   * geometry, which is what puts the body on sheet 2 — a cover that shares a page with
   * question 1 is not a cover. No page break is added here: a section break already
   * *is* one, and emitting both left a blank sheet between the cover and question 1.
   */
  if (rendered.cover) {
    const cover = coverXml(
      rendered.cover,
      context,
      pageGeometryXml({
        pageWidth,
        pageHeight,
        margins: setup.margins,
        landscape: setup.orientation === 'landscape',
      }),
      rendered.cover.foot.length > 0 || rendered.cover.footNote
        ? `<w:footerReference w:type="default" r:id="${REL_FOOTER_COVER}"/>`
        : '',
    );
    chunks.push((coverMarked && withLeadingRun(cover, watermarkRun())) || cover);
  }

  // Routed through the shared node renderer rather than hand-built here, so
  // per-element formatting reaches the title, instructions and section headings the
  // same way it reaches question content.
  //
  // A worksheet with a masthead prints its bands instead of the bare title: the title is
  // one of the fields inside them, so emitting both would print it twice.
  //
  // The body is a list of units named as the preview's paginator names what it packs
  // (`PackItem.key`, node index), so each sheet's start can be found and broken at.
  const units: BodyUnit[] = [];
  const whole = (key: string, xml: () => string) =>
    units.push({ id: pageStartId(key, 0), render: xml, breakable: true });
  if (rendered.bands.length > 0) {
    whole('masthead', () => rendered.bands.map((band) => renderNodeXml(band, context)).join(''));
  } else if (rendered.title) {
    const title = rendered.title;
    whole('masthead', () => renderNodeXml(title, context));
  }
  const { versionLabel, instructions } = rendered;
  if (versionLabel) whole('version-label', () => renderNodeXml(versionLabel, context));

  if (mode.version === 'teacher') {
    whole(
      'teacher-banner',
      () =>
        `<w:p><w:pPr><w:pStyle w:val="${STYLE_IDS.Answer}"/><w:jc w:val="center"/></w:pPr>` +
        run('Teacher Version / 教師版', fonts, {}) +
        '</w:p>',
    );
  }

  if (instructions) whole('instructions', () => renderNodeXml(instructions, context));

  // Walk the interleaved flow so layout elements — section headings among them — land
  // where the teacher put them.
  for (const item of rendered.items) {
    const key = item.type === 'question' ? item.question.questionId : item.layout.elementId;
    const nodes = item.type === 'question' ? item.question.nodes : item.layout.nodes;
    units.push(...itemUnits(key, nodes, context));
  }
  chunks.push(
    joinWithPageBreaks(
      units,
      new Set(pageStarts.map((start) => pageStartId(start.key, start.node))),
      watermarkPlan === 'some' && watermarkRelId
        ? {
            at: new Set(watermarkHeads.map((head) => pageStartId(head.key, head.node))),
            apply: (xml) => withLeadingRun(xml, watermarkRun()) ?? xml,
          }
        : undefined,
    ),
  );

  const titleText = plain(mode.language === 'zh' ? worksheet.title.zh : worksheet.title.en) ||
    plain(worksheet.title.en) ||
    plain(worksheet.title.zh);

  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  const header = headerFooterOf(worksheet.header, defaultHeader);
  const footer = headerFooterOf(worksheet.footer, defaultFooter);

  // A teacher-version marker rides in the header so it is unmistakable on every
  // printed page, appended to whatever the teacher authored there (`teacherMarkPlacement`).
  // Alone it drops the joining dash and the rule, and a disabled header lends it no rows.
  const teacherMark =
    mode.version === 'teacher' ? run(`${TEACHER_HEADER_JOIN}${TEACHER_HEADER_MARK}`, fonts, { bold: true }) : '';
  const markOnly = Boolean(teacherMark) && !isHeaderFooterActive(header);
  const runningHeaderBands = teacherMark && !header.enabled ? [] : header.bands;

  const place = teacherMark
    ? teacherMarkPlacement(header, { totalMarks: worksheetMarks(worksheet) }, mode.language)
    : undefined;
  const headerLayout = headerFooterLayout(
    runningHeaderBands, markOnly ? undefined : header.rule, fonts, mode.language, textWidth, 'bottom', worksheetMarks(worksheet),
    // The marker's row stays even when blank: the marker is what it prints.
    place?.bandId,
  );
  if (place) {
    const row = headerLayout.rows[headerLayout.rows.length - 1];
    if (place.alone || !row) {
      const alone = run(TEACHER_HEADER_MARK, fonts, { bold: true });
      if (row) row.right = alone;
      else headerLayout.rows.push({ left: '', center: '', right: alone });
    } else row[place.zone] += teacherMark;
  }

  /*
   * A part is needed when *either* the running rows or page 1's own rows would print.
   * A cover-page-only header — blank on continuation pages, "Name:____" on page 1 — has
   * empty running bands, so testing only those would drop the page-1 content entirely.
   */
  const printsOnFirstPage = (value: HeaderFooter) =>
    value.enabled && Boolean(value.firstPage) && !bandsAreEmpty(value.firstPage?.bands ?? []);

  // A versioned paper names its version in the running header, as its own last row
  // (`versionHeaderText`). With no header of its own, that row is the whole header,
  // on every page including page 1, and draws no rule.
  const versionText = versionHeaderText(worksheet, mode);
  const versionOnly = Boolean(versionText) && versionRowStandsAlone(header);
  if (versionText) {
    const row = { left: '', center: '', right: run(versionText, fonts, { bold: true }) };
    if (versionOnly && !teacherMark) {
      headerLayout.rows = [row];
      headerLayout.rule = undefined;
    } else {
      headerLayout.rows.push(row);
    }
  }

  // The page furniture rides in the running header (§ `furnitureHeaderXml`), so its
  // presence alone forces a header part even when no band would print.
  // The watermark of a paper whose every page has it joins the furniture there, as Word's
  // own watermark rides in the header: on every page however Word paginates.
  const furnitureXml =
    furnitureHeaderXml(worksheet.pageFurniture, pageWidth, pageHeight, setup.margins, fonts, mode.language) +
    (watermarkPlan === 'every' && watermarkRelId ? watermarkHeaderXml(watermarkRun()) : '');

  const hasHeader =
    isHeaderFooterActive(header) ||
    printsOnFirstPage(header) ||
    Boolean(teacherMark) ||
    Boolean(versionText) ||
    Boolean(furnitureXml);
  const hasFooter = isHeaderFooterActive(footer) || printsOnFirstPage(footer);

  const footerLayout = headerFooterLayout(
    footer.bands, footer.rule, fonts, mode.language, textWidth, 'top', worksheetMarks(worksheet),
  );

  /*
   * What page 1 prints.
   *
   * Three states per part (§ `HeaderFooter.firstPage`): the same as every page, blank,
   * or its own rows. Only the last two need `w:titlePg`, and the resolution is shared
   * with the preview via `firstPageHeaderFooter` so the page on screen and the page in
   * Word cannot disagree about which state a document is in.
   */
  const headerFirst = versionOnly
    ? { bands: [], rule: undefined, differs: false }
    : firstPageHeaderFooter(header);
  const footerFirst = firstPageHeaderFooter(footer);
  const differentFirstPage =
    (hasHeader && headerFirst.differs) || (hasFooter && footerFirst.differs);

  /**
   * Build the page-1 part for one edge.
   *
   * `w:titlePg` switches page 1 to the "first" references *wholesale*, so once either
   * edge differs BOTH need a first-page part — the one that should look unchanged gets
   * its running content again rather than an empty placeholder, or it would vanish from
   * page 1 as a side effect of the other edge differing.
   */
  const firstPart = (
    which: 'hdr' | 'ftr',
    resolved: ReturnType<typeof firstPageHeaderFooter>,
    running: HeaderFooterLayout,
  ) => {
    // The furniture prints on every page including page 1, so it rides on the header's
    // first-page part whatever the band state — "blank on page 1" blanks the bands, not
    // the frame, as the reference's pure answer pages show.
    const extra = which === 'hdr' ? furnitureXml : '';
    const build = which === 'hdr' ? buildHeaderXml : buildFooterXml;
    if (!resolved.differs) return build(running, extra);
    if (resolved.bands.length === 0) return buildEmptyHeaderXml(which, extra);
    // The teacher-version marker does not ride along: page 1 carries its own rows.
    return build(
      headerFooterLayout(
        resolved.bands,
        resolved.rule,
        fonts,
        mode.language,
        textWidth,
        which === 'hdr' ? 'bottom' : 'top',
        worksheetMarks(worksheet),
      ),
      extra,
    );
  };

  const headerFooter: HeaderFooterParts = {
    ...(hasHeader ? { header: buildHeaderXml(headerLayout, furnitureXml) } : {}),
    ...(hasFooter ? { footer: buildFooterXml(footerLayout) } : {}),
    // The cover's foot block is the cover section's own footer, as the reference has
    // it — a footer is what pins it to the page bottom (§ `coverXml`). Foot lines are
    // text-only, so the part can never need an image relationship of its own.
    ...(rendered.cover && (rendered.cover.foot.length > 0 || rendered.cover.footNote)
      ? { footerCover: buildCoverFooterXml(coverFooterBodyXml(rendered.cover, context)) }
      : {}),
    ...(differentFirstPage && hasHeader
      ? { headerFirst: firstPart('hdr', headerFirst, headerLayout) }
      : {}),
    ...(differentFirstPage && hasFooter
      ? { footerFirst: firstPart('ftr', footerFirst, footerLayout) }
      : {}),
  };

  /*
   * Where the header and footer start, from the page edge.
   *
   * Sized from the **running** rows, not the tallest of the two lists. One `w:header`
   * serves the whole section, so a document whose page 1 carries a five-row exam cover
   * over a one-row running header cannot have both — and taking the max meant the cover
   * dictated the geometry of every *other* page, flattening an ordinary one-line header
   * against the paper edge on pages 2 onward. The running rows print on nearly every
   * sheet, so they are the ones the margin should be shaped around; page 1 keeps its own
   * proportions because a cover page is mostly title anyway.
   */
  const edgeOffsets = headerFooterOffsets(
    setup.margins,
    !hasHeader
      ? 0
      : versionOnly && !teacherMark
        ? BAND_ROW_TWIPS
        : (teacherMark
            ? Math.max(BAND_ROW_TWIPS, bandsHeight(runningHeaderBands ?? [], markOnly ? undefined : header.rule))
            : bandsHeight(header.bands ?? [], header.rule)) + (versionText ? BAND_ROW_TWIPS : 0),
    hasFooter ? bandsHeight(footer.bands ?? [], footer.rule) : 0,
  );

  return {
    documentXml: buildDocumentXml(chunks.join(''), {
      pageWidth,
      pageHeight,
      margins: bodyMargins(setup.margins, worksheet.pageFurniture),
      landscape: setup.orientation === 'landscape',
      hasHeader,
      hasFooter,
      differentFirstPage,
      edgeOffsets,
    }),
    stylesXml: buildStylesXml(fonts, {
      // Conditional on the rendered IR, so a document without an answer space keeps
      // its styles.xml — and therefore its whole package — byte-identical to before
      // the style existed. The IR rather than the layout list, because an answer
      // space also comes from a question part (§ per-part answer space); keying on
      // the layout alone shipped paragraphs referencing a style the package lacked.
      answerSpace: rendered.items.some((item) =>
        (item.type === 'question' ? item.question.nodes : item.layout.nodes).some(
          (node) => node.kind === 'answerSpace',
        ),
      ),
      // The document's own body size (the QAB is 10pt); absent keeps the 11pt default
      // and a byte-identical styles.xml (§ `Worksheet.baseFontSize`).
      baseFontSize: worksheet.baseFontSize,
      justifyText: worksheet.justifyText,
      answerColour: answerColourOf(worksheet),
    }),
    numberingXml: buildNumberingXml(streams, fonts, listIndentScheme(documentShape(worksheet))),
    headerFooter,
    fontTableXml: buildFontTableXml(fonts),
    // Student exports must not leak answers into metadata either (§11.8), so the
    // title is the only content that reaches docProps.
    coreXml: buildCorePropsXml(
      `${titleText}${mode.version === 'teacher' ? ' (Teacher Version)' : ''}`,
      timestamp,
    ),
    assets,
    origin: exportOrigin(worksheet, timestamp),
  };
}

/** What the export dialog measured on the preview for this file (§ `joinWithPageBreaks`). */
export interface DocxPagination {
  pageStarts?: PageStart[];
  /** Where each sheet carrying the watermark begins (§ `measurePaperPagination`). */
  watermarkHeads?: PageStart[];
}

export async function exportDocx(
  worksheet: Worksheet,
  mode: OutputMode,
  pagination: DocxPagination = {},
): Promise<Blob> {
  // Diagrams are rasterized first so the rest of the pipeline stays synchronous and
  // sees a diagram as just another embedded picture.
  // Clear diagrams over a watermark (k-0820), so it shows through as on the page.
  const diagramImages = await renderDiagramImages(worksheet, mode, mode.language, exportGround(worksheet));
  assertEveryDiagramRasterized(worksheet, mode, diagramImages);
  const bakedWatermark = await bakeWatermarkImage(worksheet);
  return zipPackage(
    buildParts(worksheet, mode, diagramImages, pagination.pageStarts, pagination.watermarkHeads, bakedWatermark),
  );
}

/**
 * Refuse to export when a diagram did not become an image. Emitting nothing is
 * correct (a dangling relationship is a repair error) but silent — a missing figure
 * is indistinguishable from one never added, which once cost a full debugging
 * session. Throwing is right: the caller renders the message. `exportDocxBuffer`
 * (tests/scripts) skips this and takes its map as an argument.
 */
function assertEveryDiagramRasterized(
  worksheet: Worksheet,
  mode: OutputMode,
  diagramImages: DiagramImageMap,
): void {
  // Blank answer axes follow the same rule: a box that prints nothing is lost room.
  if (collectAnswerGraphNodes(worksheet, mode).some((node) => !diagramImages.get(node.key))) {
    throw new Error(
      'A graph answer space could not be turned into an image, so the export was stopped rather than dropping it.',
    );
  }
  assertDiagramsRasterized(collectDiagramNodes(worksheet, mode), diagramImages);
}

/** Throw, naming them, if any of these diagrams has no image in the map. */
function assertDiagramsRasterized(nodes: DiagramNode[], diagramImages: DiagramImageMap): void {
  const missing = nodes.filter((node) => !diagramImages.get(node.blockId));
  if (missing.length === 0) return;

  // Named by their alt text where there is one: "diagram 2 of 5" tells a teacher nothing
  // about which picture to go and look at.
  const names = missing
    .map((node) => plain(node.altText.en) || plain(node.altText.zh))
    .filter(Boolean);

  throw new Error(
    missing.length === 1
      ? `A diagram could not be turned into an image${names[0] ? ` (${names[0]})` : ''}, so the export was stopped rather than dropping it.`
      : `${missing.length} diagrams could not be turned into images${names.length ? ` (${names.join(', ')})` : ''}, so the export was stopped rather than dropping them.`,
  );
}

/** Node-friendly variant used by the export tests. */
export async function exportDocxBuffer(
  worksheet: Worksheet,
  mode: OutputMode,
  diagramImages?: DiagramImageMap,
  pagination: DocxPagination = {},
): Promise<Uint8Array> {
  return zipPackageBuffer(buildParts(worksheet, mode, diagramImages, pagination.pageStarts, pagination.watermarkHeads));
}

/** Exposed for tests that assert on the raw XML parts. */
export { buildParts as buildDocxParts };

/**
 * The answer key's package (`render/answerKey.ts`). The paper's page setup, fonts and
 * body size; no cover, bands, header or page furniture — only a centred page number.
 * Its IR has no list streams (`w:num` does not apply); its only pictures are model
 * answer diagrams, rasterised by `exportAnswerKeyDocx` into `diagramImages`.
 * `others`: further documents whose keys follow, each its own section in its own page
 * setup (`buildCombinedAnswerKeyParts`); none leaves the single key unchanged.
 */
function buildAnswerKeyParts(
  worksheet: Worksheet,
  language: LanguageMode,
  others: Worksheet[] = [],
  diagramImages: DiagramImageMap = new Map(),
  /** Per document, where the key's sheets begin (§ `joinWithPageBreaks`). */
  pageStarts: KeyPageStart[][] = [],
  /** Per document, where each key sheet carrying the watermark begins (§ `keySheetWatermarks`). */
  watermarkHeads: KeyPageStart[][] = [],
  /** Per document, its watermark with the strength drawn in (`bakeWatermarkImage`). */
  bakedWatermarks: (string | undefined)[] = [],
): PackageParts {
  if (others.length > 0) {
    return buildCombinedAnswerKeyParts(
      [worksheet, ...others],
      language,
      diagramImages,
      pageStarts,
      watermarkHeads,
      bakedWatermarks,
    );
  }
  const fonts = worksheet.fonts;
  const setup = pageSetupOf(worksheet);
  const { width: pageWidth, height: pageHeight } = pageDimensions(setup);
  const textWidth = contentWidth(setup);

  const nodes = renderAnswerKey(worksheet, language);
  // The paper's watermark follows onto the key (k-0242): in the running header when every
  // page of the paper has it, else at each measured key sheet that does.
  const watermark = watermarkOf(worksheet);
  const watermarkPlan = docxWatermarkPlan(worksheet);
  const watermarkSrc = watermark && watermarkPlan !== 'none' ? (bakedWatermarks[0] ?? watermark.src) : undefined;
  const { assets, bySrc } = collectNodeImages(nodes, diagramImages, watermarkSrc ? [watermarkSrc] : []);

  let drawingId = 1;
  const watermarkRelId = watermarkSrc ? bySrc.get(watermarkSrc) : undefined;
  const watermarkRun = () =>
    watermark && watermarkRelId
      ? watermarkRunXml(watermarkRelId, watermark, setup, (drawingId += 1), Boolean(bakedWatermarks[0]))
      : '';
  const context: BodyContext = {
    fonts,
    language,
    contentWidth: textWidth,
    numIds: new Map(),
    imageRelId: (src) => bySrc.get(src),
    diagramSrc: (blockId) => diagramImages.get(blockId),
    nextDrawingId: () => (drawingId += 1),
    answerColour: answerColourOf(worksheet),
  };
  const body = keyBodyXml(
    nodes,
    context,
    pageStarts[0],
    watermarkPlan === 'some' && watermarkRelId
      ? { heads: watermarkHeads[0] ?? [], apply: (xml) => withLeadingRun(xml, watermarkRun()) ?? xml }
      : undefined,
  );
  const watermarkHeader = watermarkPlan === 'every' && watermarkRelId ? watermarkHeaderXml(watermarkRun()) : '';

  const pageNumber: HeaderFooterLayout = {
    rows: [{ left: '', center: fieldRuns('PAGE', runProperties(fonts, {}), '1'), right: '' }],
    contentWidth: textWidth,
    ruleEdge: 'top',
  };
  // A key with a Marks column heads it on every page (§ `answerKeyRunningHead`).
  const head = answerKeyRunningHead(nodes, language);
  const marksHead: HeaderFooterLayout | undefined = head
    ? {
        rows: [{ left: '', center: '', right: richTextRuns([{ text: head, bold: true }], fonts, {}) }],
        contentWidth: textWidth,
      }
    : undefined;

  const title = others.length > 0 ? answerKeyPartTitle(worksheet) : answerKeyTitle(worksheet);
  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  return {
    documentXml: buildDocumentXml(body, {
      pageWidth,
      pageHeight,
      margins: setup.margins,
      landscape: setup.orientation === 'landscape',
      hasHeader: marksHead !== undefined || Boolean(watermarkHeader),
      hasFooter: true,
      differentFirstPage: false,
      edgeOffsets: headerFooterOffsets(setup.margins, marksHead ? BAND_ROW_TWIPS : 0, BAND_ROW_TWIPS),
    }),
    stylesXml: buildStylesXml(fonts, { baseFontSize: worksheet.baseFontSize, answerColour: answerColourOf(worksheet) }),
    numberingXml: buildNumberingXml([], fonts, listIndentScheme(documentShape(worksheet))),
    headerFooter: {
      ...(marksHead
        ? { header: buildHeaderXml(marksHead, watermarkHeader) }
        : watermarkHeader
          ? { header: buildEmptyHeaderXml('hdr', watermarkHeader) }
          : {}),
      footer: buildFooterXml(pageNumber),
    },
    fontTableXml: buildFontTableXml(fonts),
    coreXml: buildCorePropsXml(plain(language === 'zh' ? title.zh : title.en), timestamp),
    assets,
    origin: exportOrigin(worksheet, timestamp),
  };
}

/**
 * A combined key's package: one section per document, each in that document's own page
 * setup, fonts and body size (a 10pt Paper 2 inside an 11pt Paper 1 stays 10pt, through
 * body styles' twins at its size, `withBodyStyleVariant`). A section break, not a page
 * break, starts each part. The header and footer align by paragraph rather than by tab,
 * so one pair serves sections of any width; the Marks head shows if any part has the column.
 */
function buildCombinedAnswerKeyParts(
  worksheets: Worksheet[],
  language: LanguageMode,
  diagramImages: DiagramImageMap,
  pageStarts: KeyPageStart[][],
  watermarkHeads: KeyPageStart[][] = [],
  bakedWatermarks: (string | undefined)[] = [],
): PackageParts {
  const [first] = worksheets;
  const fonts = first.fonts;
  const baseSize = first.baseFontSize ?? DEFAULT_BASE_FONT_SIZE_PT;
  const parts = answerKeyParts(worksheets, language);
  // Each part carries its own paper's watermark, anchored at its measured sheets (one header
  // serves every section, so it cannot hold one paper's picture); unmeasured, its first.
  const marks = worksheets.map((worksheet, index) => {
    const mark = watermarkOf(worksheet);
    return mark && docxWatermarkPlan(worksheet) !== 'none'
      ? { mark, src: bakedWatermarks[index] ?? mark.src, baked: Boolean(bakedWatermarks[index]) }
      : undefined;
  });
  const { assets, bySrc } = collectNodeImages(
    parts.flat(),
    diagramImages,
    marks.flatMap((entry) => (entry ? [entry.src] : [])),
  );
  const head = answerKeyRunningHead(parts.flat(), language);

  let drawingId = 1;
  const variants = new Set<number>();
  const body = parts
    .map((nodes, index) => {
      const worksheet = worksheets[index];
      const setup = pageSetupOf(worksheet);
      const context: BodyContext = {
        fonts: worksheet.fonts,
        language,
        contentWidth: contentWidth(setup),
        numIds: new Map(),
        imageRelId: (src) => bySrc.get(src),
        diagramSrc: (blockId) => diagramImages.get(blockId),
        nextDrawingId: () => (drawingId += 1),
        // Each paper's tables in its own answer colour, as its own sheets show them.
        answerColour: answerColourOf(worksheet),
      };
      const part = marks[index];
      const relId = part && bySrc.get(part.src);
      let xml = keyBodyXml(
        nodes,
        context,
        pageStarts[index],
        part && relId
          ? {
              heads: watermarkHeads[index] ?? [{ node: 0 }],
              apply: (body) =>
                withLeadingRun(body, watermarkRunXml(relId, part.mark, setup, (drawingId += 1), part.baked)) ?? body,
            }
          : undefined,
      );
      const size = worksheet.baseFontSize ?? DEFAULT_BASE_FONT_SIZE_PT;
      if (size !== baseSize) {
        variants.add(size);
        xml = withBodyStyleVariant(xml, size);
      }
      // Every section but the last ends in a collapsed paragraph carrying its sectPr.
      if (index === parts.length - 1) return xml;
      return (
        xml +
        `<w:p><w:pPr><w:pStyle w:val="${STYLE_IDS.Body}"/><w:spacing w:line="20" w:lineRule="exact"/>` +
        `${buildSectionProperties(answerKeySection(worksheet, head !== undefined))}</w:pPr></w:p>`
      );
    })
    .join('');

  const pageNumber = fieldRuns('PAGE', runProperties(fonts, {}), '1');
  const title = answerKeyPartTitle(first);
  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  return {
    documentXml: buildDocumentXml(body, answerKeySection(worksheets[worksheets.length - 1], head !== undefined)),
    // One styles.xml for the whole key: the first paper's answer colour colours every part.
    stylesXml: buildStylesXml(fonts, {
      baseFontSize: first.baseFontSize,
      variantBaseSizes: [...variants],
      answerColour: answerColourOf(first),
    }),
    numberingXml: buildNumberingXml([], fonts, listIndentScheme(documentShape(first))),
    headerFooter: {
      ...(head
        ? {
            header: buildEmptyHeaderXml(
              'hdr',
              `<w:p><w:pPr><w:jc w:val="right"/></w:pPr>${richTextRuns([{ text: head, bold: true }], fonts, {})}</w:p>`,
            ),
          }
        : {}),
      footer: buildEmptyHeaderXml('ftr', `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${pageNumber}</w:p>`),
    },
    fontTableXml: buildFontTableXml(fonts),
    coreXml: buildCorePropsXml(plain(language === 'zh' ? title.zh : title.en), timestamp),
    assets,
    // A combined key is the first paper's file, as its name and title are.
    origin: exportOrigin(first, timestamp),
  };
}

/** One answer-key section's geometry and parts, in its document's page setup. */
function answerKeySection(worksheet: Worksheet, hasHeader: boolean): SectionOptions {
  const setup = pageSetupOf(worksheet);
  const { width, height } = pageDimensions(setup);
  return {
    pageWidth: width,
    pageHeight: height,
    margins: setup.margins,
    landscape: setup.orientation === 'landscape',
    hasHeader,
    hasFooter: true,
    differentFirstPage: false,
    edgeOffsets: headerFooterOffsets(setup.margins, hasHeader ? BAND_ROW_TWIPS : 0, BAND_ROW_TWIPS),
  };
}

/**
 * The answer key as a .docx. `language` alone: a key has no student version. `others`
 * append their keys after this one's, in one file.
 */
export async function exportAnswerKeyDocx(
  worksheet: Worksheet,
  language: LanguageMode,
  others: Worksheet[] = [],
  /** Per document, the sheets its key's preview starts (§ `joinWithPageBreaks`). */
  pageStarts: KeyPageStart[][] = [],
  /** Per document, the key sheets carrying the watermark (`measureAnswerKeyPagination`). */
  watermarkHeads: KeyPageStart[][] = [],
): Promise<Blob> {
  // Model answer diagrams rasterise first, as the paper's diagrams do; a missing one
  // stops the export rather than dropping the figure.
  // Each part's figures in its own document's fonts.
  const all = [worksheet, ...others];
  const parts = answerKeyParts(all, language);
  const diagramImages: DiagramImageMap = new Map();
  for (const [index, nodes] of parts.entries()) {
    // In the key's one answer colour, as its words and tables are (the `Marking Scheme` style).
    for (const [key, src] of await renderNodeDiagramImages(nodes, all[index].fonts, language, answerColourCss(worksheet), exportGround(all[index]))) {
      diagramImages.set(key, src);
    }
  }
  assertDiagramsRasterized(collectDiagramNodesIn(parts.flat()), diagramImages);
  const baked = await Promise.all(all.map((document) => bakeWatermarkImage(document)));
  return zipPackage(buildAnswerKeyParts(worksheet, language, others, diagramImages, pageStarts, watermarkHeads, baked));
}

/** Node-friendly variant used by the export tests; takes its diagram map as an argument. */
export async function exportAnswerKeyDocxBuffer(
  worksheet: Worksheet,
  language: LanguageMode,
  others: Worksheet[] = [],
  diagramImages?: DiagramImageMap,
  pageStarts: KeyPageStart[][] = [],
  watermarkHeads: KeyPageStart[][] = [],
): Promise<Uint8Array> {
  return zipPackageBuffer(buildAnswerKeyParts(worksheet, language, others, diagramImages, pageStarts, watermarkHeads));
}

export { buildAnswerKeyParts as buildAnswerKeyDocxParts };

export { answerKeyFileName, COMBINED_KEY_NAMES_SHOWN, docxFileName } from './fileNames';
