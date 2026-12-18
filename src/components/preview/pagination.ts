/**
 * Packing the flow onto sheets.
 *
 * The measuring half of pagination has to live in the component — heights come from a
 * real layout, since font metrics, bilingual stacking and wrapping are the browser's to
 * decide. The *deciding* half does not, and it is where the rules that matter live: what
 * opens a page, which trailing page survives, and what each page is then named by.
 *
 * So it is pure and it is here. Everything below takes measured heights as an argument
 * and returns plain data, which is what lets the page-break rules be tested without a
 * DOM (§`pagination.test.ts`).
 */

import { MIN_LINES_CARRIED, MIN_LINES_WITH_WORDS, type WritingRoom } from './writingRoom';

/** One item in the printed flow, as the paginator sees it. */
export interface PackItem {
  key: string;
  /** Starts a new sheet at this point regardless of how much room is left. */
  forceBreak?: boolean;
  /**
   * The layout element id of the page break, when `forceBreak` is set.
   *
   * A break consumes no space on the page it opens, so once packed it leaves no trace
   * there — and a page with nothing else on it would be indistinguishable from one that
   * was never asked for. Carrying the id lets the opened page still be *named* in terms
   * the store understands, which is what both a drop onto it and a move of it need.
   */
  breakId?: string;
  /**
   * Opens a new sheet at this item unless it already leads one (`startOnNewPage`, § `sheetOpeners`).
   *
   * Unlike `forceBreak` the item is content, not a positioning instruction: it is placed on the
   * sheet it opens, and nobody's break owns that sheet (`openedBy` stays unset, `breakId` absent), so
   * the `.docx` writes the page start itself, at the end of the paragraph before, and drops the
   * item's boundary gap there as it does for any sheet the paginator opened. Idempotent: a sheet
   * that is empty, or that a manual break has just opened, is not opened again, so asking never
   * makes a blank page. Never applied to a continuation (`piece`); the head already opened it.
   */
  startsSheet?: boolean;
  /**
   * True for items whose `key` is not a flow id — the masthead, the teacher banner, the
   * instructions, a section heading. Marked at construction rather than inferred from
   * the key, because a prefix test (`heading-…`) would be one id collision away from
   * letting the page rail try to delete a section heading.
   */
  structural?: boolean;
  /**
   * A fill answer space: lands on the current sheet and consumes whatever room is left
   * of it (§3.2). Packed by intent rather than by measured height, because the height
   * is the *last-resolved* count — packing by it gave the system two stable states (on
   * this sheet at the remainder, or alone on the next at a full page), and which one a
   * document landed in depended on the count it happened to store.
   */
  fillsPage?: boolean;
  /**
   * Where this item is allowed to break, as node indices into its own IR array, and how
   * tall it is up to each one (§ *An item breaks where its keep chain allows*).
   *
   * Absent means atomic — the item packs whole. Present, consulted only when the item
   * does not fit the room left on its sheet.
   */
  breakPoints?: BreakPoint[];
  /**
   * Every node boundary, legal or not, measured like `breakPoints`. Used only for a piece
   * already leading a sheet that no legal boundary can fit: Word breaks a keep chain longer
   * than a page where the page ends, so the preview cuts it at the last node that fits
   * rather than letting it run off the paper (a Paper 1 question is one chain).
   */
  looseBreakPoints?: BreakPoint[];
  /**
   * The measured key of what this item gains when it opens a sheet: a table continued from
   * the sheet before draws its heading rows again there (`TableNode.headerRows`), as Word
   * repeats `w:tblHeader` rows. Charged only on the sheet the item leads.
   */
  leadKey?: string;
  /**
   * The same charge for an item whose continuation may open at several places: what a
   * piece starting at node `from` gains when it opens a sheet — a table's row piece draws
   * the table's heading rows again (`TableNode.headerRows`). Keyed by node index; absent
   * entries cost nothing.
   */
  leadAt?: Map<number, number>;
  /**
   * The item's last node keeps with the next one (`keepNext`): a heading, or a part whose
   * line Word holds against the next question's stem. Word moves that tail along when the
   * next item's first chain does not fit (§ `pullGluedTail`).
   */
  keepsWithNext?: boolean;
  /**
   * The question's writing rooms (`writingRooms`), each with the words it answers: the
   * paginator takes away the legal boundaries that would leave a question's words at the foot
   * of a sheet without its lines, or one line alone at the top of the next (§ `keepRooms`).
   */
  rooms?: WritingRoom[];
}

