import type { RichText } from '@/model/types';

/**
 * Option-letter mentions in a question's own words (k-0802): which letters in an
 * explanation, a rationale or a stem name an *option* ("(A)", "option A", "A is correct",
 * "選項A", "答案是A"), and which might be something else ("point A", "area B", "D'",
 * "Q = A − bP"). Balance answer key remaps only the first kind and never guesses the second:
 * a letter it cannot place is reported, untouched, so the teacher can look.
 *
 * Pure text in, offsets out. A mention is one character, so remapping keeps every offset and
 * every run boundary of the rich text where it was.
 */

export type MentionKind = 'option' | 'unsure';

export interface LetterMention {
  /** Offset of the letter in the plain text. */
  at: number;
  /** The option it names: 0 = A. */
  index: number;
  kind: MentionKind;
  /** A few words around it, for a review line ("point A"). */
  snippet: string;
}

const HALF_A = 'A'.charCodeAt(0);
const FULL_A = 'Ａ'.charCodeAt(0);

function letterIndex(ch: string): number {
  const code = ch.charCodeAt(0);
  if (code >= HALF_A && code < HALF_A + 26) return code - HALF_A;
  if (code >= FULL_A && code < FULL_A + 26) return code - FULL_A;
  return -1;
}

const isFullWidth = (ch: string) => ch.charCodeAt(0) >= FULL_A;
const letterLike = (ch: string, wide: boolean, index: number) =>
  String.fromCharCode((wide ? FULL_A : HALF_A) + index);

/** A Latin letter, digit, underscore or prime glued to a letter makes it part of a name (AC, D1, P_A, D'). */
const WORDY = /[A-Za-z0-9_Ａ-Ｚａ-ｚ０-９]/;

/** Between two letters of one list: "A and B", "A, B or D", "A、B及C", "A/B". */
const SEPARATOR = /^\s*(?:,\s*and|,\s*or|,|、|，|\/|&|and|or|nor|及|和|或|與|同)\s*/i;

/** Words that make what follows an option: "option A", "the answer is C", "選項A", "答案是 C". */
const OPTION_BEFORE = [
  /\b(?:options?|choices?|alternatives?|answers?|keys?)\s*[:：]?\s*$/i,
  /\b(?:answer|key)\s+(?:is|was|should\s+be|must\s+be|would\s+be|will\s+be)\s*[:：]?\s*$/i,
  /\b(?:choose|chose|choosing|select|pick)\s*$/i,
  /(?:選項|答案|答案是|答案為|答案應為|答案應是|正確答案是|正確答案為|應選|故選|選擇|選取|選)\s*[:：]?\s*$/,
];

/** Words after a letter (or list) that make it an option: "A is correct", "B 和 C 均不正確". */
const OPTION_AFTER = [
  /^\s*(?:is|are|was|were|would\s+be|should\s+be|must\s+be|could\s+be|can(?:not)?\s+be|is\s+not|are\s+not|isn't|aren't)\s+(?:also\s+|therefore\s+|thus\s+|hence\s+|not\s+)?(?:the\s+)?(?:correct|incorrect|wrong|right|true|false|answer|key|best|invalid|valid|irrelevant|not\s+correct)\b/i,
  /^\s*(?:均|都|皆|亦|也|則|是|為)?\s*(?:項|選項|正確|錯誤|不正確|錯|對|答案|不對|不是答案)/,
];

/**
 * Words that make a letter a name on a figure or in a story: point A, area B, curve D,
 * Country A, Firm B, A點, A國. Always unsure, even inside brackets: "point (A)".
 */
const LABEL_BEFORE = [
  /\b(?:points?|areas?|regions?|curves?|lines?|figures?|fig\.|diagrams?|graphs?|tables?|stages?|positions?|segments?|triangles?|rectangles?|shaded|countr(?:y|ies)|firms?|goods?|persons?|people|individuals?|consumers?|producers?|workers?|compan(?:y|ies)|sectors?|economy|economies|projects?|plans?|products?|markets?|types?|zones?|levels?|bundles?|combinations?|shops?|cities|city|town|banks?|households?|students?|schools?|industr(?:y|ies)|factor|input|from|to|at|between|of)\s*$/i,
  /(?:點|區域|區|面積|曲線|線|圖|表|國家|國|公司|廠商|廠|商品|物品|產品|市場|階段|人士|人|銀行|地區|城市|行業|學生|位置)\s*$/,
];
const LABEL_AFTER = /^\s*(?:點|區域|區|面積|曲線|線|圖|國|公司|廠|商品|物品|產品|市場|階段|地區|城市|行業)/;

/** A line or sentence start, before "A." / "B:" / "C)" in a list of options. */
const LINE_START = /(?:^|\n)\s*$/;
const AFTER_SENTENCE = /[.!?;。！？；]\s*$/;
const LIST_MARK = /^\s*[.:：)）、\-–—]/;
const LIST_MARK_MIDLINE = /^\s*[:：)）]/;

interface Group {
  /** Offsets of the letters, in order. */
  at: number[];
  start: number;
  end: number;
}

/** Every run of option letters, "A", "A and B", "A, C 及 D", within the first `size` letters. */
function groupsIn(text: string, size: number): Group[] {
  const isCandidate = (i: number) => {
    const index = letterIndex(text[i] ?? '');
    if (index < 0 || index >= size) return false;
    const upper = isFullWidth(text[i]) ? true : text[i] === text[i].toUpperCase();
    if (!upper) return false;
    const before = text[i - 1];
    const after = text[i + 1];
    // D' and D′ are still mentions of D (curve names, so unsure: `classify`); D1 and AC are not.
    return !(before !== undefined && WORDY.test(before)) && !(after !== undefined && WORDY.test(after));
  };
  const groups: Group[] = [];
  for (let i = 0; i < text.length; i++) {
    if (!isCandidate(i)) continue;
    const at = [i];
    let end = i + 1;
    for (;;) {
      const rest = text.slice(end);
      const sep = SEPARATOR.exec(rest);
      if (!sep) break;
      const next = end + sep[0].length;
      if (next >= text.length || !isCandidate(next)) break;
      at.push(next);
      end = next + 1;
    }
    groups.push({ at, start: i, end });
    i = end - 1;
  }
  return groups;
}

