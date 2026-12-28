import { fillWritten, type AnswerVisitor } from '@/model/answerLeaves';
import { answerBlocksOf, hasAnswer, type AnswerOwner } from '@/model/answerBlocks';
import { flattenBlocks } from '@/model/edits';
import { answeredDiagrams } from '@/model/diagramAnswers';
import { createStructuredQuestion } from '@/model/factories';
import { partRootOf } from '@/model/lineage';
import { partMarks, questionMarks } from '@/model/marks';
import { isSchemeEmpty, schemePointBlockLists, sharedMarkCheck } from '@/model/markScheme';
import type { MarkScheme } from '@/model/markSchemeTypes';
import {
  partLabel,
  subPartLabel,
} from '@/model/numbering';
import { areBlocksEmpty, bi, isBiTextEmpty } from '@/model/text';
import { mapSame, patch, type TextWalker } from '@/model/textSlots';
import type { ContentBlock, QuestionPart, QuestionSubPart, StructuredQuestion } from '@/model/types';
import {
  pushGap,
  markInAnswer,
  renderContentBlocks,
  hasPrintedText,
  type EditTarget,
  type RenderContext,
  type RenderNode,
} from '@/render/ir';
import { renderMarkScheme } from '@/render/markScheme';
import { answerGraphNode } from '@/render/answerGraph';
import { StructuredEditorPanel } from '@/components/editor/StructuredEditorPanel';
import type { AnswerKeyEntry, AnswerKeyRow } from '@/render/answerKey';
import { paragraphLines } from '@/render/answerKeySections';
import type { QualityAnchor, QualityView, QuestionHealthFacts, QuestionTypeDefinition, TagSlotInfo } from './types';

/**
 * Structured rendering (§8): stem -> parts (a).. -> sub-parts (i).. with marks on
 * each leaf, teacher answers after the leaf they belong to, question total at the end.
 *
 * Parts and sub-parts sit at levels 1 and 2 of the shared "question" multilevel
 * definition, so Word maintains 1. / (a) / (i) as one live list (§7.2).
 */
/**
 * Put a marks label on the *last* text line a leaf emitted (§"(4 marks)" sits on the
 * last line with text). A leaf whose blocks run paragraph → table → paragraph must
 * print its marks against the closing paragraph, not the lead-in — the reference (DSE
 * 2025 P2 Q9(d)) asks the question after its boxed advertisement, and the label
 * belongs on what is being asked. Walks back over tables, figures and spacers to the
 * nearest paragraph; a leaf ending in a table keeps the label on its lead-in.
 */
function attachMarksToLastText(
  nodes: RenderNode[],
  fromIndex: number,
  marks: number | undefined,
): void {
  if (marks === undefined) return;
  for (let index = nodes.length - 1; index >= fromIndex; index--) {
    const node = nodes[index];
    if (node.kind === 'text') {
      node.marks = marks;
      return;
    }
  }
}

/**
 * A leaf's model answer, teacher-only: its text, then its blocks (`answerBlocksOf`: the old
 * model diagram first, then tables, pictures, diagrams and more text in the teacher's
 * order, u-0c5q), at the leaf's own text column. The text keeps with the blocks under it.
 * The first figure sits straight under the text, as the model diagram always has; every
 * node is teacher-only, the blank lines between blocks included, so a student copy prints
 * no trace of the answer. A diagram node carries no indent: it takes its block's own
 * alignment (centred by default).
 */
function pushAnswer(
  nodes: RenderNode[],
  owner: AnswerOwner,
  indent: number,
  edit: EditTarget,
  context: RenderContext,
  /** Offer an empty answer a line to type in (a leaf's; not a part's optional aggregate). */
  typeable = true,
): void {
  const blocks = answerBlocksOf(owner);
  if (!isBiTextEmpty(owner.answer)) {
    nodes.push({
      kind: 'text',
      style: 'Marking Scheme',
      teacherOnly: true,
      text: owner.answer!,
      indent,
      ...(blocks.length > 0 ? { keepNext: true } : {}),
      edit,
    });
  } else if (context.mode.editing && typeable) {
    // No answer yet: on the editing page its line is there to type in, as the question's
    // own text is (k-0638); no export ever receives it (`TextNode.editOnly`).
    nodes.push({
      kind: 'text',
      style: 'Marking Scheme',
      teacherOnly: true,
      text: owner.answer ?? { en: [], zh: [] },
      indent,
      ...(blocks.length > 0 ? { keepNext: true } : {}),
      editOnly: true,
      edit,
    });
  }
  if (blocks.length === 0) return;
  const start = nodes.length;
  renderContentBlocks(nodes, blocks, 'Marking Scheme', {
    teacherOnly: true,
    indent,
    language: context.mode.language,
  });
  for (let index = start; index < nodes.length; index++) {
    (nodes[index] as { teacherOnly?: boolean }).teacherOnly = true;
  }
  // Its tables and diagrams print in the answer colour, as its words do (k-0638).
  markInAnswer(nodes.slice(start));
}

