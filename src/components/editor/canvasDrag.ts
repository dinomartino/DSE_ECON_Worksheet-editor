import { useEffect } from 'react';
import { gestureKey } from '@/components/ui/undoChord';

/**
 * One drag on a drawing canvas is one undo step (k-1007).
 *
 * The picture follows the pointer from a copy only the canvas holds; the block's owner
 * hears once, on release, whatever history it keeps (the worksheet store, a saved graph's,
 * a studio draft's). A drag that is cancelled, that changes nothing, or whose figure was
 * changed by something else meanwhile (an undo, an AI edit) is never saved.
 */
export interface CanvasDrag<T> {
  active: () => boolean;
  begin: (source: T) => void;
  move: (next: T) => void;
  /**
   * End the drag: what to save, or null when there is nothing to. `current` is the owner's
   * value now, `same` whether two values draw the same.
   */
  release: (current: T, same: (a: T, b: T) => boolean) => T | null;
  cancel: () => void;
}

/** What the canvas draws mid-drag, and the owner's value it was drawn over. */
export interface Held<T> {
  source: T;
  now: T;
}

export function createCanvasDrag<T>(show: (held: Held<T> | null) => void): CanvasDrag<T> {
  let held: Held<T> | null = null;
  const end = () => {
    const last = held;
    held = null;
    if (last) show(null);
    return last;
  };
  return {
    active: () => held !== null,
    begin: (source) => {
      held = { source, now: source };
    },
    move: (next) => {
      if (!held) return;
      held = { source: held.source, now: next };
      show(held);
    },
    release: (current, same) => {
      const last = end();
      return last && last.source === current && !same(last.source, last.now) ? last.now : null;
    },
    cancel: () => void end(),
  };
}

/**
 * How an edit joins the undo step before it: edits with the same run, close together, are
 * one step. A drag's run is its own, so two quick drags stay two steps.
 */
export const dragRun = (id: string) => `drag:${id}`;
/** Arrow-key nudges of one selection: holding a key, or tapping it quickly, is one step. */
export const nudgeRun = (blockId: string, handles: readonly unknown[]) => `nudge:${blockId}:${JSON.stringify(handles)}`;

/**
 * Esc and undo/redo while a drag is live: Esc cancels it; undo is swallowed, since it would
 * change the figure under the pointer. Capture phase, so neither the canvas's own Esc (which
 * can close it) nor the editor's ⌘Z runs. Listens only while dragging.
 */
export function useCanvasDragKeys(live: boolean, cancel: () => void): void {
  useEffect(() => {
    if (!live) return;
    const onKey = (event: KeyboardEvent) => {
      const action = gestureKey(event);
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      if (action === 'cancel') cancel();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [live, cancel]);
}
