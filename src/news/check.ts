import { copiedRuns, copyIndex } from '@/drqDraft/copy';
import { figureMismatch, figuresIn, type Figure } from '@/drqDraft/numbers';
import type { BiDraft, NewsFact, NewsReading, NewsSource } from './types';

/**
 * What the computer checks in "What happened" (k-1028), free and again after every edit:
 * a figure must stand in the source its fact names, and no sentence may be the article's own.
 * The model says a fact is clear; it is only used when these agree.
 * Limit: it proves the figure is in the source, not that it belongs to what the fact says; that is
 * the teacher's to read.
 */

const SCALED: Array<[RegExp, number]> = [
  [/^(trillion|tn|萬億|兆)$/i, 1000],
  [/^千億$/, 100],
  [/^百億$/, 10],
  [/^十億$/, 1],
];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const SMALL: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};

/** Full-width digits plain; trillions and 十億… in billions; "1.2 to 1.5 million" with the scale on both. */
function plain(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/(\d[\d,]*(?:\.\d+)?)\s*(trillion|tn\b|萬億|兆|千億|百億|十億)/gi, (whole, n: string, word: string) => {
      const scale = SCALED.find(([re]) => re.test(word))?.[1];
      return scale === undefined ? whole : `${Number((Number(n.replace(/,/g, '')) * scale).toPrecision(12))} billion`;
    })
    .replace(/(\d[\d,]*(?:\.\d+)?)(\s*(?:to|and|or|-|–|至|到)\s*[$€£¥]?\s*\d[\d,]*(?:\.\d+)?\s*)(million|billion|thousand|bn|百萬|千萬|萬|億|千)/gi, '$1 $3$2$3');
}

const key = (n: number): string => String(Number(n.toPrecision(10)));

/** Every number a source states: digits, with their scale; months, and one to ten in words. */
function statedIn(source: NewsSource): { values: Set<string>; written: Set<string> } {
  const text = plain(`${source.title}\n${source.date}\n${source.text}`);
  const values = new Set<string>();
  const written = new Set<string>();
  for (const f of figuresIn(text)) {
    values.add(key(f.value));
    written.add(key(f.raw));
  }
  // "2026-12-01": the reader above takes 01 as 1 and 12 as 12, so a date is stated too.
  const low = text.toLowerCase();
  MONTHS.forEach((m, i) => new RegExp(`\\b${m}[a-z]*\\b`).test(low) && values.add(String(i + 1)));
  for (const [word, n] of Object.entries(SMALL)) if (/[a-z]/.test(word) ? new RegExp(`\\b${word}\\b`).test(low) : text.includes(word)) values.add(String(n));
  return { values, written };
}

/** The figures of `text` that `source` never states, as written. */
export function untraced(text: string, source: NewsSource): string[] {
  const { values, written } = statedIn(source);
  // A table states its unit in a heading, so there 1.2 stands for "1.2 million".
  const ok = (f: Figure) => values.has(key(f.value)) || (source.kind === 'table' && written.has(key(f.raw)));
  return [...new Set(figuresIn(plain(text)).filter((f) => !ok(f)).map((f) => f.value.toLocaleString('en-US', { maximumFractionDigits: 6 })))];
}

export interface TextProblems {
  /** Its source is gone, or never was. */
  noSource?: true;
  /** Figures the source doesn't state. */
  untraced: string[];
  /** Words taken from an article as they are. */
  copied?: string;
  /** The two languages give different figures. */
  mismatch: boolean;
}

const both = (text: BiDraft): string => `${text.en}\n${text.zh}`;
const copyOf = (text: BiDraft, sources: readonly NewsSource[]): string | undefined => {
  const articles = sources.filter((s) => s.kind !== 'table').map((s) => ({ label: s.id, en: s.text, zh: s.text }));
  return copiedRuns([{ where: '', en: text.en, zh: text.zh }], copyIndex(articles))[0]?.words;
};
const differ = (text: BiDraft): boolean => {
  if (!text.en.trim() || !text.zh.trim()) return false;
  const { onlyEn, onlyZh } = figureMismatch(plain(text.en), plain(text.zh));
  return onlyEn.length > 0 && onlyZh.length > 0;
};

export function factProblems(fact: Pick<NewsFact, 'text' | 'source'>, sources: readonly NewsSource[]): TextProblems {
  const source = sources.find((s) => s.id === fact.source);
  const copied = copyOf(fact.text, sources);
  return {
    ...(source ? {} : { noSource: true as const }),
    untraced: source ? untraced(both(fact.text), source) : [],
    ...(copied ? { copied } : {}),
    mismatch: differ(fact.text),
  };
}

/** The summary may draw on any of the sources. */
export function summaryProblems(summary: BiDraft, sources: readonly NewsSource[]): TextProblems {
  const lists = sources.map((s) => untraced(both(summary), s));
  const copied = copyOf(summary, sources);
  return {
    untraced: lists.length ? lists[0].filter((n) => lists.every((l) => l.includes(n))) : [],
    ...(copied ? { copied } : {}),
    mismatch: differ(summary),
  };
}

export const hasProblem = (p: TextProblems): boolean => Boolean(p.noSource || p.untraced.length || p.copied || p.mismatch);

/** The facts a DRQ may be built on: clear, with their origin, in our words. */
export const usableFacts = (reading: Pick<NewsReading, 'facts'>, sources: readonly NewsSource[]): NewsFact[] =>
  reading.facts.filter((f) => f.clear && !hasProblem(factProblems(f, sources)));
