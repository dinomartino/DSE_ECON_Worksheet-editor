import { findDiagramBlock, findTableBlock } from '@/model/edits';
import { computeNumbering } from '@/model/numbering';
import { isBiTextEmpty, isRichTextEmpty, plain } from '@/model/text';
import type { Side, SlotKind, TextSlot } from '@/model/textSlots';
import { collectTexts } from '@/model/textWalk';
import type { ContentBlock, Question, Worksheet } from '@/model/types';
import { slotInScope } from '@/translate/plan';
import type { TranslateScope } from '@/translate/types';
import { diagramViewOf } from './diagrams';
import { tableViewOf } from './tables';
import type { RewriteField, RewriteKeyLine, RewriteQuestion } from './types';

/**
 * The questions a scope reaches (k-0687), MC and long alike, each with the printed texts the
 * AI may rewrite: the stem's own paragraphs, each part's and sub-part's paragraphs, an MC's
 * statements and options, in printed order. Tables, sources, figures and captions are never
 * rewritten: a table goes as read-only context. The answer, marking scheme and explanation go
 * as read-only context too, so the AI can say when they no longer fit. A question with no
 * words is left out.
 */

const LETTERS = 'ABCDEFGH';
/** Teacher-only words sent so the AI can judge the answer still fits; capped per question. */
const KEY_KINDS: ReadonlySet<SlotKind> = new Set(['answer', 'explanation', 'rationale', 'schemePoint', 'schemeLevel', 'schemeEc']);
const KEY_CHARS = 3000;

const paragraphIds = (blocks: readonly ContentBlock[] | undefined): string[] =>
  (blocks ?? []).filter((b) => b.kind === 'paragraph').map((b) => b.id);

/** The paragraph blocks a question owns directly: its stem's, and each part's and sub-part's. */
function ownParagraphs(question: Question): { stem: Set<string>; parts: Set<string> } {
  const stem = new Set(paragraphIds(question.blocks));
  const parts = new Set<string>();
  if (question.type === 'structured') {
    for (const part of question.parts) {
      for (const id of [...paragraphIds(part.blocksBefore), ...paragraphIds(part.blocks)]) parts.add(id);
      for (const sub of part.subParts ?? []) for (const id of paragraphIds(sub.blocks)) parts.add(id);
    }
  }
  return { stem, parts };
}

const KEY_WORD: Partial<Record<SlotKind, { en: string; zh: string }>> = {
  answer: { en: 'Answer', zh: '答案' },
  explanation: { en: 'Explanation', zh: '解說' },
  rationale: { en: 'Explanation', zh: '解說' },
  schemePoint: { en: 'Marking point', zh: '評分要點' },
  schemeLevel: { en: 'Marking level', zh: '評分等級' },
  schemeEc: { en: 'Effective communication', zh: '有效傳意' },
};

function tableLines(ws: Worksheet, slots: readonly TextSlot[], side: Side): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const slot of slots) {
    if (slot.target?.kind !== 'tableCell' || seen.has(slot.target.blockId)) continue;
    seen.add(slot.target.blockId);
    const table = findTableBlock(ws, slot.target.blockId);
    for (const row of table?.rows ?? []) {
      const cells = row.cells.map((cell) => plain(cell.text[side]).replace(/\s+/g, ' ').trim());
      if (cells.some(Boolean)) lines.push(cells.join(' | '));
    }
  }
  return lines;
}

function keyLines(slots: readonly TextSlot[]): RewriteKeyLine[] {
  const out: RewriteKeyLine[] = [];
  let chars = 0;
  for (const slot of slots) {
    if (slot.role !== 'teacher' || slot.unprinted || !KEY_KINDS.has(slot.kind)) continue;
    const en = plain(slot.text.en).trim();
    const zh = plain(slot.text.zh).trim();
    if (!en && !zh) continue;
    chars += en.length + zh.length;
    if (chars > KEY_CHARS) break;
    out.push({ where: [slot.label, KEY_WORD[slot.kind]?.en].filter(Boolean).join(' '), en, zh });
  }
  return out;
}

export interface CollectOptions {
  /**
   * The answer, explanation and marking scheme as fields the AI may change (kind `key`), not
   * read-only `key` lines: Modify this question (u-x2xl), where the teacher may ask for them.
   */
  keyFields?: boolean;
  /**
   * Every printed table cell with words as a field (kind `cell`, k-0887): Modify this question may
   * change a table's numbers and text. Rewrite question keeps tables read-only context.
   */
  figureFields?: boolean;
}

/** The figures a question holds with words in them, in the order its slots reach them (G1, G2 …). */
export function diagramKeysOf(slots: readonly TextSlot[]): Map<string, string> {
  const keys = new Map<string, string>();
  for (const slot of slots) {
    const id = slot.diagramPath !== undefined && !slot.unprinted ? slot.blockIds.at(-1) : undefined;
    if (id && !keys.has(id)) keys.set(id, `G${keys.size + 1}`);
  }
  return keys;
}

/** The tables a question holds, in the order its slots reach them (T1, T2 …). */
export function tableKeysOf(slots: readonly TextSlot[]): Map<string, string> {
  const keys = new Map<string, string>();
  for (const slot of slots) if (slot.target?.kind === 'tableCell' && !keys.has(slot.target.blockId)) keys.set(slot.target.blockId, `T${keys.size + 1}`);
  return keys;
}

