import type { Diagram } from '@/model/diagram';
import type { LanguageMode, PictureLine } from '@/model/types';
import { diagramSize, diagramSvg } from '@/render/diagram';
import { describeLine, matchLines, readFigure, strokesOfPicture, strokesOfSvg } from './lines';
import type { LineCheck, RecreateIssue } from './types';

/**
 * The copy against the picture's own words (k-0670, tightened in k-0670c from the audit): what
 * the file printed inside the picture (`pictureWords`: a PDF's text, or what a scan's text
 * recognition read) and what the model says it read there (`seen`). Read off the copy as it
 * prints (its SVG's text), so curve names, ticks, area letters, chart categories and flow
 * boxes all count.
 *
 * - a label the model read on the picture and the copy does not print → error (repaired once);
 * - a label a PDF printed in the picture and the copy does not print → error too: the file's
 *   own text is clean; a scan's recognised label only → look (recognition misreads);
 * - a label the copy prints that neither has → look (it was added);
 * - a longer word (an axis title, a category, 中文 words on a 中文 copy) the copy does not print → look.
 *
 * Labels are read only from short words, never out of a sentence the importer took into the
 * picture ("is a progressive tax <== WRONG" holds no label "a" or "WRONG"), and case counts:
 * point a is not area A.
 */

/** A label: a symbol the paper prints on a figure (D, S₁, Q_2, Pc, MC, LRAS, E0, a), not a word. */
const LABEL = /^(?:[A-Z]{1,5}|[A-Z][a-z]|[a-z])(?:_\{?[0-9a-z]{1,2}\}?|[0-9]{1,2}|[₀-₉]{1,2})?['′’]?$/;
/** The origin is drawn by every diagram, labelled or not. */
const ORIGIN = new Set(['0', 'O']);
/** Words too common to check. */
const STOP = new Set(['the', 'and', 'of', 'for', 'per', 'with', 'from', 'unit', 'units', 'figure', 'diagram', 'graph']);
/** Han characters, two or more: a 中文 word on a figure. */
const HAN = /[\u3400-\u9fff]{2,}/g;

/** Every text the diagram prints, one entry per text element (a subscript joined to its base). */
export function printedTexts(diagram: Diagram, language: LanguageMode, widthPx = 320): string[] {
  const svg = diagramSvg(diagram, { ...diagramSize(diagram, widthPx, language), language, answers: 'show' });
  return [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)]
    .map((m) => decode(m[1].replace(/<[^>]+>/g, '')).trim())
    .filter(Boolean);
}

function decode(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}

/** One word item's tokens: "Price ($)" → Price, ($); "S1, S2" → S1, S2. */
const split = (w: string) => w.split(/[\s,;]+/).map((t) => t.replace(/^[(（[]+|[)）\].:：]+$/g, '')).filter(Boolean);

