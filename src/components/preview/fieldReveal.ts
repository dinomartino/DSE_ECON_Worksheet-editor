import { useEffect, useState, type RefObject } from 'react';
import { useWorksheetStore } from '@/store/worksheetStore';
import { OPEN_FIELD_EVENT } from './InlineEditable';

/**
 * The page's half of a panel row's address to a field it does not draw (u-mezw).
 *
 * An empty answer or marking point prints nothing, so the page draws its line only while
 * it is engaged (`Preview.tsx:answerField`). A panel row naming it finds nothing to scroll
 * to and asks for it instead (`fieldRevealRequest`, from `panelRows.tsx:scrollPageTo`):
 * this page takes the request, draws the line (the key it returns goes to
 * `EditContext.revealedTarget`), then scrolls to it and opens it to type in. Enter's new
 * marking point asks the same way, so its line is drawn for the caret (`fieldEnter.ts`).
 * Once anything is selected, the selection decides what is engaged and the key is dropped.
 */
export function useFieldReveal(
  enabled: boolean,
  containerRef: RefObject<HTMLElement | null>,
  selection: unknown,
): string | undefined {
  // The key, and the selection it was asked for under (§ the lapse below).
  const [revealed, setRevealed] = useState<{ key: string; under: unknown } | undefined>();

  useEffect(() => {
    // A request is for the page the teacher sees, never a hidden measuring copy.
    if (!enabled) return;
    const take = (key: string | undefined) => {
      if (!key) return;
      useWorksheetStore.getState().requestFieldReveal(undefined);
      setRevealed({ key, under: selection });
      // Once the line is drawn and laid out.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          // Already opened by whoever asked (Enter's new point opens itself, at its start).
          if (useWorksheetStore.getState().selectedTargetKey === key) return;
          const line = containerRef.current?.querySelector(`[data-page-target="${CSS.escape(key)}"]`);
          if (!line) return;
          line.scrollIntoView({ behavior: 'smooth', block: 'center' });
          line
            .querySelector('[data-field-key][role="textbox"]')
            ?.dispatchEvent(new CustomEvent(OPEN_FIELD_EVENT, { detail: { at: 'end' } }));
        }),
      );
    };
    take(useWorksheetStore.getState().fieldRevealRequest);
    return useWorksheetStore.subscribe((state, previous) => {
      if (state.fieldRevealRequest !== previous.fieldRevealRequest) take(state.fieldRevealRequest);
    });
  }, [enabled, containerRef, selection]);

  /*
   * Lapses once something else is selected (the field it opened, usually, which then keeps
   * itself drawn). Not on a selection merely cleared: Enter's commit clears the old point's
   * selection before the new point's field opens. Adjusted while rendering, React's pattern
   * for state that follows a prop.
   */
  const lapsed = revealed !== undefined && selection !== undefined && selection !== revealed.under;
  if (lapsed) setRevealed(undefined);
  return lapsed ? undefined : revealed?.key;
}
