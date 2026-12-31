import { foldLegacyClassTag } from './classes';
import { normalizeAnswerKeyLayout } from './answerKeyLayout';
import { normalizeCoverageReports } from './coverageReports';
import { normalizeExamResults } from './examResults';
import { foldLegacyCellJustify } from './legacyCellJustify';
import { withGridFallbacks } from './figureGridFallback';
import type { FlowDoc } from './flow';
import { hasOptionalSection } from './marks';
import { withSafeValues } from './safeValues';
import type { Worksheet } from './types';

/**
 * Schema versioning. **Schema v1 is published — real documents exist in the wild.**
 * A change to the stored shape must do one of:
 *  - **Add an optional field** — free, but add it to `KNOWN_KEYS` or it saves and
 *    vanishes on reload.
 *  - **Change a field's meaning/shape** — append to `MIGRATIONS`, bump
 *    `CURRENT_SCHEMA_VERSION`, prove against the frozen corpus.
 *  - **Remove a field** — only by migrating its data elsewhere first.
 * `migrate` runs on every load: validate, normalize, run the chain, stash unknown fields
 * in `__unknown` so a newer build's document survives a round-trip.
 *
 * **Written version ≠ build version** (`writtenSchemaVersion`): a document is saved at the
 * oldest version that reads it correctly, so it is marked newer only when it uses
 * something an older build would mis-print.
 */

/** The newest schema this build reads and writes. */
export const CURRENT_SCHEMA_VERSION = 4;

/**
 * v2 = v1 plus what v0.5.0 reads as v1 but mis-prints or cannot edit: the diagram answer
 * layer (`answer: true`; teacher answers on the student copy), `answerKeyLayout` (every key
 * as Classic), a section whose `answerCount` leaves a question out (it totals every question), an essay's own
 * `answer` or `scheme` (its teacher copy and key leave them out), the `importQuota`
 * derived curve (editing around an unknown derive kind fails), and an anchor's `last`
 * (read as the first crossing, a quota's Q_A collapses). A document using any of them
 * is written at 2 and opens read-only there. A section's `targetMarks` alone stays at 1.
 */
const ANSWER_LAYER_VERSION = 2;

/**
 * v3 = v2 plus the stakeholder diagram (`Diagram.stakeholder`, k-0469) and the data chart
 * (`Diagram.chart`, k-0474): every build before it reads either as empty axes and prints
 * that. A document holding one anywhere is written at 3 and opens read-only in 0.9.1 and
 * older; nothing else is.
 */
const V3_DIAGRAM_VERSION = 3;

/**
 * v4 = v3 plus the stem's figure grid (`FigureGridBlock`, k-0545: "(1) (2) (3) (4)", each an
 * editable diagram). Every build before it has no such block kind: 0.10.x and older print
 * no such block: they draw any block kind they do not know as a picture, so a grid is stored
 * with one (`figureGridFallback.ts`: "made in a newer version, update to see them"; without
 * it the page failed to load). A document holding one anywhere is written at 4 and opens
 * read-only there, under the "saved by a newer version" bar (which also offers the update).
 * Nothing else is.
 */
const V4_FIGURE_GRID_VERSION = 4;

/**
 * Also v4 (k-0588; no release had written 4 yet, so it gains a second reason instead of a
 * fifth version): a flow chart using what earlier builds cannot draw — a dashed arrow (the
 * circular flow's money flow), a routed loop (`route`), the grid layout (the production-
 * stage triangle) or the money / real key. 0.10.x and older open the file read-only under
 * the "newer version" bar and draw the chart as best they can (solid, straight, in
 * columns, no key) with every word kept; writing it back would lose the meaning, so they
 * may not. A document using none of them is not marked (`hasV4Flow`).
 */
const V4_FLOW_VERSION = V4_FIGURE_GRID_VERSION;

