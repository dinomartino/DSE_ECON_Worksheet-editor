import type { RichText } from './types';

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}]/u;
/** Unicode sub/superscript digits and letters (E₀, x², ₐ), and Greek (ε, Δ): symbols, not words. */
const SCRIPT_MARKS = /[²³¹ᴬ-ᵪᶛ-ᶿ⁰-₟\p{Script=Greek}]/gu;
const WORD = /\p{L}+/gu;
const LATIN = /^\p{Script=Latin}+$/u;

/**
 * English words short enough to pass for symbols, in capitals: prompt rule 5's emphasis
 * words, the cover and band wording (`PAPER 2`, `ECON`), and MCQ wording (`TRUE`,
 * `INCORRECT`). Never `AS`, `IS`: curves.
 */
export const CAPITAL_WORDS: ReadonlySet<string> = new Set([
  'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN',
  'NOT', 'NONE', 'NEVER', 'ALL', 'ANY', 'BEST', 'BOTH', 'ONLY', 'EACH', 'EXCEPT', 'MOST', 'LEAST',
  'AND', 'OR', 'NO', 'YES', 'OF', 'TO', 'IN', 'ON', 'AT', 'BY', 'IF', 'THE', 'FOR',
  'PAPER', 'ECON', 'TOTAL', 'NAME', 'CLASS', 'DATE', 'TIME', 'FORM', 'MARK', 'MARKS',
  'SCORE', 'PART', 'NOTE', 'END', 'TEST', 'EXAM', 'ANSWER',
  'MUST', 'TRUE', 'FALSE', 'CORRECT', 'INCORRECT',
]);
/** Two-letter English words, in lower or title case (`No`, `or`); `Qd`, `Pw` stay symbols. */
const SHORT_WORDS = new Set([
  'am', 'an', 'as', 'at', 'be', 'by', 'do', 'go', 'he', 'if', 'in', 'is', 'it',
  'me', 'my', 'no', 'of', 'on', 'or', 'so', 'to', 'up', 'us', 'we',
]);
const ABBREVIATION = /\b(?:e\.g|i\.e)\./i;

const isWord = (token: string) =>
  token === token.toUpperCase() ? CAPITAL_WORDS.has(token) : SHORT_WORDS.has(token.toLowerCase());

const isSymbolToken = (token: string) =>
  LATIN.test(token) &&
  !isWord(token) &&
  (token.length <= 2 || (token.length <= 6 && token === token.toUpperCase()));

/**
 * Symbol-only text (E₀, S₁, $14 000, MC = MR, AD) never goes to a model: no CJK, and every
 * Latin token left after removing digits, punctuation, math and sub/superscripts is at most
 * 2 letters or all capitals up to 6, and not an English word (`CAPITAL_WORDS`, `No`, `e.g.`).
 * A capitals phrase of plain words ("END OF PAPER") is prose. Blank text is not symbol-only.
 */
export function isSymbolOnly(runs: RichText): boolean {
  const all = runs.map((run) => run.text).join('');
  if (!all.trim() || CJK.test(all)) return false;

  const text = runs
    .filter((run) => !run.vertAlign)
    .map((run) => run.text)
    .join('')
    .replace(SCRIPT_MARKS, ' ');
  if (ABBREVIATION.test(text)) return false;
  const tokens = [...text.matchAll(WORD)];
  if (!tokens.every(([token]) => isSymbolToken(token))) return false;

  // Words separated only by spaces, one of them longer than a symbol usually is.
  const phrase =
    tokens.length >= 2 &&
    tokens.some(([token]) => token.length >= 3) &&
    tokens.every((match, i) => {
      if (i === 0) return true;
      const previous = tokens[i - 1];
      const between = text.slice(previous.index! + previous[0].length, match.index);
      return /^\s+$/.test(between);
    });
  return !phrase;
}

/** A web address (with or without `www.` / `https://`) or an email address. */
const ADDRESS = /(?<![\p{L}\d.@-])(?:(?:https?:\/\/|www\.)[\x21-\x7e]+|[\w.+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}|(?:[A-Za-z0-9-]+\.)+(?:com|org|net|edu|gov|hk|cn|tw|uk|int|io)(?![A-Za-z0-9-])(?:\/[\x21-\x7e]*)?)/gu;
/** Capitals and digits joined by hyphens, slashes or underscores: `2026-27-ECON`, `2019-DSE-ECON`. */
const JOINED_CAPITALS = /(?<![\p{L}\d])[A-Z0-9]+(?:[-/_][A-Z0-9]+)+(?![\p{L}\d])/gu;
/** A paper code has a year or the subject's `ECON` in it; `PAPER-2` and `END-OF-PAPER` don't. */
const CODE_PART = /\d{2}|(?<![A-Z0-9])ECON(?![A-Z0-9])/;
/** `(ii)`, `（iv）`: option labels. One letter is a symbol already. */
const ROMAN_LABEL = /[(（](?:ii|iii|iv|vi|vii|viii|ix)[)）]/g;

/**
 * Text every language writes the same way (k-1090): web and email addresses, paper codes and
 * roman-numeral labels, alone or with symbols around them. One English word beside them
 * ("Source: www.gov.hk") and it is not. Names are not told apart: "Peter" looks like "Firms".
 */
export function isSameInAnyLanguage(runs: RichText): boolean {
  const all = runs.map((run) => run.text).join('');
  const rest = all
    .replace(ADDRESS, ' ')
    .replace(JOINED_CAPITALS, (chain) => (CODE_PART.test(chain) ? ' ' : chain))
    .replace(ROMAN_LABEL, ' ');
  return rest !== all && (!rest.trim() || isSymbolOnly([{ text: rest }]));
}

export const hasCjk = (runs: RichText): boolean => CJK.test(runs.map((run) => run.text).join(''));

/**
 * English words with no CJK at all, not a symbol (k-0941): what a 中文 side holds when English
 * was pasted or left there ("Firms", "Households"). It prints in English on a 中文 paper, so
 * translation counts that side as missing. Any CJK character means real Chinese: never this.
 */
export function isEnglishOnly(runs: RichText): boolean {
  const all = runs.map((run) => run.text).join('');
  return /\p{Script=Latin}/u.test(all) && !CJK.test(all) && !isSymbolOnly(runs) && !isSameInAnyLanguage(runs);
}

/**
 * Symbols Chinese writes as the EDB term when they name a shaded area or stand alone as a
 * diagram's own text (DWL → 效率損失, TR → 總收入, as the area presets print). Values are EDB
 * glossary keys; the 中文 comes from the glossary, so a teacher's term choice wins.
 */
export const WORDED_SYMBOLS: ReadonlyMap<string, string> = new Map([
  ['DWL', 'deadweight loss'],
  ['TR', 'total revenue'],
]);

/** The EDB key of text that is exactly a worded symbol ("DWL"), else undefined. */
export function wordedSymbol(runs: RichText): string | undefined {
  if (runs.some((run) => run.vertAlign)) return undefined;
  return WORDED_SYMBOLS.get(runs.map((run) => run.text).join('').trim());
}
