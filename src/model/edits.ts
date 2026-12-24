import { withAnswerKeyLayout, withAnswerKeyText } from './answerKeyLayout';
import { answerBlocksOf, withAnswerBlocks, type AnswerOwner } from './answerBlocks';
import { sourceLettersUsed } from './drq';
import { findCoverLine, setCoverLineFormat, setCoverLineText } from './cover';
import type {
  AnswerGraph,
  Band,
  BandField,
  BandFieldSide,
  BiText,
  ContentBlock,
  DiagramBlock,
  HeaderFooter,
  ImageBlock,
  LayoutElement,
  Question,
  RichText,
  RunFormatPatch,
  TableBlock,
  TextAlign,
  TextFormat,
  Worksheet,
} from './types';
import type { EditTarget, SchemeAddress } from '@/render/ir';
/*
 * A *value* import from `render/`, which `model/` otherwise avoids.
 *
 * It is safe here and only here: `render/diagram.ts` imports nothing but **types** from
 * `model/`, so the edge is one-way at runtime and no cycle forms. The alternative — a
 * second copy of the measurement in `model/` — is the thing the whole "one projection,
 * shared" rule exists to prevent: the panel, the page drag and the renderer would each
 * have their own idea of how tall a titled diagram is.
 */
import { diagramSize } from '@/render/diagram';
import { applyBandFieldSide, bandFieldSideText } from './bandSegments';
import {
  groupPoints,
  joinMarkPoint,
  mapSchemePointBlocks,
  pointBlocksOf,
  routeGroups,
  schemePointBlockLists,
  schemeRoutes,
  schemeTextAt,
  splitMarkPoint,
  withSchemeText,
  withoutEmptyMarkPoint,
  type SchemeTextSlot,
} from './markScheme';
import type { MarkScheme } from './markSchemeTypes';
import {
  applyRunFormat,
  commonRunFormat,
  insertBlank,
  isBiTextEmpty,
  normalizeRuns,
  replaceRichTextRange,
  richTextLength,
  sliceRichText,
  toRunPatch,
} from './text';
import { endsWithTab, tabPresetStops, tabPresetText, type TabPreset } from './tabStops';

type SchemeTarget = Extract<
  EditTarget,
  { kind: 'schemePoint' | 'schemeAlternative' | 'schemeLevel' | 'schemeEc' | 'schemeHeading' }
>;

/** The piece of scheme text a scheme target names, within its leaf's scheme. */
function schemeSlot(target: SchemeTarget): SchemeTextSlot {
  switch (target.kind) {
    case 'schemePoint':
      return { point: target.pointId };
    case 'schemeAlternative':
      return { point: target.pointId, alternative: target.index };
    case 'schemeLevel':
      return { level: target.levelId };
    case 'schemeEc':
      return { ec: target.descriptorId };
    case 'schemeHeading':
      return { heading: target.groupId };
  }
}

/** A leaf that may carry a scheme: a part, a sub-part or an essay. Read structurally (§ registry). */
type SchemeLeaf = { id: string; scheme?: MarkScheme; subParts?: SchemeLeaf[] };

/** The scheme of the leaf a scheme target addresses. */
function targetScheme(worksheet: Worksheet, target: SchemeAddress): MarkScheme | undefined {
  const question = worksheet.questions.find((entry) => entry.id === target.questionId);
  if (target.partId === undefined) return (question as { scheme?: MarkScheme } | undefined)?.scheme;
  const part = (question as { parts?: SchemeLeaf[] } | undefined)?.parts?.find(
    (entry) => entry.id === target.partId,
  );
  const leaf =
    target.subPartId === undefined
      ? part
      : part?.subParts?.find((sub) => sub.id === target.subPartId);
  return leaf?.scheme;
}

/** Write one piece of a leaf's scheme text; unchanged when the address no longer resolves. */
function applySchemeText(worksheet: Worksheet, target: SchemeTarget, text: BiText): Worksheet {
  return applyScheme(worksheet, target, (scheme) => withSchemeText(scheme, schemeSlot(target), text));
}

/**
 * Rewrite the scheme of the leaf `owner` addresses with `recipe`; unchanged when the address
 * no longer resolves or `recipe` returns the scheme it was given.
 */
function applyScheme(
  worksheet: Worksheet,
  owner: SchemeAddress,
  recipe: (scheme: MarkScheme) => MarkScheme,
): Worksheet {
  const scheme = targetScheme(worksheet, owner);
  if (!scheme) return worksheet;
  const next = recipe(scheme);
  if (next === scheme) return worksheet;
  const write = (leaf: SchemeLeaf): SchemeLeaf => ({ ...leaf, scheme: next });
  return mapQuestionById(worksheet, owner.questionId, (question) => {
    if (owner.partId === undefined) return { ...question, scheme: next } as Question;
    const parts = (question as { parts?: SchemeLeaf[] }).parts;
    if (!parts) return question;
    return {
      ...question,
      parts: parts.map((part) => {
        if (part.id !== owner.partId) return part;
        if (owner.subPartId === undefined) return write(part);
        return {
          ...part,
          subParts: part.subParts?.map((sub) => (sub.id === owner.subPartId ? write(sub) : sub)),
        };
      }),
    } as Question;
  });
}

type SchemePointTarget = Extract<EditTarget, { kind: 'schemePoint' }>;

/** Word's Enter in a mark point on the page (§ `splitMarkPoint`): one new point after it. */
export function splitSchemePoint(
  worksheet: Worksheet,
  target: SchemePointTarget,
  side: 'en' | 'zh',
  start: number,
  end: number,
  newId: string,
): Worksheet {
  return applyScheme(worksheet, target, (scheme) => splitMarkPoint(scheme, target.pointId, side, start, end, newId));
}

/** Word's Enter on an empty mark point ends the list (§ `withoutEmptyMarkPoint`). */
export function dropEmptySchemePoint(worksheet: Worksheet, target: SchemePointTarget): Worksheet {
  return applyScheme(worksheet, target, (scheme) => withoutEmptyMarkPoint(scheme, target.pointId));
}

/**
 * Whether the point holds figures (`MarkPoint.blocks`, k-0595): Enter on its empty line
 * starts the next point, as on a worded one, rather than ending the list.
 */
export function schemePointHasFigures(worksheet: Worksheet, target: SchemePointTarget): boolean {
  return schemeRoutes(targetScheme(worksheet, target)).some((route) =>
    routeGroups(route).some((group) =>
      groupPoints(group).some((point) => point.id === target.pointId && pointBlocksOf(point).length > 0),
    ),
  );
}

/** Word's Backspace / Delete at a mark point's edge (§ `joinMarkPoint`); `undefined` where there is none to join. */
export function joinSchemePoint(
  worksheet: Worksheet,
  target: SchemePointTarget,
  side: 'en' | 'zh',
  direction: 'backward' | 'forward',
): { worksheet: Worksheet; pointId: string; caret: number } | undefined {
  const scheme = targetScheme(worksheet, target);
  const joined = scheme && joinMarkPoint(scheme, target.pointId, side, direction);
  if (!joined) return undefined;
  return { worksheet: applyScheme(worksheet, target, () => joined.scheme), pointId: joined.pointId, caret: joined.caret };
}

/** A leaf that may carry a graph answer space. Read structurally (§ registry). */
type GraphLeaf = { id: string; answerGraph?: AnswerGraph; subParts?: GraphLeaf[] };

/**
 * Rewrite the graph answer space of the leaf `owner` addresses: `recipe` gets the box and
 * returns the next one, or undefined to remove it. Unchanged when the address no longer
 * resolves or the leaf has no box, so a stale handle firing late is simply dropped.
 */
export function applyAnswerGraph(
  worksheet: Worksheet,
  owner: SchemeAddress,
  recipe: (graph: AnswerGraph) => AnswerGraph | undefined,
): Worksheet {
  let changed = false;
  const write = <T extends GraphLeaf>(leaf: T): T => {
    if (!leaf.answerGraph) return leaf;
    const next = recipe(leaf.answerGraph);
    if (next === leaf.answerGraph) return leaf;
    changed = true;
    const copy: GraphLeaf = { ...leaf };
    if (next) copy.answerGraph = next;
    else delete copy.answerGraph;
    return copy as T;
  };
  const next = mapQuestionById(worksheet, owner.questionId, (question) => {
    if (owner.partId === undefined) return write(question as unknown as GraphLeaf) as unknown as Question;
    const parts = (question as { parts?: GraphLeaf[] }).parts;
    if (!parts) return question;
    return {
      ...question,
      parts: parts.map((part) => {
        if (part.id !== owner.partId) return part;
        if (owner.subPartId === undefined) return write(part);
        return {
          ...part,
          subParts: part.subParts?.map((sub) => (sub.id === owner.subPartId ? write(sub) : sub)),
        };
      }),
    } as Question;
  });
  return changed ? next : worksheet;
}

/**
 * Turn an `EditTarget` back into a document mutation (unit-testable without React).
 * Two properties: **addressed by id, never position**, and **patch, never replace** —
 * every write merges into the existing `BiText`, so English-only editing cannot clear
 * the Chinese side.
 */

/**
 * Rewrite one block by id, wherever it sits in a block list — including the two
 * children of a figure row, which are whole blocks in their own right. A patched
 * child is kept only when the patch preserved its kind: the row's shape is one
 * figure and one table by construction, and a stale handle must not be able to put
 * a paragraph where the figure goes.
 */
function patchBlocks(
  blocks: ContentBlock[],
  blockId: string,
  patch: (block: ContentBlock) => ContentBlock,
): ContentBlock[] {
  return blocks.map((block) => {
    if (block.id === blockId) return patch(block);
    // A source's body is an ordinary block list one level down (§`SourceBlock`), so it
    // recurses through this same function — the children are whole blocks, and every
    // edit that reaches a stem's table must reach one inside a source identically.
    if (block.kind === 'source') {
      return { ...block, blocks: patchBlocks(block.blocks, blockId, patch) };
    }
    if (block.kind === 'figureGrid') {
      // A grid's figures are whole blocks (k-0545); a patch keeps each one its own kind.
      let changed = false;
      const cells = block.cells.map((cell) => {
        if (cell.figure.id !== blockId) return cell;
        const figure = patch(cell.figure);
        if (figure.kind !== cell.figure.kind) return cell;
        changed = true;
        return { ...cell, figure: figure as typeof cell.figure };
      });
      return changed ? { ...block, cells } : block;
    }
    if (block.kind !== 'figureRow') return block;
    if (block.figure.id === blockId) {
      const figure = patch(block.figure);
      return figure.kind === block.figure.kind
        ? { ...block, figure: figure as typeof block.figure }
        : block;
    }
    if (block.table.id === blockId) {
      const table = patch(block.table);
      return table.kind === 'table' ? { ...block, table } : block;
    }
    return block;
  });
}

