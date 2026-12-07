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
  closeDrops: { en: 'Close drops the proposals you have not accepted.', zh: '關閉後，未接受的建議會被捨棄。' },
  acceptAll: { en: (n: number) => `Accept all without problems (${n})`, zh: (n: number) => `接受所有沒有問題的圖表（${n}）` },
  usedCredits: { en: (n: string) => `Used ${n} credits.`, zh: (n: string) => `已用 ${n} 點。` },
  leftAlone: { en: 'Left alone', zh: '不作處理' },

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
  skipNotDiagram: { en: 'has a picture that is plainly not a diagram (too small, a blank box or page words): not sent.', zh: '有一張明顯不是圖表的圖片（太小、空白方框或頁面文字）：沒有傳送。' },
  skipRefused: { en: "has an answer the app can't draw on its figure here.", zh: '的答案無法在此圖表上繪製。' },
});
