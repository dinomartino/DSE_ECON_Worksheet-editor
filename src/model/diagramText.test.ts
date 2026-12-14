import { describe, expect, it } from 'vitest';
import { fullDiagram } from '@/test/translateFixture';
import type { Diagram } from './diagram';
import { handleText, isTextHandle, setHandleText, type DiagramHandle } from './diagramDraw';
import { editShownSide, mapDiagramTexts, shownSide } from './diagramText';
import { buildFromTemplate, createBlankDiagram } from './diagramTemplates';
import { bi, isBiTextEmpty, plain } from './text';
import type { SlotKind } from './textSlots';
import type { BiText, LanguageMode } from './types';
import { diagramSize, diagramSvg } from '@/render/diagram';
import { k0873AsDrawn, k0873AsSaved, k0873Chart, X_ARROW, Y_ARROW } from '@/test/k0873Fixture';

function visited(d: Diagram): Map<string, { text: BiText; kind: SlotKind }> {
  const seen = new Map<string, { text: BiText; kind: SlotKind }>();
  const out = mapDiagramTexts(d, (segment, text, kind) => {
    seen.set(segment, { text, kind });
    return text;
  });
  expect(out).toBe(d);
  return seen;
}

/** Writes `text` at one segment and nowhere else. */
const writeAt = (d: Diagram, at: string, text: BiText) =>
  mapDiagramTexts(d, (segment, current) => (segment === at ? text : current));

/**
 * Every handle kind, and the segment its text lives at (null: not text). Keyed by the
 * whole union, so a new handle kind fails to compile until it is placed here.
 */
const HANDLES: Record<DiagramHandle['kind'], [DiagramHandle, string][] | null> = {
  vertex: null, curve: null, point: null, arrowFrom: null, arrowTo: null, arrow: null,
  area: null, areaVertex: null, span: null, spanFrom: null, spanTo: null,
  label: [[{ kind: 'label', labelId: 'l1' }, 'label:l1']],
  curveLabel: [[{ kind: 'curveLabel', curveId: 'c1' }, 'curve:c1']],
  pointLabel: [[{ kind: 'pointLabel', pointId: 'pt1' }, 'point:pt1/label']],
  arrowLabel: [[{ kind: 'arrowLabel', arrowId: 'a1' }, 'arrow:a1']],
  pointTick: [
    [{ kind: 'pointTick', pointId: 'pt1', axis: 'x' }, 'point:pt1/xTick'],
    [{ kind: 'pointTick', pointId: 'pt1', axis: 'y' }, 'point:pt1/yTick'],
  ],
  axisTick: [
    [{ kind: 'axisTick', axis: 'x', tickId: 'xt1' }, 'x/tick:xt1'],
    [{ kind: 'axisTick', axis: 'y', tickId: 'yt1' }, 'y/tick:yt1'],
  ],
  axisTitle: [
    [{ kind: 'axisTitle', axis: 'x' }, 'x/title'],
    [{ kind: 'axisTitle', axis: 'y' }, 'y/title'],
  ],
  diagramTitle: [[{ kind: 'diagramTitle' }, 'title']],
  areaLabel: [[{ kind: 'areaLabel', areaId: 'ar1' }, 'area:ar1']],
  spanLabel: [[{ kind: 'spanLabel', spanId: 's1' }, 'span:s1']],
};

describe('mapDiagramTexts', () => {
  it('keeps parity with handleText for every text handle, reading and writing', () => {
    const d = fullDiagram();
    const seen = visited(d);
    for (const [kind, entries] of Object.entries(HANDLES)) {
      const probe = entries?.[0][0] ?? ({ kind } as DiagramHandle);
      expect(isTextHandle(probe), kind).toBe(entries !== null);
      for (const [handle, segment] of entries ?? []) {
        expect(seen.get(segment)?.text, segment).toBe(handleText(d, handle));
        const written = bi(`new ${segment}`, '新');
        expect(handleText(writeAt(d, segment, written), handle), segment).toBe(written);
        expect(handleText(setHandleText(d, handle, written), handle)).toEqual(
          handleText(writeAt(d, segment, written), handle),
        );
      }
    }
  });

  it('visits every plotted-diagram segment with its kind', () => {
    const kinds = Object.fromEntries([...visited(fullDiagram())].map(([segment, { kind }]) => [segment, kind]));
    expect(kinds).toEqual({
      title: 'diagramTitle',
      'x/title': 'axisTitle', 'y/title': 'axisTitle',
      'x/tick:xt1': 'tickLabel', 'y/tick:yt1': 'tickLabel',
      'curve:c1': 'diagramLabel',
      'point:pt1/label': 'diagramLabel', 'point:pt1/xTick': 'diagramLabel', 'point:pt1/yTick': 'diagramLabel',
      'label:l1': 'diagramLabel', 'arrow:a1': 'diagramLabel', 'span:s1': 'diagramLabel', 'area:ar1': 'diagramLabel',
    });
  });

  it('covers pie, flow, forum and stakeholder text', () => {
    const segments = (id: string) => [...visited(buildFromTemplate(id))].map(([segment, { kind }]) => `${kind} ${segment.replace(/:[^/]+/g, ':*')}`);
    expect(segments('pie')).toContain('diagramLabel pie/slice:*');
    expect(segments('flow')).toEqual(expect.arrayContaining([
      'flowNode flow/node:*', 'diagramLabel flow/arrow:*/label', 'diagramLabel flow/arrow:*/below',
    ]));
    expect(segments('forum')).toEqual(expect.arrayContaining(['speaker forum/bubble:*/speaker', 'bubble forum/bubble:*/text']));
    expect(segments('stakeholders')).toEqual(expect.arrayContaining([
      'flowNode stakeholder/issue', 'speaker stakeholder/box:*/label', 'bubble stakeholder/box:*/view',
    ]));
    expect(segments('bar-chart')).toEqual(expect.arrayContaining([
      'tickLabel chart/category:*', 'diagramLabel chart/series:*/label', 'axisTitle chart/yTitle', 'axisTitle chart/xTitle',
    ]));
    expect(segments('line-chart')).toContain('tickLabel chart/category:*');
  });

  it('keeps identity and never creates an optional field', () => {
    const blank = createBlankDiagram();
    expect(mapDiagramTexts(blank, (_, text) => text)).toBe(blank);
    const d = fullDiagram();
    delete d.curves[0].label;
    delete d.points[0].xTickLabel;
    const touched = mapDiagramTexts(d, (_, text) => ({ ...text }));
    expect('label' in touched.curves[0]).toBe(false);
    expect('xTickLabel' in touched.points[0]).toBe(false);
    expect(touched.curves).toBe(d.curves);
  });
});

