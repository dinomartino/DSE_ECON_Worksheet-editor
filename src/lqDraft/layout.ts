import { isSchemeEmpty } from '@/model/markScheme';
import type { QuestionPart } from '@/model/types';
import { blocksText } from './exampleText';
import type { BiDraft, LqDraft, LqExample, PartDraft, SchemeDraft } from './types';

/**
 * The layout of a drafted long question (k-0970, user u-yz6u / u-5btv): parts (a), (b), … or a
 * part holding sub-parts (i), (ii), …. The teacher asked for "only (a) and (b)" and got an empty
 * "(a)" wrapping (i) and (ii): the picked reference (HKDSE 2025 Q2(b), cut out of its question)
 * is one part with no words of its own over two sub-parts, so it was counted as one part, the
 * writer was told "exactly 1 part", and two tasks had nowhere to go but under an empty (a).
 *
 * The rules here: a part with no words of its own that only holds sub-parts is never written
 * unless the teacher asks for (i)/(ii) by those labels; teachers call parts "sub-parts" or
 * "questions" ("the first sub-part … the second …" = (a) and (b)); and a follow-up that asks for
 * the other layout restructures the draft, the marks moving with their words.
 */

/** The most parts one long question may have. */
export const MAX_PARTS = 5;

/** The layout the teacher's words ask for: parts (a), (b) only, or sub-parts (i), (ii). */
export type LqLayout = 'parts' | 'subParts';

