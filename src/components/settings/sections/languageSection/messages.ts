import { defineMessages } from '@/i18n/catalogue';

export const LANGUAGE_MESSAGES = defineMessages({
  interface: { en: 'UI language', zh: '介面語言' },
  interfaceNote: {
    en: 'Buttons, menus and dialogs. Papers print the same in either.',
    zh: '按鈕、選單和對話框所用的語言。試卷不受影響。',
  },
  group: { en: 'UI language', zh: '介面語言' },
  papers: { en: 'Language of new papers', zh: '新試卷的語言' },
  papersNote: {
    en: 'New papers and imported questions start in this. Each paper can still be changed in Setup.',
    zh: '新試卷和匯入的題目以此開始。每份試卷仍可在「頁面設定」個別更改。',
  },
  papersGroup: { en: 'Language of new papers', zh: '新試卷的語言' },
  paperEn: { en: 'English only', zh: '只用英文' },
  paperZh: { en: '中文 only', zh: '只用中文' },
  paperBoth: { en: 'Bilingual', zh: '中英對照' },
});