function render(question: StructuredQuestion, context: RenderContext): RenderNode[] {
  const nodes: RenderNode[] = [];
  const [firstBlock, ...restBlocks] = question.blocks;

  const numberedRef = {
    stream: context.questionStream,
    definition: 'question' as const,
    level: 0,
    marker: `${context.questionNumber}.`,
  };

  /*
   * With no parts the question *is* the leaf: the stem carries the marks label and the
   * writing room follows it, exactly as a part would (§`StructuredQuestion.answerSpace`).
   * With parts the stem is a lead-in, so marks belong on whichever part is being marked
   * and hanging them here would label the introduction rather than the question.
   */
  const isLeaf = question.parts.length === 0;
  const stemMarks = isLeaf ? questionMarks(question) || undefined : undefined;

  if (firstBlock && firstBlock.kind === 'paragraph') {
    nodes.push({
      kind: 'text',
      style: 'Question Stem',
      text: firstBlock.text,
      marks: restBlocks.length === 0 ? stemMarks : undefined,
      keepNext: true,
      // Built by hand rather than through `renderContentBlocks`, so the block's own
      // formatting has to be carried across explicitly — see the note in `mcq.ts`.
      format: firstBlock.format,
      edit: { kind: 'blockText', blockId: firstBlock.id },
      listRef: numberedRef,
    });
    // Continuation blocks indent to the stem's own text column, exactly as a part's do
    // to theirs (§ STEM_TEXT_INDENT) — without it a paragraph after the stem's table
    // printed at the page margin, hanging in the question number's gutter.
    renderContentBlocks(nodes, restBlocks, 'Question Stem', {
      keepNext: true,
      indent: context.indents.stemText,
      language: context.mode.language,
      afterText: hasPrintedText(firstBlock.text, context.mode.language),
    });
  } else {
    nodes.push({
      kind: 'text',
      style: 'Question Stem',
      text: { en: [], zh: [] },
      marks: question.blocks.length === 0 ? stemMarks : undefined,
      keepNext: true,
      listRef: numberedRef,
    });
    renderContentBlocks(nodes, question.blocks, 'Question Stem', {
      keepNext: true,
      indent: context.indents.stemText,
      language: context.mode.language,
    });
  }

  /*
   * The marks label belongs on the stem's *last* line, so a multi-paragraph stem does
   * not print "(8 marks)" against its opening sentence with three more to follow. The
   * branches above claim it only when they emitted the whole stem themselves; otherwise
   * it lands here, on the trailing text `renderContentBlocks` produced.
   */
  const stemClaimed =
    (firstBlock && firstBlock.kind === 'paragraph' && restBlocks.length === 0) ||
    question.blocks.length === 0;
  if (isLeaf && !stemClaimed) attachMarksToLastText(nodes, 0, stemMarks);

  // An essay's answer (text and blocks) and scheme, as a leaf part's, at the stem's column.
  // The leaf question's own writing room, under the stem it answers (§ the LQ line).
  // Absent prints nothing, like marks. Blank axes to draw on come first (§ AnswerGraph),
  // after the teacher's model answer and scheme.
  if (isLeaf) {
    pushAnswer(nodes, question, context.indents.stemText, { kind: 'questionAnswer', questionId: question.id }, context);
  }
  if (isLeaf) {
    nodes.push(
      ...renderMarkScheme(question.scheme, {
        indent: context.indents.stemText,
        teacherOnly: true,
        at: { questionId: question.id },
        editing: context.mode.editing,
        language: context.mode.language,
      }),
    );
  }
  if (isLeaf && question.answerGraph) {
    nodes.push(answerGraphNode(question.answerGraph, { questionId: question.id }));
  }
  if (isLeaf && question.answerSpace !== undefined && question.answerSpace > 0) {
    nodes.push({ kind: 'answerSpace', lines: question.answerSpace });
  }

  question.parts.forEach((part, partIndex) => {
    const subParts = part.subParts ?? [];
    const hasSubParts = subParts.length > 0;
    const [partFirst, ...partRest] = part.blocks;

    /*
     * A group of sub-parts sharing one marks label (§`QuestionSubPart.marks`).
     *
     * When no sub-part is separately marked, the part's total belongs to the group as a
     * whole. The reference prints it against the **last** sub-part — DSE 2019 P2 Q13(b)
     * puts "(5 marks)" after (ii), covering (i) and (ii) together — so that is where it
     * goes. On the part's own line it would read as marks for the part's lead-in text,
     * which is not what is being marked.
     */
    const sharedMarks = hasSubParts && subParts.every((sub) => sub.marks === undefined);
    const sharedMarksIndex = sharedMarks ? subParts.length - 1 : -1;

    /*
     * A blank line before every part — including the first, which separates part (a)
     * from the stem above it. This is the reference paper's shape: stem, blank, (a),
     * blank, (b). The gap is a spent line because the page runs on a fixed 12pt line
     * with no paragraph spacing (§ One fixed line, no paragraph spacing).
     */
    pushGap(nodes);

    /*
     * The mid-question interlude (§`QuestionPart.blocksBefore`): unnumbered blocks that
     * revise the scenario before this part is asked.
     *
     * At `STEM_TEXT_INDENT`, not `PART_TEXT_INDENT` — it is level with the stem because
     * it addresses the whole group of parts below it, and indenting it to the part would
     * read as a continuation of (a) above. `keepNext` holds it against the part it
     * introduces, or Word breaks the page between the new scenario and the only question
     * that uses it. Its trailing gap goes through `pushGap`, so an interlude ending in a
     * hard break does not open a double blank before the part's number.
     */
    const interlude = part.blocksBefore ?? [];
    if (interlude.length > 0) {
      renderContentBlocks(nodes, interlude, 'Question Stem', {
        keepNext: true,
        indent: context.indents.stemText,
        language: context.mode.language,
      });
      pushGap(nodes);
    }

    const partRef = {
      stream: context.questionStream,
      definition: 'question' as const,
      level: 1,
      marker: partLabel(partIndex),
    };

    // A leaf part shows its own marks; a part with sub-parts does not (§3.5). Like the
    // stem, the label lands on the part's *last* text line: a part running
    // paragraph → table → paragraph asks its question after the table, and printing
    // "(2 marks)" against the lead-in labels the wrong sentence.
    //
    // The label reads `part.marks` raw, not `partMarks()` — the totals helper spells
    // absent as 0, and "absent prints nothing, 0 prints (0 marks)" needs the two
    // kept apart. An unmarked leaf part prints no label at all.
    const leafMarks = hasSubParts ? undefined : part.marks;
    const partStart = nodes.length;

    if (partFirst && partFirst.kind === 'paragraph') {
      nodes.push({
        kind: 'text',
        style: 'Sub-question',
        text: partFirst.text,
        marks: partRest.length === 0 ? leafMarks : undefined,
        keepNext: true,
        format: partFirst.format,
        edit: { kind: 'blockText', blockId: partFirst.id },
        listRef: partRef,
      });
      renderContentBlocks(nodes, partRest, 'Sub-question', {
        keepNext: true,
        indent: context.indents.partText,
        language: context.mode.language,
        afterText: hasPrintedText(partFirst.text, context.mode.language),
      });
      if (partRest.length > 0) attachMarksToLastText(nodes, partStart, leafMarks);
    } else {
      nodes.push({
        kind: 'text',
        style: 'Sub-question',
        text: { en: [], zh: [] },
        marks: part.blocks.length === 0 ? leafMarks : undefined,
        keepNext: true,
        listRef: partRef,
      });
      renderContentBlocks(nodes, part.blocks, 'Sub-question', {
        keepNext: true,
        indent: context.indents.partText,
        language: context.mode.language,
      });
      if (part.blocks.length > 0) attachMarksToLastText(nodes, partStart, leafMarks);
    }

    // The model answer (text, then its blocks), then the HKEAA scheme; teacher only.
    const partAnswer = (typeable = true) =>
      pushAnswer(nodes, part, context.indents.partText, { kind: 'partAnswer', questionId: question.id, partId: part.id }, context, typeable);
    const partScheme = () =>
      renderMarkScheme(part.scheme, {
        indent: context.indents.partText,
        teacherOnly: true,
        at: { questionId: question.id, partId: part.id },
        editing: context.mode.editing,
        language: context.mode.language,
      });
    if (!hasSubParts) {
      partAnswer();
      nodes.push(...partScheme());
    }

    subParts.forEach((subPart, subIndex) => {
      const [subFirst, ...subRest] = subPart.blocks;
      // Its own marks, or — for a group sharing one label — the part's own marks on
      // the last. Raw `part.marks`, not `partMarks()`: with the whole group unmarked
      // the label is absent and nothing prints, rather than a phantom "(0 marks)".
      const subMarks = subIndex === sharedMarksIndex ? part.marks : subPart.marks;
      const subRef = {
        stream: context.questionStream,
        definition: 'question' as const,
        level: 2,
        marker: subPartLabel(subIndex),
      };

      // Each (i)/(ii) sub-part gets the same blank line above it that its parent part
      // gets, so the depths read alike rather than sub-parts running together. Via
      // `pushGap`, so a part whose text ends in a trailing hard break does not open a
      // double gap before its first sub-part.
      pushGap(nodes);

      // The sub-part's label follows the same last-line rule as the part's.
      const subStart = nodes.length;

      if (subFirst && subFirst.kind === 'paragraph') {
        nodes.push({
          kind: 'text',
          style: 'Sub-sub-question',
          text: subFirst.text,
          marks: subRest.length === 0 ? subMarks : undefined,
          keepNext: true,
          format: subFirst.format,
          edit: { kind: 'blockText', blockId: subFirst.id },
          listRef: subRef,
        });
        renderContentBlocks(nodes, subRest, 'Sub-sub-question', {
          keepNext: true,
          indent: context.indents.subPartText,
          language: context.mode.language,
          afterText: hasPrintedText(subFirst.text, context.mode.language),
        });
        if (subRest.length > 0) attachMarksToLastText(nodes, subStart, subMarks);
      } else {
        nodes.push({
          kind: 'text',
          style: 'Sub-sub-question',
          text: { en: [], zh: [] },
          marks: subPart.blocks.length === 0 ? subMarks : undefined,
          keepNext: true,
          listRef: subRef,
        });
        renderContentBlocks(nodes, subPart.blocks, 'Sub-sub-question', {
          keepNext: true,
          indent: context.indents.subPartText,
          language: context.mode.language,
        });
        if (subPart.blocks.length > 0) attachMarksToLastText(nodes, subStart, subMarks);
      }

      pushAnswer(
        nodes,
        subPart,
        context.indents.subPartText,
        { kind: 'subPartAnswer', questionId: question.id, partId: part.id, subPartId: subPart.id },
        context,
      );
      nodes.push(
        ...renderMarkScheme(subPart.scheme, {
          indent: context.indents.subPartText,
          teacherOnly: true,
          at: { questionId: question.id, partId: part.id, subPartId: subPart.id },
          editing: context.mode.editing,
          language: context.mode.language,
        }),
      );

      // The QAB's writing room, directly under the sub-part it answers (§ the LQ
      // line). Absent prints nothing, like marks.
      if (subPart.answerGraph) {
        nodes.push(
          answerGraphNode(subPart.answerGraph, {
            questionId: question.id,
            partId: part.id,
            subPartId: subPart.id,
          }),
        );
      }
      if (subPart.answerSpace !== undefined && subPart.answerSpace > 0) {
        nodes.push({ kind: 'answerSpace', lines: subPart.answerSpace });
      }
    });

    // A part with sub-parts still shows its aggregate answer, if the teacher wrote one.
    if (hasSubParts) {
      // Typed in only once there is one: a group's own answer is the rare case.
      partAnswer(false);
      nodes.push(...partScheme());
    }

    // The part's own writing room, after the whole group. Each sub-part's space is its
    // own field, so this is the per-part room a QAB grants a leaf part.
    if (part.answerGraph) {
      nodes.push(answerGraphNode(part.answerGraph, { questionId: question.id, partId: part.id }));
    }
    if (part.answerSpace !== undefined && part.answerSpace > 0) {
      nodes.push({ kind: 'answerSpace', lines: part.answerSpace });
    }
  });

  // Opt-in, and off by default: a multi-part question is normally marked per-part, so
  // the trailing sum is noise unless the teacher asks for it.
  if (question.showTotalMarks) {
    const total = questionMarks(question);
    nodes.push({
      kind: 'text',
      style: 'Marks',
      text: bi(`(Total: ${total} marks)`, `（共${total}分）`),
    });
  }

  return nodes;
}