/**
 * Whether a source panel frames itself when its author has not said (§`SourceBlock`).
 *
 * **A body that is one table draws its own box already** — 2025 Source B is exactly
 * that shape: the label, the ruled table, the footnote, and no outer rule anywhere.
 * Framing it puts a box around a box, with the panel's own cell margins as a visible
 * gutter between the two, which is a shape neither reference paper prints.
 *
 * Everything else frames (2025 Source A's prose→table→prose mix, 2019 C's one-line
 * extract): loose blocks have no edge of their own, so the frame is what makes them
 * read as one source rather than as stray paragraphs.
 *
 * Derived from the content and never stored, so adding a paragraph to a one-table body
 * reframes the panel by itself. An author who disagrees sets `framed` explicitly.
 * Lives here rather than in `render/` because both the renderer and the sidebar need
 * it, and a component may not import the render module for it.
 */
export function defaultFramed(blocks: ContentBlock[]): boolean {
  return !(blocks.length === 1 && blocks[0].kind === 'table');
}

/**
 * A block list with figure-row children surfaced beside their rows — what every
 * *read* walk searches, so a block that `patchBlocks` can write is also findable.
 */
export function flattenBlocks(blocks: ContentBlock[]): ContentBlock[] {
  return blocks.flatMap((block): ContentBlock[] => {
    if (block.kind === 'figureRow') return [block, block.figure, block.table];
    if (block.kind === 'figureGrid') return [block, ...block.cells.map((cell) => cell.figure)];
    // A source surfaces its body beside itself, recursively — `patchBlocks` descends
    // into it, and the two walks must agree or an inner block is findable but
    // unwritable: a field a teacher can click and silently lose.
    if (block.kind === 'source') return [block, ...flattenBlocks(block.blocks)];
    return [block];
  });
}

/**
 * A leaf that may carry a model answer (§ `model/answerBlocks.ts`) and a marking scheme
 * whose points hold figures (`MarkPoint.blocks`, k-0595). The helpers below are the one
 * place every block walk reaches a leaf's teacher-only blocks, so the two kinds are found,
 * patched, inserted beside and deleted by exactly the same routes as a stem's.
 */
type AnswerDiagramOwner = AnswerOwner & { id: string; scheme?: MarkScheme };

/** A leaf's answer blocks as one list (none when empty), then each point's figures, so every read walk finds them by id. */
function answerDiagramList(owner: AnswerDiagramOwner): ContentBlock[][] {
  const blocks = answerBlocksOf(owner);
  return [...(blocks.length > 0 ? [blocks] : []), ...schemePointBlockLists(owner.scheme)];
}

/** Whether `blockId` sits anywhere in the leaf's answer blocks. */
function answerHolds(owner: AnswerDiagramOwner, blockId: string): boolean {
  return flattenBlocks(answerBlocksOf(owner)).some((block) => block.id === blockId);
}

/** Whether `blockId` sits among the figures of one of the leaf's mark points. */
function schemeHolds(owner: AnswerDiagramOwner, blockId: string): boolean {
  return schemePointBlockLists(owner.scheme).some((blocks) => flattenBlocks(blocks).some((block) => block.id === blockId));
}

/** The leaf with its points' figure lists passed through `map`; the leaf itself when none changes. */
function mapPointFigures<T extends AnswerDiagramOwner>(owner: T, map: (blocks: ContentBlock[]) => ContentBlock[]): T {
  const scheme = mapSchemePointBlocks(owner.scheme, map);
  return scheme === owner.scheme ? owner : { ...owner, scheme };
}

/** Patch a block of a leaf's answer or of a mark point by id; the leaf itself when neither holds it. */
function patchAnswerDiagram<T extends AnswerDiagramOwner>(
  owner: T,
  blockId: string,
  patch: (block: ContentBlock) => ContentBlock,
): T {
  if (schemeHolds(owner, blockId)) {
    return mapPointFigures(owner, (blocks) =>
      flattenBlocks(blocks).some((block) => block.id === blockId) ? patchBlocks(blocks, blockId, patch) : blocks,
    );
  }
  if (!answerHolds(owner, blockId)) return owner;
  return withAnswerBlocks(owner, patchBlocks(answerBlocksOf(owner), blockId, patch));
}

/** Drop `blockId` from a leaf's answer blocks or a point's figures with `strip` (the delete walk's own list rule). */
function clearAnswerDiagram<T extends AnswerDiagramOwner>(
  owner: T,
  blockId: string,
  strip: (blocks: ContentBlock[]) => ContentBlock[],
): T {
  if (schemeHolds(owner, blockId)) {
    return mapPointFigures(owner, (blocks) =>
      flattenBlocks(blocks).some((block) => block.id === blockId) ? strip(blocks) : blocks,
    );
  }
  if (!answerHolds(owner, blockId)) return owner;
  return withAnswerBlocks(owner, strip(answerBlocksOf(owner)));
}

/**
 * Every block list a question owns, at any depth. Question types differ in shape,
 * so this walks the optional `parts`/`subParts` structure generically rather than
 * switching on a concrete type id (§9).
 */
export function questionBlockLists(question: Question): ContentBlock[][] {
  const lists: ContentBlock[][] = [question.blocks, ...answerDiagramList(question)];
  const parts = (
    question as {
      parts?: Array<
        AnswerDiagramOwner & {
          blocks: ContentBlock[];
          blocksBefore?: ContentBlock[];
          subParts?: Array<AnswerDiagramOwner & { blocks: ContentBlock[] }>;
        }
      >;
    }
  ).parts;
  for (const part of parts ?? []) {
    // The unnumbered interlude above the part (§`QuestionPart.blocksBefore`), so a table
    // or diagram inside it edits, resizes and deletes by exactly the same route as one
    // in a stem.
    if (part.blocksBefore) lists.push(part.blocksBefore);
    lists.push(part.blocks);
    for (const sub of part.subParts ?? []) lists.push(sub.blocks, ...answerDiagramList(sub));
    // A leaf's model answer diagram is a one-block list, found like any stem figure.
    lists.push(...answerDiagramList(part));
  }
  // An option may carry its own blocks — a diagram answering the question, as in a
  // "which of these diagrams…" MCQ. Read structurally like `parts` above, so this stays
  // one generic walk rather than a branch on a concrete type id (§9): any future type
  // with `options` gets the same reach for free.
  const options = (question as { options?: Array<{ blocks?: ContentBlock[] }> }).options;
  for (const option of options ?? []) {
    if (option.blocks) lists.push(option.blocks);
  }
  return lists;
}

/**
 * Every block list a layout element owns. Only a stimulus carries blocks today, but
 * the walk reads the field structurally like `questionBlockLists` reads `parts`, so a
 * future block-bearing element joins every block edit for free.
 */
export function layoutBlockLists(element: LayoutElement): ContentBlock[][] {
  return 'blocks' in element ? [element.blocks] : [];
}

/**
 * Every block list in the document — questions at any depth, then layout elements.
 * The one enumeration every read walk uses, so a block that is findable is findable
 * everywhere: a stimulus diagram that resized but would not format was two walks
 * disagreeing about where blocks live.
 */
function* documentBlockLists(worksheet: Worksheet): Generator<ContentBlock[]> {
  // Flattened, so a figure row's children are as findable as the row itself.
  for (const question of worksheet.questions) {
    for (const blocks of questionBlockLists(question)) yield flattenBlocks(blocks);
  }
  for (const element of worksheet.layout) {
    for (const blocks of layoutBlockLists(element)) yield flattenBlocks(blocks);
  }
}

/**
 * The table block with this id, wherever in the document it sits. The page needs the
 * live rows to expand a swept cell range, and it holds ids rather than positions
 * (§ `cellSelection`), so the lookup has to run against the worksheet.
 */
/**
 * Every block id the document holds, at any depth: the questions' content, their answers
 * and marking points, the layout's. What a page that prints other nodes too (the Marking
 * scheme view's own tables) asks before offering a block's handles.
 */
export function documentBlockIds(worksheet: Worksheet): Set<string> {
  const ids = new Set<string>();
  for (const blocks of documentBlockLists(worksheet)) {
    for (const block of flattenBlocks(blocks)) ids.add(block.id);
  }
  return ids;
}

export function findTableBlock(
  worksheet: Worksheet,
  blockId: string,
): TableBlock | undefined {
  for (const blocks of documentBlockLists(worksheet)) {
    const match = blocks.find((block) => block.id === blockId);
    if (match?.kind === 'table') return match;
  }
  return undefined;
}

/** Does this question contain the given block anywhere? */
export function questionOwnsBlock(question: Question, blockId: string): boolean {
  return questionBlockLists(question).some((blocks) =>
    flattenBlocks(blocks).some((block) => block.id === blockId),
  );
}

/** The question a target belongs to, if it names one. Used to sync selection. */
export function targetQuestionId(worksheet: Worksheet, target: EditTarget): string | undefined {
  if ('questionId' in target) return target.questionId;
  if ('blockId' in target) {
    for (const question of worksheet.questions) {
      if (questionOwnsBlock(question, target.blockId)) return question.id;
    }
  }
  return undefined;
}

/**
 * A stable string address for an edit target, so the page and the sidebar can name the
 * same component without sharing a component tree.
 *
 * The page selects by `EditTarget`; the sidebar renders inputs. Scrolling the matching
 * input into view needs the two to agree on an identity, and an object cannot be a DOM
 * attribute. So each panel control carries `data-edit-target={editTargetKey(target)}`
 * and the Inspector looks the selection up by that key.
 *
 * Ids only, never positions — a control found by index would follow the wrong option
 * the moment one was reordered. `mcqStatement` is the single exception the model
 * itself keys by index.
 */
