import type { ImageBlock } from '@/model/types';
import { readFigure, strokesOfPicture } from './lines';

/**
 * Pictures that are plainly not diagrams, told apart in code before any AI call (k-0670c, audit
 * item 1): no credits are spent on them. The dialog says what it found and keeps "Try anyway",
 * which sends the picture regardless.
 *
 * - `tiny`: a mark, not a figure (a side under 30 pt; under 60 pt with no words and no figure
 *   lines);
 * - `box`: a lone small rectangle and nothing else (an answer box drawn as a picture; a large
 *   one is often the frame round a diagram held as an image, so it is sent);
 * - `furniture`: only the page's own words ("Go on to the next page", "Turn over", a page number)
 *   on a small picture.
 *
 * The size is read in points only where it is known: `ImageBlock.pictureSizePt` (a PDF's figure
 * since k-0670c), or a PDF's crop from before (2× with 4 pt of padding). A scan's crop has its
 * own scale, so only the box and furniture rules apply to it.
 */
export type Screened = 'tiny' | 'box' | 'furniture';

/** Words a paper prints on every page, never on a figure. */
const FURNITURE =
  /^(?:go on to the next page|turn over|please turn over|end of (?:paper|section [a-z])|end of the paper|blank page|this page is blank|answers written in the margins will not be marked|page \d+|\d+|[A-Z0-9 .-]*(?:mock|exam|paper)[A-Z0-9 .-]*-\d+|請翻頁|試卷完|全卷完|完|續下頁|寫於邊界以外的答案，將不予評閱)$/i;

/** The picture's size in points, when it was cut from a PDF's text layer. */
function sizeInPoints(block: ImageBlock): { w: number; h: number } | undefined {
  if (block.pictureSizePt) return block.pictureSizePt;
  // Imported before k-0670c: cropped at 2× with 4 pt of padding.
  if (!block.pictureLines || !block.naturalWidthPx || !block.naturalHeightPx) return undefined;
  return { w: block.naturalWidthPx / 2 - 8, h: block.naturalHeightPx / 2 - 8 };
}

/** Why a picture is not worth an AI call, or null when it may be a diagram. */
export function screenPicture(block: ImageBlock): Screened | null {
  const words = (block.pictureWords ?? []).map((w) => w.trim()).filter(Boolean);
  const reading = block.pictureLines?.length ? readFigure(strokesOfPicture(block.pictureLines)) : null;
  const figureLines = reading ? reading.lines.length + (reading.axes ? 2 : 0) : 0;
  const size = sizeInPoints(block);
  const small = size ? Math.min(size.w, size.h) : Infinity;
  if (small < 30) return 'tiny';
  if (small < 60 && !words.length && !figureLines) return 'tiny';
  // Only a small box: a large one is often the frame round a diagram held as an image (k-0670c corpus).
  const large = size ? Math.max(size.w, size.h) : Infinity;
  if (!words.length && reading && !figureLines && large < 120 && loneBox(block)) return 'box';
  if (words.length && words.every((w) => FURNITURE.test(w)) && small < 120) return 'furniture';
  return null;
}

/** The picture's lines are one rectangle: a closed box, or up to four square sides, every point on its edge. */
function loneBox(block: ImageBlock): boolean {
  const lines = block.pictureLines ?? [];
  if (!lines.length || lines.length > 4) return false;
  const pts = lines.flatMap((l) => l.d.flatMap((v, k) => (k % 2 === 0 ? [[v, l.d[k + 1]] as const] : [])));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  if (x1 - x0 <= 0 || y1 - y0 <= 0) return false;
  const near = Math.max(x1 - x0, y1 - y0) * 0.03;
  return pts.every(([x, y]) => Math.abs(x - x0) <= near || Math.abs(x - x1) <= near || Math.abs(y - y0) <= near || Math.abs(y - y1) <= near);
}
