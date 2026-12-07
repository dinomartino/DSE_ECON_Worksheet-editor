'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';

/** How long a resting mouse waits before the tip, and a still finger before it counts as a long-press. */
const HOVER_MS = 400;
const LONG_PRESS_MS = 500;
/** A finger that moves further than this is scrolling or dragging, not long-pressing. */
const PRESS_SLOP_PX = 10;

/**
 * A saved document's whole name, over its card or row on the start screen (k-0762, u-08p1).
 *
 * Papers from one school share their start, so even a name shortened in the middle can
 * leave the teacher asking which one this is. The tip says the name in full:
 *
 * - **Mouse:** resting on the card (cover or title) shows it, only when the name on the
 *   card is shortened (`cut`): a name already shown whole needs no tip.
 * - **Touch:** a long-press shows it, whether or not the name is shortened — the press
 *   asked. That press then does not open the document; a tap anywhere hides the tip.
 *
 * The ⋯ menu heads its items with the same name (`Menu` `heading`), the way in with no
 * hover and no long-press. The tip is drawn in a portal, fixed under the card (above it
 * near the window's bottom), so a list's rounded clip cannot cut it.
 */
export function useNameTip(cut: boolean) {
  const [shown, setShown] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const press = useRef<{ x: number; y: number } | null>(null);
  const longPressed = useRef(false);

  const clear = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }, []);
  useEffect(() => clear, [clear]);

  // A long-press tip stays until the next press anywhere.
  useEffect(() => {
    if (!shown) return;
    const hide = () => setShown(false);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide();
    };
    document.addEventListener('pointerdown', hide, true);
    window.addEventListener('scroll', hide, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('scroll', hide, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [shown]);

  const handlers = {
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || !cut) return;
      clear();
      timer.current = window.setTimeout(() => setShown(true), HOVER_MS);
    },
    onPointerLeave: (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      clear();
      setShown(false);
    },
    onPointerDown: (event: PointerEvent) => {
      clear();
      if (event.pointerType === 'mouse') {
        setShown(false);
        return;
      }
      longPressed.current = false;
      press.current = { x: event.clientX, y: event.clientY };
      timer.current = window.setTimeout(() => {
        longPressed.current = true;
        setShown(true);
      }, LONG_PRESS_MS);
    },
    onPointerMove: (event: PointerEvent) => {
      const at = press.current;
      if (!at || event.pointerType === 'mouse') return;
      if (Math.hypot(event.clientX - at.x, event.clientY - at.y) > PRESS_SLOP_PX) {
        clear();
        press.current = null;
      }
    },
    onPointerUp: () => {
      clear();
      press.current = null;
    },
    onPointerCancel: () => {
      clear();
      press.current = null;
    },
    // A long-press is not also a right-click menu (Android) or the press's click.
    onContextMenu: (event: MouseEvent) => {
      if (longPressed.current || press.current) event.preventDefault();
    },
    onClickCapture: (event: MouseEvent) => {
      if (!longPressed.current) return;
      longPressed.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };

  return { shown, handlers };
}

/** The tip itself: the whole name, under (or over) `anchor`, kept inside the window. */
export function NameTip({ text, anchor, shown }: { text: string; anchor: RefObject<HTMLElement | null>; shown: boolean }) {
  const tipRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const tip = tipRef.current;
    const box = anchor.current?.getBoundingClientRect();
    if (!shown || !tip || !box) return;
    const gap = 6;
    const margin = 8;
    const width = Math.min(Math.max(box.width, 224), 320, window.innerWidth - margin * 2);
    tip.style.width = `${width}px`;
    const left = Math.min(Math.max(box.left, margin), window.innerWidth - width - margin);
    const below = box.bottom + gap;
    const top = below + tip.offsetHeight > window.innerHeight - margin ? box.top - gap - tip.offsetHeight : below;
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(margin, top)}px`;
    tip.style.visibility = 'visible';
  }, [shown, text, anchor]);

  if (!shown) return null;
  return createPortal(
    <div
      ref={tipRef}
      role="tooltip"
      data-name-tip
      style={{ top: 0, left: 0, visibility: 'hidden' }}
      className="pointer-events-none fixed z-40 animate-pop-in break-words rounded-lg bg-ink px-2.5 py-1.5 text-[12.5px] font-medium leading-snug text-surface shadow-lg"
    >
      {text}
    </div>,
    document.body,
  );
}
