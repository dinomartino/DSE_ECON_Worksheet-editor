import { describe, expect, it } from 'vitest';
import type { PageComposition } from '@/components/preview/pagination';
import { dropEdge, groupByPage, placeBreaks } from './Outline';

/**
 * Cutting a section's flow into the sheets it landed on.
 *
 * A page is measured, not modelled, so this is a *view* over `resolveFlow` — every case
 * here is about what the grouping does with a composition it did not choose.
 */

type Item = ReturnType<typeof import('@/model/flow').resolveFlow>[number];

/** A resolved item, reduced to the one field the grouping reads. */
const item = (id: string) => ({ type: 'question', id, question: { id } }) as unknown as Item;

const page = (index: number, flowIds: string[], breakId?: string): PageComposition => ({
  index,
  flowIds: breakId ? [breakId, ...flowIds] : flowIds,
  structuralOnly: flowIds.length === 0,
  breakId,
});

const shape = (groups: ReturnType<typeof groupByPage>) =>
  groups.map((group) => [group.pageNumber, group.items.map((i) => i.id)]);

describe('grouping the outline by page', () => {
  it('cuts a flow into the sheets the paginator reported', () => {
    const groups = groupByPage(
      [item('q1'), item('q2'), item('q3')],
      [page(0, ['q1', 'q2']), page(1, ['q3'], 'b1')],
    );
    expect(shape(groups)).toEqual([
      [1, ['q1', 'q2']],
      [2, ['q3']],
    ]);
    expect(groups[1].breakId).toBe('b1');
  });

  it('shows an added but still-empty page, which has no items to group', () => {
    // Nothing in the flow points at this sheet, so the run-based cut cannot produce it
    // — yet it is the page most in need of being visible and droppable.
    const groups = groupByPage([item('q1')], [page(0, ['q1']), page(1, [], 'b1')]);
    expect(shape(groups)).toEqual([
      [1, ['q1']],
      [2, []],
    ]);
    expect(groups[1].breakId).toBe('b1');
  });

  it('places an empty page between the sheets it falls between', () => {
    const groups = groupByPage(
      [item('q1'), item('q2')],
      [page(0, ['q1']), page(1, [], 'b1'), page(2, ['q2'], 'b2')],
    );
    expect(shape(groups)).toEqual([
      [1, ['q1']],
      [2, []],
      [3, ['q2']],
    ]);
  });

  it('keeps unmeasured items visible rather than dropping them', () => {
    // A question added since the last measurement is on no sheet yet. It must still
    // appear, or it would vanish from the outline until the paginator caught up.
    const groups = groupByPage([item('q1'), item('q2')], [page(0, ['q1'])]);
    expect(shape(groups)).toEqual([
      [1, ['q1']],
      [undefined, ['q2']],
    ]);
  });

  it('puts everything in one unplaced group before the first measurement', () => {
    const groups = groupByPage([item('q1'), item('q2')], []);
    expect(shape(groups)).toEqual([[undefined, ['q1', 'q2']]]);
  });

  it('names the sheets a cut question runs onto when they hold nothing else', () => {
    // q2 starts on page 1 and its tail fills page 2, then q3 starts page 3 (a Page break,
    // or Start on a new page). Page 2 has no item of its own, so it used to vanish from
    // the outline: Page 1, then Page 3.
    const groups = groupByPage(
      [item('q1'), item('q2'), item('q3')],
      [page(0, ['q1', 'q2']), page(1, []), page(2, ['q3'], 'b1')],
    );
    expect(shape(groups)).toEqual([
      [1, ['q1', 'q2']],
      [3, ['q3']],
    ]);
    expect(groups.map((group) => group.lastPageNumber)).toEqual([2, undefined]);
  });

  it('runs to the last sheet, including a tail at the very end of the paper', () => {
    const groups = groupByPage([item('q1'), item('q2')], [page(0, ['q1']), page(1, ['q2']), page(2, []), page(3, [])]);
    expect(groups.map((group) => [group.pageNumber, group.lastPageNumber])).toEqual([
      [1, undefined],
      [2, 4],
    ]);
  });

  it('leaves a sheet that shares a tail with new items, or an added empty page, alone', () => {
    // A tail followed by q3 on page 2: page 2 is q3's group, the number is not repeated.
    const shared = groupByPage([item('q1'), item('q2'), item('q3')], [page(0, ['q1', 'q2']), page(1, ['q3'])]);
    expect(shared.map((group) => [group.pageNumber, group.lastPageNumber])).toEqual([
      [1, undefined],
      [2, undefined],
    ]);
    // An empty sheet a break opened is the teacher's own page, never part of a range.
    const added = groupByPage([item('q1')], [page(0, ['q1']), page(1, [], 'b1')]);
    expect(added.map((group) => [group.pageNumber, group.lastPageNumber])).toEqual([
      [1, undefined],
      [2, undefined],
    ]);
  });

  it('gives the range to the group that ends the sheet when a page number heads two', () => {
    const groups = groupByPage(
      [item('q1'), item('q2'), item('q3')],
      [page(0, ['q1', 'q3']), page(1, []), page(2, ['q2'], 'b1')],
    );
    expect(groups.map((group) => [group.pageNumber, group.lastPageNumber])).toEqual([
      [1, undefined],
      [3, undefined],
      [1, 2],
    ]);
  });

  it('starts a new group when a section resumes on a page it already used', () => {
    // Pages are not unique per section: a section can start mid-sheet, so the same
    // number legitimately appears twice. The number labels a group, never keys it.
    const groups = groupByPage(
      [item('q1'), item('q2'), item('q3')],
      [page(0, ['q1', 'q3']), page(1, ['q2'], 'b1')],
    );
    expect(shape(groups)).toEqual([
      [1, ['q1']],
      [2, ['q2']],
      [1, ['q3']],
    ]);
  });
});

