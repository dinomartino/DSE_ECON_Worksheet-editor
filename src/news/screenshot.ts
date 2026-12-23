import type { OcrLine, OcrResult } from '@/platform/ocr';

/** Below this a line is a smudge or an icon. */
const MIN_SCORE = 0.5;
/** Below this on average, the teacher is told to look closely. */
const SURE = 0.85;

interface Box { line: OcrLine; left: number; top: number; bottom: number }

/**
 * A screenshot's recognised lines as paragraphs (k-1028): lines side by side make one row, a gap
 * taller than half a line starts a paragraph. The teacher reads and corrects it before the AI does.
 */
export function screenshotText(result: OcrResult): { text: string; unsure: boolean } {
  const boxes: Box[] = result.lines
    .filter((line) => line.score >= MIN_SCORE && line.text.trim())
    .map((line) => ({ line, left: Math.min(...line.box.map((p) => p[0])), top: Math.min(...line.box.map((p) => p[1])), bottom: Math.max(...line.box.map((p) => p[1])) }))
    .sort((a, b) => a.top - b.top);
  const rows: Box[][] = [];
  for (const box of boxes) {
    const row = rows.at(-1);
    const middle = (box.top + box.bottom) / 2;
    if (row && middle < row[0].bottom && middle > row[0].top) row.push(box);
    else rows.push([box]);
  }
  let text = '';
  let last: Box | undefined;
  for (const row of rows) {
    const words = row.sort((a, b) => a.left - b.left).map((b) => b.line.text.trim()).join(' ');
    const height = row[0].bottom - row[0].top;
    if (!last) text = words;
    else if (row[0].top - last.bottom > height * 0.5) text += `\n${words}`;
    else text += /[\u3000-\u9fff\uff00-\uffef]$/.test(text) && /^[\u3000-\u9fff\uff00-\uffef]/.test(words) ? words : ` ${words}`;
    last = row[0];
  }
  const sure = boxes.reduce((n, b) => n + b.line.score, 0) / Math.max(1, boxes.length);
  return { text, unsure: sure < SURE };
}
