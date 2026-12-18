import { defineMessages } from '@/i18n/catalogue';

/**
 * ✦ Draft this question / ✦ Modify this question (u-x2xl): ⌘K's two commands (the ✦ AI menu's
 * rows went into Write with AI… in k-0827 step 5) and the chat in the ✦ Write tab (Draft u-cq0j, Modify and its quick actions k-0808). Terms as
 * `docs/design/ui-language.md`: 題目, 分題, 選項, 答案, 評分準則, 復原. The quick actions' names
 * are Rewrite question's (改變考核重點, 換個說法), so a teacher who knew them finds them here.
 */
export const QUESTION_CHAT_MESSAGES = defineMessages({
  draftCommand: { en: '✦ Draft this question…', zh: '✦ 擬寫這條題目…' },
  modifyCommand: { en: '✦ Modify this question…', zh: '✦ 修改這條題目…' },

  // The question as the ✦ Write chat's target (k-0827 step 3): the chip, another selected question, the quick buttons.
  targetDraft: { en: (where: string) => `Draft ${where}`, zh: (where: string) => `擬寫${where}` },
  targetModify: { en: (where: string) => `Modify ${where}`, zh: (where: string) => `修改${where}` },
  otherChip: { en: (where: string) => `${where} selected`, zh: (where: string) => `已選取${where}` },
  quickHarder: { en: 'Harder', zh: '較難' },
  quickEasier: { en: 'Easier', zh: '較易' },
  // Whole ✦ AI tools as quick buttons (k-0827 step 5): their cards sit by the page's text.
  quickExplanation: { en: 'New explanation', zh: '重寫解釋' },
  quickExplanationHelp: {
    en: 'Writes the explanation and the options’ reasons again from the question as it is now; each new text is a card by the old one',
    zh: '按現時的題目重寫解釋及各選項的理據；每段新文字會以卡片顯示在原文旁',
  },
  quickWording: { en: 'Improve wording', zh: '改善字眼' },
  quickWordingHelp: {
    en: 'HKDSE style: better wording, grammar and structure; each change is a card by its text, and numbers and the key never move',
    zh: '按 HKDSE 風格改善字眼、文法及結構；每項修改會以卡片顯示在原文旁，數字及答案不會更改',
  },
  // Write the answer (k-0971, u-sz5w): the answers a question lacks, as one card.
  quickAnswer: { en: 'Write the answer', zh: '撰寫答案' },
  quickAnswerHelp: {
    en: 'Writes what this question has no answer for: a model answer and marking points for each part, or an MC’s explanation. Shown as a card; nothing changes until you accept, and an answer you have stays',
    zh: '為這條題目未有答案的部分撰寫答案：每個分題的建議答案及評分要點，或 MC 的解說。會以卡片顯示；你接受前不會更改任何內容，已有的答案亦不會被取代',
  },
  askAnswer: { en: 'Write the answer.', zh: '撰寫答案。' },
  answerSummary: { en: 'A model answer for the parts that had none. Check it, then accept.', zh: '為未有答案的分題寫了建議答案。請先檢查，再接受。' },
  answerSummaryScheme: {
    en: 'A model answer and marking points for the parts that had none. The points add up to each part’s marks. Check them, then accept.',
    zh: '為未有答案的分題寫了建議答案及評分要點，各分題的要點分數合共等於該分題的分數。請先檢查，再接受。',
  },
  answerSummaryMc: { en: 'An explanation of the answer. Check it, then accept.', zh: '為答案寫了解說。請先檢查，再接受。' },
  answerHasAll: {
    en: 'This question already has its answers, so nothing was written. To change one, say what to change.',
    zh: '這條題目已有答案，所以沒有撰寫。如要修改，請說明要改甚麼。',
  },
  // Changing an answer or its marking scheme (u-ud5k), before and after.
  answerSummaryChange: { en: 'The answer, changed as you asked. Check it, then accept.', zh: '已按你的要求修改答案。請先檢查，再接受。' },
  answerSummaryChangeScheme: {
    en: 'The answer and marking scheme, changed as you asked. Each part’s scheme still adds up to its marks. Check them, then accept.',
    zh: '已按你的要求修改答案及評分準則，各分題的評分準則合共仍等於該分題的分數。請先檢查，再接受。',
  },
  answerNoChange: {
    en: 'Nothing in the answers needed changing for that, so nothing was changed. Say which part and what to change.',
    zh: '按這個要求，答案毋須修改，所以沒有更改。請說明要改哪個分題及改甚麼。',
  },
  proposalAnswerChange: { en: 'Proposed change to the answer', zh: '建議修改答案' },
  answerSchemeTotal: { en: (n: number) => `Awards ${n} ${n === 1 ? 'mark' : 'marks'} in all`, zh: (n: number) => `合共 ${n} 分` },
  answerAfterAcceptChange: {
    en: 'Accept replaces these in the teacher version; Undo puts them back. Or say what to change first.',
    zh: '接受後會取代教師版中的這些內容，可按「復原」還原；亦可先說明要改甚麼。',
  },
  proposalAnswer: { en: 'Proposed answer', zh: '建議的答案' },
  answerWhole: { en: 'The question', zh: '整條題目' },
  answerKept: { en: (parts: string) => `Already answered, left as it is: ${parts}.`, zh: (parts: string) => `已有答案，保持原樣：${parts}。` },
  answerNotWritten: { en: 'Not written', zh: '未能撰寫' },
  answerKeyCheck: {
    en: (key: string, ai: string) => `Your answer is ${key}, but the AI reads ${ai} as correct. The explanation is for ${key}, and the key is not changed: check it.`,
    zh: (key: string, ai: string) => `你的答案是 ${key}，但 AI 認為 ${ai} 才正確。解說按 ${key} 撰寫，答案不會自動更改，請檢查。`,
  },
  answerAfterAccept: {
    en: 'Accept puts it in the teacher version, where you can edit it. Or say what to change first.',
    zh: '接受後會放入教師版，你可在那裏修改；亦可先說明要改甚麼。',
  },
  answerFollowed: { en: (labels: string) => `Marking points in the style of ${labels}`, zh: (labels: string) => `評分要點參考 ${labels} 的寫法` },
  askHarder: { en: 'Make it harder, on the same topic and in the same form.', zh: '提高難度，課題及形式不變。' },
  askEasier: { en: 'Make it easier, on the same topic and in the same form.', zh: '降低難度，課題及形式不變。' },
  keyPointAiShort: { en: 'AI picks key point', zh: 'AI 選課題重點' },
  partsN: { en: (n: number) => (n === 1 ? '1 part' : `${n} parts`), zh: (n: number) => `${n} 個分題` },

  // Draft this question in the ✦ Write tab (u-cq0j).
  draftThatOne: { en: (where: string) => `Draft ${where} instead`, zh: (where: string) => `改為擬寫${where}` },

  // Modify this question in the ✦ Write tab, and its quick actions (k-0808).
  modifyThatOne: { en: (where: string) => `Modify ${where} instead`, zh: (where: string) => `改為修改${where}` },
  introModifyKeeps: {
    en: 'EDB terms and your chosen wordings are kept. Pictures, tables and charts stay.',
    zh: '會保留 EDB 用詞及你選定的字眼；圖片、表格及圖表亦會保留。',
  },
  quickGroup: { en: 'Quick changes', zh: '快速修改' },
  quickFocus: { en: 'Change the focus', zh: '改變考核重點' },
  quickFocusHelp: { en: 'Test another concept, skill or situation, in the same form.', zh: '以相同題型考核另一個概念、技巧或情境。' },
  quickReword: { en: 'Reword', zh: '換個說法' },
  quickRewordHelp: { en: 'Same meaning, numbers and answer, in other words.', zh: '意思、數字及答案不變，用另一種說法。' },
  quickLeave: { en: 'Back to a free request', zh: '返回自由輸入' },
  focusLabel: { en: 'What should it test instead?', zh: '要改為考核甚麼？' },
  focusPlaceholder: {
    en: 'For example: price elasticity of supply instead of demand; ask students to evaluate the policy',
    zh: '例如：改考供應的價格彈性而非需求；要求學生評鑑該政策',
  },
  before: { en: 'Before', zh: '原文' },
  after: { en: 'After', zh: '修改後' },
  settings: { en: 'For this question', zh: '這條題目的設定' },
  settingsNote: { en: 'Filled in from the question and the paper. Change any of them; none is required.', zh: '已按題目及試卷填好，可隨意更改，全部可選。' },
  keyPointRow: { en: 'Key point', zh: '課題重點' },
  keyPointAi: { en: 'The AI picks it from your words and references', zh: 'AI 會按你的文字及參考題選定' },
  keyPointRemove: { en: 'Let the AI pick the key point', zh: '由 AI 選定課題重點' },
  levelRow: { en: 'Level', zh: '程度' },
  levelEasier: { en: 'Easier', zh: '較易' },
  levelSame: { en: 'HKDSE', zh: 'HKDSE 程度' },
  levelHarder: { en: 'Harder', zh: '較難' },
  formRow: { en: 'Form', zh: '形式' },
  any: { en: 'Any', zh: '不限' },
  formPlain: { en: 'Plain', zh: '一般' },
  formCombination: { en: 'Statements', zh: '陳述題' },
  formCombinationTitle: { en: 'A combination item: statements (1), (2), (3) and options such as "(1) and (2) only"', zh: '組合題：陳述 (1)、(2)、(3)，選項如「只有(1)及(2)」' },
  marksRow: { en: 'Marks', zh: '分數' },
  partsRow: { en: 'Parts', zh: '分題' },
  examples: { en: 'Also learn from real long questions on this key point (past papers and yours)', zh: '同時參考此課題重點的真實長題目（歷屆試題及你的題目）' },
  removeRef: { en: (label: string) => `Remove ${label}`, zh: (label: string) => `移除 ${label}` },
  refsFull: { en: 'You can use up to 3 reference questions.', zh: '最多可用 3 條參考題。' },
  draftGo: { en: 'Draft', zh: '擬寫' },
  placeholderPane: { en: 'Anything else? For example: about rice, with a calculation (optional)', zh: '還有其他要求？例如：關於白米，包括計算（可選）' },
  placeholderPaneFollow: { en: 'Ask for a change, or Draft again with new settings', zh: '可要求修改，或更改設定後再擬寫' },
  fromSettings: { en: 'Draft it from the settings', zh: '按設定擬寫' },
  followed: { en: (labels: string) => `Following ${labels}`, zh: (labels: string) => `參考：${labels}` },
  groundedInNotes: { en: (n: number) => `Grounded in your notes (${n})`, zh: (n: number) => `已參考你的筆記（${n}）` },
  groundedTitle: {
    en: 'Written with passages from your teaching notes on DSEcon Mentor. The notes stay on Mentor.',
    zh: '撰寫時參考了你在 DSEcon Mentor 上的教學筆記。筆記只留在 Mentor。',
  },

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
  /** k-0964 B: what the AI changed outside the parts picked on the chips, left as it was. */
  outsideKept: { en: (what: string) => `Left as it was, outside what you picked: ${what}.`, zh: (what: string) => `不在你揀的部分，保持原樣：${what}。` },
  outsideAll: { en: 'Everything it changed was outside what you picked, so nothing changes. Try again, or pick other parts.', zh: '它改的都不在你揀的部分，所以沒有改動。請再試，或揀其他部分。' },
  outsideTable: { en: 'a table’s rows or columns', zh: '表格的行或列' },
  outsideFigure: { en: 'a figure’s shape', zh: '圖表的形狀' },
  outsideSep: { en: ', ', zh: '、' },
  /** I (k-0964): a proposal still waiting when the teacher types again. */
  pendingLine: { en: (where: string) => `A change to ${where} is waiting above. Accept it, or send to ask for another.`, zh: (where: string) => `上面有${where}的修改等你決定。可以接受，或傳送訊息要另一個版本。` },
  pendingAccept: { en: 'Accept', zh: '接受' },
  pendingShow: { en: 'Show it', zh: '查看' },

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
    en: 'This question changed after this proposal was made (by you or another tool), so it can’t be accepted as it is. Re-run it on the question as it is now, or discard it.',
    zh: '提出這個建議後，題目已有改動（由你或其他工具所改），因此不能直接接受。可按現時的題目重新執行，或捨棄這個建議。',
  },
  rerun: { en: 'Re-run on current question', zh: '按現時題目重新執行' },
  gone: { en: 'This question is no longer on the paper.', zh: '這條題目已不在試卷上。' },
  done: { en: 'Done', zh: '完成' },

  stem: { en: 'Stem', zh: '題幹' },
  option: { en: (letter: string) => `Option ${letter}`, zh: (letter: string) => `選項 ${letter}` },
  statement: { en: (n: string) => `Statement ${n}`, zh: (n: string) => `陳述 ${n}` },
  part: { en: (label: string) => `Part ${label}`, zh: (label: string) => `分題 ${label}` },
  // k-0887: a table cell a Modify proposal changes (numbers from 1).
  cell: { en: (table: string, row: string, column: string) => `Table ${table}, row ${row}, column ${column}`, zh: (table: string, row: string, column: string) => `表 ${table}，第 ${row} 行第 ${column} 欄` },
  marks: { en: (n: number) => (n === 1 ? '1 mark' : `${n} marks`), zh: (n: number) => `${n} 分` },
  answerKey: { en: (letter: string) => `Answer: ${letter}`, zh: (letter: string) => `答案：${letter}` },
  figureText: { en: (figure: string, what: string) => `Figure ${figure}: ${what}`, zh: (figure: string, what: string) => `圖 ${figure}：${what}` },
  figureOp: { en: (figure: string, what: string) => `Figure ${figure}: ${what}`, zh: (figure: string, what: string) => `圖 ${figure}：${what}` },
  tableReshaped: { en: (table: string, from: string, to: string) => `Table ${table}: ${from} rows × columns → ${to}`, zh: (table: string, from: string, to: string) => `表 ${table}：${from}（行 × 欄）→ ${to}` },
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
  warnNumbers: { en: (where: string, detail: string) => `${where}: a number changed (${detail}).`, zh: (where: string, detail: string) => `${where}：數字有改動（${detail}）。` },
  warnOrder: { en: 'The options or statements read as moved.', zh: '選項或陳述的次序似乎有改動。' },
  warnKey: {
    en: (from: string, to: string) => `The AI reads ${to} as the answer now, not ${from}. The key is not changed: check it.`,
    zh: (from: string, to: string) => `AI 認為答案現在是 ${to}，而非 ${from}。答案不會自動更改，請檢查。`,
  },
  warnAnswer: { en: (why: string) => `The answer or marking scheme may no longer fit${why ? `: ${why}` : '.'}`, zh: (why: string) => `答案或評分準則可能已不適用${why ? `：${why}` : '。'}` },
  // k-0970: a long question's layout changed on the computer (no AI), before and after.
  proposalLayout: { en: 'Proposed layout', zh: '建議的版面' },
  layoutSummary: {
    en: (where: string) => `${where}'s new layout. The words, marks, marking scheme and answer lines move with each part. Nothing changes until you accept.`,
    zh: (where: string) => `${where}的新版面。各分題的文字、分數、評分準則和答題線會一併移動。接受之前，題目不會改動。`,
  },
  layoutSplitSummary: {
    en: (where: string) => `${where}'s new layout. The AI wrote the new parts' words; the marking points and answer lines moved with them. Check the wording, then accept.`,
    zh: (where: string) => `${where}的新版面。新分題的文字由 AI 撰寫，評分準則和答題線已隨之移動。請先檢查文字，再接受。`,
  },
  layoutWrote: { en: 'New wording:', zh: '新文字：' },
  layoutSchemeOff: {
    en: (places: string) => `The marking points under ${places} do not add up to its marks. Check them.`,
    zh: (places: string) => `${places}的評分點總分與分數不符，請檢查。`,
  },
  layoutSame: { en: (where: string) => `${where} already has that layout. Nothing to change.`, zh: (where: string) => `${where}已經是這個版面，毋須改動。` },
  layoutNow: { en: (total: number) => `Now (${total} marks):`, zh: (total: number) => `現在（共 ${total} 分）：` },
  layoutAfter: { en: (total: number) => `After Accept (${total} marks):`, zh: (total: number) => `接受後（共 ${total} 分）：` },
  layoutItem: { en: (label: string, marks: number) => `${label} ${marks} mark${marks === 1 ? '' : 's'}`, zh: (label: string, marks: number) => `${label} ${marks} 分` },
  layoutWhole: { en: 'one task, no parts', zh: '一題，不分題' },
  layoutCannotShared: {
    en: 'That layout cannot be made exactly: the sub-parts share one marks label and have no marks of their own. Give each sub-part its marks first, then ask again.',
    zh: '未能準確改成這個版面：這些小題共用一個分數，沒有各自的分數。請先為每個小題設定分數，再試一次。',
  },
  layoutCannotScheme: {
    en: 'That layout cannot be made exactly: the marking schemes have levels, EC or more than one approach, so they cannot simply be joined. Change them by hand, or ask Modify.',
    zh: '未能準確改成這個版面：評分準則有分級、表達分或多於一個答題方向，不能直接合併。請自行修改，或用「修改」。',
  },
  layoutCannotAnswer: {
    en: 'That layout cannot be made exactly: an answer, marking scheme or answer graph is written for the whole group, and it would have no part to go with.',
    zh: '未能準確改成這個版面：有答案、評分準則或答題坐標圖屬於整組小題，改動後沒有對應的分題。',
  },
  layoutCannotLeadIn: {
    en: 'That layout cannot be made exactly: a part has a lead-in printed above it, which would end up inside another part’s words.',
    zh: '未能準確改成這個版面：有分題上方印有引言，改動後引言會混入另一分題的文字。',
  },
  layoutCannotSize: {
    en: 'That layout cannot be made: a long question has one to five parts, each with at most four sub-parts.',
    zh: '未能改成這個版面：一條長題目有一至五個分題，每個分題最多四個小題。',
  },
  layoutCannotGroup: {
    en: 'That layout cannot be made exactly: a part holding sub-parts cannot be merged or grouped again. Name its sub-parts instead, e.g. (b)(i).',
    zh: '未能準確改成這個版面：有小題的分題不能合併或再組合。請改為指明小題，例如 (b)(i)。',
  },
  layoutCannotCross: {
    en: 'That layout cannot be made as asked: the places named are in different lists (a part and another part’s sub-part). Name parts with parts, or sub-parts of one part.',
    zh: '未能照所述改動版面：所指的位置不在同一層（分題與另一分題的小題）。請指明同一層的分題，或同一分題內的小題。',
  },
  english: { en: 'EN', zh: 'EN' },
  chinese: { en: '中', zh: '中' },
});
