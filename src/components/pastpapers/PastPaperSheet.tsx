'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { contentWidth, pageSetupOf } from '@/model/page';
import type { LanguageMode, Worksheet } from '@/model/types';
import type { PastPaperItem } from '@/pastpapers/pack';
import { pastPaperPreviewHtml } from './pastPaperPreview';

/** The smallest the paper is drawn; narrower cards reflow instead (as the 題庫 preview). */
const MIN_SCALE = 0.72;

/**
 * A card at most this wide (CSS px of the sheet's frame) draws the paper at its own type size
 * and reflows it: an iPhone, the editor's 400 px tab, an iPad in portrait or Split View
 * (design § 3.2 item 9). Shrinking a page to 72% there leaves ~10 px text on a phone.
 */
export const REFLOW_WIDTH = 420;

/**
 * How much the paper is scaled in a frame `width` wide, its text column `paperWidth` wide:
 * never up; down with the frame to keep the page's line breaks; and from `REFLOW_WIDTH` down
 * to it, back towards full size, so the text grows smoothly as the card narrows instead of
 * jumping, and below it the paper reflows at its own type size.
 */
export function sheetScale(width: number, paperWidth: number): number {
  if (!(width > 0) || !(paperWidth > 0)) return 0;
  const fit = Math.min(1, width / paperWidth);
  // 1 at REFLOW_WIDTH, easing to MIN_SCALE over the next 160 px.
  const floor = Math.min(1, Math.max(MIN_SCALE, 1 - ((width - REFLOW_WIDTH) / 160) * (1 - MIN_SCALE)));
  return Math.max(fit, floor);
}

/** The white paper's side padding (each side), compact or not. */
const padX = (compact: boolean) => (compact ? 14 : 28);

/**
 * The widest the sheet is worth drawing: the printed page's text column plus its padding.
 * Wider, the paper never grows (it keeps the page's line breaks), so a card capped here has
 * no empty band on the right (k-0546); narrower, it scales down, then reflows.
 */
export function pastPaperSheetWidth(doc: Worksheet, compact = false): number {
  return Math.ceil(contentWidth(pageSetupOf(doc)) / 15) + 2 * padX(compact);
}

/**
 * One past-paper question on white paper, drawn only once its card nears the viewport (a
 * topic holds up to ~70 questions, many with pictures). Laid out in a shadow root so the
 * app's reset never reaches the paper's typography. On-paper colours are literal hex.
 */
export function PastPaperSheet({
  item,
  doc,
  language,
  compact = false,
  eager = false,
  scheme = false,
}: {
  item: PastPaperItem;
  doc: Worksheet;
  language: LanguageMode;
  /** The editor tab's narrow cards: less padding. */
  compact?: boolean;
  /** Draw at once: the caller already mounts the sheet only near the screen. */
  eager?: boolean;
  /** A long question's Teacher version: answers and marking scheme under each part (`pastPaperPreviewHtml`). */
  scheme?: boolean;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  // Without IntersectionObserver (old engines, tests) every card draws at once.
  const [near, setNear] = useState(() => eager || typeof IntersectionObserver === 'undefined');
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || eager) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setNear(true);
        observer.disconnect();
      }
    }, { rootMargin: '600px 0px' });
    observer.observe(frame);
    return () => observer.disconnect();
  }, [eager]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => setWidth(entries[entries.length - 1]?.contentRect.width ?? 0));
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const preview = useMemo(() => {
    if (!near) return undefined;
    try {
      return pastPaperPreviewHtml(item, doc, language, { scheme });
    } catch {
      return undefined;
    }
  }, [near, item, doc, language, scheme]);

  const scale = preview ? sheetScale(width, preview.widthPx) : 0;
  const layoutWidth = preview && scale > 0 ? Math.min(preview.widthPx, width / scale) : 0;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    try {
      const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
      // innerHTML never runs scripts, and the clipboard HTML carries none.
      root.innerHTML = preview ? preview.html.replace(`width:${preview.widthPx}px;`, `width:${layoutWidth}px;`) : '';
      const sheet = root.querySelector<HTMLElement>('.sheet');
      if (!sheet || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => setHeight(sheet.offsetHeight));
      observer.observe(sheet);
      return () => observer.disconnect();
    } catch {
      // No shadow DOM: the sheet stays blank.
    }
  }, [preview, layoutWidth]);

  return (
    <div
      // A phone-width screen gives the paper the compact padding: the words get the room (item 9).
      className={`relative w-full ${compact ? 'px-[14px] py-3' : 'px-[14px] py-3 sm:px-7 sm:py-5'}`}
      style={{
        background: '#ffffff',
        boxShadow: '0 1px 4px rgba(40, 36, 30, 0.16), 0 0 0 1px rgba(40, 36, 30, 0.06)',
      }}
      data-pastpaper-sheet={scheme ? 'teacher' : 'student'}
    >
      <div ref={frameRef} style={{ height: preview ? height * scale : 96, position: 'relative' }}>
        <div
          ref={hostRef}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: layoutWidth,
            transform: `scale(${scale})`,
            transformOrigin: '0 0',
            visibility: scale > 0 ? 'visible' : 'hidden',
          }}
        />
      </div>
    </div>
  );
}
