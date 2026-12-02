import { answerBlocksOf } from '@/model/answerBlocks';
import { findFigureBlock, layoutBlockLists, questionBlockLists, swapFigureBlock } from '@/model/edits';
import { partLabel, subPartLabel } from '@/model/numbering';
import { plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import type { BiText, ContentBlock, DiagramBlock, ImageBlock, Question, Worksheet } from '@/model/types';

/**
 * Which picture, what it sits in, and how Accept writes (k-0670):
 *  - any picture in a question's stem, a part, an option, an answer or a stimulus, as a
 *    block of its own (a picture inside a figure row or a grid of figures is not offered:
 *    those hold one kind each);
 *  - the question around it is read for the model (context, never the figure);
 *  - Accept puts the diagram where the picture was, at its width, keeping the picture whole
 *    in `fromPicture`; refused when the picture changed or moved meanwhile;
 *  - Restore puts the picture back in the diagram's place.
 */

export type PictureWhere = 'stem' | 'part' | 'option' | 'answer' | 'stimulus';

export interface PictureContext {
  block: ImageBlock;
  where: PictureWhere;
  /** The question it sits in (none for a stimulus). */
  questionId?: string;
  /** "Question 3", "(b)", "Option C"… the place in words, for the picker and the title. */
  place: { questionNo?: number; part?: string; option?: string };
  /** The question as printed, in the reading side. */
  question: string;
  placement: 'question' | 'answer';
}

const textOf = (t: BiText | undefined, side: Side): string => {
  if (!t) return '';
  const other: Side = side === 'en' ? 'zh' : 'en';
  return (plain(t[side]) || plain(t[other])).trim();
};

/** The words of a block list: paragraphs, a source's label and body, table cells (a row per line). */
function wordsOf(blocks: readonly ContentBlock[] | undefined, side: Side): string[] {
  const out: string[] = [];
  for (const b of blocks ?? []) {
    if (b.kind === 'paragraph') out.push(textOf(b.text, side));
    else if (b.kind === 'source') out.push(textOf(b.label, side), ...wordsOf(b.blocks, side));
    else if (b.kind === 'table') out.push(...b.rows.map((r) => r.cells.map((c) => textOf(c.text, side)).join(' | ')));
  }
  return out.filter(Boolean);
}

/** Whether `blockId` is a block of its own in `blocks` (or inside a source), not a member of a row or grid. */
function holds(blocks: readonly ContentBlock[] | undefined, blockId: string): boolean {
  return (blocks ?? []).some((b) => b.id === blockId || (b.kind === 'source' && holds(b.blocks, blockId)));
}

function questionText(q: Question, side: Side): string {
  const lines = [...wordsOf(q.blocks, side)];
  if (q.type === 'mcq') {
    lines.push(...(q.statements ?? []).map((s, i) => `(${i + 1}) ${textOf(s, side)}`));
    lines.push(...q.options.map((o, i) => `${'ABCDEFGH'[i]}. ${textOf(o.text, side)}`));
  }
  if (q.type === 'structured') {
    q.parts.forEach((part, i) => {
      lines.push(`${partLabel(i)} ${[...wordsOf(part.blocksBefore, side), ...wordsOf(part.blocks, side)].join(' ')}`.trim());
      (part.subParts ?? []).forEach((sub, j) => lines.push(`${subPartLabel(j)} ${wordsOf(sub.blocks, side).join(' ')}`.trim()));
    });
  }
  return lines.filter(Boolean).join('\n');
}

/** The picture with this id and what it sits in; null when it is not a picture of its own in the paper. */
export function pictureContext(worksheet: Worksheet, blockId: string, side: Side): PictureContext | null {
  const block = findFigureBlock(worksheet, blockId);
  if (!block || block.kind !== 'image') return null;
  const questions = worksheet.questions;
  for (let n = 0; n < questions.length; n++) {
    const q = questions[n];
    const base = { block, questionId: q.id, question: questionText(q, side) };
    const questionNo = n + 1;
    if (holds(q.blocks, blockId)) {
      return { ...base, where: 'stem', place: { questionNo }, placement: 'question' };
    }
    if (q.type === 'mcq') {
      const k = q.options.findIndex((o) => holds(o.blocks, blockId));
      if (k >= 0) return { ...base, where: 'option', place: { questionNo, option: 'ABCDEFGH'[k] }, placement: 'question' };
    }
    if (q.type === 'structured') {
      if (holds(answerBlocksOf(q), blockId)) return { ...base, where: 'answer', place: { questionNo }, placement: 'answer' };
      for (let i = 0; i < q.parts.length; i++) {
        const part = q.parts[i];
        if (holds(part.blocksBefore, blockId) || holds(part.blocks, blockId)) return { ...base, where: 'part', place: { questionNo, part: partLabel(i) }, placement: 'question' };
        if (holds(answerBlocksOf(part), blockId)) return { ...base, where: 'answer', place: { questionNo, part: partLabel(i) }, placement: 'answer' };
        const subs = part.subParts ?? [];
        for (let j = 0; j < subs.length; j++) {
          const label = `${partLabel(i)}${subPartLabel(j)}`;
          if (holds(subs[j].blocks, blockId)) return { ...base, where: 'part', place: { questionNo, part: label }, placement: 'question' };
          if (holds(answerBlocksOf(subs[j]), blockId)) return { ...base, where: 'answer', place: { questionNo, part: label }, placement: 'answer' };
        }
      }
    }
  }
  for (const element of worksheet.layout) {
    if (!('blocks' in element) || !holds(element.blocks, blockId)) continue;
    return { block, where: 'stimulus', place: {}, question: wordsOf(element.blocks, side).join('\n'), placement: 'question' };
  }
  return null;
}

/** Every picture the paper holds as a block of its own, in paper order: the picker's list. */
export function picturesIn(worksheet: Worksheet): ImageBlock[] {
  const seen = new Set<string>();
  const out: ImageBlock[] = [];
  const lists = [...worksheet.questions.flatMap(questionBlockLists), ...worksheet.layout.flatMap(layoutBlockLists)];
  for (const blocks of lists) {
    for (const b of blocks) {
      if (b.kind !== 'image' || seen.has(b.id) || !/^data:image\//.test(b.src)) continue;
      seen.add(b.id);
      if (pictureContext(worksheet, b.id, 'en')) out.push(b);
    }
  }
  return out;
}

/** The stale guard: the picture as it was when the AI was asked (its bytes and size). */
export function stampOf(worksheet: Worksheet, blockId: string): string | null {
  const block = findFigureBlock(worksheet, blockId);
  if (!block || block.kind !== 'image') return null;
  return JSON.stringify([block.src, block.srcZh ?? null, block.widthPx, block.heightPx]);
}

export type AcceptResult = { worksheet: Worksheet; blockId: string } | { stale: true };

/**
 * Accept: the picture's place takes the diagram, at the picture's width and alignment; the
 * picture rides along in `fromPicture`. Refused (`stale`) when the picture changed since `stamp`.
 */
export function acceptRecreation(worksheet: Worksheet, blockId: string, stamp: string, proposed: DiagramBlock): AcceptResult {
  if (stampOf(worksheet, blockId) !== stamp) return { stale: true };
  const picture = findFigureBlock(worksheet, blockId) as ImageBlock;
  const diagram: DiagramBlock = {
    ...proposed,
    ...(picture.align ? { align: picture.align } : {}),
    altText: picture.altText.en.length || picture.altText.zh.length ? picture.altText : proposed.altText,
    fromPicture: picture,
  };
  const next = swapFigureBlock(worksheet, blockId, diagram);
  if (findFigureBlock(next, diagram.id)?.kind !== 'diagram') return { stale: true };
  return { worksheet: next, blockId: diagram.id };
}

/** Restore: the diagram's place takes back the picture it was made from; null when it has none. */
export function restorePicture(worksheet: Worksheet, diagramId: string): { worksheet: Worksheet; blockId: string } | null {
  const block = findFigureBlock(worksheet, diagramId);
  if (!block || block.kind !== 'diagram' || !block.fromPicture) return null;
  const picture = block.fromPicture;
  const next = swapFigureBlock(worksheet, diagramId, picture);
  return findFigureBlock(next, picture.id)?.kind === 'image' ? { worksheet: next, blockId: picture.id } : null;
}
