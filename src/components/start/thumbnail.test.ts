import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCoverPage } from '@/model/cover';
import { createDiagramBlock, createParagraphBlock, createWorksheet } from '@/model/factories';
import { createPageBreakElement } from '@/model/flow';
import { bi } from '@/model/text';
import { WATERMARK_FIRST_PAGE } from '@/model/watermark';
import type { HeaderFooter, Worksheet } from '@/model/types';
import { createBand, createTextField } from '@/model/bands';
import { createPageNumberField } from '@/model/page';
import { buildAcceptanceWorksheet, withFlow } from '@/test/fixtures';
import { createAnswerGraph } from '@/model/answerGraph';
import { buildFromTemplate } from '@/model/diagramTemplates';
import { contentWidth, pageSetupOf } from '@/model/page';
import { escapeHtml } from '@/export/clipboard';
import { collectAnswerGraphNodes, collectDiagramNodes } from '@/export/diagramImage';
import { answerGraphBox, answerGraphSvg } from '@/render/answerGraph';
import { diagramNodeSvg } from '@/render/diagramPage';
import {
  clearThumbnailCache,
  loadThumbnail,
  thumbnailHtml,
  thumbnailLanguage,
  thumbnailMode,
  thumbnailPage,
  thumbnailShowsCover,
} from './thumbnail';

beforeEach(() => clearThumbnailCache());

const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const markOf = (extra: Record<string, unknown> = {}) => ({
  src: PIXEL,
  widthPx: 1,
  heightPx: 1,
  on: true,
  opacity: 0.3,
  fit: 'margins' as const,
  ...extra,
});

describe('thumbnailHtml watermark (k-0886)', () => {
  it('draws the paper\'s watermark behind page 1, at its opacity', async () => {
    const worksheet = { ...buildAcceptanceWorksheet(), watermark: markOf() };
    const html = await thumbnailHtml(worksheet);
    expect(html).toContain('data-watermark');
    expect(html).toContain(PIXEL);
    expect(html).toContain('opacity:0.3');
  });

  it('draws none for a paper without one, or one that is off', async () => {
    const plain = await thumbnailHtml(buildAcceptanceWorksheet());
    expect(plain).not.toContain('data-watermark');
    const off = await thumbnailHtml({ ...buildAcceptanceWorksheet(), watermark: markOf({ on: false }) });
    expect(off).not.toContain('data-watermark');
  });

  it('draws none for a watermark that cannot be drawn', async () => {
    const html = await thumbnailHtml({
      ...buildAcceptanceWorksheet(),
      watermark: markOf({ src: 'https://example.com/x.png' }),
    });
    expect(html).not.toContain('data-watermark');
  });

  it('follows the page\'s own choice for page 1', async () => {
    const worksheet = buildAcceptanceWorksheet();
    const hidden = { ...worksheet, watermark: markOf({ pages: { [WATERMARK_FIRST_PAGE]: false } }) };
    expect(await thumbnailHtml(hidden)).not.toContain('data-watermark');
    const shown = { ...worksheet, watermark: markOf({ on: false, pages: { [WATERMARK_FIRST_PAGE]: true } }) };
    expect(await thumbnailHtml(shown)).toContain('data-watermark');
  });

  it('follows the cover\'s choice when page 1 is the cover', async () => {
    const worksheet = { ...buildAcceptanceWorksheet(), cover: createCoverPage({ paperStyle: 'mcq', now: new Date('2026-01-01') }) };
    expect(await thumbnailHtml({ ...worksheet, watermark: markOf() })).toContain('data-watermark');
    expect(await thumbnailHtml({ ...worksheet, watermark: markOf({ cover: false }) })).not.toContain(
      'data-watermark',
    );
  });
});

