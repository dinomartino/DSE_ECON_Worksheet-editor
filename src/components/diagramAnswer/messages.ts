import { defineMessages } from '@/i18n/catalogue';

/**
 * ✦ Draw the answer on the diagram (k-0654): the two buttons, the proposal dialog, and the
 * words for every step and note the engine (`src/diagramAnswer/`) reports by code.
 * Terms as `docs/design/ui-language.md`: 教師版, 學生版, 繪製答案.
 */
const dirZh: Record<string, string> = { right: '右', left: '左', up: '上', down: '下' };
const saidEn = (said: string) => (said === 'up' ? 'rises' : 'falls');
const saidZh = (said: string) => (said === 'up' ? '上升' : '下跌');

export const DRAW_ANSWER_MESSAGES = defineMessages({
  drawFromAnswer: { en: '✦ Draw from the answer', zh: '✦ 按答案繪圖' },
  drawFromAnswerTitle: {
    en: 'Draws what the answer says on this diagram, as the answer in red. You check it before anything changes. The Student version never shows it.',
    zh: '按答案內容在此圖表上以紅色繪製答案。你確認之前不會改動任何內容。學生版不會顯示。',
  },
  drawOnDiagram: { en: '✦ Draw on the diagram', zh: '✦ 在圖表上繪製' },
  proposalHeading: { en: 'Proposed answer drawing', zh: '建議的答案繪圖' },
  proposalFor: { en: (label: string) => `Proposed answer drawing for ${label}`, zh: (label: string) => `${label} 的建議答案繪圖` },
  running: { en: 'Reading the answer and drawing it…', zh: '正在閱讀答案並繪圖…' },
  cancel: { en: 'Cancel', zh: '取消' },
  accept: { en: 'Accept', zh: '接受' },
  acceptEdit: { en: 'Accept and edit', zh: '接受並編輯' },
  discard: { en: 'Discard', zh: '捨棄' },
  close: { en: 'Close', zh: '關閉' },
  tryAgain: { en: 'Try again', zh: '再試一次' },
  teacherOnly: {
    en: 'Drawn in red as the answer, like Draw answer. The Student version never shows it. Untick a step to leave it out.',
    zh: '以紅色繪製為答案，與「繪製答案」相同。學生版不會顯示。取消勾選可略去某一步。',
  },
  steps: { en: 'Steps', zh: '步驟' },
  hasLayer: {
    en: 'This diagram already has an answer drawn. Only what is missing is added; nothing you drew is changed.',
    zh: '此圖表已繪有答案。只會加上欠缺的部分，不會改動你已繪製的內容。',
  },
  hasAnswerDiagram: { en: 'This part already has its own answer diagram, so nothing is drawn here.', zh: '此部分已有答案圖表，因此不會在此繪製。' },
  otherPart: {
    en: "Another part already drew its answer on this diagram. This answer goes on a copy in this part's answer.",
    zh: '另一部分已在此圖表上繪製答案。此答案會繪在本部分答案中的圖表副本上。',
  },
  pickDiagram: { en: 'Which diagram?', zh: '哪一個圖表？' },
  diagramN: { en: (n: number) => `Diagram ${n}`, zh: (n: number) => `圖表 ${n}` },
  pickPart: { en: "Which part's answer?", zh: '按哪一部分的答案繪圖？' },
  wholeQuestion: { en: 'The whole question', zh: '整題' },
  staleDropped: {
    en: 'The diagram or the answer changed while the AI was working. Nothing was changed.',
    zh: 'AI 處理期間圖表或答案已更改，因此沒有作出任何改動。',
  },
  nothingToDraw: { en: 'The answer says nothing to draw on a diagram.', zh: '答案沒有需要在圖表上繪製的內容。' },
  unsupportedKind: { en: "This kind of diagram can't hold an answer drawing.", zh: '此類圖表無法加入答案繪圖。' },
  noAnswer: { en: 'This part has no answer or marking points to draw from yet.', zh: '此部分尚未有答案或評分要點可供繪圖。' },
  noDiagram: { en: 'This part has no diagram to draw on.', zh: '此部分沒有可繪製的圖表。' },
  gone: { en: 'That part or diagram is no longer in the paper.', zh: '該部分或圖表已不在試卷中。' },
  notDrawable: { en: (why: string) => `Not drawn: ${why}`, zh: (why: string) => `未繪製：${why}` },
  wordsOnly: { en: 'Left as words', zh: '保留為文字' },
  usedCredits: { en: (n: string) => `Used ${n} credits.`, zh: (n: string) => `已用 ${n} 點。` },
  newerFormat: {
    en: 'Accepting saves this paper in a newer file format: released versions of the app (0.10 and older) open it read-only.',
    zh: '接受後，此試卷會以較新的檔案格式儲存：已發佈的版本（0.10 或更舊）只能以唯讀方式開啟。',
  },

  // Status of a step
  statusLook: { en: 'Check', zh: '請檢查' },
  statusFailed: { en: 'Not drawn', zh: '未繪製' },
  statusAlready: { en: 'Already drawn', zh: '已繪製' },

  // A step in words
  stepShift: { en: (from: string, to: string, dir: string) => `${from} → ${to}, to the ${dir}`, zh: (from: string, to: string, dir: string) => `${from} → ${to}，向${dirZh[dir] ?? dir}移` },
  stepMeet: { en: (name: string, a: string, b: string) => `${name} where ${a} meets ${b}`, zh: (name: string, a: string, b: string) => `${a} 與 ${b} 的交點 ${name}` },
  stepLevel: { en: (name: string, side: string, of: string) => `Horizontal line ${name} ${side === 'through' ? 'through' : side} ${of}`, zh: (name: string, side: string, of: string) => `${side === 'through' ? `穿過 ${of}` : `${of} ${side === 'above' ? '上方' : '下方'}`}的水平線 ${name}` },
  stepVertical: { en: (name: string, side: string, of: string) => `Vertical line ${name} ${side === 'through' ? 'through' : `to the ${side} of`} ${of}`, zh: (name: string, side: string, of: string) => `${side === 'through' ? `穿過 ${of}` : `${of} ${side === 'left' ? '左方' : '右方'}`}的垂直線 ${name}` },
  stepShade: { en: (preset: string) => `Shade: ${preset}`, zh: (preset: string) => `陰影：${preset}` },
  stepBracket: { en: (label: string, a: string, b: string) => `Bracket ${label} between ${a} and ${b}`.replace('  ', ' '), zh: (label: string, a: string, b: string) => `${a} 與 ${b} 之間的括號 ${label}`.trim() },
  stepChange: { en: (a: string, b: string) => `Arrows on the axes, ${a} → ${b}`, zh: (a: string, b: string) => `坐標軸上的箭頭 ${a} → ${b}` },
  stepLabel: { en: (text: string, of: string) => `Words "${text}" beside ${of}`, zh: (text: string, of: string) => `${of} 旁的文字「${text}」` },
  stepFrom: { en: (sentence: string) => `from "${sentence}"`, zh: (sentence: string) => `來自「${sentence}」` },

  // Why (the engine's note codes)
  noteUnknownName: { en: (name: string) => `${name} is not on the diagram (or comes from a step you left out).`, zh: (name: string) => `圖表上沒有 ${name}（或它來自你取消了的步驟）。` },
  noteNoCrossing: { en: (a: string, b: string) => `${a} and ${b} do not meet on the diagram.`, zh: (a: string, b: string) => `${a} 與 ${b} 在圖表上沒有相交。` },
  noteOffPlot: { en: (name: string) => `${name} would leave the diagram.`, zh: (name: string) => `${name} 會超出圖表範圍。` },
  noteSameLine: { en: (name: string, other: string) => `${name} would sit on top of ${other}.`, zh: (name: string, other: string) => `${name} 會與 ${other} 重疊。` },
  noteAlready: { en: (what: string) => `The diagram already shows ${what}. Nothing you drew is changed.`, zh: (what: string) => `圖表已顯示 ${what}，你繪製的內容不會改動。` },
  noteDirection: { en: (sentence: string) => `The answer says otherwise: "${sentence}"`, zh: (sentence: string) => `與答案不符：「${sentence}」` },
  notePresetBlocked: { en: (preset: string) => `Can't shade ${preset}: the curves it needs are not on the diagram.`, zh: (preset: string) => `無法加上陰影「${preset}」：圖表上沒有所需的曲線。` },
  notePresetAmbiguous: { en: (preset: string) => `${preset} could be read two ways on this diagram. Shade it by hand.`, zh: (preset: string) => `「${preset}」在此圖表上可有兩種理解，請自行加上陰影。` },
  noteNoMove: { en: (a: string, b: string) => `${a} and ${b} are on one spot.`, zh: (a: string, b: string) => `${a} 與 ${b} 位於同一點。` },
  notePriceClaim: { en: (said: string) => `The answer says the price ${saidEn(said)}, but the drawing shows it moving the other way.`, zh: (said: string) => `答案指價格${saidZh(said)}，但圖中價格的變動方向相反。` },
  noteQuantityClaim: { en: (said: string) => `The answer says the quantity ${saidEn(said)}, but the drawing shows it moving the other way.`, zh: (said: string) => `答案指數量${saidZh(said)}，但圖中數量的變動方向相反。` },
  noteLabelMissing: { en: (names: string) => `The answer names ${names}, but the drawing does not show them.`, zh: (names: string) => `答案提及 ${names}，但圖中沒有顯示。` },
  noteLayoutClipped: { en: 'A label may print cut off at the edge.', zh: '有標示可能在邊緣被截斷。' },
  noteLayoutNameAway: { en: "A curve's name sits away from its curve.", zh: '有曲線名稱離曲線太遠。' },
  noteLayoutNamesTouch: { en: 'Two names print into each other.', zh: '有兩個名稱重疊。' },
  noteStudentChanged: { en: "This drawing would change the Student version, so it can't be added.", zh: '此繪圖會改動學生版，因此不能加入。' },
  noteBadStep: { en: "The AI sent a step that can't be drawn.", zh: 'AI 傳回了無法繪製的步驟。' },
});
