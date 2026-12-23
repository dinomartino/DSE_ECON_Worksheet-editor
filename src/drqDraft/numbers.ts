/**
 * Figures in a DRQ's words (k-0855): read so two checks can compare them. EN/中 agreement
 * (the same figures on both sides of one text) and fact tracing (each Source figure is found
 * in one of the facts it names).
 *
 * A figure is a number written in digits: `1,234`, `2.5%`, `$3.6 million`, `120萬`. The
 * sign is dropped (a chart's −1.5 is the text's "fell 1.5%"), and a scale word (million,
 * billion, thousand; 千, 萬, 百萬, 億) multiplies it, so "$1.2 million" and "120萬元" agree.
 * Digits stuck to a letter are labels, not figures (`Q1`, `Strategy 1` aside, see below).
 */

export interface Figure {
  /** The number as written, its scale word not applied. */
  raw: number;
  /** With its scale word applied (= raw without one). */
  value: number;
  /** Written with a decimal point or a %: never a count or a label. */
  exact: boolean;
}

// Digits not glued to a Latin letter on the left (Q1, H2, F3 are labels), with an optional
// decimal part and thousands commas, then an optional %, then an optional scale word.
const NUMBER = /(?<![A-Za-z0-9.])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(%|％)?\s*(million|billion|thousand|bn|m\b|百萬|千萬|萬|億|千)?/gi;

const SCALE: Record<string, number> = {
  million: 1e6,
  m: 1e6,
  billion: 1e9,
  bn: 1e9,
  thousand: 1e3,
  百萬: 1e6,
  千萬: 1e7,
  萬: 1e4,
  億: 1e8,
  千: 1e3,
};

/** Every figure in `text`, in order. */
export function figuresIn(text: string): Figure[] {
  const out: Figure[] = [];
  for (const m of text.matchAll(NUMBER)) {
    const raw = Number(`${m[1].replace(/,/g, '')}${m[2] ?? ''}`);
    if (!Number.isFinite(raw)) continue;
    const scale = m[4] ? SCALE[m[4].toLowerCase()] ?? 1 : 1;
    out.push({ raw, value: roundTo(raw * scale), exact: Boolean(m[2] || m[3]) });
  }
  return out;
}

/** Floating-point noise off (1.2 × 1e6 = 1200000.0000000002). */
const roundTo = (n: number): number => Number(n.toPrecision(10));

/** A year as the papers write one (2023, 2024-25): a date, never a figure to trace. */
export const isYear = (f: Figure): boolean => !f.exact && Number.isInteger(f.raw) && f.raw >= 1900 && f.raw <= 2100 && f.raw === f.value;

/**
 * Whether a figure counts for EN/中 agreement: a decimal, a percentage, or 10 and over. A
 * small whole number is often a word on the other side ("two strategies" / 「兩項策略」,
 * "Strategy 1" / 「策略一」), which digits cannot compare.
 */
export const isComparable = (f: Figure): boolean => f.exact || f.value >= 10;

const key = (n: number): string => String(roundTo(n));

/** The months English spells out and 中文 may write in digits past 9 ("October" / 「10月」). */
const LATE_MONTHS: ReadonlyArray<readonly [RegExp, RegExp]> = [
  [/\bOct(?:ober)?\b/i, /(?<!\d)10\s*月/g],
  [/\bNov(?:ember)?\b/i, /(?<!\d)11\s*月/g],
  [/\bDec(?:ember)?\b/i, /(?<!\d)12\s*月/g],
];

/** 中文 without the months its English names in words; another month stays a figure to compare. */
const withoutNamedMonths = (en: string, zh: string): string => LATE_MONTHS.reduce((text, [name, digits]) => (name.test(en) ? text.replace(digits, '月') : text), zh);

/**
 * The figures one side writes and the other does not (by scaled value), each side's list
 * once. Empty lists = they agree. Only comparable figures count.
 */
export function figureMismatch(en: string, zh: string): { onlyEn: string[]; onlyZh: string[] } {
  const enSet = new Set(figuresIn(en).filter(isComparable).map((f) => key(f.value)));
  const zhSet = new Set(figuresIn(withoutNamedMonths(en, zh)).filter(isComparable).map((f) => key(f.value)));
  return { onlyEn: [...enSet].filter((n) => !zhSet.has(n)), onlyZh: [...zhSet].filter((n) => !enSet.has(n)) };
}

/** What a fact's words state, both scaled and as written ("1.2 million" also states 1.2). */
export function statedValues(texts: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const text of texts) for (const f of figuresIn(text)) {
    out.add(key(f.raw));
    out.add(key(f.value));
  }
  return out;
}

/** Whether a figure is stated (as written or scaled: a table under "($ million)" writes 1.2). */
export const isStated = (n: number | Figure, stated: ReadonlySet<string>): boolean =>
  typeof n === 'number' ? stated.has(key(Math.abs(n))) : stated.has(key(n.raw)) || stated.has(key(n.value));

/** A number for the teacher to read: 1200000 → "1,200,000", 2.5 → "2.5". */
export const showNumber = (n: number): string => Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 6 });
