import { clean, emptySides, glossaryPass, STEM_NUMBER, type GlossaryContext } from '@/generate/validate';
import type { Glossary } from '@/glossary/types';
import { schemeMax } from '@/model/markScheme';
import type { Side } from '@/model/textSlots';
import { checkNearCopy, withItsCopies, type CorpusDoc, type CorpusIndex } from '@/questionStudio/nearCopy';
import { sameFiguresAs } from '@/questionStudio/sameQuestion';
import { schemeOf } from './build';
import { nearCopyDetail } from './nearNote';
import type { BiDraft, CheckedDraft, DraftNote, GroupDraft, LqDraft, PartDraft, PointDraft, SchemeDraft, SubPartDraft } from './types';
import { distance, rangeText, requestSize, type DraftSize } from './size';

/**
 * What the model returned, read and checked (k-0797). Hard failures mean nothing can be built
 * (no parts, an empty stem or part, marks that are not whole numbers above 0): the teacher is
 * told and may try again. Everything else is a note shown beside the draft, never a reason to
 * hide it (k-0531: the teacher decides): a total other than asked, a leaf whose scheme awards
 * more or less than its marks, a leaf with no scheme, an EDB term, words too close to a real
 * question. 中文 deny-forms are fixed in place, as From source fixes them.
 */

const LETTERS = 'abcdefghijklmnop';
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii'];
/** A label the paper prints; a model that writes it would print it twice. */
const PART_LABEL = /^\s*[(（](?:[a-h]|[ivx]{1,4})[)）]\s*/i;

// ---- the reply ----

const str = (x: unknown): string => (typeof x === 'string' ? x : '');
const bi = (x: unknown): BiDraft => {
  const r = (x ?? {}) as { en?: unknown; zh?: unknown };
  return { en: str(r.en), zh: str(r.zh) };
};
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
/** Keeps a non-integer visible to the checks (as NaN) instead of rounding it into range. */
const int = (x: unknown): number => (typeof x === 'number' && Number.isInteger(x) ? x : Number.NaN);
/** A rule: 0 (none) for anything not a whole number above 0. */
const rule = (x: unknown): number => (typeof x === 'number' && Number.isInteger(x) && x > 0 ? x : 0);
const obj = (x: unknown) => (x ?? {}) as Record<string, unknown>;

function schemeFrom(raw: unknown): SchemeDraft {
  return {
    groups: list(obj(raw).groups).map((g): GroupDraft => {
      const group = obj(g);
      return {
        heading: bi(group.heading),
        each: rule(group.each),
        take: rule(group.take),
        max: rule(group.max),
        points: list(group.points).map((p): PointDraft => {
          const point = obj(p);
          return { text: bi(point.text), marks: int(point.marks), alternatives: list(point.alternatives).map(bi) };
        }),
      };
    }),
  };
}

/** The reply as a draft, or null when it is not the requested JSON. */
export function parseDraftReply(text: string): LqDraft | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  let data: unknown;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  const r = obj(data);
  if (!Array.isArray(r.parts)) return null;
  return {
    stem: bi(r.stem),
    parts: r.parts.map((p): PartDraft => {
      const part = obj(p);
      return {
        text: bi(part.text),
        marks: int(part.marks),
        scheme: schemeFrom(part.scheme),
        subParts: list(part.subParts).map((s): SubPartDraft => {
          const sub = obj(s);
          return { text: bi(sub.text), marks: int(sub.marks), scheme: schemeFrom(sub.scheme) };
        }),
      };
    }),
  };
}

// ---- tidy ----

function tidyScheme(scheme: SchemeDraft, sides: readonly Side[]): SchemeDraft {
  return {
    groups: scheme.groups.map((g) => ({
      ...g,
      heading: clean(g.heading, sides),
      points: g.points
        .map((p) => ({ text: clean(p.text, sides), marks: p.marks, alternatives: p.alternatives.map((a) => clean(a, sides)).filter((a) => sides.some((s) => a[s])) }))
        // A point with no words on any printed side is nothing a co-marker could read.
        .filter((p) => sides.some((s) => p.text[s])),
    })),
  };
}

/** Every text tidied (Hong Kong forms, full-width 中文 punctuation), printed labels stripped, unprinted sides dropped. */
export function tidyDraft(raw: LqDraft, sides: readonly Side[]): LqDraft {
  return {
    stem: clean(raw.stem, sides, STEM_NUMBER),
    parts: raw.parts.map((p) => ({
      text: clean(p.text, sides, PART_LABEL),
      marks: p.marks,
      scheme: tidyScheme(p.scheme, sides),
      subParts: p.subParts.map((s) => ({ text: clean(s.text, sides, PART_LABEL), marks: s.marks, scheme: tidyScheme(s.scheme, sides) })),
    })),
  };
}

// ---- checks ----

const schemeTexts = (scheme: SchemeDraft): BiDraft[] => scheme.groups.flatMap((g) => [g.heading, ...g.points.flatMap((p) => [p.text, ...p.alternatives])]);