const CJK = /[\u3400-\u9fff\uf900-\ufaff]/;

/**
 * The letter with the word it leans on, as the review line names it: "point B", "Country A",
 * "A點", "曲線C", "D'", "Q = A". Read from the text before any change.
 */
function snippetAt(text: string, at: number, end = at + 1): string {
  const before = text.slice(Math.max(0, at - 24), at);
  const after = text.slice(end, end + 4);
  const letters = text.slice(at, end);
  const noun = LABEL_AFTER.exec(text.slice(end));
  if (noun) return `${letters}${noun[0].trim()}`;
  let head = '';
  if (CJK.test(before.slice(-1))) head = /[\u3400-\u9fff\uf900-\ufaff]{1,2}$/.exec(before)?.[0] ?? '';
  else head = /(?:(?:\S+\s*)?[=+\-−×/]\s*|[^\s(（]+\s*[(（]?|[(（])$/.exec(before.replace(/\s+$/, ' '))?.[0] ?? '';
  if (/^[(（]$/.test(head)) head = /(?:\S+\s*)?[(（]$/.exec(before)?.[0] ?? head;
  let tail = '';
  if (/^['’′)）]/.test(after)) tail = after[0];
  else if (!head) tail = /^\s*\S+/.exec(text.slice(end, end + 15))?.[0] ?? '';
  return `${head}${letters}${tail}`.replace(/\s+/g, ' ').trim();
}

function classify(text: string, group: Group): MentionKind | 'none' {
  const before = text.slice(0, group.start);
  const after = text.slice(group.end);
  const single = group.at.length === 1;
  const quotedAfter = text[group.end] === "'" || text[group.end] === '’' || text[group.end] === '′';
  if (quotedAfter) return 'unsure';
  if (OPTION_BEFORE.some((pattern) => pattern.test(before))) return 'option';
  if (LABEL_BEFORE.some((pattern) => pattern.test(before.replace(/[(（]\s*$/, '')))) return 'unsure';
  if (LABEL_AFTER.test(after)) return 'unsure';
  if (single && /[(（]\s*$/.test(before) && /^\s*[)）]/.test(after)) return 'option';
  if (OPTION_AFTER.some((pattern) => pattern.test(after))) return 'option';
  if (single && LINE_START.test(before) && LIST_MARK.test(after)) return 'option';
  if (single && AFTER_SENTENCE.test(before) && LIST_MARK_MIDLINE.test(after)) return 'option';
  // The English article: "A rise in price…", "… so a firm…" never reaches here in lower case.
  const letter = text[group.start];
  if (single && letter === 'A' && /^ +[a-z]/.test(after)) return 'none';
  return 'unsure';
}

/** Every mention of the first `size` option letters in `text`, each named option or unsure. */
export function letterMentions(text: string, size: number): LetterMention[] {
  const mentions: LetterMention[] = [];
  for (const group of groupsIn(text, size)) {
    const kind = classify(text, group);
    if (kind === 'none') continue;
    // A list reads as one phrase: "points A, B and C", not "A, B".
    const snippet = snippetAt(text, group.start, group.end);
    for (const at of group.at) {
      mentions.push({ at, index: letterIndex(text[at]), kind, snippet });
    }
  }
  return mentions;
}

export interface Remapped {
  text: RichText;
  /** How many option letters were changed. */
  changed: number;
  /** Letters that might be something else and whose option moved: left as they were. */
  unsure: string[];
}

/**
 * `rich` with every option-letter mention moved by `moveTo` (`moveTo[old] = new`), in place
 * in its runs. A mention of a letter that did not move is left alone and never reported,
 * whatever it is; an unsure mention of a letter that did move is left alone and reported.
 * The same array when nothing changes.
 */
export function remapLetters(rich: RichText, moveTo: readonly number[]): Remapped {
  const text = rich.map((run) => run.text).join('');
  const mentions = letterMentions(text, moveTo.length);
  const edits = new Map<number, string>();
  const unsure: string[] = [];
  for (const mention of mentions) {
    const target = moveTo[mention.index];
    if (target === undefined || target === mention.index) continue;
    if (mention.kind === 'unsure') {
      if (!unsure.includes(mention.snippet)) unsure.push(mention.snippet);
      continue;
    }
    edits.set(mention.at, letterLike(text[mention.at], isFullWidth(text[mention.at]), target));
  }
  if (edits.size === 0) return { text: rich, changed: 0, unsure };
  let offset = 0;
  const next = rich.map((run) => {
    const start = offset;
    offset += run.text.length;
    let changed = false;
    // Runs hold UTF-16 offsets; option letters are single code units, so index by code unit.
    const units = run.text.split('');
    units.forEach((_, i) => {
      const edit = edits.get(start + i);
      if (edit !== undefined) {
        units[i] = edit;
        changed = true;
      }
    });
    return changed ? { ...run, text: units.join('') } : run;
  });
  return { text: next, changed: edits.size, unsure };
}

/** Whether `text` names an option by its letter (a stem or option that must not move under it). */
export function namesOptions(text: string, size: number): boolean {
  return letterMentions(text, size).some((mention) => mention.kind === 'option');
}
