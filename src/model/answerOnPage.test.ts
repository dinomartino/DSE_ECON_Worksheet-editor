import { describe, expect, it } from 'vitest';
import '@/registry';
import v1Corpus from '@/test/corpus/v1-published.json';
import v4AnswerCorpus from '@/test/corpus/v4-answer-blocks.json';
import { buildAnswerKeyDocxParts, buildDocxParts } from '@/export/docx';
import { worksheetClipboardHtml } from '@/export/clipboard';
import { answerKeyView, renderAnswerKey } from '@/render/answerKey';
import { renderWorksheet } from '@/render/worksheet';
import { renderMarkScheme } from '@/render/markScheme';
import type { DiagramNode, EditTarget, RenderNode, TableNode } from '@/render/ir';
import { diagramImages } from '@/components/start/thumbnail';
import { withAnswerColour } from './answerColour';
import { applyFormatTarget, documentBlockIds, formatOfTarget, formatsThroughRuns, isFormattable, textOfTarget } from './edits';
import { createDiagramBlock, createParagraphBlock, createPart, createTableBlock } from './factories';
import { createSchemeFromPattern, reshapeScheme, SCHEME_HEADINGS } from './markSchemePatterns';
import type { MarkScheme } from './markSchemeTypes';
import { migrate } from './migrations';
import { bi, plain } from './text';
import type { OutputMode, QuestionPart, StructuredQuestion, Worksheet } from './types';

/**
 * k-0638 (u-ip6g, u-gf9r, u-3c2y): an answer is edited exactly as the question's content —
 * on the page, with the page's own bars — and everything in it prints in the answer colour.
 */

const TEACHER: OutputMode = { language: 'en', version: 'teacher' };
const EDITING: OutputMode = { ...TEACHER, editing: true };

const corpus = () => migrate(structuredClone(v4AnswerCorpus));
/** The corpus's parted question and its first part, which holds an answer table (`ab019`). */
const partedOf = (worksheet: Worksheet) => worksheet.questions.find((q) => q.id === 'ab014') as StructuredQuestion;
const partTarget: EditTarget = { kind: 'partAnswer', questionId: 'ab014', partId: 'ab016' };

const flat = (nodes: RenderNode[]): RenderNode[] =>
  nodes.flatMap((node): RenderNode[] => (node.kind === 'figureRow' ? [node, node.figure, node.table] : [node]));
const pageNodes = (worksheet: Worksheet, mode: OutputMode) =>
  flat(renderWorksheet(worksheet, mode).items.flatMap((item) => (item.type === 'question' ? item.question.nodes : item.layout.nodes)));
const tableOf = (nodes: RenderNode[], blockId: string) =>
  nodes.find((node): node is TableNode => node.kind === 'table' && node.blockId === blockId);

describe('answer and marking-scheme text takes the page’s format bar', () => {
  it('is formattable, through its characters, like a paragraph’s words', () => {
    for (const target of [
      partTarget,
      { kind: 'questionAnswer', questionId: 'q' },
      { kind: 'subPartAnswer', questionId: 'q', partId: 'p', subPartId: 's' },
      { kind: 'schemePoint', questionId: 'q', partId: 'p', pointId: 'x' },
      { kind: 'schemeLevel', questionId: 'q', partId: 'p', levelId: 'x' },
    ] as EditTarget[]) {
      expect(isFormattable(target)).toBe(true);
      expect(formatsThroughRuns(target)).toBe(true);
    }
    expect(formatsThroughRuns({ kind: 'blockText', blockId: 'b' })).toBe(false);
  });

  it('no words selected: bold, size and colour go on every character of both languages', () => {
    const worksheet = corpus();
    const bold = applyFormatTarget(worksheet, partTarget, { bold: true, fontSize: 14, color: 'C00000' });
    const text = textOfTarget(bold, partTarget)!;
    for (const runs of [text.en, text.zh]) {
      expect(runs.length).toBeGreaterThan(0);
      for (const run of runs) expect(run).toMatchObject({ bold: true, fontSize: 14, color: 'C00000' });
    }
    expect(plain(text.en)).toBe(plain(textOfTarget(worksheet, partTarget)!.en));
    expect(formatOfTarget(bold, partTarget)).toEqual({ fontSize: 14, color: 'C00000', bold: true });
    // Alignment is a paragraph's: nothing to store it on, so nothing changes.
    expect(applyFormatTarget(worksheet, partTarget, { align: 'center' })).toBe(worksheet);
    // Reset clears what the runs carry.
    const reset = applyFormatTarget(bold, partTarget, { bold: undefined, fontSize: undefined, color: undefined });
    expect(formatOfTarget(reset, partTarget)).toBeUndefined();
  });
});

