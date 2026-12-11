import { defineMessages } from '@/i18n/catalogue';

/** The watermark (k-0242): the toolbar button, Setup → Page, and Settings → Watermarks. */
export const WATERMARK_MESSAGES = defineMessages({
  // The toolbar's one-click button and its menu.
  button: { en: 'Watermark', zh: '浮水印' },
  turnOn: { en: 'Put the watermark on this paper', zh: '為此試卷加上浮水印' },
  turnOnNamed: {
    en: (name: string) => `Put the watermark on this paper: ${name}`,
    zh: (name: string) => `為此試卷加上浮水印：${name}`,
  },
  turnOff: { en: 'Take the watermark off this paper', zh: '移除此試卷的浮水印' },
  addFirst: { en: 'Add a watermark: a school logo or a line of text', zh: '加入浮水印：學校標誌或一行文字' },
  choose: { en: 'Choose a watermark', zh: '選擇浮水印' },
  noneOnPaper: { en: 'No watermark', zh: '不用浮水印' },
  adjust: { en: 'Faintness and size…', zh: '淡度及大小…' },
  manage: { en: 'Manage saved watermarks…', zh: '管理已儲存的浮水印…' },
  addNew: { en: 'Add a watermark…', zh: '加入浮水印…' },

  // Setup → Page.
  heading: { en: 'Watermark', zh: '浮水印' },
  fieldHint: {
    en: 'A faint picture behind every page: on screen, in print, PDF and Word. To leave it off one page, use the switch above that page.',
    zh: '每頁背後的淡色圖片：屏幕、列印、PDF 及 Word 都會顯示。如某頁不需要，可用該頁上方的開關關閉。',
  },
  printOnPages: { en: 'Print it on every page', zh: '在每頁列印' },
  pagesDiffer: {
    en: (n: number) => (n === 1 ? '1 page has its own setting.' : `${n} pages have their own setting.`),
    zh: (n: number) => `${n} 頁有自己的設定。`,
  },
  resetPages: { en: 'Same on every page', zh: '每頁相同' },
  // Setup → Page, and Setup's Cover options (u-9mam): the cover's own switch.
  onCover: { en: 'Print it on the cover', zh: '在封面列印' },
  // The same tick in Cover options, where nothing above says it is the watermark.
  watermarkOnCover: { en: 'Watermark on the cover', zh: '封面印上浮水印' },
  onCoverHint: {
    en: 'Only the cover. The other pages keep their own setting.',
    zh: '只影響封面，其他頁面不變。',
  },
  faintness: { en: 'Strength', zh: '深淺' },
  fitPlacement: { en: 'Auto', zh: '自動' },
  fitPlacementTitle: {
    en: 'Make it as large as fits inside the margins, in the middle of the page',
    zh: '在邊界內放到最大，並置於頁面中央',
  },
  centerPlacement: { en: 'Center', zh: '置中' },
  centerPlacementTitle: {
    en: 'Put it in the middle of the page, keeping its size',
    zh: '放到頁面正中央，保持原來大小',
  },
  placementHint: {
    en: 'To move it or change its size on the page, use Move or resize above a page.',
    zh: '如要在頁面上移動浮水印或調整大小，請按頁面上方的「移動或調整大小」。',
  },
  size: { en: 'Size', zh: '大小' },
  emptyLibrary: {
    en: 'No saved watermarks yet. Add a school logo or a line of text once and use it on any paper.',
    zh: '尚未儲存浮水印。加入一次學校標誌或文字，即可用於任何試卷。',
  },
  notInLibrary: {
    en: 'This paper’s watermark (no longer in your saved list)',
    zh: '此試卷的浮水印（已不在你的儲存清單）',
  },

  // Settings → Watermarks.
  sectionLabel: { en: 'Watermarks', zh: '浮水印' },
  sectionHint: { en: 'School logos and text for any paper', zh: '學校標誌及文字，任何試卷可用' },
  sectionDescription: {
    en: 'Save a logo or a line of text once, then put it on any paper. Changing this list never changes a paper you have already made.',
    zh: '儲存一次學校標誌或文字，之後任何試卷都可使用。更改這個清單不會影響已完成的試卷。',
  },
  addPicture: { en: 'Add a picture…', zh: '加入圖片…' },
  addPictureHint: { en: 'PNG, JPG or SVG, e.g. a school logo', zh: 'PNG、JPG 或 SVG，例如學校標誌' },
  addText: { en: 'Add text', zh: '加入文字' },
  textPlaceholder: { en: 'e.g. SAMPLE, or your school’s name', zh: '例如 樣本，或學校名稱' },
  textLabel: { en: 'Watermark text', zh: '浮水印文字' },
  direction: { en: 'Direction', zh: '方向' },
  diagonal: { en: 'Diagonal', zh: '斜向' },
  horizontal: { en: 'Across', zh: '橫向' },
  create: { en: 'Save', zh: '儲存' },
  cancel: { en: 'Cancel', zh: '取消' },
  name: { en: 'Name', zh: '名稱' },
  rename: { en: 'Rename', zh: '重新命名' },
  remove: { en: 'Delete', zh: '刪除' },
  removeNamed: {
    en: (name: string) => `Delete ${name}`,
    zh: (name: string) => `刪除${name}`,
  },
  lastUsed: { en: 'Used by the Watermark button', zh: '工具列「浮水印」按鈕會用這個' },
  useAsDefault: { en: 'Use for the Watermark button', zh: '設為「浮水印」按鈕所用' },
  untitled: { en: 'Watermark', zh: '浮水印' },
  unreadable: {
    en: 'That file could not be read as a picture. Try a PNG, JPG or SVG.',
    zh: '未能把此檔案讀取為圖片。請試用 PNG、JPG 或 SVG。',
  },
  full: {
    en: (n: number) => `You can save up to ${n} watermarks. Delete one to add another.`,
    zh: (n: number) => `最多可儲存 ${n} 個浮水印。請先刪除一個。`,
  },
  storageFull: {
    en: 'This computer’s storage for the app is full, so the watermark was not saved. Delete a saved watermark, or use a smaller picture.',
    zh: '這部電腦為本程式預留的儲存空間已滿，浮水印未能儲存。請刪除一個已儲存的浮水印，或使用較小的圖片。',
  },
});
