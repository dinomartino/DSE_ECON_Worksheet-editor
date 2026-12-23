/**
 * DRQ from news, step 1 (k-1028, plan k-0830 § 3): what the teacher gives (a link, pasted text, a
 * screenshot, a table) → "What happened": a summary in our words, the facts with where each comes
 * from, and 1–3 syllabus concepts. Step 2 (not built) hands that to the DRQ writer
 * (`src/drqDraft/`). The engine is pure over injected deps: no React, no Settings, no storage.
 *
 * An article's text lives in memory only. It is somebody else's work and untrusted: it is data to
 * the model, plain text on the screen, and never a sentence in a Source.
 */
import type { FactOrigin } from '@/drqDraft/types';
import type { BiDraft } from '@/generate/types';

export type { BiDraft, FactOrigin };

export type NewsSourceKind = 'link' | 'text' | 'screenshot' | 'table';

export interface NewsSource {
  /** `S1`, `S2`…: what a fact's `source` names. Never reused in one sitting. */
  id: string;
  kind: NewsSourceKind;
  /** The outlet, or who made the table. The teacher may correct these three. */
  outlet: string;
  /** YYYY-MM-DD, or '' when the page doesn't say. */
  date: string;
  title: string;
  /** The page it was read from, for the teacher to open. Never sent to the AI. */
  url: string;
  text: string;
}

export interface NewsFact {
  id: string;
  text: BiDraft;
  /** The source it was read in. */
  source: string;
  /** Said plainly there; false = vague, a forecast, one side's claim. The teacher may change it. */
  clear: boolean;
  /** Why it isn't clear. */
  why: BiDraft;
}

export type ConceptFit = 'in' | 'partly' | 'beyond';

export interface NewsConcept {
  /** A key point code of the EDB syllabus (`C.ped`); for `beyond`, the nearest one. */
  code: string;
  /** How far the syllabus covers it; absent once the teacher chose the key point. */
  fit?: ConceptFit;
  /** How the event shows it. */
  why: BiDraft;
}

/** What the AI read, and what the teacher made of it since. */
export interface NewsReading {
  summary: BiDraft;
  facts: NewsFact[];
  /** What the sources leave open. */
  missing: BiDraft[];
  concepts: NewsConcept[];
  /** Why there is no concept, when there is none. */
  whyNone: BiDraft;
}

export const MAX_SOURCES = 4;
export const MAX_CONCEPTS = 3;
export const MAX_FACTS = 12;
/** Characters of one source sent to the AI (as `reels news`). */
export const SOURCE_CHARS = 14_000;

/** An article is the outlet's; a table is what the teacher brought. */
export const originOf = (source: Pick<NewsSource, 'kind'>): FactOrigin => (source.kind === 'table' ? 'brief' : 'article');

/** "The Standard, 2026-12-01", '' when neither is known. */
export const sourceLabel = (source: Pick<NewsSource, 'outlet' | 'date'>): string => [source.outlet.trim(), source.date.trim()].filter(Boolean).join(', ');
