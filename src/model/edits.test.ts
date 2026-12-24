import { describe, expect, it } from 'vitest';
import {
  MIN_BLOCK_WIDTH_PX,
  applyClearCells,
  applyDeleteTarget,
  applyEditTarget,
  applyFormatTarget,
  applyResizeBlock,
  applyRunFormatTarget,
  blockSize,
  describeDelete,
  editTargetKey,
  findTableBlock,
  formatOfTarget,
  insertBlockAfter,
  insideSourceBody,
  sourceCountAround,
  isFormattable,
  targetLayoutElementId,
  targetQuestionId,
  textOfTarget,
} from './edits';
import {
  createDiagramBlock,
  createFigureRowBlock,
  createParagraphBlock,
  createSourceBlock,
  createStructuredQuestion,
  createTableBlock,
  createWorksheet,
} from './factories';
import { getQuestionType } from '@/registry';
import { bi, emptyBiText, isBiTextEmpty, plain } from './text';
import type {
  ContentBlock,
  McqQuestion,
  StructuredQuestion,
  TableBlock,
  Worksheet,
} from './types';
import { renderWorksheet } from '@/render/worksheet';
import { buildAcceptanceWorksheet } from '@/test/fixtures';
import { diagramSize } from '@/render/diagram';
import type { EditTarget, TextNode } from '@/render/ir';

/**
 * In-place editing: clicking text on the previewed page writes back to the model.
 *
 * The contract these tests pin down is that an `EditTarget` emitted by the IR
 * resolves to exactly the field the text was rendered from, and that writing it
 * cannot damage anything else — in particular the other language.
 */

const EDIT = bi('EDITED', '已編輯');

describe('edit targets resolve to the field they were rendered from', () => {
  it('writes the worksheet title and instructions', () => {
    const worksheet = buildAcceptanceWorksheet();
    const titled = applyEditTarget(worksheet, { kind: 'worksheetTitle' }, EDIT);
    expect(plain(titled.title.en)).toBe('EDITED');

    const instructed = applyEditTarget(titled, { kind: 'worksheetInstructions' }, EDIT);
    expect(plain(instructed.instructions!.zh)).toBe('已編輯');
  });

  it('writes a section heading by id, leaving other sections alone', () => {
    // A section heading is a layout element now, so it is reached by the same
    // `layoutText` target as a free heading — there is no `sectionHeading` kind.
    const worksheet = buildAcceptanceWorksheet();
    const [first, second] = worksheet.layout.filter((element) => element.kind === 'section');
    const next = applyEditTarget(worksheet, { kind: 'layoutText', elementId: second.id }, EDIT);

    const headingText = (doc: Worksheet, id: string) => {
      const element = doc.layout.find((entry) => entry.id === id);
      return element && element.kind === 'section' ? plain(element.text.en) : undefined;
    };
    expect(headingText(next, second.id)).toBe('EDITED');
    expect(headingText(next, first.id)).toBe(headingText(worksheet, first.id));
  });

  it('writes a paragraph block at any depth — stem, part and sub-part', () => {
    const worksheet = buildAcceptanceWorksheet();
    const structured = worksheet.questions[5] as StructuredQuestion;

    const stemId = structured.blocks[0].id;
    const partId = structured.parts[0].blocks[0].id;
    const subId = structured.parts[1].subParts![0].blocks[0].id;

    let next = worksheet;
    for (const blockId of [stemId, partId, subId]) {
      next = applyEditTarget(next, { kind: 'blockText', blockId }, EDIT);
    }

    const paragraphText = (block: ContentBlock) =>
      block.kind === 'paragraph' ? plain(block.text.en) : undefined;

    const after = next.questions[5] as StructuredQuestion;
    expect(paragraphText(after.blocks[0])).toBe('EDITED');
    expect(paragraphText(after.parts[0].blocks[0])).toBe('EDITED');
    expect(paragraphText(after.parts[1].subParts![0].blocks[0])).toBe('EDITED');
  });

  it('writes a table cell and a caption by block id', () => {
    const worksheet = buildAcceptanceWorksheet();
    const mcq = worksheet.questions[1] as McqQuestion;
    const table = mcq.blocks.find((block) => block.kind === 'table') as TableBlock;
    const cellId = table.rows[0].cells[1].id;

    const withCell = applyEditTarget(
      worksheet,
      { kind: 'tableCell', blockId: table.id, cellId },
      EDIT,
    );
    const withCaption = applyEditTarget(
      withCell,
      { kind: 'blockCaption', blockId: table.id },
      EDIT,
    );

    const after = withCaption.questions[1] as McqQuestion;
    const afterTable = after.blocks.find((block) => block.kind === 'table') as TableBlock;
    expect(plain(afterTable.rows[0].cells[1].text.en)).toBe('EDITED');
    expect(plain(afterTable.caption!.en)).toBe('EDITED');
    // Neighbouring cells are untouched.
    expect(plain(afterTable.rows[0].cells[0].text.en)).toBe('Price ($)');
  });

  it('writes MCQ options, statements and the explanation', () => {
    const worksheet = buildAcceptanceWorksheet();
    const mcq = worksheet.questions[1] as McqQuestion;

    let next = applyEditTarget(
      worksheet,
      { kind: 'mcqOption', questionId: mcq.id, optionId: mcq.options[2].id },
      EDIT,
    );
    next = applyEditTarget(next, { kind: 'mcqStatement', questionId: mcq.id, index: 1 }, EDIT);
    next = applyEditTarget(next, { kind: 'mcqExplanation', questionId: mcq.id }, EDIT);

    const after = next.questions[1] as McqQuestion;
    expect(plain(after.options[2].text.en)).toBe('EDITED');
    expect(plain(after.statements![1].en)).toBe('EDITED');
    expect(plain(after.explanation!.en)).toBe('EDITED');
    // The answer index — and the untouched options — survive.
    expect(after.answerIndex).toBe(mcq.answerIndex);
    expect(plain(after.options[0].text.en)).toBe('Price rises');
  });

  it('writes part and sub-part answers', () => {
    const worksheet = buildAcceptanceWorksheet();
    const structured = worksheet.questions[5] as StructuredQuestion;
    const part = structured.parts[1];

    let next = applyEditTarget(
      worksheet,
      { kind: 'partAnswer', questionId: structured.id, partId: structured.parts[0].id },
      EDIT,
    );
    next = applyEditTarget(
      next,
      {
        kind: 'subPartAnswer',
        questionId: structured.id,
        partId: part.id,
        subPartId: part.subParts![2].id,
      },
      EDIT,
    );

    const after = next.questions[5] as StructuredQuestion;
    expect(plain(after.parts[0].answer!.en)).toBe('EDITED');
    expect(plain(after.parts[1].subParts![2].answer!.en)).toBe('EDITED');
    expect(plain(after.parts[1].subParts![0].answer!.en)).toBe('Income.');
  });

  it('drops a stale edit rather than corrupting the document', () => {
    const worksheet = buildAcceptanceWorksheet();
    const next = applyEditTarget(worksheet, { kind: 'blockText', blockId: 'gone' }, EDIT);
    expect(JSON.stringify(next)).toBe(JSON.stringify(worksheet));
  });
});

