import { hasEssayNote, sourceLetter } from './drq';
import { partRootOf, rootIdOf } from './lineage';
import { partMarks } from './marks';
import type { ContentBlock, Question, QuestionPart, RichText, StructuredQuestion } from './types';

/**
 * Some parts of a data-response question as a question of their own (k-1078 step 5, u-055m): the
 * parts, and only the Sources they need. A Source keeps its own letter wherever it is printed
 * (the teacher's word, u-hg7g). Parts are numbered by their place, so a part's letter does
 * change: (e) alone prints as (a), and every "part (e)" in the words taken is moved with it.
 */

export interface DrqPart {
  /** The part's identity across copies (`lineage.ts:partRootOf`). */
  key: string;
  /** Its printed letter, `c`. */
  letter: string;
  marks: number;
}

const letterAt = (i: number): string => String.fromCharCode(97 + i);

/** The parts of a DRQ with something to choose: two or more. Empty for any other question. */
export function drqPartsOf(question: Question): DrqPart[] {
  const parts = partsOf(question);
  return parts.length > 1 && hasSource(question) ? parts : [];
}

const hasSource = (question: Question): boolean => question.type === 'structured' && (question as StructuredQuestion).blocks.some((block) => block.kind === 'source');

/** The parts `questions` hold, by their keys: a part in a paper is not put in twice. */
export const partKeysIn = (questions: readonly Question[]): Set<string> => new Set(questions.flatMap((question) => partsOf(question).map((part) => part.key)));

/** Whether `questions` hold every part of a DRQ, or of some parts of one: in the whole, or each on its own. */
export function drqHeldBy(questions: readonly Question[]): (question: Question) => boolean {
  const keys = partKeysIn(questions);
  return (question) => {
    const parts = hasSource(question) ? partsOf(question) : [];
    return parts.length > 0 && parts.every((part) => keys.has(part.key));
  };
}

function partsOf(question: Question): DrqPart[] {
  if (question.type !== 'structured') return [];
  return ((question as StructuredQuestion).parts ?? []).map((part, i) => ({ key: partRootOf(part), letter: letterAt(i), marks: partMarks(part) }));
}

// ---- the words of a piece ----

const isRuns = (x: unknown): x is RichText => Array.isArray(x) && x.length > 0 && x.every((run) => run && typeof run === 'object' && typeof (run as { text?: unknown }).text === 'string');

/** Every text under `x`, each language on its own, its runs joined. */
function* texts(x: unknown): Generator<string> {
  if (isRuns(x)) yield x.map((run) => run.text).join('');
  else if (x && typeof x === 'object') for (const each of Object.values(x)) yield* texts(each);
}

/** `x` with every text put through `edit`; what it leaves alone stays the same object. */
function mapTexts<T>(x: T, edit: (runs: RichText) => RichText): T {
  if (isRuns(x)) return edit(x) as T;
  if (Array.isArray(x)) {
    const next = x.map((each) => mapTexts(each, edit));
    return (next.some((each, i) => each !== x[i]) ? next : x) as T;
  }
  if (!x || typeof x !== 'object') return x;
  const next = Object.entries(x).map(([key, value]) => [key, mapTexts(value, edit)] as const);
  return next.some(([key, value]) => value !== (x as Record<string, unknown>)[key]) ? (Object.fromEntries(next) as T) : x;
}

/** The matches of `pattern` replaced, a match split over bold and plain runs included: its new words take the first run's look. */
function replaced(runs: RichText, pattern: RegExp, by: (match: string) => string): RichText {
  const whole = runs.map((run) => run.text).join('');
  const edits = [...whole.matchAll(pattern)].map((m) => ({ from: m.index, to: m.index + m[0].length, next: by(m[0]) })).filter((e) => whole.slice(e.from, e.to) !== e.next);
  if (!edits.length) return runs;
  let start = 0;
  return runs.flatMap((run) => {
    const end = start + run.text.length;
    let text = '';
    let at = start;
    for (const e of edits) {
      if (e.to <= at || e.from >= end) continue;
      text += whole.slice(at, Math.max(at, e.from)) + (e.from >= start ? e.next : '');
      at = Math.min(end, e.to);
    }
    text += whole.slice(at, end);
    start = end;
    return text === run.text ? [run] : text ? [{ ...run, text }] : [];
  });
}

