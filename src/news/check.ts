import { copiedRuns, copyIndex } from '@/drqDraft/copy';
import type { Glossary } from '@/glossary/types';
import { figureMismatch, figuresIn, type Figure } from '@/drqDraft/numbers';
import { enTokens, zhChars } from '@/questionStudio/nearCopy';
import type { BiDraft, NewsFact, NewsReading, NewsSource } from './types';

/**
 * What the computer checks in "What happened" (k-1028), free and again after every edit:
 * a figure must stand in the source its fact names, and no sentence may be the article's own.
 * The model says a fact is clear; it is only used when these agree. `glossary`: its terms are nobody's
 * own words (`drqDraft/copyWords.ts`); until it is loaded a statistic may read as copied.
 * Limit: it proves the figure is in the source, not that it belongs to what the fact says; that is
 * the teacher's to read, so `figureQuotes` finds them the sentence it stands in.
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
function statedIn(source: Pick<NewsSource, 'title' | 'date' | 'text'>): { values: Set<string>; written: Set<string> } {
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

const shownFigure = (f: Figure): string => f.value.toLocaleString('en-US', { maximumFractionDigits: 6 });

/** The figures of `text` that `source` never states, as written. */
export function untraced(text: string, source: NewsSource): string[] {
  const { values, written } = statedIn(source);
  // A table states its unit in a heading, so there 1.2 stands for "1.2 million".
  const ok = (f: Figure) => values.has(key(f.value)) || (source.kind === 'table' && written.has(key(f.raw)));
  return [...new Set(figuresIn(plain(text)).filter((f) => !ok(f)).map(shownFigure))];
}

/** Every figure of `text`, as `untraced` writes it. */
const figuresOf = (text: string): string[] => [...new Set(figuresIn(plain(text)).map(shownFigure))];

/** A source of a reopened topic whose text isn't here: only what was seen to stand in it is known. */
export const isTextless = (source: Pick<NewsSource, 'kept' | 'text'>): boolean => source.kept === true && !source.text.trim();

export interface TextProblems {
  /** Its source is gone, or never was. */
  noSource?: true;
  /** Figures the source doesn't state. */
  untraced: string[];
  /** Its source's text isn't here, so `untraced` are figures nobody could look up, not wrong ones. */
  textless?: true;
  /** Words taken from an article as they are. */
  copied?: string;
  /** The two languages give different figures. */
  mismatch: boolean;
}

const both = (text: BiDraft): string => `${text.en}\n${text.zh}`;
const copyOf = (text: BiDraft, sources: readonly NewsSource[], glossary: Glossary | null): string | undefined => {
  const articles = sources.filter((s) => s.kind !== 'table').map((s) => ({ label: s.id, en: s.text, zh: s.text, news: true as const }));
  return copiedRuns([{ where: '', en: text.en, zh: text.zh }], copyIndex(articles, glossary))[0]?.words;
};
const differ = (text: BiDraft): boolean => {
  if (!text.en.trim() || !text.zh.trim()) return false;
  const { onlyEn, onlyZh } = figureMismatch(plain(text.en), plain(text.zh));
  return onlyEn.length > 0 && onlyZh.length > 0;
};

export function factProblems(fact: Pick<NewsFact, 'text' | 'source' | 'known'>, sources: readonly NewsSource[], glossary: Glossary | null = null): TextProblems {
  const source = sources.find((s) => s.id === fact.source);
  const copied = copyOf(fact.text, sources, glossary);
  return {
    ...(source ? {} : { noSource: true as const }),
    ...(source && isTextless(source)
      ? { textless: true as const, untraced: figuresOf(both(fact.text)).filter((n) => !fact.known?.includes(n)) }
      : { untraced: source ? untraced(both(fact.text), source) : [] }),
    ...(copied ? { copied } : {}),
    mismatch: differ(fact.text),
  };
}

/** The summary may draw on any of the sources. `known`: its figures seen in one whose text isn't here now. */
export function summaryProblems(summary: BiDraft, sources: readonly NewsSource[], glossary: Glossary | null = null, known?: readonly string[]): TextProblems {
  const textless = sources.some(isTextless);
  const lists = [...sources.filter((s) => !isTextless(s)).map((s) => untraced(both(summary), s)), ...(textless ? [figuresOf(both(summary)).filter((n) => !known?.includes(n))] : [])];
  const copied = copyOf(summary, sources, glossary);
  return {
    ...(textless ? { textless: true as const } : {}),
    untraced: lists.length ? lists[0].filter((n) => lists.every((l) => l.includes(n))) : [],
    ...(copied ? { copied } : {}),
    mismatch: differ(summary),
  };
}

export const hasProblem = (p: TextProblems): boolean => Boolean(p.noSource || p.untraced.length || p.copied || p.mismatch);

/** The facts a DRQ may be built on: clear, with their origin, in our words. */
export const usableFacts = (reading: Pick<NewsReading, 'facts'>, sources: readonly NewsSource[], glossary: Glossary | null = null): NewsFact[] =>
  reading.facts.filter((f) => f.clear && !hasProblem(factProblems(f, sources, glossary)));

