import { expect, it } from 'vitest';
import type { OcrLine } from '@/platform/ocr';
import { screenshotText } from './screenshot';

const line = (text: string, x: number, y: number, score = 0.98): OcrLine => ({ text, score, box: [[x, y], [x + 100, y], [x + 100, y + 20], [x, y + 20]] });
const read = (lines: OcrLine[]) => screenshotText({ width: 800, height: 600, lines, ms: 1 });

it('joins wrapped lines, keeps rows and paragraphs, and drops smudges', () => {
  const { text, unsure } = read([line('price of $6.', 0, 24), line('Fares rise to a new', 0, 0), line('2024', 0, 80), line('$5', 200, 82), line('~', 400, 82, 0.2), line('票價上調', 0, 140), line('兩成', 0, 164)]);
  expect(text).toBe('Fares rise to a new price of $6.\n2024 $5\n票價上調兩成');
  expect(unsure).toBe(false);
});

it('says when a picture was hard to read, and gives no words for an empty one', () => {
  expect(read([line('Fares rise', 0, 0, 0.6)]).unsure).toBe(true);
  expect(read([]).text).toBe('');
});