/**
 * Print order: stem, answer, answer figure, scheme, blank axes, then each part — interlude, body, its
 * sub-parts (body, answer, answer figure, scheme, blank axes), answer, answer figure,
 * scheme, blank axes. A part without sub-parts prints its answer before the (empty)
 * sub-parts, so one order serves both. Question-level answers print only without parts.
 * Letters label review rows only; they are never text to translate.
 */
/** An answer's blocks are teacher-only, and their paragraphs are answer text (u-0c5q). */
const ANSWER_BLOCKS = { role: 'teacher', paragraphKind: 'answer' } as const;

function mapTexts(question: StructuredQuestion, walk: TextWalker): StructuredQuestion {
  const questionId = question.id;
  const own = question.parts.length > 0 ? walk.unprinted() : walk;
  return patch(question, {
    blocks: walk.blocks('blocks', question.blocks, { paragraphKind: 'stem' }),
    answer: own.optional('answer', question.answer, {
      kind: 'answer', role: 'teacher', target: { kind: 'questionAnswer', questionId },
    }),
    answerDiagram: own.diagramBlock('answerDiagram', question.answerDiagram, 'teacher'),
    answerBlocks: own.optionalBlocks('answerBlocks', question.answerBlocks, ANSWER_BLOCKS),
    scheme: own.scheme('scheme', question.scheme),
    answerGraph: own.answerGraph('answerGraph', question.answerGraph, 'print'),
    parts: mapSame(question.parts, (part, index) => {
      const partId = part.id;
      const w = walk.scope(`part:${partId}`, partLabel(index));
      return patch(part, {
        blocksBefore: w.optionalBlocks('blocksBefore', part.blocksBefore),
        blocks: w.blocks('blocks', part.blocks, { paragraphKind: 'part' }),
        subParts: part.subParts && mapSame(part.subParts, (sub, subIndex) => {
          const sw = w.scope(`sub:${sub.id}`, `${partLabel(index)}${subPartLabel(subIndex)}`);
          return patch(sub, {
            blocks: sw.blocks('blocks', sub.blocks, { paragraphKind: 'part' }),
            answer: sw.optional('answer', sub.answer, {
              kind: 'answer', role: 'teacher', target: { kind: 'subPartAnswer', questionId, partId, subPartId: sub.id },
            }),
            answerDiagram: sw.diagramBlock('answerDiagram', sub.answerDiagram, 'teacher'),
            answerBlocks: sw.optionalBlocks('answerBlocks', sub.answerBlocks, ANSWER_BLOCKS),
            scheme: sw.scheme('scheme', sub.scheme),
            answerGraph: sw.answerGraph('answerGraph', sub.answerGraph, 'print'),
          });
        }),
        answer: w.optional('answer', part.answer, {
          kind: 'answer', role: 'teacher', target: { kind: 'partAnswer', questionId, partId },
        }),
        answerDiagram: w.diagramBlock('answerDiagram', part.answerDiagram, 'teacher'),
        answerBlocks: w.optionalBlocks('answerBlocks', part.answerBlocks, ANSWER_BLOCKS),
        scheme: w.scheme('scheme', part.scheme),
        answerGraph: w.answerGraph('answerGraph', part.answerGraph, 'print'),
      });
    }),
  });
}

