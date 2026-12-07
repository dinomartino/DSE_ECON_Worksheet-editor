import { defineMessages } from '@/i18n/catalogue';

/**
 * ✦ Make diagrams for this question (k-0764): the doors, the dialog, each card, and the reasons
 * the free reading or an engine leaves something alone. Terms as `docs/design/ui-language.md`:
 * 圖表, 評卷參考, 教師版, 學生版; "model diagram" is Add model diagram's 參考圖表.
 */
export const MAKE_MESSAGES = defineMessages({
  // Doors
  verbLabel: { en: 'Make diagrams for this question', zh: '為此題製作圖表' },
  verbUnit: { en: 'diagrams', zh: '個圖表' },
  verbSends: {
    en: (provider: string) => `Sends the question, its answers and its pictures to ${provider}`,
    zh: (provider: string) => `把題目、答案及圖片傳送至 ${provider}`,
  },
  verbNothing: { en: 'Nothing in this question calls for a diagram', zh: '此題沒有需要繪製的圖表' },
  verbPickFirst: { en: 'Pick a question first: its ✦ AI chip, or select it', zh: '請先選擇一題：按題目的 ✦ AI，或選取該題' },
  verbOpened: { en: 'Opened Make diagrams.', zh: '已開啟「製作圖表」。' },
  command: { en: '✦ Make diagrams for this question', zh: '✦ 為此題製作圖表' },

  // The dialog
  heading: { en: (n: number) => `Diagrams for Question ${n}`, zh: (n: number) => `第 ${n} 題的圖表` },
  intro: {
    en: 'Each diagram is a proposal. Nothing in your paper changes until you accept it. Answer drawings are red and print only in the Teacher version and the marking scheme.',
    zh: '每個圖表都只是建議，你接受之前試卷不會有任何改動。答案繪圖以紅色顯示，只會在教師版及評卷參考中列印。',
  },
  nothingToMake: {
    en: 'Nothing in this question calls for a diagram: no picture of one, no figure the words point at, and no answer that draws. No credits were used.',
    zh: '此題沒有需要繪製的圖表：沒有圖表的圖片、沒有文字提及而欠缺的圖，亦沒有需要繪圖的答案。沒有使用點數。',
  },
  running: { en: (done: number, total: number) => `Working on diagram ${done} of ${total}…`, zh: (done: number, total: number) => `正在處理第 ${done} 個圖表（共 ${total} 個）…` },
  stop: { en: 'Stop', zh: '停止' },
  stopped: { en: 'Stopped. The diagrams already made are kept below.', zh: '已停止。已完成的圖表保留在下面。' },
  continueRun: { en: 'Continue', zh: '繼續' },
  continueHint: {
    en: 'Continue makes only the diagrams not made yet; nothing finished is sent again.',
    zh: '「繼續」只會製作尚未完成的圖表，已完成的不會再次傳送。',
  },
  close: { en: 'Close', zh: '關閉' },
  keptNote: {
    en: 'Diagrams you have not decided on stay with this paper on this computer for 7 days; the mark on the question opens them again.',
    zh: '未決定的圖表會在這部電腦上隨此試卷保留 7 天；按題目上的標記即可再次開啟。',
  },
  discardRest: { en: 'Discard the rest', zh: '捨棄其餘' },
  allQuestions: { en: '← All questions', zh: '← 所有題目' },
  acceptAll: { en: (n: number) => `Accept all without problems (${n})`, zh: (n: number) => `接受所有沒有問題的圖表（${n}）` },
  usedCredits: { en: (n: string) => `Used ${n} credits.`, zh: (n: string) => `已用 ${n} 點。` },
  leftAlone: { en: 'Left alone', zh: '不作處理' },

  // The whole paper (step 2)
  paperVerbLabel: { en: 'Make diagrams for the whole paper', zh: '為整份試卷製作圖表' },
  paperCommand: { en: '✦ Make diagrams for the whole paper', zh: '✦ 為整份試卷製作圖表' },
  paperVerbNothing: { en: 'Nothing in this paper calls for a diagram', zh: '此試卷沒有需要繪製的圖表' },
  paperSends: {
    en: (provider: string) => `Sends each question, its answers and its pictures to ${provider}, one at a time, after you confirm the list`,
    zh: (provider: string) => `確認清單後，逐題把題目、答案及圖片傳送至 ${provider}`,
  },
  paperHeading: { en: 'Diagrams for the whole paper', zh: '整份試卷的圖表' },
  paperSummary: { en: (n: number, total: number) => `Make diagrams in ${n} of ${total} questions:`, zh: (n: number, total: number) => `為 ${total} 題中的 ${n} 題製作圖表：` },
  paperNothing: {
    en: 'Nothing in this paper calls for a diagram: no picture of one, no figure the words point at, and no answer that draws. No credits were used.',
    zh: '此試卷沒有需要繪製的圖表：沒有圖表的圖片、沒有文字提及而欠缺的圖，亦沒有需要繪圖的答案。沒有使用點數。',
  },
  countPictures: { en: (n: number) => `${n} ${n === 1 ? 'picture' : 'pictures'} to turn into diagrams`, zh: (n: number) => `${n} 張圖片轉為圖表` },
  countFigures: { en: (n: number) => `${n} missing ${n === 1 ? 'figure' : 'figures'}`, zh: (n: number) => `${n} 個欠缺的圖` },
  countAnswers: { en: (n: number) => `${n} answer ${n === 1 ? 'diagram' : 'diagrams'}`, zh: (n: number) => `${n} 個答案圖表` },
  questionLabel: { en: (n: number) => `Question ${n}`, zh: (n: number) => `第 ${n} 題` },
  untickHint: { en: 'Untick a question to leave it out. Nothing is sent until you press Make.', zh: '取消剔選即可略過該題。按「製作」之前不會傳送任何內容。' },
  keptRow: {
    en: (n: number) => `${n} from an earlier run still to review, so it is unticked`,
    zh: (n: number) => `有 ${n} 個較早製作的圖表待檢視，故未剔選`,
  },
  open: { en: 'Open', zh: '開啟' },
  makeIn: { en: (n: number) => `Make diagrams in ${n} ${n === 1 ? 'question' : 'questions'}`, zh: (n: number) => `為 ${n} 題製作圖表` },
  mayCover: {
    en: (credits: string, k: number, n: number) => `Your ${credits} credits may cover about ${k} of the ${n} questions. It stops cleanly when credits run out and keeps what is finished.`,
    zh: (credits: string, k: number, n: number) => `你的 ${credits} 點或只足夠約 ${n} 題中的 ${k} 題。點數用完時會停止，並保留已完成的圖表。`,
  },
  groupPictures: {
    en: (done: number, total: number) => `Turning pictures into diagrams: ${done} of ${total}…`,
    zh: (done: number, total: number) => `正在把圖片轉為圖表：第 ${done} 個（共 ${total} 個）…`,
  },
  groupFigures: {
    en: (done: number, total: number) => `Drawing figures and model diagrams: ${done} of ${total}…`,
    zh: (done: number, total: number) => `正在繪製圖及參考圖表：第 ${done} 個（共 ${total} 個）…`,
  },
  groupAnswers: {
    en: (done: number, total: number) => `Drawing answers on figures: ${done} of ${total}…`,
    zh: (done: number, total: number) => `正在圖上繪製答案：第 ${done} 個（共 ${total} 個）…`,
  },
  groupNote: {
    en: 'Pictures first, then figures, then answers: calls of one kind in a row cost less. A question’s diagrams are ready to review once its last one is made.',
    zh: '先處理圖片，再繪圖，最後繪製答案：同類工作接連處理，點數較少。某題的最後一個圖表完成後，即可檢視該題。',
  },
  rowToReview: { en: (n: number) => `${n} to review`, zh: (n: number) => `${n} 個待檢視` },
  rowNotDrawn: { en: (n: number) => `${n} not drawn`, zh: (n: number) => `${n} 個未能繪製` },
  rowLeft: { en: (n: number) => `${n} not made yet`, zh: (n: number) => `${n} 個尚未製作` },
  rowDone: { en: 'Decided', zh: '已處理' },
  rowWaiting: { en: 'Waiting', zh: '等候中' },
  rowWorking: { en: 'Working…', zh: '處理中…' },

  // The mark on the page
  mark: { en: (n: number) => `${n} ${n === 1 ? 'diagram' : 'diagrams'} to review`, zh: (n: number) => `${n} 個圖表待檢視` },
  markTitle: { en: 'Open the diagrams Make diagrams made for this question', zh: '開啟為此題製作的圖表' },

  // A card
  kindRecreate: { en: 'Picture → editable diagram', zh: '圖片 → 可編輯圖表' },
  kindRecreateAnswer: { en: 'Picture in the answer → editable diagram', zh: '答案中的圖片 → 可編輯圖表' },
  kindFigure: { en: (label: string) => (label ? `${label}, which the paper lacks` : 'The figure the words name, which the paper lacks'), zh: (label: string) => (label ? `試卷欠缺的${String(label).replace('Figure ', '圖 ')}` : '文字提及而試卷欠缺的圖') },
  kindAnswer: { en: 'Answer drawing on the figure', zh: '在圖上的答案繪圖' },
  kindAnswerCopy: { en: "Answer drawing, on a copy of the figure in this part's answer", zh: '答案繪圖（繪於本部分答案中的圖表副本）' },
  kindModel: { en: 'Model answer diagram, in the answer', zh: '參考答案圖表（放在答案中）' },
  partOf: { en: (part: string) => `Part ${part}`, zh: (part: string) => `${part} 部` },
  wholeQuestion: { en: 'The question', zh: '題目' },
  waiting: { en: 'Waiting', zh: '等候中' },
  working: { en: 'Working…', zh: '處理中…' },
  notRun: { en: 'Not made yet', zh: '尚未製作' },
  accepted: { en: 'Accepted', zh: '已接受' },
  discarded: { en: 'Discarded', zh: '已捨棄' },
  accept: { en: 'Accept', zh: '接受' },
  acceptEdit: { en: 'Accept and edit', zh: '接受並編輯' },
  acceptWithBase: { en: 'Accept with its figure', zh: '連同其圖表接受' },
  discard: { en: 'Discard', zh: '捨棄' },
  picture: { en: 'Picture', zh: '圖片' },
  drawnOn: {
    en: 'Drawn on the diagram above: accepting it accepts that diagram too, and discarding that diagram discards this.',
    zh: '繪於上面的圖表：接受此項會一併接受該圖表；捨棄該圖表亦會捨棄此項。',
  },
  failedNote: {
    en: 'A check failed (in red below), so this can only be accepted with the editor open: Accept and edit.',
    zh: '有檢查未通過（下面紅色部分），因此只可在編輯器開啟時接受：接受並編輯。',
  },
  allGood: { en: 'Every check passed.', zh: '所有檢查均已通過。' },
  stale: { en: 'The paper changed here while you were deciding, so this was not written.', zh: '你決定期間此處的內容已更改，因此沒有寫入。' },

  // Why nothing was drawn
  notDrawnPicture: { en: (why: string) => `The picture stays as it is: ${why}`, zh: (why: string) => `圖片保持不變：${why}` },
  notDrawnNothing: { en: 'Nothing to draw: the answer is in words only.', zh: '答案只有文字，無需繪圖。' },
  notDrawnNoFigure: { en: "The AI found no figure to draw from the question's words.", zh: 'AI 未能從題目文字找到需要繪製的圖。' },
  notDrawnBase: { en: 'Not drawn: the figure it goes on was not made.', zh: '未繪製：所需的圖表未能製作。' },
  notDrawnUnsupported: { en: "The figure it goes on is a kind that can't hold an answer drawing.", zh: '所需的圖表屬於無法加入答案繪圖的類型。' },
  notDrawnVision: {
    en: "The AI you chose can't read pictures. Use DSEcon Mentor credits, or a Gemini, Claude or OpenAI key, in Settings → AI.",
    zh: '你選擇的 AI 無法閱讀圖片。請在「設定 → AI」使用 DSEcon Mentor 點數，或 Gemini、Claude 或 OpenAI 的 key。',
  },
  pictureEmpty: { en: 'the AI could not turn it into a diagram.', zh: 'AI 未能把它轉為圖表。' },
  handTool: { en: 'You can draw it yourself with Add model diagram.', zh: '你可以用「加入參考圖表」自行繪畫。' },

  // Findings of this feature's own
  drawnWhole: {
    en: 'Drawn whole: this kind of diagram (a Lorenz curve, flow chart or data chart) has no separate red answer layer.',
    zh: '已整個繪製：這類圖表（洛倫茲曲線、流程圖或數據圖）沒有獨立的紅色答案層。',
  },
  noLayer: { en: 'The AI drew the diagram but marked no part of it as the answer: check it against the marking scheme.', zh: 'AI 已繪製圖表，但沒有標示任何部分為答案，請對照評卷參考檢查。' },
  completed: {
    en: 'The paper prints this figure only partly drawn (or as empty axes), so the AI drew the whole model answer on it: check it against the printed figure.',
    zh: '試卷上的圖只畫了一部分（或只有空白座標軸），所以 AI 在其上繪畫了完整的參考答案：請對照試卷上的圖檢查。',
  },
  offLras: {
    en: 'The answer says the economy returns to full employment, but no new equilibrium is on LRAS.',
    zh: '答案指經濟回復充分就業，但新的均衡點不在 LRAS 上。',
  },
  labelTwice: { en: (names: string) => `${names} is printed twice on the diagram.`, zh: (names: string) => `${names} 在圖表上出現了兩次。` },
  labelMissing: { en: (names: string) => `The answer names ${names}, which the diagram does not show.`, zh: (names: string) => `答案提及 ${names}，但圖表沒有顯示。` },
  direction: {
    en: (name: string, sentence: string) => `${name} moves the other way from what the answer says: "${sentence}"`,
    zh: (name: string, sentence: string) => `${name} 的移動方向與答案所述相反：「${sentence}」`,
  },

  drawingCheck: { en: 'A drawing check found a problem.', zh: '繪圖檢查發現問題。' },

  // Left alone by the reading
  skipHasModel: { en: 'already has a model diagram, so it was left alone.', zh: '已有參考圖表，故不作改動。' },
  skipNoAnswer: { en: 'asks for a diagram but has no answer or marking points to draw from yet.', zh: '要求繪圖，但尚未有答案或評分要點可供繪圖。' },
  skipSeveral: {
    en: 'has several figures it could go on: use ✦ Draw on the diagram under its answer to pick one.',
    zh: '有多個可繪製的圖表：請在其答案下按「✦ 在圖表上繪製」選擇。',
  },
  skipBlankAxes: {
    en: 'prints empty axes for the student to draw on: not copied; an answer drawn on them is made as a model diagram of its own.',
    zh: '印有供學生作圖的空白座標軸：沒有複製；在上面繪畫的答案會另繪為參考答案圖表。',
  },
  skipNotDiagram: { en: 'has a picture that is plainly not a diagram (too small, a blank box or page words): not sent.', zh: '有一張明顯不是圖表的圖片（太小、空白方框或頁面文字）：沒有傳送。' },
  skipRefused: { en: "has an answer the app can't draw on its figure here.", zh: '的答案無法在此圖表上繪製。' },
});
