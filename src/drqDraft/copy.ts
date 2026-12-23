import { enTokens, zhChars } from '@/questionStudio/nearCopy';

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
 */

export const COPY_WORDS = 10;
export const COPY_CHARS = 16;
export const MIN_REAL_WORDS = 6;

export interface CopyTarget {
  /** What it is, in English: "the example DSE2022/P2/Q11", "the article (Outlet, date)". */
  label: string;
  en: string;
  zh: string;
}

export interface CopyHit {
  /** The draft text's place: `Source B`, `(c)`. */
  where: string;
  /** The copied words as they read in the draft's own side. */
  words: string;
  from: string;
}

function enRuns(text: string): string[] {
  const tokens = enTokens(text);
  const runs: string[] = [];
  for (let i = 0; i + COPY_WORDS <= tokens.length; i += 1) {
    const run = tokens.slice(i, i + COPY_WORDS);
    if (run.filter((t) => t !== '#').length >= MIN_REAL_WORDS) runs.push(run.join(' '));
  }
  return runs;
}

function zhRuns(text: string): string[] {
  const chars = zhChars(text);
  const runs: string[] = [];
  for (let i = 0; i + COPY_CHARS <= chars.length; i += 1) runs.push(chars.slice(i, i + COPY_CHARS));
  return runs;
}

export interface CopyIndex {
  find(run: string): string | undefined;
}

/** The runs of every target, each pointing at its target's label (the first one holding it). */
export function copyIndex(targets: readonly CopyTarget[]): CopyIndex {
  const runs = new Map<string, string>();
  for (const t of targets) {
    for (const run of [...enRuns(t.en), ...zhRuns(t.zh).map((r) => `zh:${r}`)]) if (!runs.has(run)) runs.set(run, t.label);
  }
  return { find: (run) => runs.get(run) };
}

/** The draft's texts that copy a target, one hit per text and side. */
export function copiedRuns(texts: ReadonlyArray<{ where: string; en: string; zh: string }>, index: CopyIndex): CopyHit[] {
  const hits: CopyHit[] = [];
  for (const text of texts) {
    for (const run of enRuns(text.en)) {
      const from = index.find(run);
      if (from) {
        hits.push({ where: text.where, words: run, from });
        break;
      }
    }
    for (const run of zhRuns(text.zh)) {
      const from = index.find(`zh:${run}`);
      if (from) {
        hits.push({ where: text.where, words: run, from });
        break;
      }
    }
  }
  return hits;
}