/**
 * Each answerable leaf — a part without sub-parts, a sub-part, or an essay with no parts
 * — for the AI answer writer. The part is every leaf's stamp: editing its body or any sub-part is stale.
 */
function mapAnswers(question: StructuredQuestion, visit: AnswerVisitor): StructuredQuestion {
  const questionId = question.id;
  // An essay is its own one leaf.
  if (question.parts.length === 0) {
    return fillWritten(question, visit({
      shape: 'written', key: 'question', label: '', stamp: question,
      ...(question.marks !== undefined ? { marks: question.marks } : {}),
      blank: areBlocksEmpty(question.blocks), answer: question.answer, scheme: question.scheme,
      answerTarget: { kind: 'questionAnswer', questionId },
    }));
  }
  return patch(question, {
    parts: mapSame(question.parts, (part, index) => {
      const partId = part.id;
      const subParts = part.subParts ?? [];
      if (subParts.length === 0) {
        return fillWritten(part, visit({
          shape: 'written', key: `part:${partId}`, label: partLabel(index), stamp: part,
          ...(part.marks !== undefined ? { marks: part.marks } : {}),
          blank: areBlocksEmpty(part.blocks), answer: part.answer, scheme: part.scheme,
          answerTarget: { kind: 'partAnswer', questionId, partId },
        }));
      }
      return patch(part, {
        subParts: mapSame(subParts, (sub, subIndex) => fillWritten(sub, visit({
          shape: 'written', key: `part:${partId}/sub:${sub.id}`, label: `${partLabel(index)}${subPartLabel(subIndex)}`, stamp: part,
          ...(sub.marks !== undefined ? { marks: sub.marks } : {}),
          blank: areBlocksEmpty(sub.blocks), answer: sub.answer, scheme: sub.scheme,
          answerTarget: { kind: 'subPartAnswer', questionId, partId, subPartId: sub.id },
        }))),
      });
    }),
  });
}

