import { defineMessages } from '@/i18n/catalogue';

/**
 * ✦ Draft an LQ (k-0797): the ✦ AI menu's row, the dialog (ask, the three steps, review) and
 * the notes the engine (`src/lqDraft/`) reports by code. Terms as `docs/design/ui-language.md`:
 * LQ stays English, 題目, 分題, 評卷參考, 教師版.
 */
export const LQ_DRAFT_MESSAGES = defineMessages({
  verbLabel: { en: 'Draft an LQ…', zh: '草擬 LQ…' },
  groundedInNotes: { en: (n: number) => `Grounded in your notes (${n})`, zh: (n: number) => `已參考你的筆記（${n}）` },
  groundedTitle: {
    en: 'Written with passages from your teaching notes on DSEcon Mentor. The notes stay on Mentor.',
    zh: '撰寫時參考了你在 DSEcon Mentor 上的教學筆記。筆記只留在 Mentor。',
  },
  verbSends: {
    en: (provider: string) => `You say what you want first; then asks ${provider}`,
    zh: (provider: string) => `先說明你想要的題目，然後交給 ${provider}`,
  },
  verbOpened: { en: 'Say what the question should test.', zh: '請說明題目要考核甚麼。' },
  verbNotHere: { en: 'Paper 1 holds MC only', zh: 'Paper 1 只有 MC' },

  title: { en: '✦ Draft an LQ', zh: '✦ 草擬 LQ' },
  askLabel: { en: 'What should it test?', zh: '題目要考核甚麼？' },
  askPlaceholder: {
    en: 'For example: unit tax on cigarettes, with a diagram part and a calculation of tax revenue',
    zh: '例如：香煙從量稅，包括繪圖分題及計算稅收',
  },
  askShort: { en: 'Say in a few words what it should test.', zh: '請用幾個字說明要考核甚麼。' },
  marksLabel: { en: 'Total marks', zh: '總分' },
  marksAny: { en: 'Any', zh: '不限' },
  marksAnyTitle: { en: 'The AI chooses, 8 to 12 marks', zh: '由 AI 決定，8 至 12 分' },
  marksN: { en: (n: number) => `${n}`, zh: (n: number) => `${n}` },
  keeps: {
    en: 'The AI picks the topic from what you write and learns from real LQ on it: past papers in the Past paper bank and your own long questions. Point-marked parts only. Nothing goes into your paper until you add it.',
    zh: 'AI 會從你的描述選出課題，並參考該課題的真實 LQ：試題庫的歷屆試題及你自己的長題目。只有按要點給分的分題。你按「加入」前不會改動你的試卷。',
  },
  draft: { en: 'Draft', zh: '草擬' },
  cancel: { en: 'Cancel', zh: '取消' },
  stop: { en: 'Stop', zh: '停止' },

  stepPick: { en: 'Picking the topic', zh: '選取課題' },
  stepExamples: { en: 'Finding real LQ on it', zh: '搜尋該課題的真實 LQ' },
  stepWrite: { en: 'Writing the question and its marking scheme', zh: '撰寫題目及評卷參考' },


  changedPick: { en: 'Press Try again to draft on this key point.', zh: '按「再試一次」以這個學習要點重新草擬。' },
  examplesHead: {
    en: (n: number) => (n === 1 ? 'Written like 1 real LQ' : `Written like ${n} real LQ`),
    zh: (n: number) => `參考了 ${n} 條真實 LQ`,
  },
  examplesNone: {
    en: 'No real LQ on this topic was found, in the Past paper bank or your papers: written from the syllabus alone.',
    zh: '在試題庫及你的試卷中找不到這個課題的真實 LQ：只按課程綱要撰寫。',
  },
  fromBank: { en: 'Past paper', zh: '歷屆試題' },
  fromMine: { en: 'Yours', zh: '你的' },

  teacherVersion: { en: 'Teacher version: the marking scheme is under each part.', zh: '教師版：每個分題下有評卷參考。' },
  notesHead: { en: 'Look at these before you add it', zh: '加入前請先檢查' },
  noteTotal: { en: 'The total is not what you asked for', zh: '總分與你要求的不同' },
  noteScheme: { en: (where: string) => `${where}: the marking scheme and the marks disagree`, zh: (where: string) => `${where}：評卷參考與分數不符` },
  noteNoScheme: { en: (where: string) => `${where} has no marking scheme`, zh: (where: string) => `${where} 沒有評卷參考` },
  noteEmpty: { en: (where: string) => `${where} has no lead-in`, zh: (where: string) => `${where} 沒有引導句` },
  noteTerm: { en: 'EDB term', zh: 'EDB 用詞' },
  noteNearCopy: { en: 'Very close to a real question', zh: '與一條真實題目非常相似' },
  aiMade: {
    en: 'Marked AI-made in your paper until you press Checked. Its marking scheme is the AI\'s, not HKEAA\'s: read it before you use it.',
    zh: '在你的試卷中會標示為 AI 製作，直至你按「已檢查」。評卷參考由 AI 撰寫，並非考評局的：使用前請細閱。',
  },

  add: { en: 'Add to paper', zh: '加入試卷' },
  added: { en: 'Added', zh: '已加入' },
  undo: { en: 'Undo', zh: '復原' },
  tryAgain: { en: 'Try again', zh: '再試一次' },
  changeRequest: { en: 'Change request', zh: '更改要求' },
  done: { en: 'Done', zh: '完成' },
  addedNotice: { en: 'LQ added to your paper', zh: '已把 LQ 加入你的試卷' },
  readOnly: { en: 'This paper is read-only', zh: '這份試卷是唯讀的' },
  notAdded: { en: 'Could not add it: open the paper again and retry', zh: '未能加入：請重新開啟試卷再試' },

  failedHead: { en: 'The AI\'s reply could not be made into a question', zh: 'AI 的回覆未能變成題目' },
  failedHelp: { en: 'Try again, or say more about what you want.', zh: '請再試一次，或更詳細說明你想要的題目。' },
});