describe('deleting the selected element (Delete/Backspace on the page)', () => {
  it('removes a paragraph block, leaving its siblings behind', () => {
    const worksheet = buildAcceptanceWorksheet();
    const mcq = worksheet.questions[1] as McqQuestion;
    const before = mcq.blocks.length;
    const paragraph = mcq.blocks[0];

    const next = applyDeleteTarget(worksheet, { kind: 'blockText', blockId: paragraph.id });
    const after = next.questions[1] as McqQuestion;

    expect(after.blocks).toHaveLength(before - 1);
    expect(after.blocks.some((block) => block.id === paragraph.id)).toBe(false);
    // The table and image that shared the stem survive.
    expect(after.blocks.some((block) => block.kind === 'table')).toBe(true);
    expect(after.blocks.some((block) => block.kind === 'image')).toBe(true);
  });

  it('drops a statement so the rest renumber', () => {
    const worksheet = buildAcceptanceWorksheet();
    const mcq = worksheet.questions[1] as McqQuestion;
    expect(mcq.statements).toHaveLength(3);

    const next = applyDeleteTarget(worksheet, {
      kind: 'mcqStatement',
      questionId: mcq.id,
      index: 0,
    });
    const after = next.questions[1] as McqQuestion;

    expect(after.statements).toHaveLength(2);
    // What was (2) becomes (1) — numbering is derived, so nothing else to update.
    expect(plain(after.statements![0].en)).toBe('Nominal GDP rises');
  });

  it('clears a table cell rather than breaking the grid', () => {
    const worksheet = buildAcceptanceWorksheet();
    const mcq = worksheet.questions[1] as McqQuestion;
    const table = mcq.blocks.find((block) => block.kind === 'table') as TableBlock;
    const widthBefore = table.rows[0].cells.length;

    const next = applyDeleteTarget(worksheet, {
      kind: 'tableCell',
      blockId: table.id,
      cellId: table.rows[0].cells[1].id,
    });
    const after = next.questions[1] as McqQuestion;
    const afterTable = after.blocks.find((block) => block.kind === 'table') as TableBlock;

    expect(afterTable.rows[0].cells).toHaveLength(widthBefore);
    expect(plain(afterTable.rows[0].cells[1].text.en)).toBe('');
    expect(plain(afterTable.rows[0].cells[0].text.en)).toBe('Price ($)');
  });

  it('finds a table block anywhere in the document, and nothing else', () => {
    const worksheet = buildAcceptanceWorksheet();
    const mcq = worksheet.questions[1] as McqQuestion;
    const table = mcq.blocks.find((block) => block.kind === 'table') as TableBlock;
    const paragraph = mcq.blocks.find((block) => block.kind === 'paragraph');

    expect(findTableBlock(worksheet, table.id)?.id).toBe(table.id);
    expect(findTableBlock(worksheet, 'gone')).toBeUndefined();
    // A block that exists but is not a table resolves to nothing, so the page cannot
    // expand a cell range against something with no rows.
    if (paragraph) expect(findTableBlock(worksheet, paragraph.id)).toBeUndefined();
  });

  /*
   * Delete over a swept range. The whole point of the bulk verb is that it is one
   * commit — clearing cell by cell would cost the teacher one undo per cell — so the
   * test proves the range empties and nothing outside it is touched.
   */
  it('clears a whole cell range in one pass, leaving the grid and its neighbours', () => {
    const worksheet = buildAcceptanceWorksheet();
    const mcq = worksheet.questions[1] as McqQuestion;
    const table = mcq.blocks.find((block) => block.kind === 'table') as TableBlock;
    const cleared = [table.rows[0].cells[0].id, table.rows[0].cells[1].id];
    const untouched = table.rows[1].cells[0];
    const before = plain(untouched.text.en);

    const next = applyClearCells(worksheet, table.id, cleared);
    const after = next.questions[1] as McqQuestion;
    const afterTable = after.blocks.find((block) => block.kind === 'table') as TableBlock;

    expect(afterTable.rows[0].cells).toHaveLength(table.rows[0].cells.length);
    expect(plain(afterTable.rows[0].cells[0].text.en)).toBe('');
    expect(plain(afterTable.rows[0].cells[1].text.en)).toBe('');
    expect(plain(afterTable.rows[1].cells[0].text.en)).toBe(before);
  });

  it('leaves the document untouched when the range is empty or the block is gone', () => {
    const worksheet = buildAcceptanceWorksheet();
    const mcq = worksheet.questions[1] as McqQuestion;
    const table = mcq.blocks.find((block) => block.kind === 'table') as TableBlock;

    expect(applyClearCells(worksheet, table.id, [])).toBe(worksheet);
    // A stale block id must not throw or clear something else by accident.
    const stale = applyClearCells(worksheet, 'gone', [table.rows[0].cells[0].id]);
    const staleTable = (stale.questions[1] as McqQuestion).blocks.find(
      (block) => block.kind === 'table',
    ) as TableBlock;
    expect(plain(staleTable.rows[0].cells[0].text.en)).toBe('Price ($)');
  });

  it('removes answers, explanations and captions', () => {
    const worksheet = buildAcceptanceWorksheet();
    const mcq = worksheet.questions[1] as McqQuestion;
    const structured = worksheet.questions[5] as StructuredQuestion;
    const table = mcq.blocks.find((block) => block.kind === 'table') as TableBlock;

    let next = applyDeleteTarget(worksheet, { kind: 'mcqExplanation', questionId: mcq.id });
    next = applyDeleteTarget(next, {
      kind: 'partAnswer',
      questionId: structured.id,
      partId: structured.parts[0].id,
    });
    next = applyDeleteTarget(next, { kind: 'blockCaption', blockId: table.id });

    const afterMcq = next.questions[1] as McqQuestion;
    const afterStructured = next.questions[5] as StructuredQuestion;
    const afterTable = afterMcq.blocks.find((block) => block.kind === 'table') as TableBlock;

    expect(afterMcq.explanation).toBeUndefined();
    expect(afterStructured.parts[0].answer).toBeUndefined();
    expect(afterTable.caption).toBeUndefined();
  });

  it('refuses to delete an MCQ option, which must always number four (§7.2)', () => {
    const worksheet = buildAcceptanceWorksheet();
    const mcq = worksheet.questions[0] as McqQuestion;

    const target: EditTarget = {
      kind: 'mcqOption',
      questionId: mcq.id,
      optionId: mcq.options[0].id,
    };
    expect(describeDelete(target)).toBeUndefined();

    const next = applyDeleteTarget(worksheet, target);
    expect((next.questions[0] as McqQuestion).options).toHaveLength(4);
  });

  /*
   * The title and instructions are emptied, never removed: `title` still names the
   * document in the outline, the saved-file list and the download filename, so the field
   * has to outlive the block printed on page 1.
   */
  it('clears the title and instructions rather than removing the field', () => {
    const worksheet = buildAcceptanceWorksheet();

    for (const target of [
      { kind: 'worksheetTitle' },
      { kind: 'worksheetInstructions' },
    ] as EditTarget[]) {
      expect(describeDelete(target)?.kind).toBe('clear');

      const next = applyDeleteTarget(worksheet, target);
      const field = target.kind === 'worksheetTitle' ? next.title : next.instructions;
      expect(field).toBeDefined();
      expect(isBiTextEmpty(field)).toBe(true);
    }
  });
});