// ---- which Sources ----

const JOIN_EN = String.raw`\s*(?:,\s*(?:and\s+|or\s+)?|and\s|or\s|to\s|&|[-–])\s*`;
const JOIN_ZH = String.raw`\s*[、及和與或至到–-]\s*`;
/** "Source B", "Sources A and C", "Sources A to D", 「資料A、B及C」, 「資料A至D」. */
const NAMED = new RegExp(String.raw`\bSources?\s+[A-Z]\b(?:${JOIN_EN}(?:Source\s+)?[A-Z]\b)*|資料\s*[A-Z](?![A-Za-z])(?:${JOIN_ZH}(?:資料\s*)?[A-Z](?![A-Za-z]))*`, 'g');
/** "the above sources", "all the sources", 「以上資料」: every one of them. */
const ALL = /\b(?:[Aa]bove|[Tt]he|[Tt]hese|[Gg]iven|[Bb]oth|[Aa]ll|[Ff]ollowing)\s+[Ss]ources\b(?!\s+(?:[A-Z]\b|of\b))|(?:以上|上述|所有|全部|上列|各項)資料(?!\s*[A-Z](?![A-Za-z]))/;

/** The letters a mention names, a range filled in. */
function lettersOf(mention: string): string[] {
  const found = [...mention.matchAll(/(?<![A-Za-z])[A-Z](?![A-Za-z])/g)];
  return found.flatMap((m, i) => {
    const before = i ? mention.slice(found[i - 1].index + 1, m.index) : '';
    if (!/^\s*(?:to\s|[-–至到])/.test(before)) return [m[0]];
    const [from, to] = [found[i - 1][0].charCodeAt(0), m[0].charCodeAt(0)];
    return Array.from({ length: Math.max(1, to - from) }, (_, k) => String.fromCharCode(Math.min(from + 1 + k, to)));
  });
}

type SourceBlock = Extract<ContentBlock, { kind: 'source' }>;
const sourcesOf = (question: StructuredQuestion): Array<{ letter: string; block: SourceBlock }> =>
  question.blocks.filter((block): block is SourceBlock => block.kind === 'source').map((block, i) => ({ letter: sourceLetter(block, i), block }));

