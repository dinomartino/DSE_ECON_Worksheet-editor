import { defineMessages } from '@/i18n/catalogue';

/**
 * ✦ Recreate as diagram (k-0670): the figure bar's buttons, the ⌘K and ✦ AI entries, the
 * picker and the proposal dialog, and the words for every finding the engine
 * (`src/diagramRecreate/`) reports by code. Terms as `docs/design/ui-language.md`: 圖表, 圖片.
 */
export const RECREATE_MESSAGES = defineMessages({
  recreate: { en: '✦ Recreate as diagram', zh: '✦ 重繪為圖表' },
  recreateTitle: {
    en: 'The AI redraws this picture as a diagram you can edit. You compare the two before anything changes, and you can put the picture back later.',
    zh: 'AI 把這張圖片重繪為可編輯的圖表。你對照兩者後才會作出改動，之後亦可還原圖片。',
  },
  restore: { en: 'Restore picture', zh: '還原圖片' },
  restoreTitle: { en: 'Puts back the picture this diagram was recreated from. ⌘Z undoes it.', zh: '放回此圖表重繪前的圖片。可按 ⌘Z 復原。' },
  restored: { en: 'Picture restored.', zh: '已還原圖片。' },
  command: { en: '✦ Recreate a picture as a diagram', zh: '✦ 把圖片重繪為圖表' },
  verbLabel: { en: 'Recreate pictures as diagrams', zh: '把圖片重繪為圖表' },
  verbUnit: { en: 'pictures', zh: '張圖片' },
  verbOpened: { en: 'Pick a picture to recreate.', zh: '請選擇要重繪的圖片。' },
  verbSends: { en: (provider: string) => `Sends one picture and its question to ${provider} when you pick it.`, zh: (provider: string) => `選擇後會把一張圖片及其題目傳送到 ${provider}。` },

  pickHeading: { en: 'Which picture?', zh: '哪一張圖片？' },
  noPictures: { en: 'This paper has no pictures to recreate.', zh: '此試卷沒有可重繪的圖片。' },
  placeQuestion: { en: (n: number) => `Question ${n}`, zh: (n: number) => `第 ${n} 題` },
  placeOption: { en: (letter: string) => `option ${letter}`, zh: (letter: string) => `選項 ${letter}` },
  placeAnswer: { en: 'answer', zh: '答案' },
  placeStimulus: { en: 'Source', zh: '資料' },

  heading: { en: 'Recreate as diagram', zh: '重繪為圖表' },
  headingFor: { en: (place: string) => `Recreate as diagram: ${place}`, zh: (place: string) => `重繪為圖表：${place}` },
  running: { en: 'Reading the picture and redrawing it…', zh: '正在閱讀圖片並重繪…' },
  usedCredits: { en: (n: string) => `Used ${n} credits.`, zh: (n: string) => `已用 ${n} 點。` },
  cancel: { en: 'Cancel', zh: '取消' },
  close: { en: 'Close', zh: '關閉' },
  accept: { en: 'Replace the picture', zh: '取代圖片' },
  acceptEdit: { en: 'Replace and edit', zh: '取代並編輯' },
  discard: { en: 'Discard', zh: '捨棄' },
  picture: { en: 'The picture', zh: '圖片' },
  copy: { en: 'Editable diagram', zh: '可編輯圖表' },
  compare: {
    en: 'Compare the two. Replacing puts the diagram where the picture is, at the same width; the picture is kept, and Restore picture on the diagram puts it back.',
    zh: '請對照兩者。取代後圖表會放在圖片的位置，闊度相同；圖片會被保留，在圖表上按「還原圖片」即可放回。',
  },
  what: { en: (what: string) => `The AI read it as: ${what}`, zh: (what: string) => `AI 認為這是：${what}` },
  allGood: { en: 'Every label on the picture is on the diagram.', zh: '圖片上的所有標示都在圖表上。' },
  failedNote: {
    en: 'The diagram is not right yet (in red below). Replace and edit to fix it in the diagram editor, or discard it.',
    zh: '圖表仍有錯誤（見下方紅色）。可選「取代並編輯」在圖表編輯器中修正，或捨棄。',
  },
  newerFormat: {
    en: 'Replacing saves this paper in a newer file format: released versions of the app (0.10 and older) open it read-only.',
    zh: '取代後，此試卷會以較新的檔案格式儲存：已發佈的版本（0.10 或更舊）只能以唯讀方式開啟。',
  },

  // Not drawn
  notDrawnHeading: { en: 'This picture stays a picture', zh: '此圖片會保留為圖片' },
  notPhoto: { en: 'It is a photograph or a drawing, not a diagram.', zh: '這是照片或插圖，不是圖表。' },
  notTable: { en: 'It is a table or a box of text drawn as a picture.', zh: '這是以圖片形式呈現的表格或文字框。' },
  notText: { en: 'It holds only words.', zh: '圖片只有文字。' },
  notEconomics: { en: 'It is not an economics diagram.', zh: '這不是經濟學圖表。' },
  notSupported: { en: "It is a kind of diagram the app can't draw yet.", zh: '這類圖表本程式暫時未能繪製。' },
  nothingDrawn: { en: 'The AI could not turn this picture into a diagram.', zh: 'AI 未能把此圖片轉為圖表。' },
  noVision: {
    en: "The AI you chose can't read pictures. Use DSEcon Mentor credits, or a Gemini, Claude or OpenAI key, in Settings → AI.",
    zh: '你選擇的 AI 無法閱讀圖片。請在「設定 → AI」使用 DSEcon Mentor 點數，或 Gemini、Claude 或 OpenAI 的 key。',
  },
  notAPicture: { en: 'That picture is no longer in the paper, or sits in a row or grid of figures.', zh: '該圖片已不在試卷中，或位於圖表列或圖表格內。' },
  stale: { en: 'The picture changed while the AI was working. Nothing was changed.', zh: 'AI 處理期間圖片已更改，因此沒有作出任何改動。' },

  // Findings (the engine's codes)
  labelMissing: { en: (names: string) => `The picture shows ${names}, but the diagram does not.`, zh: (names: string) => `圖片有 ${names}，但圖表沒有。` },
  labelUnsure: { en: (names: string) => `The file's words in the picture include ${names}, not on the diagram. Check whether the picture shows them.`, zh: (names: string) => `檔案中此圖片的文字包括 ${names}，但圖表沒有。請檢查圖片是否有這些標示。` },
  labelExtra: { en: (names: string) => `The diagram shows ${names}, which the picture does not.`, zh: (names: string) => `圖表有 ${names}，但圖片沒有。` },
  wordMissing: { en: (names: string) => `The picture's words ${names} are not on the diagram.`, zh: (names: string) => `圖片的文字 ${names} 不在圖表上。` },
  layoutClipped: { en: 'A label may print cut off at the edge.', zh: '有標示可能在邊緣被截斷。' },
  layoutNameAway: { en: "A curve's name sits away from its curve.", zh: '有曲線名稱離曲線太遠。' },
  layoutNamesTouch: { en: 'Two names print into each other.', zh: '有兩個名稱重疊。' },
  // The PDF's own lines (k-0670b): a missing line, named from these parts.
  lineMissing: { en: (lines: string) => `The picture draws ${lines}, but the diagram does not.`, zh: (lines: string) => `圖片畫有${lines}，但圖表沒有。` },
  lineExtra: { en: (lines: string) => `The diagram draws ${lines}, which the picture does not.`, zh: (lines: string) => `圖表畫有${lines}，但圖片沒有。` },
  lineName: {
    en: (kind: string, dir: string, origin: string) => `a ${kind} ${dir}${origin ? ` ${origin}` : ''}`,
    zh: (kind: string, dir: string, origin: string) => `一條${origin}${dir}${kind}`,
  },
  lineStraight: { en: 'straight line', zh: '直線' },
  listJoin: { en: '; ', zh: '、' },
  lineCurve: { en: 'curve', zh: '曲線' },
  lineRising: { en: 'rising', zh: '上升的' },
  lineFalling: { en: 'falling', zh: '下降的' },
  lineLevel: { en: 'level', zh: '水平的' },
  lineUpright: { en: 'upright', zh: '垂直的' },
  lineFromOrigin: { en: 'from the origin', zh: '由原點出發、' },
  linesChecked: { en: (n: string) => `Lines checked against the lines the PDF itself draws (${n}).`, zh: (n: string) => `已對照 PDF 本身的線條檢查（${n} 條）。` },
  linesNotPdf: {
    en: 'Lines not checked: this picture has no lines from a PDF (a scanned page, a pasted picture, or imported before this check).',
    zh: '未檢查線條：此圖片沒有 PDF 的線條資料（掃描頁、貼上的圖片，或在加入此檢查前匯入）。',
  },
  linesNoLines: { en: 'Lines not checked: the PDF holds this figure as an image, with no lines to compare.', zh: '未檢查線條：PDF 以圖像形式保存此圖，沒有線條可比對。' },
  linesNotAxes: { en: 'Lines are not checked on a chart, pie chart or flow chart.', zh: '棒形圖、折線圖、圓形圖及流程圖不會檢查線條。' },
  pageSent: { en: 'The whole page went with the picture, as context.', zh: '已連同整頁一併傳送作參考。' },
  pageGone: { en: 'This computer no longer keeps the page the picture came from, so the picture went alone.', zh: '此電腦已沒有保存圖片所在的頁面，因此只傳送了圖片。' },
  // Screened before any call (k-0670c).
  screenedHeading: { en: 'This picture looks like no diagram', zh: '此圖片看來不是圖表' },
  screenTiny: { en: 'It is too small or too thin to be a diagram: a mark, a banner or a logo.', zh: '它太小或太窄，不像圖表，可能是標記、橫幅或標誌。' },
  screenBox: { en: 'It is an empty box, such as an answer box.', zh: '它是一個空白方框，例如答題框。' },
  screenFurniture: { en: 'It holds only the page’s own words, such as “Go on to the next page”.', zh: '它只有頁面本身的文字，例如「轉下頁」。' },
  screenNothingSent: { en: 'Nothing was sent to the AI, and no credits were used.', zh: '沒有傳送給 AI，亦沒有使用點數。' },
  tryAnyway: { en: 'Try anyway', zh: '仍要嘗試' },
  // Unresolved warnings: only Replace and edit (k-0670c).
  lookNote: {
    en: 'Some things above still need checking, so the diagram can only be placed with the editor open: Replace and edit.',
    zh: '上面仍有需要檢查的地方，因此只可在編輯器開啟時放入圖表：取代並編輯。',
  },
  // The repair turn refused (k-0670c).
  secondLook: { en: (why: string) => `On a second look the AI said: ${why}`, zh: (why: string) => `AI 再看一次後表示：${why}` },
  // Nothing from the file to check against (k-0670c).
  nothingToCheck: {
    en: 'The file gave no words or lines for this picture (a scan, or a picture held as an image), so the diagram was checked only against what the AI read. Compare it with the picture yourself.',
    zh: '檔案沒有為此圖片提供文字或線條（掃描頁，或以圖像形式保存的圖片），因此圖表只按 AI 自己的讀取作檢查。請自行對照圖片。',
  },
  // The copy took a wider width than the picture so its names fit (k-0670e).
  widened: {
    en: (px: number, was: number) => `The diagram is wider than the picture (${px} px, not ${was} px) so its labels fit without touching.`,
    zh: (px: number, was: number) => `圖表比圖片闊（${px} px，而非 ${was} px），使標示不會重疊。`,
  },
  wordsFromScan: { en: 'Labels were checked against the words recognised in the scan.', zh: '標示已對照掃描頁辨識出的文字檢查。' },
  // The detail (the engine's English) follows in the English interface only.
  drawingCheck: { en: 'A drawing check found a problem: compare it with the picture.', zh: '繪圖檢查發現問題，請對照圖片。' },
});