describe('in-place editing preserves the other language (§5.2)', () => {
  it('keeps zh when only en is written, and the reverse', () => {
    const worksheet = buildAcceptanceWorksheet();
    const mcq = worksheet.questions[0] as McqQuestion;
    const optionId = mcq.options[0].id;
    const original = mcq.options[0].text;

    // This mirrors what the preview does: patch one side of the existing BiText.
    const enOnly = applyEditTarget(
      worksheet,
      { kind: 'mcqOption', questionId: mcq.id, optionId },
      { ...original, en: bi('Price soars', '').en },
    );
    const after = enOnly.questions[0] as McqQuestion;
    expect(plain(after.options[0].text.en)).toBe('Price soars');
    expect(plain(after.options[0].text.zh)).toBe('價格上升');
  });
});

/**
 * Formatting a range through an `EditTarget` — the store-facing half of per-run
 * formatting. The range maths itself is covered in `model.test.ts`; these pin that it
 * reaches the right field and writes back through the same target vocabulary.
 */
describe('formatting a character range inside a target', () => {
  it('formats only the selected characters of the named field', () => {
    const worksheet = buildAcceptanceWorksheet();
    const start = plain(worksheet.title.en).indexOf('Economics');
    expect(start).toBeGreaterThanOrEqual(0);

    const next = applyRunFormatTarget(
      worksheet,
      { kind: 'worksheetTitle' },
      'en',
      start,
      start + 'Economics'.length,
      { fontSize: 20, color: 'C00000' },
    );

    // The text is untouched; only the runs are split.
    expect(plain(next.title.en)).toBe(plain(worksheet.title.en));
    const sized = next.title.en.find((run) => run.fontSize === 20);
    expect(sized?.text).toBe('Economics');
    expect(sized?.color).toBe('C00000');
    // The Chinese side is left entirely alone.
    expect(next.title.zh).toEqual(worksheet.title.zh);
  });

  it('leaves the document unchanged when the target no longer resolves', () => {
    const worksheet = buildAcceptanceWorksheet();
    const next = applyRunFormatTarget(
      worksheet,
      { kind: 'blockText', blockId: 'gone' },
      'en',
      0,
      3,
      { bold: true },
    );
    expect(next).toBe(worksheet);
  });

  it('reads back the text of a target it can format', () => {
    const worksheet = buildAcceptanceWorksheet();
    expect(plain(textOfTarget(worksheet, { kind: 'worksheetTitle' })?.en)).toBe(
      plain(worksheet.title.en),
    );
    expect(textOfTarget(worksheet, { kind: 'blockText', blockId: 'gone' })).toBeUndefined();
  });
});

/*
 * A table cell formats like every other text element.
 *
 * It was the one editable surface on the page the toolbar refused: typing worked, but
 * bold, size and colour did not. That gap matters most in a table, because an HKDSE table
 * has no header row — per-cell formatting is the only mechanism a distribution table's
 * headings have (§tables).
 */
