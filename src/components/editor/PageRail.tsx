'use client';

import { memo, useEffect, useRef, useState } from 'react';
import type { PageComposition } from '@/components/preview/Preview';
import { pageDimensions, pageSetupOf } from '@/model/page';
import { useWorksheetStore } from '@/store/worksheetStore';
import { ChevronRightIcon, TrashIcon } from '@/components/ui/icons';
import { useModalLayer } from '@/components/ui/modalLayer';
import { PageThumb } from './PageThumb';
import { NO_REVISIONS, bumpRevisions, revisionOf, watchPreview } from './railWatch';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { PAGE_RAIL_MESSAGES } from './shell.messages';

/**
 * The page rail: the one view organised the way the output is. Pages are derived, so
 * every action is expressed in flow ids — navigate scrolls, delete is `removeMany`,
 * reorder is `movePage`, receive lands the in-flight run at the card's end. Cards are
 * live thumbnails (scaled clones of the real sheets, `PageThumb`) — recognisability,
 * not legibility, is the point, with no third render pass.
 */

/**
 * How long the rail waits after the preview stops mutating before re-cloning.
 *
 * The thumbnails trail the page rather than tracking it keystroke by keystroke: a
 * re-clone during typing would copy the edited sheet's DOM on every character, and
 * a page rail that lags a fraction of a second behind the text is what every design
 * tool does. Structural changes (a new page) arrive through `pages` and are not
 * debounced by this.
 */
const THUMB_SETTLE_MS = 200;

/**
 * The rail's own width, and the card's within it.
 *
 * Kept as arithmetic rather than two independent numbers because they have to agree:
 * a card wider than the rail minus its padding is silently clipped, which reads as a
 * rendering bug rather than as a layout choice.
 *
 * Sized by what the thumbnail has to *show*, not by what fits. At the previous 104px
 * a sheet was 80px wide, so a band's three zones were about 26px each — a left field
 * and a centred one landed close enough together to read as one clump, even though
 * both sat at exactly the right fraction of the page. The rail's job is telling pages
 * apart, and a header's shape is one of the things that distinguishes them, so the
 * zones have to be far enough apart to look like zones.
 */
const RAIL_WIDTH_PX = 152;
const RAIL_PADDING_PX = 8;
const CARD_WIDTH_PX = RAIL_WIDTH_PX - RAIL_PADDING_PX * 2 - 8; // Leaves room for the scrollbar.