describe('an answer is typed on the page', () => {
  it('an empty answer has a line to type in on the editing page, and only there', () => {
    const worksheet = corpus();
    const question = partedOf(worksheet);
    question.parts = [...question.parts, { ...createPart(), id: 'blank' }];
    const empty = { kind: 'partAnswer', questionId: 'ab014', partId: 'blank' };
    const line = (nodes: RenderNode[]) =>
      nodes.find((node) => node.kind === 'text' && JSON.stringify(node.edit) === JSON.stringify(empty));
    expect(line(pageNodes(worksheet, EDITING))).toMatchObject({ editOnly: true, style: 'Marking Scheme', teacherOnly: true });
    expect(line(pageNodes(worksheet, TEACHER))).toBeUndefined();
    expect(line(pageNodes(worksheet, { ...EDITING, version: 'student' }))).toBeUndefined();
    // A part with sub-parts answers through them: its optional own answer gets no empty line.
    const group = { kind: 'partAnswer', questionId: 'ab014', partId: 'ab039' };
    expect(pageNodes(worksheet, EDITING).some((node) => node.kind === 'text' && JSON.stringify(node.edit) === JSON.stringify(group))).toBe(false);
    for (const preset of ['classic', 'hkeaa'] as const) {
      const keyed = { ...worksheet, answerKeyLayout: { preset } };
      expect(line(answerKeyView(keyed, 'en', { editing: true }).nodes)).toMatchObject({ editOnly: true });
      expect(line(renderAnswerKey(keyed, 'en'))).toBeUndefined();
    }
  });

  it('the page knows every answer and mark-point block as the document’s own (their handles)', () => {
    const worksheet = corpus();
    const ids = documentBlockIds(worksheet);
    for (const id of ['ab018', 'ab019', 'ab026', 'ab030']) expect(ids.has(id)).toBe(true);
    expect(ids.has('not-a-block')).toBe(false);
  });
});

describe('an answer’s table prints in the answer colour, words and rules', () => {
  const green = () => withAnswerColour(corpus(), '2E7D32');

  it('the IR marks answer tables, never the question’s own', () => {
    const worksheet = green();
    const question = partedOf(worksheet);
    question.blocks = [...question.blocks, { ...createTableBlock(2, 2), id: 'qtable' }];
    const nodes = pageNodes(worksheet, TEACHER);
    expect(tableOf(nodes, 'ab019')?.inAnswer).toBe(true);
    expect(tableOf(nodes, 'qtable')?.inAnswer).toBeUndefined();
    for (const preset of ['classic', 'hkeaa'] as const) {
      expect(tableOf(flat(renderAnswerKey({ ...worksheet, answerKeyLayout: { preset } }, 'en')), 'ab019')?.inAnswer).toBe(true);
    }
    // The students' handout prints its answers black, so its tables too.
    expect(tableOf(flat(renderAnswerKey({ ...worksheet, answerKeyLayout: { preset: 'suggested' } }, 'en')), 'ab019')?.inAnswer).toBeUndefined();
  });

  it('a mark point’s table does too', () => {
    const scheme: MarkScheme = {
      routes: [{ id: 'r', groups: [{ id: 'g', points: [{ id: 'p', text: bi('', ''), marks: 1, blocks: [{ ...createTableBlock(2, 2), id: 'pt' }] }] }] }],
    };
    const nodes = renderMarkScheme(scheme, { at: { questionId: 'q', partId: 'x' }, editing: true });
    expect(tableOf(nodes, 'pt')?.inAnswer).toBe(true);
  });

  it('Word: the table’s rules and words in the chosen colour; a cell’s own colour wins', () => {
    const worksheet = green();
    const part = partedOf(worksheet).parts[0] as QuestionPart & { answerBlocks: Array<{ kind: string; rows?: Array<{ cells: Array<{ format?: object }> }> }> };
    const table = part.answerBlocks.find((block) => block.kind === 'table')!;
    table.rows![0].cells[1].format = { color: 'C00000' };
    const xml = buildDocxParts(worksheet, TEACHER).documentXml;
    const tableXml = xml.slice(xml.lastIndexOf('<w:tbl>', xml.indexOf('Before')), xml.indexOf('</w:tbl>', xml.indexOf('Before')));
    expect(tableXml).toContain('w:color="2E7D32"/>');
    expect(tableXml).not.toContain('w:color="000000"');
    expect(tableXml).toContain('<w:color w:val="2E7D32"/>');
    expect(tableXml).toContain('<w:color w:val="C00000"/>');
    const keyXml = buildAnswerKeyDocxParts(worksheet, 'en').documentXml;
    const keyTable = keyXml.slice(keyXml.lastIndexOf('<w:tbl>', keyXml.indexOf('Before')), keyXml.indexOf('</w:tbl>', keyXml.indexOf('Before')));
    expect(keyTable).toContain('w:color="2E7D32"/>');
  });

  it('Copy for Word: the same colour, resolved', () => {
    const html = worksheetClipboardHtml(green(), TEACHER);
    const table = html.slice(html.lastIndexOf('<table', html.indexOf('Before')), html.indexOf('</table>', html.indexOf('Before')));
    expect(table).toContain('border:1px solid #2E7D32;');
    expect(table).toContain('color:#2E7D32;');
    expect(html).not.toContain('ANSWER-COLOUR');
  });

  it('a published paper with no answer tables prints as it did', () => {
    const old = migrate(structuredClone(v1Corpus));
    expect(pageNodes(old, TEACHER).some((node) => node.kind === 'table' && node.inAnswer)).toBe(false);
  });
});

