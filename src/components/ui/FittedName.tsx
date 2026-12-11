'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { elideName, sharedStart } from './elideName';

/**
 * A document's name in a box too small for it, shortened in the middle (k-0762).
 *
 * The box is laid out by its own classes (`block` width, or a parent's); this only picks
 * the text. It measures with an invisible copy of itself, so the font, size and weight are
 * the box's own, and measures again when the box is resized. Until measured, and wherever
 * there is no layout (server render, tests), it shows the whole name.
 *
 * - `lines` — 1 for a one-line row; 2 for a card's two-line name (pair it with
 *   `line-clamp-2` so nothing spills before the first measure).
 * - `others` — the teacher's other document names; where this one differs from the
 *   nearest is kept on screen ({@link sharedStart}).
 * - `titleWhenCut` — a tooltip with the full name, only when it is cut. Off where the
 *   control already carries one (or its own tip, `start/NameTip.tsx`).
 *
 * Assistive technology reads the full name: the shortened text is `aria-hidden`.
 */
export function FittedName({
  text,
  others,
  lines = 1,
  className = '',
  titleWhenCut = true,
  onCut,
}: {
  text: string;
  others?: readonly string[];
  lines?: 1 | 2;
  className?: string;
  titleWhenCut?: boolean;
  /** Told whether the name is shortened, after each measure (a hover tip shows only then). */
  onCut?: (cut: boolean) => void;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(text);
  const othersKey = others?.join('\n') ?? '';

  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    // Rebuilt from the key, so a new array holding the same names is no change.
    const names = othersKey ? othersKey.split('\n') : undefined;
    const fit = () => setShown(fitText(box, text, names, lines));
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    let width = box.clientWidth;
    const observer = new ResizeObserver(() => {
      if (box.clientWidth === width) return;
      width = box.clientWidth;
      fit();
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [text, othersKey, lines]);

  const cut = shown !== text;
  useEffect(() => {
    onCut?.(cut);
  }, [cut, onCut]);
  return (
    <span ref={ref} className={className} title={cut && titleWhenCut ? text : undefined}>
      {cut ? (
        <>
          <span className="sr-only">{text}</span>
          <span aria-hidden>{shown}</span>
        </>
      ) : (
        text
      )}
    </span>
  );
}

/** The text that fits `box`, measured with a hidden copy of it. */
function fitText(box: HTMLElement, text: string, others: readonly string[] | undefined, lines: 1 | 2): string {
  const width = box.clientWidth;
  // No layout (hidden, server, jsdom): keep the whole name rather than guess.
  if (width <= 0) return text;
  const style = getComputedStyle(box);
  const fontSize = parseFloat(style.fontSize) || 13;
  const lineHeight = parseFloat(style.lineHeight) || fontSize * 1.2;

  const probe = document.createElement('span');
  probe.setAttribute('aria-hidden', 'true');
  Object.assign(probe.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    visibility: 'hidden',
    pointerEvents: 'none',
    display: 'block',
    // Longhands: a computed `font` shorthand is empty in some engines.
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    fontStyle: style.fontStyle,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    wordBreak: style.wordBreak,
    overflowWrap: style.overflowWrap,
    whiteSpace: lines === 1 ? 'pre' : 'normal',
    width: lines === 1 ? 'max-content' : `${width}px`,
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(probe);
  try {
    const fits = (candidate: string) => {
      probe.textContent = candidate;
      return lines === 1
        ? probe.getBoundingClientRect().width <= width + 0.5
        : probe.getBoundingClientRect().height <= lineHeight * lines + 1;
    };
    return elideName(text, fits, { keepFrom: others ? sharedStart(text.trim(), others) : undefined });
  } finally {
    probe.remove();
  }
}