const ROMAN_LABEL = String.raw`[(（]\s*(?:i{1,3}|iv)\s*[)）]`;
/** "(i) and (ii)", "(i)(ii)", "(i)/(ii)", "i and ii", "roman numerals", "(i)": sub-parts by their labels. */
const ROMAN = new RegExp(String.raw`${ROMAN_LABEL}|\bi\s*(?:and|&|/|,)\s*ii\b|\broman\b`, 'i');
/** The same, said not to be wanted: "no (i)(ii)", "instead of (i) and (ii)", "不要 (i)(ii)". */
const NO_ROMAN = new RegExp(
  String.raw`(?:\bno\b|\bnot\b|\bwithout\b|\binstead\s+of\b|\brather\s+than\b|\bremove\b|\bdrop\b|\bget\s+rid\s+of\b|\bdon'?t\s+(?:want|need|use)\b|不要|唔要|不用|唔使|沒有|冇|去掉|刪除|刪去|取消)\s*(?:the\s+|any\s+)?(?:sub-?parts?\s*|sub-?questions?\s*|小題\s*)?(?:${ROMAN_LABEL}|\bi\s*(?:and|&|/|,)\s*ii\b)`,
  'i',
);
/** Parts by their letters: "(a) and (b)", "(a)(b)", "a and b" after only/just/be/into/to/as. */
const LETTERS = /[(（]\s*a\s*[)）]\s*(?:and|&|\/|,|、|和|同|及)?\s*[(（]\s*b\s*[)）]|\b(?:only|just|be|into|to|as|parts?)\s+a\s*(?:and|&|\/|,)\s*b\b/i;
/** "only (a) and (b)", "(a) and (b) only": the plain parts outright, whatever else the words describe. */
const ONLY_LETTERS = /\b(?:only|just)\s+[(（]?\s*a\s*[)）]?\s*(?:and|&|\/|,)\s*[(（]?\s*b\b|[(（]?\s*a\s*[)）]?\s*(?:and|&|\/|,)\s*[(（]?\s*b\s*[)）]?\s+only\b|只要\s*[(（]?\s*a\s*[)）]?\s*(?:和|同|及|、)?\s*[(（]?\s*b/i;
/** The highest part letter the words list, "(a), (b) and (c)" → 3. */
const LETTER_LIST = /[(（]\s*([a-e])\s*[)）]|\b([a-e])\b(?=\s*(?:and|&|\/|,|、)\s*\(?[a-e]\b)|(?<=(?:and|&|\/|,|、)\s*)\b([a-e])\b/gi;

/** The layout the words ask for, or undefined when they do not say. */
export function layoutAsked(text: string): LqLayout | undefined {
  if (ONLY_LETTERS.test(text) || NO_ROMAN.test(text)) return 'parts';
  if (ROMAN.test(text)) return 'subParts';
  if (LETTERS.test(text)) return 'parts';
  return undefined;
}

/** How many parts the words list by letter ("only a and b" → 2); undefined when they list none. */
export function lettersAsked(text: string): number | undefined {
  if (!LETTERS.test(text) && !ONLY_LETTERS.test(text)) return undefined;
  let most = 0;
  for (const m of text.matchAll(LETTER_LIST)) most = Math.max(most, (m[1] ?? m[2] ?? m[3]).toLowerCase().charCodeAt(0) - 96);
  return most >= 2 ? most : undefined;
}

const ORDINALS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, '1st': 1, '2nd': 2, '3rd': 3, '4th': 4, '5th': 5, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5 };
const ORDINAL_PART = /\b(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th)\s+(?:sub-?parts?|parts?|sub-?questions?|questions?|tasks?)\b|第\s*([一二三四五])\s*(?:個|條)?\s*(?:分題|小題|部分|題)/gi;

/**
 * A layout told in order, inside one request for a long question: "in the first sub-part … the
 * second question then asks …" = two parts. Only from the first on and without a gap (a lone
 * "the second question" names a question of the paper, `plan/rules.ts:ordinalsOf`); undefined
 * when the words tell no such order.
 */
export function orderedParts(text: string): number | undefined {
  const seen = new Set<number>();
  for (const m of text.matchAll(ORDINAL_PART)) seen.add(ORDINALS[(m[1] ?? m[2]).toLowerCase()]);
  let n = 0;
  while (seen.has(n + 1)) n += 1;
  return n >= 2 && n <= MAX_PARTS ? n : undefined;
}

const hasWords = (text: BiDraft) => text.en.trim() !== '' || text.zh.trim() !== '';
const schemeEmpty = (scheme: SchemeDraft) => scheme.groups.every((g) => g.points.length === 0);

/** A part with no words and no scheme of its own that only holds sub-parts: an empty "(a)" over (i), (ii). */
export const isWrapper = (part: PartDraft): boolean => part.subParts.length > 0 && !hasWords(part.text) && schemeEmpty(part.scheme);

/** Whether the draft has such a part. */
export const hasWrapper = (draft: LqDraft): boolean => draft.parts.some(isWrapper);

/**
 * Every empty "(a)" over sub-parts opened out: its sub-parts become parts of their own, in place,
 * each with its words, marks and scheme, so the total is the same. A draft it would take past
 * the most parts a long question has is left as it is.
 */
export function liftWrappers(draft: LqDraft): LqDraft {
  if (!hasWrapper(draft)) return draft;
  const parts = draft.parts.flatMap((p): PartDraft[] => (isWrapper(p) ? p.subParts.map((s) => ({ text: s.text, marks: s.marks, scheme: s.scheme, subParts: [] })) : [p]));
  return parts.length > MAX_PARTS ? draft : { ...draft, parts };
}

/**
 * The draft as the reply is kept: empty wrappers opened out unless the teacher wants (i)/(ii)
 * (`asked`), or a change's words leave the layout alone on a draft that already had one (it was
 * asked for before). A size typed in the words ("one part only") is a layout said too.
 */
export function shapeReply(raw: LqDraft, opts: { text: string; edit?: LqDraft; typedParts?: number }): LqDraft {
  const asked = layoutAsked(opts.text);
  if (asked === 'subParts') return raw;
  if (!asked && opts.typedParts === undefined && opts.edit && hasWrapper(opts.edit)) return raw;
  return liftWrappers(raw);
}

/**
 * A follow-up that only asks for the layout ("make it (a) and (b) only", "no (i)(ii)") on a draft
 * whose sub-parts sit under empty parts: done here, no AI, the words, marks and schemes moved as
 * they are. Undefined when the words ask for more than that, or this cannot do it (a part with a
 * lead-in of its own, a count the lifted parts do not meet): the writer is asked instead.
 */
export function restructureLocally(draft: LqDraft, text: string): LqDraft | undefined {
  if (layoutAsked(text) !== 'parts' || !layoutOnly(text)) return undefined;
  if (!draft.parts.some((p) => p.subParts.length) || draft.parts.some((p) => p.subParts.length && !isWrapper(p))) return undefined;
  const lifted = liftWrappers(draft);
  if (lifted === draft) return undefined;
  const count = lettersAsked(text);
  return count === undefined || count === lifted.parts.length ? lifted : undefined;
}

/** Words that say nothing but the layout (and the teacher's way of asking). */
const FILLER = new Set(
  (
    'i id im want wanted would like it its be is are was only just a an the and or with without no not instead of rather than make made change turn please pls can could you me my so that this these to in for on at up out here ' +
    'question questions part parts sub subpart subparts subquestion subquestions layout into as should have has two three four five one single separate separately plain simple ' +
    'but do dont need use remove drop get rid there them they each all actually again then now ok okay just thanks thank yeah yes hey hi format structure shape ' +
    'empty generate generated made gave give gives write wrote written put instead letters letter roman numerals a b c d e ii iii iv'
  ).split(' '),
);
const ZH_FILLER = /我|想|要|只|改|成|做|變|就|可以|好|吖|啦|呀|唔該|請|把|將|佢|它|題目|分題|小題|部分|和|同|及|不|唔|用|使|沒有|冇|去掉|刪除|刪去|取消|是|係|的|嘅|一|兩|二|個|條|只要|即|樣|咁|而|則/g;

/** Whether the words ask for the layout and nothing else (no content change to make with it). */
export function layoutOnly(text: string): boolean {
  const zh = text.replace(/[^\u3400-\u9fff]/g, '').replace(ZH_FILLER, '');
  if (zh) return false;
  const words = text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/sub-/g, 'sub')
    .split(/[^a-z]+/)
    .filter(Boolean);
  return words.every((w) => FILLER.has(w));
}

/** A reference's parts as the writer is shown them: a lone empty part over sub-parts (an excerpt such as Q2(b)) is its sub-parts. */
export function exampleParts(example: Pick<LqExample, 'question'>): QuestionPart[] {
  const parts = example.question.parts;
  if (parts.length !== 1) return parts;
  const only = parts[0];
  const words = blocksText(only.blocks, 'en').join('') + blocksText(only.blocks, 'zh').join('');
  if (!only.subParts?.length || words.trim() || only.blocksBefore?.length || !isSchemeEmpty(only.scheme)) return parts;
  return only.subParts.map((sub) => ({ ...sub }));
}