describe('a marking-scheme layout is a starting shape, never a lock (u-gf9r)', () => {
  const typed = (): MarkScheme => {
    const scheme = createSchemeFromPattern('points', 3);
    const points = scheme.routes[0].groups[0].points;
    points[0].text = bi('Supply falls', '供應下降');
    points[1].text = bi('Price rises', '價格上升');
    points[1].alternatives = [bi('P goes up', '價格上漲')];
    points[2].blocks = [createParagraphBlock(bi('figure', '圖'))];
    return { ...scheme, routes: [{ ...scheme.routes[0], groups: [{ ...scheme.routes[0].groups[0], heading: bi('My heading:', '我的標題：') }] }] };
  };
  const words = (scheme: MarkScheme) =>
    scheme.routes.flatMap((route) => route.groups.flatMap((group) => group.points.map((point) => plain(point.text.en))));

  it('switching keeps every point’s words, alternatives and figures, in order, and the teacher’s heading', () => {
    const before = typed();
    const after = reshapeScheme(before, 'explainDiagram', 3);
    expect(words(after).slice(0, 3)).toEqual(['Supply falls', 'Price rises', '']);
    const all = after.routes.flatMap((route) => route.groups.flatMap((group) => group.points));
    expect(all[1].alternatives).toEqual(before.routes[0].groups[0].points[1].alternatives);
    expect(all[2].blocks).toEqual(before.routes[0].groups[0].points[2].blocks);
    expect(all[0].id).toBe(before.routes[0].groups[0].points[0].id);
    expect(after.routes[0].groups[0].heading).toEqual(bi('My heading:', '我的標題：'));
    // The new shape's own heading where the teacher wrote none.
    expect(after.routes[0].groups[1].heading).toEqual(SCHEME_HEADINGS.diagram);
  });

  it('points the new shape has no room for join its last group; back again loses nothing', () => {
    const into = reshapeScheme(typed(), 'paragraph', 3);
    expect(words(into)).toEqual(['Supply falls', 'Price rises', '']);
    expect(into.display).toBe('paragraph');
    const back = reshapeScheme(into, 'points', 3);
    expect(words(back)).toEqual(['Supply falls', 'Price rises', '']);
    expect(back.routes[0].groups[0].points.flatMap((point) => point.blocks ?? [])).toHaveLength(1);
  });

  it('level descriptors and EC rows with words are kept', () => {
    const essay = createSchemeFromPattern('essay', 14);
    essay.ec!.descriptors[0].text = bi('Clear and fluent', '清晰流暢');
    const withLevels: MarkScheme = { ...essay, levels: [{ id: 'l1', min: 1, max: 3, descriptor: bi('Weak', '弱') }] };
    const switched = reshapeScheme(withLevels, 'points', 14);
    expect(switched.ec?.descriptors[0].text).toEqual(bi('Clear and fluent', '清晰流暢'));
    expect(switched.levels?.[0].descriptor).toEqual(bi('Weak', '弱'));
  });
});