/** A piece of a source's sentence; `hit` = the figure looked for. */
export interface QuotePiece {
  text: string;
  hit: boolean;
}

export interface FigureQuotes {
  quotes: QuotePiece[][];
  /** Sentences with the same figures that aren't quoted. */
  more: number;
}

/** A figure's sentences quoted at most: the likeliest, and one more to compare it with. */
const QUOTES_A_FIGURE = 2;

function sentencesOf(source: NewsSource): string[] {
  const lines = source.text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  // A table's row says little without its headings.
  if (source.kind === 'table') return lines.map((l, i) => (i ? `${lines[0]} / ${l}` : l).replace(/\t/g, ' | '));
  const cut = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'sentence' }) : undefined;
  const split = (line: string) => (cut ? [...cut.segment(line)].map((x) => x.segment.trim()) : line.split(/(?<=[。！？])|(?<=[.!?])\s+/).map((x) => x.trim())).filter(Boolean);
  return [source.title.trim(), ...lines].filter(Boolean).flatMap(split);
}

/** Read once a source: every sentence with the figures it states. An edited source is a new object. */
const read = new WeakMap<NewsSource, Array<{ text: string; values: Set<string>; written: Set<string> }>>();
function readSentences(source: NewsSource) {
  const known = read.get(source);
  if (known) return known;
  const made = [...new Set(sentencesOf(source))].map((text) => ({ text, ...statedIn({ title: '', date: '', text }) }));
  read.set(source, made);
  return made;
}

/** The words two texts share: longer English words, pairs of 中文 characters. */
function shared(a: string, b: string): number {
  const pairs = (t: string) => [...zhChars(t)].map((c, i, all) => c + (all[i + 1] ?? ''));
  const parts = (t: string) => new Set([...enTokens(t).filter((w) => w.length > 3), ...pairs(t)]);
  const other = parts(b);
  return [...parts(a)].filter((w) => other.has(w)).length;
}

const NUMBER = /[\d０-９][\d０-９,，]*(?:[.．][\d０-９]+)?\s?[%％]?/g;

function pieces(sentence: string, wanted: ReadonlySet<string>): QuotePiece[] {
  const out: QuotePiece[] = [];
  let at = 0;
  for (const m of sentence.matchAll(NUMBER)) {
    // Read with what follows, for its scale word: "$1.2 million".
    const figure = figuresIn(plain(sentence.slice(m.index, m.index + 40)))[0];
    if (!figure || (!wanted.has(key(figure.value)) && !wanted.has(key(figure.raw)))) continue;
    if (m.index > at) out.push({ text: sentence.slice(at, m.index), hit: false });
    out.push({ text: m[0].trimEnd(), hit: true });
    at = m.index + m[0].trimEnd().length;
  }
  return at < sentence.length ? [...out, { text: sentence.slice(at), hit: false }] : out;
}

/**
 * The sentences of its source that state a fact's figures (k-1038), so the teacher can see a right
 * number on the wrong fact. For the screen while the source is open: never saved, never sent.
 */
export function figureQuotes(fact: Pick<NewsFact, 'text' | 'source'>, sources: readonly NewsSource[]): FigureQuotes {
  const source = sources.find((s) => s.id === fact.source);
  const words = both(fact.text);
  const figures = [...new Map(figuresIn(plain(words)).map((f) => [key(f.value), f])).values()];
  if (!source || !figures.length) return { quotes: [], more: 0 };
  const states = (s: { values: Set<string>; written: Set<string> }, f: Figure) => s.values.has(key(f.value)) || (source.kind === 'table' && s.written.has(key(f.raw)));
  const all = readSentences(source);
  const chosen = new Set<(typeof all)[number]>();
  const found = new Set<(typeof all)[number]>();
  for (const f of figures) {
    const held = all.filter((s) => states(s, f));
    held.forEach((s) => found.add(s));
    [...held].sort((a, b) => shared(words, b.text) - shared(words, a.text)).slice(0, QUOTES_A_FIGURE).forEach((s) => chosen.add(s));
  }
  const wanted = new Set(figures.flatMap((f) => (source.kind === 'table' ? [key(f.value), key(f.raw)] : [key(f.value)])));
  return { quotes: all.filter((s) => chosen.has(s)).map((s) => pieces(s.text, wanted)), more: found.size - chosen.size };
}

/** The figures of a text that were seen to stand in a source: what a saved topic keeps in place of the article (`kept.ts`). */
export const seenFigures = (text: BiDraft, problems: Pick<TextProblems, 'untraced'>): string[] => figuresOf(both(text)).filter((n) => !problems.untraced.includes(n));

/** Some article's own words are in it. */
export const isCopied = (text: BiDraft, sources: readonly NewsSource[], glossary: Glossary | null = null): boolean => copyOf(text, sources, glossary) !== undefined;