/**
 * Also v4 (u-0c5q; still no release has written 4, so a third reason rather than a fifth
 * version): a model answer holding more than its text and one diagram (`answerBlocks`:
 * tables, pictures, several diagrams, more text, in any order). Every build before it
 * reads `answer` and `answerDiagram` and nothing else, so it opens such a paper read-only
 * under the "newer version" bar, the answers' text still showing (it stays in `answer`)
 * and nothing of the blocks. An answer of text and one diagram keeps the old shape
 * (`withAnswerBlocks`, and `serializeWorksheet` again for any held in memory), so it never
 * raises the mark (`hasAnswerBlocks`).
 */
const V4_ANSWER_BLOCKS_VERSION = V4_FIGURE_GRID_VERSION;

/**
 * Also v4 (k-0595; no release has written 4 yet, so a fourth reason rather than a fifth
 * version): a marking point holding its own figures (`MarkPoint.blocks`: a diagram, table or
 * picture under the point's line). Every build before it reads a point's words, mark and
 * `/` wordings and nothing else, so it opens such a paper read-only under the "newer
 * version" bar, every point's words still showing; writing it back would drop the figures.
 * A point with none stores no field, so it never raises the mark (`hasPointBlocks`).
 */
const V4_POINT_BLOCKS_VERSION = V4_FIGURE_GRID_VERSION;

type RawDoc = Record<string, unknown>;

/**
 * Ordered chain. Index i migrates a document at version (i + 1) to version (i + 2).
 *
 * A step added here must be **pure and total**: it
 * receives whatever a real saved document contained, including fields this build has
 * never seen, and must not assume any optional structure is present. Prove each new
 * step against the frozen corpus in `src/model/backwardCompat.test.ts` — that fixture
 * is the only input written by an older build, and so the only one that can catch a
 * step which drops data.
 */
const MIGRATIONS: Array<(doc: RawDoc) => RawDoc> = [
  // 1 → 2: additive (§ ANSWER_LAYER_VERSION). Nothing to change; a develop build's v1
  // document already carrying either field keeps it.
  (doc) => doc,
  // 2 → 3: additive (§ V3_DIAGRAM_VERSION). Nothing to change.
  (doc) => doc,
  // 3 → 4: additive (§ V4_FIGURE_GRID_VERSION). Nothing to change.
  (doc) => doc,
];

/**
 * Top-level keys this build understands; anything else is preserved as unknown.
 *
 * **Every optional field added to `Worksheet` must be listed here.** A key missing from
 * this set is not merely unrecognised — `migrate` deletes it from the worksheet and
 * stashes it in `__unknown`, so the value survives in the saved JSON but never reaches
 * the model. The symptom is formatting that saves correctly and then vanishes on
 * reload, which is exactly what `titleFormat`, `instructionsFormat` and `bands` did
 * before they were added here. `model.test.ts` asserts the set covers the type.
 */
export const KNOWN_KEYS = new Set([
  'schemaVersion',
  'id',
  'name',
  'title',
  'titleFormat',
  'instructions',
  'instructionsFormat',
  'questions',
  'layout',
  'flow',
  'fonts',
  'baseFontSize',
  'sectionHeadingSize',
  'justifyText',
  'answerColor',
  'lineSpacing',
  'startEveryQuestionOnNewPage',
  'showQuestionSources',
  'questionSourceFormat',
  'examGapLines',
  'longGapLines',
  'bands',
  'cover',
  'pageFurniture',
  'watermark',
  'pageSetup',
  'header',
  'footer',
  'versions',
  'target',
  'kind',
  'classes',
  'satOn',
  'bankHidden',
  'paperSet',
  'topicScope',
  'answerKeyLayout',
  'examResults',
  'coverageReports',
  'originId',
  'createdAt',
  'updatedAt',
  '__unknown',
]);

export class SchemaError extends Error {}

/**
 * Bring any saved document up to the current schema version.
 * Pure: never mutates its input.
 */
