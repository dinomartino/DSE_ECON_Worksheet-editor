/**
 * How many answer lines a part-less long question keeps when its box runs past the bottom
 * of its sheet (`Preview.tsx`'s trim, which writes the count into the model, outside undo).
 *
 * The trim was written when such a question was one block the paginator could only move
 * whole, so a box that ran past the edge had nowhere to go. Since k-0178 the paginator
 * splits a question's answer lines across sheets ("One taller than a page is still split"):
 * its first piece then ends at the edge of one sheet and the rest goes on the next. Read as
 * an overflow, that piece made the trim cut one line per pass until one was left, and every
 * line the teacher added came straight back off (k-0972, user u-n9ez: "always restores back
 * to having one answer line").
 *
 * So: a question drawn in more than one piece has somewhere to spill and is never trimmed.
 * One piece past the edge by more than a pixel (a sub-pixel wobble must not trim a question
 * that exactly fills its page) loses the lines that hang over it, never below `min`.
 * `undefined` = leave the teacher's count alone.
 */
export function trimmedAnswerLines(input: {
  /** The question's `answerSpace` now. */
  lines: number;
  /** How many pieces of the question the sheets draw (1 = all on one sheet). */
  pieces: number;
  /** How far the (only) piece's bottom is past the sheet's usable edge, page px; ≤ 0 = inside. */
  pastPx: number;
  /** One dotted line's advance, page px. */
  advancePx: number;
  min: number;
}): number | undefined {
  const { lines, pieces, pastPx, advancePx, min } = input;
  if (pieces !== 1 || lines <= min || pastPx <= 1 || advancePx <= 0) return undefined;
  const keep = Math.max(min, lines - Math.ceil(pastPx / advancePx));
  return keep < lines ? keep : undefined;
}
