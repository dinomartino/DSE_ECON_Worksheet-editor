import { defineMessages } from '@/i18n/catalogue';

/** Settings → Your AI app, and the connected chip (k-0759). Product names stay English. */
export const MCP_MESSAGES = defineMessages({
  label: { en: 'Your AI app', zh: '你的 AI 應用程式' },
  hint: { en: 'Claude, Gemini, ChatGPT', zh: 'Claude、Gemini、ChatGPT' },
  description: {
    en: 'Use the AI plan you already pay for. Your AI app reads and edits the open paper here; every change shows at once and ⌘Z (Ctrl+Z) undoes it.',
    zh: '使用你已付費的 AI 計劃。你的 AI 應用程式可讀取及修改這裏開啟的試卷；每項修改即時顯示，按 ⌘Z（Ctrl+Z）即可復原。',
  },
  desktopOnly: {
    en: 'Connecting your AI app works in the Econ Studio desktop app (Mac or Windows). A web page cannot accept connections from other apps.',
    zh: '連接 AI 應用程式只適用於 Econ Studio 桌面版（Mac 或 Windows）。網頁無法接受其他應用程式的連接。',
  },
  enable: { en: 'Let my AI app use Econ Studio', zh: '讓我的 AI 應用程式使用 Econ Studio' },
  enableNote: {
    en: 'Only apps on this computer can connect, and only while this is on. Nothing is sent to us.',
    zh: '只有這部電腦上的應用程式可以連接，而且只在開啟時。不會傳送任何資料給我們。',
  },
  statusOff: { en: 'Off', zh: '已關閉' },
  statusWaiting: { en: 'On · no AI app connected yet', zh: '已開啟 · 尚未有 AI 應用程式連接' },
  statusConnected: { en: (names: string) => `Connected: ${names}`, zh: (names: string) => `已連接：${names}` },
  otherWindow: {
    en: 'Another Econ Studio window is already connected to your AI app. Turn it off there first.',
    zh: '另一個 Econ Studio 視窗已連接你的 AI 應用程式。請先在那裏關閉。',
  },
  failed: { en: 'Could not start. Turn it off and on again.', zh: '未能啟動。請關閉後再開啟。' },
  connectHeading: { en: 'Connect an AI app', zh: '連接 AI 應用程式' },
  connectIntro: {
    en: 'Add this entry to your AI app, then restart it. Works with Claude Pro or Max, Google AI Pro (Antigravity) and ChatGPT Plus (Codex). Web chats cannot connect.',
    zh: '把以下項目加入你的 AI 應用程式，然後重新啟動它。適用於 Claude Pro 或 Max、Google AI Pro（Antigravity）及 ChatGPT Plus（Codex）。網頁版聊天無法連接。',
  },
  connectNeedsOn: { en: 'Turn on the switch above to see the steps.', zh: '請先開啟上方的開關以查看步驟。' },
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
  questionRef: { en: (n: number) => `Q${n}`, zh: (n: number) => `第 ${n} 題` },
  questionRange: { en: (a: number, b: number) => `Q${a}–Q${b}`, zh: (a: number, b: number) => `第 ${a}–${b} 題` },
  questionsCount: { en: (n: number) => `${n} questions`, zh: (n: number) => `${n} 題` },
  aText: { en: 'a text', zh: '一段文字' },
  connectedNotice: {
    en: (name: string) => `${name} is connected to Econ Studio. It can read and edit the open paper.`,
    zh: (name: string) => `${name} 已連接 Econ Studio，可讀取及修改開啟中的試卷。`,
  },
});
