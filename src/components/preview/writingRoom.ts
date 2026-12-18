import type { RenderNode } from '@/render/ir';

/**
 * A question's writing rooms, as the paginator keeps them with the words they answer
 * (k-0977, § *A question keeps its words with its writing room*).
 *
 * An exam paper never prints a question at the foot of a sheet with its lines on the next,
 * nor one dotted line alone at the top of a sheet. So the nodes of a question are read as
 * **units**: each ends with a run of writing room (dotted lines, ruled lines, blank axes)
 * and starts just after the one before, so a part-less question is one unit, and an LQ is
 * one unit per answered part or sub-part, the stem travelling with (a)'s.
 *
 * Indices are into `pageNodes` (one node per dotted line), the array the paginator breaks.
 */
export interface WritingRoom {
  /** The unit's first node: the item's first, or the one after the room before. */
  start: number;
  /** The first node of the words right above the room (after the last blank line before it). */
  text: number;
  /** The room's first node. */
  first: number;
  /** The room's last node. */
  last: number;
  /** The unit's last node: `last`, or the item's last for the last unit (a closing answer). */
  end: number;
}

/**
 * Lines a question too tall for one sheet keeps under its words where it starts. Fewer
 * reads as a question left at the foot of the sheet.
 */
export const MIN_LINES_WITH_WORDS = 3;

/** Lines a question too tall for one sheet carries to the next: never a single line alone. */
export const MIN_LINES_CARRIED = 2;

/** Writing room a question owns (a flow element's space and a fill are sized and split on their own). */
function isRoom(node: RenderNode): boolean {
  if (node.kind === 'answerSpace') return !node.elementId && !node.fill;
  return node.kind === 'answerLines' || node.kind === 'answerGraph';
}

/** The units of one item's `pageNodes`; none when it has no writing room. */
export function writingRooms(nodes: RenderNode[]): WritingRoom[] {
  const rooms: WritingRoom[] = [];
  let start = 0;
  for (let index = 0; index < nodes.length; index += 1) {
    if (!isRoom(nodes[index])) continue;
    const first = index;
    while (index + 1 < nodes.length && isRoom(nodes[index + 1])) index += 1;
    let text = first;
    while (text > start && nodes[text - 1].kind !== 'spacer') text -= 1;
    rooms.push({ start, text, first, last: index, end: index });
    start = index + 1;
  }
  if (rooms.length > 0) rooms[rooms.length - 1].end = nodes.length - 1;
  return rooms;
}
