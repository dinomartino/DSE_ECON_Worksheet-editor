import { canDraw, diagramBlocksIn, hasWords, leavesOf, planForBlock, type Leaf } from '@/diagramAnswer/target';
import { answerPieces, readingSide } from '@/diagramAnswer/words';
import { screenPicture } from '@/diagramRecreate/screen';
import { pictureContext, picturesIn } from '@/diagramRecreate/target';
import { answerBlocksOf } from '@/model/answerBlocks';
import { schemePointBlockLists } from '@/model/markScheme';
import { partLabel, subPartLabel } from '@/model/numbering';
import { plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import type { BiText, ContentBlock, ImageBlock, Question, StructuredQuestion, Worksheet } from '@/model/types';
import { answerDescribesDrawing, answerNamesDiagram, asksForDiagram, asksToDrawWhole, figureMention, refusesDiagram } from './cues';
import type { FigureOn, Job, Skip, Triage } from './types';

/**
 * The free reading (plan §1, choice 2a): which diagrams a question needs, from what it holds
 * and what its words say, with no AI and no credits. Same input, same answer, every time.
 *
 *  - every picture of its own in the question (stem, part, option, answer) → recreate, unless
 *    it is plainly not a diagram (`screen.ts`);
 *  - a question with no figure at all whose words point at one ("Figure 1 shows…", 下圖) → its
 *    blank figure, under the words that name it (choice 1: only a missing figure, never the
 *    diagram a student is asked to draw);
 *  - a part whose question or answer asks for a drawing:
 *    on a figure it reads (its own, its parent part's, the stem's) → the answer drawn on it;
 *    with none, or asked to draw its own ("with the aid of a diagram") → a model answer diagram
 *    in its answer.
 */

const MAX_FIGURES = 3;

const textOf = (t: BiText | undefined, side: Side): string => {
  if (!t) return '';
  const other: Side = side === 'en' ? 'zh' : 'en';
  return (plain(t[side]) || plain(t[other])).trim();
};

/** The paragraphs of a block list with their ids (a source's label and body too), in order. */
function paragraphsOf(blocks: readonly ContentBlock[] | undefined, side: Side): Array<{ id: string; text: string }> {
  const out: Array<{ id: string; text: string }> = [];
  for (const b of blocks ?? []) {
    if (b.kind === 'paragraph') out.push({ id: b.id, text: textOf(b.text, side) });
    else if (b.kind === 'source') {
      const label = textOf(b.label, side);
      const inner = paragraphsOf(b.blocks, side);
      if (label) out.push({ id: inner[0]?.id ?? b.id, text: label });
      out.push(...inner);
    }
  }
  return out.filter((p) => p.text);
}

const wordsOf = (blocks: readonly ContentBlock[] | undefined, side: Side) => paragraphsOf(blocks, side).map((p) => p.text).join('\n');

/** Every picture in these blocks, rows, grids and sources included. */
function imagesIn(blocks: readonly ContentBlock[] | undefined): ImageBlock[] {
  const out: ImageBlock[] = [];
  for (const b of blocks ?? []) {
    if (b.kind === 'image') out.push(b);
    else if (b.kind === 'figureRow' && b.figure.kind === 'image') out.push(b.figure);
    else if (b.kind === 'figureGrid') {
      for (const c of b.cells) if (c.figure.kind === 'image') out.push(c.figure);
    } else if (b.kind === 'source') out.push(...imagesIn(b.blocks));
  }
  return out;
}

/** The block lists a question prints with its words (no answers): stem, parts, sub-parts, options. */
function printedLists(q: Question): ContentBlock[][] {
  const lists: ContentBlock[][] = [q.blocks];
  if (q.type === 'mcq') for (const o of q.options) if (o.blocks) lists.push(o.blocks);
  if (q.type === 'structured') {
    for (const part of q.parts) {
      if (part.blocksBefore) lists.push(part.blocksBefore);
      lists.push(part.blocks);
      for (const sub of part.subParts ?? []) lists.push(sub.blocks);
    }
  }
  return lists;
}

const leafKey = (leaf: Leaf) => [leaf.ref.questionId, leaf.ref.partId ?? '', leaf.ref.subPartId ?? ''].join('/');

/** The part's label as the paper prints it, "(b)(ii)", or '' for the question. */
const partOf = (leaf: Leaf) => leaf.label;

/** A part's own model diagram or picture: in its answer, or in a marking point (k-0595). */
function hasModel(leaf: Leaf): boolean {
  const owner = leaf.owner;
  const lists = [answerBlocksOf(owner), ...schemePointBlockLists(owner.scheme)];
  return lists.some((blocks) => diagramBlocksIn(blocks).length > 0 || imagesIn(blocks).length > 0);
}

/** The question's reading side: English unless the paper is 中文 only (as Recreate). */
export const sideOf = (sides: readonly Side[]): Side => (sides.includes('en') ? 'en' : 'zh');

export function triageQuestion(worksheet: Worksheet, questionId: string, sides: readonly Side[]): Triage | null {
  const index = worksheet.questions.findIndex((q) => q.id === questionId);
  if (index < 0) return null;
  const question = worksheet.questions[index];
  const side = sideOf(sides);
  const jobs: Job[] = [];
  const skips: Skip[] = [];

  // ── Pictures: every one of its own in this question ────────────────────────────────
  const pictureJob = new Map<string, string>();
  const screened = new Set<string>();
  for (const picture of picturesIn(worksheet)) {
    const context = pictureContext(worksheet, picture.id, side);
    if (!context || context.questionId !== questionId) continue;
    const part = context.place.part ?? (context.place.option ? context.place.option : '');
    if (blankAxes(picture)) {
      // The student's drawing space: a copy of it is two lines (k-0764 live set: 27 credits each
      // for "the axes have no title"). An ask on it is answered by a model diagram of its own.
      screened.add(picture.id);
      skips.push({ questionId, part, reason: 'blankAxes', pictureId: picture.id });
      continue;
    }
    if (screenPicture(picture)) {
      screened.add(picture.id);
      skips.push({ questionId, part, reason: 'notDiagram', pictureId: picture.id });
      continue;
    }
    const id = `recreate:${picture.id}`;
    pictureJob.set(picture.id, id);
    jobs.push({ id, kind: 'recreate', questionId, pictureId: picture.id, part, inAnswer: context.where === 'answer' });
  }

  // ── A figure the words point at, when the question prints none ─────────────────────
  const printed = printedLists(question);
  const hasFigure = printed.some((blocks) => diagramBlocksIn(blocks).length > 0 || imagesIn(blocks).length > 0);
  const figureJobAt = new Map<string, string>(); // paragraph id → job id
  if (!hasFigure) {
    const seen = new Set<string>();
    const lists: Array<{ blocks: readonly ContentBlock[] | undefined; part: string }> = [{ blocks: question.blocks, part: '' }];
    if (question.type === 'structured') {
      question.parts.forEach((part, i) => {
        lists.push({ blocks: [...(part.blocksBefore ?? []), ...part.blocks], part: partLabel(i) });
        (part.subParts ?? []).forEach((sub, j) => lists.push({ blocks: sub.blocks, part: `${partLabel(i)}${subPartLabel(j)}` }));
      });
    }
    const labelled: Array<{ id: string; label: string; words: string; part: string }> = [];
    const plainRefs: typeof labelled = [];
    for (const { blocks, part } of lists) {
      for (const p of paragraphsOf(blocks, side)) {
        const mention = figureMention(p.text);
        if (!mention) continue;
        (mention.label ? labelled : plainRefs).push({ id: p.id, label: mention.label, words: mention.words, part });
      }
    }
    // A numbered figure is one figure however often it is named; an unnumbered one counts only when nothing is numbered.
    for (const ref of labelled.length ? labelled : plainRefs.slice(0, 1)) {
      const key = ref.label || '?';
      if (seen.has(key) || seen.size >= MAX_FIGURES) continue;
      seen.add(key);
      const id = `figure:${ref.id}:${key}`;
      if (!figureJobAt.has(ref.id)) figureJobAt.set(ref.id, id);
      jobs.push({ id, kind: 'figure', questionId, afterBlockId: ref.id, label: ref.label, words: ref.words, part: ref.part });
    }
  }

  // ── Answers that draw ──────────────────────────────────────────────────────────────
  if (question.type === 'structured') {
    const answers = triageLeaves(worksheet, question, sides, side, { pictureJob, screened, figureJobAt });
    jobs.push(...answers.jobs);
    skips.push(...answers.skips);
  }
  // Order of work: copies of pictures, then missing figures, then what is drawn on them.
  const rank = { recreate: 0, figure: 1, answer: 2, model: 2 } as const;
  jobs.sort((a, b) => rank[a.kind] - rank[b.kind]);
  return { questionId, questionNo: index + 1, jobs, skips };
}

interface Known {
  pictureJob: ReadonlyMap<string, string>;
  screened: ReadonlySet<string>;
  figureJobAt: ReadonlyMap<string, string>;
}

/** `fixed`: a figure nothing can draw on (a picture inside a row or grid). */
type Found = { kind: 'none' } | { kind: 'several' } | { kind: 'one'; level: 'own' | 'parent' | 'stem' | 'named'; on: FigureOn; drawable: boolean; fixed?: boolean };

/** Every block of a structured question: stem, parts and sub-parts (not answers). */
const allQuestionBlocks = (question: StructuredQuestion): ContentBlock[] => [
  ...question.blocks,
  ...question.parts.flatMap((p) => [...(p.blocksBefore ?? []), ...p.blocks, ...(p.subParts ?? []).flatMap((s) => s.blocks)]),
];

/**
 * The figure a leaf reads: its own, else its parent part's, else the stem's; several at that level =
 * not guessed. Last (`named`): a leaf that names a numbered figure ("Indicate the gap in Figure 2")
 * with none at those levels reads the question's one figure wherever it is printed, as in a sibling
 * part (a real mock paper, k-0764 step 3); with two or more it is not guessed.
 */
function figureFor(question: StructuredQuestion, leaf: Leaf, known: Known, asked: string): Found {
  const levels: Array<['own' | 'parent' | 'stem' | 'named', readonly ContentBlock[]]> = [
    ['own', leaf.own],
    ['parent', leaf.parent],
    ['stem', question.blocks],
    ...(figureMention(asked)?.label ? [['named', allQuestionBlocks(question)] as ['named', ContentBlock[]]] : []),
  ];
  for (const [level, blocks] of levels) {
    const found: Array<{ on: FigureOn; drawable: boolean; fixed?: boolean }> = [];
    for (const d of diagramBlocksIn(blocks)) found.push({ on: { kind: 'diagram', blockId: d.id }, drawable: canDraw(d.diagram) });
    for (const img of imagesIn(blocks)) {
      if (known.screened.has(img.id)) continue;
      const job = known.pictureJob.get(img.id);
      // A picture inside a row or grid has no copy to draw on: it still counts as the figure there.
      found.push(job ? { on: { kind: 'job', jobId: job }, drawable: true } : { on: { kind: 'diagram', blockId: img.id }, drawable: false, fixed: true });
    }
    for (const p of paragraphsOf(blocks, 'en')) {
      const job = known.figureJobAt.get(p.id);
      if (job) found.push({ on: { kind: 'job', jobId: job }, drawable: true });
    }
    if (found.length > 1) return { kind: 'several' };
    if (found.length === 1) return { kind: 'one', level, ...found[0] };
  }
  return { kind: 'none' };
}

function triageLeaves(worksheet: Worksheet, question: StructuredQuestion, sides: readonly Side[], questionSide: Side, known: Known): { jobs: Job[]; skips: Skip[] } {
  const jobs: Job[] = [];
  const skips: Skip[] = [];
  const questionId = question.id;
  for (const leaf of leavesOf(question)) {
    const part = partOf(leaf);
    const asked = [wordsOf(leaf.own, questionSide), ...(leaf.ref.subPartId ? [wordsOf(leaf.parent, questionSide)] : []), ...(leaf.ref.partId ? [] : [wordsOf(question.blocks, questionSide)])].join('\n');
    const side = readingSide(sides, [leaf.owner.answer]);
    const pieces = answerPieces(leaf.owner.answer, leaf.owner.scheme, side).map((p) => p.text);
    const ask = asksForDiagram(asked);
    const describes = pieces.some(answerDescribesDrawing);
    const names = pieces.some(answerNamesDiagram);
    if (!ask && !describes) continue;
    // "Without using a diagram": the teacher's paper says no drawing, so none is made.
    if (refusesDiagram(asked)) continue;
    if (hasModel(leaf)) {
      skips.push({ questionId, part, reason: 'hasModel' });
      continue;
    }
    if (!hasWords(leaf.owner)) {
      if (ask) skips.push({ questionId, part, reason: 'noAnswer' });
      continue;
    }
    const key = leafKey(leaf);
    const found = figureFor(question, leaf, known, asked);
    // Asked to draw a diagram of its own and not pointed at the printed figure: the student draws it whole.
    const ownDiagram = asksToDrawWhole(asked) && !figureMention(asked);
    if (found.kind === 'several' && !ownDiagram) {
      skips.push({ questionId, part, reason: 'severalFigures' });
      continue;
    }
    if (found.kind === 'one' && !(ownDiagram && found.level !== 'own')) {
      if (!found.drawable) {
        // Lorenz, flow, pie or chart: no red layer; the model diagram is drawn whole beside it (choice 6).
        if (found.on.kind === 'diagram' && !found.fixed) jobs.push({ id: `model:${key}`, kind: 'model', questionId, leaf: leaf.ref, part, referenceId: found.on.blockId });
        else skips.push({ questionId, part, reason: 'refused' });
        continue;
      }
      jobs.push({ id: `answer:${key}`, kind: 'answer', questionId, leaf: leaf.ref, part, on: found.on, mode: 'inPlace' });
      continue;
    }
    // No figure to draw on (or one of its own to draw): a model answer diagram, when the question asks
    // for a drawing or the answer names a diagram or its curves ("shift" alone is not enough).
    if (ownDiagram || (found.kind === 'none' && (ask || names))) {
      jobs.push({ id: `model:${key}`, kind: 'model', questionId, leaf: leaf.ref, part });
    }
  }

  // Several parts drawing on one figure: each draws on a copy in its own answer (k-0654 rule 4a), so
  // the marking scheme shows every part's drawing under its own row and no Accept spoils another.
  const onKey = (on: FigureOn) => (on.kind === 'diagram' ? `d:${on.blockId}` : `j:${on.jobId}`);
  const counts = new Map<string, number>();
  for (const job of jobs) if (job.kind === 'answer') counts.set(onKey(job.on), (counts.get(onKey(job.on)) ?? 0) + 1);
  const out: Job[] = [];
  for (const job of jobs) {
    if (job.kind !== 'answer') {
      out.push(job);
      continue;
    }
    const shared = (counts.get(onKey(job.on)) ?? 0) > 1;
    if (job.on.kind === 'diagram') {
      // A diagram already in the paper: k-0654's own rules (its answer layer, another part's drawing).
      const plan = planForBlock(worksheet, job.on.blockId, job.leaf, questionSide);
      if (plan.kind !== 'ready') {
        skips.push({ questionId, part: job.part, reason: plan.kind === 'refuse' && plan.reason === 'hasAnswerDiagram' ? 'hasModel' : 'refused' });
        continue;
      }
      out.push({ ...job, mode: shared || plan.mode === 'copy' ? 'copy' : 'inPlace' });
    } else out.push({ ...job, mode: shared ? 'copy' : 'inPlace' });
  }
  return { jobs: out, skips };
}

/**
 * Empty, untitled axes printed for the student to draw on: a PDF picture of at most two lines
 * whose only words are the origin's "0". Titled axes are copied (the titles are worth keeping);
 * a scan (no lines read) is never judged blank.
 */
export function blankAxes(picture: ImageBlock): boolean {
  if (!picture.pictureLines || picture.pictureLines.length > 2) return false;
  return (picture.pictureWords ?? []).every((w) => /^[\s0O()（）.]*$/.test(w));
}