/**
 * One legal break inside an item: everything up to and including node `index` is `height`
 * px tall, measured from the item's own top.
 *
 * The candidates come from the IR's `keepNext` chain, not from the measured boxes — a
 * node that keeps with the next one is one Word will not break after either, which is
 * what makes the preview's chosen boundary a boundary the `.docx` also takes.
 */
export interface BreakPoint {
  index: number;
  height: number;
}

/**
 * A piece of an item that did not fit a page whole.
 *
 * `key` stays the item's own id so nothing downstream has to learn about fragments; the
 * range is what the sheet renders. `composePages` collapses consecutive fragments of one
 * id back to a single `flowIds` entry, so the page rail, drag/drop and the store keep
 * seeing one item — a fragment is a *rendering* of an item, never a thing in the model.
 */
export interface Fragment {
  /** First node of this piece (inclusive). */
  from: number;
  /** Last node of this piece (inclusive). */
  to: number;
  /** True for every piece after the first, so the sheet can suppress a repeat number. */
  continued: boolean;
}

export interface PackedPages<T extends PackItem> {
  pages: T[][];
  /** For each page, the id of the manual break that opened it, if one did. */
  openedBy: (string | undefined)[];
  /**
   * The piece of its item each *placement* renders, addressed `"<page>:<position>"`.
   *
   * Keyed by position rather than by the item, because a split item is placed twice and
   * the two placements render different ranges of the same object — a `Map` keyed on the
   * item could only remember one of them. Sparse: an item that packed whole has no entry,
   * which is every item in a document with nothing too tall in it.
   */
  fragments: Map<string, Fragment>;
}

/** The address of one placement in `PackedPages.pages`, for the `fragments` map. */
export function placementKey(page: number, position: number): string {
  return `${page}:${position}`;
}

/**
 * Split the flow across sheets.
 *
 * **An item is kept whole while it can be.** A question that merely runs over the
 * boundary moves to the next sheet intact — breaking one that would have fitted costs
 * the reader a page turn mid-question for nothing, and Word does the same.
 *
 * **An item taller than a whole page is broken at a node boundary**, because the
 * alternative is worse than a break: it used to get its own sheet and overflow off the
 * paper, and the part hanging past the edge printed over the footer and then was simply
 * not there. On the reference booklet's data-response question that silently lost the
 * final table and the essay instruction, and left the preview one sheet shorter than the
 * `.docx`, which had broken the question correctly all along.
 *
 * **An item that does not fit the room left is broken the way Word breaks it**: Word knows
 * no questions, only keep chains, so it fills the sheet up to the last legal boundary
 * (`breakPoints`) whose head fits, and moves the item whole only when its first chain does
 * not fit. A question whose stem fits under the previous one therefore starts on that
 * sheet in both backends. An item with no legal boundary (a Paper 1 question is one chain)
 * moves whole, and is only then cut if it is taller than a sheet.
 *
 * The break lands where the IR says it may: after a node whose `keepNext` is falsy
 * (`breakPoints`). That is the same chain Word reads, so the sheet the screen ends and
 * the page the export ends are the same one — on the reference question both break
 * before part (d).
 */
