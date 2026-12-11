import { plain } from '@/model/text';
import type { InlineRun, LanguageMode, RichText } from '@/model/types';
import type { RenderNode, TextNode } from '@/render/ir';
import { MARK_SCHEME_WORDING } from '@/render/markScheme';

/**
 * HKEAA's allocation notation in a long question's plain-text answer, shown on the bank's card
 * as a marking scheme shows the same rules (the user's u-6yzr, option 1). Some leaves of the LQ
 * pack keep their scheme as the public PDF prints it, words and notation in one text: "@2; max:
 * 4", and the PDF's own spellings "2@; max: 4", "1@, max: 2", "1 @, max : 3*". The data stays as
 * it is; only the card's Teacher view moves a line's notation into the marks column, written as
 * `render/markScheme.ts` writes a group's rules: "2@" on the line, then "max: 4" on a line of its
 * own under it.
 *
 * Only a line that **ends** in the notation moves, its words (if any) staying where they were:
 * "- any other relevant point @ 1; max: 2". A line where the notation sits inside the prose
 * ("(1) for naming + @1; max: 3 for reasons") or carries other words after it ("@4; anyone",
 * "2@ x 3", "@1+1; max: 4") prints as HKEAA wrote it: guessing what those mean is a marker's
 * call, not the card's. Word copy and the paper never pass through here.
 */

/** A line's notation tail: its words before it, `n@`, and `max: m` if it says one. */
export interface NotationLine {
  /** The line's words before the notation, trimmed; '' for a line of notation only. */
  words: string;
  each: number;
  max?: number;
  /** A trailing "*" (the PDF's footnote mark), kept on the last label. */
  star?: true;
}

// Words, if any, end at a space before the notation, so "Q12@" is never read as "12@".
const NOTATION_TAIL = /^(?:(.*\S)\s+)?(?:(\d+)\s*@|@\s*(\d+))(?:\s*[;,]\s*max\.?\s*:?\s*(\d+))?\s*(\*)?\s*$/i;

/** The notation a line ends in, or undefined when it ends in anything else. */
export function parseNotation(line: string): NotationLine | undefined {
  const match = NOTATION_TAIL.exec(line);
  if (!match) return undefined;
  const each = Number(match[2] ?? match[3]);
  if (!(each > 0)) return undefined;
  return {
    words: (match[1] ?? '').trim(),
    each,
    ...(match[4] !== undefined ? { max: Number(match[4]) } : {}),
    ...(match[5] ? { star: true as const } : {}),
  };
}

/** Runs split at each hard line break, every run keeping its own formatting. */
function runLines(runs: RichText): RichText[] {
  const lines: RichText[] = [[]];
  for (const run of runs) {
    run.text.split(/\r?\n/).forEach((piece, index) => {
      if (index > 0) lines.push([]);
      if (piece) lines[lines.length - 1].push({ ...run, text: piece });
    });
  }
  return lines;
}

/** The first `length` characters of a line's runs. */
function takeChars(runs: RichText, length: number): RichText {
  const out: InlineRun[] = [];
  let left = length;
  for (const run of runs) {
    if (left <= 0) break;
    out.push(run.text.length <= left ? run : { ...run, text: run.text.slice(0, left) });
    left -= run.text.length;
  }
  return out;
}

/** Lines joined back with the hard breaks between them. */
function joinLines(lines: RichText[]): RichText {
  return lines.flatMap((line, index) => (index > 0 ? [{ text: '\n' }, ...line] : line));
}

const ANSWER_EDITS = new Set(['questionAnswer', 'partAnswer', 'subPartAnswer']);

/** A leaf's model answer text (`registry/structured.ts:pushAnswer`). */
const isAnswerText = (node: RenderNode): node is TextNode =>
  node.kind === 'text' && node.style === 'Marking Scheme' && node.edit !== undefined && ANSWER_EDITS.has(node.edit.kind);

/** The one side `language` prints, or undefined when two would (bilingual with both written). */
function printedSide(node: TextNode, language: LanguageMode): 'en' | 'zh' | undefined {
  if (language === 'en' || language === 'zh') return language;
  const en = node.text.en.length > 0;
  const zh = node.text.zh.length > 0;
  if (en && zh) return undefined;
  return zh ? 'zh' : 'en';
}

function withNotationLines(node: TextNode, language: LanguageMode): TextNode[] {
  const side = printedSide(node, language);
  if (!side) return [node];
  const lines = runLines(node.text[side]);
  const parsed = lines.map((line) => parseNotation(plain(line)));
  if (!parsed.some(Boolean)) return [node];

  const out: TextNode[] = [];
  const chunk = (text: RichText, trail?: TextNode['trail']) => {
    // A label with no words beside it still holds a line (a no-break space): a paragraph of
    // only a float has no height, and its label would ride up beside the next line's words.
    const words = text.length > 0 ? text : [{ text: '\u00a0' }];
    out.push({ ...node, text: { en: [], zh: [], [side]: words }, ...(trail ? { trail } : {}) });
  };
  let pending: RichText[] = [];
  const flush = () => {
    if (pending.some((line) => plain(line).trim())) chunk(joinLines(pending));
    pending = [];
  };
  lines.forEach((line, index) => {
    const notation = parsed[index];
    if (!notation) {
      pending.push(line);
      return;
    }
    flush();
    const star = notation.star ? '*' : '';
    const each = MARK_SCHEME_WORDING.at(notation.each);
    const words = takeChars(line, plain(line).indexOf(notation.words) + notation.words.length);
    if (notation.max === undefined) {
      chunk(notation.words ? words : [], star ? { en: [{ text: `${plain(each.en)}${star}` }], zh: [{ text: `${plain(each.zh)}${star}` }] } : each);
      return;
    }
    const max = MARK_SCHEME_WORDING.max(notation.max);
    chunk(notation.words ? words : [], each);
    chunk([], star ? { en: [{ text: `${plain(max.en)}${star}` }], zh: [{ text: `${plain(max.zh)}${star}` }] } : max);
  });
  flush();
  return out;
}

/**
 * The card's nodes with each answer line's notation in the marks column (see above). Nodes
 * other than a leaf's model answer text, and answers without such a line, come back as they were.
 */
export function withNotationInMarksColumn(nodes: readonly RenderNode[], language: LanguageMode): RenderNode[] {
  return nodes.flatMap((node): RenderNode[] => (isAnswerText(node) ? withNotationLines(node, language) : [node]));
}