describe('thumbnailHtml', () => {
  it('prints the first question of the acceptance worksheet', async () => {
    const html = await thumbnailHtml(buildAcceptanceWorksheet());
    expect(html).toContain('What happens when demand falls?');
    expect(html).toContain('S5 Economics Test');
  });

  it('is the student version: no answers, no teacher banner', async () => {
    const html = await thumbnailHtml(buildAcceptanceWorksheet());
    expect(html).not.toContain('Teacher Version');
    expect(html).not.toContain('Demand shifts left.');
  });

  it('prints at the document body size', async () => {
    const worksheet = buildAcceptanceWorksheet();
    const html = await thumbnailHtml(worksheet);
    const family = `font-family:'${worksheet.fonts.latin}','${worksheet.fonts.eastAsia}',serif;`;
    expect(html).not.toContain(`${family}font-size:12pt;`);
    expect(html).toContain(`${family}font-size:11pt;`);

    worksheet.baseFontSize = 10;
    expect(await thumbnailHtml(worksheet)).toContain(`${family}font-size:10pt;`);
  });

  it('carries no script, handler or link', async () => {
    const worksheet = buildAcceptanceWorksheet();
    worksheet.title = bi('<script>alert(1)</script><img onerror=x>', '');
    const html = await thumbnailHtml(worksheet);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<img[^>]*\son\w+=/i);
    expect(html).not.toMatch(/<a\s/i);
  });

  it('stops at the first forced page break', async () => {
    const [before, after] = buildAcceptanceWorksheet().questions;
    before.blocks = [createParagraphBlock(bi('Page one words.', ''))];
    after.blocks = [createParagraphBlock(bi('Page two words.', ''))];
    const worksheet = withFlow(createWorksheet(), [before, createPageBreakElement(), after]);

    const html = await thumbnailHtml(worksheet);
    expect(html).toContain('Page one words.');
    expect(html).not.toContain('Page two words.');
  });

  it('draws a diagram as an SVG image without a canvas', async () => {
    const worksheet = buildAcceptanceWorksheet();
    worksheet.questions[0].blocks.push(createDiagramBlock('blank'));
    const html = await thumbnailHtml(worksheet);
    expect(html).toContain('src="data:image/svg+xml');
  });

  // k-0953 (user u-iwod): the card drew diagrams on their white ground, so the watermark
  // the card draws behind page 1 was hidden behind them, while the page shows it through.
  it('draws a diagram as the page does: clear, so the watermark shows through', async () => {
    const worksheet = { ...buildAcceptanceWorksheet(), watermark: markOf() };
    const block = { ...createDiagramBlock('blank'), diagram: buildFromTemplate('circular-flow') };
    worksheet.questions[0].blocks.push(block);
    const html = await thumbnailHtml(worksheet);
    const [node] = collectDiagramNodes(worksheet, thumbnailMode(worksheet)).filter((n) => n.blockId === block.id);
    const page = diagramNodeSvg(node, 'en', worksheet.fonts);
    expect(html).toContain(`src="${escapeHtml(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(page)}`)}"`);
    // …and that drawing has no white under it: no ground, the flow boxes see-through.
    expect(page).not.toContain('fill="#fff"');
  });

  it('draws a graph answer space clear, as the page does', async () => {
    const worksheet = { ...buildAcceptanceWorksheet(), watermark: markOf() };
    const structured = worksheet.questions.find((q) => q.type === 'structured');
    if (structured?.type !== 'structured') throw new Error('the fixture has a structured question');
    structured.parts[0].answerGraph = createAnswerGraph();
    const [node] = collectAnswerGraphNodes(worksheet, thumbnailMode(worksheet));
    const box = answerGraphBox(node, contentWidth(pageSetupOf(worksheet)));
    // What `AnswerGraphView` draws on the page.
    const page = answerGraphSvg(node, {
      widthPx: box.widthPx,
      heightPx: box.imageHeightPx,
      language: 'en',
      fonts: worksheet.fonts,
      ground: 'clear',
    });
    const html = await thumbnailHtml(worksheet);
    expect(html).toContain(`src="${escapeHtml(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(page)}`)}"`);
  });

  it('shows the Chinese side of a Chinese-only paper, English otherwise', async () => {
    expect(thumbnailLanguage(buildAcceptanceWorksheet())).toBe('en');

    const worksheet = buildAcceptanceWorksheet();
    worksheet.title = bi('', '中五經濟科測驗');
    worksheet.instructions = bi('', '回答全部問題。');
    for (const question of worksheet.questions) {
      question.blocks = [createParagraphBlock(bi('', '當需求下降時市場會出現甚麼變化？'))];
    }
    // Strip every English side the fixture authored, as a Chinese-only teacher would.
    const zhOnly = JSON.parse(
      JSON.stringify(worksheet, (key, value) => (key === 'en' ? [] : value)),
    ) as Worksheet;
    expect(thumbnailLanguage(zhOnly)).toBe('zh');
    const html = await thumbnailHtml(zhOnly);
    expect(html).toContain('當需求下降時市場會出現甚麼變化？');
    expect(html).toContain('lang="zh-HK"');
  });

  it('renders an empty document as a blank page without throwing', async () => {
    const worksheet = withFlow(createWorksheet(), [], { replaceLayout: true });
    worksheet.instructions = bi('', '');
    const html = await thumbnailHtml(worksheet);
    expect(html).toContain('class="page"');
  });
});