export function packPages<T extends PackItem>(
  items: T[],
  heights: Map<string, number>,
  contentHeightPx: number,
  /**
   * Each item's boundary gap: measured into its height, but dropped when it leads a sheet
   * (`.leads-sheet`; Word drops `w:before` at a page top too). Charging it there cost a
   * sheet its last line for a gap that never prints.
   */
  leadGaps?: Map<string, number>,
): PackedPages<T> {
  // Before the first measurement everything goes on page one. That renders a single
  // correct-looking page for one frame instead of flashing an empty one.
  if (heights.size === 0 || contentHeightPx <= 0) {
    return { pages: [items], openedBy: [undefined], fragments: new Map() };
  }

  const pages: T[][] = [[]];
  const openedBy: (string | undefined)[] = [undefined];
  const fragments = new Map<string, Fragment>();
  let used = 0;

  /*
   * A queue rather than a `for` loop, because a split puts work *back*: the tail of a
   * broken item is packed exactly like any other item, so it can be broken again — which
   * is what lets an item three pages tall cross three sheets without the loop knowing how
   * many pieces there will be.
   */
  const queue: { item: T; piece?: Fragment; glued?: boolean }[] = items.map((item) => {
    // A question's words keep with their writing room: every rule below reads the boundaries
    // that leaves (§ `keepRooms`), so splitting, moving and pulling all agree.
    const breakPoints = keepRooms(item, heights, contentHeightPx, leadGaps);
    return { item: breakPoints ? { ...item, breakPoints } : item };
  });

  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const { item, piece, glued } = queue[cursor];
    // A piece's height is what its own range measures, not the whole item's.
    const measured = piece
      ? pieceHeight(item, piece, heights, leadGaps)
      : (heights.get(item.key) ?? 0);
    const current = pages[pages.length - 1];

    /*
     * A break opens a page whenever the current one holds content *or* was itself
     * opened by a break.
     *
     * The second half is what makes two breaks in a row produce the blank page
     * between them, rather than the second one being absorbed by the first. Testing
     * only `current.length > 0` treated an already-empty page as room to reuse, so a
     * deliberate blank page silently collapsed — and, worse, the second break's id was
     * dropped, leaving that page unnamed and so unmovable and undeletable.
     */
    const openedAlready = openedBy[openedBy.length - 1] !== undefined;
    const mustBreak = item.forceBreak && (current.length > 0 || openedAlready);
    // Asked to start a sheet, and this one holds something: close it. An empty sheet (the very
    // top, or one a break just opened) already is what was asked for.
    const opensSheet = item.startsSheet === true && !piece && current.length > 0;
    // A fill item overflows only when its sheet is genuinely full — its measured
    // height is the count it resolved to *last* time, not a claim on this sheet.
    const overflows =
      current.length > 0 &&
      (item.fillsPage ? used >= contentHeightPx : used + measured > contentHeightPx);

    /*
     * Too tall for the room left: fill the sheet up to the last legal boundary whose head
     * fits, as Word does (it breaks after any paragraph not kept with the next). Only when
     * the item's first chain does not fit does it move to a fresh sheet **whole**, where
     * the rule below splits it again if it is taller than a sheet.
     */
    if (overflows && !opensSheet && !mustBreak && !item.forceBreak && !item.fillsPage) {
      // The head is not leading this sheet, so it pays its boundary gap, which the node
      // heights are measured from below (§ `leadGaps`).
      const room = contentHeightPx - used - (piece ? 0 : (leadGaps?.get(item.key) ?? 0));
      const split = splitItem(item, piece, heights, room, false);
      if (split) {
        const target = pages[pages.length - 1];
        fragments.set(placementKey(pages.length - 1, target.length), split.head);
        target.push(item);
        queue.splice(cursor + 1, 0, { item, piece: split.tail });
        pages.push([]);
        openedBy.push(undefined);
        used = 0;
        continue;
      }
    }

    /*
     * Moving to a fresh sheet: whatever on this one keeps with it goes too, as Word moves
     * a keep chain whole — a heading never strands at a sheet's foot, and a question's
     * last part travels with the next stem it is held against.
     */
    if (overflows && !opensSheet && !mustBreak && !item.forceBreak && !item.fillsPage && !glued) {
      const pulled = pullGluedTail(
        pages[pages.length - 1],
        pages.length - 1,
        fragments,
        heights,
        leadGaps,
        contentHeightPx - firstChainHeight(item, piece, heights, leadGaps),
      );
      if (pulled.length > 0) {
        pages.push([]);
        openedBy.push(undefined);
        used = 0;
        queue[cursor] = { item, piece, glued: true };
        queue.splice(cursor, 0, ...pulled);
        cursor -= 1;
        continue;
      }
    }

    if (mustBreak || overflows || opensSheet) {
      pages.push([]);
      openedBy.push(mustBreak ? item.breakId : undefined);
      used = 0;
    } else if (item.forceBreak) {
      // A break at the very top of a not-yet-attributed page does not open a *further*
      // one, but it is still what put this page here — record it so the sheet stays
      // addressable.
      openedBy[openedBy.length - 1] = item.breakId;
    }
    // A forced break is a positioning instruction, not content: it starts the new page
    // but must not occupy space on it.
    if (item.forceBreak) continue;

    // Leading its sheet, a whole item sheds its boundary gap (§ `leadGaps`).
    const height =
      !piece && pages[pages.length - 1].length === 0
        ? Math.max(0, measured - (leadGaps?.get(item.key) ?? 0))
        : measured;

    // Leading a sheet, a continued table draws its heading again (§ `leadKey`, `leadAt`).
    if (item.leadKey && pages[pages.length - 1].length === 0) {
      used += heights.get(item.leadKey) ?? 0;
    }
    if (piece && item.leadAt && pages[pages.length - 1].length === 0) {
      used += item.leadAt.get(piece.from) ?? 0;
    }

    /*
     * Taller than the room it has on the sheet it is now on — and, since anything that did
     * not fit was just moved, that sheet is one it has to itself. This is exactly the case
     * the old rule met by letting the item overflow off the paper. There is no room left to
     * gain by moving it again, so it breaks here or it is partly invisible.
     */
    if (!item.fillsPage && used + height > contentHeightPx) {
      const split = splitItem(item, piece, heights, contentHeightPx - used, true);
      if (split) {
        const target = pages[pages.length - 1];
        fragments.set(placementKey(pages.length - 1, target.length), split.head);
        target.push(item);
        queue.splice(cursor + 1, 0, { item, piece: split.tail });
        pages.push([]);
        openedBy.push(undefined);
        used = 0;
        continue;
      }
    }

    if (piece) fragments.set(placementKey(pages.length - 1, pages[pages.length - 1].length), piece);
    pages[pages.length - 1].push(item);
    // A fill ends its sheet: anything after it starts the next one, which is what
    // makes the resolution a single pass (§ resolveFillCounts).
    used = item.fillsPage ? contentHeightPx : used + height;
  }

  /*
   * A trailing empty page is kept when a manual break opened it, and dropped otherwise.
   *
   * The two cases look identical once packed — an empty last bucket — but they mean
   * opposite things. An *incidental* empty page is packing slack: the flow happened to
   * end exactly at a boundary, Word emits no sheet for it, and showing one would have
   * the preview disagree with the export about how long the document is.
   *
   * A page a teacher explicitly *added* is different. Adding "Page break" and seeing the
   * document not change is the preview reporting that the element was never inserted,
   * and the natural response is to add it again — so the flow ends up carrying several
   * breaks nobody wanted. The element exists in the model, the .docx will contain its
   * `w:br`, and the sheet is the only visible evidence of either, so it is shown. A
   * blank page in the middle was always kept, for the same reason.
   */
  while (pages.length > 1 && pages[pages.length - 1].length === 0) {
    if (openedBy[pages.length - 1]) break;
    pages.pop();
    openedBy.pop();
  }

  return pages.length > 0
    ? { pages, openedBy, fragments }
    : { pages: [[]], openedBy: [undefined], fragments };
}

