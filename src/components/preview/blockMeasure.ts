/**
 * What the page-break probe reads *inside* a block, kept until the block changes (k-1131).
 *
 * The probe measures every block's height on each key press, and used to read every line of
 * every block with it: thousands of boxes in a long paper, for one block typed in. Heights
 * are still read for every block each time (they are what moves). The inside of a block is
 * read again only when it can have moved.
 */

/** A block's inside, in screen px. */
export interface BlockInside {
  /** The air it sheds when it leads a sheet (`[data-gap-carrier]`), before the block's height caps it. */
  lead: number;
  /** The bottom of each of its nodes from the item's own top, or nothing for a block that is no flow item. */
  tops?: number[];
  /** Per node, the repeated heading a table piece draws when it opens a sheet (0 = none). */
  leads?: number[];
}

/** Read a block's inside off the page. `scale` turns a computed margin (layout px) into screen px. */
export function readBlock(child: HTMLElement, scale: number): BlockInside {
  // What `.leads-sheet [data-gap-carrier]` removes when this block leads a sheet.
  let lead = 0;
  for (const carrier of Array.from(child.querySelectorAll<HTMLElement>('[data-gap-carrier]'))) {
    lead += (parseFloat(getComputedStyle(carrier).marginTop) || 0) * scale;
  }

  /*
   * The cumulative bottom of each of the block's nodes, measured from the block's
   * own top — the raw material for the split's candidate boundaries.
   *
   * Read off the item wrapper's DOM children, which are 1:1 with the IR nodes
   * because `ItemBody` maps one `NodeView` per node. Measured only here, in the
   * probe: the sheets render the *same* markup, but a block already split has only
   * part of it on each one, and measuring a piece cannot tell us where the whole
   * would have broken.
   */
  const item = child.firstElementChild?.matches?.('[data-question-id],[data-layout-id]')
    ? child.firstElementChild
    : child.querySelector('[data-question-id],[data-layout-id]');
  if (!item) return { lead };
  const top = item.getBoundingClientRect().top;
  const below = (element: Element) => Math.max(0, element.getBoundingClientRect().bottom - top);
  const tops: number[] = [];
  const leads: number[] = [];
  // Node views only: the box also holds screen chrome that is no node (the AI-made row
  // above it, the ✦ chip's anchor), which shifted every boundary by one (k-0977).
  for (const node of Array.from(item.children) as HTMLElement[]) {
    if (node.hasAttribute('data-item-chrome')) continue;
    /*
     * A table drawn from several row pieces is one element for several nodes
     * (`bodyEntries`): each piece ends at its last row's bottom, the last at the
     * element's own (its caption and closing blank line). A piece after the first
     * that opens a sheet draws the heading rows again, measured here as they print.
     */
    const counts = node.dataset.tablePieces?.split(',').map(Number);
    const table = counts ? node.querySelector<HTMLTableElement>('table[data-table-block]') : null;
    if (!counts || !table) {
      tops.push(below(node));
      leads.push(0);
      continue;
    }
    const heading = Number(node.dataset.headingRows ?? 0);
    const headingPx =
      heading > 0 && table.rows[heading - 1] && table.rows[0]
        ? table.rows[heading - 1].getBoundingClientRect().bottom - table.rows[0].getBoundingClientRect().top
        : 0;
    let row = 0;
    counts.forEach((count, index) => {
      row += count;
      const last = index === counts.length - 1;
      tops.push(last || !table.rows[row - 1] ? below(node) : below(table.rows[row - 1]));
      leads.push(index > 0 ? headingPx : 0);
    });
  }
  return { lead, tops, leads };
}

export interface BlockReader {
  probe: HTMLElement;
  /** The block's inside, read again only if it can have moved since it was last read. */
  read: (child: HTMLElement, rect: Pick<DOMRect, 'width' | 'height'>, scale: number) => BlockInside;
  /** Take note of every change made to the page so far. Call once before reading. */
  begin: () => void;
  stop: () => void;
}

/**
 * Everything outside a block that lays its text out: the style and classes of all it sits in
 * (the column's width, font and size; what print preview and the theme put on `<body>` and
 * `<html>`), and the screen.
 */
function surroundings(probe: HTMLElement): string {
  const parts: unknown[] = [probe.ownerDocument.defaultView?.devicePixelRatio];
  for (let element: HTMLElement | null = probe; element; element = element.parentElement) {
    parts.push(element.className, element.getAttribute('style'), element.lang);
  }
  return parts.join('|');
}

/**
 * Reads the blocks that are `probe`'s children, remembering each until something can have
 * moved what is inside it: any change to its markup (an observer, not a comparison of
 * documents: what is measured is what is drawn), its own size, `surroundings`, or a font
 * arriving.
 */
export function blockReader(probe: HTMLElement): BlockReader {
  let known = new WeakMap<Element, BlockInside & { width: number; height: number; scale: number }>();
  let around = '';

  const note = (records: MutationRecord[]) => {
    for (const { target } of records) {
      // The block it sits in. A node already taken out has none: its removal is a change of its
      // own, noted against the parent that is still here. `probe` itself: a block came or went,
      // and a new one is unknown anyway.
      let block: Node | null = target;
      while (block && block.parentNode !== probe) block = block.parentNode;
      if (block) known.delete(block as Element);
    }
  };
  const observer = new MutationObserver(note);
  observer.observe(probe, { subtree: true, childList: true, characterData: true, attributes: true });

  const forget = () => {
    known = new WeakMap();
  };
  const fonts = probe.ownerDocument.fonts as FontFaceSet | undefined;
  fonts?.addEventListener?.('loadingdone', forget);

  return {
    probe,
    begin: () => {
      note(observer.takeRecords());
      const now = surroundings(probe);
      if (now !== around) forget();
      around = now;
    },
    read: (child, { width, height }, scale) => {
      const was = known.get(child);
      if (was && was.width === width && was.height === height && was.scale === scale) return was;
      const inside = { ...readBlock(child, scale), width, height, scale };
      known.set(child, inside);
      return inside;
    },
    stop: () => {
      observer.disconnect();
      fonts?.removeEventListener?.('loadingdone', forget);
    },
  };
}
