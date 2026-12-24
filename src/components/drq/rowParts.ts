import type { BankRow } from '@/library/types';
import type { DrqPart } from '@/model/drqParts';
import { DRQ_CHAT } from '../studio/drq/flag';

/**
 * The parts of a DRQ's row in 題庫 to choose from (k-1078 step 5): off the index, so a list shows
 * them without reading the document. Empty for any other question, a DRQ of one part, and (for
 * now) outside develop builds.
 */
export function drqPartsOfRow(row: Pick<BankRow, 'slots' | 'drqParts' | 'partMarks'>, on: boolean = DRQ_CHAT): DrqPart[] {
  if (!on || row.drqParts === undefined || row.drqParts < 2) return [];
  const tops = (row.slots ?? []).filter((slot) => slot.parent === undefined);
  const { partMarks = [] } = row;
  // A row of another shape than the index writes now is taken whole.
  if (tops.length !== row.drqParts || partMarks.length !== tops.length) return [];
  return tops.map((slot, i) => ({ key: slot.key, letter: String.fromCharCode(97 + i), marks: partMarks[i] }));
}