/** The Sources (their letters, in printed order) `keys`' parts can't be answered or marked without. */
export function sourcesForParts(question: Question, keys: readonly string[]): string[] {
  const drq = question as StructuredQuestion;
  const sources = sourcesOf(drq);
  const every = sources.map((s) => s.letter);
  /** What `x` names; undefined = all of them. */
  const named = (x: unknown): string[] | undefined => {
    const all = [...texts(x)];
    return all.some((text) => ALL.test(text)) ? undefined : all.flatMap((text) => (text.match(NAMED) ?? []).flatMap(lettersOf)).filter((l) => every.includes(l));
  };
  const need = new Set<string>();
  for (const part of drq.parts) {
    if (!keys.includes(partRootOf(part))) continue;
    const own = named(part);
    // It names none: which it needs is the teacher's to see, so none is left out.
    if (!own?.length) return every;
    own.forEach((l) => need.add(l));
  }
  // A Source that speaks of another ("the fares in Source A") needs that one too.
  for (const seen = new Set<string>(); ; ) {
    const next = sources.find((s) => need.has(s.letter) && !seen.has(s.letter));
    if (!next) break;
    seen.add(next.letter);
    const own = named(next.block);
    if (!own) return every;
    own.forEach((l) => need.add(l));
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

/** Parts left out whose answers the taken ones speak of, by letter. */
export function partsAsked(question: Question, keys: readonly string[]): Array<{ by: string; needs: string }> {
  const parts = partsOf(question);
  const taken = new Set(parts.filter((p) => keys.includes(p.key)).map((p) => p.letter));
  return parts.flatMap(({ letter }, i) => {
    if (!taken.has(letter)) return [];
    const named = [...texts((question as StructuredQuestion).parts[i])].flatMap((text) => (text.match(PART_NAMED) ?? []).flatMap((m) => [...m.matchAll(/[(（]([a-p])[)）]/g)].map((x) => x[1])));
    return [...new Set(named)].filter((l) => !taken.has(l) && parts.some((p) => p.letter === l)).map((needs) => ({ by: letter, needs }));
  });
}

// ---- taking them ----

/** The opening line names the Sources that are there: "Study Sources A to D" over Source C alone reads "Study Source C". */
function openingFor(block: ContentBlock, kept: readonly string[]): ContentBlock {
  const list = (and: string, comma: string) => (kept.length === 1 ? kept[0] : `${kept.slice(0, -1).join(comma)}${and}${kept[kept.length - 1]}`);
  return mapTexts(block, (runs) =>
    replaced(runs, NAMED, (m) => (lettersOf(m).every((l) => kept.includes(l)) ? m : m.startsWith('資料') ? `資料${list('及', '、')}` : `Source${kept.length > 1 ? 's' : ''} ${list(' and ', ', ')}`)),
  );
}

/**
 * The parts named and what they need, in printed order; the question itself when that is all of
 * its parts or none. `rootId` is one of its own (the whole DRQ's and the parts'), so a list of
 * questions shows it beside the whole and never as another version of it.
 */
export function takeDrqParts(question: Question, keys: readonly string[] | undefined): Question {
  const all = partsOf(question);
  const taken = all.filter((part) => keys?.includes(part.key));
  if (taken.length === 0 || taken.length === all.length) return question;
  const drq = question as StructuredQuestion;
  const sources = new Set(sourcesForParts(question, taken.map((p) => p.key)));
  const letters = sourcesOf(drq);
  const cut = letters.some((s) => !sources.has(s.letter));
  const to = new Map(taken.map((p, i) => [p.letter, letterAt(i)]));
  const moved = (runs: RichText) => replaced(runs, PART_NAMED, (m) => m.replace(/([(（])([a-p])(?=[)）])/g, (whole, open: string, l: string) => (to.has(l) ? open + to.get(l) : whole)));
  const parts: QuestionPart[] = [];
  // A lead-in printed above a part speaks for the parts under it too, so it moves to the first one taken. The essay's note is the essay's alone.
  let lead: QuestionPart['blocksBefore'];
  drq.parts.forEach((part, i) => {
    const isTaken = to.has(all[i].letter);
    if (part.blocksBefore?.length) lead = hasEssayNote(part) && !isTaken ? undefined : part.blocksBefore;
    if (!isTaken) return;
    parts.push(mapTexts(lead && !part.blocksBefore?.length ? { ...part, blocksBefore: lead } : part, moved));
    lead = undefined;
  });
  const { marks: _total, ...rest } = drq;
  void _total;
  const root = rootIdOf(question);
  const own = taken.map((p) => (p.key.startsWith(`${root}/`) ? p.key.slice(root.length + 1) : p.key)).sort();
  return {
    ...rest,
    lineage: { ...drq.lineage, rootId: `${root}/${own.join('+')}` },
    blocks: drq.blocks.flatMap((block) => {
      if (block.kind !== 'source') return [cut ? openingFor(block, letters.filter((s) => sources.has(s.letter)).map((s) => s.letter)) : block];
      return letters.some((s) => s.block === block && sources.has(s.letter)) ? [block] : [];
    }),
    parts,
  } satisfies StructuredQuestion;
}
