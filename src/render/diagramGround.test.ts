import { describe, expect, it } from 'vitest';
import { buildFromTemplate } from '@/model/diagramTemplates';
import { createWorksheet } from '@/model/factories';
import type { Watermark } from '@/model/types';
import { exportGround } from '@/export/diagramImage';
import { createAnswerGraph } from '@/model/answerGraph';
import { answerGraphNode, answerGraphSvg } from './answerGraph';
import { diagramSvg } from './diagram';
import { diagramNodeSvg } from './diagramPage';

/**
 * A diagram's ground (k-0820, user u-sdqj): the page, print and a watermarked `.docx` draw
 * it clear, so the watermark shows through; every other copy keeps its white ground, byte
 * for byte as before.
 */

const SIZE = { widthPx: 460, heightPx: 300, language: 'en' as const };

/** The full-box white rectangle every diagram kind draws first on a white ground. */
const groundOf = (svg: string) => {
  const box = /^<svg[^>]* width="([\d.]+)" height="([\d.]+)"/.exec(svg);
  if (!box) throw new Error('not an svg');
  return `<rect width="${box[1]}" height="${box[2]}" fill="#fff"/>`;
};

/** One template per drawing path in `drawDiagramSvg`: axes, pie, flow, forum, stakeholder, chart. */
const KINDS = ['supply-shift', 'pie', 'flow', 'circular-flow', 'forum', 'stakeholders', 'bar-chart', 'line-chart'];

describe('a diagram’s ground', () => {
  it.each(KINDS)('%s: white by default, none when clear, and the ink is the same', (id) => {
    const diagram = buildFromTemplate(id);
    const white = diagramSvg(diagram, SIZE);
    const clear = diagramSvg(diagram, { ...SIZE, ground: 'clear' });
    expect(white).toBe(diagramSvg(diagram, { ...SIZE, ground: 'white' }));
    expect(white).toContain(groundOf(white));
    expect(clear).not.toContain(groundOf(white));
    // Nothing but the ground differs, and the white fill of a flow chart's boxes and of a
    // pie's white and patterned slices.
    const boxes = (svg: string) =>
      diagram.flow || diagram.pie ? svg.replace(/(<(?:rect|path|circle) [^>]*)fill="#fff"/g, '$1fill="none"') : svg;
    expect(clear).toBe(boxes(white.replace(groundOf(white), '')));
  });

  it('leaves a flow chart’s boxes see-through, since they are drawn under everything else', () => {
    const clear = diagramSvg(buildFromTemplate('circular-flow'), { ...SIZE, ground: 'clear' });
    expect(clear).not.toContain('fill="#fff"');
    expect(clear).toMatch(/<rect [^>]*stroke="#000"[^>]*fill="none"/);
  });

  it('leaves a pie’s white and patterned slices unpainted, its greys filled', () => {
    const diagram = buildFromTemplate('pie');
    const clear = diagramSvg(diagram, { ...SIZE, ground: 'clear' });
    expect(diagramSvg(diagram, SIZE)).toMatch(/<path d="[^"]*" fill="#fff"/);
    expect(clear).not.toMatch(/<path d="[^"]*" fill="#fff"/);
    expect(clear).toMatch(/<path d="[^"]*" fill="#c4c4c4"/);
  });

  it('keeps the white that hides something on purpose: forum bubbles and stakeholder boxes', () => {
    for (const id of ['forum', 'stakeholders']) {
      const clear = diagramSvg(buildFromTemplate(id), { ...SIZE, ground: 'clear' });
      expect(clear).toMatch(/stroke="#000"[^>]*fill="#fff"/);
    }
  });

  it('is clear on the page, which print shares', () => {
    const diagram = buildFromTemplate('circular-flow');
    const page = diagramNodeSvg({ diagram, widthPx: SIZE.widthPx, heightPx: SIZE.heightPx }, 'en');
    expect(page).toBe(diagramSvg(diagram, { ...SIZE, ground: 'clear' }));
  });
});

describe('a graph answer space’s ground', () => {
  const node = answerGraphNode({ ...createAnswerGraph(), grid: true });

  it('is white by default and none when clear', () => {
    const white = answerGraphSvg(node, SIZE);
    const clear = answerGraphSvg(node, { ...SIZE, ground: 'clear' });
    expect(white).toContain(groundOf(white));
    expect(clear).toBe(white.replace(groundOf(white), ''));
  });
});

describe('the ground of a .docx’s diagrams', () => {
  const PIXEL_PNG =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const mark = (patch: Partial<Watermark> = {}): Watermark => ({
    on: true,
    src: PIXEL_PNG,
    widthPx: 1,
    heightPx: 1,
    ...patch,
  });

  it('is clear when a body page prints the watermark, else white', () => {
    const paper = createWorksheet();
    expect(exportGround(paper)).toBe('white');
    expect(exportGround({ ...paper, watermark: mark() })).toBe('clear');
    expect(exportGround({ ...paper, watermark: mark({ on: false }) })).toBe('white');
    // Only on the cover: no diagram sits there, so the body's stay white.
    expect(exportGround({ ...paper, watermark: mark({ on: false, cover: true }) })).toBe('white');
  });
});