/** Every text of the draft, in print order. */
export function draftTexts(draft: LqDraft): BiDraft[] {
  return [
    draft.stem,
    ...draft.parts.flatMap((p) => [p.text, ...schemeTexts(p.scheme), ...p.subParts.flatMap((s) => [s.text, ...schemeTexts(s.scheme)])]),
  ];
}

/** The question's printed words (stem and parts, no scheme), one string a side: what a near copy is judged on. */
export function printedWords(draft: LqDraft): { en: string; zh: string } {
  const texts = [draft.stem, ...draft.parts.flatMap((p) => [p.text, ...p.subParts.map((s) => s.text)])];
  return { en: texts.map((t) => t.en).join(' '), zh: texts.map((t) => t.zh).join(' ') };
}

/** The leaves' marks, a part without sub-parts counting its own. */
export function draftTotal(draft: LqDraft): number {
  return draft.parts.reduce((sum, p) => sum + (p.subParts.length ? p.subParts.reduce((s, sub) => s + (sub.marks > 0 ? sub.marks : 0), 0) : p.marks > 0 ? p.marks : 0), 0);
}

export interface DraftCheckContext {
  sides: readonly Side[];
  /** The total asked; undefined = Any (not checked, unless `size` says otherwise). */
  marks?: number;
  /** The size the request asked for (u-28of, `./size.ts:requestSize`); wins over `marks`. */
  size?: DraftSize;
  glossary: Glossary | null;
  /** The bank's and the teacher's questions (`questionStudio/corpus.ts`); null skips the check. */
  corpus: CorpusIndex | null;
  /** The question(s) the teacher asked for again with new figures (u-e05m): not a near copy, but the figures must have changed. */
  repeats?: readonly CorpusDoc[];
}

const SIDE_LABEL: Record<Side, string> = { en: 'English', zh: '中文' };

export function checkDraft(raw: LqDraft, ctx: DraftCheckContext): CheckedDraft {
  const { sides } = ctx;
  const draft = tidyDraft(raw, sides);
  const fails: string[] = [];
  const notes: DraftNote[] = [];
  for (const side of emptySides(draft.stem, sides)) fails.push(`The stem is empty (${SIDE_LABEL[side]})`);
  if (!draft.parts.length) fails.push('It has no parts');

  const leaf = (where: string, text: BiDraft, marks: number, scheme: SchemeDraft) => {
    if (emptySides(text, sides).length) fails.push(`Part ${where} is empty`);
    if (!(Number.isInteger(marks) && marks > 0)) {
      fails.push(`Part ${where} marks are not a whole number above 0`);
      return;
    }
    const built = schemeOf(scheme);
    if (!built) {
      notes.push({ code: 'noScheme', where, detail: `${where} has no marking scheme` });
      return;
    }
    const total = schemeMax(built);
    if (total !== marks) notes.push({ code: 'scheme', where, detail: `${where}: the scheme awards ${total}, the part carries ${marks}` });
  };
  draft.parts.forEach((part, i) => {
    const letter = `(${LETTERS[i] ?? i + 1})`;
    if (!part.subParts.length) return leaf(letter, part.text, part.marks, part.scheme);
    if (emptySides(part.text, sides).length) notes.push({ code: 'empty', where: letter, detail: `${letter} has no lead-in` });
    part.subParts.forEach((sub, j) => leaf(`${letter}(${ROMAN[j] ?? j + 1})`, sub.text, sub.marks, sub.scheme));
  });

  const size = ctx.size ?? requestSize({ marks: ctx.marks });
  if (!fails.length && size.marks) {
    const total = draftTotal(draft);
    if (distance(total, size.marks) > 0) notes.push({ code: 'total', detail: `Totals ${total} marks (asked for ${rangeText(size.marks)})` });
  }
  if (!fails.length && size.parts && distance(draft.parts.length, size.parts) > 0) {
    notes.push({ code: 'parts', detail: `${draft.parts.length} parts (asked for ${rangeText(size.parts)})` });
  }

  if (ctx.corpus) {
    const near = checkNearCopy(printedWords(draft), ctx.corpus, [], ctx.repeats?.length ? withItsCopies(ctx.repeats, ctx.corpus) : []);
    if (near.tooClose) notes.push({ code: 'nearCopy', detail: nearCopyDetail(near.percent, near.closest?.id) });
  }

  if (!fails.length && ctx.repeats?.length) {
    const now = printedWords(draft);
    const kept = ctx.repeats.some((original) => sides.some((side) => sameFiguresAs(original[side], now[side])));
    if (kept) notes.push({ code: 'figures', detail: 'Its figures are the same as the original question\'s' });
  }

  const glossaryCtx: GlossaryContext = { sides, source: '', sourceSide: 'en', glossary: ctx.glossary };
  for (const line of glossaryPass(draftTexts(draft), glossaryCtx)) notes.push({ code: 'term', detail: line });
  return { draft, fails, notes };
}