export function rewriteQuestions(
  ws: Worksheet,
  scope: TranslateScope,
  slots: readonly TextSlot[] = collectTexts(ws),
  questionLabel: (n: number) => string = (n) => `Question ${n}`,
  opts: CollectOptions = {},
): RewriteQuestion[] {
  const direct = scope.kind === 'questions' || scope.kind === 'flowItems' ? new Set(scope.ids) : null;
  const touched = new Set<string>();
  if (scope.kind !== 'paper' && !direct) {
    for (const slot of slots) if (slot.questionId && slotInScope(slot, scope)) touched.add(slot.questionId);
  }
  const bySlotQuestion = new Map<string, TextSlot[]>();
  for (const slot of slots) {
    if (!slot.questionId) continue;
    const list = bySlotQuestion.get(slot.questionId);
    if (list) list.push(slot);
    else bySlotQuestion.set(slot.questionId, [slot]);
  }
  const out: RewriteQuestion[] = [];
  for (const { question, number } of computeNumbering(ws).questions) {
    if (scope.kind !== 'paper' && !(direct ?? touched).has(question.id)) continue;
    const own = bySlotQuestion.get(question.id) ?? [];
    const paragraphs = ownParagraphs(question);
    const fields: RewriteField[] = [];
    let stems = 0;
    let parts = 0;
    let statements = 0;
    let keys = 0;
    const tables = opts.figureFields ? tableKeysOf(own) : new Map<string, string>();
    const figures = opts.figureFields ? diagramKeysOf(own) : new Map<string, string>();
    const figureTexts = new Map<string, number>();
    for (const slot of own) {
      const figureId = opts.figureFields && slot.diagramPath !== undefined && !slot.unprinted ? slot.blockIds.at(-1) : undefined;
      if (figureId && figures.has(figureId) && !isBiTextEmpty(slot.text)) {
        const g = figures.get(figureId)!;
        const n = (figureTexts.get(g) ?? 0) + 1;
        figureTexts.set(g, n);
        const shown = (plain(slot.text.en) || plain(slot.text.zh)).replace(/\s+/g, ' ').trim().slice(0, 28);
        fields.push({ key: `${g}t${n}`, kind: 'diagram', slotKind: slot.kind, label: `${g} · ${shown}`, path: slot.path, ...(slot.target ? { target: slot.target } : {}), text: slot.text });
        continue;
      }
      if (opts.figureFields && slot.target?.kind === 'tableCell' && !slot.unprinted && !isBiTextEmpty(slot.text)) {
        const table = findTableBlock(ws, slot.target.blockId);
        const cellId = slot.target.cellId;
        const row = table?.rows.findIndex((r) => r.cells.some((c) => c.id === cellId)) ?? -1;
        const column = row >= 0 ? table!.rows[row].cells.findIndex((c) => c.id === cellId) : -1;
        if (row >= 0) {
          const key = tables.get(slot.target.blockId) ?? 'T0';
          fields.push({ key: `${key}r${row + 1}c${column + 1}`, kind: 'cell', slotKind: 'tableCell', label: `${key} · ${row + 1}, ${column + 1}`, path: slot.path, target: slot.target, text: slot.text });
          continue;
        }
      }
      if (opts.keyFields && slot.role === 'teacher' && !slot.unprinted && KEY_KINDS.has(slot.kind) && !isBiTextEmpty(slot.text)) {
        fields.push({ key: `k${(keys += 1)}`, kind: 'key', slotKind: slot.kind, label: slot.label ?? '', path: slot.path, ...(slot.target ? { target: slot.target } : {}), text: slot.text });
        continue;
      }
      if (slot.role !== 'print' || slot.unprinted) continue;
      const target = slot.target;
      let field: Omit<RewriteField, 'path' | 'text'> | null = null;
      if (target?.kind === 'blockText' && paragraphs.stem.has(target.blockId)) {
        field = { key: `stem${(stems += 1)}`, kind: 'stem', label: 'Stem' };
      } else if (target?.kind === 'blockText' && paragraphs.parts.has(target.blockId)) {
        field = { key: `p${(parts += 1)}`, kind: 'part', label: slot.label ?? '' };
      } else if (slot.kind === 'statement' && question.type === 'mcq') {
        statements += 1;
        field = { key: `s${statements}`, kind: 'statement', label: `(${statements})` };
      } else if (slot.kind === 'option' && target?.kind === 'mcqOption' && question.type === 'mcq') {
        const index = question.options.findIndex((o) => o.id === target.optionId);
        const letter = LETTERS[index] ?? String(index + 1);
        field = { key: letter, kind: 'option', label: letter };
      }
      if (!field) continue;
      fields.push({ ...field, path: slot.path, ...(target ? { target } : {}), text: slot.text });
    }
    // The languages come from the printed words: a key alone does not make a question.
    const printed = fields.filter((f) => f.kind !== 'key');
    const sides = (['en', 'zh'] as const).filter((side) => printed.some((f) => !isRichTextEmpty(f.text[side]) && plain(f.text[side]).trim() !== ''));
    if (sides.length === 0) continue;
    const table: RewriteQuestion['table'] = {};
    for (const side of sides) {
      const lines = tableLines(ws, own, side);
      if (lines.length) table[side] = lines;
    }
    out.push({
      questionId: question.id,
      question,
      where: questionLabel(number),
      fields,
      sides: [...sides],
      ...(question.type === 'mcq' ? { answer: LETTERS[question.answerIndex] ?? '' } : {}),
      table,
      ...(opts.figureFields && figures.size ? { diagrams: [...figures].flatMap(([blockId, key]) => { const view = diagramViewOf(findDiagramBlock(ws, blockId), key); return view ? [view] : []; }) } : {}),
      ...(opts.figureFields && tables.size ? { tables: [...tables].flatMap(([blockId, key]) => { const view = tableViewOf(findTableBlock(ws, blockId), key); return view ? [view] : []; }) } : {}),
      key: opts.keyFields ? [] : keyLines(own),
    });
  }
  return out;
}