describe('formatting a table cell', () => {
  /** The first table in the acceptance fixture, with its address. */
  const firstCell = (worksheet: Worksheet) => {
    for (const question of worksheet.questions) {
      for (const block of question.blocks) {
        if (block.kind === 'table') {
          return { blockId: block.id, cellId: block.rows[0].cells[0].id };
        }
      }
    }
    throw new Error('fixture has no table');
  };

  const cellOf = (worksheet: Worksheet, address: { blockId: string; cellId: string }) => {
    for (const question of worksheet.questions) {
      for (const block of question.blocks) {
        if (block.kind === 'table' && block.id === address.blockId) {
          for (const row of block.rows) {
            const cell = row.cells.find((entry) => entry.id === address.cellId);
            if (cell) return cell;
          }
        }
      }
    }
    return undefined;
  };

  it('is formattable at all', () => {
    const worksheet = buildAcceptanceWorksheet();
    expect(isFormattable({ kind: 'tableCell', ...firstCell(worksheet) })).toBe(true);
  });

  it('writes an element-level override onto the cell', () => {
    const worksheet = buildAcceptanceWorksheet();
    const address = firstCell(worksheet);
    const target = { kind: 'tableCell' as const, ...address };

    const next = applyFormatTarget(worksheet, target, { bold: true, fontSize: 14 });
    expect(cellOf(next, address)?.format).toEqual({ bold: true, fontSize: 14 });
    // And the toolbar reads back what it just wrote, or its buttons would invert.
    expect(formatOfTarget(next, target)).toEqual({ bold: true, fontSize: 14 });
  });

  it('clears an override back to the style, leaving no husk', () => {
    const worksheet = buildAcceptanceWorksheet();
    const address = firstCell(worksheet);
    const target = { kind: 'tableCell' as const, ...address };

    let next = applyFormatTarget(worksheet, target, { bold: true });
    next = applyFormatTarget(next, target, { bold: undefined });
    expect(cellOf(next, address)?.format).toBeUndefined();
  });

  it('formats a character range inside a cell', () => {
    // Per-run formatting comes free from `textOfTarget` + `applyEditTarget` being the
    // read and write `applyRunFormatTarget` composes. `textOfTarget` did not know the
    // kind, so bolding a phrase inside a cell resolved to no text and did nothing.
    const worksheet = buildAcceptanceWorksheet();
    const address = firstCell(worksheet);
    const target = { kind: 'tableCell' as const, ...address };

    const before = textOfTarget(worksheet, target);
    expect(before).toBeDefined();
    const text = plain(before!.en);
    const start = text.indexOf('Price');
    expect(start).toBeGreaterThanOrEqual(0);

    const next = applyRunFormatTarget(worksheet, target, 'en', start, start + 5, {
      bold: true,
    });
    const runs = cellOf(next, address)!.text.en;
    expect(plain(runs)).toBe(text);
    expect(runs.find((run) => run.bold)?.text).toBe('Price');
  });

  it('leaves the document alone for a cell id that no longer resolves', () => {
    const worksheet = buildAcceptanceWorksheet();
    const address = firstCell(worksheet);
    expect(
      formatOfTarget(worksheet, { kind: 'tableCell', blockId: address.blockId, cellId: 'gone' }),
    ).toBeUndefined();
    expect(
      textOfTarget(worksheet, { kind: 'tableCell', blockId: 'gone', cellId: address.cellId }),
    ).toBeUndefined();
  });
});

describe('every authored field on the page carries an edit target', () => {
  /** Collect the text nodes the preview would render. */
  const textNodes = (mode: Parameters<typeof renderWorksheet>[1]) => {
    const worksheet = buildAcceptanceWorksheet();
    const rendered = renderWorksheet(worksheet, mode);
    const nodes: TextNode[] = [];
    const push = (node: unknown) => {
      if (node && (node as TextNode).kind === 'text') nodes.push(node as TextNode);
    };
    push(rendered.title);
    push(rendered.instructions);
    for (const question of rendered.questions) question.nodes.forEach(push);
    for (const item of rendered.items) {
      if (item.type === 'layout') item.layout.nodes.forEach(push);
    }
    return { worksheet, nodes };
  };

  it('marks stems, options, statements and answers editable', () => {
    const { nodes } = textNodes({ language: 'bilingual', version: 'teacher' });
    const editable = nodes.filter((node) => node.edit);
    expect(editable.length).toBeGreaterThan(20);

    const kinds = new Set(editable.map((node) => node.edit!.kind));
    expect(kinds).toContain('worksheetTitle');
    // A section heading is reached through `layoutText` like every other element that
    // carries authored text; there is no `sectionHeading` kind any more.
    expect(kinds).toContain('layoutText');
    expect(kinds).toContain('blockText');
    expect(kinds).toContain('mcqOption');
    expect(kinds).toContain('mcqStatement');
    expect(kinds).toContain('partAnswer');
  });

  it('leaves derived text non-editable, since it has nowhere to be written', () => {
    const { nodes } = textNodes({ language: 'bilingual', version: 'teacher' });
    // Marks totals and the "Answer: C" line are computed (§3.5, §4).
    for (const node of nodes.filter((n) => n.style === 'Marks' || n.style === 'Answer')) {
      expect(node.edit, `${plain(node.text.en)} must not be editable`).toBeUndefined();
    }
  });

  it('resolves a rendered target back to the question that owns it', () => {
    const { worksheet, nodes } = textNodes({ language: 'bilingual', version: 'teacher' });
    const question = worksheet.questions[5];
    const stemBlockId = question.blocks[0].id;

    const node = nodes.find(
      (n) => n.edit?.kind === 'blockText' && n.edit.blockId === stemBlockId,
    );
    expect(node).toBeTruthy();
    expect(targetQuestionId(worksheet, node!.edit as EditTarget)).toBe(question.id);
  });
});

/**
 * Selecting a component on the page selects the item that contains it, and the sidebar
 * finds the matching control by a shared key (§ Preview `selectOwnerOf`).
 *
 * Both halves are the same contract seen from two ends: the owner lookups say *which
 * item* the sidebar should panel, and the key says *which control within it* to bring
 * into view. A key that is not stable under reordering, or an owner a stimulus's blocks
 * cannot resolve, breaks the sidebar quietly — it shows the wrong question's fields
 * beside a component the teacher just clicked.
 */
