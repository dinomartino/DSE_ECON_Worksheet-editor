import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import '@/registry';
import v4AnswerCorpus from '@/test/corpus/v4-answer-blocks.json';
import { answerKeyView } from '@/render/answerKey';
import type { EditTarget, RenderNode, TextNode } from '@/render/ir';
import { editTargetKey } from '@/model/edits';
import { renderWorksheet } from '@/render/worksheet';
import { createParagraphBlock, createPart } from '@/model/factories';
import { migrate } from '@/model/migrations';
import { bi } from '@/model/text';
import type { LanguageMode, OutputMode, StructuredQuestion, Worksheet } from '@/model/types';
import { NodeView, type EditContext } from './Preview';

/**
 * u-mezw (k-0638 follow-up), the user: "what is the use of the 'add englis' space line in the
 * answer, but it disappear in the preview mode, isnt we must have to follow the what you see is
 * what you get rule". An answer or marking point with no words prints nothing, so the Teacher
 * and Marking scheme pages show nothing for it either: no prompt, no line. The prompt and the
 * line come back only while that field is being worked in, as an empty cell's editor does.
 */

const corpus = () => migrate(structuredClone(v4AnswerCorpus)) as Worksheet;

/**
 * The corpus's parted question with one part of every empty kind: no answer at all; a scheme
 * with an empty heading, a point with words, an empty point, and a point in Chinese only.
 */
function withEmptyAnswers(): Worksheet {
  const worksheet = corpus();
  const question = worksheet.questions.find((q) => q.id === 'ab014') as StructuredQuestion;
  question.parts = [
    ...question.parts,
    { ...createPart(), id: 'blank', marks: 2, blocks: [{ ...createParagraphBlock(), id: 'bq', text: bi('Explain.', '解釋。') }] },
    {
      ...createPart(),
      id: 'schemed',
      blocks: [{ ...createParagraphBlock(), id: 'sq', text: bi('Explain why.', '解釋原因。') }],
      marks: 3,
      answer: bi('Demand rises.', '需求上升。'),
      scheme: {
        routes: [
          {
            id: 'r',
            groups: [
              {
                id: 'g',
                heading: bi('', ''),
                points: [
                  { id: 'p1', text: bi('Price rises.', '價格上升。'), marks: 1 },
                  { id: 'p2', text: bi('', ''), marks: 1 },
                  { id: 'p3', text: bi('', '數量上升。'), marks: 1 },
                ],
              },
            ],
          },
        ],
      },
    },
  ];
  return worksheet;
}

const TEACHER: OutputMode = { language: 'en', version: 'teacher' };

const flat = (nodes: RenderNode[]): RenderNode[] =>
  nodes.flatMap((node): RenderNode[] => (node.kind === 'figureRow' ? [node, node.figure, node.table] : [node]));
const pageNodes = (worksheet: Worksheet, mode: OutputMode) =>
  flat(renderWorksheet(worksheet, mode).items.flatMap((item) => (item.type === 'question' ? item.question.nodes : item.layout.nodes)));

/** A page being typed on, with `selected` (one side, or both) the field being worked in. */
const editing = (selected?: EditTarget, revealedTarget?: string): EditContext =>
  ({
    onEdit: () => {},
    onEditKeepingSelection: () => {},
    onSelectElement: () => {},
    onClearSelection: () => {},
    isSelected: (target: EditTarget) => selected !== undefined && editTargetKey(target) === editTargetKey(selected),
    revealedTarget,
  }) as unknown as EditContext;

const html = (nodes: RenderNode[], language: LanguageMode, ctx?: EditContext) =>
  nodes.map((node) => renderToStaticMarkup(<NodeView node={node} language={language} ctx={ctx} />));

