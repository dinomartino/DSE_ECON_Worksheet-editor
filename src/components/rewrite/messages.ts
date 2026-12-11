import { defineMessages } from '@/i18n/catalogue';

/**
 * ✦ Rewrite question (k-0687): the ✦ Write chat's target, thread and cards (k-0827 step 4; a dialog before) and the
 * warnings the engine (`src/rewrite/`) reports by code. Terms as `docs/design/ui-language.md`:
 * 題目, 分題, 選項, 答案, 評分準則.
 */
export const REWRITE_MESSAGES = defineMessages({
  modeLabel: { en: 'How?', zh: '怎樣改寫？' },
  focus: { en: 'Change the focus', zh: '改變考核重點' },
  reword: { en: 'Reword', zh: '換個說法' },
  rewordHelp: {
    en: 'Same meaning, numbers and answer, in other words.',
    zh: '意思、數字及答案不變，用另一種說法。',
  },
  focusLabel: { en: 'What should it focus on?', zh: '要考核甚麼？' },
  focusShort: { en: 'Say in a few words what to focus on.', zh: '請用幾個字說明要考核甚麼。' },
  keeps: {
    en: 'EDB terms and your chosen wordings are kept. Nothing changes until you accept.',
    zh: '會保留 EDB 用詞及你選定的字眼。你接受前不會更改任何內容。',
  },
  kindMc: { en: 'MC', zh: 'MC' },
  kindLq: { en: 'LQ', zh: 'LQ' },
  running: { en: (done: number, total: number) => (total > 1 ? `Rewriting… ${done} of ${total}` : 'Rewriting…'), zh: (done: number, total: number) => (total > 1 ? `正在改寫…… ${done} / ${total}` : '正在改寫……') },
  stop: { en: 'Stop', zh: '停止' },

  original: { en: 'Original', zh: '原題' },
  rewritten: { en: 'Rewritten', zh: '改寫後' },
  stem: { en: 'Stem', zh: '題幹' },
  option: { en: (letter: string) => `Option ${letter}`, zh: (letter: string) => `選項 ${letter}` },
  statement: { en: (n: string) => `Statement ${n}`, zh: (n: string) => `陳述 ${n}` },
  english: { en: 'English', zh: '英文' },
  chinese: { en: '中文', zh: '中文' },
  accept: { en: 'Accept', zh: '接受' },
  tryAgain: { en: 'Try again', zh: '再試一次' },
  keepOriginal: { en: 'Keep original', zh: '保留原題' },
  acceptAll: { en: (n: number) => `Accept all ${n}`, zh: (n: number) => `全部接受（${n} 條）` },
  accepted: { en: 'Accepted', zh: '已接受' },
  acceptedNotice: { en: (where: string) => `${where} rewritten.`, zh: (where: string) => `已改寫${where}。` },
  acceptedMany: { en: (n: number) => `${n} questions rewritten.`, zh: (n: number) => `已改寫 ${n} 條題目。` },
  undo: { en: 'Undo', zh: '復原' },
  undone: { en: 'Back to the original', zh: '已還原為原題' },
  kept: { en: 'Original kept', zh: '已保留原題' },
  stale: {
    en: 'This question changed since it was sent, so nothing was written. Try again to rewrite it as it is now.',
    zh: '題目在傳送後已有改動，因此沒有寫入任何內容。請按「再試一次」按現時的題目改寫。',
  },
  unchanged: { en: 'The AI kept this question as it is.', zh: 'AI 保留了這條題目原樣。' },
  failed: { en: 'This question could not be rewritten. Try again.', zh: '未能改寫這條題目。請再試一次。' },
  stopped: { en: 'Stopped before this question.', zh: '在這條題目之前已停止。' },
  termFixed: { en: (from: string, to: string) => `EDB term: ${from} → ${to}`, zh: (from: string, to: string) => `EDB 用詞：${from} → ${to}` },

  warnTitle: { en: 'Check before accepting', zh: '接受前請檢查' },
  warnNumbers: { en: (where: string, detail: string) => `${where}: a number changed (${detail}).`, zh: (where: string, detail: string) => `${where}：數字有改動（${detail}）。` },
  warnOrder: { en: 'The options or statements read as moved.', zh: '選項或陳述的次序似乎有改動。' },
  warnKey: {
    en: (from: string, to: string) => `The AI reads ${to} as the answer now, not ${from}. The key is not changed: check it.`,
    zh: (from: string, to: string) => `AI 認為答案現在是 ${to}，而非 ${from}。答案不會自動更改，請檢查。`,
  },
  warnAnswer: { en: (why: string) => `The answer or marking scheme may no longer fit${why ? `: ${why}` : '.'}`, zh: (why: string) => `答案或評分準則可能已不適用${why ? `：${why}` : '。'}` },
  warnTerm: {
    en: (where: string, term: string, expected: string, found: string) => `${where}: “${term}” is ${expected}${found ? ` (reads ${found})` : ''}.`,
    zh: (where: string, term: string, expected: string, found: string) => `${where}：「${term}」應為 ${expected}${found ? `（現為 ${found}）` : ''}。`,
  },
  // In the ✦ Write chat (k-0827 step 4): the target chip, the box, the thread.
  target: { en: 'Rewrite', zh: '改寫' },
  targetClose: { en: 'Stop rewriting these questions', zh: '停止改寫這些題目' },
  placeholder: { en: 'Change the focus: what should they test instead? Or press Reword.', zh: '改變考核重點：要改為考核甚麼？或按「換個說法」。' },
  intro: {
    en: 'Say what these questions should test instead (Change the focus), or press Reword. Each question gets its own card; nothing changes until you accept.',
    zh: '說明這些題目要改為考核甚麼（改變考核重點），或按「換個說法」。每條題目各有一張卡；你接受前不會更改任何內容。',
  },
  askedFocus: { en: (focus: string) => `Change the focus: ${focus}`, zh: (focus: string) => `改變考核重點：${focus}` },
  runStopped: { en: 'Stopped. Nothing was changed.', zh: '已停止，沒有更改任何內容。' },
  divider: { en: (list: string) => `Rewrite ${list}`, zh: (list: string) => `改寫${list}` },
  chipTitle: { en: 'AI tools for this question: draft, modify, check terms, improve wording, translate', zh: '這條題目的 AI 工具：擬寫、修改、檢查用詞、改善字眼、翻譯' },
  chip: { en: '✦ AI', zh: '✦ AI' },
});