describe('selecting a component selects its container', () => {
  it('resolves an MCQ option to the question that owns it', () => {
    // A target that already names its question is answered from the target itself —
    // the point of the assertion is that the sidebar gets an id back at all, since a
    // component the lookup declines leaves the panel showing the previous question.
    const mcq = getQuestionType('mcq')!.create() as McqQuestion;
    const worksheet: Worksheet = { ...createWorksheet(), questions: [mcq] };

    expect(
      targetQuestionId(worksheet, {
        kind: 'mcqOption',
        questionId: mcq.id,
        optionId: mcq.options[2].id,
      }),
    ).toBe(mcq.id);
  });

  it('resolves a block nested in an option to the question that owns it', () => {
    // A figure inside an option is reached by block id alone (the page selects the
    // picture, not the option), so the walk has to descend into `options`.
    const mcq = getQuestionType('mcq')!.create() as McqQuestion;
    const figure = createParagraphBlock(emptyBiText());
    const withFigure: McqQuestion = {
      ...mcq,
      options: mcq.options.map((option, index) =>
        index === 1 ? { ...option, blocks: [figure] } : option,
      ),
    };
    const worksheet: Worksheet = { ...createWorksheet(), questions: [withFigure] };

    expect(targetQuestionId(worksheet, { kind: 'blockText', blockId: figure.id })).toBe(
      mcq.id,
    );
  });

  it('resolves a block inside a layout element to that element, not to a question', () => {
    const block = createParagraphBlock(emptyBiText());
    const worksheet: Worksheet = {
      ...createWorksheet(),
      layout: [
        {
          id: 'stim-1',
          kind: 'stimulus',
          blocks: [block],
        } as unknown as Worksheet['layout'][number],
      ],
    };

    const target: EditTarget = { kind: 'blockText', blockId: block.id };
    // No question owns it, so the question lookup must decline rather than guess.
    expect(targetQuestionId(worksheet, target)).toBeUndefined();
    expect(targetLayoutElementId(worksheet, target)).toBe('stim-1');
  });

  it('resolves a label-list cell to its element, so the Edit panel opens on it', () => {
    const target: EditTarget = { kind: 'labelListCell', elementId: 'list-1', rowId: 'r', column: 'value' };
    expect(targetQuestionId(createWorksheet(), target)).toBeUndefined();
    expect(targetLayoutElementId(createWorksheet(), target)).toBe('list-1');
  });

  it('resolves a source line to the item holding the source', () => {
    const source = createSourceBlock();
    const question = { ...createStructuredQuestion(), blocks: [source] };
    const worksheet: Worksheet = { ...createWorksheet(), questions: [question] };
    for (const kind of ['sourceLabel', 'sourceFootnote'] as const) {
      expect(targetQuestionId(worksheet, { kind, blockId: source.id })).toBe(question.id);
    }
  });

  it('keys a control by id, so reordering cannot point it at a sibling', () => {
    const a: EditTarget = { kind: 'mcqOption', questionId: 'q1', optionId: 'opt-a' };
    const b: EditTarget = { kind: 'mcqOption', questionId: 'q1', optionId: 'opt-b' };

    expect(editTargetKey(a)).not.toBe(editTargetKey(b));
    // The same option keeps its key wherever it sits in the list.
    expect(editTargetKey(a)).toBe(editTargetKey({ ...a }));
  });

  it('gives a picture and its text the same block address', () => {
    // The page reaches a picture through `resize`, never through a text target — but
    // the panel control for that block is one control, so both must find it.
    expect(editTargetKey({ kind: 'blockText', blockId: 'b1' })).toBe('blockText:b1');
  });

  it('distinguishes the two authored halves of a band field', () => {
    expect(editTargetKey({ kind: 'bandField', fieldId: 'f1', side: 'suffix' })).not.toBe(
      editTargetKey({ kind: 'bandField', fieldId: 'f1' }),
    );
    // An omitted side means `prefix` — the same rule the renderer reads.
    expect(editTargetKey({ kind: 'bandField', fieldId: 'f1' })).toBe(
      editTargetKey({ kind: 'bandField', fieldId: 'f1', side: 'prefix' }),
    );
  });
});

/**
 * Resizing a picture by dragging it on the page (§ResizableBlock).
 *
 * The contract: width is the only input, height follows the block's own aspect ratio,
 * and the model can never be driven to a size that would export as a damaged drawing.
 * These are the rules both resize surfaces — the sidebar number field and the page
 * handle — have to agree on, which is why they live here rather than in the component.
 */
