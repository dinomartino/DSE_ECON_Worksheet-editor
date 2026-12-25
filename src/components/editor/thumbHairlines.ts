/**
 * Thin lines that survive the page rail's shrink (k-0976).
 *
 * A rail thumbnail is the real sheet cloned and scaled down by a transform (`PageThumb`),
 * about 0.16× on a MacBook. Everything scales faithfully except hairlines: a QAB answer
 * row's `1px dotted` border becomes a third of a device pixel, and the engine either
 * drops it or draws it in a few faint dots. WebKit on the Mac snaps each one to 0 or 1
 * device pixel by where it falls, so a question with eleven dotted lines showed two or
 * three in the rail. Ruled lines, table rules and the QAB frame go the same way.
 *
 * The fix stays on the one rendering path: after cloning, every border side that would
 * end up thinner than one device pixel is painted again, in the clone only, as a
 * background layer exactly one device pixel thick at the same edge, in the same colour,
 * dotted/dashed/solid as before. A background takes no room, so nothing in the clone
 * moves: line count, pitch and every position stay the page's. The border itself is left
 * alone (thickening it would shrink a bordered box's content and could rewrap a table
 * cell).
 */

export type Side = 'top' | 'right' | 'bottom' | 'left';

export const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];

const WIDTH_OF: Record<Side, string> = {
  top: 'border-top-width',
  right: 'border-right-width',
  bottom: 'border-bottom-width',
  left: 'border-left-width',
};

/** What the patch needs from one element's computed style. */
export interface HairlineSource {
  /** Per side: computed width in page px, style keyword, colour. */
  sides: Record<Side, { width: number; style: string; color: string }>;
  /** The element's computed `background-image`; anything but `none` is left alone. */
  backgroundImage: string;
  /** Its computed `background-clip` / `background-origin` (they set where its colour paints). */
  backgroundClip: string;
  backgroundOrigin: string;
}

/** Inline background longhands to add to the clone, or `null` for nothing to do. */
export interface HairlinePatch {
  backgroundImage: string;
  backgroundSize: string;
  backgroundPosition: string;
  backgroundRepeat: string;
  backgroundOrigin: string;
  backgroundClip: string;
}

interface Layer {
  image: string;
  size: string;
  position: string;
  repeat: string;
}

function invisible(color: string): boolean {
  const c = color.replace(/\s+/g, '').toLowerCase();
  return c === 'transparent' || /^rgba\(\d+,\d+,\d+,0(\.0*)?\)$/.test(c) || /\/0(\.0*)?\)$/.test(c);
}

/** One side's line as a background layer, `t` page px thick (one device px once scaled). */
function layerFor(side: Side, style: string, color: string, t: number): Layer {
  const horizontal = side === 'top' || side === 'bottom';
  const px = (n: number) => `${Number(n.toFixed(4))}px`;
  const position = { top: 'left top', bottom: 'left bottom', left: 'left top', right: 'right top' }[side];
  // Dotted: one-pixel dots one pixel apart; dashed: three on, three off. At thumbnail
  // scale the page's own dots are far below a pixel, so this is the smallest pattern that
  // still reads as dotted (or dashed) rather than as a solid rule.
  const period = style === 'dotted' ? 2 * t : style === 'dashed' ? 6 * t : 0;
  if (period > 0) {
    const along = horizontal ? 'to right' : 'to bottom';
    return {
      image: `linear-gradient(${along}, ${color} 50%, transparent 50%)`,
      size: horizontal ? `${px(period)} ${px(t)}` : `${px(t)} ${px(period)}`,
      position,
      repeat: horizontal ? 'repeat-x' : 'repeat-y',
    };
  }
  // solid, double, groove, ridge, inset, outset: a plain rule at this size.
  return {
    image: `linear-gradient(${color}, ${color})`,
    size: horizontal ? `100% ${px(t)}` : `${px(t)} 100%`,
    position,
    repeat: 'no-repeat',
  };
}

