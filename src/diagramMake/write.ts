import { acceptProposal, findLeaf, planForBlock, stampOf as answerStamp, type LeafRef } from '@/diagramAnswer/target';
import { acceptRecreation, stampOf as pictureStamp } from '@/diagramRecreate/target';
import { answerBlocksOf, withAnswerBlocks, type AnswerOwner } from '@/model/answerBlocks';
import type { Diagram } from '@/model/diagram';
import { findDiagramBlock, insertBlockAfter, questionBlockLists, replaceBlockById } from '@/model/edits';
import { newId } from '@/model/factories';
import type { Side } from '@/model/textSlots';
import type { ContentBlock, DiagramBlock, Worksheet } from '@/model/types';
import type { Proposal, Write } from './types';

/**
 * How Accept writes a proposal (plan §2): each write is checked against what the proposal was
 * made from (a stamp taken when the AI was asked) and refused, never forced, when that changed.
 * Pure: the store wraps the writes it accepts together in one commit (one ⌘Z).
 */

export { pictureStamp, answerStamp };

/** Any block by id: a question's lists (answers included), options, sources, rows and grids, the layout's. */
export function findAnyBlock(worksheet: Worksheet, id: string): ContentBlock | null {
  const walk = (blocks: readonly ContentBlock[] | undefined): ContentBlock | null => {
    for (const b of blocks ?? []) {
      if (b.id === id) return b;
      if (b.kind === 'source') {
        const inner = walk(b.blocks);
        if (inner) return inner;
      }
      if (b.kind === 'figureRow' && b.figure.id === id) return b.figure;
      if (b.kind === 'figureGrid') for (const c of b.cells) if (c.figure.id === id) return c.figure;
    }
    return null;
  };
  for (const q of worksheet.questions) {
    for (const list of questionBlockLists(q)) {
      const found = walk(list);
      if (found) return found;
    }
    if (q.type === 'mcq') for (const o of q.options) {
      const found = walk(o.blocks);
      if (found) return found;
    }
  }
  for (const element of worksheet.layout) {
    if ('blocks' in element) {
      const found = walk(element.blocks as ContentBlock[]);
      if (found) return found;
    }
  }
  return null;
}

/** The paragraph a missing figure goes under, as it was. */
export function paragraphStamp(worksheet: Worksheet, blockId: string): string | null {
  const block = findAnyBlock(worksheet, blockId);
  return block ? JSON.stringify(block) : null;
}

/** A part's answer as it was: its words, its marking points and the blocks in its answer. */
export function leafStamp(worksheet: Worksheet, ref: LeafRef): string | null {
  const found = findLeaf(worksheet, ref);
  if (!found) return null;
  const { owner } = found.leaf;
  return JSON.stringify([owner.answer ?? null, owner.scheme ?? null, answerBlocksOf(owner).map((b) => b.id)]);
}

/** A block added at the end of a part's answer (the model diagram's place, as Add model diagram). */
export function appendToAnswer(worksheet: Worksheet, ref: LeafRef, block: ContentBlock): Worksheet {
  const add = <T extends AnswerOwner>(owner: T): T => withAnswerBlocks(owner, [...answerBlocksOf(owner), block]) as T;
  const { questionId, partId, subPartId } = ref;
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
  return { ...worksheet, questions };
}

export type WriteResult = { worksheet: Worksheet; blockId: string } | { stale: true };

const sameDiagram = (a: Diagram, b: Diagram) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Writes one proposal. `base`: the proposal an answer drawing goes on (an earlier recreate or
 * figure), which must already be in the paper. `copyId` fixes a copy's id so the store's check
 * and its commit write the same block.
 */
export function writeProposal(worksheet: Worksheet, proposal: Proposal, side: Side, base?: Proposal, copyId: string = newId()): WriteResult {
  const { write, block } = proposal;
  if (!write || !block) return { stale: true };
  switch (write.kind) {
    case 'replacePicture':
      return acceptRecreation(worksheet, write.pictureId, write.stamp, block);
    case 'insertFigure': {
      if (paragraphStamp(worksheet, write.afterBlockId) !== write.stamp) return { stale: true };
      const next = insertBlockAfter(worksheet, write.afterBlockId, block);
      return next === worksheet ? { stale: true } : { worksheet: next, blockId: block.id };
    }
    case 'answerOnDiagram': {
      const plan = planForBlock(worksheet, write.blockId, write.leaf, side);
      if (plan.kind !== 'ready') return { stale: true };
      return acceptProposal(worksheet, { ...plan, mode: write.mode }, write.stamp, block.diagram, copyId);
    }
    case 'answerOnJob': {
      if (leafStamp(worksheet, write.leaf) !== write.stamp || !base?.block) return { stale: true };
      const written = findDiagramBlock(worksheet, base.block.id);
      if (!written) return { stale: true };
      if (write.mode === 'inPlace') {
        if (!sameDiagram(written.diagram, write.base)) return { stale: true };
        return { worksheet: replaceBlockById(worksheet, written.id, { ...written, diagram: block.diagram }), blockId: written.id };
      }
      const copy: DiagramBlock = { ...written, id: copyId, diagram: block.diagram };
      delete copy.fromPicture;
      return { worksheet: appendToAnswer(worksheet, write.leaf, copy), blockId: copyId };
    }
    case 'model': {
      if (leafStamp(worksheet, write.leaf) !== write.stamp) return { stale: true };
      return { worksheet: appendToAnswer(worksheet, write.leaf, block), blockId: block.id };
    }
  }
}

/** Whether a write needs its base proposal in the paper first. */
export const needsBase = (write: Write | undefined): write is Extract<Write, { kind: 'answerOnJob' }> => write?.kind === 'answerOnJob';

/**
 * Writes `list` in its order (bases before what is drawn on them), or none of it: the stale ones
 * are named. `byId` finds a drawing's base; `copyIds` fixes each copy's id, so a check and the
 * commit after it write the same blocks. The dialog's Accept and the AI app's add_diagrams share it.
 */
export function writeProposals(
  worksheet: Worksheet,
  list: readonly Proposal[],
  side: Side,
  byId: ReadonlyMap<string, Proposal>,
  copyIds: ReadonlyMap<string, string>,
): { worksheet: Worksheet; blocks: Map<string, string> } | { stale: string[] } {
  let ws = worksheet;
  const blocks = new Map<string, string>();
  const staleIds: string[] = [];
  for (const p of list) {
    const base = needsBase(p.write) ? byId.get(p.write.baseJobId) : undefined;
    const done = writeProposal(ws, p, side, base, copyIds.get(p.job.id));
    if ('stale' in done) staleIds.push(p.job.id);
    else {
      ws = done.worksheet;
      blocks.set(p.job.id, done.blockId);
    }
  }
  return staleIds.length ? { stale: staleIds } : { worksheet: ws, blocks };
}