describe('resizing an image or diagram block', () => {
  const imageBlockId = (worksheet: Worksheet) => {
    for (const question of worksheet.questions) {
      const image = question.blocks.find((block) => block.kind === 'image');
      if (image) return image.id;
    }
    throw new Error('fixture has no image block');
  };

  const findImage = (worksheet: Worksheet, blockId: string) => {
    for (const question of worksheet.questions) {
      const match = question.blocks.find((block) => block.id === blockId);
      if (match && match.kind === 'image') return match;
    }
    throw new Error('block not found');
  };

  it('keeps the aspect ratio locked, height following from width', () => {
    const worksheet = buildAcceptanceWorksheet();
    const blockId = imageBlockId(worksheet);
    // The fixture image is 200x150, so the ratio is 0.75.
    const next = applyResizeBlock(worksheet, blockId, 400);
    const image = findImage(next, blockId);

    expect(image.widthPx).toBe(400);
    expect(image.heightPx).toBe(300);
  });

  it('clamps to the minimum width, so a flick of the pointer cannot collapse it', () => {
    const worksheet = buildAcceptanceWorksheet();
    const blockId = imageBlockId(worksheet);

    for (const attempt of [0, -500, 1]) {
      const image = findImage(applyResizeBlock(worksheet, blockId, attempt), blockId);
      expect(image.widthPx).toBe(MIN_BLOCK_WIDTH_PX);
      // A zero height would export as a `w:drawing` Word reports as damaged.
      expect(image.heightPx).toBeGreaterThan(0);
    }
  });

  it('rounds to whole pixels, since a drag produces fractions', () => {
    const worksheet = buildAcceptanceWorksheet();
    const blockId = imageBlockId(worksheet);
    const image = findImage(applyResizeBlock(worksheet, blockId, 301.7), blockId);

    expect(Number.isInteger(image.widthPx)).toBe(true);
    expect(Number.isInteger(image.heightPx)).toBe(true);
  });

  it('takes the ratio from the intrinsic size, so repeated resizes do not drift', () => {
    const worksheet = buildAcceptanceWorksheet();
    const blockId = imageBlockId(worksheet);

    // Down to the floor and back out again. Deriving the ratio from the *current*
    // rounded size each time would compound the rounding error; the natural size does
    // not change, so the shape returns exactly.
    let next = worksheet;
    for (const width of [137, 41, 640, 200]) next = applyResizeBlock(next, blockId, width);

    const image = findImage(next, blockId);
    expect(image.widthPx).toBe(200);
    expect(image.heightPx).toBe(150);
  });

  it('leaves a block with no size alone rather than throwing', () => {
    const worksheet = buildAcceptanceWorksheet();
    const paragraph = worksheet.questions[0].blocks[0];

    expect(applyResizeBlock(worksheet, paragraph.id, 400)).toEqual(worksheet);
    // A drag against a block deleted mid-gesture is dropped, not an error.
    expect(applyResizeBlock(worksheet, 'gone', 400)).toEqual(worksheet);
  });

  it('reports the current size so a drag can start from it', () => {
    const worksheet = buildAcceptanceWorksheet();
    const blockId = imageBlockId(worksheet);

    expect(blockSize(worksheet, blockId)).toEqual({
      widthPx: 200,
      heightPx: 150,
      ratio: 0.75,
    });
    expect(blockSize(worksheet, 'gone')).toBeUndefined();
  });

  it('gives every image and diagram in the IR a blockId to address it by', () => {
    const worksheet = buildAcceptanceWorksheet();
    // The fixture carries an image but no diagram; both kinds have to be addressable,
    // so the diagram is added here rather than leaving the assertion vacuous for it.
    worksheet.questions[0].blocks.push(createDiagramBlock('ad-as'));

    const rendered = renderWorksheet(worksheet, { language: 'bilingual', version: 'teacher' });
    const pictures = rendered.questions
      .flatMap((question) => question.nodes)
      .filter((node) => node.kind === 'image' || node.kind === 'diagram');

    expect(pictures.map((picture) => picture.kind)).toEqual(
      expect.arrayContaining(['image', 'diagram']),
    );
    for (const picture of pictures) {
      // Without this the preview could only reach a picture through its caption.
      expect(blockSize(worksheet, picture.blockId)).toBeTruthy();
    }
  });

  it('resizes a diagram by width too, since geometry is stored in unit space', () => {
    const worksheet = buildAcceptanceWorksheet();
    const diagram = createDiagramBlock('ad-as');
    worksheet.questions[0].blocks.push(diagram);

    const next = applyResizeBlock(worksheet, diagram.id, 600);
    const resized = next.questions[0].blocks.find((b) => b.id === diagram.id);

    expect(resized?.kind).toBe('diagram');
    if (resized?.kind !== 'diagram') throw new Error('unreachable');
    expect(resized.widthPx).toBe(600);
    // The height is *measured* at the new width, not scaled from the old proportion: a
    // diagram's box is the plot plus exactly the text drawn around it, so carrying the
    // old ratio forward would grow a blank strip on anything taller than a bare 4:3.
    expect(resized.heightPx).toBe(diagramSize(diagram.diagram, 600, 'bilingual').heightPx);
    // The geometry itself is untouched — only the box it renders into changed (§7.5).
    expect(resized.diagram).toEqual(diagram.diagram);
  });
});

/**
 * A stimulus's blocks live on a layout element, not a question — and every block
 * route (write, read, resize, delete) must reach them anyway. The read walks and the
 * write walks are separate code, so each direction is pinned: a block that is
 * findable but unwritable is a field a teacher can click and silently lose.
 */
describe('blocks inside a shared stimulus edit like blocks in a stem', () => {
  const buildStimulus = () => {
    const worksheet = buildAcceptanceWorksheet();
    const paragraph = createParagraphBlock(bi('Market shares in 2017', '2017年市場佔有率'));
    const table = createTableBlock(2, 2);
    const diagram = createDiagramBlock('ad-as');
    const element = {
      kind: 'stimulus' as const,
      id: 'stim-1',
      blocks: [paragraph, table, diagram] as ContentBlock[],
    };
    worksheet.layout = [...worksheet.layout, element];
    worksheet.flow = [...worksheet.flow, { type: 'layout', id: element.id }];
    return { worksheet, paragraph, table, diagram, element };
  };

  it('writes a paragraph through blockText, preserving the other language', () => {
    const { worksheet, paragraph } = buildStimulus();
    const target: EditTarget = { kind: 'blockText', blockId: paragraph.id };
    const next = applyEditTarget(worksheet, target, {
      en: [{ text: 'EDITED' }],
      zh: paragraph.text.zh,
    });
    expect(plain(textOfTarget(next, target)!.en)).toBe('EDITED');
    expect(plain(textOfTarget(next, target)!.zh)).toBe('2017年市場佔有率');
  });

  it('finds a stimulus table for the page grid and writes its cells', () => {
    const { worksheet, table } = buildStimulus();
    expect(findTableBlock(worksheet, table.id)?.id).toBe(table.id);

    const cellId = table.rows[0].cells[0].id;
    const target: EditTarget = { kind: 'tableCell', blockId: table.id, cellId };
    const next = applyEditTarget(worksheet, target, bi('Ele.me', '餓了麼'));
    expect(plain(textOfTarget(next, target)!.en)).toBe('Ele.me');
  });

  it('resizes a stimulus diagram by re-measuring, as a stem diagram does', () => {
    const { worksheet, diagram } = buildStimulus();
    expect(blockSize(worksheet, diagram.id)).toBeTruthy();

    const next = applyResizeBlock(worksheet, diagram.id, 500);
    expect(blockSize(next, diagram.id)?.widthPx).toBe(500);
  });

  it('deletes one block from the stimulus without touching the element', () => {
    const { worksheet, paragraph, element } = buildStimulus();
    const next = applyDeleteTarget(worksheet, { kind: 'blockText', blockId: paragraph.id });
    const survivor = next.layout.find((entry) => entry.id === element.id);
    expect(survivor && 'blocks' in survivor ? survivor.blocks.length : 0).toBe(2);
  });

  it('formats a stimulus paragraph, whole-element and per-run alike', () => {
    const { worksheet, paragraph } = buildStimulus();
    const target: EditTarget = { kind: 'blockText', blockId: paragraph.id };

    const bold = applyFormatTarget(worksheet, target, { bold: true });
    expect(formatOfTarget(bold, target)?.bold).toBe(true);

    const run = applyRunFormatTarget(worksheet, target, 'en', 0, 6, { underline: true });
    expect(textOfTarget(run, target)!.en[0]).toMatchObject({ text: 'Market', underline: true });
  });
});

