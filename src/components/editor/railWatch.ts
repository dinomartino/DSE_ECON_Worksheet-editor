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

/**
 * Calls `onSettle` once the preview's DOM under `root` has stopped changing for
 * `settleMs`, and once on start (the preview may already be settled when the rail
 * mounts, so no mutation is coming to trigger the first paint). Returns the stop
 * function.
 */
export function watchPreview(root: Node, settleMs: number, onSettle: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(onSettle, settleMs);
  });
  observer.observe(root, RAIL_WATCH);
  timer = setTimeout(onSettle, settleMs);
  return () => {
    observer.disconnect();
    clearTimeout(timer);
  };
}
