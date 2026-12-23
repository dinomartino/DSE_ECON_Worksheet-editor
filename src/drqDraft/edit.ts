import { LETTERS } from './build';
import type { DrqDraft, DrqPartDraft, EssayDraft, FactDraft, SourceDraft } from './types';
import { drqFrom, jsonOf } from './validate';

/**
 * A change to a written DRQ (k-1037): the model's reply holds only the pieces that change, and
 * they are put into the DRQ here. What the reply leaves out is not written again by anyone, so it
 * stays as it was. Pieces go by the letters the DRQ prints now; when one goes, comes or moves, the
 * rest are lettered again and every reference follows.
 */
export interface DrqEdit {
  /** One, or none = as it is; `essay` too. */
  intro: DrqDraft['intro'][];
  facts: FactDraft[];
  dropFacts: string[];
  sources: SourceDraft[];
  dropSources: string[];
  /** Every letter that remains in its new order; empty = nothing moves. */
  sourceOrder: string[];
  parts: Array<{ at: string; part: DrqPartDraft }>;
  essay: EssayDraft[];
  dropParts: string[];
  partOrder: string[];
}

const lower = (i: number): string => LETTERS[i] ?? String(i + 1);

/** The parts' letters as printed, without brackets: "a", "b"… the essay's, then those after it. */
export function partLetters(draft: Pick<DrqDraft, 'parts' | 'after'>): { before: string[]; essay: string; after: string[] } {
  const n = draft.parts.length;
  return { before: draft.parts.map((_, i) => lower(i)), essay: lower(n), after: draft.after.map((_, i) => lower(n + 1 + i)) };
}

const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : []);
/** "b", "(b)", "Source B" → "b": a letter however the model writes it; '' for anything else, a sub-part's too. */
const letterOf = (x: string): string => /^\s*(?:part|source|分題|資料)?\s*[(（]?([a-z])[)）]?\s*$/i.exec(x)?.[1].toLowerCase() ?? '';

/** The reply as an edit, or null when it is not the requested JSON. */
export function parseDrqEdit(text: string): DrqEdit | null {
  const r = jsonOf(text);
  if (!r || !['intro', 'facts', 'sources', 'parts', 'essay'].every((k) => Array.isArray(r[k]))) return null;
  const parts = (r.parts as unknown[]).map((p) => (p ?? {}) as { at?: unknown; part?: unknown });
  const essay = (r.essay as unknown[])[0];
  // The pieces read exactly as a whole DRQ's are.
  const pieces = drqFrom({ intro: (r.intro as unknown[])[0], facts: r.facts, sources: r.sources, parts: parts.map((p) => p.part), essay });
  return {
    intro: (r.intro as unknown[]).length ? [pieces.intro] : [],
    facts: pieces.facts,
    dropFacts: strings(r.dropFacts),
    sources: pieces.sources,
    dropSources: strings(r.dropSources).map((l) => letterOf(l).toUpperCase()),
    sourceOrder: strings(r.sourceOrder).map((l) => letterOf(l).toUpperCase()),
    parts: pieces.parts.map((part, i) => ({ at: letterOf(typeof parts[i].at === 'string' ? parts[i].at : ''), part })),
    essay: essay === undefined ? [] : [pieces.essay],
    dropParts: strings(r.dropParts).map(letterOf),
    partOrder: strings(r.partOrder).map(letterOf),
  };
}

/**
 * The letters in their new order: those there now less the dropped, the new ones at `newAt`, or
 * `order` when it names each of them once. Null when it names others, or leaves one out: a piece
 * goes only when the reply says so.
 */
function arranged(now: readonly string[], dropped: readonly string[], added: readonly string[], order: readonly string[], newAt: (kept: string[]) => number): string[] | null {
  if (dropped.some((l) => !now.includes(l)) || new Set(added).size !== added.length || added.includes('')) return null;
  const kept = now.filter((l) => !dropped.includes(l));
  const at = newAt(kept);
  const all = [...kept.slice(0, at), ...added, ...kept.slice(at)];
  if (!order.length) return all;
  return order.length === all.length && all.every((l) => order.includes(l)) ? [...order] : null;
}

/** "Source B", "Sources A and C", 「資料A、B及C」 inside a text. */
const MENTION = /\bSources?\s+[A-Z](?:(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s+or\s+)[A-Z]\b)*(?![A-Za-z])|資料\s*[A-Z](?:[、及和與或][A-Z])*(?![A-Za-z])/g;

/** A text with every source it names under its new letter. */
export const movedLetters = (text: string, to: ReadonlyMap<string, string>): string => text.replace(MENTION, (m) => m.replace(/[A-Z](?![A-Za-z])/g, (l) => to.get(l) ?? l));

