import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createAnswerGraph } from '@/model/answerGraph';
import { defaultDiagramAltText } from '@/model/diagramTemplates';
import { altTextAfterTemplateSwap, createAnswerDiagram, createParagraphBlock } from '@/model/factories';
import { bi, plain } from '@/model/text';
import { AnswerGraphFields } from './AnswerGraphFields';
import { BlockEditor } from './BlockEditor';

const noop = () => {};

describe('a model answer’s blocks (u-0c5q)', () => {
  const answer = true;

  it('a model diagram offers the alt text and title a stem diagram has', () => {
    const markup = renderToStaticMarkup(<BlockEditor blocks={[createAnswerDiagram()]} onChange={noop} answer={answer} />);
    expect(markup).toContain('aria-label="Alt text (English)"');
    expect(markup).toContain('aria-label="Title (English)"');
  });

  it('shows a paragraph as the stem does, typed on the page (k-0638); the stem’s Add row; no source panel', () => {
    const paragraph = createParagraphBlock(bi('Then supply falls.', '然後供應下跌。'));
    const markup = renderToStaticMarkup(<BlockEditor blocks={[paragraph]} onChange={noop} answer={answer} />);
    // An address of text typed on the page, as a stem's paragraph is: no field in the panel.
    expect(markup).toContain(`data-edit-target="blockText:${paragraph.id}"`);
    expect(markup).toContain('title="Show on the page"');
    expect(markup).toContain('Then supply falls.');
    expect(markup).not.toContain('role="textbox"');
    for (const add of ['Add text', 'Add image', 'Add diagram']) expect(markup).toContain(add);
    expect(markup).not.toContain('Source');
    const stem = renderToStaticMarkup(<BlockEditor blocks={[paragraph]} onChange={noop} />);
    expect(stem).toContain('title="Show on the page"');
    expect(stem).toContain('Source');
  });
});

describe('altTextAfterTemplateSwap', () => {
  it('follows the template while the alt text is its default or empty', () => {
    const fromDefault = altTextAfterTemplateSwap(defaultDiagramAltText('supply-demand'), 'supply-demand', 'ppc');
    expect(fromDefault).toEqual(defaultDiagramAltText('ppc'));
    expect(plain(fromDefault.en)).not.toBe(plain(defaultDiagramAltText('supply-demand').en));
    expect(altTextAfterTemplateSwap(bi('', ''), 'supply-demand', 'ppc')).toEqual(defaultDiagramAltText('ppc'));
  });

  it('keeps words the teacher typed', () => {
    const typed = bi('Price ceiling below equilibrium', '低於均衡的價格上限');
    expect(altTextAfterTemplateSwap(typed, 'supply-demand', 'ppc')).toBe(typed);
  });
});

describe('graph answer space fields', () => {
  it('offers any height 6 to 40 beside the presets', () => {
    const markup = renderToStaticMarkup(
      <AnswerGraphFields graph={{ ...createAnswerGraph(), lines: 31 }} onChange={noop} onRemove={noop} />,
    );
    expect(markup).toMatch(/<input[^>]*data-answer-graph-lines=""[^>]*>/);
    expect(markup).toMatch(/min="6"/);
    expect(markup).toMatch(/max="40"/);
    expect(markup).toMatch(/value="31"/);
  });
});

describe('the answer is one free list, like the question’s content (u-7vm4)', () => {
  const answer = true;

  it('its opening text comes first, under the one heading, then the blocks, then one Add row', () => {
    const markup = renderToStaticMarkup(
      <BlockEditor
        blocks={[createParagraphBlock(bi('Then supply falls.', '然後供應下跌。'))]}
        onChange={noop}
        label="Answer"
        answer={answer}
        lead={<div data-lead="">opening text</div>}
      />,
    );
    const heading = markup.indexOf('>Answer<');
    const lead = markup.indexOf('data-lead');
    const block = markup.indexOf('Then supply falls.');
    const add = markup.indexOf('Add text');
    expect(heading).toBeGreaterThanOrEqual(0);
    expect(heading).toBeLessThan(lead);
    expect(lead).toBeLessThan(block);
    expect(block).toBeLessThan(add);
    expect(markup.split('Add text').length - 1).toBe(1);
  });
});