/**
 * The background layers that redraw `source`'s too-thin border sides, `devicePx` being
 * one device pixel measured in page px (`1 / (scale × devicePixelRatio)`).
 *
 * A side is redrawn when it is drawn at all (a style other than none/hidden, a width
 * above 0, a colour that shows) and is thinner than one device pixel after the scale. A
 * side already that thick paints fine and is left alone. An element with its own
 * background picture is skipped: layering into someone else's background lists is not
 * worth it for a case the paper does not have.
 *
 * The element's own (empty) layer stays last, with its own clip and origin, because the
 * last layer decides where the background *colour* paints.
 */
export function hairlinePatch(source: HairlineSource, devicePx: number): HairlinePatch | null {
  if (!(devicePx > 0) || !Number.isFinite(devicePx)) return null;
  if (source.backgroundImage && source.backgroundImage !== 'none') return null;
  const layers: Layer[] = [];
  for (const side of SIDES) {
    const { width, style, color } = source.sides[side];
    if (!(width > 0) || width >= devicePx) continue;
    if (!style || style === 'none' || style === 'hidden') continue;
    if (!color || invisible(color)) continue;
    layers.push(layerFor(side, style, color, devicePx));
  }
  if (layers.length === 0) return null;
  const list = (pick: (l: Layer) => string, own: string) => [...layers.map(pick), own].join(', ');
  return {
    backgroundImage: list((l) => l.image, 'none'),
    backgroundSize: list((l) => l.size, 'auto'),
    backgroundPosition: list((l) => l.position, '0% 0%'),
    backgroundRepeat: list((l) => l.repeat, 'repeat'),
    backgroundOrigin: list(() => 'border-box', source.backgroundOrigin || 'padding-box'),
    backgroundClip: list(() => 'border-box', source.backgroundClip || 'border-box'),
  };
}

/**
 * One element's computed style, read into what `hairlinePatch` needs, or `null` when no border side
 * is too thin at `devicePx`. The widths are read first and are all most elements cost: a sheet has
 * hundreds of elements and a scroll copies several sheets, so reading eleven properties of each was
 * most of what scrolling a long paper took (k-1109).
 */
export function readHairlineSource(style: CSSStyleDeclaration, devicePx: number): HairlineSource | null {
  const widths = SIDES.map((s) => parseFloat(style.getPropertyValue(WIDTH_OF[s])) || 0);
  if (!widths.some((width) => width > 0 && width < devicePx)) return null;
  const side = (s: Side, i: number) => ({
    width: widths[i],
    style: style.getPropertyValue(`border-${s}-style`),
    color: style.getPropertyValue(`border-${s}-color`),
  });
  return {
    sides: { top: side('top', 0), right: side('right', 1), bottom: side('bottom', 2), left: side('left', 3) },
    backgroundImage: style.getPropertyValue('background-image'),
    backgroundClip: style.getPropertyValue('background-clip'),
    backgroundOrigin: style.getPropertyValue('background-origin'),
  };
}

/**
 * Patches `copy` (a fresh `cloneNode(true)` of `sheet`, before anything is removed from
 * it) so its hairlines survive scaling by `scale` on a `devicePixelRatio` screen.
 *
 * Styles are read from the *live sheet*, not the clone: the sheet is already laid out, so
 * this costs no style pass, and a `currentColor` border resolves to the colour it has on
 * the page rather than to the rail button's. The two trees are walked in step, which is
 * why this has to run before the clone loses its editing chrome.
 */
export function reinforceHairlines(sheet: Element, copy: Element, scale: number, devicePixelRatio: number): number {
  const devicePx = 1 / (scale * (devicePixelRatio || 1));
  const from = sheet.querySelectorAll('*');
  const to = copy.querySelectorAll('*');
  if (from.length !== to.length) return 0;
  let patched = 0;
  for (let i = 0; i < from.length; i += 1) {
    const target = to[i] as HTMLElement;
    if (!target.style) continue;
    const source = readHairlineSource(getComputedStyle(from[i]), devicePx);
    const patch = source && hairlinePatch(source, devicePx);
    if (!patch) continue;
    Object.assign(target.style, patch);
    patched += 1;
  }
  return patched;
}
