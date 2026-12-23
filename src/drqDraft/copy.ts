import type { Glossary } from '@/glossary/types';
import { enTokens, zhChars } from '@/questionStudio/nearCopy';
import { commonEn, commonZh, namesIn } from './copyWords';

/**
 * "No sentence copied from an article or a bank DRQ" (k-0855, plan k-0830 § 3: a Source is our
 * words, never an outlet's sentences). Local and free: a draft text is cut into runs of
 * `COPY_WORDS` English words (`COPY_CHARS` 中文 characters), numbers read as `#` (a copied
 * sentence with new figures is still copied), and a run found word for word in one of the
 * texts it must not copy is reported with the text it came from.
 *
 * Finer than `questionStudio/nearCopy.ts`, which scores a whole question against a bank: a
 * DRQ is long, so one lifted sentence is a small share of it and would pass that score.
 * Stock phrasing is spared by the run's length and by needing `MIN_REAL_WORDS` real words
 * (not `#`), as a table of figures is all `#`.
 *
 * A news article is judged more loosely (k-1038, u-7b8u), or its plain facts could not be used:
 * a run found in one counts only with `OWN_WORDS` words (`OWN_CHARS` characters) of the article's
 * own in it (`copyWords.ts` says which are not), or as part of `LONG_WORDS` words (`LONG_CHARS`
 * characters) taken unbroken, whatever they are. An example DRQ keeps the strict rule.
 */

export const COPY_WORDS = 10;
export const COPY_CHARS = 16;
export const MIN_REAL_WORDS = 6;

/** For news articles. 8 characters let a short 中文 sentence that is nearly all statistics pass (the lead's choice under u-8hl9); 6 would catch about half of those. */
export const OWN_WORDS = 4;
export const OWN_CHARS = 8;
export const LONG_WORDS = 16;
export const LONG_CHARS = 28;

export interface CopyTarget {
  /** What it is, in English: "the example DSE2022/P2/Q11", "the article (Outlet, date)". */
  label: string;
  en: string;
  zh: string;
  /** A news article, judged by the looser rule; without it the strict one. */
  news?: true;
}

export interface CopyHit {
  /** The draft text's place: `Source B`, `(c)`. */
  where: string;
  /** The copied words as they read in the draft's own side. */
  words: string;
  from: string;
}

/** One language's way of cutting and judging. */
interface Cut {
  run: number;
  long: number;
  own: number;
  /** Words or characters. */
  units(text: string): readonly string[];
  /** Enough real words to be a run at all. */
  counts(run: readonly string[]): boolean;
  join: string;
}
const EN: Cut = { run: COPY_WORDS, long: LONG_WORDS, own: OWN_WORDS, units: enTokens, counts: (run) => run.filter((t) => t !== '#').length >= MIN_REAL_WORDS, join: ' ' };
const ZH: Cut = { run: COPY_CHARS, long: LONG_CHARS, own: OWN_CHARS, units: (text) => [...zhChars(text)], counts: () => true, join: '' };

/** Every stretch of `size` units, each pointing at its target's label (the first one holding it). */
function addRuns(to: Map<string, string>, target: CopyTarget, text: string, cut: Cut, size: number): void {
  const units = cut.units(text);
  for (let i = 0; i + size <= units.length; i += 1) {
    const run = units.slice(i, i + size).join(cut.join);
    if (!to.has(run)) to.set(run, target.label);
  }
}

interface SideIndex {
  strict: Map<string, string>;
  news: Map<string, string>;
  /** The articles' longer stretches. */
  long: Map<string, string>;
}

export interface CopyIndex {
  en: SideIndex;
  zh: SideIndex;
  /** The articles' English, for the names in it. */
  articles: string[];
  glossary: Glossary | null;
}

/** The runs of every target. `glossary` = whose terms are nobody's own words; without it an article is judged a little more strictly. */
export function copyIndex(targets: readonly CopyTarget[], glossary: Glossary | null = null): CopyIndex {
  const side = (cut: Cut, text: (t: CopyTarget) => string): SideIndex => {
    const index: SideIndex = { strict: new Map(), news: new Map(), long: new Map() };
    for (const t of targets) {
      addRuns(t.news ? index.news : index.strict, t, text(t), cut, cut.run);
      if (t.news) addRuns(index.long, t, text(t), cut, cut.long);
    }
    return index;
  };
  return { en: side(EN, (t) => t.en), zh: side(ZH, (t) => t.zh), articles: targets.filter((t) => t.news).map((t) => t.en), glossary };
}

/** The first run of `text` that copies, and whose it is. */
function firstCopy(text: string, cut: Cut, index: SideIndex, commonOf: (units: readonly string[]) => boolean[]): Pick<CopyHit, 'words' | 'from'> | undefined {
  const units = cut.units(text);
  // Read only once something matches an article.
  let common: boolean[] | undefined;
  for (let i = 0; i + cut.run <= units.length; i += 1) {
    const run = units.slice(i, i + cut.run);
    if (!cut.counts(run)) continue;
    const words = run.join(cut.join);
    const article = index.news.get(words);
    if (article !== undefined) {
      common ??= commonOf(units);
      if (common.slice(i, i + cut.run).filter((c) => !c).length >= cut.own) return { words, from: article };
      // The run may stand anywhere in the longer stretch.
      for (let at = Math.max(0, i + cut.run - cut.long); at <= i && at + cut.long <= units.length; at += 1) {
        const stretch = units.slice(at, at + cut.long).join(cut.join);
        const from = index.long.get(stretch);
        if (from !== undefined) return { words: stretch, from };
      }
    }
    const from = index.strict.get(words);
    if (from !== undefined) return { words, from };
  }
  return undefined;
}

/** The draft's texts that copy a target, one hit per text and side. */
export function copiedRuns(texts: ReadonlyArray<{ where: string; en: string; zh: string }>, index: CopyIndex): CopyHit[] {
  return texts.flatMap(({ where, en, zh }) => {
    const hits = [
      firstCopy(en, EN, index.en, (tokens) => commonEn(tokens, namesIn([en, ...index.articles]), index.glossary)),
      firstCopy(zh, ZH, index.zh, (chars) => commonZh(chars.join(''), index.glossary)),
    ];
    return hits.flatMap((hit) => (hit ? [{ where, ...hit }] : []));
  });
}
