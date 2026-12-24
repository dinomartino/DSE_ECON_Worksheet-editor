import { createStructuredQuestion } from '@/model/factories';
import type { StructuredQuestion } from '@/model/types';
import type { QuestionBuild } from '@/store/worksheetStore';
import { draftKeyPoints, fillDrq, LETTERS, type DrqBuildOptions } from './build';
import { partLetters } from './edit';
import type { BiDraft, DrqDraft } from './types';

/**
 * Some parts of a written DRQ as a question of their own (k-1078 step 5, u-r59q): the parts, and
 * only the Sources they need. A Source keeps its own letter, wherever it is printed (the teacher's
 * word, u-hg7g). Parts are numbered by their place, so a part's letter does change: (e) alone
 * prints as (a), and every "part (e)" in the words kept is moved with it.
 */

type Piece = Pick<DrqDraft, 'parts' | 'essay' | 'after'>;

/** Each part's letter as printed in the whole DRQ, the essay's in its place, and what it says. */
export function drqPieces(draft: Piece): Array<{ letter: string; marks: number; piece: DrqDraft['parts'][number] | DrqDraft['essay'] }> {
  const at = partLetters(draft);
  return [
    ...draft.parts.map((piece, i) => ({ letter: at.before[i], marks: piece.marks, piece })),
    { letter: at.essay, marks: draft.essay.marks, piece: draft.essay },
    ...draft.after.map((piece, i) => ({ letter: at.after[i], marks: piece.marks, piece })),
  ];
}

/** Every string under `x`. */
function* strings(x: unknown): Generator<string> {
  if (typeof x === 'string') yield x;
  else if (x && typeof x === 'object') for (const each of Object.values(x)) yield* strings(each);
}

function deep<T>(x: T, words: (text: string) => string): T {
  if (typeof x === 'string') return words(x) as T;
  if (Array.isArray(x)) return x.map((each) => deep(each, words)) as T;
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, deep(v, words)])) as T;
  return x;
}

// ---- which Sources ----

const JOIN_EN = String.raw`\s*(?:,\s*(?:and\s+|or\s+)?|and\s|or\s|to\s|&|[-–])\s*`;
const JOIN_ZH = String.raw`\s*[、及和與或至到–-]\s*`;
/** "Source B", "Sources A and C", "Sources A to D", 「資料A、B及C」, 「資料A至D」. */
const NAMED = new RegExp(String.raw`\bSources?\s+[A-Z]\b(?:${JOIN_EN}(?:Source\s+)?[A-Z]\b)*|資料\s*[A-Z](?![A-Za-z])(?:${JOIN_ZH}(?:資料\s*)?[A-Z](?![A-Za-z]))*`, 'g');
/** "the above sources", "all the sources", 「以上資料」: every one of them. */
const ALL = /\b(?:above|the|these|given|both|all|following)\s+sources\b(?!\s+(?:[A-Z]\b|of\b))|(?:以上|上述|所有|全部|上列|各項)資料(?!\s*[A-Z](?![A-Za-z]))/;

/** The letters a mention names, a range filled in. */
function lettersOf(mention: string): string[] {
  const found = [...mention.matchAll(/(?<![A-Za-z])[A-Z](?![A-Za-z])/g)];
  return found.flatMap((m, i) => {
    const before = i ? mention.slice(found[i - 1].index + 1, m.index) : '';
    if (!/^\s*(?:to\s|[-–至到])/.test(before)) return [m[0]];
    const from = found[i - 1][0].charCodeAt(0);
    return Array.from({ length: Math.max(1, m[0].charCodeAt(0) - from) }, (_, k) => String.fromCharCode(Math.min(from + 1 + k, m[0].charCodeAt(0))));
  });
}

/** The Sources `letters`' parts can't be answered or marked without, in printed order. */
export function sourcesFor(draft: DrqDraft, letters: readonly string[]): string[] {
  const every = draft.sources.map((s) => s.letter);
  const read = (x: unknown, need: Set<string>): boolean => {
    for (const text of strings(x)) {
      if (ALL.test(text)) return true;
      for (const m of text.match(NAMED) ?? []) lettersOf(m).forEach((l) => need.add(l));
    }
    return false;
  };
  const need = new Set<string>();
  for (const { letter, piece } of drqPieces(draft)) {
    if (!letters.includes(letter)) continue;
    // The essay's closing line, "With reference to the above sources", is the paper's and not the draft's.
    const own = new Set(piece.sources);
    if (piece === draft.essay || read(piece, own)) return every;
    if ('needs' in piece) piece.needs.forEach((n) => own.add(n.source));
    // It names none at all: which ones it needs is the teacher's to see, so none is left out.
    if (!every.some((l) => own.has(l))) return every;
    own.forEach((l) => need.add(l));
  }
  // A Source that speaks of another ("the fares in Source A") needs that one too.
  const seen = new Set<string>();
  for (let next = every.find((l) => need.has(l) && !seen.has(l)); next; next = every.find((l) => need.has(l) && !seen.has(l))) {
    seen.add(next);
    if (read(draft.sources.find((s) => s.letter === next), need)) return every;
  }
  return every.filter((l) => need.has(l));
}