/**
 * A part's answer covers its sub-parts; otherwise each unanswered leaf counts once. An
 * essay with no parts is one leaf.
 */
function healthFacts(question: StructuredQuestion): QuestionHealthFacts {
  // A marking scheme, a model diagram or an answer drawn on the leaf's own diagram
  // answers it as fully as answer text does.
  const answered = (leaf: AnswerOwner & {
    scheme?: MarkScheme;
    blocks: ContentBlock[];
    blocksBefore?: ContentBlock[];
  }) =>
    hasAnswer(leaf) ||
    !isSchemeEmpty(leaf.scheme) ||
    answeredDiagrams([...(leaf.blocksBefore ?? []), ...leaf.blocks]).length > 0;
  let unansweredParts = question.parts.length === 0 && !answered(question) ? 1 : 0;
  let bodyEmpty = true;
  for (const part of question.parts) {
    const subParts = part.subParts ?? [];
    if (!areBlocksEmpty(part.blocksBefore) || !areBlocksEmpty(part.blocks)) bodyEmpty = false;
    if (subParts.some((sub) => !areBlocksEmpty(sub.blocks))) bodyEmpty = false;
    if (answered(part)) continue;
    unansweredParts += subParts.length === 0 ? 1 : subParts.filter((sub) => !answered(sub)).length;
  }
  return { empty: areBlocksEmpty(question.blocks) && bodyEmpty, unansweredParts };
}

