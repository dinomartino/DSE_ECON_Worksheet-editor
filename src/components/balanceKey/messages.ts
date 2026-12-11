import { defineMessages } from '@/i18n/catalogue';

/** Balance answer key (k-0802): the Setup line, the ⌘K entry and the dialog. */
export const BALANCE_KEY_MESSAGES = defineMessages({
  command: { en: 'Balance answer key', zh: '平均答案分佈' },
  open: { en: 'Balance answer key…', zh: '平均答案分佈…' },
  openTitle: {
    en: 'Move options in a few MC questions so A, B, C and D are each the answer about as often. Preview first.',
    zh: '調動少數 MC 題的選項次序，令 A、B、C、D 作為答案的次數大致相同。會先顯示預覽。',
  },
  fieldLabel: { en: 'Answer key spread', zh: '答案分佈' },
  fieldHint: {
    en: 'How often each letter is the answer. Balancing reorders options in place, on this paper; it does not make versions.',
    zh: '每個字母作為答案的次數。平均分佈會在這份試卷上直接調動選項次序，並非製作不同版本。',
  },
  now: {
    en: (spread: string) => `Now: ${spread}`,
    zh: (spread: string) => `現時：${spread}`,
  },
  title: { en: 'Balance answer key', zh: '平均答案分佈' },
  description: {
    en: 'Moves the options of as few MC questions as needed, so each letter is the answer about as often and no letter is the answer more than 3 times in a row. One paper, changed in place.',
    zh: '只調動所需最少的 MC 題選項次序，令每個字母作為答案的次數大致相同，而同一字母不會連續超過 3 題是答案。只改動這份試卷。',
  },
  before: { en: 'Now', zh: '現時' },
  after: { en: 'After', zh: '調動後' },
  spreadAria: {
    en: (label: string, spread: string) => `${label}: ${spread}`,
    zh: (label: string, spread: string) => `${label}：${spread}`,
  },
  longestRun: {
    en: (before: number, after: number) => `Longest run of one letter: ${before} → ${after}`,
    zh: (before: number, after: number) => `同一字母最長連續：${before} → ${after}`,
  },
  alreadyEven: {
    en: 'Already as even as it can be. Nothing to move.',
    zh: '分佈已盡量平均，毋須調動。',
  },
  noMc: { en: 'This paper has no MC questions with an answer set.', zh: '這份試卷沒有已設定答案的 MC 題。' },
  movesHeading: {
    en: (count: number) => `${count} ${count === 1 ? 'question moves' : 'questions move'}`,
    zh: (count: number) => `調動 ${count} 題`,
  },
  questionLabel: { en: (n: number) => `Q${n}`, zh: (n: number) => `第 ${n} 題` },
  moveRow: {
    en: (from: string, to: string) => `Answer ${from} → ${to}: options ${from} and ${to} swap`,
    zh: (from: string, to: string) => `答案 ${from} → ${to}：選項 ${from} 與 ${to} 對調`,
  },
  remapped: {
    en: (count: number) => `${count} option ${count === 1 ? 'letter' : 'letters'} in the explanation updated`,
    zh: (count: number) => `已更新解釋中 ${count} 個選項字母`,
  },
  unsureRow: {
    en: (mentions: string) => `Check the explanation: left as written, may be a label on a figure: ${mentions}`,
    zh: (mentions: string) => `請檢查解釋：以下字母可能是圖中標示，未有更改：${mentions}`,
  },
  heldHeading: {
    en: (count: number) => `${count} ${count === 1 ? 'question stays as it is' : 'questions stay as they are'}`,
    zh: (count: number) => `${count} 題保持不變`,
  },
  // Why a question stays: one line per reason, after its questions (`HoldReason`).
  heldNoKey: {
    en: (questions: string) => `${questions}: no answer set`,
    zh: (questions: string) => `${questions}：未設定答案`,
  },
  heldStatements: {
    en: (questions: string) => `${questions}: statement options like “(1) and (2) only” keep their order`,
    zh: (questions: string) => `${questions}：「只有 (1) 及 (2)」一類組合選項須保持次序`,
  },
  heldOrdered: {
    en: (questions: string) => `${questions}: numbers in order`,
    zh: (questions: string) => `${questions}：數字按次序排列`,
  },
  heldPositional: {
    en: (questions: string) => `${questions}: “All of the above” or an option that names other letters`,
    zh: (questions: string) => `${questions}：有「以上皆是」或提及其他字母的選項`,
  },
  heldPinned: {
    en: (questions: string) => `${questions}: the answer is pinned to its letter`,
    zh: (questions: string) => `${questions}：答案已固定於該字母`,
  },
  heldEmptyOptions: {
    en: (questions: string) => `${questions}: options printed in a picture`,
    zh: (questions: string) => `${questions}：選項印在圖片中`,
  },
  heldNamesLetters: {
    en: (questions: string) => `${questions}: the question names option letters`,
    zh: (questions: string) => `${questions}：題目提及選項字母`,
  },
  heldOptionCount: {
    en: (questions: string) => `${questions}: a different number of options`,
    zh: (questions: string) => `${questions}：選項數目不同`,
  },
  /** Between question labels in one held line: "Q3, Q7" / "第 3 題、第 7 題". */
  listSeparator: { en: ', ', zh: '、' },
  versionsNote: {
    en: 'This paper has versions: Version A gets the new order, and the other versions are shuffled from it.',
    zh: '這份試卷有不同版本：版本 A 會用新次序，其他版本由此重新打亂。',
  },
  resultsNote: {
    en: 'This paper has exam results. The % correct stays with each question; comments that name letters are not changed.',
    zh: '這份試卷已有考試結果。答對百分比會跟隨題目；提及字母的評語不會更改。',
  },
  another: { en: 'Try another arrangement', zh: '換一種排法' },
  anotherTitle: {
    en: 'Just as even, with other questions moved.',
    zh: '同樣平均，但調動其他題目。',
  },
  cancel: { en: 'Cancel', zh: '取消' },
  close: { en: 'Done', zh: '完成' },
  apply: {
    en: (count: number) => `Move ${count} ${count === 1 ? 'question' : 'questions'}`,
    zh: (count: number) => `調動 ${count} 題`,
  },
  readOnly: { en: 'This paper is read-only.', zh: '這份試卷為唯讀。' },
  applied: {
    en: (count: number) => `Moved the options of ${count} ${count === 1 ? 'question' : 'questions'}. The answer key follows.`,
    zh: (count: number) => `已調動 ${count} 題的選項次序，答案亦已跟隨更新。`,
  },
  changedSince: {
    en: 'The paper changed since this preview. Here is a new one.',
    zh: '預覽後試卷有改動，已重新預覽。',
  },
  undo: { en: 'Undo', zh: '復原' },
  reviewHeading: {
    en: (count: number) => `${count} ${count === 1 ? 'explanation needs' : 'explanations need'} a look`,
    zh: (count: number) => `${count} 題的解釋需要檢查`,
  },
  reviewHint: {
    en: 'These letters may be labels on a figure, so they were not changed. Check them, or have ✦ AI write the explanation again.',
    zh: '這些字母可能是圖中標示，所以未有更改。請自行檢查，或用 ✦ AI 重寫解釋。',
  },
  show: { en: 'Show', zh: '顯示' },
  showTitle: { en: 'Select this question on the page', zh: '在頁面上選取這題' },
  regenerate: { en: '✦ Regenerate explanation', zh: '✦ 重寫解釋' },
  regenerateTitle: {
    en: 'Opens the ✦ Write chat on this question at New explanation, with the cost shown before anything is sent.',
    zh: '在這題開啟「✦ 擬題」對話並選好「重寫解釋」，傳送前會先顯示所需點數。',
  },
});
