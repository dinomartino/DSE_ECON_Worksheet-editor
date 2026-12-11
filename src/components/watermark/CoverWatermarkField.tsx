'use client';

import { CheckField } from '@/components/ui';
import { useMessages } from '@/i18n/language';
import { coverWatermark, watermarkOf, withCoverWatermark } from '@/model/watermark';
import { useWorksheetStore } from '@/store/worksheetStore';
import { WATERMARK_MESSAGES } from './watermark.messages';

/**
 * The cover's own watermark switch (u-9mam): a mock paper's cover without the school logo
 * behind it, every other page keeping it. The same choice as the switch above the cover
 * sheet (`Watermark.cover`, k-0242), placed where a teacher looks for it: Setup → Page →
 * Watermark and Setup's Cover options. Shown only when the paper has a cover and a
 * watermark; stored only when it differs from the paper's switch (`withCoverWatermark`),
 * so a paper never touched here saves as before.
 */
export function CoverWatermarkField({ inCoverOptions = false }: { inCoverOptions?: boolean }) {
  const m = useMessages(WATERMARK_MESSAGES);
  const mark = useWorksheetStore((s) => watermarkOf(s.worksheet));
  const covered = useWorksheetStore((s) => Boolean(s.worksheet.cover));
  const updateWorksheet = useWorksheetStore((s) => s.updateWorksheet);
  if (!mark || !covered) return null;
  return (
    <div className="space-y-0.5" data-testid="cover-watermark-field">
      <CheckField
        // Under Page → Watermark the heading says what is printed; in Cover options it must.
        label={inCoverOptions ? m.watermarkOnCover : m.onCover}
        checked={coverWatermark(mark)}
        onChange={(on) => updateWorksheet({ watermark: withCoverWatermark(mark, on) })}
      />
      <p className="pl-6 text-[11px] text-ink-muted">{m.onCoverHint}</p>
    </div>
  );
}
