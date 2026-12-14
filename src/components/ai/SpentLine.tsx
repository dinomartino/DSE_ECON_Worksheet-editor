'use client';

import { spentRounded } from '@/ai/spent';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { AI_UI_MESSAGES } from './messages';

/** "7.2" / "38": a receipt's credits as the footer says them, in the interface language's digits. */
export function spentWords(credits: number, lang: string): string {
  return new Intl.NumberFormat(lang.startsWith('zh') ? 'zh-HK' : 'en-HK', { maximumFractionDigits: 1 }).format(spentRounded(credits));
}

/**
 * A reply's footer: what it actually cost (k-0876 step 4, DESIGN.md § 4), from DSEcon Mentor's
 * receipts. Nothing on an own key (no receipts) or when nothing was charged. `onBar`: the same
 * words on the dark AI bar, for a run of New explanation or Improve wording (k-0907).
 */
export function SpentLine({ credits, className = '', onBar = false }: { credits?: number; className?: string; onBar?: boolean }) {
  const m = useMessages(AI_UI_MESSAGES);
  const lang = useUiLanguage();
  if (!credits || credits <= 0) return null;
  if (onBar) {
    return (
      <span className={`shrink-0 text-[11.5px] tabular-nums text-on-cta/70 ${className}`} title={m.spentTitle} data-spent={spentRounded(credits)}>
        {m.spent(spentWords(credits, lang))}
      </span>
    );
  }
  return (
    <p className={`text-[11.5px] leading-snug text-ink-subtle ${className}`} title={m.spentTitle} data-spent={spentRounded(credits)}>
      {m.spent(spentWords(credits, lang))}
    </p>
  );
}
