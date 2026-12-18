import { isWrapper, layoutAsked, layoutOnly, lettersAsked, MAX_PARTS, NO_SUBS, ONLY_PARTS } from './layout';
import type { BiDraft, LqDraft, PartDraft, SubPartDraft } from './types';

/**
 * Changing the layout of a long-question draft (k-0970, user u-uepu: "the AI [should] have the
 * ability to help me to change the layout of the whole question"). A follow-up names parts by
 * their printed labels, (b), part c, (b)(ii), and says what to do with them:
 *
 * - remove, swap, move / put first / last, reorder ("order (c), (a), (b)"), merge, nest
 *   ((a), (b) → one part with (i), (ii)) and open out ((i), (ii) → (a), (b)): made here
 *   (`editLayout`), exactly, the words, marks and schemes moved as they are. Asked alone, that
 *   is the whole change (no AI request); asked with more ("swap (a) and (b) and make (b)
 *   harder"), the writer gets the layout the question must end with (`layoutTarget`).
 * - split, add a part, new marks for one part: the writer's to make (new words, a new scheme);
 *   it is told the size it ends with (`./change.ts:changeSize`).
 *
 * Whatever made it, the reply shows the layout before and after (`outline`).
 */

const LETTERS = 'abcdefghijklmnop';
const ROMANS = ['i', 'ii', 'iii', 'iv', 'v', 'vi'];

/** A part, or one of its sub-parts (0-based). */
export interface LayoutRef {
  part: number;
  sub?: number;
}

/** One step of the layout, as the words ask it. */
export type LayoutEdit =
  | { kind: 'remove'; refs: LayoutRef[] }
  | { kind: 'swap'; a: LayoutRef; b: LayoutRef }
  | { kind: 'move'; ref: LayoutRef; to: 'first' | 'last' | { before: LayoutRef } | { after: LayoutRef } }
  | { kind: 'order'; parts: number[] }
  | { kind: 'merge'; refs: LayoutRef[] }
  | { kind: 'nest'; parts: number[] }
  | { kind: 'lift'; parts: number[] }
  | { kind: 'marks'; ref: LayoutRef; marks: number };

// ---- the labels in the words ----

const ROMAN_RE = String.raw`(?:i{1,3}|iv|vi?)`;
const OPEN = '[(（]';
const CLOSE = '[)）]';
/** "(b)(ii)", "(b)", "part b", "part (b)", "(ii)": one label each, in the words' order. */
const REF_RE = new RegExp(
  String.raw`${OPEN}\s*([a-h])\s*${CLOSE}(?:\s*${OPEN}\s*(${ROMAN_RE})\s*${CLOSE})?|\bpart\s+${OPEN}?\s*([a-h])\b\s*${CLOSE}?(?:\s*${OPEN}\s*(${ROMAN_RE})\s*${CLOSE})?|${OPEN}\s*(${ROMAN_RE})\s*${CLOSE}`,
  'gi',
);

interface Found {
  at: number;
  end: number;
  letter?: number;
  roman?: number;
}

function labelsIn(text: string): Found[] {
  const out: Found[] = [];
  for (const m of text.matchAll(REF_RE)) {
    const letter = (m[1] ?? m[3])?.toLowerCase();
    const roman = (m[2] ?? m[4] ?? m[5])?.toLowerCase();
    out.push({
      at: m.index ?? 0,
      end: (m.index ?? 0) + m[0].length,
      ...(letter ? { letter: LETTERS.indexOf(letter) } : {}),
      ...(roman ? { roman: ROMANS.indexOf(roman) } : {}),
    });
  }
  return out;
}

/** A label as a place in the draft; undefined when the draft has no such part (or "(ii)" could be in more than one). */
function resolve(found: Found, draft: LqDraft): LayoutRef | undefined {
  if (found.letter !== undefined) {
    const part = draft.parts[found.letter];
    if (!part) return undefined;
    if (found.roman === undefined) return { part: found.letter };
    return found.roman < part.subParts.length ? { part: found.letter, sub: found.roman } : undefined;
  }
  if (found.roman === undefined) return undefined;
  const holders = draft.parts.flatMap((p, i) => (p.subParts.length > found.roman! ? [i] : []));
  return holders.length === 1 ? { part: holders[0], sub: found.roman } : undefined;
}

const same = (a: LayoutRef, b: LayoutRef) => a.part === b.part && a.sub === b.sub;

// ---- reading the words ----