export function migrate(input: unknown): Worksheet {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new SchemaError('Not a worksheet document.');
  }

  let doc = { ...(input as RawDoc) };
  const version = typeof doc.schemaVersion === 'number' ? doc.schemaVersion : 1;

  if (version < 1) throw new SchemaError(`Unsupported schema version ${version}.`);

  // Apply the chain step by step. A document newer than this build is left alone, not
  // rejected: its extra fields survive via __unknown, it keeps its own schemaVersion,
  // and `isNewerThanBuild` makes the editor show it read-only rather than rewrite it.
  for (let v = version; v < CURRENT_SCHEMA_VERSION; v += 1) {
    const step = MIGRATIONS[v - 1];
    if (!step) throw new SchemaError(`Missing migration from schema version ${v}.`);
    doc = step(doc);
  }

  // Develop-only shapes that never reached a release are read tolerantly, not migrated:
  // no released document holds them, so no version bump (which would make every released
  // build open new documents read-only).
  doc = foldLegacyClassTag(doc);
  doc = foldLegacyCellJustify(doc);
  doc = foldLegacyLongGap(doc);

  // Re-collect unknown fields (a newer doc may carry keys this build never sees).
  const unknown: Record<string, unknown> = { ...((doc.__unknown as Record<string, unknown>) ?? {}) };
  for (const [key, value] of Object.entries(doc)) {
    if (!KNOWN_KEYS.has(key)) unknown[key] = value;
  }

  const worksheet = {
    ...doc,
    schemaVersion: Math.max(CURRENT_SCHEMA_VERSION, version),
  } as unknown as Worksheet;

  for (const key of Object.keys(unknown)) {
    delete (worksheet as unknown as RawDoc)[key];
  }
  worksheet.__unknown = Object.keys(unknown).length > 0 ? unknown : undefined;

  // Values of the wrong type or form go here, before anything draws them (§ safeValues).
  return normalize(withSafeValues(worksheet));
}

/**
 * Saved by a build newer than this one (§ The published-document promise).
 *
 * Such a document opens — a teacher is never refused their work — but read-only: this
 * build renders it by rules older than the ones it was written for, and writing it back
 * would rewrite fields the newer build depends on. `migrate` keeps the higher version.
 */
export function isNewerThanBuild(worksheet: Pick<Worksheet, 'schemaVersion'>): boolean {
  return worksheet.schemaVersion > CURRENT_SCHEMA_VERSION;
}

/**
 * A file that states `examGapLines` and no `longGapLines` spaced its long questions by
 * that number too: one number covered every kind before k-0835. Copied across, so such a
 * paper prints its long questions as before. In memory the one-line default is absence,
 * so a copied 1 (or less: both floor to one line) is dropped. `storeLongGap` is the
 * inverse on a save. Not a schema step: neither field changes meaning on disk for any build
 * that saved it, and an older build reads the pair as it always read `examGapLines` (its
 * long questions then take the MC number, which is only spacing).
 */
function foldLegacyLongGap(doc: RawDoc): RawDoc {
  const long = doc.longGapLines === undefined ? doc.examGapLines : doc.longGapLines;
  if (typeof long === 'number' && long <= 1) {
    const { longGapLines: _dropped, ...rest } = doc;
    void _dropped;
    return rest;
  }
  return long === doc.longGapLines ? doc : { ...doc, longGapLines: long };
}

/**
 * `foldLegacyLongGap`'s inverse, on a save: `longGapLines` is written only when leaving it
 * out would reload as something else — as the `examGapLines` number, which a load copies
 * across. Absent in memory (the one-line default) beside an `examGapLines` above one is
 * written as 1. So an untouched older file saves byte for byte, and every save reloads the
 * same.
 */
function storeLongGap(out: RawDoc): void {
  const exam = typeof out.examGapLines === 'number' && out.examGapLines > 1 ? out.examGapLines : undefined;
  const long = typeof out.longGapLines === 'number' && out.longGapLines > 1 ? out.longGapLines : undefined;
  if (long === exam) delete out.longGapLines;
  else out.longGapLines = long ?? 1;
}

