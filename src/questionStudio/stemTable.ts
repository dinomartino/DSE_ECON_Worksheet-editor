import type { BiDraft } from '@/generate/types';
import { toRuns } from '@/generate/validate';
import { createParagraphBlock, createTableBlock } from '@/model/factories';
import { plain } from '@/model/text';
import type { BiText, ContentBlock, RichText, TableBlock } from '@/model/types';
import type { Side } from '@/model/textSlots';

/**
 * A table the model writes in a stem (k-0531): lines of cells joined by "|" ("Price ($) |
 * Quantity demanded | Quantity supplied", then one row per line), as the prompt asks and as
 * an example's table is shown to it (`source.ts:tableLines`). Markdown's outer pipes and its
 * `|---|---|` rule are read too, since a model may write them anyway. The stem becomes the
 * words before the table, a real table, and the words after it, so the card, the paper, the
 * print and the `.docx` draw a table instead of printing the pipes.
 *
 * English and 中文 must be laid out alike (the same number of tables) to be paired; when
 * they are not, the stem stays one paragraph, exactly as before, so nothing is lost.
 */

/** One line of a side's stem: its words with their formatting, and as plain text. */
interface Line {
  runs: RichText;
  text: string;
}

type Segment = { kind: 'text'; lines: Line[] } | { kind: 'table'; rows: string[][] };

/** A markdown rule row: "|---|:---:|". */
const RULE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;

/**
 * The cells of a table line, or null when the line is not one (fewer than two cells). Pipes at
 * both ends are Markdown's edges; a pipe at the start alone is an empty first cell, the way an
 * example's empty corner is shown to the model (" | Laptops | Printers", `source.ts:tableLines`;
 * k-0827 live run: reading it as an edge moved every heading one column left). A pipe at the end
 * alone is dropped.
 */
export function cellsOf(line: string): string[] | null {
  if (!line.includes('|')) return null;
  const trimmed = line.trim();
  const edges = trimmed.length > 1 && trimmed.startsWith('|') && trimmed.endsWith('|');
  const inner = edges ? trimmed.slice(1, -1) : trimmed.replace(/\|$/, '');
  const cells = inner.split('|').map((cell) => cell.trim());
  return cells.length >= 2 && cells.some(Boolean) ? cells : null;
}

/** Rich text cut at its line breaks, each line keeping its runs' formatting. */
function linesOf(runs: RichText): Line[] {
  const lines: RichText[] = [[]];
  for (const run of runs) {
    run.text.replace(/\r\n?/g, '\n').split('\n').forEach((piece, i) => {
      if (i > 0) lines.push([]);
      if (piece) lines[lines.length - 1].push({ ...run, text: piece });
    });
  }
  return lines.map((line) => ({ runs: line, text: plain(line) }));
}

function segmentLines(lines: readonly Line[]): Segment[] {
  const out: Segment[] = [];
  let i = 0;
  while (i < lines.length) {
    const rows: string[][] = [];
    let j = i;
    for (; j < lines.length; j += 1) {
      if (RULE.test(lines[j].text) && lines[j].text.includes('-')) continue;
      const cells = cellsOf(lines[j].text);
      if (!cells) break;
      rows.push(cells);
    }
    if (rows.length >= 2) {
      out.push({ kind: 'table', rows });
      i = j;
      continue;
    }
    const last = out.at(-1);
    if (last?.kind === 'text') last.lines.push(lines[i]);
    else out.push({ kind: 'text', lines: [lines[i]] });
    i += 1;
  }
  return out
    .map((segment) => (segment.kind === 'text' ? { ...segment, lines: trimLines(segment.lines) } : segment))
    .filter((segment) => segment.kind === 'table' || segment.lines.length > 0);
}

/** One side's stem as text and table segments, in order. A single pipe line is text, not a table. */
export function segmentsOf(text: string): Segment[] {
  return segmentLines(linesOf(toRuns(text)));
}

