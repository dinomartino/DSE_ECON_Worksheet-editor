import { PREVIEW_MESSAGES } from '@/components/preview/messages';
import { useMessages } from '@/i18n/language';
import type { LanguageMode } from '@/model/types';

/**
 * The faint word the editor draws where a diagram has no words yet in the paper's language
 * (k-0894, `model/diagramText.ts:withPlaceholders`): the page's own "加入中文" / "Add English",
 * in the interface language. Never printed.
 */
export function useDiagramPlaceholder(language: LanguageMode): string {
  const m = useMessages(PREVIEW_MESSAGES);
  return language === 'en' ? m.addEnglishShort : m.addChineseShort;
}
