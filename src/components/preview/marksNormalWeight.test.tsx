import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { bi } from '@/model/text';
import type { RenderNode, TextNode } from '@/render/ir';
import { renderAnswerKey } from '@/render/answerKey';
import { buildAcceptanceWorksheet } from '@/test/fixtures';
import { partedQuestion } from '@/library/testKit';
import { NodeView } from './Preview';
import { questionClipboardHtml } from '@/export/clipboard';

/** u-y3qh: a mark total is plain type — "Question 1 … (3 marks)" bold or not, "(3 marks)" is not. */
const labelOf = (html: string) => /<span[^>]*data-marks-trail[^>]*>[\s\S]*<\/span>/.exec(html)?.[0] ?? '';

describe('mark totals print at normal weight', () => {
  for (const language of ['en', 'zh', 'bilingual'] as const) {
    it(`preview: a bold line's marks label is normal weight (${language})`, () => {
      const node: RenderNode = {
        kind: 'text',
        style: 'Question Stem',
        text: bi('Question 1', '題目 1'),
        marks: 3,
        format: { bold: true },
      };
      const html = renderToStaticMarkup(<NodeView node={node} language={language} />);
      const label = labelOf(html);
      expect(label).toMatch(/3.marks|（3分）/);
      expect(label).toContain('font-weight:normal');
    });
  }

  it('the answer key prints no bold "Total: n marks" line', () => {
    const nodes = renderAnswerKey(buildAcceptanceWorksheet(), 'en');
    const totals = nodes.filter(
      (node): node is TextNode =>
        node.kind === 'text' && node.text.en.some((run) => /^Total: \d+ marks?$/.test(run.text)),
    );
    for (const node of totals) expect(node.format?.bold).toBeFalsy();
  });

  it('Copy for Word: the marks label of a bold stem is normal weight', () => {
    const base = buildAcceptanceWorksheet();
    const question = partedQuestion([]);
    const first = question.blocks[0];
    if (first.kind === 'paragraph') first.format = { bold: true };
    question.marks = 3;
    const worksheet = { ...base, questions: [question], flow: [{ type: 'question' as const, id: question.id }] };
    const html = questionClipboardHtml(worksheet, question.id, { language: 'en', version: 'teacher' }, new Map());
    expect(html).toMatch(/<span style="float:right;font-weight:normal">\(3 marks\)<\/span>/);
  });
});