/** Past what a stem prints. Every row is padded to the widest, so one long line made millions of cells. */
const MAX_TABLE = { rows: 60, columns: 20 };
const tooBig = (segment: Segment) =>
  segment.kind === 'table' && (segment.rows.length > MAX_TABLE.rows || segment.rows.some((cells) => cells.length > MAX_TABLE.columns));

function trimLines(lines: Line[]): Line[] {
  let start = 0;
  let end = lines.length;
  while (start < end && !lines[start].text.trim()) start += 1;
  while (end > start && !lines[end - 1].text.trim()) end -= 1;
  return lines.slice(start, end);
}

const shapeOf = (segments: readonly Segment[]) => segments.map((s) => s.kind).join(',');

/**
 * Whether one side's stem holds a table whose rows have different numbers of cells: a heading
 * or a cell went missing, so the rest sit under the wrong columns (k-0827 live run). The
 * examples' tables are always whole (`source.ts:tableLines` fills merged cells), so a model's
 * table should be too.
 */
export const raggedStemTable = (text: string): boolean =>
  segmentsOf(text).some((s) => s.kind === 'table' && new Set(s.rows.map((row) => row.length)).size > 1);

/** Whether a stem holds a table the paper can draw (on either side). */
export const hasStemTable = (stem: BiDraft): boolean => (['en', 'zh'] as const).some((side) => segmentsOf(stem[side]).some((s) => s.kind === 'table'));

function tableOf(sides: Partial<Record<Side, string[][]>>): TableBlock {
  const all = Object.values(sides);
  const rows = Math.max(...all.map((r) => r.length));
  const columns = Math.max(...all.flatMap((r) => r.map((cells) => cells.length)));
  const table = createTableBlock(rows, columns);
  table.align = 'center';
  table.rows.forEach((row, r) =>
    row.cells.forEach((cell, c) => {
      cell.align = 'center';
      cell.text = { en: toRuns(sides.en?.[r]?.[c] ?? ''), zh: toRuns(sides.zh?.[r]?.[c] ?? '') };
    }),
  );
  return table;
}

/**
 * The stem's blocks: one paragraph when it holds no table (or English and 中文 hold
 * differently shaped ones), else its words and tables in order.
 */
export function stemBlocks(stem: BiDraft): ContentBlock[] {
  return stemBlocksOf({ en: toRuns(stem.en), zh: toRuns(stem.zh) });
}

/**
 * The same from rich text: a stem the teacher edited keeps its formatting (k-0530) in its
 * words; a table's cells are read as plain text.
 */
export function stemBlocksOf(stem: BiText): ContentBlock[] {
  const whole = (): ContentBlock[] => [createParagraphBlock({ en: stem.en, zh: stem.zh })];
  const en = plain(stem.en).trim() ? segmentLines(linesOf(stem.en)) : null;
  const zh = plain(stem.zh).trim() ? segmentLines(linesOf(stem.zh)) : null;
  const sides = [en, zh].filter((s): s is Segment[] => s !== null);
  if (!sides.some((segments) => segments.some((s) => s.kind === 'table'))) return whole();
  if (en && zh && shapeOf(en) !== shapeOf(zh)) return whole();
  if (sides.some((segments) => segments.some(tooBig))) return whole();
  const lead = (en ?? zh)!;
  return lead.map((segment, i): ContentBlock => {
    const pair = { en: en?.[i], zh: zh?.[i] };
    if (segment.kind === 'table') {
      const rows = (s?: Segment) => (s?.kind === 'table' ? s.rows : undefined);
      return tableOf({ ...(rows(pair.en) ? { en: rows(pair.en) } : {}), ...(rows(pair.zh) ? { zh: rows(pair.zh) } : {}) });
    }
    const words = (s?: Segment): RichText => (s?.kind === 'text' ? s.lines.flatMap((line, k) => (k === 0 ? line.runs : [{ text: '\n' }, ...line.runs])) : []);
    return createParagraphBlock({ en: words(pair.en), zh: words(pair.zh) });
  });
}
