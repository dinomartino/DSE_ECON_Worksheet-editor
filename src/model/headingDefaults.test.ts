import { beforeEach, describe, expect, it } from 'vitest';
import '@/registry';
import { createBand, createTextField, HEADER_FOOTER_PRESETS, HEADER_TITLE_LINE_SIZE } from '@/model/bands';
import { createWorksheet } from '@/model/factories';
import { defaultHeader, headerFooterOf } from '@/model/page';
import { createWorksheetFrom } from '@/model/newWorksheet';
import { answerKeyView } from '@/render/answerKey';
import { renderWorksheet } from '@/render/worksheet';
import { useWorksheetStore } from '@/store/worksheetStore';
import type { LayoutElement, Worksheet } from '@/model/types';

/**
 * u-wlo0 / u-r5p0: a new worksheet's section headings start at 12pt and the centred title
 * lines of a first-page header at bold 14pt — as defaults, never rewriting a saved file.
 */

const sectionNodes = (worksheet: Worksheet) =>
  renderWorksheet(worksheet, { language: 'en', version: 'student' }).items.flatMap((item) =>
    item.type === 'layout' ? item.layout.nodes.filter((node) => node.kind === 'text' && node.style === 'Section Heading') : [],
  );

describe('section heading default size', () => {
  it('a new worksheet carries 12pt and its sections store no format', () => {
    const worksheet = createWorksheetFrom({});
    expect(worksheet.sectionHeadingSize).toBe(12);
    for (const element of worksheet.layout ?? []) {
      if (element.kind === 'section') expect(element.format).toBeUndefined();
    }
    const nodes = sectionNodes(worksheet);
    expect(nodes.length).toBeGreaterThan(0);
    for (const node of nodes) expect(node.kind === 'text' && node.format?.fontSize).toBe(12);
  });

  it('a worksheet saved without the field keeps the style size (no override)', () => {
    const worksheet = createWorksheet();
    expect(worksheet.sectionHeadingSize).toBeUndefined();
    const nodes = sectionNodes(worksheet);
    expect(nodes.length).toBeGreaterThan(0);
    for (const node of nodes) expect(node.kind === 'text' && node.format?.fontSize).toBeUndefined();
  });

  it("a section's own size wins over the document's", () => {
    const worksheet = createWorksheet();
    const layout: LayoutElement[] = (worksheet.layout ?? []).map((element) =>
      element.kind === 'section' ? { ...element, format: { fontSize: 10 } } : element,
    );
    const nodes = sectionNodes({ ...worksheet, layout, sectionHeadingSize: 12 });
    for (const node of nodes) expect(node.kind === 'text' && node.format?.fontSize).toBe(10);
  });
});

describe('first-page header title lines', () => {
  const store = () => useWorksheetStore.getState();
  const header = () => headerFooterOf(store().worksheet.header, defaultHeader);

  beforeEach(() => {
    store().setHeaderFooterBands('header', HEADER_FOOTER_PRESETS[0].build());
    store().setFirstPageMode('header', 'different');
  });

  it('a centred line added to page 1 starts bold 14pt', () => {
    store().addHeaderFooterBand('header', createBand(), 'firstPage');
    const band = header().firstPage!.bands.at(-1)!;
    store().addHeaderFooterField('header', band.id, 'center', createTextField());
    const field = header().firstPage!.bands.at(-1)!.zones.center[0];
    expect(field.kind === 'text' && field.format).toEqual({ bold: true, fontSize: HEADER_TITLE_LINE_SIZE });
  });

  it('a line added to the running rows, or off-centre, keeps the plain size', () => {
    const running = header().bands[0];
    store().addHeaderFooterField('header', running.id, 'center', createTextField());
    const added = header().bands[0].zones.center.at(-1)!;
    expect(added.kind === 'text' && added.format).toBeUndefined();

    const first = header().firstPage!.bands[0];
    store().addHeaderFooterField('header', first.id, 'right', createTextField());
    const right = header().firstPage!.bands[0].zones.right.at(-1)!;
    expect(right.kind === 'text' && right.format).toBeUndefined();
  });

  it('the title-line presets carry bold 14pt', () => {
    for (const id of ['exam', 'title-only']) {
      const preset = HEADER_FOOTER_PRESETS.find((p) => p.id === id)!;
      const centred = preset.build().flatMap((band) => band.zones.center);
      expect(centred.length).toBeGreaterThan(0);
      for (const field of centred) {
        expect(field.kind === 'text' && field.format).toEqual({ bold: true, fontSize: 14 });
      }
    }
  });
});

