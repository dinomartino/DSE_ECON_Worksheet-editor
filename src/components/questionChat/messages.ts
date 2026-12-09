import { defineMessages } from '@/i18n/catalogue';

/**
 * ✦ Draft this question / ✦ Modify this question (u-x2xl): the ✦ AI menu's two rows, ⌘K, and
 * the chat dialog. Terms as `docs/design/ui-language.md`: 題目, 分題, 選項, 答案, 評分準則, 復原.
 */
export const QUESTION_CHAT_MESSAGES = defineMessages({
  draftLabel: { en: 'Draft this question…', zh: '擬寫這條題目…' },
  modifyLabel: { en: 'Modify this question…', zh: '修改這條題目…' },
  draftCommand: { en: '✦ Draft this question…', zh: '✦ 擬寫這條題目…' },
  modifyCommand: { en: '✦ Modify this question…', zh: '✦ 修改這條題目…' },
  pickOne: { en: 'Select one question', zh: '請只選取一條題目' },
  modifyEmpty: { en: 'This question has no words yet: use Draft this question', zh: '這條題目還沒有內容：請用「擬寫這條題目」' },
  draftSends: {
    en: (provider: string) => `Opens a chat: say what to write, and each message goes to ${provider}`,
    zh: (provider: string) => `開啟對話：說明要擬寫甚麼，每則訊息都會傳送到 ${provider}`,
  },
  modifySends: {
    en: (provider: string) => `Opens a chat: say what to change, and each message goes to ${provider}`,
    zh: (provider: string) => `開啟對話：說明要修改甚麼，每則訊息都會傳送到 ${provider}`,
  },
  opened: { en: 'Say what you want in the chat.', zh: '請在對話中說明你的要求。' },

  questionN: { en: (n: number) => `Question ${n}`, zh: (n: number) => `第 ${n} 題` },
  titleDraft: { en: (where: string) => `✦ Draft ${where}`, zh: (where: string) => `✦ 擬寫${where}` },
  titleModify: { en: (where: string) => `✦ Modify ${where}`, zh: (where: string) => `✦ 修改${where}` },
  kindMc: { en: 'MC', zh: 'MC' },
  kindLq: { en: 'LQ', zh: 'LQ' },
  introDraft: {
    en: 'Say what this question should test. The AI writes it here, in this question; nothing changes until you accept.',
    zh: '說明這條題目要考核甚麼。AI 會在這條題目內擬寫；你接受前不會更改任何內容。',
  },
  introDraftReplaces: {
    en: 'Its words, parts and answers are replaced when you accept. Pictures, tables and diagrams in it stay.',
    zh: '接受後，題目的文字、分題及答案會被取代；題目內的圖片、表格及圖表會保留。',
  },
  introModify: {
    en: 'Say what to change. The AI edits this question in place; nothing changes until you accept.',
    zh: '說明要修改甚麼。AI 會直接修改這條題目；你接受前不會更改任何內容。',
  },
  placeholderDraft: {
    en: 'For example: a question on price ceilings in the rental market, with a calculation',
    zh: '例如：關於租務市場價格上限的題目，包括計算',
  },
  placeholderModify: {
    en: 'For example: make it harder; change the numbers; make B the answer',
    zh: '例如：提高難度；更改數字；把答案改為 B',
  },
  placeholderFollow: { en: 'Ask for a change, or accept the proposal', zh: '可要求再修改，或接受建議' },
  message: { en: 'Message to the AI', zh: '給 AI 的訊息' },
  send: { en: 'Send', zh: '傳送' },
  stop: { en: 'Stop', zh: '停止' },
  enterHint: { en: 'Enter sends · Shift+Enter new line', zh: 'Enter 傳送 · Shift+Enter 換行' },
  you: { en: 'You', zh: '你' },
  working: { en: 'Writing…', zh: '正在擬寫……' },
  stopped: { en: 'Stopped. Nothing was changed.', zh: '已停止，沒有更改任何內容。' },
  failed: { en: 'The AI’s reply could not be used. Try again.', zh: '未能使用 AI 的回覆，請再試一次。' },
  unchanged: { en: 'Nothing to change.', zh: '沒有需要修改的地方。' },

  proposalDraft: { en: 'Proposed question', zh: '建議的題目' },
  proposalModify: { en: 'Proposed changes', zh: '建議的修改' },
  replaced: { en: 'Replaced by the next proposal', zh: '已由下一個建議取代' },
  accept: { en: 'Accept', zh: '接受' },
  discard: { en: 'Discard', zh: '捨棄' },
  tryAgain: { en: 'Try again', zh: '再試一次' },
  undo: { en: 'Undo', zh: '復原' },
  accepted: { en: 'Accepted', zh: '已接受' },
  discarded: { en: 'Discarded', zh: '已捨棄' },
  acceptedNotice: { en: (where: string) => `${where} updated.`, zh: (where: string) => `已更新${where}。` },
  stale: {
    en: 'This question changed since the proposal was made, so nothing was written. Send your message again.',
    zh: '提出建議後題目已有改動，因此沒有寫入任何內容。請再次傳送訊息。',
  },
  gone: { en: 'This question is no longer on the paper.', zh: '這條題目已不在試卷上。' },
  done: { en: 'Done', zh: '完成' },

  stem: { en: 'Stem', zh: '題幹' },
  option: { en: (letter: string) => `Option ${letter}`, zh: (letter: string) => `選項 ${letter}` },
  statement: { en: (n: string) => `Statement ${n}`, zh: (n: string) => `陳述 ${n}` },
  part: { en: (label: string) => `Part ${label}`, zh: (label: string) => `分題 ${label}` },
  marks: { en: (n: number) => (n === 1 ? '1 mark' : `${n} marks`), zh: (n: number) => `${n} 分` },
  answerKey: { en: (letter: string) => `Answer: ${letter}`, zh: (letter: string) => `答案：${letter}` },
  answerMoves: { en: (from: string, to: string) => `Answer: ${from} → ${to}`, zh: (from: string, to: string) => `答案：${from} → ${to}` },
  explanation: { en: 'Explanation', zh: '解說' },
  modelAnswer: { en: 'Answer', zh: '答案' },
  markingPoints: { en: 'Marking points', zh: '評分要點' },
  keyAnswer: { en: 'Answer', zh: '答案' },
  keyExplanation: { en: 'Explanation', zh: '解說' },
  keyPoint: { en: 'Marking point', zh: '評分要點' },
  keyLevel: { en: 'Marking level', zh: '評分等級' },
  keyEc: { en: 'Effective communication', zh: '有效傳意' },
  teacherOnly: { en: 'Teacher only', zh: '只供教師' },
  unchangedRest: { en: (n: number) => (n === 1 ? '1 other text stays as it is.' : `${n} other texts stay as they are.`), zh: (n: number) => `其餘 ${n} 段文字不變。` },
  warnTitle: { en: 'Check before accepting', zh: '接受前請檢查' },
  warnTerm: {
    en: (term: string, expected: string, found: string) => `“${term}” is ${expected}${found ? ` (reads ${found})` : ''}.`,
    zh: (term: string, expected: string, found: string) => `「${term}」應為 ${expected}${found ? `（現為 ${found}）` : ''}。`,
  },
  termFixed: { en: (from: string, to: string) => `EDB term: ${from} → ${to}`, zh: (from: string, to: string) => `EDB 用詞：${from} → ${to}` },
  english: { en: 'EN', zh: 'EN' },
  chinese: { en: '中', zh: '中' },
});
