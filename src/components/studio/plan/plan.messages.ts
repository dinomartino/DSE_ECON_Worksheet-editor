import { defineMessages } from '@/i18n/catalogue';

/**
 * The ✦ Write chat's plans (k-0876 step 3, DESIGN.md § 3): the plan card (Go / Not that), the
 * question back, and the plan line under the box. A plan is said in one sentence; numbers are
 * the page's ("Q16 (draft)" for a draft that would print as 16).
 */
export const PLAN_MESSAGES = defineMessages({
  q: { en: (n: string) => `Q${n}`, zh: (n: string) => `第 ${n} 題` },
  qDraft: { en: (n: string) => `Q${n} (draft)`, zh: (n: string) => `第 ${n} 題（草稿）` },
  /** A draft of the full-screen studio (k-0905): no paper, so no page number; its own "draft 2" (中文 ends on a character: the sentences put the next word straight after it). */
  draftNo: { en: (n: string) => `draft ${n}`, zh: (n: string) => `第 ${n} 份草稿` },
  /** The last two of a list ("Q4 and Q5" / 「第 4 題、第 5 題」); `words.ts:listWords` joins the rest. */
  listLast: { en: (head: string, last: string) => `${head} and ${last}`, zh: (head: string, last: string) => `${head}、${last}` },
  listSep: { en: ', ', zh: '、' },

  // One sentence per plan.
  newMc: { en: (n: number) => (n === 1 ? 'Write 1 new MC' : `Write ${n} new MC`), zh: (n: number) => `擬寫 ${n} 條新 MC` },
  newLq: { en: (n: number) => (n === 1 ? 'Write a new LQ' : `Write ${n} new LQs`), zh: (n: number) => `擬寫 ${n} 條新 LQ` },
  newMcLike: { en: (n: number, like: string) => `Write ${n} new MC like ${like}`, zh: (n: number, like: string) => `仿照${like}擬寫 ${n} 條新 MC` },
  /** An MC plan at the level the words asked for (k-0908: "for my weaker students"); `level` is `levelEasier` / `levelHarder`. */
  newMcLevel: { en: (n: number, level: string) => `Write ${n} ${level} MC`, zh: (n: number, level: string) => `擬寫 ${n} 條${level}的新 MC` },
  newMcLevelLike: { en: (n: number, level: string, like: string) => `Write ${n} ${level} MC like ${like}`, zh: (n: number, level: string, like: string) => `仿照${like}擬寫 ${n} 條${level}的新 MC` },
  levelEasier: { en: 'easier', zh: '較易' },
  levelHarder: { en: 'harder', zh: '較難' },
  newLqLike: { en: (n: number, like: string) => `Write ${n === 1 ? 'a new LQ' : `${n} new LQs`} like ${like}`, zh: (n: number, like: string) => `仿照${like}擬寫 ${n} 條新 LQ` },
  /** A data-response question (k-1029): Go makes its plan, never the whole DRQ. */
  newDrq: { en: 'Plan a new DRQ', zh: '計劃一條新的資料回應題' },
  newDrqLike: { en: (like: string) => `Plan a new DRQ like ${like}`, zh: (like: string) => `仿照${like}計劃一條新的資料回應題` },
  /** With its type (k-1137): "Draft Q5 (LQ)". */
  draftIntoKind: { en: (q: string, kind: string) => `Draft ${q} (${kind})`, zh: (q: string, kind: string) => `擬寫${q}（${kind}）` },
  draftInto: { en: (q: string) => `Draft ${q}`, zh: (q: string) => `擬寫${q}` },
  harder: { en: (q: string) => `Make ${q} harder`, zh: (q: string) => `把${q}改難` },
  easier: { en: (q: string) => `Make ${q} easier`, zh: (q: string) => `把${q}改易` },
  reword: { en: (q: string) => `Reword ${q}`, zh: (q: string) => `把${q}換個說法` },
  focus: { en: (q: string) => `Change what ${q} tests`, zh: (q: string) => `改變${q}的考核重點` },
  change: { en: (q: string) => `Change ${q}`, zh: (q: string) => `修改${q}` },
  changeParts: { en: (q: string, parts: string) => `Change ${q}'s ${parts}`, zh: (q: string, parts: string) => `修改${q}的${parts}` },
  rewrite: { en: (qs: string) => `Rewrite ${qs}, one card each`, zh: (qs: string) => `改寫${qs}，每題一張卡` },
  rewordMany: { en: (qs: string) => `Reword ${qs}, one card each`, zh: (qs: string) => `把${qs}換個說法，每題一張卡` },
  explanation: { en: (qs: string, n: number) => (n === 1 ? `Write a new explanation for ${qs}` : `Write new explanations for ${qs}`), zh: (qs: string, n: number) => (n === 1 ? `為${qs}重寫解釋` : `分別為${qs}重寫解釋`) },
  wording: { en: (qs: string) => `Improve the wording of ${qs}`, zh: (qs: string) => `改善${qs}的字眼` },
  answer: { en: (qs: string) => `Answer about ${qs}; nothing changes`, zh: (qs: string) => `解答有關${qs}的問題，不作修改` },
  answerNone: { en: 'Answer your question; nothing changes', zh: '解答你的問題，不作修改' },
  /** The answer's words when none came back (it is kept in the chat as said). */
  noAnswer: { en: 'No answer came back. Try again, or ask it another way.', zh: '未能取得回答。請再試，或換個問法。' },

  // The parts a change touches, as words.
  partStem: { en: 'stem', zh: '題幹' },
  partOptions: { en: 'options', zh: '選項' },
  /** Some options by letter ("options A, D", k-0964). */
  partOptionsSome: { en: (letters: string) => (letters.length === 1 ? `option ${letters}` : `options ${letters}`), zh: (letters: string) => `選項 ${letters}` },
  letterSep: { en: ', ', zh: '、' },
  partStatements: { en: 'statements', zh: '陳述' },
  partAnswer: { en: 'answer', zh: '答案' },
  partExplanation: { en: 'explanation', zh: '解釋' },
  partDiagram: { en: 'diagram', zh: '圖表' },
  partTable: { en: 'table', zh: '表格' },
  partNumbers: { en: 'numbers', zh: '數字' },
  partLanguage: { en: 'language', zh: '語言' },

  // The card.
  cardTitle: { en: 'Plan', zh: '計劃' },
  go: { en: 'Go', zh: '開始' },
  goCost: { en: (credits: string) => `Go · about ${credits}`, zh: (credits: string) => `開始 · 約 ${credits} 點` },
  notThat: { en: 'Not that', zh: '不是這個' },
  notThatTitle: { en: 'Other readings of your message', zh: '你的訊息的其他理解' },
  sayAnother: { en: 'Or say it another way…', zh: '或者換個說法……' },
  somethingElse: { en: 'Something else? Type it below.', zh: '其他要求？請在下面輸入。' },
  went: { en: 'Done as planned', zh: '已按計劃進行' },
  wentWhat: { en: (what: string) => `Done: ${what}`, zh: (what: string) => `已進行：${what}` },
  droppedWhat: { en: (what: string) => `Not done: ${what}`, zh: (what: string) => `沒有進行：${what}` },
  notYet: { en: 'The chat can’t do this one yet.', zh: '對話暫時未能做到這一項。' },
  // A plan's details (DESIGN § 4): notes, MC or LQ, LQs one after another.
  withNotes: { en: 'with your notes', zh: '參考你的筆記' },
  kindTitleDrq: { en: 'Write MC, an LQ or a DRQ (Auto decides from your words, the section at the cursor and your references)', zh: '擬寫 MC、LQ 或資料回應題（自動按你的字眼、游標所在部分及參考題決定）' },
  kindTitle: { en: 'Write MC or LQ (⚙ New questions: Auto decides from your words, the section at the cursor and your references)', zh: '擬寫 MC 或 LQ（⚙ 新題目：自動，按你的字眼、游標所在部分及參考題決定）' },
  lqOneByOne: { en: 'one after another', zh: '逐條擬寫' },
  drqSteps: { en: 'first a plan for you to check, then the whole DRQ', zh: '先給你看計劃，再擬寫整條題目' },
  drqOne: { en: 'one at a time', zh: '每次一條' },
  notYetDrq: { en: 'A DRQ belongs in Paper 2: open a Paper 2 or a worksheet to plan one.', zh: '資料回應題屬於 Paper 2：請打開一份 Paper 2 或工作紙再計劃。' },
  typeDrq: { en: 'DRQ', zh: '資料回應題' },
  lqAtMost: { en: (n: number) => `at most ${n} at a time`, zh: (n: number) => `每次最多 ${n} 條` },
  tryAgain: { en: 'Try again', zh: '再試一次' },
  stopReading: { en: 'Stop', zh: '停止' },
  switched: { en: (what: string) => `You chose: ${what}`, zh: (what: string) => `你選了：${what}` },
  dropped: { en: 'Not done', zh: '沒有進行' },
  readCost: { en: (credits: string) => `Reading your message used ${credits} credits.`, zh: (credits: string) => `讀你的訊息用了 ${credits} 點。` },
  reading: { en: 'Reading your message…', zh: '正在讀你的訊息……' },

  // The question back.
  askWhat: { en: 'What would you like me to do?', zh: '你想我做甚麼？' },
  /** The words may mean either (k-1137): "MC" is the question, or marginal cost. */
  askKind: { en: 'Do you want a multiple-choice question or a long question?', zh: '你想要選擇題還是長題目？' },
  askKindWhy: { en: '“MC” can also mean marginal cost, so I’m checking first.', zh: '「MC」亦可以指邊際成本，所以先問清楚。' },
  askBoth: { en: 'Which one first? I write one kind at a time.', zh: '先寫哪一種？我每次只寫一種。' },
  /** An LQ asked for where only MC can go (k-1137). */
  onlyMcPaper: { en: 'You asked for a long question, but Paper 1 holds MC only.', zh: '你要求長題目，但 Paper 1 只有 MC。' },
  onlyMcStudio: { en: 'You asked for a long question, but this page writes MC only. For an LQ, open a paper and use ✦ Write.', zh: '你要求長題目，但這一頁只寫 MC。要 LQ，請打開一份試卷並使用 ✦ 擬寫。' },
  /** A question's type can't be changed (k-1137): another is written like it, and it stays. */
  newKindOf: { en: (q: string) => `${q} stays as it is.`, zh: (q: string) => `${q}維持不變。` },
  askAbout: { en: (qs: string) => `What would you like me to do with ${qs}?`, zh: (qs: string) => `你想對${qs}做甚麼？` },
  askNumber: { en: 'Which question do you mean? Type its number, for example "Q3".', zh: '你指哪一題？請輸入題號，例如「第 3 題」。' },
  askNothing: { en: 'Pick one; nothing is spent until you do.', zh: '揀一個先會用點數。' },

  // The plan line under the box.
  lineEmpty: { en: 'Nothing is spent until you send.', zh: '傳送前不會用點數。' },
  lineSure: { en: (what: string) => `→ ${what}`, zh: (what: string) => `→ ${what}` },
  lineAskKind: { en: 'MC or long question? Send asks you first · nothing spent', zh: 'MC 還是長題目？傳送後先問你 · 不用點數' },
  lineRead: { en: 'I’ll read this first, then say what I’ll do and its cost.', zh: '我會先讀你的訊息，再說明會做甚麼及所需點數。' },
  lineGo: { en: (credits: string) => `Go spends about ${credits}.`, zh: (credits: string) => `按「開始」約用 ${credits} 點。` },
  lineWaiting: { en: 'Pick one above, or type something else.', zh: '在上面揀一個，或輸入其他要求。' },
  lineReadJev: { en: (credits: string) => `I’ll read this first · under ${credits}, more if it needs a closer read`, zh: (credits: string) => `我會先讀你的訊息 · 少於 ${credits} 點，需要細讀時會多一點` },
  lineNotRight: { en: 'Not right?', zh: '不對？' },
  lineNotRightTitle: { en: 'See the other readings before you send', zh: '傳送前看看其他理解' },
  /** D (k-0964): sure of the question, not of the part; Send shows the card, nothing is read. */
  lineConfirm: { en: (what: string) => `→ ${what}? Send shows it to check first · nothing spent`, zh: (what: string) => `→ ${what}？傳送後先給你確認 · 不用點數` },

  // The target chips under the box (k-0964 B).
  chipsLabel: { en: 'What this message touches', zh: '這個訊息會改的部分' },
  chipStem: { en: 'Stem', zh: '題幹' },
  chipOptions: { en: 'Options', zh: '選項' },
  chipKey: { en: 'Key', zh: '答案' },
  chipExplanation: { en: 'Explanation', zh: '解釋' },
  chipWhole: { en: 'Whole', zh: '整題' },
  chipNew: { en: '+ New', zh: '＋新題' },
  chipAsk: { en: '? Ask', zh: '？問' },
  chipOptionTitle: { en: (letter: string) => `Option ${letter}`, zh: (letter: string) => `選項 ${letter}` },
  chipsTapped: { en: 'Your pick: Send runs it as shown', zh: '你揀的：傳送就照這樣做' },
});
