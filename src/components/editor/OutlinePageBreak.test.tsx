import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UiLanguageOverride } from '@/i18n/language';
import type { UiLanguage } from '@/settings/language';
import { PREVIEW_MESSAGES } from '@/components/preview/messages';
import { OUTLINE_MESSAGES } from './Outline.messages';
import { LAYOUT_KIND_MESSAGES } from './layoutKind.messages';
import { OutlinePageBreak, ROW_TAP_PX } from './OutlinePageBreak';

/**
 * A teacher's page break in the Content list (k-0818, u-2169): a divider-style row named like
 * its marker on the page, with a select chip and a ×. Where the rows go is `placeBreaks`
 * (outline.test.ts); the click, Delete, × and Undo in a real browser are in
 * `scripts/outline-page-break-verify.mjs`.
 */

const noop = () => {};
const draw = (props: { selected?: boolean; as?: 'li' | 'div'; ui?: UiLanguage } = {}) =>
  renderToStaticMarkup(
    <UiLanguageOverride.Provider value={props.ui ?? 'en'}>
      <OutlinePageBreak breakId="b1" selected={props.selected ?? false} as={props.as} onSelect={noop} onRemove={noop} />
    </UiLanguageOverride.Provider>,
  );

describe('the Content list page break row', () => {
  it('is named as the marker on the page is, in English and 中文', () => {
    // One name for one thing: the row, the marker and the element's own name agree.
    expect(LAYOUT_KIND_MESSAGES.pageBreak).toEqual(PREVIEW_MESSAGES.pageBreakMarker);
    expect(draw()).toContain(`>${LAYOUT_KIND_MESSAGES.pageBreak.en}</span>`);
    expect(draw({ ui: 'zh-HK' })).toContain(`>${LAYOUT_KIND_MESSAGES.pageBreak.zh}</span>`);
  });

  it('has a select chip and a remove button, labelled, with its selection exposed', () => {
    const html = draw();
    expect(html).toContain('data-outline-page-break="b1"');
    expect(html).toContain(`aria-label="${OUTLINE_MESSAGES.pageBreakShow.en}"`);
    expect(html).toContain(`aria-label="${OUTLINE_MESSAGES.removeBreak.en}"`);
    expect(html).toContain('aria-pressed="false"');
    expect(draw({ selected: true })).toContain('aria-pressed="true"');
    expect(draw({ ui: 'zh-HK' })).toContain(`aria-label="${OUTLINE_MESSAGES.removeBreak.zh}"`);
  });

  it('keeps 44 px targets', () => {
    const html = draw();
    expect(ROW_TAP_PX).toBeGreaterThanOrEqual(44);
    expect(html).toContain(`min-height:${ROW_TAP_PX}px`);
    expect(html).toContain(`width:${ROW_TAP_PX}px;height:${ROW_TAP_PX}px`);
  });

  it('is a list item inside the rows and a plain block between page groups', () => {
    expect(draw({ as: 'li' })).toMatch(/^<li data-outline-page-break="b1"/);
    expect(draw()).toMatch(/^<div data-outline-page-break="b1"/);
  });
});
