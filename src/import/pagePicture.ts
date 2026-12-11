/**
 * The whole page a picture was cut from, small (k-0670b): ✦ Recreate as diagram sends it beside
 * the picture as context (a label the crop cut off, the question's options, a blurred scan).
 * The longer side `PAGE_SIDE` pixels, JPEG: ~1,100 tokens to Gemini, ~100 KB kept. Browser only.
 */
export const PAGE_SIDE = 1024;
const QUALITY = 0.7;

/** A rendered page (a canvas, a decoded bitmap) shrunk to `PAGE_SIDE` as JPEG on white. */
export async function pagePictureBlob(source: CanvasImageSource, width: number, height: number): Promise<Blob | null> {
  if (typeof document === 'undefined' || !(width > 0) || !(height > 0)) return null;
  const scale = Math.min(1, PAGE_SIDE / Math.max(width, height));
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(width * scale));
  out.height = Math.max(1, Math.round(height * scale));
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(source, 0, 0, out.width, out.height);
  const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/jpeg', QUALITY));
  out.width = 0;
  out.height = 0;
  return blob;
}