describe('thumbnailHtml header and footer (k-0982)', () => {
  const rows = (...lines: Array<[string, string]>) =>
    lines.map(([en, zh]) => createBand({ center: [createTextField(bi(en, zh))] }));
  const header = (extra: Partial<HeaderFooter> = {}): HeaderFooter => ({
    enabled: true,
    rule: false,
    bands: rows(['DSEconMentor', 'DSEconMentor'], ['Quiz 1', '測驗一'], ['Topic A', '課題甲']),
    ...extra,
  });
  const footer = (extra: Partial<HeaderFooter> = {}): HeaderFooter => ({
    enabled: true,
    rule: false,
    bands: [createBand({ center: [createPageNumberField('pDot')] })],
    ...extra,
  });
  /**
   * One edge's box, or undefined when the card draws none. Read from the markup (the
   * suite runs without a DOM); the box holds only row paragraphs, never a nested div.
   */
  const edgeOf = (html: string, which: 'header' | 'footer') => {
    const match = new RegExp(`<div data-page-band="${which}" style="([^"]*)">([\\s\\S]*?)</div>`).exec(html);
    if (!match) return undefined;
    return {
      style: match[1],
      inner: match[2],
      index: match.index,
      // The visible text: a band row's tab spans are hidden on the card (`THUMBNAIL_CSS`).
      text: match[2].replace(/<[^>]*>/g, '').replace(/&#9;/g, ''),
    };
  };
  const paper = (extra: Partial<Worksheet>): Worksheet => ({ ...buildAcceptanceWorksheet(), ...extra });

  it('draws page 1\'s header rows in the top margin and its footer in the bottom one', async () => {
    const html = await thumbnailHtml(paper({ header: header({ rule: true }), footer: footer() }));
    const top = edgeOf(html, 'header');
    expect(top?.text).toBe('DSEconMentorQuiz 1Topic A');
    // Each row is a band row, laid out by the masthead's zone rules.
    expect(top?.inner.match(/<p data-band /g)).toHaveLength(3);
    expect(top?.inner.match(/<span data-zone="center">/g)).toHaveLength(3);
    // In the margin, as the page places it: three rows and a rule (3 × 240 + 120 twips)
    // do not fit under Word's 1.27 cm in a 1440-twip margin, so they rise to fit (600 = 40px).
    expect(top?.style).toContain('top:40px;');
    expect(top?.style).toContain('border-bottom:1px solid #999999;');
    const bottom = edgeOf(html, 'footer');
    expect(bottom?.text).toBe('P.1');
    // One row fits under the default: Word's 1.27 cm (720 twips = 48px).
    expect(bottom?.style).toContain('bottom:48px;');
    expect(bottom?.style).not.toContain('border');
    // After the body, outside it: the card trims whole items inside `.content` only.
    const content = html.indexOf('<div class="content">');
    expect(content).toBeGreaterThan(0);
    expect(top!.index).toBeGreaterThan(content);
    expect(html.slice(content, top!.index).match(/<div\b/g)?.length).toBe(
      html.slice(content, top!.index).match(/<\/div>/g)?.length,
    );
  });

  it('draws the default footer\'s page number, and nothing for a paper with neither', async () => {
    const html = await thumbnailHtml(paper({ header: undefined, footer: undefined }));
    expect(edgeOf(html, 'header')).toBeUndefined();
    expect(edgeOf(html, 'footer')?.text).toBe('1');

    const none = await thumbnailHtml(
      paper({ header: header({ enabled: false }), footer: footer({ enabled: false }) }),
    );
    expect(edgeOf(none, 'header')).toBeUndefined();
    expect(edgeOf(none, 'footer')).toBeUndefined();
    // Rows that print nothing draw no box either.
    const blank = await thumbnailHtml(paper({ header: header({ bands: rows(['', '']), rule: true }) }));
    expect(edgeOf(blank, 'header')).toBeUndefined();
  });

  it('draws only the edge a paper has', async () => {
    const onlyHeader = await thumbnailHtml(paper({ header: header(), footer: footer({ enabled: false }) }));
    expect(edgeOf(onlyHeader, 'header')).toBeDefined();
    expect(edgeOf(onlyHeader, 'footer')).toBeUndefined();
    const onlyFooter = await thumbnailHtml(paper({ header: header({ enabled: false }), footer: footer() }));
    expect(edgeOf(onlyFooter, 'header')).toBeUndefined();
    expect(edgeOf(onlyFooter, 'footer')).toBeDefined();
  });

  it('draws what page 1 prints: blank on page 1, or page 1\'s own rows', async () => {
    const blank = await thumbnailHtml(
      paper({ header: header({ showOnFirstPage: false }), footer: footer({ showOnFirstPage: false }) }),
    );
    expect(edgeOf(blank, 'header')).toBeUndefined();
    expect(edgeOf(blank, 'footer')).toBeUndefined();

    const own = await thumbnailHtml(
      paper({ header: header({ rule: true, firstPage: { bands: rows(['Name: ____', '姓名：____']), rule: false } }) }),
    );
    expect(edgeOf(own, 'header')?.text).toBe('Name: ____');
    expect(edgeOf(own, 'header')?.style).not.toContain('border');
  });

  it('draws the Chinese side on a Chinese-only paper', async () => {
    const worksheet = paper({ header: header(), footer: footer() });
    worksheet.title = bi('', '中五經濟科測驗');
    worksheet.instructions = bi('', '回答全部問題。');
    for (const question of worksheet.questions) {
      question.blocks = [createParagraphBlock(bi('', '當需求下降時市場會出現甚麼變化？'))];
    }
    const zhOnly = JSON.parse(
      JSON.stringify(worksheet, (key, value) => (key === 'en' ? [] : value)),
    ) as Worksheet;
    expect(thumbnailLanguage(zhOnly)).toBe('zh');
    const html = await thumbnailHtml(zhOnly);
    expect(edgeOf(html, 'header')?.text).toBe('DSEconMentor測驗一課題甲');
  });

  it('names a version once, in the header where the page prints it', async () => {
    const html = await thumbnailHtml(
      paper({ header: header(), footer: footer(), versions: { count: 2, seed: 7 } }),
    );
    expect(edgeOf(html, 'header')?.text).toBe('DSEconMentorQuiz 1Topic AVersion A');
    expect(html.match(/Version A/g)).toHaveLength(1);

    // With no header of its own, the label is the whole header.
    const alone = await thumbnailHtml(
      paper({ header: header({ enabled: false }), versions: { count: 2, seed: 7 } }),
    );
    expect(edgeOf(alone, 'header')?.text).toBe('Version A');
    expect(alone.match(/Version A/g)).toHaveLength(1);
  });

  it('pushes the body down when the header outgrows the top margin, as Word does', async () => {
    const tall = rows(...Array.from({ length: 8 }, (_, index): [string, string] => [`Row ${index}`, `行 ${index}`]));
    const html = await thumbnailHtml(paper({ header: header({ bands: tall }) }));
    const page = thumbnailPage(buildAcceptanceWorksheet());
    const padding = /class="page"[^>]*padding:([\d.]+)px/.exec(html)?.[1];
    expect(Number(padding)).toBeGreaterThan(page.marginPx.top);
    const short = await thumbnailHtml(paper({ header: header() }));
    expect(Number(/class="page"[^>]*padding:([\d.]+)px/.exec(short)?.[1])).toBe(page.marginPx.top);
  });

  it('draws none on a cover, which prints no running header or footer', async () => {
    const html = await thumbnailHtml(
      paper({
        header: header(),
        footer: footer(),
        cover: createCoverPage({ paperStyle: 'mcq', now: new Date('2026-01-01') }),
      }),
    );
    expect(edgeOf(html, 'header')).toBeUndefined();
    expect(edgeOf(html, 'footer')).toBeUndefined();
  });

  it('rebuilds a cached card once the paper is saved with a header', async () => {
    const before = paper({ header: header({ enabled: false }) });
    const after = paper({ header: header() });
    const first = await loadThumbnail('doc', '2026-12-01', async () => before);
    expect(edgeOf(first!.html, 'header')).toBeUndefined();
    const second = await loadThumbnail('doc', '2026-12-02', async () => after);
    expect(edgeOf(second!.html, 'header')?.text).toBe('DSEconMentorQuiz 1Topic A');
  });
});

describe('cover', () => {
  const mock = (paperStyle: 'mcq' | 'writeIn') => {
    const worksheet = buildAcceptanceWorksheet();
    worksheet.cover = createCoverPage({
      paperStyle,
      school: 'ST HARBOUR COLLEGE',
      now: new Date('2026-01-01'),
    });
    return worksheet;
  };

  it('shows the cover as page 1 instead of the body', async () => {
    const worksheet = mock('mcq');
    expect(thumbnailShowsCover(worksheet)).toBe(true);
    const html = await thumbnailHtml(worksheet);
    expect(html).toContain('ST HARBOUR COLLEGE');
    expect(html).toContain('INSTRUCTIONS');
    expect(html).not.toContain('What happens when demand falls?');
  });

  it('draws the Paper 2 panel: the column rule and the write-in boxes', async () => {
    const worksheet = mock('writeIn');
    const boxes = worksheet.cover!.panelBoxes ?? 0;
    const html = await thumbnailHtml(worksheet);
    expect(html).toContain('border-left:1.5pt solid #000');
    expect(html.match(/height:0\.35in/g)?.length ?? 0).toBe(boxes);
  });

  it('is not claimed for an ordinary worksheet', () => {
    expect(thumbnailShowsCover(buildAcceptanceWorksheet())).toBe(false);
  });
});

describe('thumbnailPage', () => {
  it('sizes A4 at 96dpi with its margins', () => {
    const page = thumbnailPage(buildAcceptanceWorksheet());
    expect(page.widthPx).toBeCloseTo(794, 0);
    expect(page.heightPx).toBeCloseTo(1123, 0);
    expect(page.marginPx.left).toBe(96);
  });

  it('swaps for landscape', () => {
    const worksheet = buildAcceptanceWorksheet();
    worksheet.pageSetup = { ...worksheet.pageSetup!, orientation: 'landscape' };
    const page = thumbnailPage(worksheet);
    expect(page.widthPx).toBeCloseTo(1123, 0);
    expect(page.heightPx).toBeCloseTo(794, 0);
  });
});

describe('loadThumbnail', () => {
  it('loads once per saved version and returns the same promise on a hit', async () => {
    const worksheet = buildAcceptanceWorksheet();
    const load = vi.fn(async () => worksheet);
    const first = loadThumbnail(worksheet.id, worksheet.updatedAt, load);
    const second = loadThumbnail(worksheet.id, worksheet.updatedAt, load);
    expect(second).toBe(first);
    const result = await first;
    expect(result?.html).toContain('What happens when demand falls?');
    expect(result?.showsCover).toBe(false);
    expect(load).toHaveBeenCalledTimes(1);

    // A later save is a new key: rebuilt.
    await loadThumbnail(worksheet.id, 'later', load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('resolves undefined for a missing document, and retries after a failure', async () => {
    expect(await loadThumbnail('gone', 't', async () => undefined)).toBeUndefined();

    const failing = vi.fn(async (): Promise<Worksheet | undefined> => {
      throw new Error('disk');
    });
    await expect(loadThumbnail('x', 't', failing)).rejects.toThrow('disk');
    await expect(loadThumbnail('x', 't', failing)).rejects.toThrow('disk');
    expect(failing).toHaveBeenCalledTimes(2);
  });

  it('builds at most two at a time', async () => {
    let active = 0;
    let peak = 0;
    const load = async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return buildAcceptanceWorksheet();
    };
    await Promise.all(
      Array.from({ length: 8 }, (_, index) => loadThumbnail(`doc-${index}`, 't', load)),
    );
    expect(peak).toBe(2);
  });
});

describe('items', () => {
  it('wraps each question whole, so the card can trim at item boundaries', async () => {
    const worksheet = buildAcceptanceWorksheet();
    const html = await thumbnailHtml(worksheet);
    expect(html.match(/<div data-item>/g)?.length).toBe(worksheet.questions.length);
    // The first question's options sit inside its own item, not loose after it.
    const first = html.slice(html.indexOf('<div data-item>'));
    expect(first.indexOf('What happens when demand falls?')).toBeLessThan(
      first.indexOf('<div data-item>', 1),
    );
    expect(first.indexOf('No change')).toBeLessThan(first.indexOf('<div data-item>', 1));
  });
});