/**
 * An untouched question must come back as the very same object: the render cache and the
 * page's memo recognise "unchanged" by identity (SYSTEM_ARCHITECTURE § The per-keystroke
 * render path), so copying the others redrew the whole paper on every key.
 */
describe('a block edit replaces only the question or layout element that holds the block', () => {
  const build = () => {
    const worksheet = buildAcceptanceWorksheet();
    const [stem, cellTable, figureTable, sourceText, partText, subText, answerTable, optionText, stimulusText] = [
      createParagraphBlock(bi('Stem', '題幹')),
      createTableBlock(2, 2),
      createTableBlock(2, 2),
      createParagraphBlock(bi('Source', '資料')),
      createParagraphBlock(bi('Part', '分題')),
      createParagraphBlock(bi('Sub-part', '小題')),
      createTableBlock(2, 2),
      createParagraphBlock(bi('Option', '選項')),
      createParagraphBlock(bi('Stimulus', '資料')),
    ];
    const row = createFigureRowBlock(createDiagramBlock('pie', 300), figureTable);
    const source = { ...createSourceBlock(), blocks: [sourceText] };
    const structured = createStructuredQuestion();
    const [{ subParts: _none, ...part }] = structured.parts;
    void _none;
    structured.parts = [
      { ...part, blocks: [partText], answerBlocks: [answerTable], subParts: [{ ...part, id: 'sub-1', blocks: [subText] }] },
    ];
    const mcq = worksheet.questions.find((question): question is McqQuestion => question.type === 'mcq')!;
    mcq.options[0] = { ...mcq.options[0], blocks: [optionText] };
    worksheet.questions[0].blocks.push(stem, cellTable, row, source);
    worksheet.questions.push(structured);
    worksheet.layout = [
      ...worksheet.layout,
      { kind: 'stimulus', id: 'stim-1', blocks: [stimulusText] },
      { kind: 'stimulus', id: 'stim-2', blocks: [createParagraphBlock(bi('Other', '其他'))] },
    ];
    return {
      worksheet,
      first: worksheet.questions[0].id,
      mcq: mcq.id,
      structured: structured.id,
      blocks: { stem, cellTable, figure: row.figure, figureTable, sourceText, source, partText, subText, answerTable, optionText, stimulusText },
    };
  };
  type Built = ReturnType<typeof build>;
  const text = (blockId: string): EditTarget => ({ kind: 'blockText', blockId });
  const cell = (table: TableBlock): EditTarget => ({ kind: 'tableCell', blockId: table.id, cellId: table.rows[0].cells[0].id });

  it.each<[string, (built: Built) => string, (built: Built) => Worksheet]>([
    ['typing in a stem', (b) => b.first, (b) => applyEditTarget(b.worksheet, text(b.blocks.stem.id), EDIT)],
    ['typing in a table cell', (b) => b.first, (b) => applyEditTarget(b.worksheet, cell(b.blocks.cellTable), EDIT)],
    ['typing in a figure row table', (b) => b.first, (b) => applyEditTarget(b.worksheet, cell(b.blocks.figureTable), EDIT)],
    ['typing inside a source', (b) => b.first, (b) => applyEditTarget(b.worksheet, text(b.blocks.sourceText.id), EDIT)],
    ['typing a source label', (b) => b.first, (b) => applyEditTarget(b.worksheet, { kind: 'sourceLabel', blockId: b.blocks.source.id }, EDIT)],
    ['typing in a part', (b) => b.structured, (b) => applyEditTarget(b.worksheet, text(b.blocks.partText.id), EDIT)],
    ['typing in a sub-part', (b) => b.structured, (b) => applyEditTarget(b.worksheet, text(b.blocks.subText.id), EDIT)],
    ['typing in an answer table', (b) => b.structured, (b) => applyEditTarget(b.worksheet, cell(b.blocks.answerTable), EDIT)],
    ['typing in an option block', (b) => b.mcq, (b) => applyEditTarget(b.worksheet, text(b.blocks.optionText.id), EDIT)],
    ['typing in a stimulus', () => 'stim-1', (b) => applyEditTarget(b.worksheet, text(b.blocks.stimulusText.id), EDIT)],
    ['making a stem bold', (b) => b.first, (b) => applyFormatTarget(b.worksheet, text(b.blocks.stem.id), { bold: true })],
    ['resizing a figure', (b) => b.first, (b) => applyResizeBlock(b.worksheet, b.blocks.figure.id, 240)],
    ['clearing cells', (b) => b.first, (b) => applyClearCells(b.worksheet, b.blocks.cellTable.id, [b.blocks.cellTable.rows[0].cells[0].id])],
  ])('%s', (_name, owner, edit) => {
    const built = build();
    const before = [...built.worksheet.questions, ...built.worksheet.layout];
    const next = edit(built);
    const after = [...next.questions, ...next.layout];
    expect(after.map((item) => item.id)).toEqual(before.map((item) => item.id));
    expect(after.filter((item, index) => item !== before[index]).map((item) => item.id)).toEqual([owner(built)]);
  });

  it('a block that is no longer there changes nothing', () => {
    const { worksheet } = build();
    const next = applyEditTarget(worksheet, text('gone'), EDIT);
    expect(next.questions.every((question, index) => question === worksheet.questions[index])).toBe(true);
    expect(next.layout.every((element, index) => element === worksheet.layout[index])).toBe(true);
  });
});