describe('section heading marks default (u-xm7g)', () => {
  const text = (nodes: ReturnType<typeof sectionNodes>, side: 'en' | 'zh') =>
    nodes.map((node) => (node.kind === 'text' ? node.text[side].map((run) => run.text).join('') : ''));

  it('new sections show their marks; the wording is singular for one mark', () => {
    const worksheet = createWorksheetFrom({});
    for (const element of worksheet.layout ?? []) {
      if (element.kind === 'section') expect(element.showMarks).toBe(true);
    }
    const nodes = sectionNodes(worksheet);
    expect(text(nodes, 'en')[0]).toBe('Section A: Multiple Choice (0 marks)');
    expect(text(nodes, 'zh')[0]).toBe('甲部：多項選擇題（0分）');
  });

  it('one mark reads "(1 mark)" and 「（1分）」; a saved section without showMarks shows none', () => {
    const base = createWorksheetFrom({ seedSample: false });
    const layout = (base.layout ?? []).map((e) => (e.kind === 'section' ? { ...e, showMarks: true } : e));
    const mc = {
      id: 'q1', type: 'mcq' as const, marks: 1, answerIndex: 0,
      blocks: [{ id: 'b1', kind: 'paragraph' as const, text: { en: [{ text: 'Stem' }], zh: [] } }],
      options: ['A', 'B', 'C', 'D'].map((t, i) => ({ id: `o${i}`, text: { en: [{ text: t }], zh: [] } })),
    };
    const one = { ...base, layout, questions: [mc], flow: [{ type: 'layout' as const, id: layout[0].id }, { type: 'question' as const, id: 'q1' }, { type: 'layout' as const, id: layout[1].id }] } as Worksheet;
    const nodes = sectionNodes(one);
    expect(text(nodes, 'en')[0]).toBe('Section A: Multiple Choice (1 mark)');
    expect(text(nodes, 'zh')[0]).toBe('甲部：多項選擇題（1分）');

    const legacy = sectionNodes(createWorksheet());
    expect(text(legacy, 'en')[0]).toBe('Section A: Multiple Choice');
  });
});

describe('answer key group headings follow the section heading size (u-8g4t)', () => {
  const sizes = (worksheet: Worksheet) =>
    answerKeyView(worksheet, 'en').nodes.flatMap((node) =>
      node.kind === 'text' && node.style === 'Section Heading' ? [node.format?.fontSize] : [],
    );

  const withQuestion = (base: Worksheet): Worksheet => {
    const mc = {
      id: 'q1', type: 'mcq' as const, marks: 1, answerIndex: 0,
      blocks: [{ id: 'b1', kind: 'paragraph' as const, text: { en: [{ text: 'Stem' }], zh: [] } }],
      options: ['A', 'B', 'C', 'D'].map((t, i) => ({ id: `o${i}`, text: { en: [{ text: t }], zh: [] } })),
    };
    const layout = base.layout ?? [];
    return {
      ...base,
      questions: [mc],
      flow: [
        { type: 'layout' as const, id: layout[0].id },
        { type: 'question' as const, id: 'q1' },
        { type: 'layout' as const, id: layout[1].id },
      ],
    } as Worksheet;
  };

  it('a new worksheet\'s key headings are 12pt; a saved one keeps the style size', () => {
    const fresh = sizes(withQuestion(createWorksheetFrom({ seedSample: false })));
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh.every((size) => size === 12)).toBe(true);
    const saved = sizes(withQuestion(createWorksheet()));
    expect(saved.length).toBeGreaterThan(0);
    expect(saved.every((size) => size === undefined)).toBe(true);
  });
});
