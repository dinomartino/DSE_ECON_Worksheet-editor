import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { collectDiagramNodes, renderDiagramImages } from '@/export/diagramImage';
import type { Diagram } from '@/model/diagram';
import { DIAGRAM_PLACEHOLDER, editShownSide, mapDiagramTexts, missingWords, shownSide, withPlaceholders } from '@/model/diagramText';
import { bi } from '@/model/text';
import type { BiText, DiagramBlock, LanguageMode, OutputMode, Worksheet } from '@/model/types';
import { parseWorksheet, stringifyWorksheet } from '@/storage/document';
import { diagramSize, diagramSvg } from './diagram';
import { diagramNodeSvg } from './diagramPage';

/**
 * One drawing, words per language, no crossing (k-0894, user u-7vhh): a 中文 paper draws only
 * the 中文 words of a diagram and an English paper only the English, on the page, in the print
 * PDF, in the `.docx` and on the clipboard. A symbol ("X", "D", "E₀") still draws on both. The
 * editor marks a missing word with a faint placeholder that never prints.
 */

const en = (text: string): BiText => ({ en: [{ text }], zh: [] });
const zh = (text: string): BiText => ({ en: [], zh: [{ text }] });

/** The user's screenshot: a circular flow typed in English only, with letters X and Y. */
function englishOnlyFlow(): Diagram {
  return {
    x: {},
    y: {},
    curves: [],
    points: [],
    labels: [],
    arrows: [],
    flow: {
      nodes: [
        { id: 'h', label: en('Households'), col: 0, row: 0 },
        { id: 'f', label: bi('Firms', '廠商'), col: 1, row: 0 },
        { id: 'g', label: zh('政府'), col: 2, row: 0 },
      ],
      arrows: [
        { id: 'x', from: 'h', to: 'f', label: en('X') },
        { id: 'y', from: 'f', to: 'h', labelBelow: en('Flow Y') },
      ],
    },
  } as unknown as Diagram;
}

const svgOf = (d: Diagram, language: LanguageMode) => diagramSvg(d, { ...diagramSize(d, 533, language), language });
/** The words an SVG draws, tags stripped. */
const words = (svg: string) => svg.replace(/<[^>]+>/g, ' ');

describe('a one-language paper draws its own diagram words only (k-0894)', () => {
  it('中文 paper: no English words, its own 中文, and symbols from either side', () => {
    const drawn = words(svgOf(englishOnlyFlow(), 'zh'));
    expect(drawn).not.toContain('Households');
    expect(drawn).not.toContain('Flow Y');
    expect(drawn).not.toContain('Firms');
    expect(drawn).toContain('廠商');
    expect(drawn).toContain('政府');
    // "X" is a symbol: the same on both papers, so it still draws.
    expect(drawn).toMatch(/\bX\b/);
  });

  it('English paper: no 中文 words', () => {
    const drawn = words(svgOf(englishOnlyFlow(), 'en'));
    expect(drawn).toContain('Households');
    expect(drawn).toContain('Firms');
    expect(drawn).toContain('Flow Y');
    expect(drawn).not.toContain('廠商');
    expect(drawn).not.toContain('政府');
    expect(drawn).toMatch(/\bX\b/);
  });

  it('EN+中 is unchanged: both sides stacked, a lone side alone', () => {
    const drawn = words(svgOf(englishOnlyFlow(), 'bilingual'));
    for (const word of ['Households', 'Firms', '廠商', '政府', 'Flow Y']) expect(drawn).toContain(word);
  });

  it('shownSide: words never cross, symbols do', () => {
    expect(shownSide(en('Households'), 'zh')).toEqual([]);
    expect(shownSide(zh('住戶'), 'en')).toEqual([]);
    expect(shownSide(en('E₀'), 'zh')).toEqual([{ text: 'E₀' }]);
    expect(shownSide(en('AD'), 'zh')).toEqual([{ text: 'AD' }]);
    expect(shownSide(bi('Households', '住戶'), 'zh')).toEqual([{ text: '住戶' }]);
  });
});

describe('editing one language leaves the other (k-0894)', () => {
  it('deleting a word on a one-language paper keeps the other language', () => {
    expect(editShownSide(bi('Flow X', '流量 X'), 'zh', [], 'zh')).toEqual({ en: [{ text: 'Flow X' }], zh: [] });
    expect(editShownSide(bi('Households', '住戶'), 'en', [], 'en')).toEqual({ en: [], zh: [{ text: '住戶' }] });
  });

  it('typing 中文 over an English-only word adds the 中文 side only', () => {
    expect(editShownSide(en('Households'), 'zh', [{ text: '住戶' }], 'zh')).toEqual({ en: [{ text: 'Households' }], zh: [{ text: '住戶' }] });
  });

  it('a symbol shared by both sides still deletes from both (k-0873)', () => {
    expect(editShownSide(bi('X', 'X'), 'zh', [], 'zh')).toEqual({ en: [], zh: [] });
  });
});