/** A sentence the importer took into the picture (an option's text, a note), not a figure's word. */
export function isProse(item: string): boolean {
  const t = item.trim();
  if (t.length > 40 || /[.?!。？！]$/.test(t)) return true;
  // A key beside the figure ("MR: marginal revenue", "Q: quantity"): it explains a symbol the figure
  // prints, it is no label itself (k-0670e: a scan's key failed a right copy for "MC" and "Q").
  if (KEY_LINE.test(t)) return true;
  return split(t).filter((w) => /^[a-z][a-z'-]+$/.test(w)).length >= 3;
}

/** A symbol, a colon, then words in lower case: one line of a figure's key. */
const KEY_LINE = /^[A-Z][A-Za-z]{0,4}[0-9₀-₉]?\s*[:：]\s*[a-z][a-z' -]*[a-z]$/;

/** The tokens of the items that are not prose. */
const tokens = (words: readonly string[]) => words.filter((w) => !isProse(w)).flatMap(split);

const isLabel = (t: string) => LABEL.test(t) && !ORIGIN.has(t);

/** A label's key: its subscript written plain, case kept (point a ≠ area A), a prime as '. */
export const labelKey = (t: string) =>
  t
    .replace(/[₀-₉]/g, (d) => String(d.charCodeAt(0) - 0x2080))
    .replace(/[_{}\s]/g, '')
    .replace(/[′’]$/, "'");

export function labelsOf(words: readonly string[]): string[] {
  const out: string[] = [];
  for (const t of tokens(words)) {
    if (!isLabel(t)) continue;
    const k = labelKey(t);
    if (k && !out.includes(k)) out.push(k);
  }
  return out;
}

/** Content words: English 4+ letters (not a label), lower case; 中文 runs of two or more characters. */
function wordsOf(words: readonly string[], language: 'en' | 'zh'): string[] {
  const out: string[] = [];
  const items = words.filter((w) => !isProse(w));
  if (language === 'zh') {
    for (const item of items) for (const m of item.matchAll(HAN)) if (!out.includes(m[0])) out.push(m[0]);
    return out;
  }
  for (const t of items.flatMap(split)) {
    const w = t.toLowerCase();
    if (isLabel(t) || !/^[a-z][a-z-]{3,}$/.test(w) || STOP.has(w) || out.includes(w)) continue;
    out.push(w);
  }
  return out;
}

const names = (list: string[]) => list.join(', ');

/**
 * `clean`: the picture's words are a PDF's own text (a missing label is then an error); false
 * for a scan's recognised words or an older import (a missing label only there is a look).
 */
export function checkWords(diagram: Diagram, pictureWords: readonly string[], seen: readonly string[], language: LanguageMode, options: { clean?: boolean } = {}): RecreateIssue[] {
  const printed = printedTexts(diagram, language);
  const printedLabels = new Set(labelsOf(printed));
  // A printed phrase ("S₁ = S₀ + t") also prints its labels; a whole text may be one label ("Qd").
  for (const text of printed) printedLabels.add(labelKey(text));
  for (const text of printed) for (const t of split(text)) if (isLabel(t)) printedLabels.add(labelKey(t));
  // A scan's recognition reads a subscript 0 as "o" ("So", "Do"): read back as S0, D0.
  const fromPdf = labelsOf(options.clean ? pictureWords : pictureWords.map((w) => w.replace(/\b([A-Z])[oO]\b/g, '$10')));
  const fromModel = labelsOf(seen);
  const issues: RecreateIssue[] = [];

  const missing = [...fromModel, ...(options.clean ? fromPdf.filter((k) => !fromModel.includes(k)) : [])].filter((k) => !printedLabels.has(k));
  if (missing.length) {
    issues.push({
      level: 'error',
      code: 'recreate.labelMissing',
      text: `The picture prints ${names(missing)}, but your copy does not: put each on the part of the figure the picture puts it on, spelt and cased as printed.`,
      vars: { names: missing },
    });
  }
  // Recognition drops a small subscript too ("SRAS" for SRAS₁): a printed SRAS1 covers it (k-0670e).
  const subscripted = (k: string) => [...printedLabels].some((p) => p.length === k.length + 1 && p.startsWith(k) && /[0-9]$/.test(p));
  const unsure = options.clean ? [] : fromPdf.filter((k) => !printedLabels.has(k) && !fromModel.includes(k) && !subscripted(k));
  if (unsure.length) {
    issues.push({ level: 'look', code: 'recreate.labelUnsure', text: `The words read in the picture include ${names(unsure)}, not on the copy.`, vars: { names: unsure } });
  }
  const known = new Set([...fromPdf, ...fromModel]);
  const extra = [...labelsOf(printed)].filter((k) => !known.has(k));
  if (extra.length && known.size) {
    issues.push({ level: 'look', code: 'recreate.labelExtra', text: `The copy prints ${names(extra)}, which the picture does not.`, vars: { names: extra } });
  }
  // Words in the copy's language: English words on an English copy, 中文 on a 中文 one (k-0670c: 中文 was skipped).
  const words: string[] = [];
  for (const side of language === 'bilingual' ? (['en', 'zh'] as const) : ([language] as const)) {
    const printedWords = side === 'zh' ? printed.join(' ') : new Set(wordsOf(printed, 'en'));
    for (const w of wordsOf([...pictureWords, ...seen], side)) {
      const found = typeof printedWords === 'string' ? printedWords.includes(w) : printedWords.has(w);
      if (!found && !words.includes(w)) words.push(w);
    }
  }
  if (words.length) {
    issues.push({ level: 'look', code: 'recreate.wordMissing', text: `The picture's words ${names(words)} are not on the copy.`, vars: { names: words } });
  }
  return issues;
}

/** A diagram drawn on axes, whose lines the check compares (not a chart, pie, flow, forum or stakeholder figure). */
const onAxes = (d: Diagram) => !d.chart && !d.pie && !d.flow && !d.forum && !d.stakeholder;

/**
 * The copy against the lines the PDF drew in the picture (k-0670b): every line of the
 * picture's (`lines.ts`: counts and direction, a line from the origin from the origin) has
 * one on the copy, or it is an error the model gets one repair turn for. The copy's lines are
 * read off its SVG, as its words are. Where nothing can be compared, it says why.
 */
export function checkLines(diagram: Diagram, pictureLines: readonly PictureLine[] | undefined, language: LanguageMode, widthPx = 320): { issues: RecreateIssue[]; lines: LineCheck } {
  if (!pictureLines) return { issues: [], lines: { state: 'notPdf' } };
  if (!onAxes(diagram)) return { issues: [], lines: { state: 'notAxes' } };
  const source = readFigure(strokesOfPicture(pictureLines));
  if (!source.lines.length) return { issues: [], lines: { state: 'noLines' } };
  const svg = diagramSvg(diagram, { ...diagramSize(diagram, widthPx, language), language, answers: 'show' });
  const { missing } = matchLines(source, readFigure(strokesOfSvg(svg)));
  const lines: LineCheck = { state: 'checked', lines: source.lines.length };
  if (!missing.length) return { issues: [], lines };
  const listed = missing.map((l) => describeLine(l, source.axes)).join('; ');
  return {
    issues: [
      {
        level: 'error',
        code: 'recreate.lineMissing',
        text: `The file draws ${missing.length === 1 ? 'a line' : `${missing.length} lines`} in the picture that your copy does not: ${listed}. Draw each (a curve, a shift, a level, a line from the origin), or, if the vocabulary cannot, answer drawable "notSupported".`,
        vars: { names: [], lines: missing.map(({ dir, curved, fromOrigin }) => ({ dir, curved, fromOrigin })) },
      },
    ],
    lines,
  };
}
