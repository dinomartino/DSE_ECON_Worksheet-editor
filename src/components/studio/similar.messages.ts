import { defineMessages } from '@/i18n/catalogue';

/** The question a draft is close to, opened beside it (k-1088, u-1gbd). A question's name is a paper word and is not here. */
export const SIMILAR_MESSAGES = defineMessages({
  /** The note on the card: `~` is where the question's name (a button) stands. */
  near: { en: (percent: number) => `Very close to a real question: ${percent}% the same words as ~`, zh: (percent: number) => `與一條真實題目非常相似：與 ~ 有 ${percent}% 的用字相同` },
  oneOfYours: { en: 'one of your own questions', zh: '你的一條題目' },
  compareTitle: { en: 'Open it beside this draft', zh: '與這份草稿並排開啟' },
  compareWith: { en: (name: string) => `Compare with ${name}`, zh: (name: string) => `與${name}比較` },
  heading: { en: 'Compare with the draft', zh: '與草稿比較' },
  headingNote: { en: 'Only to read: nothing on your paper or the draft changes.', zh: '只供閱讀：不會更改你的試卷或草稿。' },
  pastPaper: { en: 'Past paper question', zh: '歷屆試題' },
  yours: { en: 'Your own question', zh: '你的題目' },
  draft: { en: 'AI draft', zh: 'AI 草稿' },
  marks: { en: (n: number) => `${n} ${n === 1 ? 'mark' : 'marks'}`, zh: (n: number) => `${n} 分` },
  loading: { en: 'Opening the question…', zh: '正在開啟題目…' },
  somePartsMissing: {
    en: 'Some parts of this question could not be loaded. Open it again when you are online.',
    zh: '這題有部分分題未能載入。請在連線後再開啟。',
  },
  bankOff: {
    en: 'This question can\'t be shown: the Past paper bank is off in Settings.',
    zh: '未能顯示這題：設定中已關閉歷屆試題庫。',
  },
  bankError: {
    en: 'This question can\'t be shown: the Past paper bank could not be reached. Open it again when you are online.',
    zh: '未能顯示這題：未能連接歷屆試題庫。請在連線後再開啟。',
  },
  notInBank: {
    en: 'This question can\'t be shown: it is no longer in the Past paper bank.',
    zh: '未能顯示這題：歷屆試題庫已沒有這題。',
  },
  docGone: {
    en: 'This question can\'t be shown: its worksheet was deleted, or the question was removed from it.',
    zh: '未能顯示這題：它所屬的工作紙已刪除，或該題已從工作紙移除。',
  },
});
