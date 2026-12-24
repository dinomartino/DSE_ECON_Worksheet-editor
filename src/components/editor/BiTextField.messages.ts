import { defineMessages } from '@/i18n/catalogue';

/** The bilingual text field's own chrome; the AI fill's button and notes come from `translate/fieldFill`. */
export const BITEXT_MESSAGES = defineMessages({
  placeholderEn: { en: 'English…', zh: '英文…' },
  placeholderZh: { en: '中文…', zh: '中文…' },
  sideEn: { en: 'English', zh: '英文' },
  sideZh: { en: '中文', zh: '中文' },
  oneMissing: { en: 'One language is missing', zh: '缺少其中一種語言' },
  needsTranslation: { en: 'needs translation', zh: '需要翻譯' },
  otherEnglish: { en: 'check 中文', zh: '檢查中文欄' },
  otherEnglishTitle: {
    en: 'The 中文 box holds English that differs from the English box. Fill leaves it as it is.',
    zh: '中文欄的英文與英文欄不同。填寫功能不會更改此欄。',
  },
  swapped: { en: 'check languages', zh: '檢查中英文' },
  swappedTitle: {
    en: 'The English box holds Chinese and the 中文 box holds English. Fill leaves both as they are.',
    zh: '英文欄內是中文，中文欄內是英文。填寫功能不會更改這兩欄。',
  },
  filling: { en: 'Filling…', zh: '填寫中…' },
  inserted: { en: 'Inserted. Check it on the page.', zh: '已插入，請在頁面上檢查。' },
  loadFailed: {
    en: 'Couldn’t load translation. Check your connection and try again.',
    zh: '無法載入翻譯功能。請檢查網絡連線後再試。',
  },
});