/**
 * The boundaries a question may break at once its words keep with their writing room
 * (k-0977; § *A question keeps its words with its writing room*), or `undefined` when nothing
 * changes (no rooms, or nothing measured yet).
 *
 * Per unit (`writingRooms`: the words and the room they answer, the stem riding with the first):
 *
 * - **A unit one sheet can hold is never broken.** It fits the room left, or it moves whole to
 *   the next sheet, as an exam paper moves a question. So a question's words never sit at the
 *   foot of a sheet with its lines on the next, a single line never spills over alone, and
 *   adding a line can only keep a question where it is or move it on, never back.
 * - **A unit taller than a sheet** has to break, and breaks inside its room only: its words
 *   keep `MIN_LINES_WITH_WORDS` lines under them (the stem too, when those fit a sheet), and no
 *   break leaves fewer than `MIN_LINES_CARRIED` lines for the next sheet.
 *
 * Boundaries between units stay: an LQ still breaks between (a) and (b), or (i) and (ii), each
 * part keeping its own words with its own lines. Measured like every height here (`pieceHeight`).
 */
export function keepRooms<T extends PackItem>(
  item: T,
  heights: Map<string, number>,
  contentHeightPx: number,
  leadGaps?: Map<string, number>,
): BreakPoint[] | undefined {
  const rooms = item.rooms;
  const points = item.breakPoints;
  if (!rooms || rooms.length === 0 || !points || points.length === 0) return undefined;
  if (!item.looseBreakPoints?.length) return undefined;
  const tall = (from: number, to: number) =>
    pieceHeight(item, { from, to, continued: false }, heights, leadGaps) > contentHeightPx;
  // Breaks *after* these node indices are taken away, as inclusive ranges.
  const barred: Array<[number, number]> = [];
  for (const room of rooms) {
    if (!tall(room.start, room.end)) {
      barred.push([room.start, room.end - 1]);
      continue;
    }
    const head = Math.min(room.first + MIN_LINES_WITH_WORDS - 1, room.last);
    barred.push([tall(room.start, head) ? room.text : room.start, head - 1]);
    barred.push([Math.max(room.first, room.last - MIN_LINES_CARRIED + 1), room.last - 1]);
  }
  const kept = points.filter((point) => !barred.some(([from, to]) => point.index >= from && point.index <= to));
  return kept.length === points.length ? undefined : kept;
}

