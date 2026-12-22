import { defineMessages } from '@/i18n/catalogue';

/** Saved worksheet settings (k-0998): the offer after an export, New worksheet's picker, Setup → Saved settings. */
export const SAVED_SETTINGS_MESSAGES = defineMessages({
  // The offer after an export.
  offerTitle: { en: 'Save this worksheet’s settings?', zh: '儲存這份工作紙的設定？' },
  offerBody: {
    en: 'Start the next worksheet with the same watermark, header, footer and layout.',
    zh: '下一份工作紙可直接使用相同的浮水印、頁首、頁尾及版面。',
  },
  name: { en: 'Name', zh: '名稱' },
  save: { en: 'Save settings', zh: '儲存設定' },
  dontAsk: { en: 'Don’t ask again', zh: '不再詢問' },
  offerOff: {
    en: 'You won’t be asked after an export. To turn it back on: Setup → Saved settings.',
    zh: '匯出後不會再詢問。如要重新開啟，請前往「頁面設定 → 已存設定」。',
  },
  savedAs: {
    en: (name: string) => `Saved as “${name}”. Choose it in New worksheet.`,
    zh: (name: string) => `已儲存為「${name}」，可在「新增工作紙」選用。`,
  },
  full: {
    en: (max: number) => `You have ${max} saved settings, the most there is room for. Delete one in Setup → Saved settings first.`,
    zh: (max: number) => `已有 ${max} 組已存設定，達到上限。請先在「頁面設定 → 已存設定」刪除一組。`,
  },
  storageFull: {
    en: 'There is no room left to save these settings on this computer. Delete a saved watermark or saved settings you no longer use, then try again.',
    zh: '這部電腦沒有足夠空間儲存這些設定。請刪除不再使用的浮水印或已存設定，然後再試。',
  },
  /** The name when the worksheet's own has nothing left without its topic. */
  fallbackName: { en: 'My worksheet settings', zh: '我的工作紙設定' },

  // New worksheet.
  startFrom: { en: 'Start with', zh: '開始方式' },
  startFromHint: {
    en: 'Your saved settings bring their watermark, header, footer and layout. No questions are copied.',
    zh: '已存設定會帶入浮水印、頁首、頁尾及版面，不會複製任何題目。',
  },
  standard: { en: 'Standard', zh: '標準' },
  standardHint: { en: 'Choose everything below', zh: '在下面自行選擇' },
  isDefault: { en: 'Default', zh: '預設' },
  untitled: { en: 'Untitled settings', zh: '未命名設定' },
  from: { en: (name: string) => `From “${name}”`, zh: (name: string) => `來自「${name}」` },
  changeLater: { en: 'You can change all of it later in Setup.', zh: '之後可在「頁面設定」更改。' },
  changing: { en: 'Words that change', zh: '每次不同的文字' },
  changingHint: {
    en: 'As they were on your last worksheet. Type this one’s topic, number or date.',
    zh: '沿用上一份工作紙的文字，請改為這份的課題、編號或日期。',
  },
  otherWords: { en: (n: number) => `Other words on the page (${n})`, zh: (n: number) => `頁面上的其他文字（${n}）` },

  // Where a word prints.
  place_title: { en: 'Title', zh: '標題' },
  place_instructions: { en: 'Instructions', zh: '作答指示' },
  place_titleBlock: { en: 'Title block', zh: '標題區' },
  place_header: { en: 'Header', zh: '頁首' },
  place_footer: { en: 'Footer', zh: '頁尾' },
  place_cover: { en: 'Cover', zh: '封面' },
  place_section: { en: 'Section heading', zh: '部分標題' },
  place_key: { en: 'Answer key', zh: '評卷參考' },
  sideEn: { en: 'English', zh: '英文' },
  sideZh: { en: '中文', zh: '中文' },

  // One line of what a set holds.
  kindClassroom: { en: 'Worksheet', zh: '工作紙' },
  kindPaper1: { en: 'Paper 1 mock', zh: 'Paper 1 Mock' },
  kindPaper2: { en: 'Paper 2 booklet', zh: 'Paper 2 試題答題簿' },
  hasWatermark: { en: 'Watermark', zh: '浮水印' },
  hasHeader: { en: 'Header', zh: '頁首' },
  hasFooter: { en: 'Footer', zh: '頁尾' },
  hasCover: { en: 'Cover', zh: '封面' },
  customMargins: { en: 'Custom margins', zh: '自訂邊界' },
  lineSpacing: { en: (times: string) => `${times} line spacing`, zh: (times: string) => `${times} 倍行距` },
  versions: { en: (n: number) => `${n} versions`, zh: (n: number) => `${n} 個版本` },
  separator: { en: ' · ', zh: ' · ' },

  // Setup → Saved settings.
  saveHeading: { en: 'Save this worksheet’s settings', zh: '儲存這份工作紙的設定' },
  saveHint: {
    en: 'Keeps how the worksheet looks: watermark, header, footer, page, fonts and spacing, numbering and section headings, versions, cover and answer key style. Questions, topics, classes and dates are not kept.',
    zh: '保留工作紙的外觀：浮水印、頁首、頁尾、頁面、字型及行距、題號及部分標題、版本、封面和評卷參考格式。題目、課題、班別及日期不會保留。',
  },
  alreadySaved: { en: (name: string) => `This worksheet already matches “${name}”.`, zh: (name: string) => `這份工作紙的設定與「${name}」相同。` },
  listHeading: { en: 'Your saved settings', zh: '你的已存設定' },
  empty: {
    en: 'Nothing saved yet. Save this worksheet’s settings above, and pick them the next time you make a worksheet.',
    zh: '暫未有已存設定。在上面儲存這份工作紙的設定，下次新增工作紙時便可選用。',
  },
  onThisComputer: {
    en: 'Saved on this computer only. They are not in backups, the sync folder or Encrypted cloud.',
    zh: '只儲存在這部電腦，不包括在備份、同步資料夾或加密雲端內。',
  },
  apply: { en: 'Use on this worksheet', zh: '套用到這份工作紙' },
  applyTitle: { en: 'Replaces this worksheet’s look with these settings. Your questions stay.', zh: '以這組設定取代這份工作紙的外觀，題目不變。' },
  applyNow: { en: 'Apply', zh: '套用' },
  applyHint: {
    en: 'Replaces this worksheet’s look with these settings. Your questions stay. Check these words first.',
    zh: '以這組設定取代這份工作紙的外觀，題目不變。套用前請檢查以下文字。',
  },
  keepsShape: {
    en: 'These came from another kind of paper, so this paper keeps its cover, page, title block, header, footer, instructions and text size.',
    zh: '這組設定來自另一類試卷，因此這份試卷會保留自己的封面、頁面、標題區、頁首、頁尾、作答指示及文字大小。',
  },
  applied: { en: (name: string) => `Applied “${name}”.`, zh: (name: string) => `已套用「${name}」。` },
  update: { en: 'Update', zh: '更新' },
  updateTitle: { en: 'Replaces what is saved here with this worksheet’s settings', zh: '以這份工作紙的設定取代這組已存設定' },
  updated: { en: (name: string) => `“${name}” now has this worksheet’s settings.`, zh: (name: string) => `「${name}」已更新為這份工作紙的設定。` },
  removeNamed: { en: (name: string) => `Delete “${name}”`, zh: (name: string) => `刪除「${name}」` },
  removed: { en: (name: string) => `Deleted “${name}”. Your worksheets are not changed.`, zh: (name: string) => `已刪除「${name}」，你的工作紙不受影響。` },
  undo: { en: 'Undo', zh: '復原' },
  cancel: { en: 'Cancel', zh: '取消' },
  makeDefault: { en: 'Start new worksheets with this', zh: '新增工作紙時預先選用' },
  offerSwitch: { en: 'After an export, offer to save new settings', zh: '匯出後，詢問是否儲存新的設定' },
});