/** Fill in defaults for optional structures so downstream code can assume shape. */
function normalize(worksheet: Worksheet): Worksheet {
  // A malformed answer-key layout loses only what is malformed, never the document.
  const answerKeyLayout = normalizeAnswerKeyLayout(worksheet.answerKeyLayout);
  // So do exam results (k-0471): a bad % or comment is dropped, the rest kept.
  const examResults = normalizeExamResults(worksheet.examResults);
  // And saved coverage checks (k-0489 v2): a malformed one is dropped, a newer build's kept,
  // and only this paper's latest stays (u-vouw).
  const coverageReports = normalizeCoverageReports(worksheet.coverageReports, worksheet.id);
  const { answerKeyLayout: _stored, examResults: _results, coverageReports: _reports, ...rest } = worksheet;
  void _stored;
  void _results;
  void _reports;
  return {
    ...rest,
    ...(answerKeyLayout ? { answerKeyLayout } : {}),
    ...(examResults ? { examResults } : {}),
    ...(coverageReports ? { coverageReports } : {}),
    fonts: worksheet.fonts ?? { latin: 'Times New Roman', eastAsia: 'PMingLiU' },
    pageSetup: worksheet.pageSetup ?? {
      paper: 'A4',
      orientation: 'portrait',
      margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
    },
    questions: worksheet.questions ?? [],
    layout: worksheet.layout ?? [],
    flow: worksheet.flow ?? [],
  };
}

/**
 * Inverse of `migrate`'s unknown-field stashing: splice them back for saving, at the
 * version the content needs (§ `writtenSchemaVersion`).
 */
export function serializeWorksheet(worksheet: Worksheet): Record<string, unknown> {
  const { __unknown, ...rest } = worksheet;
  const out: RawDoc = { ...(__unknown ?? {}), ...rest };
  // An answer stores in the oldest shape that holds it (§ V4_ANSWER_BLOCKS_VERSION).
  if (Array.isArray(out.questions)) out.questions = out.questions.map(oldestAnswerShapes);
  out.schemaVersion = writtenSchemaVersion(worksheet.schemaVersion, out);
  storeLongGap(out);
  // A grid carries the picture older builds show in its place (§ V4_FIGURE_GRID_VERSION).
  return out.schemaVersion === V4_FIGURE_GRID_VERSION ? withGridFallbacks(out) : out;
}

/**
 * A stored question with every leaf's answer in the oldest shape that holds it: an empty
 * `answerBlocks` dropped, a lone diagram moved to `answerDiagram` (`withAnswerBlocks` keeps
 * memory in this shape; this covers anything built around it). The same value when none
 * needs it, so an untouched document saves byte for byte.
 */
function oldestAnswerShapes(question: unknown): unknown {
  if (!isRecord(question)) return question;
  const leaf = (owner: unknown): unknown => {
    if (!isRecord(owner) || !Array.isArray(owner.answerBlocks)) return owner;
    const blocks = owner.answerBlocks as unknown[];
    const lone = blocks.length === 1 && isRecord(blocks[0]) && blocks[0].kind === 'diagram' && owner.answerDiagram === undefined;
    if (blocks.length > 0 && !lone) return owner;
    const next: RawDoc = { ...owner };
    delete next.answerBlocks;
    if (lone) next.answerDiagram = blocks[0];
    return next;
  };
  let next = leaf(question) as RawDoc;
  if (Array.isArray(next.parts)) {
    const parts = next.parts.map((part) => {
      const shaped = leaf(part);
      if (!isRecord(shaped) || !Array.isArray(shaped.subParts)) return shaped;
      const subParts = shaped.subParts.map(leaf);
      return subParts.some((sub, i) => sub !== (shaped.subParts as unknown[])[i]) ? { ...shaped, subParts } : shaped;
    });
    if (parts.some((part, i) => part !== (next.parts as unknown[])[i])) next = { ...next, parts };
  }
  return next;
}

