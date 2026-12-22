/**
 * What the page rail watches on `#print-root` to know its thumbnails are stale.
 *
 * `attributes` is the one that is easy to drop and costly to miss (k-0845): a change that
 * only restyles a sheet — Between 2 lines → 3 lines rewrites a gap carrier's inline
 * `margin-top`, alignment flips a class, a diagram edit moves an SVG coordinate — adds
 * and removes no node and touches no text. Watching `childList` and `characterData`
 * alone, such a change refreshed the rail only when it also happened to reflow content
 * onto another sheet, so the *first* gap change (which reflowed) showed and the second
 * (which did not) left every card one step behind the page.
 *
 * Unfiltered on purpose: any attribute the preview writes is something the clone copies,
 * so a filter would be a list of what the thumbnail is allowed to be wrong about.
 * Selection and hover attributes also fire it; they cost one debounced re-clone and the
 * clone strips them anyway.
 */
export const RAIL_WATCH: MutationObserverInit = {
  subtree: true,
  childList: true,
  characterData: true,
  attributes: true,
};

/** The sheets that changed since the last settle, by `data-page-index`, or `'all'`. */
export type ChangedPages = ReadonlySet<number> | 'all';

/**
 * The sheet a changed node sits on. `undefined` for a change that belongs to no one sheet:
 * the stack itself (a page added or removed, the paper's size) or a node already taken out
 * of the page, whose place can no longer be asked.
 */
function pageOf(node: Node): number | undefined {
  const element = node.nodeType === 1 ? (node as Element) : node.parentElement;
  const index = element?.closest('[data-page-index]')?.getAttribute('data-page-index');
  return index ? Number(index) : undefined;
}

/**
 * Calls `onSettle` once the preview's DOM under `root` has stopped changing for
 * `settleMs`, naming the sheets that changed, and once on start with `'all'` (the preview
 * may already be settled when the rail mounts, so no mutation is coming to trigger the
 * first paint). Returns the stop function.
 *
 * Only the changed sheets are named because a clone is a copy of a whole sheet: re-cloning
 * every page of a long paper after each pause in typing froze it for up to half a second
 * (k-1018). A change that cannot be placed counts as every sheet, never as none.
 */
export function watchPreview(
  root: Node,
  settleMs: number,
  onSettle: (changed: ChangedPages) => void,
): () => void {
  let timer: ReturnType<typeof setTimeout>;
  let pages = new Set<number>();
  let everyPage = true;
  const settle = () => {
    const changed: ChangedPages = everyPage ? 'all' : pages;
    pages = new Set();
    everyPage = false;
    onSettle(changed);
  };
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (everyPage) break;
      const page = pageOf(record.target);
      if (page === undefined) everyPage = true;
      else pages.add(page);
    }
    clearTimeout(timer);
    timer = setTimeout(settle, settleMs);
  });
  observer.observe(root, RAIL_WATCH);
  timer = setTimeout(settle, settleMs);
  return () => {
    observer.disconnect();
    clearTimeout(timer);
  };
}

/** How many times each sheet's thumbnail has gone stale: `every` counts for all of them. */
export interface PageRevisions {
  every: number;
  pages: Readonly<Record<number, number>>;
}

export const NO_REVISIONS: PageRevisions = { every: 0, pages: {} };

export function bumpRevisions(revisions: PageRevisions, changed: ChangedPages): PageRevisions {
  if (changed === 'all') return { ...revisions, every: revisions.every + 1 };
  const pages = { ...revisions.pages };
  for (const page of changed) pages[page] = (pages[page] ?? 0) + 1;
  return { ...revisions, pages };
}

/** One sheet's count. Both parts only ever grow, so it moves exactly when the sheet goes stale. */
export function revisionOf(revisions: PageRevisions, page: number): number {
  return revisions.every + (revisions.pages[page] ?? 0);
}
