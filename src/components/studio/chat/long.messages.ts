import { defineMessages } from '@/i18n/catalogue';

/**
 * Long questions in the ✦ Write chat (k-0827; k-0797's Draft an LQ, out of its dialog): the
 * ⚙ type and marks, the reply's steps, the LQ card, the notes the engine (`src/lqDraft/`)
 * reports by code, and ⌘K's Draft an LQ… that opens the chat on LQ (a ✦ AI menu row until
 * k-0827 step 5). Terms as
 * `docs/design/ui-language.md`: LQ stays English, 分題, 評卷參考, 教師版.
 */
export const LONG_CHAT_MESSAGES = defineMessages({
  command: { en: '✦ Draft an LQ…', zh: '✦ 草擬 LQ…' },

  /** ⚙'s first row (k-0876 step 4, decision 4a): what new questions are; Auto reads it from the words. */
  type: { en: 'New questions', zh: '新題目' },
  typeAuto: { en: 'Auto', zh: '自動' },
  typeAutoTitle: {
    en: 'MC or LQ from your words ("an 8-mark LQ"), the section at the cursor and your references; the plan shows which before you go',
    zh: '按你的字眼（例如「一條 8 分 LQ」）、游標所在部分及參考題決定 MC 或 LQ；開始前計劃會顯示是哪一種',
  },
  /** ⚙'s summary under Auto: the MC settings, as Auto writes MC unless the words or the page say LQ. */
  summaryAuto: { en: (rest: string) => `Auto · ${rest}`, zh: (rest: string) => `自動 · ${rest}` },
  autoNote: {
    en: 'Auto: MC, or an LQ when your words, the section at the cursor or your references say so. The LQ rows apply to LQs.',
    zh: '自動：擬寫 MC；當你的字眼、游標所在部分或參考題指向 LQ 時則擬寫 LQ。LQ 的設定只適用於 LQ。',
  },
  typeMc: { en: 'MC', zh: 'MC' },
  typeLq: { en: 'LQ', zh: 'LQ' },
  marks: { en: 'Marks', zh: '總分' },
  marksAny: { en: 'Any', zh: '不限' },
  marksAnyTitle: {
    en: 'The size of the LQs you picked as references; without any, what your request needs',
    zh: '跟隨你選作參考的 LQ 的大小；沒有參考題時，按你的要求決定',
  },
  parts: { en: 'Parts', zh: '分題' },
  partsAnyTitle: {
    en: 'As many parts as your LQ references, or as your request needs. 1 = the task under the stem, no (a)',
    zh: '跟隨你的 LQ 參考題，或按你的要求決定。1 = 題目直接寫在題幹下，沒有 (a)',
  },
  topic: { en: 'Topic', zh: '課題' },
  topicAi: { en: 'AI picks', zh: '由 AI 選' },
  topicTitle: {
    en: 'One of the LQ topics of the Past paper bank. AI picks: the AI files each request under one; you can change it on its reply',
    zh: '過去試題庫的 LQ 課題之一。由 AI 選：AI 為每個要求選一個課題，你可在回覆中更改',
  },
  cardTopic: { en: (name: string) => `Topic: ${name}`, zh: (name: string) => `課題：${name}` },
  summaryParts: { en: (n: number) => (n === 1 ? '1 part' : `${n} parts`), zh: (n: number) => `${n} 個分題` },
  summary: {
    en: (marks: string, language: string) => `LQ · ${marks} · ${language}`,
    zh: (marks: string, language: string) => `LQ · ${marks} · ${language}`,
  },
  summaryMarks: { en: (n: number) => `${n} marks`, zh: (n: number) => `${n} 分` },
  summaryAny: { en: 'any marks', zh: '不限分數' },
  lqNote: {
    en: 'One whole LQ: parts, marks and a marking scheme. Point-marked parts only.',
    zh: '一整條 LQ：分題、分數及評卷參考。只有按要點給分的分題。',
  },
  placeholder: { en: 'What should the LQ test? For example: unit tax on cigarettes, with a diagram part', zh: 'LQ 要考核甚麼？例如：香煙從量稅，包括繪圖分題' },
  placeholderRef: { en: 'Send to write one LQ like your reference, or say what to change', zh: '按傳送仿照參考題擬一條 LQ，或說明要改甚麼' },
  likeThis: { en: 'Write an LQ like this.', zh: '仿照這題擬一條 LQ。' },

  stepFindRun: { en: 'Finding real LQ on it…', zh: '正在搜尋該課題的真實 LQ…' },
  stepFindDone: {
    en: (n: number, labels: string) => (n === 0 ? 'No other real LQ on it found' : `Written like ${n} real LQ: ${labels}`),
    zh: (n: number, labels: string) => (n === 0 ? '找不到該課題的其他真實 LQ' : `參考了 ${n} 條真實 LQ：${labels}`),
  },
  stepFindOwn: { en: (labels: string) => `and your own: ${labels}`, zh: (labels: string) => `另參考你的題目：${labels}` },
  stepWriteRun: { en: 'Writing the LQ and its marking scheme…', zh: '正在撰寫 LQ 及評卷參考…' },
  stepWriteDone: { en: 'Wrote the LQ and its marking scheme', zh: '已撰寫 LQ 及評卷參考' },
  ready: {
    en: (n: number, notes: number) => `Draft ${n} (LQ) is ready.${notes ? ` Read the ${notes === 1 ? 'note' : `${notes} notes`} on it before you accept it.` : ''}`,
    zh: (n: number, notes: number) => `草稿 ${n}（LQ）已完成。${notes ? `接受前請先看其中 ${notes} 項提示。` : ''}`,
  },
  failedHead: { en: 'The AI\'s reply could not be made into a question:', zh: 'AI 的回覆未能變成題目：' },
  failedHelp: { en: 'Try again, or say more about what you want.', zh: '請再試一次，或更詳細說明你想要的題目。' },

  cardHead: { en: (n: number) => `LQ · draft ${n}`, zh: (n: number) => `LQ · 草稿 ${n}` },
  wouldBe: { en: (n: string) => `would be Q${n}`, zh: (n: string) => `將成為第 ${n} 題` },
  inPaper: { en: (n: string) => `Q${n} in the paper`, zh: (n: string) => `試卷第 ${n} 題` },
  marksTotal: { en: (n: number) => `${n} marks`, zh: (n: number) => `${n} 分` },
  version: { en: (v: number, of: number) => `v${v} of ${of}`, zh: (v: number, of: number) => `第 ${v} 版（共 ${of} 版）` },
  showScheme: { en: 'Marking scheme', zh: '評卷參考' },
  hideScheme: { en: 'Hide marking scheme', zh: '隱藏評卷參考' },
  examplesNone: {
    en: 'No real LQ on this topic was found, in the Past paper bank or your papers: written from the syllabus alone.',
    zh: '在試題庫及你的試卷中找不到這個課題的真實 LQ：只按課程綱要撰寫。',
  },
  examplesHead: {
    en: (n: number, labels: string) => `Written like ${n} real LQ: ${labels}`,
    zh: (n: number, labels: string) => `參考了 ${n} 條真實 LQ：${labels}`,
  },
  examplesOwn: { en: (labels: string) => `Also like your own questions: ${labels}`, zh: (labels: string) => `亦參考了你的題目：${labels}` },
  examplesOnlyOwn: {
    en: (labels: string) => `No real LQ on this topic in the Past paper bank: written like your own questions: ${labels}`,
    zh: (labels: string) => `歷屆試題庫中沒有這個課題的真實 LQ：參考了你的題目：${labels}`,
  },
  changedPick: { en: 'Press Try again to write it on this key point.', zh: '按「再試一次」以這個學習要點重新撰寫。' },
  notesHead: { en: 'Look at these before you accept it', zh: '接受前請先檢查' },
  noteTotal: { en: 'The total is not what you asked for', zh: '總分與你要求的不同' },
  noteParts: { en: 'The number of parts is not what you asked for', zh: '分題數目與你要求的不同' },
  noteScheme: { en: (where: string) => `${where}: the marking scheme and the marks disagree`, zh: (where: string) => `${where}：評卷參考與分數不符` },
  noteNoScheme: { en: (where: string) => `${where} has no marking scheme`, zh: (where: string) => `${where} 沒有評卷參考` },
  noteEmpty: { en: (where: string) => `${where} has no lead-in`, zh: (where: string) => `${where} 沒有引導句` },
  noteTerm: { en: 'EDB term', zh: 'EDB 用詞' },
  noteNearCopy: { en: 'Very close to a real question', zh: '與一條真實題目非常相似' },
  noteFigures: { en: 'You asked for new figures, but they are the same as in the original question', zh: '你要求更改數字，但數字與原題相同' },
  aiMade: {
    en: 'Marked AI-made in your paper until you press Checked. Its marking scheme is the AI\'s, not HKEAA\'s: read it before you use it.',
    zh: '在你的試卷中會標示為 AI 製作，直至你按「已檢查」。評卷參考由 AI 撰寫，並非考評局的：使用前請細閱。',
  },
  accept: { en: 'Accept', zh: '接受' },
  acceptTitle: { en: 'Put it in the paper here (⌘Z takes it out)', zh: '放入試卷此處（⌘Z 可取消）' },
  reject: { en: 'Reject', zh: '不要' },
  tryAgain: { en: 'Try again', zh: '再試一次' },
  tryAgainTitle: { en: 'Another LQ on the same key point; this one is kept as an older version', zh: '按同一學習要點另擬一條 LQ；這一版會保留為舊版本' },
  bringBack: { en: 'Bring back', zh: '取回' },
  show: { en: 'Show on the page', zh: '在試卷上顯示' },
  rejected: { en: 'Rejected', zh: '已拒絕' },
  readOnly: { en: 'This paper is read-only', zh: '這份試卷是唯讀的' },
  notAdded: { en: 'Could not add it: open the paper again and retry', zh: '未能加入：請重新開啟試卷再試' },
});