/** What a reader sees of one rendered node: its words, prompts included; fillers are not seen. */
const seen = (markup: string) =>
  markup
    .replace(/<[^>]*>/g, '')
    .replace(/​/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim();

const PROMPTS = /Add English|Add 中文|Click to add|加入英文|加入中文/;

const pointTarget = (pointId: string): EditTarget => ({ kind: 'schemePoint', questionId: 'ab014', partId: 'schemed', pointId });

describe('answer editing shows what prints (u-mezw)', () => {
  for (const language of ['en', 'zh', 'bilingual'] as const) {
    it(`the Teacher page draws the same lines, with the same words, as the print preview (${language})`, () => {
      const worksheet = withEmptyAnswers();
      const mode = { ...TEACHER, language };
      const page = html(pageNodes(worksheet, { ...mode, editing: true }), language, editing());
      const print = html(pageNodes(worksheet, mode), language);
      // A line the page draws and the print does not is height the print does not have:
      // same count of drawn nodes, and each the same words, means the same lines.
      const drawn = (markups: string[]) => markups.filter((markup) => markup !== '');
      expect(drawn(page)).toHaveLength(drawn(print).length);
      expect(drawn(page).map(seen)).toEqual(drawn(print).map(seen));
      expect(page.join('')).not.toMatch(PROMPTS);
    });
  }

  it('the Marking scheme page does too', () => {
    const worksheet = withEmptyAnswers();
    for (const preset of ['classic', 'hkeaa'] as const) {
      const keyed = { ...worksheet, answerKeyLayout: { preset } };
      const page = html(answerKeyView(keyed, 'en', { editing: true }).nodes, 'en', editing());
      const print = html(answerKeyView(keyed, 'en').nodes, 'en');
      expect(page.filter(Boolean).map(seen)).toEqual(print.filter(Boolean).map(seen));
      expect(page.join('')).not.toMatch(PROMPTS);
    }
  });

  it('an empty point’s line and prompt come back while it is worked in, and only it', () => {
    const nodes = pageNodes(withEmptyAnswers(), { ...TEACHER, editing: true });
    const line = (target: EditTarget) =>
      nodes.find((node): node is TextNode => node.kind === 'text' && JSON.stringify(node.edit) === JSON.stringify(target))!;
    const empty = pointTarget('p2');
    expect(line(empty).editOnly).toBe(true);
    const render = (ctx: EditContext) => renderToStaticMarkup(<NodeView node={line(empty)} language="en" ctx={ctx} />);
    expect(render(editing())).toBe('');
    // Selected (Enter just made it, or a click), or asked for by its panel row.
    expect(render(editing(empty))).toMatch(PROMPTS);
    expect(render(editing(undefined, editTargetKey(empty)))).toMatch(PROMPTS);
    // Another point being worked in does not draw this one.
    expect(render(editing(pointTarget('p1')))).toBe('');
    // The empty answer, the same.
    const answer: EditTarget = { kind: 'partAnswer', questionId: 'ab014', partId: 'blank' };
    expect(renderToStaticMarkup(<NodeView node={line(answer)} language="en" ctx={editing()} />)).toBe('');
    expect(renderToStaticMarkup(<NodeView node={line(answer)} language="en" ctx={editing(answer)} />)).toMatch(PROMPTS);
  });

  it('a Chinese-only point shows its "Add English" only while it is worked in (bilingual)', () => {
    const nodes = pageNodes(withEmptyAnswers(), { ...TEACHER, language: 'bilingual', editing: true });
    const target = pointTarget('p3');
    const node = nodes.find((n): n is TextNode => n.kind === 'text' && JSON.stringify(n.edit) === JSON.stringify(target))!;
    const idle = renderToStaticMarkup(<NodeView node={node} language="bilingual" ctx={editing()} />);
    expect(idle).toContain('數量上升。');
    expect(idle).not.toMatch(PROMPTS);
    const worked = renderToStaticMarkup(<NodeView node={node} language="bilingual" ctx={editing(target)} />);
    expect(worked).toContain('Add English');
  });

  it('a point with no words in the shown language keeps its blank printed line, with no prompt', () => {
    // English copy, a Chinese-only point: Word prints the point's paragraph, empty.
    const nodes = pageNodes(withEmptyAnswers(), { ...TEACHER, editing: true });
    const node = nodes.find((n): n is TextNode => n.kind === 'text' && JSON.stringify(n.edit) === JSON.stringify(pointTarget('p3')))!;
    expect(node.editOnly).toBeUndefined();
    const idle = renderToStaticMarkup(<NodeView node={node} language="en" ctx={editing()} />);
    expect(idle).toContain('<p');
    expect(idle).toContain('​');
    expect(idle).not.toMatch(PROMPTS);
  });

  it('the question’s own empty fields keep their prompts', () => {
    const node: RenderNode = { kind: 'text', style: 'Question Stem', text: bi('', ''), edit: { kind: 'blockText', blockId: 'b' } };
    expect(renderToStaticMarkup(<NodeView node={node} language="en" ctx={editing()} />)).toContain('Click to add English');
  });
});
