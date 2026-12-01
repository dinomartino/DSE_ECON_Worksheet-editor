import type { Diagram } from '@/model/diagram';
import { answerLayer, hasAnswerLayer, questionLayer } from '@/model/diagramAnswers';
import { answerBlocksOf, withAnswerBlocks, type AnswerOwner } from '@/model/answerBlocks';
import { findDiagramBlock, replaceBlockById } from '@/model/edits';
import { newId } from '@/model/factories';
import { isSchemeEmpty, schemePointBlockLists } from '@/model/markScheme';
import type { MarkScheme } from '@/model/markSchemeTypes';
import { partLabel, subPartLabel } from '@/model/numbering';
import { isBiTextEmpty, plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import type { ContentBlock, DiagramBlock, StructuredQuestion, Worksheet } from '@/model/types';
import { diagramLabels, labelsIn } from '@/diagramGen/labels';
import { answerPieces } from './words';

/**
 * Where the drawing goes (plan §3 "Which diagram", picks 3a and 4a) and how Accept writes it:
 *  - the part's own diagram, else its parent part's, else the question's; several at that
 *    level = the teacher picks, never a guess;
 *  - only axes diagrams (pie, flow, forum, stakeholder, chart and Lorenz boxes carry no answer layer);
 *  - a part with its own answer diagram is not drawn (3a): the key would print both;
 *  - a figure shared by several parts that another part already answered on gets this
 *    part's answer on **a copy in this part's answer** (4a), so the key shows each part's
 *    drawing under its own row;
 *  - Accept = one commit; refused when the diagram or the answer changed meanwhile.
 */

/** A written leaf: an essay question, a part without sub-parts, or a sub-part. */
export interface LeafRef {
  questionId: string;
  partId?: string;
  subPartId?: string;
}

export interface Leaf {
  ref: LeafRef;
  /** "(a)", "(b)(ii)"; '' for an essay. */
  label: string;
  owner: AnswerOwner & { scheme?: MarkScheme };
  /** The leaf's own blocks (a part's blocksBefore + blocks, a sub-part's blocks). */
  own: ContentBlock[];
  /** Its parent part's blocks, for a sub-part. */
  parent: ContentBlock[];
}

export const sameLeaf = (a: LeafRef, b: LeafRef) => a.questionId === b.questionId && a.partId === b.partId && a.subPartId === b.subPartId;

export function leavesOf(question: StructuredQuestion): Leaf[] {
  const questionId = question.id;
  if (question.parts.length === 0) return [{ ref: { questionId }, label: '', owner: question, own: [], parent: [] }];
  return question.parts.flatMap((part, i): Leaf[] => {
    const partBlocks = [...(part.blocksBefore ?? []), ...part.blocks];
    const subs = part.subParts ?? [];
    if (subs.length === 0) return [{ ref: { questionId, partId: part.id }, label: partLabel(i), owner: part, own: partBlocks, parent: [] }];
    return subs.map((sub, j) => ({
      ref: { questionId, partId: part.id, subPartId: sub.id },
      label: `${partLabel(i)}${subPartLabel(j)}`,
      owner: sub,
      own: sub.blocks,
      parent: partBlocks,
    }));
  });
}

export function findLeaf(worksheet: Worksheet, ref: LeafRef): { question: StructuredQuestion; leaf: Leaf } | null {
  const question = worksheet.questions.find((q) => q.id === ref.questionId);
  if (!question || question.type !== 'structured') return null;
  const leaf = leavesOf(question).find((l) => sameLeaf(l.ref, ref));
  return leaf ? { question, leaf } : null;
}

/** Can this diagram hold an answer layer the AI can draw on: an axes figure with curves. */
export function canDraw(diagram: Diagram): boolean {
  if (diagram.pie || diagram.flow || diagram.forum || diagram.stakeholder || diagram.chart) return false;
  if (diagram.axes === 'none') return false;
  return diagram.curves.length > 0;
}

/** The diagram blocks among these (figure rows, grids and sources included). */
export function diagramBlocksIn(blocks: readonly ContentBlock[] | undefined): DiagramBlock[] {
  const out: DiagramBlock[] = [];
  for (const block of blocks ?? []) {
    if (block.kind === 'diagram') out.push(block);
    else if (block.kind === 'figureRow' && block.figure.kind === 'diagram') out.push(block.figure);
    else if (block.kind === 'figureGrid') {
      for (const cell of block.cells) if (cell.figure.kind === 'diagram') out.push(cell.figure);
    } else if (block.kind === 'source') out.push(...diagramBlocksIn(block.blocks));
  }
  return out;
}

const answerDiagramsOf = (owner: AnswerOwner) => diagramBlocksIn(answerBlocksOf(owner));

/** Does the leaf say anything to draw from: answer text or marking points. */
export const hasWords = (owner: AnswerOwner & { scheme?: MarkScheme }) => !isBiTextEmpty(owner.answer) || !isSchemeEmpty(owner.scheme);

export type Plan =
  | {
      kind: 'ready';
      leaf: Leaf;
      block: DiagramBlock;
      /** `inPlace` adds the red layer to the diagram itself; `copy` puts a copy in this part's answer (4a). */
      mode: 'inPlace' | 'copy';
      /** The diagram the AI draws on: the block's, or for a copy its student version. */
      base: Diagram;
      /** The diagram already carries an answer layer (2a: only what is missing is added). */
      hasLayer: boolean;
    }
  | { kind: 'pick'; leaf: Leaf; blocks: DiagramBlock[] }
  | { kind: 'refuse'; reason: 'hasAnswerDiagram' | 'noDiagram' | 'noAnswer' | 'unsupportedKind' | 'inAnswer' | 'gone' };

/** Where the figure sits for this leaf: its own, its parent part's, or the question's. */
type Level = 'own' | 'parent' | 'stem';

function levelOf(question: StructuredQuestion, leaf: Leaf, blockId: string): Level | null {
  const has = (blocks: readonly ContentBlock[]) => diagramBlocksIn(blocks).some((b) => b.id === blockId);
  if (has(leaf.own)) return 'own';
  if (has(leaf.parent)) return 'parent';
  if (has(question.blocks)) return 'stem';
  return null;
}

/**
 * Pick 4a: the figure is shared (the stem's or a parent's, with other leaves under it) and
 * already carries an answer that is not this leaf's, read by names: none of the answer
 * layer's printed names appear in this leaf's words. A layer this leaf's answer names
 * (its own earlier drawing) is added to in place (2a).
 */
function otherPartsAnswer(question: StructuredQuestion, leaf: Leaf, block: DiagramBlock, level: Level, side: Side): boolean {
  if (level === 'own' || !hasAnswerLayer(block.diagram)) return false;
  const sharing = leavesOf(question).filter((l) => levelOf(question, l, block.id) !== null);
  if (sharing.length < 2) return false;
  const layer = answerLayer(block.diagram);
  if (!layer) return false;
  const only: Diagram = {
    ...block.diagram,
    curves: block.diagram.curves.filter((c) => layer.curves.has(c.id)),
    points: block.diagram.points.filter((p) => layer.points.has(p.id)),
    labels: block.diagram.labels.filter((l) => layer.labels.has(l.id)),
    arrows: [],
    areas: (block.diagram.areas ?? []).filter((a) => layer.areas.has(a.id)),
    spans: (block.diagram.spans ?? []).filter((s) => layer.spans.has(s.id)),
  };
  const drawn = diagramLabels(only);
  if (drawn.size === 0) return true;
  const words = answerPieces(leaf.owner.answer, leaf.owner.scheme, side).map((p) => p.text).join(' ');
  return !labelsIn(words).some((key) => drawn.has(key));
}

function ready(question: StructuredQuestion, leaf: Leaf, block: DiagramBlock, level: Level, side: Side): Plan {
  if (!canDraw(block.diagram)) return { kind: 'refuse', reason: 'unsupportedKind' };
  if (otherPartsAnswer(question, leaf, block, level, side)) {
    return { kind: 'ready', leaf, block, mode: 'copy', base: questionLayer(block.diagram), hasLayer: false };
  }
  return { kind: 'ready', leaf, block, mode: 'inPlace', base: block.diagram, hasLayer: hasAnswerLayer(block.diagram) };
}

/** The right panel's entry: a leaf, and (after a pick) the diagram the teacher chose. */
export function planForLeaf(worksheet: Worksheet, ref: LeafRef, side: Side, chosenBlockId?: string): Plan {
  const found = findLeaf(worksheet, ref);
  if (!found) return { kind: 'refuse', reason: 'gone' };
  const { question, leaf } = found;
  if (answerDiagramsOf(leaf.owner).length) return { kind: 'refuse', reason: 'hasAnswerDiagram' };
  if (!hasWords(leaf.owner)) return { kind: 'refuse', reason: 'noAnswer' };
  const levels: Array<[Level, ContentBlock[]]> = [['own', leaf.own], ['parent', leaf.parent], ['stem', question.blocks]];
  for (const [level, blocks] of levels) {
    const all = diagramBlocksIn(blocks);
    if (!all.length) continue;
    const drawable = all.filter((b) => canDraw(b.diagram));
    if (!drawable.length) return { kind: 'refuse', reason: 'unsupportedKind' };
    if (chosenBlockId) {
      const chosen = drawable.find((b) => b.id === chosenBlockId);
      if (chosen) return ready(question, leaf, chosen, level, side);
    }
    if (drawable.length > 1) return { kind: 'pick', leaf, blocks: drawable };
    return ready(question, leaf, drawable[0], level, side);
  }
  return { kind: 'refuse', reason: 'noDiagram' };
}

/**
 * The diagram editor's entry: the open diagram, and which leaf's answer to draw. `leaves`
 * are the candidates (with words); one = no question asked.
 */
export function leavesForBlock(worksheet: Worksheet, blockId: string): { question: StructuredQuestion; leaves: Leaf[] } | { refuse: 'inAnswer' | 'noAnswer' | 'gone' } {
  for (const question of worksheet.questions) {
    if (question.type !== 'structured') continue;
    const leaves = leavesOf(question);
    const inAnswer = leaves.some(
      (l) => answerDiagramsOf(l.owner).some((b) => b.id === blockId) || schemePointBlockLists(l.owner.scheme ?? { routes: [] }).some((blocks) => diagramBlocksIn(blocks).some((b) => b.id === blockId)),
    );
    if (inAnswer) return { refuse: 'inAnswer' };
    const under = leaves.filter((l) => levelOf(question, l, blockId) !== null);
    if (!under.length) continue;
    // The nearest leaves: the one that owns it, else the parent's, else every leaf under the stem.
    const own = under.filter((l) => levelOf(question, l, blockId) === 'own');
    const pool = own.length ? own : under;
    const withWords = pool.filter((l) => hasWords(l.owner));
    return withWords.length ? { question, leaves: withWords } : { refuse: 'noAnswer' };
  }
  return { refuse: 'gone' };
}

export function planForBlock(worksheet: Worksheet, blockId: string, ref: LeafRef, side: Side): Plan {
  const found = findLeaf(worksheet, ref);
  const block = findDiagramBlock(worksheet, blockId);
  if (!found || !block) return { kind: 'refuse', reason: 'gone' };
  const { question, leaf } = found;
  if (answerDiagramsOf(leaf.owner).length) return { kind: 'refuse', reason: 'hasAnswerDiagram' };
  if (!hasWords(leaf.owner)) return { kind: 'refuse', reason: 'noAnswer' };
  const level = levelOf(question, leaf, blockId);
  if (!level) return { kind: 'refuse', reason: 'gone' };
  return ready(question, leaf, block, level, side);
}

/** The question's words for the model: the stem, then the leaf's parent part and its own text. */
export function questionWords(question: StructuredQuestion, leaf: Leaf, side: Side): string {
  const words = (blocks: readonly ContentBlock[]) =>
    blocks.flatMap((b) => (b.kind === 'paragraph' ? [plain(b.text[side]) || plain(b.text[side === 'en' ? 'zh' : 'en'])] : [])).filter((t) => t.trim());
  return [...words(question.blocks), ...words(leaf.parent), ...(leaf.label ? [`${leaf.label}`] : []), ...words(leaf.own)].join('\n');
}

/** The stale guard: the diagram and the leaf's words as they were when the AI was asked. */
export function stampOf(worksheet: Worksheet, ref: LeafRef, blockId: string): string | null {
  const found = findLeaf(worksheet, ref);
  const block = findDiagramBlock(worksheet, blockId);
  if (!found || !block) return null;
  const { owner } = found.leaf;
  return JSON.stringify([block.diagram, owner.answer ?? null, owner.scheme ?? null, answerBlocksOf(owner).map((b) => b.id)]);
}

export type AcceptResult = { worksheet: Worksheet; blockId: string } | { stale: true };

/**
 * Accept: the proposal written in one step. In place, the block's diagram becomes `after`;
 * as a copy (4a), a new diagram block holding `after` goes at the end of the leaf's answer.
 * Refused (`stale`) when the diagram or the answer changed since `stamp`.
 */
export function acceptProposal(worksheet: Worksheet, plan: Extract<Plan, { kind: 'ready' }>, stamp: string, after: Diagram, copyId: string = newId()): AcceptResult {
  if (stampOf(worksheet, plan.leaf.ref, plan.block.id) !== stamp) return { stale: true };
  const block = findDiagramBlock(worksheet, plan.block.id)!;
  if (plan.mode === 'inPlace') return { worksheet: replaceBlockById(worksheet, block.id, { ...block, diagram: after }), blockId: block.id };
  const copy: DiagramBlock = { ...block, id: copyId, diagram: after };
  const { questionId, partId, subPartId } = plan.leaf.ref;
  const add = <T extends AnswerOwner>(owner: T): T => withAnswerBlocks(owner, [...answerBlocksOf(owner), copy]) as T;
  const questions = worksheet.questions.map((q) => {
    if (q.id !== questionId || q.type !== 'structured') return q;
    if (!partId) return add(q);
    return {
      ...q,
      parts: q.parts.map((part) => {
        if (part.id !== partId) return part;
        if (!subPartId) return add(part);
        return { ...part, subParts: (part.subParts ?? []).map((sub) => (sub.id === subPartId ? add(sub) : sub)) };
      }),
    };
  });
  return { worksheet: { ...worksheet, questions }, blockId: copy.id };
}