/**
 * The answer key's rows: each part and sub-part with the marks the paper prints on it
 * (same placement as `render` — a shared label on the last sub-part, absent prints
 * nothing) and the author's answer text.
 */
/** A key row's answer blocks (§ `AnswerKeyRow.blocks`); no key when there are none. */
const keyBlocks = (owner: AnswerOwner): { blocks?: ContentBlock[] } => {
  const blocks = answerBlocksOf(owner);
  return blocks.length > 0 ? { blocks } : {};
};

function answerKey(question: StructuredQuestion): AnswerKeyEntry {
  const rows: AnswerKeyRow[] = [];
  // An answer drawn on a question's own diagram (its answer layer) prints in the key
  // as that diagram, unlabelled, under the row it answers.
  const drawn = (depth: 1 | 2, blocks: ContentBlock[]) => {
    for (const diagram of answeredDiagrams(blocks)) rows.push({ depth, blocks: [diagram], questionFigure: true });
  };
  if (question.parts.length > 0) drawn(1, question.blocks);
  question.parts.forEach((part, partIndex) => {
    const subParts = part.subParts ?? [];
    const hasSubParts = subParts.length > 0;
    const sharedMarksIndex =
      hasSubParts && subParts.every((sub) => sub.marks === undefined) ? subParts.length - 1 : -1;
    // Where the row's answer and scheme are typed when the key is on the page.
    const partAt = { questionId: question.id, partId: part.id };
    const partEdits = { answerEdit: { kind: 'partAnswer', ...partAt } as const, schemeAt: partAt };
    rows.push({
      depth: 1,
      label: partLabel(partIndex),
      marks: hasSubParts ? undefined : part.marks,
      answer: hasSubParts ? undefined : part.answer,
      ...(!hasSubParts ? keyBlocks(part) : {}),
      ...(!hasSubParts && part.scheme ? { scheme: part.scheme } : {}),
      ...(!hasSubParts ? partEdits : {}),
      prompt: paragraphLines(part.blocks),
    });
    drawn(1, [...(part.blocksBefore ?? []), ...part.blocks]);
    subParts.forEach((subPart, subIndex) => {
      const subAt = { ...partAt, subPartId: subPart.id };
      rows.push({
        depth: 2,
        label: subPartLabel(subIndex),
        marks: subIndex === sharedMarksIndex ? part.marks : subPart.marks,
        answer: subPart.answer,
        ...keyBlocks(subPart),
        ...(subPart.scheme ? { scheme: subPart.scheme } : {}),
        answerEdit: { kind: 'subPartAnswer', ...subAt },
        schemeAt: subAt,
        prompt: paragraphLines(subPart.blocks),
      });
      drawn(2, subPart.blocks);
    });
    // A part with sub-parts may still carry an aggregate answer (and scheme), printed
    // after the group.
    if (hasSubParts && (hasAnswer(part) || !isSchemeEmpty(part.scheme))) {
      rows.push({
        depth: 1,
        ...(!isBiTextEmpty(part.answer) ? { answer: part.answer } : {}),
        ...keyBlocks(part),
        ...(part.scheme ? { scheme: part.scheme } : {}),
        ...partEdits,
      });
    }
  });
  // With no parts the question is the leaf, and its marks ride on its own line; its
  // answer, model diagram and scheme are an unlabelled row under the number.
  const marks = question.parts.length === 0 ? questionMarks(question) || undefined : undefined;
  if (question.parts.length === 0 && (hasAnswer(question) || !isSchemeEmpty(question.scheme))) {
    const at = { questionId: question.id };
    rows.push({
      depth: 1,
      ...(!isBiTextEmpty(question.answer) ? { answer: question.answer } : {}),
      ...keyBlocks(question),
      ...(question.scheme ? { scheme: question.scheme } : {}),
      answerEdit: { kind: 'questionAnswer', ...at },
      schemeAt: at,
    });
  }
  if (question.parts.length === 0) drawn(1, question.blocks);
  return { kind: 'scheme', marks, rows, stem: paragraphLines(question.blocks) };
}

