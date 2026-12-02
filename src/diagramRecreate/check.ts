import { tickKey } from '@/diagramGen/compile';
import type { Diagram } from '@/model/diagram';
import type { LanguageMode, PictureLine } from '@/model/types';
import { diagramSize, diagramSvg } from '@/render/diagram';
import { describeLine, matchLines, readFigure, strokesOfPicture, strokesOfSvg } from './lines';
import type { LineCheck, RecreateIssue } from './types';

/**
 * The copy against the picture's own words (k-0670): what the PDF printed inside the
 * picture's box (`pictureWords`, the file's text: right even when the picture is hard to read)
 * and what the model says it read there (`seen`). Read off the copy as it prints (its SVG's
 * text), so curve names, ticks, area letters, chart categories and flow boxes all count.
 *
 * - a label the model read on the picture and the copy does not print → error (repaired once);
 * - a label only the PDF's words have (the model missed it, or it is a stray word the
 *   importer took into the box) → look;
 * - a label the copy prints that neither has → look (it was added);
 * - a longer word (an axis title, a category) the copy does not print → look.
 */

/** A label: a symbol the paper prints on a figure (D, S₁, Q_2, Pc, MC, LRAS, E0, a), not a word. */
const LABEL = /^(?:[A-Z]{1,5}|[A-Z][a-z]|[a-z])(?:_\{?[0-9a-z]{1,2}\}?|[0-9]{1,2}|[₀-₉]{1,2})?['′]?$/;
/** The origin is drawn by every diagram, labelled or not. */
const ORIGIN = new Set(['0', 'O']);
/** Words too common to check. */
const STOP = new Set(['the', 'and', 'of', 'for', 'per', 'with', 'from', 'unit', 'units', 'figure', 'diagram', 'graph']);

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

/** A picture's words split into tokens: "Price ($)" → Price, ($); "S1, S2" → S1, S2. */
function tokens(words: readonly string[]): string[] {
  return words.flatMap((w) => w.split(/[\s,;]+/)).map((t) => t.replace(/^[(（[]+|[)）\].:：]+$/g, '')).filter(Boolean);
}

const isLabel = (t: string) => LABEL.test(t) && !ORIGIN.has(t);
const keyOf = (t: string) => tickKey(t.replace(/['′]$/, "'"));

export function labelsOf(words: readonly string[]): string[] {
  const out: string[] = [];
  for (const t of tokens(words)) {
    if (!isLabel(t)) continue;
    const k = keyOf(t);
    if (k && !out.includes(k)) out.push(k);
  }
  return out;
}

/** Content words (4+ letters, not a label), lower case. */
function wordsOf(words: readonly string[]): string[] {
  const out: string[] = [];
  for (const t of tokens(words)) {
    const w = t.toLowerCase();
    if (isLabel(t) || !/^[a-z][a-z-]{3,}$/.test(w) || STOP.has(w) || out.includes(w)) continue;
    out.push(w);
  }
  return out;
}

const names = (list: string[]) => list.join(', ');

/** A label as the picture prints it, for the teacher ("Q₁", "a"): keys are upper case ("Q1", "A"). */
function shownAs(words: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of tokens(words)) {
    if (!isLabel(t)) continue;
    const k = keyOf(t);
    if (!out.has(k)) out.set(k, t.replace(/_\{?([0-9a-z]{1,2})\}?/, '$1'));
  }
  return out;
}

export function checkWords(diagram: Diagram, pictureWords: readonly string[], seen: readonly string[], language: LanguageMode): RecreateIssue[] {
  const printed = printedTexts(diagram, language);
  const printedLabels = new Set(labelsOf(printed));
  // A printed phrase ("S₁ = S₀ + t") also prints its labels; a whole text may be one label ("Qd").
  for (const text of printed) printedLabels.add(keyOf(text.replace(/\s+/g, '')));
  const printedWords = new Set(wordsOf(printed));
  const fromPdf = labelsOf(pictureWords);
  const fromModel = labelsOf(seen);
  const shown = shownAs([...seen, ...pictureWords, ...printed]);
  const show = (keys: string[]) => keys.map((k) => shown.get(k) ?? k);
  const issues: RecreateIssue[] = [];

  const missing = fromModel.filter((k) => !printedLabels.has(k));
  if (missing.length) {
    issues.push({
      level: 'error',
      code: 'recreate.labelMissing',
      text: `The picture prints ${names(show(missing))}, but your copy does not: put each on the part of the figure the picture puts it on.`,
      vars: { names: show(missing) },
    });
  }
  const unsure = fromPdf.filter((k) => !printedLabels.has(k) && !fromModel.includes(k));
  if (unsure.length) {
    issues.push({ level: 'look', code: 'recreate.labelUnsure', text: `The file's words in the picture include ${names(show(unsure))}, not on the copy.`, vars: { names: show(unsure) } });
  }
  const known = new Set([...fromPdf, ...fromModel]);
  const extra = [...labelsOf(printed)].filter((k) => !known.has(k));
  if (extra.length && known.size) {
    issues.push({ level: 'look', code: 'recreate.labelExtra', text: `The copy prints ${names(show(extra))}, which the picture does not.`, vars: { names: show(extra) } });
  }
  // Words are checked on an English copy only: a 中文 paper's copy prints its own words.
  const words = language === 'zh' ? [] : wordsOf([...pictureWords, ...seen]).filter((w) => !printedWords.has(w));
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