export function editTargetKey(target: EditTarget): string {
  switch (target.kind) {
    case 'blockText':
    case 'blockCaption':
    case 'sourceLabel':
    case 'sourceFootnote':
      return `${target.kind}:${target.blockId}`;
    case 'tableCell':
      return `tableCell:${target.blockId}:${target.cellId}`;
    case 'mcqOption':
      return `mcqOption:${target.optionId}`;
    case 'mcqStatement':
      return `mcqStatement:${target.questionId}:${target.index}`;
    case 'mcqExplanation':
      return `mcqExplanation:${target.questionId}`;
    case 'mcqRationale':
      return `mcqRationale:${target.optionId}`;
    case 'mcqProvenance':
      return `mcqProvenance:${target.questionId}`;
    case 'questionAnswer':
      return `questionAnswer:${target.questionId}`;
    case 'partAnswer':
      return `partAnswer:${target.partId}`;
    case 'subPartAnswer':
      return `subPartAnswer:${target.subPartId}`;
    case 'schemePoint':
      return `schemePoint:${target.pointId}`;
    case 'schemeAlternative':
      return `schemeAlternative:${target.pointId}:${target.index}`;
    case 'schemeLevel':
      return `schemeLevel:${target.levelId}`;
    case 'schemeEc':
      return `schemeEc:${target.descriptorId}`;
    case 'schemeHeading':
      return `schemeHeading:${target.groupId}`;
    case 'layoutText':
      return `layoutText:${target.elementId}`;
    case 'labelListCell':
      return `labelListCell:${target.rowId}:${target.column}`;
    case 'bandField':
      return `bandField:${target.fieldId}:${target.side ?? 'prefix'}`;
    case 'coverLine':
      return `coverLine:${target.lineId}`;
    case 'coverField':
      return `coverField:${target.field}`;
    default:
      return target.kind;
  }
}

/**
 * The layout element a target belongs to, if it names one. The twin of
 * `targetQuestionId`, for the same purpose: a component selected on the page selects
 * the item that contains it, and a stimulus owns blocks exactly as a question does.
 *
 * `layoutText` and `labelListCell` name their element outright; a block target (cell,
 * caption, source line included) has to be searched for,
 * flattened so a figure row's children resolve to the same owner as the row.
 */
export function targetLayoutElementId(
  worksheet: Worksheet,
  target: EditTarget,
): string | undefined {
  if ('elementId' in target) return target.elementId;
  if ('blockId' in target) {
    for (const element of worksheet.layout) {
      for (const blocks of layoutBlockLists(element)) {
        if (flattenBlocks(blocks).some((block) => block.id === target.blockId)) return element.id;
      }
    }
  }
  return undefined;
}

/**
 * Splice `created` in directly after the block `afterId` in this list, descending
 * into source bodies. A figure row's children count as the row's own position — the
 * pair is fixed by construction, so "after the figure" means after the row.
 * Returns undefined when the list does not contain the target.
 */
function spliceAfterInList(
  blocks: ContentBlock[],
  afterId: string,
  created: ContentBlock,
): ContentBlock[] | undefined {
  const index = blocks.findIndex(
    (block) =>
      block.id === afterId ||
      (block.kind === 'figureRow' &&
        (block.figure.id === afterId || block.table.id === afterId)) ||
      (block.kind === 'figureGrid' && block.cells.some((cell) => cell.figure.id === afterId)),
  );
  if (index !== -1) {
    const next = [...blocks];
    next.splice(index + 1, 0, created);
    return next;
  }
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.kind !== 'source') continue;
    const inner = spliceAfterInList(block.blocks, afterId, created);
    if (inner) {
      const next = [...blocks];
      next[i] = { ...block, blocks: inner };
      return next;
    }
  }
  return undefined;
}

/**
 * Insert a new block directly after an existing one, wherever it sits — the page's
 * own insert route (§ the context menu). Walks the same lists `mapAllBlocks` writes,
 * but **preserves the identity of every untouched question**: the per-question render
 * cache is keyed on the question object, and a whole-document identity churn would
 * cold-start it for one insert.
 */
export function insertBlockAfter(
  worksheet: Worksheet,
  afterId: string,
  created: ContentBlock,
): Worksheet {
  let done = false;
  const tryList = (blocks: ContentBlock[]): ContentBlock[] => {
    if (done) return blocks;
    const next = spliceAfterInList(blocks, afterId, created);
    if (!next) return blocks;
    done = true;
    return next;
  };

  /** A leaf's answer blocks (§ `model/answerBlocks.ts`): inserting after the old model
   *  diagram turns the pair into a list, stored in the shape that holds it. */
  const tryAnswer = <T extends AnswerOwner & { scheme?: MarkScheme }>(leaf: T): T => {
    if (done) return leaf;
    const current = answerBlocksOf(leaf);
    const next = tryList(current);
    if (next !== current) return withAnswerBlocks(leaf, next);
    // A mark point's figures (k-0595): a block inserted after one stays in that point.
    const scheme = mapSchemePointBlocks(leaf.scheme, tryList);
    return scheme === leaf.scheme ? leaf : { ...leaf, scheme };
  };

  const questions = worksheet.questions.map((question) => {
    if (done) return question;
    const blocks = tryList(question.blocks);
    if (blocks !== question.blocks) return { ...question, blocks } as Question;
    const answered = tryAnswer(question as AnswerOwner);
    if (answered !== question) return answered as Question;

    const shaped = question as {
      parts?: Array<
        AnswerOwner & {
          blocks: ContentBlock[];
          blocksBefore?: ContentBlock[];
          subParts?: Array<AnswerOwner & { blocks: ContentBlock[] }>;
        }
      >;
      options?: Array<{ blocks?: ContentBlock[] }>;
    };
    if (shaped.parts) {
      const parts = shaped.parts.map((part) => {
        if (done) return part;
        if (part.blocksBefore) {
          const blocksBefore = tryList(part.blocksBefore);
          if (blocksBefore !== part.blocksBefore) return { ...part, blocksBefore };
        }
        const partBlocks = tryList(part.blocks);
        if (partBlocks !== part.blocks) return { ...part, blocks: partBlocks };
        if (part.subParts) {
          const subParts = part.subParts.map((sub) => {
            if (done) return sub;
            const subBlocks = tryList(sub.blocks);
            return subBlocks !== sub.blocks ? { ...sub, blocks: subBlocks } : tryAnswer(sub);
          });
          if (subParts.some((sub, i) => sub !== part.subParts![i])) {
            return { ...part, subParts };
          }
        }
        return tryAnswer(part);
      });
      if (parts.some((part, i) => part !== shaped.parts![i])) {
        return { ...question, parts } as Question;
      }
    }
    if (shaped.options) {
      const options = shaped.options.map((option) => {
        if (done || !option.blocks) return option;
        const optionBlocks = tryList(option.blocks);
        return optionBlocks !== option.blocks ? { ...option, blocks: optionBlocks } : option;
      });
      if (options.some((option, i) => option !== shaped.options![i])) {
        return { ...question, options } as Question;
      }
    }
    return question;
  });

  const layout = worksheet.layout.map((element) => {
    if (done || !('blocks' in element)) return element;
    const blocks = tryList(element.blocks);
    return blocks !== element.blocks ? { ...element, blocks } : element;
  });

  return done ? { ...worksheet, questions, layout } : worksheet;
}

/**
 * Whether this block sits inside a source panel's body — where "+ Source" is
 * withheld, a source may not contain another (§`SourceBlock`).
 */
