import { computeNumbering } from '@/model/numbering';
import { plain } from '@/model/text';
import { collectTexts } from '@/model/textWalk';
import { questionTopicCodes } from '@/model/topicScope';
import type { Question, Worksheet } from '@/model/types';
import type { PaperItem, Target } from './types';

/**
 * The paper's question list for the ✦ chat's reader (k-0876 step 3, DESIGN § 3; the reader's
 * side of `plan/types.ts`): every question as printed, the drafts on the page among them, in
 * **one number space**. "Q2" means what the teacher sees on the page: a paper question by its
 * printed number, a draft by the number it would print as ("Q16 (draft)"), and a draft added to
 * the paper by its new number. Before this, drafts had their own "Draft n" numbers and an added
 * draft could no longer be named (the export's dead end: "rewrite explanation of Q2" → "Which
 * draft?" with no buttons).
 *
 * Built from the page **as shown** (`ghosts.ts:withGhosts`: the worksheet with the drafts placed
 * where Accept would put them), so the numbers are the ones on screen. Pure. The chat calls it
 * and passes the list as `ReadContext.items`.
 */

/** The id prefix a draft drawn on the page carries (`panel/ghosts.ts:GHOST_PREFIX`). */
export const DRAFT_ID_PREFIX = 'ai-draft-';
/** A draft whose words are still arriving: not a thing the teacher can name yet. */
const LIVE_PREFIX = `${DRAFT_ID_PREFIX}live-`;

/** How much of each question's first printed words the reader gets. */
export const START_CHARS = 80;

/**
 * A `PaperItem` with what "the one with the table" / "the diagram question" need. Pass the list
 * through to `ReadContext.items` as it is: the reader reads these two flags when they are there
 * (a plain `PaperItem` works too; those phrasings then ask back).
 */
export interface ListedItem extends PaperItem {
  /** It has a table. */
  table?: true;
  /** It has a diagram, a figure grid or a picture. */
  figure?: true;
}

const clip = (s: string, n: number) => {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > n ? `${flat.slice(0, n - 1)}…` : flat;
};

/** Each question's printed words, in order, on the side wanted (the other when that side is blank). */
function wordsOf(worksheet: Worksheet, side: 'en' | 'zh'): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const slot of collectTexts(worksheet)) {
    if (!slot.questionId || slot.role !== 'print') continue;
    const mine = plain(slot.text[side]).trim();
    const text = mine || plain(slot.text[side === 'en' ? 'zh' : 'en']).trim();
    if (!text) continue;
    const list = out.get(slot.questionId) ?? [];
    list.push(text);
    out.set(slot.questionId, list);
  }
  return out;
}

/** Whether a question holds a block of these kinds anywhere (stem, parts, sources). */
function holds(question: Question, kinds: ReadonlySet<string>): boolean {
  const seen = new Set<unknown>();
  const walk = (x: unknown): boolean => {
    if (!x || typeof x !== 'object' || seen.has(x)) return false;
    seen.add(x);
    if (Array.isArray(x)) return x.some(walk);
    const o = x as Record<string, unknown>;
    if (typeof o.kind === 'string' && kinds.has(o.kind)) return true;
    return Object.values(o).some(walk);
  };
  return walk(question.blocks) || (question.type === 'structured' && walk(question.parts));
}

const TABLE = new Set(['table']);
const FIGURE = new Set(['diagram', 'figureGrid', 'image']);

/** The page's questions, drafts among them, in printed order, under the numbers they print as. */
export function paperList(shown: Worksheet, side: 'en' | 'zh' = 'en'): ListedItem[] {
  const words = wordsOf(shown, side);
  const out: ListedItem[] = [];
  for (const { question, number } of computeNumbering(shown).questions) {
    if (question.id.startsWith(LIVE_PREFIX)) continue;
    const said = words.get(question.id) ?? [];
    const codes = questionTopicCodes(question);
    const keyPoint = codes.find((c) => c.includes('.')) ?? codes[0];
    const mc = question.type === 'mcq';
    const no = String(number);
    const draftId = question.id.startsWith(DRAFT_ID_PREFIX) ? question.id.slice(DRAFT_ID_PREFIX.length) : undefined;
    const target: Target = draftId === undefined ? { kind: 'question', questionId: question.id, number: no } : mc ? { kind: 'draft', draftId, number: no } : { kind: 'longDraft', draftId, number: no };
    out.push({
      target,
      mc,
      empty: said.length === 0,
      ...(question.type === 'structured' && question.blocks.some((b) => b.kind === 'source') ? { drq: true as const } : {}),
      text: clip(said.join(' '), START_CHARS),
      ...(keyPoint ? { keyPoint } : {}),
      ...(holds(question, TABLE) || said.some((s) => /^\s*\|.*\|/m.test(s)) ? { table: true as const } : {}),
      ...(holds(question, FIGURE) ? { figure: true as const } : {}),
    });
  }
  return out;
}

/** The number a chat draft (MC or LQ) shows under on the page now; undefined when it isn't there. */
export const numberOfDraft = (items: readonly PaperItem[], draftId: string): string | undefined =>
  items.find((i) => i.target.kind !== 'question' && i.target.draftId === draftId)?.target.number;