// ---- part letters ----

const PART = String.raw`[(（][a-p][)）]`;
const PARTS = String.raw`${PART}(?:\s*(?:,\s*(?:and\s+|or\s+)?|and\s|or\s|[、及和與或])\s*${PART})*`;
/** "your answer in (a)", "parts (a) and (b)", 「你在(a)的答案」, 「(e)部」. An "(a)" with neither around it may be a list of the words' own. */
const PART_NAMED = new RegExp(
  String.raw`(?<=\b(?:[Pp]arts?|[Ii]n|[Ff]rom|to|of|with|[Ss]ee|[Uu]se|[Uu]sing)\s+)${PARTS}|(?<=(?:第|在|於|據|由|從|參考|參閱|按|見|用)\s*)${PARTS}|${PARTS}(?=\s*(?:部|分題|題|的|中|內|所))`,
  'g',
);

/** Parts left out whose answers the ticked ones speak of. */
export function partsAsked(draft: DrqDraft, letters: readonly string[]): Array<{ by: string; needs: string }> {
  const pieces = drqPieces(draft);
  const all = pieces.map((p) => p.letter);
  return pieces.flatMap(({ letter, piece }) => {
    if (!letters.includes(letter)) return [];
    const named = [...strings(piece)].flatMap((text) => (text.match(PART_NAMED) ?? []).flatMap((m) => [...m.matchAll(/[(（]([a-p])[)）]/g)].map((x) => x[1])));
    return [...new Set(named)].filter((l) => all.includes(l) && !letters.includes(l)).map((needs) => ({ by: letter, needs }));
  });
}

/** The opening line names the Sources that are there: "Study Sources A to D" over Source C alone reads "Study Source C". */
function introFor(intro: BiDraft, every: readonly string[], kept: readonly string[]): BiDraft {
  if (kept.length === every.length) return intro;
  const list = (and: string, comma: string) => (kept.length === 1 ? kept[0] : `${kept.slice(0, -1).join(comma)}${and}${kept[kept.length - 1]}`);
  const words = (text: string) =>
    text.replace(NAMED, (m) => (lettersOf(m).every((l) => kept.includes(l)) ? m : m.startsWith('資料') ? `資料${list('及', '、')}` : `Source${kept.length > 1 ? 's' : ''} ${list(' and ', ', ')}`));
  return { en: words(intro.en), zh: words(intro.zh) };
}

/** `letters`' parts as a question of their own, for the store or the bank. */
export function partsBuild(draft: DrqDraft, letters: readonly string[], opts: DrqBuildOptions): QuestionBuild {
  const pieces = drqPieces(draft);
  const kept = pieces.map((p, i) => (letters.includes(p.letter) ? i : -1)).filter((i) => i >= 0);
  const to = new Map(kept.map((from, i) => [pieces[from].letter, LETTERS[i] ?? String(i + 1)]));
  const words = (text: string) => text.replace(PART_NAMED, (m) => m.replace(/([(（])([a-p])(?=[)）])/g, (whole, open: string, l: string) => (to.has(l) ? open + to.get(l) : whole)));
  const sources = sourcesFor(draft, letters);
  const moved: DrqDraft = {
    ...draft,
    intro: introFor(draft.intro, draft.sources.map((s) => s.letter), sources),
    sources: draft.sources.filter((s) => sources.includes(s.letter)),
    parts: deep(draft.parts, words),
    essay: deep(draft.essay, words),
    after: deep(draft.after, words),
  };
  const essayAt = draft.parts.length;
  return {
    typeId: 'structured',
    fill: (fresh) => {
      const { tags: _whole, ...whole } = fillDrq(moved, opts, to.get(pieces[essayAt].letter))(fresh) as StructuredQuestion;
      void _whole;
      const tags = draftKeyPoints(draft, letters);
      return { ...whole, parts: kept.map((i) => whole.parts[i]), ...(tags.length ? { tags } : {}) } satisfies StructuredQuestion;
    },
  };
}

/** The same in memory, for a check or the bank. */
export const partsQuestion = (draft: DrqDraft, letters: readonly string[], opts: DrqBuildOptions): StructuredQuestion =>
  partsBuild(draft, letters, opts).fill(createStructuredQuestion()) as StructuredQuestion;
