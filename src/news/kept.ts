import type { Glossary } from '@/glossary/types';
import { factProblems, isCopied, isTextless, seenFigures, summaryProblems } from './check';
import type { BiDraft, ConceptFit, NewsConcept, NewsFact, NewsReading, NewsSource, NewsSourceKind } from './types';

/**
 * What a saved DRQ topic keeps of "What happened" (k-1078, user u-2mrj): our own words, and whose
 * each fact is. An article's text, headline, link or picture is never kept, nor a line that still
 * holds its words. In its place each fact keeps which of its figures were seen in its source, so a
 * reopened topic can still be corrected and used; a new figure needs the article again.
 */

const NONE: BiDraft = { en: '', zh: '' };
const KINDS: readonly NewsSourceKind[] = ['link', 'text', 'screenshot', 'table'];
const FITS: readonly ConceptFit[] = ['in', 'partly', 'beyond'];

export interface KeptReading {
  reading: NewsReading;
  sources: NewsSource[];
  /** The summary and facts left out because they still held an article's words. */
  copied: number;
}

const sourceKept = ({ id, kind, outlet, date }: NewsSource): NewsSource => ({ id, kind, outlet, date, title: '', url: '', text: '', kept: true });

export function keepReading(reading: NewsReading, sources: readonly NewsSource[], glossary: Glossary | null = null): KeptReading {
  const ours = (text: BiDraft) => !isCopied(text, sources, glossary);
  const orNone = (text: BiDraft): BiDraft => (ours(text) ? text : NONE);
  let copied = 0;
  const facts = reading.facts.flatMap((f): NewsFact[] => {
    if (!ours(f.text)) {
      copied += 1;
      return [];
    }
    const source = sources.find((s) => s.id === f.source);
    // What was seen in a reopened source before still stands, with no text to look in or a half-pasted one.
    const seen = source && !isTextless(source) ? seenFigures(f.text, factProblems(f, sources, glossary)) : [];
    const known = source ? [...new Set([...(source.kept ? (f.known ?? []) : []), ...seen])] : [];
    return [{ ...f, why: orNone(f.why), known }];
  });
  if (!ours(reading.summary)) copied += 1;
  const summary = orNone(reading.summary);
  const summaryKnown = seenFigures(summary, summaryProblems(summary, sources, glossary, reading.known));
  return {
    reading: {
      summary,
      facts,
      missing: reading.missing.filter(ours),
      concepts: reading.concepts.map((c) => ({ ...c, why: orNone(c.why) })),
      whyNone: orNone(reading.whyNone),
      known: sources.some((s) => s.kept) ? [...new Set([...(reading.known ?? []), ...summaryKnown])] : summaryKnown,
    },
    sources: sources.map(sourceKept),
    copied,
  };
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isStr = (x: unknown): x is string => typeof x === 'string';
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const text = (x: unknown): BiDraft | undefined => (isObj(x) && isStr(x.en) && isStr(x.zh) ? { en: x.en, zh: x.zh } : undefined);
const strings = (x: unknown): string[] => list(x).filter(isStr);

/** A source as it was kept, and never more of it than `keepReading` keeps. */
export function readKeptSource(x: unknown): NewsSource | undefined {
  if (!isObj(x) || !isStr(x.id) || !KINDS.includes(x.kind as NewsSourceKind)) return undefined;
  return sourceKept({ id: x.id, kind: x.kind as NewsSourceKind, outlet: isStr(x.outlet) ? x.outlet : '', date: isStr(x.date) ? x.date : '', title: '', url: '', text: '' });
}

/** A saved reading, field by field: a damaged fact or concept is left out, the rest opens. Undefined with no summary to show. */
export function readKeptReading(x: unknown): NewsReading | undefined {
  if (!isObj(x)) return undefined;
  const summary = text(x.summary);
  if (!summary) return undefined;
  return {
    summary,
    facts: list(x.facts).flatMap((f): NewsFact[] => {
      const words = isObj(f) ? text(f.text) : undefined;
      return isObj(f) && words && isStr(f.id) && isStr(f.source) ? [{ id: f.id, text: words, source: f.source, clear: f.clear === true, why: text(f.why) ?? NONE, known: strings(f.known) }] : [];
    }),
    missing: list(x.missing).flatMap((m) => text(m) ?? []),
    concepts: list(x.concepts).flatMap((c): NewsConcept[] => (isObj(c) && isStr(c.code) ? [{ code: c.code, ...(FITS.includes(c.fit as ConceptFit) ? { fit: c.fit as ConceptFit } : {}), why: text(c.why) ?? NONE }] : [])),
    whyNone: text(x.whyNone) ?? NONE,
    known: strings(x.known),
  };
}
