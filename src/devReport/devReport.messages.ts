import { defineMessages } from '@/i18n/catalogue';

/**
 * Export for troubleshooting's words (u-tu9w): develop builds only, never in front of a
 * teacher in a release build; English and Hong Kong 繁體中文 like every interface string.
 */
export const DEV_REPORT_MESSAGES = defineMessages({
  dev: { en: 'Dev', zh: '開發' },
  devTitle: { en: 'Only in a develop build: for fixing the editor, never in a release', zh: '只在開發版出現：用來修正編輯器，正式版不會有' },
  command: { en: 'Export for troubleshooting', zh: '匯出以供排解問題' },
  menuItem: { en: 'Export for troubleshooting (Dev)…', zh: '匯出以供排解問題（開發）…' },
  title: { en: 'Export for troubleshooting', zh: '匯出以供排解問題' },
  description: {
    en: 'One .zip an agent can read to find what went wrong: this worksheet, what is on screen, the recent actions and errors, the app build and this device.',
    zh: '一個 .zip，讓代理找出問題所在：這份工作紙、畫面上的狀態、最近的操作和錯誤、應用程式版本和這部裝置的資料。',
  },
  note: { en: 'What looks wrong', zh: '哪裏看來不對' },
  noteOptional: { en: '(optional)', zh: '（可選填）' },
  notePlaceholder: {
    en: 'What you did, what you expected, what you saw instead… (e.g. the answer table is not in the answer colour)',
    zh: '你做了甚麼、預期怎樣、實際看到甚麼……（例如：答案表格沒有用答案顏色）',
  },
  includes: {
    en: 'Included: the worksheet (pictures named, not copied), the editor state, the last 300 actions, errors and notices, version and device. No AI key or sign-in. Kept on this computer; nothing is sent.',
    zh: '包括：工作紙（圖片只記名稱，不複製）、編輯器狀態、最近 300 項操作、錯誤和通知、版本和裝置。不包括 AI 金鑰或登入資料。只儲存在這部電腦，不會傳送。',
  },
  shotNote: {
    en: 'The screenshot goes into the .zip as it is. Nothing is sent.',
    zh: '截圖會原樣放進 .zip，不會傳送。',
  },
  logged: { en: (n: number, problems: number) => `${n} action(s) logged so far, ${problems} error(s) or warning(s).`, zh: (n: number, problems: number) => `目前已記錄 ${n} 項操作，其中 ${problems} 項錯誤或警告。` },
  cancel: { en: 'Cancel', zh: '取消' },
  exportButton: { en: 'Export .zip', zh: '匯出 .zip' },
  exporting: { en: 'Exporting…', zh: '正在匯出……' },
  exported: {
    en: (name: string) => `Saved ${name}. Hand it to an agent to look into.`,
    zh: (name: string) => `已儲存 ${name}。可交給代理查看。`,
  },
  exportFailed: { en: 'The export could not be saved.', zh: '未能儲存匯出檔案。' },
});
