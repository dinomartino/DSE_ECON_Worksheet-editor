import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import '@/registry';
import { createWorksheetFrom } from '@/model/newWorksheet';
import { bi, rt } from '@/model/text';
import type { LayoutElement, OutputMode, Question, StructuredQuestion, Worksheet } from '@/model/types';
import { worksheetClipboardHtml } from '@/export/clipboard';
import { buildDocxParts } from '@/export/docx';
import { PREVIEW_MESSAGES } from './messages';

import { MARKER_TAP_PX, MAX_COUNTER_SCALE, PageBreakMarker, SHEET_GAP_PX } from './PageBreakMarker';

/**
 * The visible page break (k-0818, u-1vqe): every page break the teacher inserted shows as a
 * marker above the sheet it opens, in the editing view only, and never reaches print or Word.
 * Clicking, Delete, × and Undo in a real browser: `scripts/page-break-marker-verify.mjs`.
 */

const MODE: OutputMode = { language: 'en', version: 'student' };

const structured = (id: string): StructuredQuestion => ({
  id,
  type: 'structured',
  blocks: [{ id: `${id}-b`, kind: 'paragraph', text: { en: rt(`Stem of ${id}`), zh: rt(`${id} 題幹`) } }],
  parts: [{ id: `${id}-p`, blocks: [{ id: `${id}-pb`, kind: 'paragraph', text: bi(`Part of ${id}`, `${id} 分題`) }], marks: 2 }],
});
const brk = (id: string): LayoutElement => ({ id, kind: 'pageBreak' });

const isLayout = (item: Question | LayoutElement): item is LayoutElement => 'kind' in item;
function paper(items: Array<Question | LayoutElement>, extra: Partial<Worksheet> = {}): Worksheet {
  return {
    ...createWorksheetFrom({ documentType: 'classroom', seedSample: false }),
    questions: items.filter((item): item is Question => !isLayout(item)),
    layout: items.filter(isLayout),
    flow: items.map((item) => ({ type: isLayout(item) ? ('layout' as const) : ('question' as const), id: item.id })),
    ...extra,
  } as Worksheet;
}

const noop = () => {};

describe('the marker', () => {
  const markup = (selected = false, scale = 1) =>
    renderToStaticMarkup(
      <PageBreakMarker breakId="brk" selected={selected} scale={scale} onSelect={noop} onRemove={noop} />,
    );

  it('is editing chrome: never printed, labelled, with a select and a remove control', () => {
    const html = markup();
    expect(html).toMatch(/^<div data-print-hide="true"/);
    expect(html).toContain('data-page-break-marker="brk"');
    expect(html).toContain(`>${PREVIEW_MESSAGES.pageBreakMarker.en}<`);
    expect(html).toContain(`aria-label="${PREVIEW_MESSAGES.pageBreakSelect.en}"`);
    expect(html).toContain(`aria-label="${PREVIEW_MESSAGES.pageBreakRemove.en}"`);
    expect(html).toContain('aria-pressed="false"');
    expect(markup(true)).toContain('aria-pressed="true"');
  });

  it('fills the gap between sheets, and its tap targets are 44 px at any zoom', () => {
    const html = markup();
    expect(html).toContain(`height:${SHEET_GAP_PX}px`);
    expect(html).toContain(`min-height:${MARKER_TAP_PX}px`);
    expect(html).toContain(`width:${MARKER_TAP_PX}px;height:${MARKER_TAP_PX}px`);
    expect(MARKER_TAP_PX).toBeGreaterThanOrEqual(44);
    // The stack is scaled with the paper; the chip is scaled back so it stays screen-sized.
    expect(markup(false, 0.5)).toContain('transform:scale(2)');
    // Bounded: a page fitted to a few per cent must not draw the chip across the whole window.
    expect(markup(false, 0.02)).toContain(`transform:scale(${MAX_COUNTER_SCALE})`);
    expect(html).not.toContain('transform:scale(');
  });
});

describe('outside the editor', () => {
  // A server render does not paginate (one sheet until the browser measures), so where the
  // markers land, and that Print preview and a read-only paper draw none, is proved in the
  // browser: `scripts/page-break-marker-verify.mjs`.
  const twoBreaks = paper([structured('q1'), brk('b1'), structured('q2'), brk('b2'), structured('q3')]);

  it('never reaches Copy for Word or the .docx', () => {
    const words = [PREVIEW_MESSAGES.pageBreakMarker.en, PREVIEW_MESSAGES.pageBreakMarker.zh, 'page-break-marker'];
    const clip = worksheetClipboardHtml(twoBreaks, MODE);
    const xml = buildDocxParts(twoBreaks, MODE).documentXml;
    for (const word of words) {
      expect(clip).not.toContain(word);
      expect(xml).not.toContain(word);
    }
  });
});