/**
 * The `schemaVersion` to store: a newer build's own version is kept; otherwise the oldest
 * version whose builds print this content correctly. Re-derived on every save, so a
 * document that stops using a v2 feature opens editable in v0.5.0 again. `doc` is the
 * stored record (a worksheet, or a saved graph); unreadable parts never lower the mark.
 */
export function writtenSchemaVersion(version: number, doc: unknown): number {
  if (version > CURRENT_SCHEMA_VERSION) return version;
  if (hasFigureGrid(doc)) return V4_FIGURE_GRID_VERSION;
  if (hasAnswerBlocks(doc)) return V4_ANSWER_BLOCKS_VERSION;
  if (hasPointBlocks(doc)) return V4_POINT_BLOCKS_VERSION;
  if (hasV4Flow(doc)) return V4_FLOW_VERSION;
  if (hasV3Diagram(doc)) return V3_DIAGRAM_VERSION;
  if (isRecord(doc) && (doc.answerKeyLayout !== undefined || hasAnswerAnySection(doc) || hasEssayAnswer(doc.questions))) {
    return ANSWER_LAYER_VERSION;
  }
  return hasV2Diagram(doc) ? ANSWER_LAYER_VERSION : 1;
}

function isRecord(value: unknown): value is RawDoc {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * A section with "answer any n" that leaves a question out (`model/marks.ts:hasOptionalSection`).
 * A count the section does not exceed changes no total, so an older build prints it right: a new
 * Paper 2, whose Section C starts at "answer one", stays at 1 until it holds a second elective
 * (k-1214). A document that cannot be counted is marked by the field alone.
 */
function hasAnswerAnySection(doc: RawDoc): boolean {
  const { layout, questions, flow } = doc;
  const records = (value: unknown): value is RawDoc[] => Array.isArray(value) && value.every(isRecord);
  if (!Array.isArray(layout)) return false;
  if (!layout.some((element) => isRecord(element) && element.kind === 'section' && element.answerCount !== undefined)) return false;
  if (!records(layout) || !records(questions) || !records(flow)) return true;
  return hasOptionalSection({ layout, questions, flow } as unknown as FlowDoc);
}

/** A question with no parts carrying its own answer or scheme (as the essay prints them). */
function hasEssayAnswer(questions: unknown): boolean {
  return (
    Array.isArray(questions) &&
    questions.some(
      (question) =>
        isRecord(question) &&
        Array.isArray(question.parts) &&
        question.parts.length === 0 &&
        (hasWords(question.answer) || schemeHasContent(question.scheme)),
    )
  );
}

/** As `isSchemeEmpty`, read structurally: any level, an EC block, or a worded point. */
function schemeHasContent(scheme: unknown): boolean {
  if (!isRecord(scheme)) return false;
  if ((Array.isArray(scheme.levels) && scheme.levels.length > 0) || scheme.ec) return true;
  return hasWords(scheme.routes);
}

/** Any run anywhere in `value` with non-blank `text` (as `isBiTextEmpty`, negated). */
function hasWords(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasWords);
  if (!isRecord(value)) return false;
  if (typeof value.text === 'string') return value.text.trim().length > 0;
  return Object.values(value).some(hasWords);
}

/** A non-empty `answerBlocks` anywhere in `value` (§ V4_ANSWER_BLOCKS_VERSION). */
function hasAnswerBlocks(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasAnswerBlocks);
  if (!isRecord(value)) return false;
  if (Array.isArray(value.answerBlocks) && value.answerBlocks.length > 0) return true;
  return Object.values(value).some(hasAnswerBlocks);
}

/**
 * A marking point with figures anywhere in `value` (§ V4_POINT_BLOCKS_VERSION): a scheme's
 * `routes` → `groups` → `points` with a non-empty `blocks`. Read structurally, so a scheme at
 * any depth (an essay question's, a part's, a sub-part's) is found.
 */