describe('a diagram label edited where one language shows (k-0873)', () => {
  const X: BiText = bi('X', 'X');
  const zhOnly: BiText = { en: [], zh: [{ text: 'X' }] };

  it('opens on the words the paper draws: its own side, else the other', () => {
    expect(shownSide(bi('Flow X', '流量 X'), 'en')).toEqual([{ text: 'Flow X' }]);
    expect(shownSide(zhOnly, 'en')).toEqual([{ text: 'X' }]);
    expect(shownSide({ en: [{ text: '  ' }], zh: [{ text: 'X' }] }, 'en')).toEqual([{ text: 'X' }]);
    expect(shownSide(undefined, 'zh')).toEqual([]);
  });

  it('emptying the shown side in a one-language view removes the label, both sides', () => {
    expect(editShownSide(X, 'en', [], 'en')).toEqual({ en: [], zh: [] });
    expect(editShownSide(bi('Flow X', '流量 X'), 'zh', [{ text: ' ' }], 'zh')).toEqual({ en: [], zh: [] });
    expect(editShownSide(zhOnly, 'en', [], 'en')).toEqual({ en: [], zh: [] });
  });

  it('typing keeps the other side, and EN+中 shows both boxes so each stays its own', () => {
    expect(editShownSide(X, 'en', [{ text: 'Y' }], 'en')).toEqual({ en: [{ text: 'Y' }], zh: [{ text: 'X' }] });
    expect(editShownSide(X, 'en', [], 'bilingual')).toEqual({ en: [], zh: [{ text: 'X' }] });
  });

  /** Every drawn "X" or "Y" of the chart: one per label on the page (and so in print and Word). */
  const letters = (d: Diagram, language: LanguageMode) => {
    const svg = diagramSvg(d, { ...diagramSize(d, 533, language), language });
    return { X: svg.match(/>X</g)?.length ?? 0, Y: svg.match(/>Y</g)?.length ?? 0 };
  };
  /** What the canvas editor and a fall-back panel field now store for one edit. */
  const edit = (text: BiText | undefined, next: string, language: LanguageMode): BiText | undefined => {
    const out = editShownSide(text ?? { en: [], zh: [] }, 'en', next ? [{ text: next }] : [], language);
    return isBiTextEmpty(out) ? undefined : out;
  };
  const arrowOf = (d: Diagram, id: string) => d.flow!.arrows.find((a) => a.id === id)!;

  it('the teacher’s chart: a letter moved under its arrow and deleted above prints once', () => {
    const drawn = k0873AsDrawn();
    expect(letters(drawn, 'en')).toEqual({ X: 1, Y: 1 });
    // Their edits on the English paper: type X and Y below, delete them above.
    const x = arrowOf(drawn, X_ARROW);
    const y = arrowOf(drawn, Y_ARROW);
    const after = k0873Chart(
      { label: edit(x.label, '', 'en'), labelBelow: edit(x.labelBelow, 'X', 'en') },
      { label: edit(y.label, '', 'en'), labelBelow: edit(y.labelBelow, 'Y', 'en') },
    );
    expect(arrowOf(after, X_ARROW).label).toBeUndefined();
    for (const language of ['en', 'zh', 'bilingual'] as const) expect(letters(after, language)).toEqual({ X: 1, Y: 1 });
  });

  it('the teacher’s saved file: its hidden 中文 letters draw, open in the editor, and delete', () => {
    const saved = k0873AsSaved();
    // The bug as they saw it: two of each on the English paper.
    expect(letters(saved, 'en')).toEqual({ X: 2, Y: 2 });
    const x = arrowOf(saved, X_ARROW);
    expect(plain(shownSide(x.label, 'en'))).toBe('X');
    const y = arrowOf(saved, Y_ARROW);
    const cleaned = k0873Chart(
      { label: edit(x.label, '', 'en'), labelBelow: x.labelBelow },
      { label: edit(y.label, '', 'en'), labelBelow: y.labelBelow },
    );
    expect(letters(cleaned, 'en')).toEqual({ X: 1, Y: 1 });
  });
});