describe('dropping on an outline row (GitHub #4)', () => {
  // A row 30px tall at y = 100. Every drop used to land before the row, so the slot
  // after a page's last question — before the break that ends it — had no target.
  const over = (clientY: number) =>
    dropEdge({
      clientY,
      currentTarget: { getBoundingClientRect: () => ({ top: 100, height: 30 }) },
    } as unknown as Parameters<typeof dropEdge>[0]);

  it('lands before the row from its upper half and after it from its lower half', () => {
    expect(over(101)).toBe('before');
    expect(over(114)).toBe('before');
    expect(over(116)).toBe('after');
    expect(over(129)).toBe('after');
  });
});

describe('where the Content list draws a page break (k-0818, u-2169)', () => {
  const brk = (id: string) => ({ type: 'layout', id, element: { id, kind: 'pageBreak' } }) as unknown as Item;
  const divider = (id: string) => ({ type: 'layout', id, element: { id, kind: 'divider' } }) as unknown as Item;
  const ids = (list: Item[]) => list.map((i) => i.id);

  it('draws a measured break above the tab of the page it opened, out of the rows', () => {
    const items = [item('q1'), brk('b1'), item('q2'), divider('d1')];
    const { rows, aboveTab } = placeBreaks(items, [page(0, ['q1']), page(1, ['q2', 'd1'], 'b1')]);
    expect(ids(rows)).toEqual(['q1', 'q2', 'd1']);
    expect([...aboveTab]).toEqual(['b1']);
    // The group it heads is the one that names it, so the row lands right above that tab.
    expect(groupByPage(rows, [page(0, ['q1']), page(1, ['q2', 'd1'], 'b1')]).map((g) => g.breakId)).toEqual([undefined, 'b1']);
  });

  it('keeps every break of a run of them, each above its own (empty) page', () => {
    const pages = [page(0, ['q1']), page(1, [], 'b1'), page(2, ['q2'], 'b2')];
    const { rows, aboveTab } = placeBreaks([item('q1'), brk('b1'), brk('b2'), item('q2')], pages);
    expect(ids(rows)).toEqual(['q1', 'q2']);
    expect([...aboveTab]).toEqual(['b1', 'b2']);
    expect(groupByPage(rows, pages).map((g) => g.breakId)).toEqual([undefined, 'b1', 'b2']);
  });

  it('leaves a break the page has not measured yet in the rows, at its place', () => {
    const { rows, aboveTab } = placeBreaks([item('q1'), brk('b1'), item('q2')], []);
    expect(ids(rows)).toEqual(['q1', 'b1', 'q2']);
    expect(aboveTab.size).toBe(0);
  });

  it('draws nothing for a page that opened without a break element', () => {
    // An automatic break (a full sheet) or a question's own Start on a new page opens a
    // sheet with no `breakId`: there is no element, so there is no row.
    const { rows, aboveTab } = placeBreaks([item('q1'), item('q2')], [page(0, ['q1']), page(1, ['q2'])]);
    expect(ids(rows)).toEqual(['q1', 'q2']);
    expect(aboveTab.size).toBe(0);
  });
});