const SPLIT = /\b(split|divide|break)\b|分拆|拆開|拆成|分成/i;
const ADD = /\b(add|insert|append)\b|\b(another|one more|an extra|a new|extra)\s+(sub-?)?(part|question)\b|加(一|多)?(個|條)?(分題|小題|部分)|增加/i;
const REMOVE = /\b(remove|delete|drop|cut|take\s+out|get\s+rid\s+of|leave\s+out)\b|刪除|刪去|刪走|去掉|唔要|不要|拿走|移除/i;
const SWAP = /\b(swap|switch|exchange|interchange)\b|對調|調換|互換/i;
const MOVE = /\b(move|put|place)\b|搬|移到|放(在|喺)/i;
const ORDER = /\b(re-?order|order|re-?arrange|sequence)\b|次序|順序|排列/i;
const MERGE = /\b(merge|combine|join)\b|合併|合埋|併成/i;
const FIRST = /\b(first|to the (start|beginning|top)|at the (start|beginning|top))\b|最前|第一/i;
const LAST = /\b(last|to the (end|bottom)|at the (end|bottom))\b|最後|最尾/i;
const BEFORE = /\b(before|above|ahead of|in front of)\b|之前|前面/i;
const AFTER = /\b(after|below|behind)\b|之後|後面/i;
/** "(b) 4 marks", "give (b) 4 marks", "(b) to 3 marks", "(b) 4分": one part's marks, not the total. */
const PART_MARKS = new RegExp(String.raw`(?:${OPEN}\s*[a-h]\s*${CLOSE}(?:\s*${OPEN}\s*${ROMAN_RE}\s*${CLOSE})?|\bpart\s+[a-h]\b)\s*(?:(?:to|into|is|be|worth|carry|carries|=|:|改為|改成|變成|做)\s*)?(\d{1,2})\s*(?:-\s*)?(?:marks?\b|分)`, 'i');

/** The words with any one part's marks taken out ("(b) 4 marks"), so a total is read only where the words state one. */
export const withoutPartMarks = (text: string): string => text.replace(new RegExp(PART_MARKS.source, 'gi'), ' ');

/** One part's new marks the words ask for, or undefined. */
export function partMarksAsked(text: string, draft: LqDraft): { ref: LayoutRef; marks: number } | undefined {
  const m = text.match(PART_MARKS);
  if (!m) return undefined;
  const found = labelsIn(m[0])[0];
  const ref = found ? resolve(found, draft) : undefined;
  const marks = Number(m[1]);
  return ref && marks > 0 ? { ref, marks } : undefined;
}

/** What the words ask the writer to make that this cannot: new words (split, add a part) or a new scheme (one part's marks). */
export function writerLayout(text: string, draft: LqDraft): { split?: number; add?: number; marks?: { ref: LayoutRef; marks: number } } {
  const out: { split?: number; add?: number; marks?: { ref: LayoutRef; marks: number } } = {};
  if (SPLIT.test(text)) {
    // "split (b) into (i) and (ii)" keeps the count of parts; "into two parts" / "(b) and (c)" adds them.
    const into = text.match(/\binto\s+(two|three|2|3)\s+(?:sub-?)?parts?\b/i);
    const n = into ? ({ two: 2, three: 3 } as Record<string, number>)[into[1].toLowerCase()] ?? Number(into[1]) : 2;
    if (layoutAsked(text) !== 'subParts') out.split = n - 1;
  }
  if (ADD.test(text) && !SPLIT.test(text)) out.add = 1;
  const marks = partMarksAsked(text, draft);
  if (marks) out.marks = marks;
  return out;
}