/**
 * How tall an item's first keep chain is, gap included: up to its first legal boundary,
 * or the whole of it when it has none.
 */
function firstChainHeight<T extends PackItem>(
  item: T,
  piece: Fragment | undefined,
  heights: Map<string, number>,
  leadGaps?: Map<string, number>,
): number {
  const whole = piece ? pieceHeight(item, piece, heights, leadGaps) : (heights.get(item.key) ?? 0);
  const from = piece?.from ?? 0;
  const first = (item.breakPoints ?? []).find((point) => point.index >= from && point.index < (piece?.to ?? Number.MAX_SAFE_INTEGER));
  if (!first) return whole;
  const before =
    from > 0 ? pieceHeight(item, { from: 0, to: from - 1, continued: false }, heights) : 0;
  return first.height - before + (piece ? 0 : (leadGaps?.get(item.key) ?? 0));
}

/**
 * Take off the end of a sheet what keeps with the item about to move past it.
 *
 * Walks back over placements whose last node keeps with the next (`keepsWithNext`). One
 * with a legal boundary inside it is split there and only its tail moves; one without
 * moves whole, and the walk goes on to the one before. Returns the pieces to pack at the
 * top of the next sheet, in order — or nothing, when the chain would not fit `room` there
 * (Word lets a chain longer than a page break) or would leave the sheet empty.
 *
 * Mutates `page` and `fragments` only when it returns something.
 */
function pullGluedTail<T extends PackItem>(
  page: T[],
  pageIndex: number,
  fragments: Map<string, Fragment>,
  heights: Map<string, number>,
  leadGaps: Map<string, number> | undefined,
  room: number,
): { item: T; piece?: Fragment }[] {
  const moved: { item: T; piece?: Fragment }[] = [];
  let left = room;
  let split: { position: number; head: Fragment } | undefined;
  let position = page.length - 1;
  for (; position >= 0; position -= 1) {
    const prev = page[position];
    if (!prev.keepsWithNext || prev.structural || prev.forceBreak || prev.fillsPage) break;
    const placed = fragments.get(placementKey(pageIndex, position));
    const from = placed?.from ?? 0;
    const to = placed?.to ?? Number.MAX_SAFE_INTEGER;
    const inside = (prev.breakPoints ?? []).filter((point) => point.index >= from && point.index < to);
    const boundary = inside[inside.length - 1];
    if (boundary) {
      const tail: Fragment = { from: boundary.index + 1, to, continued: true };
      const heading = prev.leadAt?.get(tail.from) ?? 0;
      if (pieceHeight(prev, tail, heights, leadGaps) + heading > left) return [];
      split = { position, head: { from, to: boundary.index, continued: placed?.continued ?? false } };
      moved.unshift({ item: prev, piece: tail });
      break;
    }
    // Moving the sheet's only content gains nothing: the next sheet is no roomier.
    if (position === 0) return [];
    const whole = placed
      ? pieceHeight(prev, placed, heights, leadGaps)
      : Math.max(0, (heights.get(prev.key) ?? 0) - (leadGaps?.get(prev.key) ?? 0));
    if (whole > left) return [];
    left -= whole;
    moved.unshift({ item: prev, piece: placed });
  }
  if (moved.length === 0) return [];

  // Commit: drop the whole placements off the sheet, and cut the split one.
  const keep = split ? split.position + 1 : position + 1;
  for (let at = keep; at < page.length; at += 1) fragments.delete(placementKey(pageIndex, at));
  page.length = keep;
  if (split) fragments.set(placementKey(pageIndex, split.position), split.head);
  return moved;
}

