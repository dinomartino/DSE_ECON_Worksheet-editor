import { asksToDrawWhole, figureMention, refusesDiagram } from '@/diagramMake/cues';
import { answerSpaceFor } from '@/generate/recipe';
import { DEFAULT_ANSWER_GRAPH_LINES } from '@/model/answerGraph';
import { partMarks } from '@/model/marks';
import { plain } from '@/model/text';
import type { AnswerGraph, ContentBlock, Question, QuestionPart, QuestionSubPart, StructuredQuestion } from '@/model/types';

/**
 * Writing room for a long question taken out of the Past paper bank (design § 3.2 item 4 of
 * docs/design/pastpaper-bank.md § Long questions; the user's D7: on, with the tray's switch).
 * The pack carries no answer space (a booklet's room is the paper's, not the question's), so a
 * copy gets it here, from what the question prints:
 *
 *  - **dotted lines from the marks** (`generate/recipe.ts:answerSpaceFor`, the seeded sample's
 *    rhythm) on each marked leaf: a sub-part with its own marks, else the part (with sub-parts
 *    sharing one label, the room prints after the group), else the essay with no parts;
 *  - **blank axes** before those lines where the leaf asks the student to draw a diagram of
 *    their own ("with the aid of a diagram", 試以圖解釋; `diagramMake/cues.ts`), never where it
 *    works on a printed figure ("with the aid of Figure 2") or says not to draw. The axes carry
 *    no titles: labelling them is the student's work, and earns marks.
 *
 * Room the question already has is never changed, and a leaf with no marks gets none. Only the
 * copy changes: the bank is read-only. An MC question comes back as it was.
 */

/** Blank axes for "with the aid of a diagram": half the column, the origin's "0", no titles. */
export const BANK_ANSWER_GRAPH: AnswerGraph = { lines: DEFAULT_ANSWER_GRAPH_LINES, width: 'half', showOrigin: true };

/** The words of blocks, both languages (paragraphs and a source's own paragraphs). */
function wordsOf(blocks: readonly ContentBlock[] | undefined): string {
  const out: string[] = [];
  for (const block of blocks ?? []) {
    if (block.kind === 'paragraph') out.push(plain(block.text.en), plain(block.text.zh));
    else if (block.kind === 'source') out.push(wordsOf(block.blocks));
  }
  return out.filter(Boolean).join('\n');
}

/** The leaf asks for a diagram of the student's own (not a printed figure, not "without a diagram"). */
export function asksForOwnDiagram(words: string): boolean {
  return asksToDrawWhole(words) && !figureMention(words) && !refusesDiagram(words);
}

type Room = Pick<QuestionPart, 'answerSpace' | 'answerGraph'>;

/** `owner` with room for `marks`, and axes when `words` ask for a diagram; the same object when nothing is added. */
function roomed<T extends Room>(owner: T, marks: number | undefined, words: string): T {
  if (!marks || marks <= 0) return owner;
  const space = owner.answerSpace === undefined ? answerSpaceFor(marks) : undefined;
  const graph = owner.answerGraph === undefined && asksForOwnDiagram(words) ? { ...BANK_ANSWER_GRAPH } : undefined;
  if (space === undefined && graph === undefined) return owner;
  return { ...owner, ...(space !== undefined ? { answerSpace: space } : {}), ...(graph ? { answerGraph: graph } : {}) };
}

function partWithRoom(part: QuestionPart): QuestionPart {
  const subs = part.subParts ?? [];
  const own = wordsOf([...(part.blocksBefore ?? []), ...part.blocks]);
  if (subs.length === 0) return roomed(part, part.marks, own);
  if (subs.some((sub) => sub.marks !== undefined)) {
    let changed = false;
    const subParts = subs.map((sub): QuestionSubPart => {
      const next = roomed(sub, sub.marks, wordsOf(sub.blocks));
      if (next !== sub) changed = true;
      return next;
    });
    return changed ? { ...part, subParts } : part;
  }
  // One label for the group (DSE 2019 P2 Q13(b)): the room prints after the whole group.
  return roomed(part, partMarks(part), [own, ...subs.map((sub) => wordsOf(sub.blocks))].join('\n'));
}

/** The question with writing room added (see above); MC and a question with room everywhere come back as they were. */
export function withWritingRoom<Q extends Question>(question: Q): Q {
  if (question.type !== 'structured') return question;
  const structured = question as StructuredQuestion;
  if (!Array.isArray(structured.parts)) return question;
  if (structured.parts.length === 0) return roomed(structured, structured.marks, wordsOf(structured.blocks)) as Q;
  let changed = false;
  const parts = structured.parts.map((part) => {
    const next = partWithRoom(part);
    if (next !== part) changed = true;
    return next;
  });
  return (changed ? { ...structured, parts } : question) as Q;
}
