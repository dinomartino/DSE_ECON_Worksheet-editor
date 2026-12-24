import { defineMessages } from '@/i18n/catalogue';

/**
 * What the AI verbs, their scope chip and the question bank's runs say: labels, summaries,
 * review-card notes. Built when a verb is offered or run, so read through `assistMessages()`
 * (`./text.ts`). Where a function's first argument is `.trim()`med, that is only to keep the
 * guard test's numeric samples from reading "2 in" as inches.
 */
/** The DSEcon Mentor account's label (k-0519): its requests go through the account, not a key. */
const MENTOR_LABEL = 'DSEcon Mentor';
const toWithKey = (provider: string) => (provider === MENTOR_LABEL ? 'through your DSEcon Mentor account' : `to ${provider} with your key`);
const zhSend = (provider: string, what: string) =>
  provider === MENTOR_LABEL ? `會透過你的 DSEcon Mentor 帳戶傳送${what}` : `會連同你的 API key 把${what}傳送到 ${provider}`;

export const ASSIST_MESSAGES = defineMessages({
  sideZh: { en: '中文', zh: '中文' },
  sideEn: { en: 'English', zh: '英文' },

  // Scope chip
  wholePaper: { en: 'Whole paper', zh: '整份工作紙' },
  questionN: { en: (n: number) => `Question ${n}`, zh: (n: number) => `第 ${n} 題` },
  thisQuestion: { en: 'This question', zh: '這條題目' },
  questionsN: { en: (n: number) => `${n} questions`, zh: (n: number) => `${n} 條題目` },
  itemsN: { en: (n: number) => `${n} items`, zh: (n: number) => `${n} 個項目` },
  thisItem: { en: 'This item', zh: '這個項目' },
  thisText: { en: 'This text', zh: '這段文字' },
  textsN: { en: (n: number) => `${n} texts`, zh: (n: number) => `${n} 段文字` },
  thisTable: { en: 'This table', zh: '這個表格' },
  thisFigure: { en: 'This figure', zh: '這個圖像' },

  // Fill missing and Re-translate
  fillMissing: { en: (name: string) => `Fill missing ${name}`, zh: (name: string) => `補上缺少的${name}` },
  retranslate: { en: (name: string) => `Re-translate ${name}…`, zh: (name: string) => `重新翻譯${name}…` },
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the same signature as en
  unitTexts: { en: (n: number) => (n === 1 ? 'text' : 'texts'), zh: (_n: number) => '段文字' },
  sendsTexts: {
    en: (n: number, provider: string) => `Sends ${n} ${n === 1 ? 'text' : 'texts'} ${toWithKey(provider)}`,
    zh: (n: number, provider: string) => `${zhSend(provider, ` ${n} 段文字`)}`,
  },
  translatingInto: { en: (name: string) => `Translating into ${name}`, zh: (name: string) => `正在翻譯成${name}` },
  remove: { en: 'Remove', zh: '移除' },
  replaceWith: { en: (to: string) => `Replace with ${to}`, zh: (to: string) => `取代為 ${to}` },
  replaceN: { en: (n: number) => `Replace ${n}`, zh: (n: number) => `取代 ${n} 項` },
  changedSince: {
    en: 'Nothing changed. This text was edited since.',
    zh: '沒有更改。這段文字之後已被編輯。',
  },
  changedWhileTranslating: {
    en: 'Changed while translating. Left as it is.',
    zh: '翻譯期間已有更改，保持原樣。',
  },
  nothingToFill: { en: 'Nothing to fill here', zh: '這裏沒有需要填寫的內容' },
  stoppedNothing: { en: 'Stopped. Nothing was changed.', zh: '已停止，沒有更改任何內容。' },
  documentChanged: {
    en: 'Another document is open. Nothing was inserted.',
    zh: '已開啟另一份文件，沒有插入任何內容。',
  },
  genericError: {
    en: 'Something went wrong. Nothing more was changed.',
    zh: '發生問題，沒有再更改任何內容。',
  },

  // Fill summary: "Filled 47 中文 texts, 5 need a look, 2 couldn't be translated"
  summaryFilled: {
    en: (verb: string, n: number, side: string) => `${verb} ${n} ${side} ${n === 1 ? 'text' : 'texts'}`,
    zh: (verb: string, n: number, side: string) => `${verb === 'Filled' ? '已填寫' : '已重新翻譯'} ${n} 段${side}`,
  },
  summaryNothing: {
    en: (verb: string) => `Nothing ${verb.toLowerCase()}`,
    zh: (verb: string) => (verb === 'Filled' ? '沒有填寫任何內容' : '沒有重新翻譯任何內容'),
  },
  summaryLook: {
    en: (n: number) => `${n} ${n === 1 ? 'needs' : 'need'} a look`,
    zh: (n: number) => `${n} 段需要留意`,
  },
  summaryFailed: { en: (n: number) => `${n} couldn't be translated`, zh: (n: number) => `${n} 段未能翻譯` },
  summaryChanged: { en: (n: number) => `${n} changed while translating`, zh: (n: number) => `${n} 段在翻譯期間已有更改` },
  summaryNotSent: {
    en: (n: number, reason: string) => `${n} not sent (${reason})`,
    zh: (n: number, reason: string) => `${n} 段未有傳送（${reason}）`,
  },
  summaryKept: {
    en: (n: number) => `left ${n} 中文 ${n === 1 ? 'box' : 'boxes'} with different English`,
    zh: (n: number) => `${n} 個中文欄的英文與英文欄不同，未有更改`,
  },
  keptKicker: { en: 'Left as it is', zh: '保持原狀' },
  keptNote: {
    en: (words: string) => `The 中文 box says “${words}”, not the same as the English box. Fill did not change it.`,
    zh: (words: string) => `中文欄寫的是「${words}」，與英文欄不同。填寫功能沒有更改。`,
  },
  summaryStopped: { en: 'Stopped · ', zh: '已停止 · ' },
  listJoin: { en: ', ', zh: '，' },
  endStop: { en: '.', zh: '。' },

  // The question bank's runs
  bankQuestions: { en: (n: number) => `${n} ${n === 1 ? 'question' : 'questions'}`, zh: (n: number) => `${n} 條題目` },
  bankStopped: { en: (done: number, total: number) => `Stopped. ${done} of ${total} done`, zh: (done: number, total: number) => `已停止，已完成 ${done} / ${total}` },
  bankFilled: {
    en: (side: string, questions: string) => `Filled ${side.trim()} in ${questions}`,
    zh: (side: string, questions: string) => `已在 ${questions} 填寫${side}`,
  },
  bankNothingFilled: { en: 'Nothing filled', zh: '沒有填寫任何內容' },
  bankNotSent: {
    en: (questions: string, reason: string) => `${questions} not sent (${reason})`,
    zh: (questions: string, reason: string) => `${questions}未有傳送（${reason}）`,
  },
  bankTermsIn: {
    en: (summary: string, questions: string) => `${summary.trim()} in ${questions}`,
    zh: (summary: string, questions: string) => `${questions}：${summary}`,
  },
  changedSinceRead: {
    en: 'Changed since the bank read it. Left as it is.',
    zh: '題庫讀取後已有更改，保持原樣。',
  },
  notWritten: { en: 'No copy of it could be written.', zh: '未能寫入任何副本。' },

  // Check terms
  checkTermsLabel: { en: 'Check terms against EDB glossary', zh: '按 EDB 詞彙表檢查用詞' },
  checkingTerms: { en: 'Checking terms', zh: '正在檢查用詞' },
  termsMatch: { en: 'Terms match the EDB glossary', zh: '用詞與 EDB 詞彙表一致' },
  termsMatchN: {
    en: (n: number) => `${n} ${n === 1 ? 'term matches' : 'terms match'} the EDB glossary`,
    zh: (n: number) => `${n} 個用詞與 EDB 詞彙表一致`,
  },
  noTermsFound: { en: 'No EDB glossary terms found', zh: '沒有找到 EDB 詞彙表的用詞' },
  matchedN: { en: (n: number) => `${n} match`, zh: (n: number) => `${n} 個相符` },
  nothingReplacedOne: {
    en: 'Nothing replaced. This text changed since the check.',
    zh: '沒有取代任何用詞。這段文字在檢查後已有更改。',
  },
  foundLine: {
    en: (en: string, found: string, expected: string) => `${en} → ${found} (EDB: ${expected})`,
    zh: (en: string, found: string, expected: string) => `${en} → ${found}（EDB：${expected}）`,
  },
  /** The same for the teacher's own choice or term (Settings → Translation terms). */
  foundOwnLine: {
    en: (en: string, found: string, expected: string) => `${en} → ${found} (yours: ${expected})`,
    zh: (en: string, found: string, expected: string) => `${en} → ${found}（你的：${expected}）`,
  },
  textbookForm: {
    en: (to: string) => `A textbook form; EDB lists ${to} first.`,
    zh: (to: string) => `這是教科書的寫法；EDB 以 ${to} 為首選。`,
  },

  // Check syllabus coverage (k-0317)
  coverageLabel: { en: 'Check syllabus coverage', zh: '檢查課程覆蓋' },
  sendsCoverage: {
    en: (n: number, provider: string) =>
      `Sends ${n} ${n === 1 ? 'question' : 'questions'} ${toWithKey(provider)}, then shows a report, saved with the paper. The questions are not changed.`,
    zh: (n: number, provider: string) => `${zhSend(provider, ` ${n} 條題目`)}，然後顯示報告，並與試卷一併儲存。不會更改題目。`,
  },
  // The paper's topic scope (k-0689), after the line above.
  coverageWithinScope: {
    en: (codes: string) => `Counts within this paper’s topics (${codes}).`,
    zh: (codes: string) => `只計算這份試卷的課題範圍（${codes}）。`,
  },
  analysingQuestions: {
    en: (n: number) => `Matching ${n} ${n === 1 ? 'question' : 'questions'} to the syllabus`,
    zh: (n: number) => `正在把 ${n} 條題目對照課程`,
  },
  coverageHead: {
    en: (hit: number, of: number, pct: string) => `Syllabus coverage: ${hit} of ${of} key points (${pct})`,
    zh: (hit: number, of: number, pct: string) => `課程覆蓋：${of} 個重點中的 ${hit} 個（${pct}）`,
  },
  coverageNotAnalysed: {
    en: (n: number) => `${n} ${n === 1 ? 'question' : 'questions'} not analysed`,
    zh: (n: number) => `${n} 條題目未能分析`,
  },
  coverageNothing: { en: 'No question could be matched to the syllabus', zh: '沒有題目能對照課程' },
  // The whole set (k-0489)
  coverageSetLabel: { en: 'Check coverage for the whole set', zh: '檢查整套試卷的課程覆蓋' },
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the same signature as en
  unitPapers: { en: (n: number): string => (n === 1 ? 'paper' : 'papers'), zh: (_n: number) => '份試卷' },
  setBlank: { en: 'Fewer than two papers of the set have questions', zh: '這套試卷少於兩份有題目' },
  sendsCoverageSet: {
    en: (n: number, papers: number, provider: string) =>
      `Sends ${n} ${n === 1 ? 'question' : 'questions'} from ${papers} papers ${toWithKey(provider)}, then shows one report for the set, saved with each paper. The questions are not changed.`,
    zh: (n: number, papers: number, provider: string) =>
      `${zhSend(provider, ` ${papers} 份試卷共 ${n} 條題目`)}，然後顯示整套試卷的報告，並與每份試卷一併儲存。不會更改題目。`,
  },
  analysingPaper: {
    en: (paper: number, papers: number, n: number) => `Paper ${paper} of ${papers}: matching ${n} ${n === 1 ? 'question' : 'questions'} to the syllabus`,
    zh: (paper: number, papers: number, n: number) => `Paper ${paper}（共 ${papers} 份）：正在把 ${n} 條題目對照課程`,
  },
  coverageSetHead: {
    en: (hit: number, of: number, pct: string) => `Whole set: ${hit} of ${of} key points (${pct})`,
    zh: (hit: number, of: number, pct: string) => `整套試卷：${of} 個重點中的 ${hit} 個（${pct}）`,
  },

  // Saved checks (k-0489 v2)
  coverageSavedLabel: { en: 'Last coverage report', zh: '上次的課程覆蓋報告' },
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the same signature as en
  unitReports: { en: (n: number): string => (n === 1 ? 'report' : 'reports'), zh: (_n: number) => '份報告' },
  coverageSavedLine: {
    en: 'Opens the latest check, saved with this paper. Sends nothing.',
    zh: '打開與這份試卷一併儲存的最近一次檢查。不會傳送任何內容。',
  },
  coverageSavedNone: { en: 'No coverage report is saved with this paper', zh: '這份試卷沒有儲存課程覆蓋報告' },
  coverageSavedHead: {
    en: (day: number, month: number, year: number, hit: number, of: number, pct: string) =>
      `Saved report, ${day} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][month - 1] ?? month} ${year}: ${hit} of ${of} key points (${pct})`,
    zh: (day: number, month: number, year: number, hit: number, of: number, pct: string) =>
      `已儲存的報告（${year}年${month}月${day}日）：${of} 個重點中的 ${hit} 個（${pct}）`,
  },

  // Check question quality
  qualityLabel: { en: 'Check question quality', zh: '檢查題目質素' },
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the same signature as en
  unitQuestions: { en: (n: number) => (n === 1 ? 'question' : 'questions'), zh: (_n: number) => '條題目' },
  questionsBlank: { en: 'These questions are blank', zh: '這些題目是空白的' },
  sendsQuestions: {
    en: (n: number, provider: string) => `Sends ${n} ${n === 1 ? 'question' : 'questions'} ${toWithKey(provider)}. Changes nothing.`,
    zh: (n: number, provider: string) => `${zhSend(provider, ` ${n} 條題目`)}。不會更改任何內容。`,
  },
  checkingQuestions: {
    en: (n: number) => `Checking ${n} ${n === 1 ? 'question' : 'questions'}`,
    zh: (n: number) => `正在檢查 ${n} 條題目`,
  },
  noProblems: {
    en: (total: number) => `No problems found in ${total} ${total === 1 ? 'question' : 'questions'}`,
    zh: (total: number) => `${total} 條題目中沒有發現問題`,
  },
  noProblemsPartial: {
    en: (reviewed: number, total: number) =>
      `No problems found in the ${reviewed} of ${total} ${total === 1 ? 'question' : 'questions'} checked`,
    zh: (reviewed: number, total: number) => `已檢查的 ${reviewed} 條題目（共 ${total} 條）中沒有發現問題`,
  },
  suggested: { en: (text: string) => `Suggested: ${text}`, zh: (text: string) => `建議：${text}` },
  qualityHead: {
    en: (findings: number, total: number) =>
      `${findings} ${findings === 1 ? 'finding' : 'findings'} in ${total} ${total === 1 ? 'question' : 'questions'}`,
    zh: (findings: number, total: number) => `${total} 條題目中有 ${findings} 項發現`,
  },
  qualityWithTail: { en: (head: string, tail: string) => `${head} (${tail})`, zh: (head: string, tail: string) => `${head}（${tail}）` },
  qualityStoppedWith: { en: (message: string) => `stopped: ${message}`, zh: (message: string) => `已停止：${message}` },
  qualityStoppedEarly: { en: 'stopped early', zh: '提早停止' },
  qualityCouldNot: {
    en: (n: number) => `${n} ${n === 1 ? 'question' : 'questions'} could not be checked`,
    zh: (n: number) => `${n} 條題目未能檢查`,
  },
  tailJoin: { en: '; ', zh: '；' },

  // Improve wording (k-0549): an MC question reworded to the HKDSE house style
  polishLabel: { en: 'Improve wording (HKDSE style)', zh: '改善題目字眼（HKDSE 風格）' },
  sendsPolish: {
    en: (n: number, provider: string) =>
      `Sends ${n} MC ${n === 1 ? 'question' : 'questions'} ${toWithKey(provider)}. Nothing changes until you accept.`,
    zh: (n: number, provider: string) => `${zhSend(provider, ` ${n} 條 MC 題目`)}。接受前不會更改任何內容。`,
  },
  polishing: {
    en: (n: number) => `Improving the wording of ${n} ${n === 1 ? 'question' : 'questions'}`,
    zh: (n: number) => `正在改善 ${n} 條題目的字眼`,
  },
  polishKicker: { en: 'Suggested wording', zh: '建議字眼' },
  polishBlockedKicker: { en: 'Not offered', zh: '不會套用' },
  polishBlockedNumbers: {
    en: (detail: string) => `A number changed (${detail}), so this change is not offered.`,
    zh: (detail: string) => `數字有改動（${detail}），因此不會套用這項修改。`,
  },
  polishBlockedOrder: {
    en: 'The options or statements read as reordered, so this change is not offered.',
    zh: '選項或陳述的次序似乎有改動，因此不會套用這項修改。',
  },
  polishBlockedKey: {
    en: (detail: string) => `The AI read a different answer (${detail}), so nothing in this question is offered.`,
    zh: (detail: string) => `AI 讀出的答案不同（${detail}），因此這題的修改都不會套用。`,
  },
  polishAccept: { en: 'Accept', zh: '接受' },
  polishAcceptAll: { en: (n: number) => `Accept all (${n})`, zh: (n: number) => `全部接受（${n}）` },
  polishDiscard: { en: 'Discard', zh: '捨棄' },
  polishDiscardRest: { en: 'Discard the rest', zh: '捨棄其餘' },
  polishHead: {
    en: (changes: number, questions: number) =>
      `${changes} suggested ${changes === 1 ? 'change' : 'changes'} in ${questions} ${questions === 1 ? 'question' : 'questions'}`,
    zh: (changes: number, questions: number) => `${questions} 條題目共 ${changes} 項建議修改`,
  },
  polishLeft: {
    en: (n: number) => `${n} ${n === 1 ? 'suggestion' : 'suggestions'} left`,
    zh: (n: number) => `尚餘 ${n} 項建議`,
  },
  polishAllDone: { en: 'All suggestions dealt with', zh: '所有建議已處理' },
  polishStyle: {
    en: (before: number, after: number) => `HKDSE style notes ${before} → ${after}`,
    zh: (before: number, after: number) => `HKDSE 風格提示 ${before} → ${after}`,
  },
  polishNothing: {
    en: (n: number) => `No wording changes suggested for ${n} ${n === 1 ? 'question' : 'questions'}`,
    zh: (n: number) => `${n} 條題目沒有建議修改的字眼`,
  },
  polishAccepted: {
    en: (n: number) => `Accepted ${n} ${n === 1 ? 'change' : 'changes'}`,
    zh: (n: number) => `已接受 ${n} 項修改`,
  },
  polishChangedSince: {
    en: 'This text changed since the AI read it. Left as it is.',
    zh: '這段文字在 AI 讀取後已有更改，保持原樣。',
  },

  // Regenerate explanation (k-0801): an edited MC question's explanation written again
  regenLabel: { en: 'Regenerate explanation', zh: '重寫解釋' },
  regenCommand: { en: '✦ Regenerate explanation', zh: '✦ 重寫解釋' },
  regenPickOne: { en: 'Select one MC question', zh: '請只選取一條 MC 題目' },
  regenNoKey: { en: 'Set the answer first', zh: '請先設定答案' },
  // Modify can't write an explanation the question doesn't have (k-0971): Write the answer does.
  regenNoneModify: {
    en: 'No explanation yet: use Write the answer in the ✦ Write tab',
    zh: '還沒有解釋：請在「✦ 擬題」分頁用「撰寫答案」撰寫',
  },
  regenNoneAnswers: {
    en: 'No explanation yet: use Write answers & mark scheme',
    zh: '還沒有解釋：請用「撰寫答案及評卷參考」',
  },
  /** Several MC questions at once (k-0907): the first that can't be read, and why. */
  regenWhyFor: { en: (where: string, why: string) => `${where}: ${why}`, zh: (where: string, why: string) => `${where}：${why}` },
  sendsRegen: {
    en: (n: number, provider: string) => `Sends ${n === 1 ? 'this question' : `these ${n} questions`} ${toWithKey(provider)}. Nothing changes until you accept.`,
    zh: (n: number, provider: string) => `${zhSend(provider, n === 1 ? '這條題目' : `這 ${n} 條題目`)}。接受前不會更改任何內容。`,
  },
  regenRunning: {
    en: (n: number) => (n === 1 ? 'Writing the explanation again' : `Writing ${n} explanations again`),
    zh: (n: number) => (n === 1 ? '正在重寫解釋' : `正在重寫 ${n} 條題目的解釋`),
  },
  regenKicker: { en: 'New explanation', zh: '新的解釋' },
  regenWhereExplanation: { en: (where: string) => `${where} · Explanation`, zh: (where: string) => `${where} · 解釋` },
  regenWhereRationale: {
    en: (where: string, letter: string) => `${where} · Option ${letter}`,
    zh: (where: string, letter: string) => `${where} · 選項 ${letter}`,
  },
  regenHead: {
    en: (n: number) => (n === 1 ? 'New explanation: compare it with the old one, then Accept' : `${n} new explanations: compare each with the old one, then Accept`),
    zh: (n: number) => (n === 1 ? '新的解釋：與舊的比較後按「接受」' : `${n} 段新的解釋：逐段與舊的比較後按「接受」`),
  },
  groundedInNotes: { en: (n: number) => `grounded in your notes (${n})`, zh: (n: number) => `已參考你的筆記（${n}）` },
  regenSame: { en: 'The AI wrote the same explanation you have', zh: 'AI 寫出的解釋與現有的相同' },
  regenNothing: { en: (why: string) => `No new explanation: ${why}`, zh: (why: string) => `沒有新的解釋：${why}` },
  regenStopped: { en: 'Stopped. Nothing changed', zh: '已停止，沒有更改任何內容' },

  // Write answers & mark scheme
  writeAnswersLabel: { en: 'Write answers & mark scheme', zh: '撰寫答案及評卷參考' },
  unitParts: { en: 'parts', zh: '個分題' },
  sendsParts: {
    en: (n: number, provider: string) => `Sends ${n} ${n === 1 ? 'part' : 'parts'} ${toWithKey(provider)}`,
    zh: (n: number, provider: string) => `${zhSend(provider, ` ${n} 個分題`)}`,
  },
  changedWhileWriting: { en: 'Changed while writing. Not inserted', zh: '寫入期間已有更改，未有插入' },
  nothingInserted: { en: (tail: string) => `Nothing inserted${tail}`, zh: (tail: string) => `沒有插入任何內容${tail}` },
  filledParts: {
    en: (n: number, tail: string) => `Filled ${n} ${n === 1 ? 'part' : 'parts'}${tail}`,
    zh: (n: number, tail: string) => `已填寫 ${n} 個分題${tail}`,
  },
  tailStopped: { en: ': stopped', zh: '：已停止' },
  tailMessage: { en: (message: string) => `: ${message}`, zh: (message: string) => `：${message}` },

  // Questions from a source
  fromSourceLabel: { en: 'Questions from a source…', zh: '根據資料撰寫題目…' },
  sendsSource: {
    en: (provider: string, makes: string) => `Sends your source ${toWithKey(provider)}; adds ${makes}`,
    zh: (provider: string, makes: string) => `${zhSend(provider, `資料`)}；將加入 ${makes}`,
  },
  makesMcq: { en: (n: number) => `${n} MCQs`, zh: (n: number) => `${n} 條 MCQ` },
  makesStructured: {
    en: (n: number) => `${n === 1 ? 'a' : n} structured question${n === 1 ? '' : 's'}`,
    zh: (n: number) => `${n} 條結構題`,
  },
  makesJoin: { en: ' and ', zh: '和' },
  pasteSource: { en: 'Paste a source', zh: '貼上資料' },
  sourcePlaceholder: {
    en: 'A news extract, a data table described in words…',
    zh: '一段新聞摘錄、用文字描述的數據表…',
  },
  pasteAtLeast: {
    en: (n: number) => `Paste at least ${n} characters of source.`,
    zh: (n: number) => `請貼上至少 ${n} 個字的資料。`,
  },
  writingFromSource: { en: 'Writing questions from your source…', zh: '正在根據你的資料撰寫題目…' },
  stoppedNothingAdded: { en: 'Stopped. Nothing was added.', zh: '已停止，沒有加入任何內容。' },
  notAdded: { en: 'Not added', zh: '未有加入' },
  noneAdded: {
    en: 'No question passed the checks, so nothing was added.',
    zh: '沒有題目通過檢查，所以沒有加入任何內容。',
  },
  notAddedChanged: {
    en: 'Nothing was added: the document changed or is read-only.',
    zh: '沒有加入任何內容：文件已有更改，或屬唯讀。',
  },
  fromYourSource: { en: 'From your source', zh: '來自你的資料' },
  sourceKept: {
    en: (name: string) => `The source is kept as pasted (${name}); Fill missing translates it.`,
    zh: (name: string) => `資料維持貼上時的原貌（${name}）；可用「補上缺少的…」翻譯。`,
  },
  addedQuestions: {
    en: (added: number, failed: number) =>
      `Added ${added} question${added === 1 ? '' : 's'} from your source${failed ? `; ${failed} failed the checks` : ''}.`,
    zh: (added: number, failed: number) =>
      `已根據你的資料加入 ${added} 條題目${failed ? `；${failed} 條未通過檢查` : ''}。`,
  },
});