/**
 * How tall one piece of an item is.
 *
 * Read off the same cumulative `breakPoints` the split chose from, so a piece's height and
 * the boundary that produced it can never disagree: the piece from node `from` to node
 * `to` is the height at `to` less the height at `from - 1`. A tail whose end is the item's
 * last node measures to the item's own full height, which is the one number the probe
 * measured directly.
 */
function pieceHeight<T extends PackItem>(
  item: T,
  piece: Fragment,
  heights: Map<string, number>,
  /**
   * The item's boundary gap. The node heights are measured from below it, the item's
   * own height from above it, so a tail ending at the item's end subtracts it.
   */
  leadGaps?: Map<string, number>,
): number {
  const total = heights.get(item.key) ?? 0;
  // The loose points include every legal one, so a cut at either kind measures right.
  const points = item.looseBreakPoints?.length ? item.looseBreakPoints : item.breakPoints;
  if (!points || points.length === 0) return total;
  const upTo = (index: number) => {
    if (index < 0) return 0;
    let last = 0;
    for (const point of points) {
      if (point.index > index) break;
      last = point.height;
    }
    return last;
  };
  // `to` beyond the last break point means "to the end", whose height is the measured one.
  const lastPoint = points[points.length - 1];
  const end =
    piece.to >= lastPoint.index ? total - (leadGaps?.get(item.key) ?? 0) : upTo(piece.to);
  return Math.max(0, end - upTo(piece.from - 1));
}

/**
 * Break one item (or one piece of it) so that its head fits `room`.
 *
 * Returns `undefined` when there is nothing useful to do — no measured break points, or
 * no boundary that leaves both halves non-empty. The caller then falls back to the old
 * behaviour, so an item with no interior structure still behaves exactly as it always did.
 *
 * The candidate boundaries are the item's own `breakPoints`, which the preview derives
 * from `keepNext`: a node that keeps with the next is not offered, so a source panel's
 * label never strands from its frame and the break is one Word will take too. **The last
 * boundary that fits wins** — filling the sheet is what keeps the preview's page count
 * equal to the export's.
 *
 * `forced` is set only once the piece leads a sheet, so there is no more room to be had.
 * Then a chain no legal boundary can fit is cut at the last node that fits
 * (`looseBreakPoints`), as Word cuts a keep chain longer than a page; failing that, at
 * the **first** boundary anyway. That is the oversized-atom case — a source frame taller
 * than a page — and a frame cut across two sheets is at least a thing a teacher can see
 * and shorten, which content hanging off the paper is not. Unforced, only a legal
 * boundary that fits will do: otherwise the item moves whole.
 */
function splitItem<T extends PackItem>(
  item: T,
  piece: Fragment | undefined,
  heights: Map<string, number>,
  room: number,
  forced: boolean,
): { head: Fragment; tail: Fragment } | undefined {
  const from = piece?.from ?? 0;
  const to = piece?.to ?? Number.MAX_SAFE_INTEGER;
  // Boundaries strictly inside this piece: one at its own end would leave an empty tail.
  const within = (points: BreakPoint[] | undefined) =>
    (points ?? []).filter((point) => point.index >= from && point.index < to);
  const inside = within(item.breakPoints);
  const loose = forced ? within(item.looseBreakPoints) : [];
  if (inside.length === 0 && loose.length === 0) return undefined;

  const before =
    from > 0 ? pieceHeight(item, { from: 0, to: from - 1, continued: false }, heights) : 0;
  const lastFitting = (points: BreakPoint[]) =>
    points.filter((point) => point.height - before <= room).pop();

  const chosen = lastFitting(inside) ?? (forced ? (lastFitting(loose) ?? inside[0] ?? loose[0]) : undefined);
  if (!chosen) return undefined;

  return {
    head: { from, to: chosen.index, continued: piece?.continued ?? false },
    tail: { from: chosen.index + 1, to, continued: true },
  };
}

/**
 * One sheet, named by what is on it.
 *
 * `flowIds` holds only the ids the store can act on — questions, layout elements, and
 * the page's own break. Structural items are deliberately excluded: they are not flow
 * items, so they cannot be moved or deleted as page content, and including them would
 * have the rail hand the store ids it would silently fail to find.
 */
