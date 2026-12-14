import { insertColumn, insertRow, columnCountOf, removeColumn, removeRow } from '@/model/table';
import { isRichTextEmpty, rt } from '@/model/text';
import type { Side } from '@/model/textSlots';
import type { BiText, TableBlock } from '@/model/types';
import type { TableView } from './types';

/**
 * The AI's changes to a table's shape (k-0887): rows and columns added or removed. A cell's
 * words are ordinary fields (kind `cell`); only the shape needs this. Ops are small and
 * positional ("add a row before row 4"), run in order on the table the earlier ones left,
 * checked before the teacher sees them (`checkTableOps`) and written only while the table is
 * as it was read (`TableView.baseline`).
 */

export type TableOpName = 'addRow' | 'removeRow' | 'addColumn' | 'removeColumn';

export interface TableOp {
  op: TableOpName;
  /** 0-based place. addRow/addColumn insert before it (the count appends); remove names the one removed. */
  at: number;
  /** addRow: one per column; addColumn: one per row; empty for a remove. Texts for the paper's languages. */
  cells: BiText[];
}

/** One table's proposed change, as the review and Accept hold it. */
export interface TableChange {
  key: string;
  blockId: string;
  /** "Table 1". */
  label: string;
  ops: TableOp[];
  baseline: string;
  /** Size before and after, for the review's one line ("3 × 3 → 4 × 3"). */
  before: { rows: number; columns: number };
  after: { rows: number; columns: number };
}

/** The most ops one table takes in a reply: a reshape, never a rebuild. */
export const MAX_TABLE_OPS = 12;

export const hasMerge = (table: TableBlock): boolean => table.rows.some((row) => row.cells.some((c) => c.covered || (c.colSpan ?? 1) > 1 || (c.rowSpan ?? 1) > 1));

/** A table's baseline: everything stored in it, so any edit since the read shows. */
export const tableBaseline = (table: TableBlock): string => JSON.stringify(table);

export function tableViewOf(table: TableBlock | undefined, key: string): TableView | null {
  if (!table) return null;
  return { key, blockId: table.id, rows: table.rows.length, columns: columnCountOf(table), merged: hasMerge(table), table, baseline: tableBaseline(table) };
}

const size = (t: TableBlock) => ({ rows: t.rows.length, columns: columnCountOf(t) });
const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);

/** Why these ops cannot be written to the table, or null when they can. Pure: the table is not changed. */
export function checkTableOps(table: TableBlock, view: TableView, ops: readonly TableOp[], paperSides: readonly Side[]): string | null {
  if (!ops.length) return null;
  // A new cell speaks the languages this table is written in (a figure beside it may carry more).
  const sides = paperSides.filter((side) => table.rows.some((row) => row.cells.some((cell) => !isRichTextEmpty(cell.text[side]))));
  if (ops.length > MAX_TABLE_OPS) return `${view.key}: more than ${MAX_TABLE_OPS} changes`;
  if (view.merged) return `${view.key}: has merged cells, so rows and columns stay`;
  let rows = table.rows.length;
  let columns = columnCountOf(table);
  for (const op of ops) {
    const add = op.op === 'addRow' || op.op === 'addColumn';
    const axis = op.op === 'addRow' || op.op === 'removeRow' ? rows : columns;
    if (!isInt(op.at) || op.at < 0 || op.at > axis || (!add && op.at >= axis)) return `${view.key}: ${op.op} at ${op.at} is outside the table`;
    if (add) {
      const need = op.op === 'addRow' ? columns : rows;
      if (op.cells.length !== need) return `${view.key}: ${op.op} gives ${op.cells.length} cells, the table needs ${need}`;
      // A new cell speaks the paper's languages: a side the paper has is never left empty all along a new row or column.
      for (const side of sides) if (op.cells.every((c) => isRichTextEmpty(c[side]))) return `${view.key}: ${op.op} leaves the ${side} side empty`;
    } else if (op.cells.length) return `${view.key}: ${op.op} takes no cells`;
    if (op.op === 'addRow') rows += 1;
    else if (op.op === 'addColumn') columns += 1;
    else if (op.op === 'removeRow') rows -= 1;
    else columns -= 1;
    if (rows < 1 || columns < 1) return `${view.key}: would leave the table with no ${rows < 1 ? 'row' : 'column'}`;
  }
  return null;
}

/** The table with the ops done, in order. New cells carry the words given; nothing else is touched. */
export function applyTableOps(table: TableBlock, ops: readonly TableOp[]): TableBlock {
  let next = table;
  for (const op of ops) {
    if (op.op === 'addRow') {
      next = insertRow(next, op.at);
      const at = Math.min(op.at, next.rows.length - 1);
      next = { ...next, rows: next.rows.map((row, r) => (r === at ? { ...row, cells: row.cells.map((cell, c) => ({ ...cell, text: op.cells[c] ?? cell.text })) } : row)) };
    } else if (op.op === 'addColumn') {
      next = insertColumn(next, op.at);
      next = { ...next, rows: next.rows.map((row, r) => ({ ...row, cells: row.cells.map((cell, c) => (c === op.at ? { ...cell, text: op.cells[r] ?? cell.text } : cell)) })) };
    } else if (op.op === 'removeRow') next = removeRow(next, op.at);
    else next = removeColumn(next, op.at);
  }
  return next;
}

export function tableChangeOf(view: TableView, table: TableBlock, ops: readonly TableOp[]): TableChange {
  return { key: view.key, blockId: view.blockId, label: view.key.replace('T', 'Table '), ops: [...ops], baseline: view.baseline, before: size(table), after: size(applyTableOps(table, ops)) };
}

const str = (x: unknown): string => (typeof x === 'string' ? x : '');
/** New cell text is plain: tags the model slipped in are dropped, whitespace tidied. */
const plainCell = (x: unknown): string => str(x).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').trim();

/** The reply's `tables` list as ops by table key; anything that does not read as an op is dropped here and caught by the checks as a shape error. */
export function parseTableOps(x: unknown): Map<string, TableOp[]> {
  const out = new Map<string, TableOp[]>();
  if (!Array.isArray(x)) return out;
  for (const entry of x) {
    const o = typeof entry === 'object' && entry !== null ? (entry as Record<string, unknown>) : {};
    if (typeof o.id !== 'string' || !Array.isArray(o.ops)) continue;
    const ops: TableOp[] = [];
    for (const raw of o.ops) {
      const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
      const name = str(r.op);
      if (name !== 'addRow' && name !== 'removeRow' && name !== 'addColumn' && name !== 'removeColumn') continue;
      const cells = (Array.isArray(r.cells) ? r.cells : []).map((c): BiText => {
        const cell = typeof c === 'object' && c !== null ? (c as Record<string, unknown>) : {};
        const en = plainCell(cell.en);
        const zh = plainCell(cell.zh);
        return { en: en ? rt(en) : [], zh: zh ? rt(zh) : [] };
      });
      ops.push({ op: name, at: typeof r.at === 'number' ? r.at : Number.NaN, cells });
    }
    if (ops.length) out.set(o.id.trim().toUpperCase(), [...(out.get(o.id.trim().toUpperCase()) ?? []), ...ops]);
  }
  return out;
}