function hasPointBlocks(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasPointBlocks);
  if (!isRecord(value)) return false;
  if (Array.isArray(value.routes) && value.routes.some(routeHasPointBlocks)) return true;
  return Object.values(value).some(hasPointBlocks);
}

function routeHasPointBlocks(route: unknown): boolean {
  return (
    isRecord(route) &&
    Array.isArray(route.groups) &&
    route.groups.some(
      (group) =>
        isRecord(group) &&
        Array.isArray(group.points) &&
        group.points.some((point) => isRecord(point) && Array.isArray(point.blocks) && point.blocks.length > 0),
    )
  );
}

/** A figure grid block anywhere in `value` (§ V4_FIGURE_GRID_VERSION). */
function hasFigureGrid(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasFigureGrid);
  if (!isRecord(value)) return false;
  if (value.kind === 'figureGrid') return true;
  return Object.values(value).some(hasFigureGrid);
}

/** A flow chart anywhere in `value` (a block's or a saved graph's) using a v4 flow field (§ V4_FLOW_VERSION). */
function hasV4Flow(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasV4Flow);
  if (!isRecord(value)) return false;
  if (isRecord(value.diagram) && isRecord(value.diagram.flow) && flowNeedsV4(value.diagram.flow)) return true;
  return Object.values(value).some(hasV4Flow);
}

function flowNeedsV4(flow: RawDoc): boolean {
  if (flow.layout === 'grid') return true;
  if (isRecord(flow.key) && (hasWords(flow.key.dashed) || hasWords(flow.key.solid))) return true;
  return (
    Array.isArray(flow.arrows) &&
    flow.arrows.some((arrow) => isRecord(arrow) && (arrow.dashed === true || arrow.route === 'above' || arrow.route === 'below'))
  );
}

/** Any diagram anywhere in `value` that is a stakeholder diagram or a data chart (§ V3_DIAGRAM_VERSION). */
function hasV3Diagram(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasV3Diagram);
  if (!isRecord(value)) return false;
  if (
    value.kind === 'diagram' &&
    isRecord(value.diagram) &&
    (isRecord(value.diagram.stakeholder) || isRecord(value.diagram.chart))
  ) {
    return true;
  }
  return Object.values(value).some(hasV3Diagram);
}

/** Answer-layer lists; pie, flow, forum, stakeholder and chart diagrams never draw them (`hasAnswerLayer`). */
const ANSWER_LISTS = ['curves', 'points', 'labels', 'arrows', 'areas', 'spans'];

/** Derive kinds v0.5.0 does not know. */
const V2_DERIVES = new Set(['importQuota']);

/** An `{ on, y, last }` anchor anywhere in `value`: v0.5.0 reads it as the first crossing. */
function hasLastAnchor(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasLastAnchor);
  if (!isRecord(value)) return false;
  if (typeof value.on === 'string' && value.last === true) return true;
  return Object.values(value).some(hasLastAnchor);
}

/**
 * Any diagram anywhere in `value` with an element flagged `answer` (as `hasAnswerLayer`),
 * or a curve derived by a v2 kind.
 */
function hasV2Diagram(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasV2Diagram);
  if (!isRecord(value)) return false;
  const diagram = value.kind === 'diagram' ? value.diagram : undefined;
  if (isRecord(diagram) && !diagram.pie && !diagram.flow && !diagram.forum && !diagram.stakeholder && !diagram.chart) {
    const flagged = ANSWER_LISTS.some((list) => {
      const elements = diagram[list];
      return Array.isArray(elements) && elements.some((element) => isRecord(element) && Boolean(element.answer));
    });
    if (flagged) return true;
  }
  if (isRecord(diagram) && Array.isArray(diagram.curves)) {
    const derived = diagram.curves.some(
      (curve) => isRecord(curve) && isRecord(curve.derive) && V2_DERIVES.has(String(curve.derive.kind)),
    );
    if (derived) return true;
  }
  if (isRecord(diagram) && hasLastAnchor(diagram)) return true;
  return Object.values(value).some(hasV2Diagram);
}