export interface PageComposition {
  index: number;
  flowIds: string[];
  /** True when nothing the teacher put on the sheet is a flow item. */
  structuralOnly: boolean;
  /**
   * The manual page break that opened this sheet, when one did.
   *
   * This is what makes a *deliberately added, still empty* page actionable. Such a page
   * has no content ids at all, so without it the rail could only treat it the way it
   * treats a masthead-only first page — as scenery — and the teacher's next move after
   * adding a page (putting something on it) would have nothing to aim at.
   */
  breakId?: string;
}

/**
 * Name each packed page in terms the store understands.
 *
 * **The break that opened a page belongs to that page.** It consumes no space, so the
 * paginator never packs it onto a sheet — but it is the element that puts the sheet
 * there, and leaving it out of `flowIds` made every page-level action operate on a
 * page's content while its own break stayed behind: dragging page 3 above page 2 moved
 * the questions and stranded the break, so the repagination that followed put them back
 * roughly where they started, and deleting a page removed its questions and left the
 * break, which then showed as a blank page appearing out of nowhere.
 *
 * It leads the list because it precedes the content in the flow, which is what keeps a
 * moved run reading in document order.
 */
export function composePages<T extends PackItem>({
  pages,
  openedBy,
  fragments,
}: PackedPages<T>): PageComposition[] {
  /*
   * A split item belongs to the page it *starts* on, and to that page only.
   *
   * Its id would otherwise appear on both sheets it crosses, and every page-level action
   * reads these lists as "the things on this page": the rail would offer to delete the
   * same question from two cards, a drag of page 2 would carry a question whose head is on
   * page 1, and `moveRunInFlow` would be handed the same id twice. The continuation is a
   * *rendering* of an item that lives on the previous sheet — there is nothing on this one
   * a teacher can act on separately, because the model holds one question either way.
   */
  return pages.map((pageItems, index) => {
    const contentIds = pageItems
      .filter((item, position) => {
        if (item.structural) return false;
        return !fragments.get(placementKey(index, position))?.continued;
      })
      .map((item) => item.key);
    const breakId = openedBy[index];
    return {
      index,
      flowIds: breakId ? [breakId, ...contentIds] : contentIds,
      structuralOnly: contentIds.length === 0,
      breakId,
    };
  });
}

/**
 * Where a sheet begins, in the IR: item `key`'s node `node` (an index into the nodes the
 * sheets draw, `pageNodes`; 0 is the whole item). The `.docx` puts a page break there
 * (§ `joinWithPageBreaks`), so Word's pages start where the preview's sheets do.
 */
export interface PageStart {
  key: string;
  node: number;
}

/**
 * Where an answer key's sheet begins: node `node` of its IR, or row `row` of that node
 * when the key breaks a table between rows (`keyUnits`).
 */
export interface KeyPageStart {
  node: number;
  row?: number;
}

/**
 * The sheets the `.docx` must open itself: every one but the first, except those a manual
 * page break opened (its own `w:br` is already in the file) and an empty one.
 */
export function pageStarts<T extends PackItem>({
  pages,
  openedBy,
  fragments,
}: PackedPages<T>): PageStart[] {
  const starts: PageStart[] = [];
  pages.forEach((page, index) => {
    if (index === 0 || openedBy[index] !== undefined || page.length === 0) return;
    starts.push({ key: page[0].key, node: fragments.get(placementKey(index, 0))?.from ?? 0 });
  });
  return starts;
}

/**
 * A stable key for a composition, for deciding whether to re-publish it.
 *
 * `breakId` is part of the key, not just the content ids: a page added at the end of the
 * document contributes no content at all, so keying on those alone would leave the rail
 * never told about the one page whose only identity *is* its break.
 */
export function compositionKey(pages: PageComposition[]): string {
  return pages.map((page) => `${page.breakId ?? ''}:${page.flowIds.join(',')}`).join('|');
}

/**
 * Where a run dropped on a page card should land, or `undefined` for "nothing to do".
 * The run (never one id — a drag on a multi-selection member carries the selection)
 * lands after the target page's last non-moving member; a card has no meaningful
 * "between". `undefined` when everything on the page is moving or the run already is
 * the tail, so an accidental release costs no undo entry. An empty page's own break
 * serves as the anchor.
 */
