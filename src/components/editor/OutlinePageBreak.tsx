'use client';

import { CloseIcon, PageBreakIcon } from '@/components/ui/icons';
import { useMessages } from '@/i18n/language';
import { OUTLINE_MESSAGES } from './Outline.messages';
import { LAYOUT_KIND_MESSAGES } from './layoutKind.messages';

/** The smallest tap target on a touch screen, in pixels (Apple's 44 pt). */
export const ROW_TAP_PX = 44;

/**
 * A teacher's page break in the Content list (k-0818, u-2169).
 *
 * Drawn like its marker on the page (`PageBreakMarker`), not like a question: a dashed line
 * across the list with a small "Page break" chip and a ×, so the two read as one thing. It
 * sits where the break sits, between the last item of one page and the tab of the page it
 * opens.
 *
 * - The chip selects the break **on the page** (`onSelect`): the page selects it as its marker
 *   would, scrolls to it, and the sidebar follows the selection to its panel, as it does for a
 *   question row. Delete/Backspace then removes it through the page's own key.
 * - The × removes it in one step (one Undo brings it back).
 *
 * Only a `pageBreak` element gets one: a question's own *Start on a new page* and the automatic
 * breaks of a full sheet are not elements, so there is nothing to show or delete.
 */
export function OutlinePageBreak({
  breakId,
  selected,
  as: Tag = 'div',
  onSelect,
  onRemove,
}: {
  breakId: string;
  selected: boolean;
  /** `li` inside a list of rows; `div` between two page groups. */
  as?: 'li' | 'div';
  onSelect: () => void;
  onRemove: () => void;
}) {
  const m = useMessages(OUTLINE_MESSAGES);
  const kinds = useMessages(LAYOUT_KIND_MESSAGES);
  return (
    <Tag
      data-outline-page-break={breakId}
      data-selected={selected ? '' : undefined}
      // The chip starts where the rows' text does rather than in the middle: a list is read
      // from the left, and a sidebar cut short on a phone still shows it.
      className="relative flex items-center pl-5"
      style={{ minHeight: ROW_TAP_PX }}
    >
      <span
        aria-hidden
        className={`absolute inset-x-1 top-1/2 -translate-y-1/2 border-t-2 border-dashed transition-colors duration-150 ease-out-soft ${
          selected ? 'border-accent' : 'border-[#b9b2aa]'
        }`}
      />
      <span className="relative flex items-center">
        <button
          type="button"
          data-outline-page-break-select
          aria-pressed={selected}
          aria-label={m.pageBreakShow}
          title={m.pageBreakShow}
          onClick={onSelect}
          className="group flex cursor-pointer items-center rounded-full focus-visible:outline-none"
          style={{ minHeight: ROW_TAP_PX }}
        >
          <span
            className={`flex h-[24px] items-center gap-1.5 whitespace-nowrap rounded-full border pl-2.5 pr-8 text-[11px] font-medium leading-none shadow-sm transition-colors duration-150 ease-out-soft group-focus-visible:ring-2 group-focus-visible:ring-accent ${
              selected
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-[#cfc9c2] bg-surface-raised text-ink-muted group-hover:border-[#a9a29a] group-hover:text-ink'
            }`}
          >
            <PageBreakIcon size={13} />
            {kinds.pageBreak}
          </span>
        </button>
        <button
          type="button"
          data-outline-page-break-remove
          aria-label={m.removeBreak}
          title={m.removeBreak}
          onClick={onRemove}
          // Over the chip's right end; the button is the full 44 × 44 target.
          className="group/x absolute right-[-10px] top-1/2 flex -translate-y-1/2 cursor-pointer items-center justify-center rounded-full focus-visible:outline-none"
          style={{ width: ROW_TAP_PX, height: ROW_TAP_PX }}
        >
          <span
            className={`flex h-[20px] w-[20px] items-center justify-center rounded-full transition-colors duration-150 ease-out-soft group-hover/x:bg-[#e8e3dd] group-hover/x:text-ink group-focus-visible/x:ring-2 group-focus-visible/x:ring-accent ${
              selected ? 'text-accent' : 'text-ink-muted'
            }`}
          >
            <CloseIcon size={12} />
          </span>
        </button>
      </span>
    </Tag>
  );
}
