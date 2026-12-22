'use client';

import { useEffect, useMemo, useRef } from 'react';
import { thumbnailHtml, thumbnailPage } from '@/components/start/thumbnail';
import type { LanguageMode } from '@/model/types';
import { worksheetFromSettings, type WorksheetSettings } from '@/model/worksheetSettings';

/**
 * A small picture of the paper a saved set makes: its first page with no question on it, drawn
 * by the start screen's own card (`start/thumbnail.ts`), so the header, footer and watermark
 * sit where they will print. Inert, and laid out at page size in a shadow root, then scaled.
 */
export function SettingsThumb({
  settings,
  language,
  width,
}: {
  settings: WorksheetSettings;
  language: LanguageMode;
  width: number;
}) {
  const hostRef = useRef<HTMLSpanElement>(null);
  const worksheet = useMemo(() => worksheetFromSettings(settings), [settings]);
  const { widthPx, heightPx } = thumbnailPage(worksheet);

  useEffect(() => {
    let live = true;
    void thumbnailHtml(worksheet, language)
      .then((html) => {
        const host = hostRef.current;
        if (!live || !host) return;
        // The HTML carries no script (§ thumbnailHtml), and innerHTML never runs one.
        (host.shadowRoot ?? host.attachShadow({ mode: 'open' })).innerHTML = html;
      })
      // A set that will not draw keeps its blank sheet; it can still be picked.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [worksheet, language]);

  return (
    <span
      aria-hidden
      inert
      data-settings-thumb
      className="relative block shrink-0 overflow-hidden rounded-[2px] bg-[#ffffff] shadow-[0_1px_2px_rgba(0,0,0,0.16),0_3px_8px_rgba(0,0,0,0.10)] ring-1 ring-black/5"
      style={{ width, height: (width * heightPx) / widthPx }}
    >
      <span
        ref={hostRef}
        className="absolute left-0 top-0 block"
        style={{ width: widthPx, height: heightPx, transform: `scale(${width / widthPx})`, transformOrigin: '0 0' }}
      />
    </span>
  );
}
