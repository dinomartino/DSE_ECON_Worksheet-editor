import { defineMessages } from '@/i18n/catalogue';

/** Settings → AI → Your AI app, and the connected chip (k-0759). Product names stay English. */
export const MCP_MESSAGES = defineMessages({
  label: { en: 'Your AI app', zh: '你的 AI 應用程式' },
  description: {
    en: 'Use the AI plan you already pay for (Claude, Gemini or ChatGPT). Ask it to open, make or change a paper and it happens here; ⌘Z (Ctrl+Z) undoes any change.',
    zh: '使用你已付費的 AI 計劃（Claude、Gemini 或 ChatGPT）。你叫它開啟、建立或修改試卷，就會在這裏完成；按 ⌘Z（Ctrl+Z）可復原任何修改。',
  },
  desktopOnly: {
    en: 'Connecting your AI app works in the Econ Studio desktop app (Mac or Windows). A web page cannot accept connections from other apps.',
    zh: '連接 AI 應用程式只適用於 Econ Studio 桌面版（Mac 或 Windows）。網頁無法接受其他應用程式的連接。',
  },
  enable: { en: 'Let my AI app use Econ Studio', zh: '讓我的 AI 應用程式使用 Econ Studio' },
  enableNote: {
    en: 'Only apps on this computer can connect, and only while this is on. Your AI app can then also open Econ Studio when it is closed. Nothing is sent to us.',
    zh: '只有這部電腦上的應用程式可以連接，而且只限開啟期間。開啟後，即使 Econ Studio 已關閉，你的 AI 應用程式亦可把它開啟。不會傳送任何資料給我們。',
  },
  // Beside the switch (k-0765); "On ·" stays so a starting relay never reads as off (u-fs32).
  statusOff: { en: 'Off', zh: '已關閉' },
  statusStarting: { en: 'On · starting…', zh: '已開啟 · 正在啟動…' },
  statusWaiting: { en: 'On · no AI app connected yet', zh: '已開啟 · 尚未有 AI 應用程式連接' },
  statusConnected: { en: (names: string) => `Connected: ${names}`, zh: (names: string) => `已連接：${names}` },
  otherWindow: {
    en: 'Another Econ Studio window is already connected to your AI app. Turn it off there first.',
    zh: '另一個 Econ Studio 視窗已連接你的 AI 應用程式。請先在那裏關閉。',
  },
  failed: {
    en: 'On, but could not start. Turn it off and on again, or restart Econ Studio.',
    zh: '已開啟，但未能啟動。請關閉後再開啟，或重新啟動 Econ Studio。',
  },
  failedDetail: { en: (why: string) => `Reason: ${why}`, zh: (why: string) => `原因：${why}` },
  disconnectedNotice: {
    en: '“Let my AI app use Econ Studio” is now off in Settings → AI. Your AI app can no longer use or start Econ Studio.',
    zh: '「設定 → AI」中的「讓我的 AI 應用程式使用 Econ Studio」現已關閉。你的 AI 應用程式不能再使用或啟動 Econ Studio。',
  },
  turnOnAgain: { en: 'Turn on again', zh: '重新開啟' },
  connectHeading: { en: 'Connect an AI app', zh: '連接 AI 應用程式' },
  connectIntro: {
    en: 'Click Connect, then restart the AI app. Works with Claude Pro or Max, Google AI Pro (Antigravity) and ChatGPT Plus (Codex). Web chats cannot connect.',
    zh: '按「連接」，然後重新啟動該 AI 應用程式。適用於 Claude Pro 或 Max、Google AI Pro（Antigravity）及 ChatGPT Plus（Codex）。網頁版聊天無法連接。',
  },
  connectButton: { en: 'Connect', zh: '連接' },
  updateButton: { en: 'Update', zh: '更新' },
  working: { en: 'Working…', zh: '處理中…' },
  rowNotInstalled: { en: 'Not found on this computer', zh: '這部電腦上找不到' },
  rowAbsent: { en: 'Not connected', zh: '未連接' },
  rowConnected: { en: 'Connected. Restart the app if it is open.', zh: '已連接。如該應用程式已開啟，請重新啟動。' },
  rowOther: { en: 'Linked to another copy of Econ Studio', zh: '連結到另一個 Econ Studio' },
  rowOtherGone: { en: 'Linked to an old copy of Econ Studio that is gone', zh: '連結到已不存在的舊版 Econ Studio' },
  rowUnreadable: {
    en: 'Its settings file has a mistake, so Econ Studio left it alone. Add the entry by hand.',
    zh: '其設定檔有錯誤，Econ Studio 沒有修改它。請手動加入項目。',
  },
  refusedLocation: {
    en: 'Move Econ Studio to your Applications folder and open it from there first.',
    zh: '請先把 Econ Studio 移到「應用程式」資料夾，再從那裏開啟。',
  },
  refusedIo: { en: (detail: string) => `Could not change the file: ${detail}`, zh: (detail: string) => `未能修改檔案：${detail}` },
  backupNote: {
    en: (file: string) => `Before each change the old file is kept as ${file}.`,
    zh: (file: string) => `每次修改前，舊檔案會保留為 ${file}。`,
  },
  tryHeading: { en: 'Then ask your AI app', zh: '然後這樣問你的 AI 應用程式' },
  try1: { en: '“Open my S5 test and check its syllabus coverage.”', zh: '「開啟我的中五測驗，並檢查其課程覆蓋。」' },
  try2: { en: '“Add 3 MC questions on price elasticity.”', zh: '「加入 3 條有關需求價格彈性的 MC 題目。」' },
  try3: { en: '“Find past-paper questions on price ceilings.”', zh: '「找出有關價格上限的歷屆試題。」' },
  allowNote: {
    en: 'The first time, your AI app may ask you to allow each Econ Studio tool.',
    zh: '第一次使用時，你的 AI 應用程式可能會要求你允許每個 Econ Studio 工具。',
  },
  byHand: { en: 'Add it by hand', zh: '手動加入' },
  movedNotice: {
    en: (names: string) => `Econ Studio has moved, so its link in ${names} was updated. Restart the app to use it.`,
    zh: (names: string) => `Econ Studio 已移動位置，已更新 ${names} 中的連結。請重新啟動該應用程式。`,
  },
  /** Under the switch while it is off (k-0765): what turning it on gives. */
  connectNeedsOn: {
    en: 'Turn this on to connect Claude, Antigravity (Gemini) or Codex (ChatGPT).',
    zh: '開啟後，即可在這裏連接 Claude、Antigravity（Gemini）或 Codex（ChatGPT）。',
  },
  fileAt: { en: (file: string) => `File: ${file}`, zh: (file: string) => `檔案：${file}` },
  runLabel: { en: 'Run in Terminal', zh: '在終端機執行' },
  copy: { en: 'Copy', zh: '複製' },
  copied: { en: 'Copied', zh: '已複製' },
  chip: { en: (name: string) => `${name} connected`, zh: (name: string) => `已連接 ${name}` },
  disconnect: { en: 'Disconnect', zh: '中斷連接' },
  undo: { en: 'Undo', zh: '復原' },
  addedNotice: {
    en: (name: string, which: string) => `${name} added ${which}.`,
    zh: (name: string, which: string) => `${name} 加入了${which}。`,
  },
  editedNotice: {
    en: (name: string, where: string) => `${name} changed ${where}.`,
    zh: (name: string, where: string) => `${name} 修改了${where}。`,
  },
  topicsNotice: {
    en: (name: string, which: string) => `${name} changed the topics of ${which}.`,
    zh: (name: string, which: string) => `${name} 修改了${which}的課題。`,
  },
  scopeNotice: { en: (name: string) => `${name} changed the paper's topic scope.`, zh: (name: string) => `${name} 修改了試卷的課題範圍。` },
  coverageNotice: {
    en: (name: string, hit: number, of: number) => `${name} saved a syllabus coverage check: ${hit} of ${of} key points tested.`,
    zh: (name: string, hit: number, of: number) => `${name} 儲存了課程覆蓋檢查：涵蓋 ${of} 個重點中的 ${hit} 個。`,
  },
  diagramsNotice: {
    en: (name: string, which: string, n: number) => `${name} added ${n === 1 ? 'a diagram' : `${n} diagrams`} to ${which}.`,
    zh: (name: string, which: string, n: number) => `${name} 為${which}加入了 ${n} 個圖表。`,
  },
  // The AI app opened or made a paper (no Undo: the paper left is saved, on the home page).
  openedNotice: {
    en: (name: string, title: string) => `${name} opened “${title}”. The paper you had open is saved.`,
    zh: (name: string, title: string) => `${name} 開啟了「${title}」。你之前開啟的試卷已儲存。`,
  },
  createdNotice: {
    en: (name: string, title: string) => `${name} made a new paper, “${title}”, and opened it.`,
    zh: (name: string, title: string) => `${name} 建立並開啟了新試卷「${title}」。`,
  },
  questionRef: { en: (n: number) => `Q${n}`, zh: (n: number) => `第 ${n} 題` },
  questionRange: { en: (a: number, b: number) => `Q${a}–Q${b}`, zh: (a: number, b: number) => `第 ${a}–${b} 題` },
  questionsCount: { en: (n: number) => `${n} questions`, zh: (n: number) => `${n} 題` },
  aText: { en: 'a text', zh: '一段文字' },
  connectedNotice: {
    en: (name: string) => `${name} is connected to Econ Studio. It can open, make and edit your papers.`,
    zh: (name: string) => `${name} 已連接 Econ Studio，可開啟、建立及修改你的試卷。`,
  },
});