describe('the editor placeholder (k-0894)', () => {
  it('marks each word missing in the paper language, and only those', () => {
    const shown = withPlaceholders(englishOnlyFlow(), 'zh', '加入中文');
    const label = (id: string) => shown.flow!.nodes.find((n) => n.id === id)!.label;
    expect(label('h').zh).toEqual([{ text: '加入中文', color: DIAGRAM_PLACEHOLDER }]);
    expect(label('h').en).toEqual([{ text: 'Households' }]);
    expect(label('f').zh).toEqual([{ text: '廠商' }]);
    // A symbol draws anyway: no placeholder over it.
    expect(shown.flow!.arrows.find((a) => a.id === 'x')!.label!.zh).toEqual([]);
    expect(missingWords(englishOnlyFlow(), 'zh')).toBe(2);
    expect(missingWords(englishOnlyFlow(), 'en')).toBe(1);
  });

  it('counts a 中文 label that only copies the English, as Fill does; other English there is left (k-1096)', () => {
    const d = englishOnlyFlow();
    const label = (id: string, text: BiText) => ({ ...d, flow: { ...d.flow!, nodes: d.flow!.nodes.map((n) => (n.id === id ? { ...n, label: text } : n)) } });
    const all = mapDiagramTexts(d, () => bi('Firms', '廠商'));
    expect(missingWords(all, 'zh')).toBe(0);
    const copied = mapDiagramTexts(label('f', bi('Firms', 'Firms')), (segment, t) => (segment === 'flow/node:f' ? t : bi('Flow', '流量')));
    expect(missingWords(copied, 'zh')).toBe(1);
    // On an English paper nothing is missing, and the page still draws the copy: no placeholder over it.
    expect(missingWords(copied, 'en')).toBe(0);
    expect(withPlaceholders(copied, 'zh', '加入中文')).toBe(copied);
    // Different English may be the teacher's own (u-wzlo): Fill leaves it, so the button does not offer it.
    const other = mapDiagramTexts(copied, (segment, t) => (segment === 'flow/node:f' ? bi('Households', 'Consumers') : t));
    expect(missingWords(other, 'zh')).toBe(0);
  });

  it('is drawn faint and marked, never the other language', () => {
    const svg = svgOf(withPlaceholders(englishOnlyFlow(), 'zh', '加入中文'), 'zh');
    expect(svg).toMatch(/<tspan[^>]*data-placeholder[^>]*>加入中文<\/tspan>/);
    expect(words(svg)).not.toContain('Households');
  });

  it('leaves a bilingual paper and a complete diagram as they are', () => {
    const d = englishOnlyFlow();
    expect(withPlaceholders(d, 'bilingual', '加入中文')).toBe(d);
    const done = mapDiagramTexts(d, (_s, t) => ({ en: t.en.length ? t.en : [{ text: 'E' }], zh: t.zh.length ? t.zh : [{ text: '中' }] }));
    expect(withPlaceholders(done, 'zh', '加入中文')).toBe(done);
  });
});

// ── Whole documents: save and reopen, the page and print PDF, the .docx and clipboard ──

const corpus = (name: string) => readFileSync(new URL(`../test/corpus/${name}`, import.meta.url), 'utf8');

/** The frozen v1 document with every diagram's 中文 words removed: an old file made in English. */
function englishOnlyV1(): Worksheet {
  const doc = JSON.parse(corpus('v1-published.json'));
  const strip = (value: unknown, inDiagram: boolean): void => {
    if (Array.isArray(value)) return value.forEach((v) => strip(v, inDiagram));
    if (!value || typeof value !== 'object') return;
    const record = value as Record<string, unknown>;
    if (inDiagram && Array.isArray(record.en) && Array.isArray(record.zh)) record.zh = [];
    for (const [key, v] of Object.entries(record)) strip(v, inDiagram || key === 'diagram');
  };
  strip(doc, false);
  return parseWorksheet(JSON.stringify(doc));
}

const mode = (language: LanguageMode): OutputMode => ({ language, version: 'student' });
const pageSvgs = (ws: Worksheet, language: LanguageMode) =>
  collectDiagramNodes(ws, mode(language)).map((node) => diagramNodeSvg(node, language, ws.fonts));

