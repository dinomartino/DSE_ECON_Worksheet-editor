import { describe, expect, it } from 'vitest';
import { hairlinePatch, readHairlineSource, type HairlineSource, type Side } from './thumbHairlines';

/**
 * The page rail's clone repaints hairlines a 0.16× shrink would lose (k-0976). These pin
 * the decision and the layers; the real thing — every thumbnail against its page, rows
 * counted, placed and seen in screenshots, Chromium and WebKit, EN and 中文 — is
 * `scripts/thumb-lines-verify.mjs`.
 */

const NONE = { width: 0, style: 'none', color: 'rgb(0, 0, 0)' };

function source(sides: Partial<HairlineSource['sides']>, extra: Partial<HairlineSource> = {}): HairlineSource {
  return {
    sides: { top: NONE, right: NONE, bottom: NONE, left: NONE, ...sides },
    backgroundImage: 'none',
    backgroundClip: 'border-box',
    backgroundOrigin: 'padding-box',
    ...extra,
  };
}

/** A MacBook rail: 126 px card over a 794 px A4 sheet, on a 2× screen. */
const SCALE = 126 / 794;
const DEVICE_PX = 1 / (SCALE * 2);
const ANSWER_ROW = { width: 1, style: 'dotted', color: 'rgb(0, 0, 0)' };

describe('hairlinePatch', () => {
  it('redraws a QAB answer row (1px dotted) as one device pixel of dots at its bottom edge', () => {
    const patch = hairlinePatch(source({ bottom: ANSWER_ROW }), DEVICE_PX);
    expect(patch).not.toBeNull();
    const t = Number(DEVICE_PX.toFixed(4));
    expect(patch!.backgroundImage).toBe('linear-gradient(to right, rgb(0, 0, 0) 50%, transparent 50%), none');
    expect(patch!.backgroundSize).toBe(`${Number((2 * DEVICE_PX).toFixed(4))}px ${t}px, auto`);
    expect(patch!.backgroundPosition).toBe('left bottom, 0% 0%');
    expect(patch!.backgroundRepeat).toBe('repeat-x, repeat');
  });

  it('is one device pixel thick once scaled, on a 1× screen too', () => {
    for (const dpr of [1, 2, 3]) {
      const devicePx = 1 / (SCALE * dpr);
      const patch = hairlinePatch(source({ bottom: ANSWER_ROW }), devicePx)!;
      const thickness = parseFloat(patch.backgroundSize.split(',')[0].split(' ')[1]);
      expect(thickness * SCALE * dpr).toBeCloseTo(1, 3);
    }
  });

  it('keeps the line colour, including a ruled row’s grey', () => {
    const patch = hairlinePatch(source({ bottom: { width: 1, style: 'solid', color: 'rgb(148, 163, 184)' } }), DEVICE_PX)!;
    expect(patch.backgroundImage).toBe('linear-gradient(rgb(148, 163, 184), rgb(148, 163, 184)), none');
    expect(patch.backgroundRepeat).toBe('no-repeat, repeat');
    expect(patch.backgroundSize.startsWith('100% ')).toBe(true);
  });

  it('draws each thin side of a table cell at its own edge, vertical sides down the edge', () => {
    const rule = { width: 1, style: 'solid', color: 'rgb(0, 0, 0)' };
    const patch = hairlinePatch(source({ top: rule, right: rule, bottom: rule, left: rule }), DEVICE_PX)!;
    expect(patch.backgroundPosition).toBe('left top, right top, left bottom, left top, 0% 0%');
    const sizes = patch.backgroundSize.split(', ');
    expect(sizes[1].endsWith(' 100%')).toBe(true);
    expect(sizes[3].endsWith(' 100%')).toBe(true);
    expect(sizes[0].startsWith('100% ')).toBe(true);
  });

  it('dashed stays dashed, along the side it is on', () => {
    const dashed = { width: 1, style: 'dashed', color: 'rgb(0, 0, 0)' };
    const across = hairlinePatch(source({ bottom: dashed }), DEVICE_PX)!;
    expect(across.backgroundImage.startsWith('linear-gradient(to right,')).toBe(true);
    const down = hairlinePatch(source({ left: dashed }), DEVICE_PX)!;
    expect(down.backgroundImage.startsWith('linear-gradient(to bottom,')).toBe(true);
    expect(down.backgroundRepeat).toBe('repeat-y, repeat');
  });

  it('leaves a border that already scales to a device pixel or more alone', () => {
    expect(hairlinePatch(source({ bottom: { ...ANSWER_ROW, width: DEVICE_PX } }), DEVICE_PX)).toBeNull();
    expect(hairlinePatch(source({ bottom: { ...ANSWER_ROW, width: 8 } }), DEVICE_PX)).toBeNull();
  });

  it('leaves alone a side that does not paint: none, hidden, zero width, see-through colour', () => {
    const cases: HairlineSource['sides'][Side][] = [
      { width: 1, style: 'none', color: 'rgb(0, 0, 0)' },
      { width: 1, style: 'hidden', color: 'rgb(0, 0, 0)' },
      { width: 0, style: 'dotted', color: 'rgb(0, 0, 0)' },
      { width: 1, style: 'dotted', color: 'rgba(0, 0, 0, 0)' },
      { width: 1, style: 'dotted', color: 'transparent' },
    ];
    for (const side of cases) expect(hairlinePatch(source({ bottom: side }), DEVICE_PX)).toBeNull();
  });

  it('keeps the element’s own layer last, with its clip and origin, so its colour paints where it did', () => {
    const patch = hairlinePatch(
      source({ bottom: ANSWER_ROW }, { backgroundClip: 'padding-box', backgroundOrigin: 'content-box' }),
      DEVICE_PX,
    )!;
    expect(patch.backgroundClip).toBe('border-box, padding-box');
    expect(patch.backgroundOrigin).toBe('border-box, content-box');
  });

  it('skips an element that has a background picture of its own', () => {
    expect(hairlinePatch(source({ bottom: ANSWER_ROW }, { backgroundImage: 'url("x.png")' }), DEVICE_PX)).toBeNull();
  });

  it('does nothing for a scale it cannot use', () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(hairlinePatch(source({ bottom: ANSWER_ROW }), bad)).toBeNull();
    }
  });
});

describe('readHairlineSource', () => {
  /** A computed style that records what was read of it. */
  const style = (values: Record<string, string>) => {
    const read: string[] = [];
    return {
      read,
      css: { getPropertyValue: (name: string) => (read.push(name), values[name] ?? '0px') } as unknown as CSSStyleDeclaration,
    };
  };

  it('reads only the four widths of an element with no thin border', () => {
    for (const values of [{}, { 'border-top-width': '9px' }] as Record<string, string>[]) {
      const { read, css } = style(values);
      expect(readHairlineSource(css, DEVICE_PX)).toBeNull();
      expect(read).toEqual(['border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width']);
    }
  });

  it('reads the whole of an element with one, each side its own', () => {
    const { css } = style({
      'border-bottom-width': '1px',
      'border-bottom-style': 'dotted',
      'border-bottom-color': 'rgb(1, 2, 3)',
      'border-left-width': '2px',
      'background-image': 'none',
    });
    const source = readHairlineSource(css, DEVICE_PX)!;
    expect(source.sides.bottom).toEqual({ width: 1, style: 'dotted', color: 'rgb(1, 2, 3)' });
    expect([source.sides.top.width, source.sides.right.width, source.sides.left.width]).toEqual([0, 0, 2]);
    expect(source.backgroundImage).toBe('none');
  });
});