/**
 * The stem, then each part, its lead-in and its sub-parts. A part with sub-parts carries
 * their total; a shared label (printed after the last sub-part, none before it) is the
 * part's, and the part's schemes together are checked against it, as the editor does. A label
 * a run of sub-parts shares (none before it in the run) is checked on the one that prints it.
 */
function qualityView(question: StructuredQuestion): QualityView {
  const leaf = question.parts.length === 0;
  const anchors: QualityAnchor[] = [{
    ref: 'stem', role: 'stem', label: '', blocks: question.blocks,
    ...(leaf && question.marks !== undefined ? { marks: question.marks } : {}),
    ...(leaf && question.scheme ? { scheme: question.scheme } : {}),
  }];
  question.parts.forEach((part, index) => {
    const ref = partLabel(index);
    const subParts = part.subParts ?? [];
    const shared = subParts.length > 0 && subParts.every((sub) => sub.marks === undefined);
    if (!areBlocksEmpty(part.blocksBefore)) {
      anchors.push({ ref: `${ref} lead-in`, role: 'leadIn', label: `Before ${ref}`, blocks: part.blocksBefore });
    }
    const marks = subParts.length > 0 && !shared ? partMarks(part) : part.marks;
    const sharedMark = sharedMarkCheck(part, index);
    // All the sub-parts share it: checked here, on the part. A run of them: on the one printing it.
    const onPart = sharedMark && !sharedMark.run;
    anchors.push({
      ref, role: 'part', label: ref, blocks: part.blocks,
      ...(marks !== undefined ? { marks } : {}),
      ...(subParts.length > 0 ? { marksTotal: true as const } : {}),
      ...(part.scheme ? { scheme: part.scheme } : {}),
      ...(onPart ? { sharedMark } : {}),
    });
    subParts.forEach((sub, subIndex) => {
      const subRef = `${ref}${subPartLabel(subIndex)}`;
      const run = onPart ? undefined : sharedMarkCheck(part, index, subIndex);
      const label = run?.run && `${ref}${subPartLabel(run.run[0])}–${subPartLabel(run.run[1])}`;
      anchors.push({
        ref: subRef, role: 'part', label: subRef, blocks: sub.blocks,
        ...(sub.marks !== undefined ? { marks: sub.marks } : {}),
        ...(sub.scheme ? { scheme: sub.scheme } : {}),
        ...(onPart && subIndex === subParts.length - 1 ? { sharedMark: 'onPart' as const } : {}),
        ...(run ? { sharedMark: { ...run, label } } : {}),
      });
    });
  });
  return { format: 'structured', anchors };
}

/**
 * Each part's and sub-part's slot key (`partRootOf`), in print order. A key met twice in
 * one question (never made by this build) falls back to the leaf's own id, so every slot
 * stays addressable.
 */
