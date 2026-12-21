import type { LanguageMode } from '@/model/types';

/**
 * A Twin set's new worksheet (k-0983). The name prints on the paper, so it follows the paper's
 * language, not the interface's (the editor's rule for printed words); the teacher can change it.
 */
export function twinPaperName(language: LanguageMode): string {
  if (language === 'zh') return '變式題';
  if (language === 'en') return 'Twin set';
  return 'Twin set 變式題';
}