/** Where one request ends and another begins: "…, then …", "… and make (b) harder", "；". */
const CLAUSE_END = /[.;；。]|,\s*(?:then|and)\b|\b(?:and\s+)?then\b|\band\s+(?=(?:make|change|rewrite|reword|give|turn|use|write|set|keep|also|add|let)\b)|(?:然後|再|並且|同埋)(?=[^(（]*?(?:改|寫|令|加))/i;

/** The words from the verb to the end of its clause. */
function clauseOf(text: string, verb: RegExp): string {
  const at = text.search(verb);
  const rest = text.slice(Math.max(0, at));
  const end = rest.slice(1).search(CLAUSE_END);
  return end === -1 ? rest : rest.slice(0, end + 1);
}

/**
 * The layout step the words ask for, read against the draft; undefined when they ask for none
 * this can make (split, add, a part's marks, or labels the draft does not have).
 */
export function readLayoutEdit(text: string, draft: LqDraft): LayoutEdit | undefined {
  if (SPLIT.test(text) || ADD.test(text)) return undefined;
  const found = labelsIn(text);
  const letters = found.filter((f) => f.roman === undefined && f.letter !== undefined);
  const lift = (): LayoutEdit | undefined => {
    // Open out: the wrappers named, else every part holding sub-parts.
    const named = letters.map((f) => f.letter!).filter((i) => draft.parts[i]?.subParts.length);
    const parts = named.length ? named : draft.parts.flatMap((p, i) => (p.subParts.length ? [i] : []));
    return parts.length ? { kind: 'lift', parts } : undefined;
  };
  // "no (i)(ii)", "only (a) and (b)": open out, whatever verb says it.
  if (NO_SUBS.test(text) || ONLY_PARTS.test(text)) return lift();
  const marks = partMarksAsked(text, draft);
  if (marks) return { kind: 'marks', ...marks };
  // A verb's labels are those of its own clause: "remove (c) and make (b) harder" removes (c) only.
  const refsOf = (verb: RegExp): LayoutRef[] | undefined => {
    const refs = labelsIn(clauseOf(text, verb)).map((f) => resolve(f, draft));
    return refs.length > 0 && refs.every(Boolean) ? (refs as LayoutRef[]) : undefined;
  };
  const removed = REMOVE.test(text) ? refsOf(REMOVE) : undefined;
  if (removed) return { kind: 'remove', refs: removed };
  const swapped = SWAP.test(text) ? refsOf(SWAP) : undefined;
  if (swapped) return swapped.length === 2 && !same(swapped[0], swapped[1]) ? { kind: 'swap', a: swapped[0], b: swapped[1] } : undefined;
  const known = ORDER.test(text) ? refsOf(ORDER) : undefined;
  if (known && known.length === draft.parts.length && known.every((r) => r.sub === undefined)) {
    const parts = known.map((r) => r.part);
    return new Set(parts).size === parts.length ? { kind: 'order', parts } : undefined;
  }
  // (i), (ii) as the target ("make (b) and (c) into (i) and (ii)"), not as labels of sub-parts there now.
  if (layoutAsked(text) === 'subParts' && !found.some((f) => f.letter !== undefined && f.roman !== undefined)) {
    const named = [...new Set(letters.map((f) => f.letter!))].filter((i) => draft.parts[i]);
    const parts = named.length >= 2 ? named : named.length === 0 ? draft.parts.map((_, i) => i) : [];
    return parts.length >= 2 ? { kind: 'nest', parts } : undefined;
  }
  const merged = MERGE.test(text) ? refsOf(MERGE) : undefined;
  if (merged) return merged.length >= 2 ? { kind: 'merge', refs: merged } : undefined;
  const moved = MOVE.test(text) ? refsOf(MOVE) : FIRST.test(text) || LAST.test(text) ? refsOf(/^/) : undefined;
  if (moved) {
    const [ref, other] = moved;
    if (other && BEFORE.test(text)) return { kind: 'move', ref, to: { before: other } };
    if (other && AFTER.test(text)) return { kind: 'move', ref, to: { after: other } };
    if (moved.length === 1 && FIRST.test(text)) return { kind: 'move', ref, to: 'first' };
    if (moved.length === 1 && LAST.test(text)) return { kind: 'move', ref, to: 'last' };
    return undefined;
  }
  if (layoutAsked(text) === 'parts') return lift();
  return undefined;
}

// ---- making it ----

const joinText = (a: BiDraft, b: BiDraft): BiDraft => ({
  en: [a.en.trim(), b.en.trim()].filter(Boolean).join(' '),
  zh: [a.zh.trim(), b.zh.trim()].filter(Boolean).join(''),
});
const leafOf = (s: SubPartDraft): PartDraft => ({ text: s.text, marks: s.marks, scheme: s.scheme, subParts: [] });
const subOf = (p: PartDraft): SubPartDraft => ({ text: p.text, marks: p.marks, scheme: p.scheme });

/** A part left with one sub-part is that sub-part, its lead-in before its words; none left, the part goes. */
function settle(part: PartDraft): PartDraft[] {
  if (!part.subParts.length) return [part];
  if (part.subParts.length > 1) return [part];
  const [only] = part.subParts;
  return [{ ...leafOf(only), text: joinText(part.text, only.text) }];
}

/** Moves items of a list: what `order` lists, by their old places. */
const reorder = <T,>(list: readonly T[], order: readonly number[]): T[] => order.map((i) => list[i]);

/** Within one part's sub-parts, or among the parts: a step on the list `refs` all point into. */
function siblings(refs: readonly LayoutRef[]): 'parts' | number | undefined {
  if (refs.every((r) => r.sub === undefined)) return 'parts';
  const part = refs[0].part;
  return refs.every((r) => r.sub !== undefined && r.part === part) ? part : undefined;
}

/** Applies a step to one list (the parts, or one part's sub-parts). */
function onList<T extends { text: BiDraft; marks: number; scheme: PartDraft['scheme'] }>(list: readonly T[], edit: LayoutEdit, idx: (r: LayoutRef) => number): T[] | undefined {
  switch (edit.kind) {
    case 'remove': {
      const gone = new Set(edit.refs.map(idx));
      return list.filter((_, i) => !gone.has(i));
    }
    case 'swap': {
      const order = list.map((_, i) => i);
      const [a, b] = [idx(edit.a), idx(edit.b)];
      [order[a], order[b]] = [order[b], order[a]];
      return reorder(list, order);
    }
    case 'move': {
      const from = idx(edit.ref);
      const rest = list.map((_, i) => i).filter((i) => i !== from);
      const at = edit.to === 'first' ? 0 : edit.to === 'last' ? rest.length : 'before' in edit.to ? rest.indexOf(idx(edit.to.before)) : rest.indexOf(idx(edit.to.after)) + 1;
      if (at < 0) return undefined;
      rest.splice(at, 0, from);
      return reorder(list, rest);
    }
    case 'merge': {
      const picked = [...new Set(edit.refs.map(idx))].sort((x, y) => x - y);
      const items = picked.map((i) => list[i]);
      const merged = { ...items[0], text: items.map((t) => t.text).reduce(joinText), marks: items.reduce((n, t) => n + t.marks, 0), scheme: { groups: items.flatMap((t) => t.scheme.groups) } };
      return list.flatMap((item, i) => (i === picked[0] ? [merged] : picked.includes(i) ? [] : [item]));
    }
    default:
      return undefined;
  }
}

/**
 * The draft with the step made; undefined when it cannot be made exactly (merging parts that
 * hold sub-parts, a step across two lists, a result with no parts, more than five parts or
 * more than four sub-parts, or one that changes nothing).
 */
export function applyLayoutEdit(draft: LqDraft, edit: LayoutEdit): LqDraft | undefined {
  let parts: PartDraft[] | undefined;
  switch (edit.kind) {
    case 'lift': {
      // Open out: a wrapper with words of its own is the writer's (its lead-in needs rewording into each part).
      if (edit.parts.some((i) => !isWrapper(draft.parts[i]))) return undefined;
      parts = draft.parts.flatMap((p, i) => (edit.parts.includes(i) ? p.subParts.map(leafOf) : [p]));
      break;
    }
    case 'nest': {
      const picked = [...edit.parts].sort((a, b) => a - b);
      if (picked.some((i) => draft.parts[i].subParts.length) || picked.length > 4) return undefined;
      const group: PartDraft = { text: { en: '', zh: '' }, marks: 0, scheme: { groups: [] }, subParts: picked.map((i) => subOf(draft.parts[i])) };
      parts = draft.parts.flatMap((p, i) => (i === picked[0] ? [group] : picked.includes(i) ? [] : [p]));
      break;
    }
    case 'order':
      parts = reorder(draft.parts, edit.parts);
      break;
    case 'marks':
      return undefined;
    default: {
      const refs = edit.kind === 'swap' ? [edit.a, edit.b] : edit.kind === 'move' ? [edit.ref, ...(typeof edit.to === 'object' ? ['before' in edit.to ? edit.to.before : edit.to.after] : [])] : edit.refs;
      const list = siblings(refs);
      if (list === undefined) return undefined;
      if (list === 'parts') {
        if (edit.kind === 'merge' && refs.some((r) => draft.parts[r.part].subParts.length)) return undefined;
        parts = onList(draft.parts, edit, (r) => r.part);
      } else {
        const owner = draft.parts[list];
        const subs = onList(owner.subParts, edit, (r) => r.sub!);
        parts = subs && draft.parts.flatMap((p, i) => (i === list ? settle({ ...owner, subParts: subs }) : [p]));
      }
    }
  }
  if (!parts || !parts.length || parts.length > MAX_PARTS || parts.some((p) => p.subParts.length > 4)) return undefined;
  const next = { ...draft, parts };
  return JSON.stringify(next) === JSON.stringify(draft) ? undefined : next;
}

/**
 * A follow-up that asks for the layout and nothing else, made here: no AI. Undefined when the
 * words ask for more, or for a step this cannot make exactly (the writer is asked instead).
 */
export function layoutLocally(draft: LqDraft, text: string): LqDraft | undefined {
  if (!layoutOnly(text)) return undefined;
  const edit = readLayoutEdit(text, draft);
  const made = edit && applyLayoutEdit(draft, edit);
  if (!made) return undefined;
  // "only (a), (b) and (c)" when opening out makes two: not what was asked.
  const count = edit!.kind === 'lift' ? lettersAsked(text) : undefined;
  if (count !== undefined && count !== made.parts.length) return undefined;
  return made;
}

// ---- before and after ----

/**
 * One printed place, its first words and its marks: "(a)", "(b)(ii)"; '' = the whole task
 * under the stem (one part, no letter). The words say what moved when the marks alone would not.
 */
export interface OutlineItem {
  label: string;
  marks: number;
  /** The leaf's first words, in its first written side (never stored long: a few words). */
  words?: string;
}

/** A leaf's first words: six English words, or twelve characters of 中文. */
function firstWords(text: BiDraft): string {
  const en = text.en.trim();
  if (en) {
    const words = en.split(/\s+/);
    return words.length > 6 ? `${words.slice(0, 6).join(' ')}…` : en;
  }
  const zh = text.zh.trim();
  return zh.length > 12 ? `${zh.slice(0, 12)}…` : zh;
}

/** The draft's layout as the paper prints it, leaf by leaf. */
export function outline(draft: LqDraft): OutlineItem[] {
  const item = (label: string, leaf: { text: BiDraft; marks: number }): OutlineItem => ({ label, marks: leaf.marks, ...(firstWords(leaf.text) ? { words: firstWords(leaf.text) } : {}) });
  if (draft.parts.length === 1 && !draft.parts[0].subParts.length) return [item('', draft.parts[0])];
  return draft.parts.flatMap((p, i) => {
    const letter = `(${LETTERS[i] ?? i + 1})`;
    return p.subParts.length ? p.subParts.map((s, j) => item(`${letter}(${ROMANS[j] ?? j + 1})`, s)) : [item(letter, p)];
  });
}

/** The same layout: labels and marks, and (when both say them) the same words in each place. */
export const sameOutline = (a: readonly OutlineItem[], b: readonly OutlineItem[]) =>
  a.length === b.length && a.every((x, i) => x.label === b[i].label && x.marks === b[i].marks && (x.words === undefined || b[i].words === undefined || x.words === b[i].words));

/**
 * The layout a change must end with, when the words ask for a step this can read (alone or with
 * more): the writer is told it (`layoutTarget`) and its reply is checked against it. A part's new
 * marks are part of it. Undefined when the words ask for no such step.
 */
export function layoutTarget(text: string, draft: LqDraft): OutlineItem[] | undefined {
  const edit = readLayoutEdit(text, draft);
  if (edit?.kind === 'marks') {
    // A part holding sub-parts takes its marks from them: which sub-part changes is the writer's to say.
    if (edit.ref.sub === undefined && draft.parts[edit.ref.part].subParts.length) return undefined;
    const target = labelOf(edit.ref, draft);
    return outline(draft).map(({ label, marks }) => ({ label, marks: label === target ? edit.marks : marks }));
  }
  const made = edit && applyLayoutEdit(draft, edit);
  // Places and marks only: the writer may reword what it is asked to.
  return made ? outline(made).map(({ label, marks }) => ({ label, marks })) : undefined;
}

const labelOf = (ref: LayoutRef, draft: LqDraft): string => {
  const letter = `(${LETTERS[ref.part]})`;
  if (ref.sub !== undefined) return `${letter}(${ROMANS[ref.sub]})`;
  return draft.parts.length === 1 && !draft.parts[0].subParts.length ? '' : letter;
};

/** The number of parts an outline prints (the whole task under the stem is one). */
export const outlineParts = (items: readonly OutlineItem[]): number => new Set(items.map((i) => i.label.slice(0, 3))).size;

/** An outline as the writer reads it: "(a) 2 marks", "(b)(ii) 1 mark". */
export const outlineWords = (items: readonly OutlineItem[]): string[] => items.map((i) => `${i.label || 'the whole task'} ${i.marks} mark${i.marks === 1 ? '' : 's'}`);