function slotKeys(question: StructuredQuestion): Map<QuestionPart | QuestionSubPart, string> {
  const keys = new Map<QuestionPart | QuestionSubPart, string>();
  const seen = new Set<string>();
  const claim = (leaf: QuestionPart | QuestionSubPart) => {
    let key = partRootOf(leaf);
    if (seen.has(key)) key = leaf.id;
    for (let n = 2; seen.has(key); n++) key = `${leaf.id}#${n}`;
    seen.add(key);
    keys.set(leaf, key);
  };
  for (const part of question.parts) {
    claim(part);
    for (const sub of part.subParts ?? []) claim(sub);
  }
  return keys;
}

const blockIdsOf = (blocks: ContentBlock[] | undefined, answer?: AnswerOwner & { scheme?: MarkScheme }): string[] => [
  ...flattenBlocks(blocks ?? []).map((block) => block.id),
  ...(answer ? flattenBlocks(answerBlocksOf(answer)).map((block) => block.id) : []),
  // A mark point's figures (k-0595) belong to the leaf too.
  ...(answer ? schemePointBlockLists(answer.scheme).flatMap((list) => flattenBlocks(list).map((block) => block.id)) : []),
];

/** Topics per part: every part, then its sub-parts; a question with no parts has none. */
function tagSlots(question: StructuredQuestion): TagSlotInfo[] {
  const keys = slotKeys(question);
  const slots: TagSlotInfo[] = [];
  question.parts.forEach((part, index) => {
    const subParts = part.subParts ?? [];
    const key = keys.get(part)!;
    slots.push({
      key,
      path: String(index),
      label: partLabel(index),
      leaf: subParts.length === 0,
      ...(part.tags !== undefined ? { own: part.tags as unknown[] } : {}),
      blockIds: blockIdsOf(part.blocks, part),
      leadInIds: blockIdsOf(part.blocksBefore),
      answerIds: [part.id],
    });
    subParts.forEach((sub, subIndex) => {
      slots.push({
        key: keys.get(sub)!,
        path: `${index}.${subIndex}`,
        label: `${partLabel(index)}${subPartLabel(subIndex)}`,
        parent: key,
        leaf: true,
        ...(sub.tags !== undefined ? { own: sub.tags as unknown[] } : {}),
        blockIds: blockIdsOf(sub.blocks, sub),
        leadInIds: [],
        answerIds: [sub.id],
      });
    });
  });
  return slots;
}

/** A leaf with its `tags` set to `list`, or without the key for none; the same object when unchanged. */
function withOwn<T extends { tags?: string[] }>(leaf: T, list: readonly unknown[] | undefined): T {
  if (list === undefined || list.length === 0) {
    if (!('tags' in leaf)) return leaf;
    const next = { ...leaf };
    delete next.tags;
    return next;
  }
  if (leaf.tags === list) return leaf;
  return { ...leaf, tags: list as string[] };
}

function withSlotTags(
  question: StructuredQuestion,
  owns: ReadonlyMap<string, readonly unknown[] | undefined>,
): StructuredQuestion {
  if (owns.size === 0) return question;
  const keys = slotKeys(question);
  const apply = <T extends QuestionPart | QuestionSubPart>(leaf: T): T => {
    const key = keys.get(leaf)!;
    return owns.has(key) ? withOwn(leaf, owns.get(key)) : leaf;
  };
  const parts = mapSame(question.parts, (part) => {
    const own = apply(part);
    const subParts = part.subParts && mapSame(part.subParts, apply);
    return subParts === part.subParts ? own : { ...own, subParts };
  });
  return parts === question.parts ? question : { ...question, parts };
}

export const structuredType: QuestionTypeDefinition<StructuredQuestion> = {
  id: 'structured',
  displayName: bi('Structured Question', '結構性問題'),
  create: createStructuredQuestion,
  render,
  // Spaced by Between long questions, one line by default: the next question starts a line
  // under the answer lines of this one (k-0835).
  longQuestion: true,
  EditorPanel: StructuredEditorPanel,
  mapTexts,
  mapAnswers,
  healthFacts,
  answerKey,
  qualityView,
  tagSlots,
  withSlotTags,
  // Timed by marks, at the paper's rate (`MINUTES_PER_MARK`).
  summary: { label: { en: 'structured', zh: '結構題' }, short: { en: 'LQ', zh: '長題目' } },
  // Everything but Paper 1, which is answered on a separate MCQ answer sheet.
  paperKinds: ['classroom', 'lqWorksheet', 'lqMock'],
};
