import { defineMessages } from '@/i18n/catalogue';

/** A paper's topic scope (k-0689): the Topics field, its picker and what the checks say about it. */
export const TOPIC_SCOPE_MESSAGES = defineMessages({
  label: { en: 'Topics', zh: '課題範圍' },
  hint: {
    en: 'What this paper is meant to cover. Checks count gaps only inside it. Not printed.',
    zh: '這份試卷打算考核的課題。檢查只會計算範圍內的缺漏。不會印出。',
  },
  all: { en: 'All topics', zh: '全部課題' },
  compulsory: { en: 'Compulsory Part', zh: '必修部分' },
  elective: { en: 'Elective Part', zh: '選修部分' },
  thisTerm: { en: 'This term', zh: '本學期' },
  thisTermNone: { en: 'Choose topics, then Save as This term to reuse them', zh: '先選擇課題，再按「儲存為本學期」以便重用' },
  saveTerm: { en: 'Save as This term', zh: '儲存為本學期' },
  savedTerm: { en: 'Saved as This term on this device', zh: '已在此裝置儲存為本學期' },
  quickPicks: { en: 'Quick picks', zh: '快速選擇' },
  choose: { en: 'Choose…', zh: '選擇…' },
  done: { en: 'Done', zh: '完成' },
  showSubtopics: { en: (topic: string) => `Show the sub-topics of ${topic}`, zh: (topic: string) => `顯示 ${topic} 的學習要點` },
  hideSubtopics: { en: (topic: string) => `Hide the sub-topics of ${topic}`, zh: (topic: string) => `隱藏 ${topic} 的學習要點` },
  picked: { en: (n: number, total: number) => `${n} of ${total}`, zh: (n: number, total: number) => `${total} 個中的 ${n} 個` },
  // Clear all and Only this topic (k-0766): nothing ticked is a step on the way, never a scope.
  clearAll: { en: 'Clear all', zh: '全部取消' },
  only: { en: 'Only', zh: '只選' },
  onlyTopic: { en: (topic: string) => `Only this topic: ${topic}`, zh: (topic: string) => `只選此課題：${topic}` },
  noneSummary: { en: 'No topics picked', zh: '未選擇課題' },
  pickOne: { en: 'Pick at least one topic, or All topics.', zh: '請至少選擇一個課題，或按「全部課題」。' },
  // What the Document setup → Paper plan row reports from the questions' own topic tags (no AI).
  tagged: {
    en: (n: number, of: number) => `Tagged: ${n} of ${of} sub-topics in scope`,
    zh: (n: number, of: number) => `範圍內 ${of} 個學習要點中，已標籤 ${n} 個`,
  },
  notYet: { en: 'Not tagged yet', zh: '未有標籤' },
  outsideCount: {
    en: (n: number) => `${n === 1 ? '1 question is' : `${n} questions are`} tagged outside this paper’s topics`,
    zh: (n: number) => `${n} 條題目的課題在這份試卷的範圍以外`,
  },
  questionAt: { en: (n: number) => `Q${n}`, zh: (n: number) => `第 ${n} 題` },
  // The note by a question's Topics row.
  outsideNote: {
    en: (topics: string) => `Outside this paper’s topics: ${topics}`,
    zh: (topics: string) => `在這份試卷的課題範圍以外：${topics}`,
  },
  outsideShort: { en: 'Outside this paper’s topics', zh: '在課題範圍以外' },
  // The set's Set details.
  setHint: { en: 'Written to every paper in the set.', zh: '會寫入套卷內每份試卷。' },
  // The question bank tab's topic filter.
  bankFilter: { en: 'This paper’s topics', zh: '這份試卷的課題' },
});
