import type { Glossary } from '@/glossary/types';
import type { Side } from '@/model/textSlots';
import { isTextless, usableFacts } from './check';
import { sourceLabel, type NewsReading, type NewsSource } from './types';

/**
 * What goes on from "What happened" to the DRQ writer (k-1038): the facts the teacher left as
 * usable, whose they are, and the key points. The articles go beside them only to be compared with
 * what is written: the writer never gets one, and nothing of them is saved.
 */
export interface NewsBrief {
  news: Array<{ text: string; outlet: string; date: string; table?: true }>;
  articles: Array<{ label: string; text: string }>;
  keyPoints: string[];
  /** Sources of these facts with no outlet: a DRQ prints where its facts come from. */
  unnamed: string[];
}

export function newsBrief(reading: Pick<NewsReading, 'facts' | 'concepts'>, sources: readonly NewsSource[], sides: readonly Side[], glossary: Glossary | null = null): NewsBrief {
  const facts = usableFacts(reading, sources, glossary).flatMap((f) => {
    const source = sources.find((s) => s.id === f.source);
    const text = sides.map((side) => f.text[side].trim()).filter(Boolean).join(' / ');
    return source && text ? [{ text, source }] : [];
  });
  return {
    news: facts.map(({ text, source }) => ({ text, outlet: source.outlet.trim(), date: source.date.trim(), ...(source.kind === 'table' ? { table: true as const } : {}) })),
    // Every article read, not only those with a fact left: a sentence of any of them is somebody else's.
    // None when one's text isn't here (a reopened topic): the DRQ must not say it was compared with them all.
    articles: sources.some((s) => s.kind !== 'table' && isTextless(s)) ? [] : sources.filter((s) => s.kind !== 'table' && s.text.trim()).map((s) => ({ label: sourceLabel(s), text: `${s.title}\n${s.text}` })),
    keyPoints: reading.concepts.map((c) => c.code),
    unnamed: [...new Set(facts.filter((f) => !f.source.outlet.trim()).map((f) => f.source.id))],
  };
}