/**
 * A figure row's children are whole blocks one level down (§ `FigureRowBlock`), and
 * every block route must reach them: findable, writable, resizable — and deleting a
 * child unwraps the row to the survivor rather than taking the other child with it.
 */
describe('blocks inside a figure row edit like standalone blocks', () => {
  const buildRow = () => {
    const worksheet = buildAcceptanceWorksheet();
    const table = createTableBlock(2, 2);
    const row = createFigureRowBlock(createDiagramBlock('pie', 300), table);
    worksheet.questions[0].blocks.push(row);
    return { worksheet, row, table, figure: row.figure };
  };

  it('finds and writes the nested table\'s cells', () => {
    const { worksheet, table } = buildRow();
    expect(findTableBlock(worksheet, table.id)?.id).toBe(table.id);

    const cellId = table.rows[0].cells[0].id;
    const target: EditTarget = { kind: 'tableCell', blockId: table.id, cellId };
    const next = applyEditTarget(worksheet, target, bi('Ele.me', '餓了麼'));
    expect(plain(textOfTarget(next, target)!.en)).toBe('Ele.me');
  });

  it('resizes the nested figure by re-measuring, and finds its diagram', () => {
    const { worksheet, figure } = buildRow();
    expect(blockSize(worksheet, figure.id)).toBeTruthy();
    const next = applyResizeBlock(worksheet, figure.id, 240);
    expect(blockSize(next, figure.id)?.widthPx).toBe(240);
  });

  it('unwraps to the survivor when either child is deleted', () => {
    const { worksheet, row, table, figure } = buildRow();

    const noTable = applyDeleteTarget(worksheet, { kind: 'blockText', blockId: table.id });
    const survivors = noTable.questions[0].blocks;
    expect(survivors.some((block) => block.id === row.id)).toBe(false);
    expect(survivors.some((block) => block.id === figure.id)).toBe(true);

    const noFigure = applyDeleteTarget(worksheet, { kind: 'blockText', blockId: figure.id });
    const blocks = noFigure.questions[0].blocks;
    expect(blocks.some((block) => block.id === table.id)).toBe(true);
    expect(blocks.some((block) => block.id === row.id)).toBe(false);
  });
});

describe('inserting a block after another (§ the context menu)', () => {
  it('splices into a stem list, after the named block', () => {
    const worksheet = buildAcceptanceWorksheet();
    const question = worksheet.questions[0];
    const afterId = question.blocks[0].id;
    const created = createParagraphBlock(bi('NEW', '新'));

    const next = insertBlockAfter(worksheet, afterId, created);
    const blocks = next.questions[0].blocks;
    expect(blocks[1].id).toBe(created.id);
    expect(blocks.length).toBe(question.blocks.length + 1);
  });

  it('preserves the identity of untouched questions (the render cache key)', () => {
    const worksheet = buildAcceptanceWorksheet();
    const afterId = worksheet.questions[0].blocks[0].id;
    const next = insertBlockAfter(worksheet, afterId, createParagraphBlock(emptyBiText()));
    expect(next.questions[0]).not.toBe(worksheet.questions[0]);
    for (let i = 1; i < worksheet.questions.length; i++) {
      expect(next.questions[i]).toBe(worksheet.questions[i]);
    }
  });

  it('reaches a structured part and a sub-part body', () => {
    const worksheet = buildAcceptanceWorksheet();
    const structured = worksheet.questions.find(
      (question): question is StructuredQuestion => question.type === 'structured',
    )!;
    const part = structured.parts[0];
    const created = createParagraphBlock(bi('AFTER PART', '部後'));
    const next = insertBlockAfter(worksheet, part.blocks[0].id, created);
    const nextPart = (
      next.questions.find((q) => q.id === structured.id) as StructuredQuestion
    ).parts[0];
    expect(nextPart.blocks[1].id).toBe(created.id);
  });

  it('inserts into a source body, and treats a figure-row child as the row', () => {
    const worksheet = buildAcceptanceWorksheet();
    const question = worksheet.questions[0];
    const source = createSourceBlock('A');
    const row = createFigureRowBlock(createDiagramBlock());
    question.blocks.push(source, row);

    // Into the source's own body.
    const inBody = createParagraphBlock(bi('IN BODY', '體內'));
    const withBody = insertBlockAfter(worksheet, source.blocks[0].id, inBody);
    const nextSource = withBody.questions[0].blocks.find(
      (block) => block.id === source.id,
    );
    expect(nextSource?.kind === 'source' && nextSource.blocks[1].id).toBe(inBody.id);

    // "After the figure" means after the whole row — the pair is fixed.
    const afterRow = createParagraphBlock(bi('AFTER ROW', '行後'));
    const withRow = insertBlockAfter(worksheet, row.figure.id, afterRow);
    const list = withRow.questions[0].blocks;
    expect(list[list.indexOf(list.find((b) => b.id === row.id)!) + 1].id).toBe(afterRow.id);
  });

  it('an unknown id changes nothing at all', () => {
    const worksheet = buildAcceptanceWorksheet();
    expect(insertBlockAfter(worksheet, 'nope', createParagraphBlock(emptyBiText()))).toBe(
      worksheet,
    );
  });

  it('insideSourceBody and sourceCountAround gate the Source item', () => {
    const worksheet = buildAcceptanceWorksheet();
    const question = worksheet.questions[0];
    const source = createSourceBlock('A');
    question.blocks.push(source);

    expect(insideSourceBody(worksheet, source.blocks[0].id)).toBe(true);
    expect(insideSourceBody(worksheet, question.blocks[0].id)).toBe(false);
    // One source already beside the stem block — the next letter is B.
    expect(sourceCountAround(worksheet, question.blocks[0].id)).toBe(1);
    // A part kept with Source D alone (k-1078): the next letter is E.
    question.blocks.splice(question.blocks.indexOf(source), 1, createSourceBlock('D'));
    expect(sourceCountAround(worksheet, question.blocks[0].id)).toBe(4);
  });
});