/** Memoised: it follows the page through `railWatch.ts`, so a key press gives it nothing to draw. */
export const PageRail = memo(function PageRail({
  pages,
  cover,
  activeIndex,
  draggingItemIds,
  onDropItemsOnPage,
  onToggle,
}: {
  pages: PageComposition[];
  /** Whether the preview draws a cover sheet (`hasCoverSheet`) — it gets a card too. */
  cover: boolean;
  /** The page currently scrolled into view, highlighted in the rail; -1 is the cover. */
  activeIndex: number;
  /**
   * The flow items currently being dragged on the page, if any. While this is set the
   * cards act as drop targets for *them* rather than as draggable pages.
   *
   * A run rather than one id, because a drag begun on a member of a multi-selection
   * carries the whole selection — the rail is a destination for whatever the page put
   * in flight, and it has no way to re-derive the selection itself.
   */
  draggingItemIds?: string[];
  /** Send those items to the end of the given page, in one commit. */
  onDropItemsOnPage?: (itemIds: string[], page: PageComposition) => void;
  /** Collapse the rail. */
  onToggle?: () => void;
}) {
  const m = useMessages(PAGE_RAIL_MESSAGES);
  const removeMany = useWorksheetStore((s) => s.removeMany);
  const movePage = useWorksheetStore((s) => s.movePage);

  const [dragIndex, setDragIndex] = useState<number | undefined>();
  const [dropEdge, setDropEdge] = useState<
    { index: number; position: 'before' | 'after' } | undefined
  >();
  // The card a dragged *question* is hovering over. Kept apart from `dropEdge`, which
  // means "insert the page here": dropping an item onto a card puts it on that page
  // rather than between two of them, so the two gestures need different feedback.
  const [itemOverIndex, setItemOverIndex] = useState<number | undefined>();

  // A question being dragged makes the rail a set of destinations rather than a set of
  // draggable pages — a question cannot be dropped *between* pages, only onto one.
  const receivingItem = Boolean(draggingItemIds?.length);
  // The page awaiting delete confirmation. Held by index because that is what the
  // dialog names ("Delete page 3?"); the ids are read at confirm time.
  const [confirming, setConfirming] = useState<number | undefined>();

  // Only the ratio matters, so the raw twips serve — and the card follows a paper or
  // orientation change for free, which a hard-coded A4 aspect would not.
  const cardHeight = useWorksheetStore((s) => {
    const { width, height } = pageDimensions(pageSetupOf(s.worksheet));
    return Math.round((CARD_WIDTH_PX * height) / width);
  });
  const devicePixelRatio = typeof window === 'undefined' ? 1 : window.devicePixelRatio;

  /*
   * Re-clone the thumbnails once the preview's DOM settles.
   *
   * The rail cannot re-clone from a React dependency, because the thing it mirrors is
   * the *output* of the preview's own layout — pagination runs in an effect there, so
   * by the time this component renders the sheets may not hold their final content
   * yet. Watching the DOM asks the only source that knows.
   *
   * Deliberately not scoped to `pages`: an edit that changes a heading rewrites a
   * sheet without changing the page composition at all, and keying on composition
   * alone is what would leave a retyped title missing from the rail.
   *
   * The watcher says which sheets changed, and only those cards re-clone (k-1018).
   */
  const [revisions, setRevisions] = useState(NO_REVISIONS);
  const listRef = useRef<HTMLDivElement>(null);

  // The highlight follows the preview's scroll (and a selection made down-page), so
  // the rail must keep the current card on screen — on a long document it otherwise
  // drifts off the rail while still claiming to mark where the reader is.
  useEffect(() => {
    listRef.current
      ?.querySelector('[aria-current="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  useEffect(() => {
    const root = document.getElementById('print-root');
    if (!root) return;
    // Attributes too (`RAIL_WATCH`, k-0845): a restyle in place adds no node.
    return watchPreview(root, THUMB_SETTLE_MS, (changed) => setRevisions((r) => bumpRevisions(r, changed)));
  }, []);

  // Scroll the real sheet into view. The preview owns the scroll container, so this
  // reaches for the sheet by its published index rather than trying to compute an
  // offset from page height — zoom, margins and the desk padding all affect that, and
  // the browser already knows how to do it correctly.
  const goToPage = (index: number) => {
    document
      .querySelector(`#print-root [data-page-index="${index}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const confirmTarget = confirming !== undefined ? pages[confirming] : undefined;

  /*
   * Can this card be acted on — dropped onto, dragged, deleted?
   *
   * `structuralOnly` alone used to answer it, which conflated two different sheets that
   * both lack flow ids: a masthead-only first page, which really is scenery, and a page
   * the teacher just added, which is empty precisely *because* it is waiting to be
   * filled. Refusing the second is refusing the only thing anyone does with a new page.
   */
  const isActionable = (page: PageComposition) =>
    !page.structuralOnly || Boolean(page.breakId);

  /*
   * Can this card *receive* a dragged run? A weaker test than `isActionable`.
   *
   * The first sheet is the exception the general rule cannot cover. It can never carry
   * a break — nothing precedes it — so once its content is dragged elsewhere it reads
   * as `structuralOnly` with no `breakId`, exactly like a masthead-only page, and
   * `isActionable` refuses it. That made emptying page 1 permanent: the items were
   * gone, the only route back was a card that no longer accepted drops, and the page
   * stayed blank with no way to say "put these here".
   *
   * Receiving needs no id to act on, because the destination is positional — the head
   * of the document — so page 0 always qualifies.
   */
  const canReceive = (page: PageComposition) => isActionable(page) || page.index === 0;

  return (
    <>
      <div
        className="group/page-rail flex shrink-0 flex-col border-r border-line bg-surface"
        style={{ width: RAIL_WIDTH_PX }}
        aria-label={m.pages}
      >
        <div className="flex items-center justify-between px-2 pb-1.5 pt-2.5">
          <p className="text-[9px] font-semibold uppercase tracking-[0.09em] text-ink-subtle">
            {m.pages}
          </p>
          <button
            type="button"
            aria-label={m.collapseAria}
            title={m.collapse}
            onClick={onToggle}
            className="flex cursor-pointer items-center justify-center rounded-md p-0.5 text-ink-muted opacity-0 transition-[background-color,color,opacity,transform,scale] duration-150 ease-out-soft hover:bg-surface-hover hover:text-ink focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.97] group-hover/page-rail:opacity-100 pointer-coarse:opacity-100"
          >
            <ChevronRightIcon size={12} className="rotate-180" />
          </button>
        </div>
        <div
          ref={listRef}
          className="scroll-slim min-h-0 flex-1 overflow-y-auto pb-3"
          style={{ paddingLeft: RAIL_PADDING_PX, paddingRight: RAIL_PADDING_PX }}
        >
          <ol className="flex flex-col items-center gap-2.5">
            {/*
              The cover, when there is one. A card so the sheet can be navigated to and
              recognised like any other — but not draggable and not deletable here: it
              is not in the flow (there is nothing to reorder it against), and removing
              it is a document-settings decision, not a rail gesture. The preview
              publishes it as sheet -1, which is also its clone selector.
            */}
            {cover && (
              <li className="relative">
                <button
                  type="button"
                  aria-current={activeIndex === -1}
                  aria-label={m.coverAria(activeIndex === -1)}
                  onClick={() => goToPage(-1)}
                  className={`group/page relative block cursor-pointer overflow-hidden rounded-[3px] border bg-white outline-2 transition-[border-color,outline-color,opacity,transform,scale] duration-150 ease-out-soft focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.98] ${
                    activeIndex === -1
                      ? 'border-accent outline-accent-soft'
                      : 'border-line outline-transparent hover:border-ink-subtle'
                  }`}
                  style={{ width: CARD_WIDTH_PX, height: cardHeight }}
                >
                  <PageThumb
                    pageIndex={-1}
                    width={CARD_WIDTH_PX}
                    height={cardHeight}
                    revision={revisionOf(revisions, -1)}
                    devicePixelRatio={devicePixelRatio}
                  />
                </button>
                <span
                  className={`mt-1 block text-center text-[10px] leading-none transition-colors duration-150 ease-out-soft ${
                    activeIndex === -1 ? 'font-semibold text-ink' : 'text-ink-subtle'
                  }`}
                >
                  {m.cover}
                </span>
              </li>
            )}
            {pages.map((page, index) => {
              const isActive = index === activeIndex;
              const isDragging = dragIndex === index;
              const edge = dropEdge?.index === index ? dropEdge.position : undefined;

              return (
                <li key={index} className="relative">
                  {/* The drop indicator sits on the edge the pointer is nearest, the
                      same rule the page's own drag follows. */}
                  {edge && (
                    <span
                      aria-hidden
                      className={`absolute left-0 right-0 z-10 h-0.5 rounded-full bg-accent ${
                        edge === 'before' ? '-top-1' : '-bottom-1'
                      }`}
                    />
                  )}
                  <button
                    type="button"
                    draggable={
                      pages.length > 1 && isActionable(page) && !receivingItem
                    }
                    aria-current={isActive}
                    aria-label={m.pageAria(index + 1, isActive)}
                    onClick={() => goToPage(index)}
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = 'move';
                      setDragIndex(index);
                    }}
                    onDragEnd={() => {
                      setDragIndex(undefined);
                      setDropEdge(undefined);
                    }}
                    onDragOver={(event) => {
                      // A question dragged in from the page: the whole card is one
                      // target, so there is no edge to pick.
                      if (receivingItem) {
                        if (!canReceive(page)) return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = 'move';
                        setItemOverIndex(index);
                        return;
                      }
                      if (dragIndex === undefined || dragIndex === index) return;
                      event.preventDefault();
                      const bounds = event.currentTarget.getBoundingClientRect();
                      setDropEdge({
                        index,
                        position:
                          event.clientY < bounds.top + bounds.height / 2
                            ? 'before'
                            : 'after',
                      });
                    }}
                    onDragLeave={() => {
                      setDropEdge(undefined);
                      setItemOverIndex(undefined);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (receivingItem) {
                        setItemOverIndex(undefined);
                        if (draggingItemIds?.length && canReceive(page)) {
                          onDropItemsOnPage?.(draggingItemIds, page);
                        }
                        return;
                      }
                      const from = dragIndex;
                      const position = dropEdge?.position ?? 'before';
                      setDragIndex(undefined);
                      setDropEdge(undefined);
                      if (from === undefined || from === index) return;
                      const source = pages[from];
                      const target = pages[index];
                      if (!source || !target) return;
                      movePage(source.flowIds, target.flowIds, position);
                    }}
                    // The current-page halo is an `outline`, not a box-shadow, so it can
                    // ease in with the border while the focus ring (a box-shadow) stays
                    // instant. The outline is always present and only its colour moves.
                    className={`group/page relative block cursor-pointer overflow-hidden rounded-[3px] border bg-white outline-2 transition-[border-color,outline-color,opacity,transform,scale] duration-150 ease-out-soft focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.98] ${
                      itemOverIndex === index
                        ? // The card the question would land on, called out clearly:
                          // the drop is invisible otherwise, since the rail shows a
                          // sketch rather than the item itself.
                          'border-accent outline-transparent ring-2 ring-accent'
                        : isActive
                          ? 'border-accent outline-accent-soft'
                          : 'border-line outline-transparent hover:border-ink-subtle'
                    } ${isDragging ? 'opacity-40' : ''} ${
                      receivingItem && canReceive(page) ? 'cursor-copy' : ''
                    }`}
                    style={{ width: CARD_WIDTH_PX, height: cardHeight }}
                  >
                    <PageThumb
                      pageIndex={index}
                      width={CARD_WIDTH_PX}
                      height={cardHeight}
                      revision={revisionOf(revisions, index)}
                      devicePixelRatio={devicePixelRatio}
                    />

                    {/* Deleting is destructive and permanent-feeling, so it stays
                        hidden until the page is hovered — the rail's resting state is
                        for navigating, not for editing. The only body page (beside a
                        cover) has no delete: it would empty the paper, not remove a page. */}
                    {pages.length > 1 && isActionable(page) && (
                      <span
                        role="button"
                        tabIndex={-1}
                        aria-label={m.deletePage(index + 1)}
                        title={m.deletePage(index + 1)}
                        onClick={(event) => {
                          event.stopPropagation();
                          setConfirming(index);
                        }}
                        className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-md bg-surface-raised/90 text-ink-subtle opacity-0 shadow-sm transition-[background-color,color,opacity] duration-150 ease-out-soft hover:bg-danger-soft hover:text-danger group-hover/page:opacity-100 pointer-coarse:opacity-100"
                      >
                        <TrashIcon size={11} />
                      </span>
                    )}
                  </button>
                  {/* The number sits under the card rather than on it: printed on the
                      sketch it would read as page content, which is the one thing the
                      sketch is trying to represent. */}
                  <span
                    className={`mt-1 block text-center text-[10px] leading-none tabular-nums transition-colors duration-150 ease-out-soft ${
                      isActive ? 'font-semibold text-ink' : 'text-ink-subtle'
                    }`}
                  >
                    {index + 1}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </div>

      {confirmTarget && (
        <ConfirmDelete
          pageNumber={confirming! + 1}
          // The page's own break is deleted with it but is not something the teacher
          // put on the page, so it does not count towards "3 items will be removed".
          itemCount={
            confirmTarget.flowIds.filter((id) => id !== confirmTarget.breakId).length
          }
          onCancel={() => setConfirming(undefined)}
          onConfirm={() => {
            removeMany(confirmTarget.flowIds);
            setConfirming(undefined);
          }}
        />
      )}
    </>
  );
});

/**
 * Confirmation for deleting a page.
 *
 * Deleting a page takes everything on it — this is the one action in the rail that
 * destroys content the teacher cannot see at the time they click, since the card is a
 * sketch. So it names the count, and the confirm button carries the destructive
 * weight rather than the dialog as a whole (§weight matches consequence).
 *
 * It is undoable like every other commit, which is why this is a confirmation rather
 * than a two-step gesture — but "you can undo it" is not a reason to make destroying
 * a page as easy as navigating to one.
 */
function ConfirmDelete({
  pageNumber,
  itemCount,
  onCancel,
  onConfirm,
}: {
  pageNumber: number;
  itemCount: number;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const m = useMessages(PAGE_RAIL_MESSAGES);
  const bilingual = useUiLanguage() === 'en';
  const confirmRef = useRef<HTMLButtonElement>(null);

  // A real modal: it claims the keyboard so Delete cannot reach the page underneath and
  // remove a selected question while the teacher is answering "delete this page?".
  useModalLayer();

  // Escape cancels and the confirm button takes focus, so the dialog is dismissable
  // and operable without the mouse that opened it.
  useEffect(() => {
    confirmRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-50 flex animate-scrim-in items-center justify-center bg-scrim-strong p-6"
      onClick={onCancel}
    >
      <div
        role="alertdialog"
        aria-modal
        aria-labelledby="delete-page-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-[340px] animate-dialog-in rounded-2xl border border-line bg-surface-raised p-5 shadow-2xl"
      >
        <h2 id="delete-page-title" className="text-[15px] font-semibold text-ink">
          {m.deleteTitle(pageNumber)}
        </h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-ink-muted">
          {m.itemsRemoved(itemCount)}
          {bilingual && (
            <>
              {' '}
              <span className="text-ink-subtle">此頁的所有內容將被刪除。</span>
            </>
          )}
        </p>
        <p className="mt-1 text-[12px] text-ink-subtle">{m.undoHint}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="cursor-pointer rounded-lg border border-line px-3 py-1.5 text-[13px] font-medium text-ink transition-[background-color,border-color,color,opacity,transform,scale] duration-150 ease-out-soft hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.97]"
          >
            {m.cancel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={onConfirm}
            className="cursor-pointer rounded-lg bg-danger px-3 py-1.5 text-[13px] font-semibold text-on-danger transition-[background-color,border-color,color,opacity,transform,scale] duration-150 ease-out-soft hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger active:scale-[0.97]"
          >
            {m.deleteButton}
          </button>
        </div>
      </div>
    </div>
  );
}