export function dropRunAnchor(
  itemIds: string[],
  page: Pick<PageComposition, 'flowIds' | 'breakId'>,
): string | undefined {
  if (itemIds.length === 0) return undefined;
  const moving = new Set(itemIds);

  const tail = page.flowIds.slice(-moving.size);
  if (tail.length === moving.size && tail.every((id) => moving.has(id))) return undefined;

  const staying = page.flowIds.filter((id) => !moving.has(id));
  const anchor = staying[staying.length - 1] ?? page.breakId;
  if (!anchor || moving.has(anchor)) return undefined;
  return anchor;
}

/**
 * Resolve every fill answer-space to the room left on its sheet.
 *
 * The paginator is the one place that knows the remaining height (§ the line count is
 * not authorable — it is "fill the page"), so this is where a fill element's count
 * becomes a number. Deliberately a **single pass over an already-packed layout** rather
 * than an iteration to a fixed point: a fill element absorbs its sheet's slack and
 * therefore *ends* the sheet, so resolving it never changes which sheet anything before
 * it landed on — and anything after it starts the next sheet whatever count is chosen.
 *
 * `fillPitchOf` names the fill items and their line pitch (px). The first fill on a
 * sheet takes all the slack; a second fill on the same sheet resolves to the floor —
 * there is no more room to share, and the floor keeps it visible enough to notice and
 * move (§`MIN_ANSWER_LINES`).
 *
 * The fill item's own measured height is excluded from "used": the element is being
 * re-sized, so its current size is not a claim on the page.
 *
 * `fragments` lets a sheet carrying a *piece* of a split item charge only that piece:
 * charging the whole item would have a fill share a sheet with a continuation and resolve
 * to a count much too small. Optional, so callers with nothing split pass nothing.
 */
export function resolveFillCounts<T extends PackItem>(
  pages: T[][],
  heights: Map<string, number>,
  contentHeightPx: number,
  fillPitchOf: (key: string) => number | undefined,
  minLines: number,
  fragments?: Map<string, Fragment>,
  /** As `packPages` takes it: a sheet's leading item does not pay its gap. */
  leadGaps?: Map<string, number>,
): Map<string, number> {
  const counts = new Map<string, number>();
  if (contentHeightPx <= 0) return counts;

  pages.forEach((page, pageIndex) => {
    const fills = page.filter((item) => fillPitchOf(item.key) !== undefined);
    if (fills.length === 0) return;

    const used = page.reduce((sum, item, position) => {
      if (fillPitchOf(item.key) !== undefined) return sum;
      const piece = fragments?.get(placementKey(pageIndex, position));
      if (piece) return sum + pieceHeight(item, piece, heights, leadGaps);
      const lead = position === 0 ? (leadGaps?.get(item.key) ?? 0) : 0;
      return sum + Math.max(0, (heights.get(item.key) ?? 0) - lead);
    }, 0);

    fills.forEach((item, index) => {
      const pitch = fillPitchOf(item.key)!;
      const room = contentHeightPx - used;
      const lines = index === 0 ? Math.floor(room / pitch) : minLines;
      counts.set(item.key, Math.max(minLines, lines));
    });
  });
  return counts;
}

/** A rectangle in viewport coordinates. */
export interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Whether a marquee box catches an item.
 *
 * The box catches what it **touches**, rather than only what it fully contains. Full
 * containment reads as unfriendly on a worksheet: page items span the whole text column,
 * so enclosing one means dragging from outside the left margin to outside the right, and
 * a sweep that clips the last question by two pixels silently drops it. Touching is what
 * a teacher means by "from here to here".
 *
 * Zero-area items — a collapsed spacer — still count, hence `>=` rather than `>`;
 * otherwise an element with no height could never be swept at all.
 *
 * Pure and here rather than inline in the sweep handler for the reason this whole module
 * exists: it is the *deciding* half of a gesture whose measuring half needs a real
 * layout, and the rule is worth testing without a DOM.
 */
export function marqueeCatches(box: Rect, item: Rect): boolean {
  return (
    item.left <= box.right &&
    item.right >= box.left &&
    item.top <= box.bottom &&
    item.bottom >= box.top
  );
}

/** Normalise a drag's two corners into a rectangle, whichever way it was drawn. */
export function marqueeBounds(drag: { x0: number; y0: number; x1: number; y1: number }): Rect {
  return {
    left: Math.min(drag.x0, drag.x1),
    right: Math.max(drag.x0, drag.x1),
    top: Math.min(drag.y0, drag.y1),
    bottom: Math.max(drag.y0, drag.y1),
  };
}
