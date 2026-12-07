import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createWorksheetFrom } from '@/model/newWorksheet';
import { migrate, serializeWorksheet } from '@/model/migrations';
import type { OutputMode, Watermark, Worksheet } from '@/model/types';
import { coverWatermark, docxWatermarkPlan, withCoverWatermark, withPaperWatermark } from '@/model/watermark';
import { buildDocxParts } from '@/export/docx';
import { Preview } from '@/components/preview/Preview';

// A server render reads zustand's initial state; read the live one so setState shows.
vi.mock('@/store/worksheetStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/store/worksheetStore')>();
  const store = real.useWorksheetStore;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useWorksheetStore: Object.assign(live, store) };
});

const { useWorksheetStore } = await import('@/store/worksheetStore');
const { CoverWatermarkField } = await import('./CoverWatermarkField');

const initial = useWorksheetStore.getState();
afterEach(() => useWorksheetStore.setState(initial, true));

/**
 * The cover's own watermark switch (u-9mam): a mock paper's cover without the watermark,
 * every other page keeping it, on screen, in print (the preview's DOM) and in Word.
 */

const PIXEL_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const MODE: OutputMode = { language: 'en', version: 'student' };
const MARK: Watermark = { on: true, src: PIXEL_PNG, widthPx: 400, heightPx: 200, fit: 'margins' };
const anchors = (xml: string) => xml.match(/name="Watermark \d+"\/><wp:cNvGraphicFramePr>/g) ?? [];

const mock = (watermark?: Watermark): Worksheet => ({
  ...createWorksheetFrom({ documentType: 'lqMock', title: 'Mock' }),
  ...(watermark ? { watermark } : {}),
});

describe('the cover switch in Setup', () => {
  it('shows only on a paper with a cover and a watermark', () => {
    useWorksheetStore.getState().replaceWorksheet(mock(MARK));
    expect(renderToStaticMarkup(<CoverWatermarkField />)).toContain('Print it on the cover');
    useWorksheetStore.getState().replaceWorksheet(mock());
    expect(renderToStaticMarkup(<CoverWatermarkField />)).toBe('');
    const bare = { ...mock(MARK) };
    delete bare.cover;
    useWorksheetStore.getState().replaceWorksheet(bare);
    expect(renderToStaticMarkup(<CoverWatermarkField />)).toBe('');
  });

  it('says “watermark” in Cover options, where no heading above does', () => {
    useWorksheetStore.getState().replaceWorksheet(mock(MARK));
    const markup = renderToStaticMarkup(<CoverWatermarkField inCoverOptions />);
    expect(markup).toContain('Watermark on the cover');
    expect(markup).not.toContain('Print it on the cover');
  });

  it('is ticked by default, as every paper with a cover has printed until now', () => {
    useWorksheetStore.getState().replaceWorksheet(mock(MARK));
    expect(renderToStaticMarkup(<CoverWatermarkField />)).toMatch(/<input type="checkbox"[^>]*checked=""/);
  });
});

describe('cover off, the rest on', () => {
  const off = mock(withCoverWatermark(MARK, false));

  it('stores only the cover’s choice, and it survives a save and reload', () => {
    expect(off.watermark).toEqual({ ...MARK, cover: false });
    const reloaded = migrate(JSON.parse(JSON.stringify(serializeWorksheet(off))));
    expect(reloaded.watermark).toEqual({ ...MARK, cover: false });
    // Ticking it again stores nothing: the document is back to how it was.
    expect(withCoverWatermark(off.watermark!, true)).toEqual(MARK);
  });

  it('the preview draws no watermark on the cover sheet and keeps it on the body', () => {
    const markup = renderToStaticMarkup(<Preview worksheet={off} mode={MODE} />);
    const coverAt = markup.indexOf('data-cover-page');
    expect(coverAt).toBeGreaterThanOrEqual(0);
    const bodyAt = markup.indexOf('data-page-index="0"');
    expect(bodyAt).toBeGreaterThan(coverAt);
    expect(markup.slice(coverAt, bodyAt)).not.toContain('data-watermark');
    expect(markup.slice(bodyAt)).toContain('data-watermark');

    const on = renderToStaticMarkup(<Preview worksheet={mock(MARK)} mode={MODE} />);
    expect(on.slice(on.indexOf('data-cover-page'), on.indexOf('data-page-index="0"'))).toContain('data-watermark');
  });

  it('the .docx: no picture in the cover section, the running header keeps it for every body page', () => {
    expect(coverWatermark(off.watermark)).toBe(false);
    expect(docxWatermarkPlan(off)).toBe('every');
    const parts = buildDocxParts(off, MODE);
    const coverEnd = parts.documentXml.indexOf('<w:type w:val="nextPage"/>');
    expect(coverEnd).toBeGreaterThan(0);
    expect(anchors(parts.documentXml.slice(0, coverEnd))).toHaveLength(0);
    expect(anchors(parts.headerFooter.header!)).toHaveLength(1);

    const before = buildDocxParts(mock(MARK), MODE);
    expect(anchors(before.documentXml.slice(0, before.documentXml.indexOf('<w:type w:val="nextPage"/>')))).toHaveLength(1);
    expect(anchors(before.headerFooter.header!)).toHaveLength(1);
  });

  it('the paper’s switch off takes it off everywhere, the cover included', () => {
    const none = withPaperWatermark(off.watermark!, false);
    expect(coverWatermark(none)).toBe(false);
    expect(docxWatermarkPlan({ ...off, watermark: none })).toBe('none');
    const parts = buildDocxParts({ ...off, watermark: none }, MODE);
    expect(anchors(parts.documentXml)).toHaveLength(0);
    expect(parts.headerFooter.header ?? '').not.toContain('Watermark');
  });
});