/** Every reference to a source moved to its new letter; null when a text still names one that is gone. */
function relettered(draft: DrqDraft, to: ReadonlyMap<string, string>, gone: ReadonlySet<string>): DrqDraft | null {
  let lost = false;
  const words = (text: string) =>
    text.replace(MENTION, (m) =>
      m.replace(/[A-Z](?![A-Za-z])/g, (l) => {
        if (gone.has(l)) lost = true;
        return to.get(l) ?? l;
      }),
    );
  const deep = <T>(x: T): T => {
    if (typeof x === 'string') return words(x) as T;
    if (Array.isArray(x)) return x.map(deep) as T;
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, deep(v)])) as T;
    return x;
  };
  const refs = (letters: string[]) => letters.filter((l) => !gone.has(l)).map((l) => to.get(l) ?? l).sort();
  const part = (p: DrqPartDraft): DrqPartDraft => ({ ...p, sources: refs(p.sources), needs: p.needs.filter((n) => !gone.has(n.source)).map((n) => ({ ...n, source: to.get(n.source) ?? n.source })) });
  const read = deep(draft);
  if (lost) return null;
  return {
    ...read,
    sources: read.sources.map((s) => ({ ...s, letter: to.get(s.letter) ?? s.letter })),
    parts: read.parts.map(part),
    essay: { ...read.essay, sources: refs(read.essay.sources), criteria: read.essay.criteria.map((c) => ({ ...c, options: c.options.map((o) => ({ ...o, sources: refs(o.sources) })) })) },
    after: read.after.map(part),
  };
}

/**
 * Where each piece of a changed DRQ was before: its old letter, in the new printed order; '' = new.
 * The essay's letter is among `parts`. What puts a change into the paper piece by piece (`paper.ts`).
 */
export interface DrqCame {
  sources: string[];
  parts: string[];
}

/** The DRQ with the edit made; null when the pieces don't fit together (the caller asks again). */
export const applyDrqEdit = (draft: DrqDraft, edit: DrqEdit): DrqDraft | null => editedDrq(draft, edit)?.draft ?? null;

/** `applyDrqEdit`, with where each piece came from. */
export function editedDrq(draft: DrqDraft, edit: DrqEdit): { draft: DrqDraft; came: DrqCame } | null {
  const changedFacts = new Map(edit.facts.map((f) => [f.id, f]));
  const known = new Set(draft.facts.map((f) => f.id));
  const facts = [...draft.facts.filter((f) => !edit.dropFacts.includes(f.id)).map((f) => (f.id && changedFacts.get(f.id)) || f), ...edit.facts.filter((f) => !known.has(f.id))];

  const at = partLetters(draft);
  const parts = new Map<string, DrqPartDraft>([...draft.parts.map((p, i): [string, DrqPartDraft] => [at.before[i], p]), ...draft.after.map((p, i): [string, DrqPartDraft] => [at.after[i], p]), ...edit.parts.map((p): [string, DrqPartDraft] => [p.at, p.part])]);
  const now = [...at.before, at.essay, ...at.after];
  const newParts = edit.parts.map((p) => p.at).filter((l) => !now.includes(l));
  const partOrder = arranged(now, edit.dropParts, newParts, edit.partOrder, (kept) => kept.indexOf(at.essay));
  // The essay is never a part, and never goes.
  if (!partOrder || edit.dropParts.includes(at.essay) || edit.parts.some((p) => p.at === at.essay)) return null;
  const essayAt = partOrder.indexOf(at.essay);

  const changed = new Map(edit.sources.map((s) => [s.letter, s]));
  const letters = draft.sources.map((s) => s.letter);
  const newSources = edit.sources.map((s) => s.letter).filter((l) => !letters.includes(l));
  const next: DrqDraft = {
    intro: edit.intro[0] ?? draft.intro,
    facts,
    sources: draft.sources.map((s) => changed.get(s.letter) ?? s),
    parts: partOrder.slice(0, essayAt).map((l) => parts.get(l)!),
    essay: edit.essay[0] ?? draft.essay,
    after: partOrder.slice(essayAt + 1).map((l) => parts.get(l)!),
  };
  const from = (order: readonly string[], before: readonly string[]) => order.map((l) => (before.includes(l) ? l : ''));
  const cameParts = from(partOrder, now);
  if (!newSources.length && !edit.dropSources.length && !edit.sourceOrder.length) return { draft: next, came: { sources: letters, parts: cameParts } };

  const order = arranged(letters, edit.dropSources, newSources, edit.sourceOrder, (kept) => kept.length);
  if (!order || new Set(order).size !== order.length) return null;
  const sources = new Map([...draft.sources, ...edit.sources].map((s) => [s.letter, s]));
  const made = relettered({ ...next, sources: order.map((l) => sources.get(l)!) }, new Map(order.map((l, i) => [l, String.fromCharCode(65 + i)])), new Set(edit.dropSources));
  return made && { draft: made, came: { sources: from(order, letters), parts: cameParts } };
}