/**
 * ✦ AI → Write with AI… (k-0827 step 5, u-ilht 1a): the ✦ AI menu's one row for every AI tool
 * that writes or changes questions. It opens the ✦ Write chat on what is selected: nothing →
 * ＋ New questions, one question → Draft or Modify it, several → Rewrite them.
 */
export const WRITE_DOOR_MESSAGES = defineMessages({
  verbLabel: { en: 'Write with AI…', zh: '用 AI 擬題…' },
  sendsNew: {
    en: (provider: string) => `Opens the ✦ Write chat for new questions; nothing goes to ${provider} until you send`,
    zh: (provider: string) => `開啟「✦ 擬題」對話擬寫新題目；你傳送前不會把任何內容交給 ${provider}`,
  },
  sendsOne: {
    en: (where: string, provider: string) => `Opens the ✦ Write chat on ${where}; nothing goes to ${provider} until you send`,
    zh: (where: string, provider: string) => `開啟「✦ 擬題」對話處理${where}；你傳送前不會把任何內容交給 ${provider}`,
  },
  sendsMany: {
    en: (n: number, provider: string) => `Opens the ✦ Write chat on these ${n} questions; nothing goes to ${provider} until you send`,
    zh: (n: number, provider: string) => `開啟「✦ 擬題」對話處理這 ${n} 條題目；你傳送前不會把任何內容交給 ${provider}`,
  },
  opened: { en: 'Say what you want in the ✦ Write chat.', zh: '請在「✦ 擬題」對話說明你想要甚麼。' },
  command: { en: '✦ Write with AI…', zh: '✦ 用 AI 擬題…' },
});
