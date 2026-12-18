import { exampleParts, lettersAsked, MAX_PARTS, orderedParts } from './layout';
import type { LqDraftRequest, LqExample } from './types';

export { MAX_PARTS };

/**
 * How big a drafted long question should be (u-28of): its total marks and its number of
 * parts. The teacher's typed words win ("one part, 3 marks"), then what ⚙ is set to, then,
 * with ⚙ on Any, the shape of the long questions the teacher picked as references. With
 * none of these the model picks a size that fits the request: Any never means 10 marks.
 */

/** A size the draft should keep: one number exactly, or a range when it comes from references. */
export interface SizeRange {
  min: number;
  max: number;
}

/** Marks and parts, each one exact (typed or set), a range (the references'), or absent (Any: the model fits the request). */
export interface DraftSize {
  marks?: SizeRange;
  parts?: SizeRange;
}

const WORD_NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, single: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12,
};
const numberOf = (word: string): number | undefined => (/^\d+$/.test(word) ? Number(word) : WORD_NUMBERS[word.toLowerCase()]);

const EN_NUM = '(\\d{1,2}|a|an|one|single|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
const ZH_NUM = '(\\d{1,2}|十[一二]?|[一二兩三四五六七八九])';

/** The highest total a teacher may ask for in words; a bigger number is not about marks. */
const MAX_MARKS = 20;

/**
 * The size the teacher's own words ask for: "3 marks", "a 4-mark question", "one part",
 * "no parts", "3分", "兩個分題", "不要分題". Only what it states; nothing guessed.
 */
export function typedSize(text: string): { marks?: number; parts?: number } {
  const out: { marks?: number; parts?: number } = {};
  const marks =
    text.match(new RegExp(`\\b${EN_NUM}[\\s-]*marks?\\b`, 'i')) ??
    text.match(new RegExp(`${ZH_NUM}\\s*分(?![題析別鐘配佈數類享])`));
  const m = marks ? numberOf(marks[1]) : undefined;
  if (m && m <= MAX_MARKS) out.marks = m;
  if (/\b(no|without)\s+(sub-?)?(parts|questions)\b/i.test(text) || /(不要|不用|沒有|無需|不設)(任何)?(分題|小題)/.test(text)) {
    out.parts = 1;
  } else {
    const parts =
      text.match(new RegExp(`\\b${EN_NUM}[\\s-]*(?:sub-?)?parts?\\b`, 'i')) ??
      text.match(new RegExp(`${ZH_NUM}\\s*(?:個|條)?\\s*(?:分題|小題)`));
    const p = parts ? numberOf(parts[1]) : undefined;
    if (p && p <= MAX_PARTS) out.parts = p;
  }
  return out;
}

/**
 * A reference's parts as a teacher counts them: a question with no parts is one task, and an
 * excerpt that is one empty part over sub-parts (HKDSE 2025 Q2(b): (i), (ii)) is its sub-parts
 * (k-0970, `./layout.ts:exampleParts`).
 */
export const partsOf = (example: Pick<LqExample, 'question'>): number => Math.max(1, exampleParts(example).length);

const rangeOf = (values: readonly number[]): SizeRange | undefined => {
  const kept = values.filter((v) => Number.isFinite(v) && v > 0);
  return kept.length ? { min: Math.min(...kept), max: Math.max(...kept) } : undefined;
};

const exact = (n: number | undefined): SizeRange | undefined => (n ? { min: n, max: n } : undefined);

/**
 * The size one request asks for. `asked`: the teacher's words (a size, or a layout told in order); `set`: ⚙'s total and parts
 * (undefined = Any); `picked`: the long questions the teacher picked as references.
 * Each of marks and parts is decided on its own: typed, else set, else the references'.
 */
export function draftSize(asked: string, set: { marks?: number; parts?: number }, picked: readonly Pick<LqExample, 'marks' | 'question'>[]): DraftSize {
  const typed = typedSize(asked);
  const marks = exact(typed.marks ?? set.marks) ?? rangeOf(picked.map((e) => e.marks));
  // k-0970: a layout told in the words ("the first sub-part … the second …", "parts (a) and (b)") is a typed size too.
  const parts = exact(typed.parts ?? orderedParts(asked) ?? lettersAsked(asked) ?? set.parts) ?? rangeOf(picked.map(partsOf));
  return { ...(marks ? { marks } : {}), ...(parts ? { parts } : {}) };
}

/** One exact number, when the range is one. */
export const exactly = (range: SizeRange | undefined): number | undefined => (range && range.min === range.max ? range.min : undefined);

/** A range as the model reads it: "3" or "2–3". */
export const rangeText = (range: SizeRange): string => (range.min === range.max ? String(range.min) : `${range.min}–${range.max}`);

/** A request's size: the one its caller worked out, else ⚙'s exact marks and parts (Any = absent). */
export function requestSize(request: Pick<LqDraftRequest, 'size' | 'marks' | 'parts'>): DraftSize {
  if (request.size) return request.size;
  const marks = exact(request.marks);
  const parts = exact(request.parts);
  return { ...(marks ? { marks } : {}), ...(parts ? { parts } : {}) };
}

/** How far a number sits outside a range (0 inside it). */
export const distance = (n: number, range: SizeRange): number => (n < range.min ? range.min - n : n > range.max ? n - range.max : 0);