/** Every node, a figure row's, a figure grid's and a source's children included. */
const everyNode = (nodes: RenderNode[]): RenderNode[] =>
  nodes.flatMap((node): RenderNode[] => [
    node,
    ...(node.kind === 'figureRow' ? [node.figure, node.table] : []),
    ...(node.kind === 'optionRow' ? node.cells.flatMap(everyNode) : []),
    ...(node.kind === 'source' ? everyNode(node.nodes) : []),
  ]);
const pageItems = (worksheet: Worksheet, mode: OutputMode) =>
  everyNode(renderWorksheet(worksheet, mode).items.flatMap((item) => (item.type === 'question' ? item.question.nodes : item.layout.nodes)));
/** The diagrams among `nodes` marked to print in the answer colour, by block id. */
const inked = (nodes: RenderNode[]) =>
  nodes.filter((node): node is DiagramNode => node.kind === 'diagram' && node.inAnswer === true).map((node) => node.blockId).sort();

describe('an answer’s diagram prints in the answer colour; pictures keep theirs (u-bs1l)', () => {
  /** The corpus's answer diagrams: two in a part's answer, three in a sub-part's figure grid, one old model diagram. */
  const ANSWER_DIAGRAMS = ['ab026', 'ab030', 'ab044', 'ab063'];
  const withQuestionDiagram = () => {
    const worksheet = withAnswerColour(corpus(), '2E7D32');
    const question = partedOf(worksheet);
    question.blocks = [...question.blocks, { ...createDiagramBlock('supply-demand'), id: 'qdiagram' }];
    return worksheet;
  };

  it('the IR marks every diagram in an answer, never the question’s own, never a picture', () => {
    const worksheet = withQuestionDiagram();
    const page = pageItems(worksheet, TEACHER);
    const marked = inked(page);
    for (const id of ANSWER_DIAGRAMS) expect(marked, id).toContain(id);
    // Every one of the grid's diagrams, not just its first.
    expect(marked.length).toBeGreaterThan(ANSWER_DIAGRAMS.length);
    expect(marked).not.toContain('qdiagram');
    expect(page.some((node) => node.kind === 'diagram' && node.blockId === 'qdiagram')).toBe(true);
    // The answer's photo (ab013) is drawn as it is.
    const photo = page.find((node) => node.kind === 'image' && node.blockId === 'ab013');
    expect(photo).toBeDefined();
    expect(photo).not.toHaveProperty('inAnswer');
    // The student copy prints no answer, and its question diagram stays black.
    expect(inked(pageItems(worksheet, { language: 'en', version: 'student' }))).toEqual([]);
  });

  it('every marker key marks the same diagrams; the students’ handout none', () => {
    const worksheet = withQuestionDiagram();
    const page = inked(pageItems(worksheet, TEACHER));
    for (const preset of ['classic', 'hkeaa', 'detailed'] as const) {
      expect(inked(everyNode(renderAnswerKey({ ...worksheet, answerKeyLayout: { preset } }, 'en'))), preset).toEqual(page);
    }
    expect(inked(everyNode(renderAnswerKey({ ...worksheet, answerKeyLayout: { preset: 'suggested' } }, 'en')))).toEqual([]);
  });

  it('a mark point’s diagram does too', () => {
    const scheme: MarkScheme = {
      routes: [{ id: 'r', groups: [{ id: 'g', points: [{ id: 'p', text: bi('', ''), marks: 1, blocks: [{ ...createDiagramBlock('supply-demand'), id: 'pd' }] }] }] }],
    };
    expect(inked(everyNode(renderMarkScheme(scheme, { at: { questionId: 'q', partId: 'x' }, editing: true })))).toEqual(['pd']);
  });

  it('its picture is drawn in the document’s colour, the question’s own diagram in black', () => {
    const images = diagramImages(withQuestionDiagram(), TEACHER);
    const svg = (id: string) => decodeURIComponent(images.get(id) ?? '');
    expect(svg('ab026')).toContain('stroke="#2E7D32"');
    expect(svg('ab026')).not.toContain('stroke="#000"');
    expect(svg('qdiagram')).toContain('stroke="#000"');
    expect(svg('qdiagram')).not.toContain('#2E7D32');
  });
});