describe('old files (k-0894)', () => {
  it('a frozen bilingual file prints its diagrams the same on each paper', () => {
    const ws = parseWorksheet(corpus('v1-published.json'));
    const [zhSvg] = pageSvgs(ws, 'zh');
    expect(words(zhSvg)).toContain('數量');
    expect(words(zhSvg)).not.toContain('Quantity');
    // Its letters are typed on both sides already.
    expect(words(zhSvg)).toMatch(/\bD\b/);
  });

  it('an English-only old file opens unchanged; its 中文 paper keeps the letters and leaves the words blank', () => {
    const ws = englishOnlyV1();
    const reopened = parseWorksheet(stringifyWorksheet(ws));
    expect(reopened.questions).toEqual(ws.questions);
    const [zhSvg] = pageSvgs(ws, 'zh');
    expect(words(zhSvg)).not.toContain('Quantity');
    expect(words(zhSvg)).not.toContain('Price');
    // E0 prints as E with a subscript 0: two tspans, so a space once the tags are gone.
    for (const letter of ['D', 'S', 'E\\s+0', 'Q\\s+0', 'P\\s+0']) expect(words(zhSvg)).toMatch(new RegExp(`\\b${letter}\\b`));
    const [enSvg] = pageSvgs(ws, 'en');
    expect(words(enSvg)).toContain('Quantity');
  });
});

describe('save and reopen keeps each language its own (k-0894)', () => {
  it('a 中文 word typed over an English-only label survives save and reopen, the English untouched', () => {
    const ws = englishOnlyV1();
    const block = ws.questions.flatMap((q) => q.blocks).find((b): b is DiagramBlock => b.kind === 'diagram')!;
    block.diagram = { ...block.diagram, x: { ...block.diagram.x, title: editShownSide(block.diagram.x.title!, 'zh', [{ text: '數量' }], 'zh') } };
    const reopened = parseWorksheet(stringifyWorksheet(ws));
    const again = reopened.questions.flatMap((q) => q.blocks).find((b): b is DiagramBlock => b.kind === 'diagram')!;
    expect(again.diagram.x.title).toEqual({ en: [{ text: 'Quantity' }], zh: [{ text: '數量' }] });
    expect(words(pageSvgs(reopened, 'zh')[0])).toContain('數量');
    expect(words(pageSvgs(reopened, 'en')[0])).not.toContain('數量');
  });

  it('nothing the editor shows is ever stored: no placeholder colour in a saved file', () => {
    expect(stringifyWorksheet(englishOnlyV1())).not.toContain(`"${DIAGRAM_PLACEHOLDER}"`);
  });
});

describe('the .docx and the clipboard draw the same words (k-0894)', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** `renderDiagramImages`, the pre-pass both the `.docx` and the clipboard place, with a
   *  stand-in canvas: returns the SVG it handed the browser for each diagram. */
  async function exportedSvgs(ws: Worksheet, language: LanguageMode): Promise<string[]> {
    const seen: string[] = [];
    vi.stubGlobal(
      'Image',
      class {
        onload?: () => void;
        set src(url: string) {
          seen.push(decodeURIComponent(url.slice(url.indexOf(',') + 1)));
          queueMicrotask(() => this.onload?.());
        }
      },
    );
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => ({ fillRect() {}, drawImage() {}, fillStyle: '' }),
        toDataURL: () => 'data:image/png;base64,',
      }),
    });
    await renderDiagramImages(ws, mode(language));
    return seen;
  }

  it('a 中文 export holds no English words, an English one no 中文', async () => {
    const ws = englishOnlyV1();
    const [zhSvg] = await exportedSvgs(ws, 'zh');
    expect(zhSvg).toBeDefined();
    expect(words(zhSvg)).not.toContain('Quantity');
    expect(words(zhSvg)).toMatch(/\bD\b/);
    const [enSvg] = await exportedSvgs(ws, 'en');
    expect(words(enSvg)).toContain('Quantity');
    expect(zhSvg).not.toContain('data-placeholder');
  });
});

describe('"Make a 中文 version" translates this figure only (k-0894)', () => {
  it('scopes the AI door to the diagram block, inside its question', async () => {
    const { figureScope } = await import('@/assist/scope');
    const ws = englishOnlyV1();
    const question = ws.questions.find((q) => q.blocks.some((b) => b.kind === 'diagram'))!;
    const block = question.blocks.find((b) => b.kind === 'diagram')!;
    expect(figureScope(ws, block.id, question.id)).toEqual({ kind: 'block', blockId: block.id, questionId: question.id });
    expect(figureScope(ws, block.id)).toEqual({ kind: 'block', blockId: block.id });
  });
});
