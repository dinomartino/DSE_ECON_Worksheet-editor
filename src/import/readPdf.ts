/**
 * `.pdf` file reader: pdf.js text positions and drawing operations → `layoutPdf` → the
 * same `SourceLine`s every reader makes. pdf.js loads on first call (`./pdfjs`), never
 * with the app. Figures become slots; with `prepareImage` in a browser, a crop of the
 * rendered page fills them.
 */
import type { ReadPaste } from './index';
import { toSourceLines } from './lines';
import { pagePictureBlob } from './pagePicture';
import { layoutPdf, type PdfBox, type PdfGraphic, type PdfItem, type PdfLine, type PdfPage } from './pdfLayout';
import type { PageChrome } from './pageChrome';
import type { ImageRef } from './types';

export type PdfReadError = { kind: 'unreadable' | 'encrypted' | 'notPdf' };
export type PdfRead = ReadPaste & { title?: string; pages: number; chrome?: PageChrome };

export interface ReadPdfOptions {
  /** Turns a cropped figure (PNG) into an image; browser only. Without it figures are slots. */
  prepareImage?: (blob: Blob) => Promise<ImageRef | null>;
  /**
   * Hand-run harnesses only (k-0670 `scripts/recreate-corpus.test.ts`): each figure's page (from
   * 1) and box in PDF points, in the order its picture line comes. The import never sets it.
   */
  onFigures?: (figures: Array<{ page: number; box: PdfBox }>) => void;
  /**
   * Keeps the whole page a figure was cut from (k-0670b; JPEG, `pagePicture.ts`) and returns its
   * key, which each of the page's pictures carries (`ImageRef.page`). Browser only, with `prepareImage`.
   */
  preparePage?: (blob: Blob) => Promise<string | null>;
}

export const isPdfReadError = (result: PdfRead | PdfReadError): result is PdfReadError => 'kind' in result;

type Pdfjs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
type PdfDoc = Awaited<ReturnType<Pdfjs['getDocument']>['promise']>;
type PdfPageProxy = Awaited<ReturnType<PdfDoc['getPage']>>;
type Matrix = number[];

const BOLD = /bold|black|heavy|semibold|demibold|[-,_ ]?(?:W[6-9]|SB|Bd)$/i;
const ITALIC = /italic|oblique|[-,]It$/i;
const GENERIC_TITLE = /^(untitled|document\s*\d*|slide\s*\d*|\s*)$/i;
const OPEN_TIMEOUT_MS = 30_000;
/**
 * pdf.js draws a `display` render between animation frames, which a hidden or minimised
 * window never gets (the desktop webview stalled on page 1 until shown). `print` continues
 * at once and draws the page the same (only annotations follow their print flag).
 */
const RENDER_INTENT = 'print';

function looksLikePdf(bytes: ArrayBuffer): boolean {
  const head = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 1024));
  for (let k = 0; k + 4 < head.length; k++) {
    if (head[k] === 0x25 && head[k + 1] === 0x50 && head[k + 2] === 0x44 && head[k + 3] === 0x46 && head[k + 4] === 0x2d) return true;
  }
  return false;
}

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** The page's own space: viewport points, flipped so y runs up from the bottom. */
function boxThrough(m: Matrix, height: number, x0: number, y0: number, x1: number, y1: number): PdfBox {
  const pts = [
    [x0, y0],
    [x1, y0],
    [x0, y1],
    [x1, y1],
  ].map(([x, y]) => [m[0] * x + m[2] * y + m[4], height - (m[1] * x + m[3] * y + m[5])]);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

/** Below this opacity a mark is a watermark seen through, not a drawing (a watermark logo at 15%). */
const FAINT_ALPHA = 0.5;
/** A colour this close to white is paper: a white box behind text, not a shape on the page. */
const WHITE = /^#(?:f[89a-f]){3}$/i;

/** The paint state `graphicsOf` follows: colours, opacities and the group's own opacity. */
interface Paint {
  ctm: Matrix;
  fill: string;
  stroke: string;
  /** Fill and stroke opacity (`ca`, `CA`). */
  ca: number;
  CA: number;
  /** A transparency group's opacity, applied to everything drawn inside it. */
  group: number;
  /** The clip region's bounds on the page, where a gradient (`shadingFill`) paints. */
  clip?: PdfBox;
  /** The clip path has a curve or a slant (a pie slice), so what fills it is a drawing. */
  clipCurved?: boolean;
  /** A dash pattern is set (`d`, or `D` in a graphics state). */
  dashed?: boolean;
}

const intersect = (a: PdfBox | undefined, b: PdfBox): PdfBox => {
  if (!a) return b;
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) };
};

