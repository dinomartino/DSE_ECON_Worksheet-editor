import { defineMessages } from '@/i18n/catalogue';

/** Each section's rail label, sub-line and heading line (the dialog resolves them). */
export const SECTION_MESSAGES = defineMessages({
  aiLabel: { en: 'AI', zh: 'AI' },
  aiHint: { en: 'Credits, your own key, your AI app', zh: '點數、自己的 API key、你的 AI 應用程式' },
  aiDescription: {
    en: 'Use AI with DSEcon Mentor credits or your own API key, or let the AI app you already pay for use Econ Studio.',
    zh: '用 DSEcon Mentor 點數或你自己的 API key 使用 AI；亦可讓你已付費的 AI 應用程式使用 Econ Studio。',
  },
  // A part of Language & terms (k-0765): its sub-heading and the line under it.
  termsLabel: { en: '中文 wording', zh: '中文用詞' },
  termsHint: { en: 'Your wording for EDB terms', zh: '你慣用的 EDB 譯法' },
  termsDescription: {
    en: 'Some terms are listed more than one way in the EDB glossary. Pick the one you write, or add your own.',
    zh: '教育局詞彙表為部分用語列出多於一種譯法。選擇你慣用的一種，或加入你自己的譯法。',
  },
  appearanceLabel:{ en: 'Appearance', zh: '外觀' },
  appearanceHint: { en: 'Colours of the editor', zh: '編輯器的顏色' },
  appearanceDescription: {
    en: 'The theme of the editor around the page: colours, corners and shadows. Worksheets always print black on white.',
    zh: '頁面周圍編輯器的主題：顏色、圓角和陰影。工作紙一律以白底黑字列印。',
  },
  // EN keeps 語言, so a teacher stuck in the wrong interface language still finds it.
  languageLabel: { en: 'Language & terms 語言', zh: '語言及用詞' },
  languageHint: { en: 'Menus, new papers, 中文 wording', zh: '介面、新試卷、中文用詞' },
  languageDescription: {
    en: 'The language of menus, the language new papers start in, and the 中文 wording used when translating and checking terms.',
    zh: '介面語言、新試卷的語言，以及翻譯和檢查用詞時採用的中文譯法。',
  },
  storageLabel: { en: 'Sync folder', zh: '同步資料夾' },
  // With Encrypted cloud (develop builds only, k-0857, PLAN § 1): the tab holds the three choices.
  storageCloudLabel: { en: 'Storage', zh: '儲存位置' },
  storageCloudHint: { en: 'Where your papers are kept', zh: '試卷儲存位置' },
  storageCloudDescription: {
    en: 'Your papers always stay on this computer. Keep one copy in your own cloud folder or in Encrypted cloud.',
    zh: '你的試卷一直保留在這部電腦。可以在自己的雲端資料夾或「加密雲端」多存一份副本。',
  },
  storageHint: { en: 'Same worksheets on two computers', zh: '兩部電腦用同一批工作紙' },
  storageDescription: {
    en: 'Keep your worksheets in a cloud folder to have them on your other computer too.',
    zh: '把工作紙存放在雲端資料夾，在另一部電腦也可使用。',
  },
});