export function insideSourceBody(worksheet: Worksheet, blockId: string): boolean {
  for (const blocks of documentBlockLists(worksheet)) {
    for (const block of blocks) {
      if (
        block.kind === 'source' &&
        flattenBlocks(block.blocks).some((inner) => inner.id === blockId)
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * How many Source letters the list holding this block has used — the seed for the
 * next panel's letter, as the sidebar strip counts them (`drq.ts:sourceLettersUsed`:
 * a part kept with Sources C and D alone has used four). A source cannot nest, so
 * the containing list's own blocks are exactly the panels.
 */
export function sourceCountAround(worksheet: Worksheet, blockId: string): number {
  for (const blocks of documentBlockLists(worksheet)) {
    if (blocks.some((block) => block.id === blockId)) {
      return sourceLettersUsed(blocks);
    }
  }
  return 0;
}

/**
 * Apply an edit to a block anywhere in the document.
 *
 * A question or layout element the edit does not reach comes back as the very same object:
 * the render cache and `ItemBody` recognise "unchanged" by identity (SYSTEM_ARCHITECTURE
 * § The per-keystroke render path), so a copy of it redraws it on every key press.
 */
function mapAllBlocks(
  worksheet: Worksheet,
  blockId: string,
  write: (block: ContentBlock) => ContentBlock,
): Worksheet {
  let reached = false;
  const patch = (block: ContentBlock): ContentBlock => {
    reached = true;
    return write(block);
  };

  const mapQuestion = (question: Question): Question => {
    reached = false;
    const next = patchAnswerDiagram(
      { ...question, blocks: patchBlocks(question.blocks, blockId, patch) } as Question,
      blockId,
      patch,
    );
    const parts = (
      next as {
        parts?: Array<
          AnswerDiagramOwner & {
            blocks: ContentBlock[];
            blocksBefore?: ContentBlock[];
            subParts?: Array<AnswerDiagramOwner & { blocks: ContentBlock[] }>;
          }
        >;
      }
    ).parts;
    if (parts) {
      // A leaf's answer diagram takes the same patch, mirroring `questionBlockLists`.
      (next as { parts: unknown }).parts = parts.map((part) =>
        patchAnswerDiagram(
          {
            ...part,
            blocksBefore: part.blocksBefore
              ? patchBlocks(part.blocksBefore, blockId, patch)
              : part.blocksBefore,
            blocks: patchBlocks(part.blocks, blockId, patch),
            subParts: part.subParts?.map((sub) =>
              patchAnswerDiagram(
                { ...sub, blocks: patchBlocks(sub.blocks, blockId, patch) },
                blockId,
                patch,
              ),
            ),
          },
          blockId,
          patch,
        ),
      );
    }
    // An option's own blocks, so a diagram inside an option resizes and edits by exactly
    // the same route as one in a stem. Read structurally, mirroring `questionBlockLists`
    // — the two must reach the same lists or a block would be findable but unwritable.
    const options = (next as { options?: Array<{ blocks?: ContentBlock[] }> }).options;
    if (options) {
      (next as { options: unknown }).options = options.map((option) =>
        option.blocks ? { ...option, blocks: patchBlocks(option.blocks, blockId, patch) } : option,
      );
    }
    return reached ? next : question;
  };

  return {
    ...worksheet,
    questions: worksheet.questions.map(mapQuestion),
    // A layout element's own blocks — the stimulus — take the identical patch, so a
    // table or diagram inside one edits, resizes and deletes by the same route as one
    // in a stem. Mirrors `layoutBlockLists`: the read and the write must reach the
    // same lists or a block would be findable but unwritable.
    layout: worksheet.layout.map((element) => {
      if (!('blocks' in element)) return element;
      reached = false;
      const blocks = patchBlocks(element.blocks, blockId, patch);
      return reached ? { ...element, blocks } : element;
    }),
  };
}

/** Write `text` to one band field, leaving field kinds that have no text alone. */
/**
 * Write authored text into one side of a band field.
 *
 * Every kind is writable now, not just `text`. A computed field is authored wording
 * around a derived value, and `applyBandFieldSide` knows where each kind stores its
 * wording — so this no longer decides which fields are editable, only which field is
 * named. The previous `field.kind === 'text'` guard was the reason a `fillIn` label
 * could be typed into and silently discarded: the IR advertised it as editable while
 * this dropped the write on the floor.
 */
function patchBandFields(
  fields: BandField[] | undefined,
  fieldId: string,
  side: BandFieldSide,
  text: BiText,
): BandField[] {
  return (fields ?? []).map((field) =>
    field.id === fieldId ? applyBandFieldSide(field, side, text) : field,
  );
}

/**
 * Layout elements that carry authored text and per-element formatting.
 *
 * `section` is one of them: a section heading is typed on the page like any other
 * heading now, so the same `layoutText` target that reaches a note reaches it too.
 * Defined once because "which kinds have text?" is asked when writing text, when
 * merging formatting, and when reading formatting back — three answers that must agree.
 */
type TextLayoutElement = Extract<
  LayoutElement,
  { kind: 'heading' | 'text' | 'partHeader' | 'section' }
>;

function isTextLayoutElement(element: LayoutElement): element is TextLayoutElement {
  return (
    element.kind === 'heading' ||
    element.kind === 'text' ||
    element.kind === 'partHeader' ||
    element.kind === 'section'
  );
}

/** Map one layout element by id, leaving the rest of the document alone. */
function mapLayoutElement(
  worksheet: Worksheet,
  target: { elementId: string },
  patch: (element: LayoutElement) => LayoutElement,
): Worksheet {
  return {
    ...worksheet,
    layout: worksheet.layout.map((element) =>
      element.id === target.elementId ? patch(element) : element,
    ),
  };
}

/** Map one question by id, leaving the rest of the document alone. */
function mapQuestionById(
  worksheet: Worksheet,
  questionId: string,
  patch: (question: Question) => Question,
): Worksheet {
  return {
    ...worksheet,
    questions: worksheet.questions.map((question) =>
      question.id === questionId ? patch(question) : question,
    ),
  };
}

/** Set an optional note field, dropping the key when the text is empty. */
export function withNote<T extends object>(owner: T, key: string, text: BiText): T {
  const { [key]: _previous, ...rest } = owner as Record<string, unknown>;
  void _previous;
  return (isBiTextEmpty(text) ? rest : { ...rest, [key]: text }) as T;
}

/**
 * Write `text` to the field named by `target`.
 *
 * Returns the worksheet unchanged when the target no longer resolves — a block that
 * was deleted while its editor was open, say — so a stale edit is dropped rather
 * than throwing or corrupting the document.
 */
export function applyEditTarget(
  worksheet: Worksheet,
  target: EditTarget,
  text: BiText,
): Worksheet {
  switch (target.kind) {
    case 'worksheetTitle':
      return { ...worksheet, title: text };

    case 'worksheetInstructions':
      return { ...worksheet, instructions: text };

    // The answer key's own lines (§ `Worksheet.answerKeyLayout`). An emptied title is
    // no override (the derived one prints again); the subtitle stays, emptied, until
    // it is switched off or deleted.
    case 'answerKeyTitle':
    case 'answerKeySubtitle': {
      const field = target.kind === 'answerKeyTitle' ? 'title' : 'subtitle';
      const value = field === 'title' && isBiTextEmpty(text) ? undefined : text;
      return withAnswerKeyLayout(worksheet, withAnswerKeyText(worksheet.answerKeyLayout, field, value));
    }

    case 'blockText':
      return mapAllBlocks(worksheet, target.blockId, (block) =>
        block.kind === 'paragraph' ? { ...block, text } : block,
      );

    case 'layoutText':
      return mapLayoutElement(worksheet, target, (element) =>
        isTextLayoutElement(element) ? { ...element, text } : element,
      );

    case 'labelListCell':
      return mapLayoutElement(worksheet, target, (element) =>
        element.kind !== 'labelList'
          ? element
          : {
              ...element,
              rows: element.rows.map((row) =>
                row.id === target.rowId ? { ...row, [target.column]: text } : row,
              ),
            },
      );

    // The cover is a page of its own, not part of the flow, so it gets its own writes
    // rather than a walk (§ `model/cover.ts`).
    case 'coverLine':
      return worksheet.cover
        ? { ...worksheet, cover: setCoverLineText(worksheet.cover, target.lineId, text) }
        : worksheet;

    case 'coverField':
      return worksheet.cover
        ? { ...worksheet, cover: { ...worksheet.cover, [target.field]: text } }
        : worksheet;

    // Bands live on the worksheet, not in a section, so they get their own walk. Only
    // authored text is writable; a derived total has nowhere to write back to.
    //
    // All five band lists are walked — masthead, header, footer and each edge's page-1
    // variant — because a `bandField` target carries only a field id and the same `Band`
    // model backs every one of them.
    case 'bandField': {
      // Defaulted rather than required, so a target built before sides existed still
      // writes the text it always wrote — a `text` field's prefix is its whole text.
      const side = target.side ?? 'prefix';
      const patchBands = (bands: Band[] | undefined) =>
        (bands ?? []).map((band) => ({
          ...band,
          zones: {
            left: patchBandFields(band.zones?.left, target.fieldId, side, text),
            center: patchBandFields(band.zones?.center, target.fieldId, side, text),
            right: patchBandFields(band.zones?.right, target.fieldId, side, text),
          },
        }));
      const patchEdge = (value: HeaderFooter | undefined): HeaderFooter | undefined =>
        value
          ? {
              ...value,
              bands: patchBands(value.bands),
              ...(value.firstPage
                ? { firstPage: { ...value.firstPage, bands: patchBands(value.firstPage.bands) } }
                : {}),
            }
          : value;

      return {
        ...worksheet,
        bands: worksheet.bands ? patchBands(worksheet.bands) : worksheet.bands,
        header: patchEdge(worksheet.header),
        footer: patchEdge(worksheet.footer),
      };
    }

    case 'blockCaption':
      return mapAllBlocks(worksheet, target.blockId, (block) =>
        block.kind === 'table' || block.kind === 'image' ? { ...block, caption: text } : block,
      );

    // A source panel's own two lines. Each drops the field when it is emptied, and
    // its placement with it — the rule every optional-text write path follows, or a
    // field cleared with ⌘A-Backspace keeps printing a phantom blank line.
    case 'sourceLabel':
      return mapAllBlocks(worksheet, target.blockId, (block) =>
        block.kind === 'source'
          ? { ...block, label: isBiTextEmpty(text) ? undefined : text }
          : block,
      );

    case 'sourceFootnote':
      return mapAllBlocks(worksheet, target.blockId, (block) =>
        block.kind === 'source'
          ? { ...block, footnote: isBiTextEmpty(text) ? undefined : text }
          : block,
      );

    case 'tableCell':
      return mapAllBlocks(worksheet, target.blockId, (block) =>
        block.kind !== 'table'
          ? block
          : {
              ...block,
              rows: block.rows.map((row) => ({
                ...row,
                cells: row.cells.map((cell) =>
                  cell.id === target.cellId ? { ...cell, text } : cell,
                ),
              })),
            },
      );

    case 'mcqOption':
      return mapQuestionById(worksheet, target.questionId, (question) => {
        const options = (question as { options?: Array<{ id: string }> }).options;
        if (!options) return question;
        return {
          ...question,
          options: options.map((option) =>
            option.id === target.optionId ? { ...option, text } : option,
          ),
        } as Question;
      });

    case 'mcqStatement':
      return mapQuestionById(worksheet, target.questionId, (question) => {
        const statements = (question as { statements?: BiText[] }).statements;
        if (!statements || !statements[target.index]) return question;
        return {
          ...question,
          statements: statements.map((statement, index) =>
            index === target.index ? text : statement,
          ),
        } as Question;
      });

    case 'mcqExplanation':
      return mapQuestionById(
        worksheet,
        target.questionId,
        (question) => ({ ...question, explanation: text }) as Question,
      );

    // Optional notes: a cleared one drops its key (§ A field cleared to nothing).
    case 'mcqRationale':
      return mapQuestionById(worksheet, target.questionId, (question) => {
        const options = (question as { options?: Array<{ id: string }> }).options;
        if (!options) return question;
        return {
          ...question,
          options: options.map((option) =>
            option.id === target.optionId ? withNote(option, 'rationale', text) : option,
          ),
        } as Question;
      });

    case 'mcqProvenance':
      return mapQuestionById(
        worksheet,
        target.questionId,
        (question) => withNote(question, 'provenance', text) as Question,
      );

    case 'questionAnswer':
      return mapQuestionById(
        worksheet,
        target.questionId,
        (question) => ({ ...question, answer: text }) as Question,
      );

    case 'partAnswer':
      return mapQuestionById(worksheet, target.questionId, (question) => {
        const parts = (question as { parts?: Array<{ id: string }> }).parts;
        if (!parts) return question;
        return {
          ...question,
          parts: parts.map((part) => (part.id === target.partId ? { ...part, answer: text } : part)),
        } as Question;
      });

    case 'subPartAnswer':
      return mapQuestionById(worksheet, target.questionId, (question) => {
        const parts = (question as { parts?: Array<{ id: string; subParts?: Array<{ id: string }> }> })
          .parts;
        if (!parts) return question;
        return {
          ...question,
          parts: parts.map((part) =>
            part.id !== target.partId
              ? part
              : {
                  ...part,
                  subParts: part.subParts?.map((sub) =>
                    sub.id === target.subPartId ? { ...sub, answer: text } : sub,
                  ),
                },
          ),
        } as Question;
      });

    case 'schemePoint':
    case 'schemeAlternative':
    case 'schemeLevel':
    case 'schemeEc':
    case 'schemeHeading':
      return applySchemeText(worksheet, target, text);

    default:
      return worksheet;
  }
}

/**
 * Which targets carry their own formatting.
 *
 * Formatting attaches to whole elements, not to the two language sides separately: a
 * heading is one paragraph in Word regardless of how many languages it stacks, so
 * per-side sizes could not be exported faithfully.
 */
export function isFormattable(target: EditTarget): boolean {
  return (
    target.kind === 'worksheetTitle' ||
    target.kind === 'worksheetInstructions' ||
    target.kind === 'blockText' ||
    target.kind === 'layoutText' ||
    target.kind === 'bandField' ||
    // A cover line is ordinary text on the page: its size and weight are the whole point
    // of a cover, so the toolbar has to reach it (§ `model/cover.ts`).
    target.kind === 'coverLine' ||
    // A source's label and footnote are authored text on the paper — the reference
    // bolds "Source A" and sets its footnote in italic, so the toolbar must reach both.
    target.kind === 'sourceLabel' ||
    target.kind === 'sourceFootnote' ||
    /*
     * A table cell formats like any other text element.
     *
     * It was the one editable surface on the page the toolbar refused: a teacher could
     * type into a cell but not bold it, so the panel's own note ("type on the page") led
     * to a field the page's own controls did not serve. That matters more in a table than
     * anywhere else, because an HKDSE table has no header row to carry emphasis —
     * per-cell formatting is *the* mechanism a distribution table's headings use (§tables).
     */
    target.kind === 'tableCell' ||
    // Alignment only (`isAlignOnly`): the question's `optionAlign` / `statementAlign`,
    // shared by its options / statements.
    target.kind === 'mcqOption' ||
    target.kind === 'mcqStatement' ||
    formatsThroughRuns(target)
  );
}

/**
 * Answer and marking-scheme text (k-0638): formatted on the page with the same bar as the
 * question's paragraphs, but with no paragraph format of its own to store — the leaf has one
 * answer text, not a block. So the bar's size, bold, italic, underline, colour and font go
 * onto the characters: words selected format those words, as everywhere; none selected
 * format every character of both languages. Alignment and tab stops, which only a
 * paragraph can carry, are not offered (`Preview` `formatBar`). Every backend already
 * prints run formatting, so nothing new is stored and an older build prints it the same.
 */
export function formatsThroughRuns(target: EditTarget): boolean {
  switch (target.kind) {
    case 'questionAnswer':
    case 'partAnswer':
    case 'subPartAnswer':
    case 'schemePoint':
    case 'schemeAlternative':
    case 'schemeLevel':
    case 'schemeEc':
    case 'schemeHeading':
      return true;
    default:
      return false;
  }
}

/** `patch` on every character of a run-formatted target (`formatsThroughRuns`). */
function applyFormatThroughRuns(worksheet: Worksheet, target: EditTarget, patch: TextFormat): Worksheet {
  const runPatch = toRunPatch(patch);
  if (Object.keys(runPatch).length === 0) return worksheet;
  const current = textOfTarget(worksheet, target);
  if (!current) return worksheet;
  const whole = (runs: RichText) => applyRunFormat(runs, 0, richTextLength(runs), runPatch);
  const en = whole(current.en);
  const zh = whole(current.zh);
  if (en === current.en && zh === current.zh) return worksheet;
  return applyEditTarget(worksheet, target, { ...current, en, zh });
}

/** What every character of a run-formatted target agrees on, as the bar reads a format. */
function formatThroughRuns(worksheet: Worksheet, target: EditTarget): TextFormat | undefined {
  const text = textOfTarget(worksheet, target);
  if (!text) return undefined;
  const sides = [text.en, text.zh].filter((runs) => richTextLength(runs) > 0);
  if (sides.length === 0) return undefined;
  const commons = sides.map((runs) => commonRunFormat(runs, 0, richTextLength(runs)));
  const format: TextFormat = {};
  for (const key of ['fontSize', 'color', 'bold', 'italic', 'underline', 'fonts'] as const) {
    const values = commons.map((common) => common[key]);
    const first = values[0];
    if (first === undefined) continue;
    const same = values.every((value) => JSON.stringify(value) === JSON.stringify(first));
    if (same) (format as Record<string, unknown>)[key] = first;
  }
  return Object.keys(format).length > 0 ? format : undefined;
}

/**
 * Targets whose one format is alignment, stored on their owner rather than per element:
 * an MC option aligns with its siblings (`McqQuestion.optionAlign`), a statement with its
 * own (`McqQuestion.statementAlign`). The bar offers them
 * the alignment group alone, and only where they print as a paragraph of their own.
 */
export function isAlignOnly(target: EditTarget): boolean {
  return target.kind === 'mcqStatement';
}

/**
 * An MC option (k-0893): its characters format like a stem's (size, bold, italic, underline,
 * colour, font, onto the runs, whole field or selected words), while its alignment stays the
 * question's one `optionAlign` shared by every option. Nothing new is stored: option text was
 * always runs, and every backend already prints them.
 */
export function isOptionTarget(target: EditTarget): boolean {
  return target.kind === 'mcqOption';
}

/**
 * The alignments an MC option may store: Justify on a plain document, Left to opt out of
 * a justified one. Centre and right are not offered, since Word may move a list letter
 * that the preview keeps in its gutter.
 */
export type OptionAlign = Extract<TextAlign, 'justify' | 'left'>;

/**
 * Whether options storing `stored` print justified. A stored centre or right (never
 * written any more, still rendered) prints as itself, so it is not justified.
 */
export function optionPrintsJustified(stored: TextAlign | undefined, documentJustifies: boolean): boolean {
  return stored === undefined ? documentJustifies : stored === 'justify';
}

/**
 * What one press of the option bar's Justify stores: the opposite of what prints,
 * written as the least that makes it print so. A plain document toggles absent ↔
 * justify; a justified one (`Worksheet.justifyText`) toggles absent ↔ left.
 */
export function nextOptionAlign(
  stored: TextAlign | undefined,
  documentJustifies: boolean,
): OptionAlign | undefined {
  const justify = !optionPrintsJustified(stored, documentJustifies);
  if (justify) return documentJustifies ? undefined : 'justify';
  return documentJustifies ? 'left' : undefined;
}

/**
 * Merge `patch` into the formatting of the element named by `target`.
 *
 * Merging rather than replacing lets the toolbar send one property at a time, and
 * an explicitly `undefined` value clears an override so the named style takes over
 * again. Non-formattable targets are returned unchanged.
 */
export function applyFormatTarget(
  worksheet: Worksheet,
  target: EditTarget,
  patch: TextFormat,
): Worksheet {
  const merge = (current: TextFormat | undefined): TextFormat | undefined => {
    const next: TextFormat = { ...current, ...patch };
    // Drop keys that were cleared, then drop the object entirely once nothing is
    // overridden, so a reset leaves no empty husk in the saved document.
    for (const key of Object.keys(next) as Array<keyof TextFormat>) {
      if (next[key] === undefined) delete next[key];
    }
    return Object.keys(next).length > 0 ? next : undefined;
  };

  if (formatsThroughRuns(target)) return applyFormatThroughRuns(worksheet, target, patch);

  switch (target.kind) {
    case 'worksheetTitle':
      return { ...worksheet, titleFormat: merge(worksheet.titleFormat) };

    case 'worksheetInstructions':
      return { ...worksheet, instructionsFormat: merge(worksheet.instructionsFormat) };


    case 'blockText':
      return mapAllBlocks(worksheet, target.blockId, (block) =>
        block.kind === 'paragraph' ? { ...block, format: merge(block.format) } : block,
      );

    case 'tableCell':
      return mapTableBlock(worksheet, target.blockId, (block) => ({
        ...block,
        rows: block.rows.map((row) => ({
          ...row,
          cells: row.cells.map((cell) =>
            cell.id === target.cellId ? { ...cell, format: merge(cell.format) } : cell,
          ),
        })),
      }));

    case 'layoutText':
      return mapLayoutElement(worksheet, target, (element) =>
        isTextLayoutElement(element) ? { ...element, format: merge(element.format) } : element,
      );

    case 'mcqOption':
    case 'mcqStatement': {
      // An option's characters take the run formats (k-0893); the rest of its patch is
      // alignment, which belongs to the question (below).
      if (target.kind === 'mcqOption') {
        const { align: _align, ...charPatch } = patch;
        void _align;
        const formatted = applyFormatThroughRuns(worksheet, target, charPatch);
        if (!('align' in patch)) return formatted;
        worksheet = formatted;
      }
      // Only `align` has a home here, and only justify or left (`OptionAlign`); every
      // other key or value is ignored (`isAlignOnly`).
      if (!('align' in patch)) return worksheet;
      if (patch.align !== undefined && patch.align !== 'justify' && patch.align !== 'left') return worksheet;
      const key = target.kind === 'mcqOption' ? 'optionAlign' : 'statementAlign';
      const hasItems = target.kind === 'mcqOption' ? 'options' : 'statements';
      return mapQuestionById(worksheet, target.questionId, (question) => {
        if (!(hasItems in question)) return question;
        const { [key]: _previous, ...rest } = question as Question & Partial<Record<typeof key, TextAlign>>;
        void _previous;
        return (patch.align ? { ...rest, [key]: patch.align } : rest) as Question;
      });
    }

    case 'coverLine':
      return worksheet.cover
        ? { ...worksheet, cover: setCoverLineFormat(worksheet.cover, target.lineId, patch) }
        : worksheet;

    case 'bandField': {
      /*
       * Every band list, not just the masthead.
       *
       * A `bandField` target names a field by id alone, and the identical `Band` model
       * backs the masthead, the header, the footer and each of their page-1 variants —
       * so formatting that searched only `worksheet.bands` silently did nothing when the
       * selected field lived in a header, which is exactly what "cannot change the text
       * settings in the header" looked like.
       */
      const mapFields = (fields: BandField[] | undefined) =>
        (fields ?? []).map((field) =>
          field.id === target.fieldId ? { ...field, format: merge(field.format) } : field,
        );
      const mapBands = (bands: Band[] | undefined) =>
        (bands ?? []).map((band) => ({
          ...band,
          zones: {
            left: mapFields(band.zones?.left),
            center: mapFields(band.zones?.center),
            right: mapFields(band.zones?.right),
          },
        }));
      const mapEdge = (value: HeaderFooter | undefined): HeaderFooter | undefined =>
        value
          ? {
              ...value,
              bands: mapBands(value.bands),
              ...(value.firstPage
                ? { firstPage: { ...value.firstPage, bands: mapBands(value.firstPage.bands) } }
                : {}),
            }
          : value;

      return {
        ...worksheet,
        bands: worksheet.bands ? mapBands(worksheet.bands) : worksheet.bands,
        header: mapEdge(worksheet.header),
        footer: mapEdge(worksheet.footer),
      };
    }

    default:
      return worksheet;
  }
}

/** The formatting currently in effect on a target, for showing toolbar state. */
export function formatOfTarget(
  worksheet: Worksheet,
  target: EditTarget,
): TextFormat | undefined {
  if (formatsThroughRuns(target)) return formatThroughRuns(worksheet, target);
  switch (target.kind) {
    case 'worksheetTitle':
      return worksheet.titleFormat;
    case 'worksheetInstructions':
      return worksheet.instructionsFormat;
    case 'blockText': {
      for (const blocks of documentBlockLists(worksheet)) {
        const match = blocks.find((block) => block.id === target.blockId);
        if (match && match.kind === 'paragraph') return match.format;
      }
      return undefined;
    }
    case 'tableCell': {
      // Searched the same way `applyFormatTarget` writes, so the toolbar reports the
      // state of the cell it is about to change.
      for (const blocks of documentBlockLists(worksheet)) {
        const match = blocks.find((block) => block.id === target.blockId);
        if (match && match.kind === 'table') {
          for (const row of match.rows) {
            const cell = row.cells.find((entry) => entry.id === target.cellId);
            if (cell) return cell.format;
          }
        }
      }
      return undefined;
    }
    case 'layoutText': {
      const element = worksheet.layout.find((entry) => entry.id === target.elementId);
      return element && isTextLayoutElement(element) ? element.format : undefined;
    }
    case 'mcqOption':
    case 'mcqStatement': {
      const question = worksheet.questions.find((entry) => entry.id === target.questionId);
      const align = (question as { optionAlign?: TextAlign; statementAlign?: TextAlign } | undefined)?.[
        target.kind === 'mcqOption' ? 'optionAlign' : 'statementAlign'
      ];
      const chars = target.kind === 'mcqOption' ? formatThroughRuns(worksheet, target) : undefined;
      if (!chars && !align) return undefined;
      return { ...chars, ...(align ? { align } : {}) };
    }
    case 'coverLine':
      return worksheet.cover
        ? findCoverLine(worksheet.cover, target.lineId)?.format
        : undefined;
    case 'bandField': {
      // Searched in the same order `applyFormatTarget` writes, so the toolbar always
      // reports the state of the field it is about to change.
      const lists: Array<Band[] | undefined> = [
        worksheet.bands,
        worksheet.header?.bands,
        worksheet.header?.firstPage?.bands,
        worksheet.footer?.bands,
        worksheet.footer?.firstPage?.bands,
      ];
      for (const bands of lists) {
        for (const band of bands ?? []) {
          for (const zone of ['left', 'center', 'right'] as const) {
            const match = band.zones?.[zone]?.find((field) => field.id === target.fieldId);
            if (match) return match.format;
          }
        }
      }
      return undefined;
    }
    default:
      return undefined;
  }
}

/**
 * The current text of a target, or undefined when it no longer resolves.
 *
 * Needed by the per-run path: formatting a *range* has to read the runs it is about to
 * split, and the toolbar has to report what those characters already carry. Deliberately
 * built from the same target vocabulary as `applyEditTarget`, so a target that can be
 * written can also be read.
 */
export function textOfTarget(worksheet: Worksheet, target: EditTarget): BiText | undefined {
  switch (target.kind) {
    case 'worksheetTitle':
      return worksheet.title;
    case 'worksheetInstructions':
      return worksheet.instructions;
    case 'answerKeyTitle':
      return worksheet.answerKeyLayout?.title;
    case 'answerKeySubtitle':
      return worksheet.answerKeyLayout?.subtitle;
    case 'blockText': {
      for (const blocks of documentBlockLists(worksheet)) {
        const match = blocks.find((block) => block.id === target.blockId);
        if (match && match.kind === 'paragraph') return match.text;
      }
      return undefined;
    }
    case 'blockCaption': {
      for (const blocks of documentBlockLists(worksheet)) {
        const match = blocks.find((block) => block.id === target.blockId);
        // A diagram deliberately has no caption — its words live inside the image.
        if (match && (match.kind === 'table' || match.kind === 'image')) {
          return match.caption;
        }
      }
      return undefined;
    }
    // The question-owned strings, so every target `applyEditTarget` can write is also
    // readable — the translation field and per-run formatting both compose the pair.
    case 'mcqOption': {
      const question = worksheet.questions.find((entry) => entry.id === target.questionId);
      const options = (question as { options?: Array<{ id: string; text: BiText }> } | undefined)
        ?.options;
      return options?.find((option) => option.id === target.optionId)?.text;
    }
    case 'mcqStatement': {
      const question = worksheet.questions.find((entry) => entry.id === target.questionId);
      return (question as { statements?: BiText[] } | undefined)?.statements?.[target.index];
    }
    case 'mcqExplanation': {
      const question = worksheet.questions.find((entry) => entry.id === target.questionId);
      return (question as { explanation?: BiText } | undefined)?.explanation;
    }
    case 'mcqRationale': {
      const question = worksheet.questions.find((entry) => entry.id === target.questionId);
      const options = (
        question as { options?: Array<{ id: string; rationale?: BiText }> } | undefined
      )?.options;
      return options?.find((option) => option.id === target.optionId)?.rationale;
    }
    case 'mcqProvenance': {
      const question = worksheet.questions.find((entry) => entry.id === target.questionId);
      return (question as { provenance?: BiText } | undefined)?.provenance;
    }
    case 'questionAnswer': {
      const question = worksheet.questions.find((entry) => entry.id === target.questionId);
      return (question as { answer?: BiText } | undefined)?.answer;
    }
    case 'partAnswer': {
      const question = worksheet.questions.find((entry) => entry.id === target.questionId);
      const parts = (question as { parts?: Array<{ id: string; answer?: BiText }> } | undefined)
        ?.parts;
      return parts?.find((part) => part.id === target.partId)?.answer;
    }
    case 'schemePoint':
    case 'schemeAlternative':
    case 'schemeLevel':
    case 'schemeEc':
    case 'schemeHeading':
      return schemeTextAt(targetScheme(worksheet, target), schemeSlot(target));
    case 'subPartAnswer': {
      const question = worksheet.questions.find((entry) => entry.id === target.questionId);
      const parts = (
        question as
          | { parts?: Array<{ id: string; subParts?: Array<{ id: string; answer?: BiText }> }> }
          | undefined
      )?.parts;
      return parts
        ?.find((part) => part.id === target.partId)
        ?.subParts?.find((sub) => sub.id === target.subPartId)?.answer;
    }
    // The read half of per-run formatting for a source's own lines; without it,
    // bolding a phrase in a label resolves to no text and silently does nothing.
    case 'sourceLabel':
    case 'sourceFootnote': {
      for (const blocks of documentBlockLists(worksheet)) {
        const match = blocks.find((block) => block.id === target.blockId);
        if (match && match.kind === 'source') {
          return target.kind === 'sourceLabel' ? match.label : match.footnote;
        }
      }
      return undefined;
    }
    case 'tableCell': {
      // Reported here so a cell gains **per-run** formatting for free: this and
      // `applyEditTarget` are the read and the write `applyRunFormatTarget` composes,
      // and `applyEditTarget` already knew the kind. Without this side, bolding a phrase
      // inside a cell resolved to no text and silently did nothing.
      for (const blocks of documentBlockLists(worksheet)) {
        const match = blocks.find((block) => block.id === target.blockId);
        if (match && match.kind === 'table') {
          for (const row of match.rows) {
            const cell = row.cells.find((entry) => entry.id === target.cellId);
            if (cell) return cell.text;
          }
        }
      }
      return undefined;
    }
    case 'layoutText': {
      const element = worksheet.layout.find((entry) => entry.id === target.elementId);
      return element && isTextLayoutElement(element) ? element.text : undefined;
    }
    case 'coverLine':
      return worksheet.cover ? findCoverLine(worksheet.cover, target.lineId)?.text : undefined;

    case 'coverField':
      return worksheet.cover?.[target.field];
    case 'bandField': {
      const lists: Array<Band[] | undefined> = [
        worksheet.bands,
        worksheet.header?.bands,
        worksheet.header?.firstPage?.bands,
        worksheet.footer?.bands,
        worksheet.footer?.firstPage?.bands,
      ];
      for (const bands of lists) {
        for (const band of bands ?? []) {
          for (const zone of ['left', 'center', 'right'] as const) {
            const match = band.zones?.[zone]?.find((field) => field.id === target.fieldId);
            // Every kind reports text now: a computed field's *wording* is authored, so
            // it carries runs and can take per-run formatting like any other text. Only
            // the derived value between the two sides cannot, and that is not a target.
            if (match) return bandFieldSideText(match, target.side ?? 'prefix');
          }
        }
      }
      return undefined;
    }
    default:
      return undefined;
  }
}

/**
 * Format the characters in `[start, end)` of one language side of `target`.
 *
 * This is the per-run counterpart to `applyFormatTarget`: instead of an override on the
 * whole element, it rewrites the element's runs so only the selected characters carry
 * the new attributes. That is what lets one question stem hold a 14pt bold phrase inside
 * ordinary body text.
 *
 * Built by composing the existing read and write rather than adding a third walk over
 * the target vocabulary — a new `EditTarget` kind then only has to be taught to
 * `textOfTarget` and `applyEditTarget` to gain per-run formatting for free.
 */
export function applyRunFormatTarget(
  worksheet: Worksheet,
  target: EditTarget,
  side: 'en' | 'zh',
  start: number,
  end: number,
  patch: RunFormatPatch,
): Worksheet {
  const current = textOfTarget(worksheet, target);
  if (!current) return worksheet;

  const next = applyRunFormat(current[side], start, end, patch);
  if (next === current[side]) return worksheet;
  return applyEditTarget(worksheet, target, { ...current, [side]: next });
}

/**
 * Bold, italic or underline for a whole element, from the format bar with no words
 * selected (GitHub #8, k-0479).
 *
 * On sets the element's own override, as before. Off also takes the mark off every run
 * of both sides: bold that arrived with a paste lives on the runs, so clearing only the
 * element's override left the words bold and the button looked dead. One commit, one
 * undo step.
 */
export function applyEmphasisWhole(
  worksheet: Worksheet,
  target: EditTarget,
  key: 'bold' | 'italic' | 'underline',
  on: boolean,
): Worksheet {
  const formatted = applyFormatTarget(worksheet, target, { [key]: on ? true : undefined });
  if (on) return formatted;
  const current = textOfTarget(formatted, target);
  if (!current) return formatted;
  const clear = (runs: RichText) => applyRunFormat(runs, 0, richTextLength(runs), { [key]: null });
  const en = clear(current.en);
  const zh = clear(current.zh);
  if (en === current.en && zh === current.zh) return formatted;
  return applyEditTarget(formatted, target, { ...current, en, zh });
}

/**
 * Put `inserted` runs over `[start, end)` of one side, keeping their own marks — how a
 * stacked fraction (`model/fraction.ts:fractionRuns`) goes in or is replaced (k-0479).
 */
export function applyInsertRuns(
  worksheet: Worksheet,
  target: EditTarget,
  side: 'en' | 'zh',
  start: number,
  end: number,
  inserted: RichText,
): Worksheet {
  const current = textOfTarget(worksheet, target);
  if (!current) return worksheet;
  const runs = current[side];
  const from = Math.max(0, Math.min(start, end, richTextLength(runs)));
  const to = Math.min(richTextLength(runs), Math.max(start, end));
  const before = sliceRichText(runs, 0, from);
  const after = sliceRichText(runs, to, richTextLength(runs));
  return applyEditTarget(worksheet, target, { ...current, [side]: normalizeRuns([...before, ...inserted, ...after]) });
}

/**
 * Insert a fill-in blank into one side of a target's text.
 *
 * Addressed exactly like `applyRunFormatTarget` — same read, same write-back — because a
 * blank is characters in a run, not a new kind of thing: everything downstream (export,
 * clipboard, the marks trail's offset counting) is already correct for it by
 * construction. Only one side is written, so a blank added in English cannot disturb the
 * Chinese (§5.2).
 */
export function applyInsertBlank(
  worksheet: Worksheet,
  target: EditTarget,
  side: 'en' | 'zh',
  start: number,
  end: number,
): Worksheet {
  const current = textOfTarget(worksheet, target);
  if (!current) return worksheet;
  return applyEditTarget(worksheet, target, {
    ...current,
    [side]: insertBlank(current[side], start, end),
  });
}

/**
 * Type a tab at the caret, for the field where the Tab key cannot: a table cell, where
 * Tab walks to the next cell as in Word. The tab inherits the run left of it, so an
 * underlined blank stays underlined across it.
 */
export function applyInsertTab(
  worksheet: Worksheet,
  target: EditTarget,
  side: 'en' | 'zh',
  start: number,
  end: number,
): Worksheet {
  const current = textOfTarget(worksheet, target);
  if (!current) return worksheet;
  return applyEditTarget(worksheet, target, {
    ...current,
    [side]: replaceRichTextRange(current[side], start, end, '\t'),
  });
}

/**
 * Give an element one of the preset tab layouts (`tabPresetStops`), `width` twips being
 * its text column. An empty field also gets the preset's wording, and an answer line a
 * closing tab on each side that has text, so the line has a tab to draw.
 */
export function applyTabPreset(
  worksheet: Worksheet,
  target: EditTarget,
  preset: TabPreset,
  width: number,
): Worksheet {
  const formatted = applyFormatTarget(worksheet, target, { tabStops: tabPresetStops(preset, width) });
  const current = textOfTarget(formatted, target);
  const wording = tabPresetText(preset);
  if (!current || !wording) return formatted;
  if (isBiTextEmpty(current)) return applyEditTarget(formatted, target, wording);
  if (preset !== 'answerLine') return formatted;
  const close = (side: 'en' | 'zh') =>
    current[side].length > 0 && !endsWithTab(current, side)
      ? replaceRichTextRange(current[side], Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, '\t')
      : current[side];
  return applyEditTarget(formatted, target, { en: close('en'), zh: close('zh') });
}

/**
 * The smallest a resized block may get.
 *
 * Matches the sidebar's own floor (§5.3) so the two surfaces cannot disagree about
 * what is too small, and stops a stray flick of the pointer collapsing a diagram to
 * nothing — a zero-width block would export as a `w:drawing` Word reports as damaged.
 */
export const MIN_BLOCK_WIDTH_PX = 40;

/** The intrinsic aspect ratio a resize keeps locked (height ÷ width). */
export function blockAspectRatio(block: ContentBlock): number {
  if (block.kind === 'image') {
    return block.naturalWidthPx && block.naturalHeightPx
      ? block.naturalHeightPx / block.naturalWidthPx
      : block.heightPx / block.widthPx;
  }
  if (block.kind === 'diagram') return block.heightPx / block.widthPx;
  return 1;
}

/** The current printed size of a sizeable block, or undefined if it has none. */
export function blockSize(
  worksheet: Worksheet,
  blockId: string,
): { widthPx: number; heightPx: number; ratio: number } | undefined {
  for (const blocks of documentBlockLists(worksheet)) {
    const match = blocks.find((block) => block.id === blockId);
    if (match && (match.kind === 'image' || match.kind === 'diagram')) {
      return {
        widthPx: match.widthPx,
        heightPx: match.heightPx,
        ratio: blockAspectRatio(match),
      };
    }
  }
  return undefined;
}

/**
 * The diagram block with this id, or undefined.
 *
 * Exists so a double-click on the page can open the drawing canvas without the preview
 * knowing where blocks live: it reports an id, and the host resolves it. Narrowed to
 * diagrams because they are the only block kind with an editor to open — an uploaded
 * picture has nothing behind it.
 */
export function findDiagramBlock(
  worksheet: Worksheet,
  blockId: string,
): DiagramBlock | undefined {
  for (const blocks of documentBlockLists(worksheet)) {
    const match = blocks.find((block) => block.id === blockId);
    if (match?.kind === 'diagram') return match;
  }
  return undefined;
}

/**
 * The figure (image or diagram) with this id, wherever it sits — the contextual
 * toolbar's subject when a picture is selected on the page.
 */
export function findFigureBlock(
  worksheet: Worksheet,
  blockId: string,
): ImageBlock | DiagramBlock | undefined {
  for (const blocks of documentBlockLists(worksheet)) {
    const match = blocks.find((block) => block.id === blockId);
    if (match && (match.kind === 'image' || match.kind === 'diagram')) return match;
  }
  return undefined;
}

/**
 * Replace one block wherever it lives, by id.
 *
 * The sidebar edits blocks through the `onChange(blocks)` chain of the panel that owns
 * them, which a surface opened from the *page* has no route into. This gives the drawing
 * canvas one when it is opened by double-clicking a diagram, without either surface
 * needing to know which question or part the block sits under.
 */
export function replaceBlockById(
  worksheet: Worksheet,
  blockId: string,
  next: ContentBlock,
): Worksheet {
  // Guarded on kind so a stale handle cannot turn a diagram into a paragraph — the id
  // is the address, but the kind is what the callers' types were written against.
  return mapAllBlocks(worksheet, blockId, (block) => (block.kind === next.kind ? next : block));
}

/**
 * Swap a picture for a diagram, or back, by id (k-0670: ✦ Recreate as diagram and Restore
 * picture). The one block edit that changes a block's kind, so it is its own verb: only
 * image ↔ diagram, only a block of its own in a list (or a source); a figure inside a figure
 * row or a grid keeps its kind there, and the document comes back unchanged.
 */
export function swapFigureBlock(
  worksheet: Worksheet,
  blockId: string,
  next: ImageBlock | DiagramBlock,
): Worksheet {
  return mapAllBlocks(worksheet, blockId, (block) =>
    (block.kind === 'image' && next.kind === 'diagram') || (block.kind === 'diagram' && next.kind === 'image') ? next : block,
  );
}

/**
 * Transform one table block in place, by id.
 *
 * `replaceBlockById` needs the finished block, which means the caller must first find it
 * — and a drag handle on the page holds a boundary index and a fraction, not a table. This
 * hands the current block to a pure verb from `model/table.ts` and puts the result back,
 * so the page and the sidebar reach the same verbs by the same route (§tables: a verb
 * implemented twice eventually means two things).
 *
 * A block of another kind is left alone rather than thrown over: an id can go stale
 * between a pointer-down and the commit on release.
 */
export function mapTableBlock(
  worksheet: Worksheet,
  blockId: string,
  patch: (block: TableBlock) => TableBlock,
): Worksheet {
  return mapAllBlocks(worksheet, blockId, (block) =>
    block.kind === 'table' ? patch(block) : block,
  );
}

/**
 * Resize an image or diagram block to `widthPx`, height following from the block's own
 * aspect ratio.
 *
 * Width is the only input, which is what keeps the two resize surfaces — the sidebar's
 * number field and the drag handle on the page — from being able to produce a shape the
 * other cannot. Blocks that carry no size are returned untouched, so a stale drag
 * against a deleted block is dropped rather than throwing.
 */
export function applyResizeBlock(
  worksheet: Worksheet,
  blockId: string,
  widthPx: number,
): Worksheet {
  return mapAllBlocks(worksheet, blockId, (block) => {
    if (block.kind !== 'image' && block.kind !== 'diagram') return block;
    const width = Math.max(MIN_BLOCK_WIDTH_PX, Math.round(widthPx));

    // A diagram is *measured*, not scaled. Its height is whatever the plot plus the text
    // around it needs at this width, so dragging it wider must re-measure rather than
    // keep the old proportion — otherwise a titled diagram, whose box is taller than 4:3,
    // would carry that extra room forward at every new width and grow a blank strip.
    if (block.kind === 'diagram') {
      return { ...block, ...diagramSize(block.diagram, width, 'bilingual') };
    }

    return {
      ...block,
      widthPx: width,
      heightPx: Math.max(1, Math.round(width * blockAspectRatio(block))),
    };
  });
}

/**
 * What pressing Delete on the selected element removes.
 *
 * Deleting is not simply "clear the text" — the sensible unit differs per target.
 * Removing a stem paragraph should remove the *block*; removing a statement should
 * drop it from the list so the remaining ones renumber; and an MCQ option cannot be
 * removed at all, because §7.2 fixes the option count at four.
 */
export type DeletableKind =
  | 'block'
  | 'layout'
  | 'statement'
  | 'part'
  | 'subPart'
  | 'question'
  | 'caption'
  | 'answer'
  | 'cell'
  /** Emptied in place: the field stays on the worksheet but stops printing. */
  | 'clear';

export interface DeletePlan {
  kind: DeletableKind;
  /** Short human description, for the confirmation affordance in the UI. */
  label: string;
}

/**
 * Describe what deleting `target` would do, or `undefined` when the target is not
 * deletable. The UI uses this both to decide whether Delete does anything and to
 * name the thing in its hint.
 */
export function describeDelete(target: EditTarget): DeletePlan | undefined {
  switch (target.kind) {
    case 'blockText':
      return { kind: 'block', label: 'paragraph' };
    case 'layoutText':
      return { kind: 'layout', label: 'element' };
    case 'blockCaption':
      return { kind: 'caption', label: 'caption' };
    case 'tableCell':
      return { kind: 'cell', label: 'cell contents' };
    case 'mcqStatement':
      return { kind: 'statement', label: 'statement' };
    case 'mcqExplanation':
      return { kind: 'answer', label: 'explanation' };
    case 'mcqRationale':
      return { kind: 'answer', label: 'rationale' };
    case 'mcqProvenance':
      return { kind: 'answer', label: 'source note' };
    case 'questionAnswer':
    case 'partAnswer':
    case 'subPartAnswer':
      return { kind: 'answer', label: 'answer' };
    // The title and instructions are fields rather than list items, so there is no row
    // to remove — clearing the text *is* the delete, and an empty one stops rendering.
    // Delete is offered anyway because the printed block is selectable on the page, and
    // a selection that ignores the Delete key reads as a broken control.
    case 'worksheetTitle':
      return { kind: 'clear', label: 'title' };
    case 'worksheetInstructions':
      return { kind: 'clear', label: 'instructions' };
    case 'answerKeyTitle':
      return { kind: 'clear', label: 'title' };
    case 'answerKeySubtitle':
      return { kind: 'clear', label: 'subtitle' };
    // A source's own lines are optional fields on the panel, like the title above:
    // clearing the text is the delete, and the write path drops the field with it.
    // Deleting the *panel* is the block delete, reached from its body or the sidebar.
    case 'sourceLabel':
      return { kind: 'clear', label: 'source label' };
    case 'sourceFootnote':
      return { kind: 'clear', label: 'source footnote' };
    // An MCQ always has exactly four options (§7.2), and a section heading is a layout
    // element reached through `layoutText`.
    default:
      return undefined;
  }
}

const EMPTY: BiText = { en: [], zh: [] };

/**
 * Remove a block by id from every list it could belong to. Deleting a figure row's
 * child **unwraps** the row to the survivor — removing the glossary must hand back
 * the standalone figure it wrapped, not delete the chart with it.
 */
function removeBlock(worksheet: Worksheet, blockId: string): Worksheet {
  const strip = (blocks: ContentBlock[]): ContentBlock[] =>
    blocks
      .filter((block) => block.id !== blockId)
      .map((block) => {
        // A source's body is an ordinary list one level down, so a block inside one
        // deletes by the same route. Without descending, Delete aimed at a table
        // inside a panel silently did nothing.
        if (block.kind === 'source') return { ...block, blocks: strip(block.blocks) };
        if (block.kind === 'figureGrid') {
          // Deleting one figure of a grid removes its cell (k-0545); the last one goes with the grid.
          const cells = block.cells.filter((cell) => cell.figure.id !== blockId);
          return cells.length === block.cells.length ? block : { ...block, cells };
        }
        if (block.kind !== 'figureRow') return block;
        if (block.figure.id === blockId) return block.table;
        if (block.table.id === blockId) return block.figure;
        return block;
      })
      .filter((block) => block.kind !== 'figureGrid' || block.cells.length > 0);

  return {
    ...worksheet,
    questions: worksheet.questions.map((question) => {
      const next = clearAnswerDiagram(
        { ...question, blocks: strip(question.blocks) } as Question,
        blockId,
        strip,
      );
      // An option's blocks are deletable exactly like a stem's — read structurally,
      // as `questionBlockLists` and `mapAllBlocks` read them. Emptied, the key drops
      // rather than storing `[]`, the same rule the panel's write path follows, so an
      // option whose last figure was deleted is indistinguishable from one that never
      // had any.
      const withOptions = next as { options?: Array<{ blocks?: ContentBlock[] }> };
      if (withOptions.options) {
        withOptions.options = withOptions.options.map((option) => {
          if (!option.blocks) return option;
          const blocks = strip(option.blocks);
          return { ...option, blocks: blocks.length > 0 ? blocks : undefined };
        });
      }
      const parts = (
        next as {
          parts?: Array<
            AnswerDiagramOwner & {
              blocks: ContentBlock[];
              blocksBefore?: ContentBlock[];
              subParts?: Array<AnswerDiagramOwner & { blocks: ContentBlock[] }>;
            }
          >;
        }
      ).parts;
      if (parts) {
        (next as { parts: unknown }).parts = parts.map((part) =>
          clearAnswerDiagram(
            {
              ...part,
              // The interlude's blocks are deletable exactly like a stem's
              // (§`QuestionPart.blocksBefore`).
              blocksBefore: part.blocksBefore ? strip(part.blocksBefore) : part.blocksBefore,
              blocks: strip(part.blocks),
              subParts: part.subParts?.map((sub) =>
                clearAnswerDiagram({ ...sub, blocks: strip(sub.blocks) }, blockId, strip),
              ),
            },
            blockId,
            strip,
          ),
        );
      }
      return next;
    }),
    // A stimulus's blocks are deletable exactly like a stem's; mirrors `mapAllBlocks`.
    layout: worksheet.layout.map((element) =>
      'blocks' in element ? { ...element, blocks: strip(element.blocks) } : element,
    ),
  };
}

/**
 * Apply the deletion described by `describeDelete`.
 *
 * Returns the worksheet unchanged for targets that are not deletable, so a stray
 * keypress on a fixed field is a no-op rather than a surprise.
 */
export function applyDeleteTarget(worksheet: Worksheet, target: EditTarget): Worksheet {
  const plan = describeDelete(target);
  if (!plan) return worksheet;

  switch (target.kind) {
    case 'blockText':
      return removeBlock(worksheet, target.blockId);

    // Dropped from both the element list and the flow, so no stale entry is left
    // behind pointing at something that no longer exists.
    case 'layoutText':
      return {
        ...worksheet,
        layout: worksheet.layout.filter((element) => element.id !== target.elementId),
        flow: worksheet.flow.filter((entry) => entry.id !== target.elementId),
      };

    case 'blockCaption':
      return mapAllBlocks(worksheet, target.blockId, (block) =>
        block.kind === 'table' || block.kind === 'image'
          ? { ...block, caption: undefined }
          : block,
      );

    // A cell cannot leave the grid without breaking the table's geometry, so
    // deleting one empties it.
    case 'tableCell':
      return applyEditTarget(worksheet, target, EMPTY);

    // Emptied rather than removed: `title` still names the document in the outline, the
    // saved-file list and the download filename, so the field has to outlive the printed
    // block. `renderWorksheet` drops both nodes once they are empty.
    case 'worksheetTitle':
    case 'worksheetInstructions':
    case 'answerKeyTitle':
      return applyEditTarget(worksheet, target, EMPTY);

    // The subtitle line goes with its text: deleting it is switching it off.
    case 'answerKeySubtitle':
      return withAnswerKeyLayout(
        worksheet,
        withAnswerKeyText(worksheet.answerKeyLayout, 'subtitle', undefined),
      );

    case 'mcqStatement':
      return mapQuestionById(worksheet, target.questionId, (question) => {
        const statements = (question as { statements?: BiText[] }).statements;
        if (!statements) return question;
        const next = statements.filter((_, index) => index !== target.index);
        return { ...question, statements: next.length > 0 ? next : undefined } as Question;
      });

    case 'mcqExplanation':
      return mapQuestionById(
        worksheet,
        target.questionId,
        (question) => ({ ...question, explanation: undefined }) as Question,
      );

    case 'mcqRationale':
    case 'mcqProvenance':
      return applyEditTarget(worksheet, target, EMPTY);

    case 'questionAnswer':
      return mapQuestionById(
        worksheet,
        target.questionId,
        (question) => ({ ...question, answer: undefined }) as Question,
      );

    case 'partAnswer':
      return mapQuestionById(worksheet, target.questionId, (question) => {
        const parts = (question as { parts?: Array<{ id: string }> }).parts;
        if (!parts) return question;
        return {
          ...question,
          parts: parts.map((part) =>
            part.id === target.partId ? { ...part, answer: undefined } : part,
          ),
        } as Question;
      });

    case 'subPartAnswer':
      return mapQuestionById(worksheet, target.questionId, (question) => {
        const parts = (question as { parts?: Array<{ id: string; subParts?: Array<{ id: string }> }> })
          .parts;
        if (!parts) return question;
        return {
          ...question,
          parts: parts.map((part) =>
            part.id !== target.partId
              ? part
              : {
                  ...part,
                  subParts: part.subParts?.map((sub) =>
                    sub.id === target.subPartId ? { ...sub, answer: undefined } : sub,
                  ),
                },
          ),
        } as Question;
      });

    default:
      return worksheet;
  }
}

/**
 * Empty several cells of one table at once — Delete over a swept range.
 *
 * One pass, so the whole range is a single commit and a single undo, the way the
 * panel's bulk align already is (§ drag gestures commit once). Clearing means
 * emptying the text, exactly as `applyDeleteTarget` does for one `tableCell`: a cell
 * cannot leave the grid without breaking the table's geometry.
 */
export function applyClearCells(
  worksheet: Worksheet,
  blockId: string,
  cellIds: readonly string[],
): Worksheet {
  if (cellIds.length === 0) return worksheet;
  const wanted = new Set(cellIds);
  return mapAllBlocks(worksheet, blockId, (block) =>
    block.kind !== 'table'
      ? block
      : {
          ...block,
          rows: block.rows.map((row) => ({
            ...row,
            cells: row.cells.map((cell) =>
              wanted.has(cell.id) ? { ...cell, text: EMPTY } : cell,
            ),
          })),
        },
  );
}