/**
 * Pictures, rules and other paths from the operator list, with the CTM tracked. A mark painted
 * in white or near-white, or see-through (opacity under one half, a group's included), is
 * `faint`: a background box or a watermark, never part of a figure (k-0669). A gradient fill
 * (a pie chart's slices) is a shape over its clip region.
 */
function graphicsOf(ops: { fnArray: number[]; argsArray: unknown[] }, OPS: Pdfjs['OPS'], view: Matrix, height: number, width = 0): PdfGraphic[] {
  const out: PdfGraphic[] = [];
  const stack: Paint[] = [];
  let state: Paint = { ctm: [1, 0, 0, 1, 0, 0], fill: '#000000', stroke: '#000000', ca: 1, CA: 1, group: 1 };
  const PAINT = new Set<number>([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const FILLS = new Set<number>([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const STROKES = new Set<number>([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const IMAGES = new Set<number>([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat, OPS.paintSolidColorImageMask]);
  // A mask is a stencil painted in the fill colour; a picture has its own colours.
  const MASKS = new Set<number>([OPS.paintImageMaskXObject, OPS.paintSolidColorImageMask]);
  const seen = (colour: string, alpha: number) => colour !== 'transparent' && !WHITE.test(colour) && alpha * state.group >= FAINT_ALPHA;
  const faint = (paint: number) => !((FILLS.has(paint) && seen(state.fill, state.ca)) || (STROKES.has(paint) && seen(state.stroke, state.CA)));
  // pdf.js lists a clip operator before the path it clips to.
  let clipNext = false;
  for (let k = 0; k < ops.fnArray.length; k++) {
    const fn = ops.fnArray[k];
    const args = ops.argsArray[k] as unknown[];
    if (fn === OPS.save) stack.push(state);
    else if (fn === OPS.restore) state = stack.pop() ?? state;
    else if (fn === OPS.transform) state = { ...state, ctm: multiply(state.ctm, args as Matrix) };
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(state);
      if (Array.isArray(args?.[0])) state = { ...state, ctm: multiply(state.ctm, args[0] as Matrix) };
    } else if (fn === OPS.paintFormXObjectEnd) state = stack.pop() ?? state;
    else if (fn === OPS.beginGroup) {
      // The group is drawn whole, then laid on the page at the opacity set outside it.
      stack.push(state);
      state = { ...state, group: state.group * Math.min(state.ca, state.CA), ca: 1, CA: 1 };
    } else if (fn === OPS.endGroup) state = stack.pop() ?? state;
    else if (fn === OPS.clip || fn === OPS.eoClip) clipNext = true;
    else if (fn === OPS.shadingFill) {
      // Unclipped, it paints the whole page: a background.
      const box = state.clip ?? { x: 0, y: 0, w: width, h: height };
      if (box.w > 0 && box.h > 0) out.push({ kind: 'shape', box, ...(state.clipCurved ? { curved: true } : {}), ...(state.ca * state.group < FAINT_ALPHA ? { faint: true } : {}) });
    } else if (fn === OPS.setFillRGBColor && typeof args?.[0] === 'string') state = { ...state, fill: args[0] };
    else if (fn === OPS.setStrokeRGBColor && typeof args?.[0] === 'string') state = { ...state, stroke: args[0] };
    else if (fn === OPS.setDash) state = { ...state, dashed: Array.isArray(args?.[0]) && (args[0] as unknown[]).length > 0 };
    else if (fn === OPS.setFillTransparent) state = { ...state, fill: 'transparent' };
    else if (fn === OPS.setStrokeTransparent) state = { ...state, stroke: 'transparent' };
    else if (fn === OPS.setFillColorN) state = { ...state, fill: 'pattern' };
    else if (fn === OPS.setStrokeColorN) state = { ...state, stroke: 'pattern' };
    else if (fn === OPS.setGState && Array.isArray(args?.[0])) {
      for (const entry of args[0] as unknown[]) {
        if (!Array.isArray(entry)) continue;
        if (entry[0] === 'D' && Array.isArray(entry[1])) state = { ...state, dashed: Array.isArray(entry[1][0]) && entry[1][0].length > 0 };
        if (typeof entry[1] !== 'number') continue;
        if (entry[0] === 'ca') state = { ...state, ca: entry[1] };
        else if (entry[0] === 'CA') state = { ...state, CA: entry[1] };
      }
    } else if (IMAGES.has(fn)) {
      const box = boxThrough(multiply(view, state.ctm), height, 0, 0, 1, 1);
      const shown = MASKS.has(fn) ? seen(state.fill, state.ca) : state.ca * state.group >= FAINT_ALPHA;
      out.push({ kind: 'image', box, ...(shown ? {} : { faint: true }) });
    } else if (fn === OPS.constructPath) {
      const [paint, data, minMax] = args as [number, ArrayLike<number>[] | ArrayLike<number> | null, ArrayLike<number> | null];
      const ok = !!minMax && Number.isFinite(minMax[0]);
      const box = ok ? boxThrough(multiply(view, state.ctm), height, minMax[0], minMax[1], minMax[2], minMax[3]) : undefined;
      if (clipNext && box) state = { ...state, clip: intersect(state.clip, box), clipCurved: state.clipCurved || curvedPath(data) };
      clipNext = false;
      if (!PAINT.has(paint) || !box) continue;
      // Thin lines and the dots where table borders meet are rules; a drawing needs some size.
      const thin = box.h <= 1.5 || box.w <= 1.5 || (box.w <= 3 && box.h <= 3);
      const isFaint = faint(paint);
      // A stroked line's own pieces, for ✦ Recreate as diagram's line check (k-0670b).
      // A long, narrow filled shape is a line too (Word fills an arrow's outline; rules come as thin bars): its middle.
      const bar = !STROKES.has(paint) && Math.max(box.w, box.h) > 12 && Math.min(box.w, box.h) <= Math.max(1.5, Math.max(box.w, box.h) / 12);
      const strokes = isFaint ? [] : STROKES.has(paint) ? pathPieces(data, multiply(view, state.ctm), height) : bar ? [barLine(box)] : [];
      out.push({
        kind: thin ? 'rule' : 'shape',
        box,
        ...(curvedPath(data) ? { curved: true } : {}),
        ...(isFaint ? { faint: true } : {}),
        ...(strokes.length ? { strokes, ...(state.dashed ? { dashed: true } : {}) } : {}),
      });
    }
  }
  return out;
}

/** A long, narrow filled box's middle line, end to end. */
const barLine = (b: PdfBox): number[] =>
  b.w >= b.h ? [b.x, b.y + b.h / 2, b.x + b.w, b.y + b.h / 2] : [b.x + b.w / 2, b.y, b.x + b.w / 2, b.y + b.h];

/** Points a flattened curve is cut into. */
const CURVE_STEPS = 8;
/** The most points one path keeps: a dense chart's series is still a line, not a picture. */
const MAX_PATH_POINTS = 2000;

/**
 * A path's sub-paths as page-space polylines (y up), curves flattened: each a flat
 * `x, y, x, y…` list of two points or more. A closed sub-path ends where it began.
 */
export function pathPieces(data: ArrayLike<number>[] | ArrayLike<number> | null, m: Matrix, height: number): number[][] {
  const parts = !data ? [] : typeof (data as ArrayLike<number>[])[0] === 'number' ? [data as ArrayLike<number>] : (data as ArrayLike<number>[]);
  const out: number[][] = [];
  let points = 0;
  let cur: number[] = [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  const put = (px: number, py: number) => {
    const tx = m[0] * px + m[2] * py + m[4];
    const ty = height - (m[1] * px + m[3] * py + m[5]);
    cur.push(Math.round(tx * 100) / 100, Math.round(ty * 100) / 100);
    points += 1;
  };
  const end = () => {
    if (cur.length >= 4) out.push(cur);
    cur = [];
  };
  for (const d of parts) {
    for (let k = 0; k < d.length && points < MAX_PATH_POINTS; ) {
      const op = d[k];
      if (op === 0) {
        end();
        [x, y] = [d[k + 1], d[k + 2]];
        [sx, sy] = [x, y];
        put(x, y);
        k += 3;
      } else if (op === 1) {
        [x, y] = [d[k + 1], d[k + 2]];
        put(x, y);
        k += 3;
      } else if (op === 2 || op === 3) {
        // A quadratic's control point, raised to the cubic's two.
        const q = (a: number, b: number) => a + ((b - a) * 2) / 3;
        const c =
          op === 2
            ? [d[k + 1], d[k + 2], d[k + 3], d[k + 4], d[k + 5], d[k + 6]]
            : [q(x, d[k + 1]), q(y, d[k + 2]), q(d[k + 3], d[k + 1]), q(d[k + 4], d[k + 2]), d[k + 3], d[k + 4]];
        for (let s = 1; s <= CURVE_STEPS; s++) {
          const t = s / CURVE_STEPS;
          const u = 1 - t;
          const bx = u * u * u * x + 3 * u * u * t * c[0] + 3 * u * t * t * c[2] + t * t * t * c[4];
          const by = u * u * u * y + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t * t * t * c[5];
          put(bx, by);
        }
        [x, y] = [c[4], c[5]];
        k += op === 2 ? 7 : 5;
      } else if (op === 4) {
        if (cur.length >= 2 && (x !== sx || y !== sy)) put(sx, sy);
        [x, y] = [sx, sy];
        k += 1;
      } else k += 1;
    }
    end();
  }
  return out;
}

/** A path with a curve, or a line that is neither level nor upright (a graph's slope). */
function curvedPath(data: ArrayLike<number>[] | ArrayLike<number> | null): boolean {
  const parts = !data ? [] : typeof (data as ArrayLike<number>[])[0] === 'number' ? [data as ArrayLike<number>] : (data as ArrayLike<number>[]);
  for (const d of parts) {
    let x = 0;
    let y = 0;
    for (let k = 0; k < d.length; ) {
      const op = d[k];
      if (op === 0 || op === 1) {
        const nx = d[k + 1];
        const ny = d[k + 2];
        if (op === 1 && Math.abs(nx - x) > 1 && Math.abs(ny - y) > 1) return true;
        x = nx;
        y = ny;
        k += 3;
      } else if (op === 2) return true;
      else if (op === 3) return true;
      else k += 1;
    }
  }
  return false;
}

function fontStyle(page: PdfPageProxy, fontName: string, cache: Map<string, { bold: boolean; italic: boolean }>) {
  const known = cache.get(fontName);
  if (known) return known;
  let style = { bold: false, italic: false };
  try {
    const font = page.commonObjs.get(fontName) as { name?: string; bold?: boolean; black?: boolean; italic?: boolean } | undefined;
    const name = (font?.name ?? '').replace(/^[A-Z]{6}\+/, '');
    style = { bold: !!(font?.bold || font?.black) || BOLD.test(name), italic: !!font?.italic || ITALIC.test(name) };
  } catch {
    // Not loaded: plain.
  }
  cache.set(fontName, style);
  return style;
}

/** One page as layout input (exported for local debugging). */
export async function readPage(pdfjs: Pdfjs, page: PdfPageProxy): Promise<PdfPage> {
  const viewport = page.getViewport({ scale: 1 });
  const view = viewport.transform as Matrix;
  const height = viewport.height;
  const content = await page.getTextContent();
  // The operator list also loads the fonts, whose names say bold and italic.
  const ops = await page.getOperatorList();
  const fonts = new Map<string, { bold: boolean; italic: boolean }>();
  const items: PdfItem[] = [];
  for (const raw of content.items) {
    if (!('str' in raw) || !raw.str) continue;
    const [a, b, c, d, e, f] = multiply(view, raw.transform as Matrix);
    const size = Math.hypot(c, d) || Math.hypot(a, b);
    const rotated = Math.abs(b) > size * 0.05 || Math.abs(c) > size * 0.05 || a < 0;
    const style = raw.fontName ? fontStyle(page, raw.fontName, fonts) : { bold: false, italic: false };
    items.push({
      str: raw.str,
      x: e,
      y: height - f,
      w: raw.width,
      size,
      ...(style.bold ? { bold: true } : {}),
      ...(style.italic ? { italic: true } : {}),
      ...(rotated ? { rotated: true } : {}),
    });
  }
  return { width: viewport.width, height, items, graphics: graphicsOf(ops, pdfjs.OPS, view, height, viewport.width) };
}

function titleOf(info: unknown): string | undefined {
  const raw = (info as { Title?: unknown } | undefined)?.Title;
  if (typeof raw !== 'string') return undefined;
  const title = raw
    .replace(/^Microsoft (Word|PowerPoint) - /i, '')
    .replace(/\.(docx?|pptx?|pdf|pages|odt)$/i, '')
    .trim();
  return GENERIC_TITLE.test(title) ? undefined : title;
}

/** Render each page with figures once (lines come in page order), crop each figure to PNG, and let the caller store it. */
/**
 * A figure's crop scale (k-0670c): 2× (144 dpi) for a large figure; a small one is drawn finer,
 * up to 4× (288 dpi), until its longer side reaches `CROP_SIDE` pixels, so subscripts on small
 * figures stay readable. At Gemini's default media resolution a picture costs the same tokens
 * at either size; only a small figure's stored bytes grow.
 */
export const CROP_SIDE = 768;
export const cropScale = (box: PdfBox, pad = 4) => Math.min(4, Math.max(2, CROP_SIDE / Math.max(box.w + pad * 2, box.h + pad * 2)));

async function cropFigures(doc: PdfDoc, lines: PdfLine[], prepareImage: NonNullable<ReadPdfOptions['prepareImage']>, preparePage?: ReadPdfOptions['preparePage']): Promise<void> {
  const pad = 4;
  // Each page is rendered once, at the finest scale its figures need.
  const pageScale = new Map<number, number>();
  for (const line of lines) if (line.figure) pageScale.set(line.page, Math.max(pageScale.get(line.page) ?? 2, cropScale(line.figure, pad)));
  let renderedPage = 0;
  let canvas: HTMLCanvasElement | null = null;
  let pageKey: string | null = null;
  for (const line of lines) {
    if (!line.figure) continue;
    try {
      if (renderedPage !== line.page) {
        renderedPage = line.page;
        canvas = null;
        pageKey = null;
        const page = await doc.getPage(line.page);
        const viewport = page.getViewport({ scale: pageScale.get(line.page) ?? 2 });
        const target = document.createElement('canvas');
        target.width = Math.ceil(viewport.width);
        target.height = Math.ceil(viewport.height);
        const ctx = target.getContext('2d');
        if (!ctx) continue;
        await page.render({ canvasContext: ctx, canvas: target, viewport, intent: RENDER_INTENT }).promise;
        canvas = target;
        if (preparePage) {
          const blob = await pagePictureBlob(target, target.width, target.height).catch(() => null);
          pageKey = blob ? await preparePage(blob).catch(() => null) : null;
        }
      }
      if (!canvas) continue;
      const box = line.figure;
      const scale = pageScale.get(line.page) ?? 2;
      const own = cropScale(box, pad) / scale;
      const sx = Math.max(0, (box.x - pad) * scale);
      const sy = Math.max(0, canvas.height - (box.y + box.h + pad) * scale);
      const sw = Math.min(canvas.width - sx, (box.w + pad * 2) * scale);
      const sh = Math.min(canvas.height - sy, (box.h + pad * 2) * scale);
      if (sw < 4 || sh < 4) continue;
      const crop = document.createElement('canvas');
      crop.width = Math.round(sw * own);
      crop.height = Math.round(sh * own);
      crop.getContext('2d')?.drawImage(canvas, sx, sy, sw, sh, 0, 0, crop.width, crop.height);
      const blob = await new Promise<Blob | null>((resolve) => crop.toBlob(resolve, 'image/png'));
      const image = blob && (await prepareImage(blob));
      // The figure's words (k-0670) and lines (k-0670b) stay with its picture.
      if (image)
        line.image = {
          ...image,
          ...(line.image?.words ? { words: line.image.words } : {}),
          ...(line.image?.lines ? { lines: line.image.lines } : {}),
          ...(pageKey ? { page: pageKey } : {}),
          sizePt: { w: Math.round(box.w), h: Math.round(box.h) },
        };
    } catch {
      // The slot stays for the teacher to fill.
    }
  }
}

const withTimeout = <T>(promise: Promise<T>, ms: number, check: () => Error | null): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const started = Date.now();
    const tick = setInterval(() => {
      const failure = check();
      if (failure || Date.now() - started > ms) {
        clearInterval(tick);
        reject(failure ?? new Error('timed out'));
      }
    }, 100);
    promise.then(
      (value) => {
        clearInterval(tick);
        resolve(value);
      },
      (error: unknown) => {
        clearInterval(tick);
        reject(error);
      },
    );
  });

interface OpenedPdf {
  task: { destroy(): Promise<void> };
  doc: PdfDoc;
  pdfjs: Pdfjs;
}

/** pdf.js loaded and the file opened, on the worker or (when it will not start) this thread. */
async function openPdf(bytes: ArrayBuffer): Promise<OpenedPdf | PdfReadError> {
  if (!looksLikePdf(bytes)) return { kind: 'notPdf' };
  let lib: typeof import('./pdfjs');
  try {
    lib = await import('./pdfjs');
  } catch {
    return { kind: 'unreadable' };
  }
  const open = async () => {
    // pdf.js takes ownership of the buffer it is given; the caller keeps theirs.
    const task = lib.pdfjsLib().getDocument({ data: new Uint8Array(bytes.slice(0)), fontExtraProperties: true, verbosity: 0 });
    try {
      return { task, doc: await withTimeout(task.promise, OPEN_TIMEOUT_MS, lib.workerFailure) };
    } catch (error) {
      void task.destroy();
      throw error;
    }
  };
  // A file read just before (the text pass, then the scan's pages) may still be closing.
  const settled = async () => {
    try {
      return await open();
    } catch (error) {
      if (!/being destroyed/i.test((error as Error)?.message ?? '')) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
      return open();
    }
  };
  let opened: Awaited<ReturnType<typeof open>>;
  try {
    opened = await settled();
  } catch (error) {
    if ((error as { name?: string })?.name === 'PasswordException') return { kind: 'encrypted' };
    if (!lib.workerFailure()) return { kind: 'unreadable' };
    // The worker would not start (a webview that refuses it): parse on this thread instead.
    try {
      await lib.useMainThread();
      opened = await open();
    } catch (again) {
      return { kind: (again as { name?: string })?.name === 'PasswordException' ? 'encrypted' : 'unreadable' };
    }
  }
  return { ...opened, pdfjs: lib.pdfjsLib() };
}

/** One page of a scan, rendered for text recognition. */
export interface RenderedPage {
  /** 1-based. */
  page: number;
  pages: number;
  png: Uint8Array;
  /** Image pixels per PDF point. */
  scale: number;
}

/** Pixels past this on a side are never rendered (a poster-sized page). */
const MAX_RENDER_SIDE = 4000;

/**
 * Render a PDF's pages one at a time to PNG at `dpi` (browser only), for text recognition.
 * Only the page being rendered is held. Rejects with `PdfReadError`-shaped `{ kind }` when the
 * file will not open; stops between pages when `signal` aborts.
 */
export async function* renderPdfPages(bytes: ArrayBuffer, options: { dpi?: number; signal?: AbortSignal } = {}): AsyncGenerator<RenderedPage> {
  const opened = await openPdf(bytes);
  if ('kind' in opened) throw opened;
  const { task, doc } = opened;
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      if (options.signal?.aborted) return;
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min((options.dpi ?? 200) / 72, MAX_RENDER_SIDE / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw { kind: 'unreadable' } satisfies PdfReadError;
      // A scan on a transparent page would read as black on black.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, canvas, viewport, intent: RENDER_INTENT }).promise;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      canvas.width = 0;
      canvas.height = 0;
      page.cleanup();
      if (!blob) throw { kind: 'unreadable' } satisfies PdfReadError;
      yield { page: n, pages: doc.numPages, png: new Uint8Array(await blob.arrayBuffer()), scale };
    }
  } finally {
    await task.destroy().catch(() => undefined);
  }
}

/** Read a `.pdf` file. Errors come back as `{ kind }`; a scan reads as image lines only (`analyseLines` → `scan`). */
export async function readPdf(bytes: ArrayBuffer, options: ReadPdfOptions = {}): Promise<PdfRead | PdfReadError> {
  const opened = await openPdf(bytes);
  if ('kind' in opened) return opened;
  const { task, doc, pdfjs } = opened;
  try {
    const pages: PdfPage[] = [];
    for (let n = 1; n <= doc.numPages; n++) pages.push(await readPage(pdfjs, await doc.getPage(n)));
    const layout = layoutPdf(pages, { vectors: true });
    options.onFigures?.(layout.lines.flatMap((l) => (l.figure ? [{ page: l.page, box: l.figure }] : [])));
    const hasText = pages.some((p) => p.items.some((it) => it.str.trim()));
    if (options.prepareImage && hasText && typeof document !== 'undefined') await cropFigures(doc, layout.lines, options.prepareImage, options.preparePage);
    const meta = await doc.getMetadata().catch(() => null);
    const title = titleOf(meta?.info) ?? layout.heading;
    const lines = toSourceLines(
      layout.lines.map((line) => {
        const { figure, ...rest } = line;
        void figure;
        return rest;
      }),
    );
    return { lines, source: 'pdf', pages: doc.numPages, ...(title ? { title } : {}), ...(layout.chrome ? { chrome: layout.chrome } : {}) };
  } catch {
    return { kind: 'unreadable' };
  } finally {
    await task.destroy().catch(() => undefined);
  }
}
