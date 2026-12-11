import type { Worksheet } from './types';

/**
 * The colour answers print in (u-7vm4): the model answers and marking schemes on the teacher
 * copy, in the Marking scheme view and in Word (the `Marking Scheme` style). A *document*
 * property chosen in Setup, so a paper prints the same on every machine. Absent = this blue,
 * the one the page showed before the setting existed. A run's own colour (the format bar)
 * still wins over it, as over any style colour.
 */
export const DEFAULT_ANSWER_COLOUR = '4A30C2';

/** The colours Setup offers first; any other six-digit colour is typed or picked. */
export const ANSWER_COLOUR_CHOICES = ['4A30C2', '1F4E79', 'C00000', '2E7D32', '6A1B9A', '000000'] as const;

const HEX = /^[0-9A-F]{6}$/;

/** `value` as stored: six upper-case hex digits without `#`, or undefined when it is not a colour. */
export function normaliseAnswerColour(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const hex = value.trim().replace(/^#/, '').toUpperCase();
  return HEX.test(hex) ? hex : undefined;
}

/** The document's answer colour, as six hex digits; a missing or unreadable value reads as the default. */
export function answerColourOf(worksheet: Pick<Worksheet, 'answerColor'>): string {
  return normaliseAnswerColour(worksheet.answerColor) ?? DEFAULT_ANSWER_COLOUR;
}

/** CSS for the answer colour (`#4A30C2`). */
export function answerColourCss(worksheet: Pick<Worksheet, 'answerColor'>): string {
  return `#${answerColourOf(worksheet)}`;
}

/**
 * The document with answers in `colour`: the default (or anything that is not a colour)
 * removes the field, so a document switched back saves and exports as one that never had
 * it. The same object when nothing changes, so `commit` records no undo step for a no-op.
 */
export function withAnswerColour(worksheet: Worksheet, colour: string | undefined): Worksheet {
  const hex = normaliseAnswerColour(colour);
  const stored = hex === undefined || hex === DEFAULT_ANSWER_COLOUR ? undefined : hex;
  if (worksheet.answerColor === stored) return worksheet;
  const next: Worksheet = { ...worksheet, answerColor: stored };
  if (stored === undefined) delete next.answerColor;
  return next;
}

/**
 * The inline style a sheet carries so its `Marking Scheme` text takes the answer colour
 * (`Preview.tsx` STYLE_CLASS reads `--answer-colour`). Spread into a React style object.
 */
export function answerColourStyle(worksheet: Pick<Worksheet, 'answerColor'>): Record<'--answer-colour', string> {
  return { '--answer-colour': answerColourCss(worksheet) };
}
