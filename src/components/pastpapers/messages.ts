import { defineMessages } from '@/i18n/catalogue';

/**
 * The Past paper bank 歷屆試題庫 (k-0443): its screen (start screen → Library), its side of
 * the editor's 題庫 tab, and its Settings section. HKCEE, HKALE and HKDSE stay English in
 * 中文 too, as exam names do in the rest of the app.
 */
export const PAST_PAPER_MESSAGES = defineMessages({
  title: { en: 'Past paper bank 歷屆試題庫', zh: '歷屆試題庫' },
  titleShort: { en: 'Past papers', zh: '歷屆試題' },
  home: { en: 'Home', zh: '主頁' },
  readOnly: { en: 'Read-only', zh: '唯讀' },
  readOnlyTitle: {
    en: 'Nothing you do here changes this bank. Questions you take are copies in your own worksheet or bank.',
    zh: '你在這裏的操作不會改動此題庫。你取用的題目會成為你自己工作紙或題庫中的副本。',
  },
  hint: {
    en: 'HKCEE, HKALE and HKDSE MC questions with answers, by topic. Read-only.',
    zh: 'HKCEE、HKALE 及 HKDSE 的 MC 題目連答案，按課題排列。唯讀。',
  },
  count: { en: (n: number) => (n === 1 ? '1 question' : `${n.toLocaleString('en')} questions`), zh: (n: number) => `${n.toLocaleString('en')} 題` },
  topics: { en: 'Topics', zh: '課題' },
  topicCount: { en: (n: number) => `${n}`, zh: (n: number) => `${n}` },
  // The topic picker, by syllabus part (k-0446).
  topicFilter: { en: 'Find a topic', zh: '搜尋課題' },
  topicFilterNone: { en: 'No topic matches.', zh: '沒有相符的課題。' },
  otherTopics: { en: 'Other topics', zh: '其他課題' },
  openAll: { en: 'Open all', zh: '全部展開' },
  closeAll: { en: 'Close all', zh: '全部收起' },
  partQuestions: { en: (n: number) => `${n.toLocaleString('en')} questions`, zh: (n: number) => `${n.toLocaleString('en')} 題` },
  chooseTopic: { en: 'Choose a topic', zh: '選擇課題' },
  // The studio's reference picker, the open paper's topics first (k-0768).
  paperTopics: { en: "In this paper's topics", zh: '本試卷課題' },
  restTopics: { en: 'Other topics', zh: '其他課題' },
  notYet: { en: 'Not yet', zh: '未有' },
  notYetTitle: { en: 'No question in this paper is tagged with this topic yet.', zh: '這份試卷仍未有題目標上這個課題。' },
  /** The picker's MC | LQ tab counts its own kind only (k-0849). */
  notYetTitleMc: { en: 'No MC question in this paper is tagged with this topic yet.', zh: '這份試卷仍未有 MC 題標上這個課題。' },
  notYetTitleLq: { en: 'No LQ in this paper is tagged with this topic yet.', zh: '這份試卷仍未有 LQ 標上這個課題。' },
  searchLabel: { en: 'Search the past paper bank', zh: '搜尋歷屆試題庫' },
  searchIn: { en: (topic: string) => `Search ${topic}…`, zh: (topic: string) => `在「${topic}」中搜尋…` },
  searchOpened: { en: 'Search the opened topics…', zh: '在已開啟的課題中搜尋…' },
  searchHint: {
    en: 'Words in either language, or a source such as “DSE2016” or “2016 P1”.',
    zh: '中英文字詞皆可，或輸入出處，例如「DSE2016」或「2016 P1」。',
  },
  scopeTopic: { en: 'This topic', zh: '此課題' },
  scopeAll: { en: 'Every topic', zh: '所有課題' },
  scopeLabel: { en: 'Search in', zh: '搜尋範圍' },
  loadingAll: { en: (done: number, total: number) => `Downloading topics… ${done} of ${total}`, zh: (done: number, total: number) => `正在下載課題… ${done} / ${total}` },
  loadAllNote: {
    en: (mb: string) => `Searching every topic downloads the whole bank once (about ${mb} MB). It is kept on this computer.`,
    zh: (mb: string) => `搜尋所有課題會下載整個題庫一次（約 ${mb} MB），並保存在此電腦上。`,
  },
  loadAll: { en: 'Download and search', zh: '下載並搜尋' },
  searchEvery: { en: 'Search every topic…', zh: '在所有課題中搜尋…' },
  // By topic / By year (k-0497, user u-nlb5).
  viewLabel: { en: 'List the bank', zh: '題庫排列方式' },
  byTopic: { en: 'By topic', zh: '按課題' },
  byYear: { en: 'By year', zh: '按年份' },
  yearsNav: { en: 'Exam years', zh: '考試年份' },
  noYears: { en: 'No exam year matches the filters.', zh: '沒有符合篩選的考試年份。' },
  yearCount: { en: (n: number) => (n === 1 ? '1 year' : `${n} years`), zh: (n: number) => `${n} 年` },
  paperCount: { en: (n: number) => `${n} papers`, zh: (n: number) => `${n} 份試卷` },
  yearPapers: { en: (year: string) => `Papers of ${year}`, zh: (year: string) => `${year} 的試卷` },
  scopeYear: { en: 'This year', zh: '此年份' },
  scopeEveryYear: { en: 'Every year', zh: '所有年份' },
  searchEveryYear: { en: 'Search every year…', zh: '在所有年份中搜尋…' },
  yearsNeedAll: {
    en: (mb: string) => `Only the years of topics you opened are listed. Listing every year downloads the whole bank once (about ${mb} MB); it is kept on this computer.`,
    zh: (mb: string) => `只列出你開啟過的課題所屬年份。要列出所有年份，需下載整個題庫一次（約 ${mb} MB），並保存在此電腦上。`,
  },
  loadAllYears: { en: 'Download every year', zh: '下載所有年份' },
  yearKeys: {
    en: '↑ ↓ open the year above or below; → ← its papers',
    zh: '↑ ↓ 開啟上一個或下一個年份；→ ← 選擇該年份的試卷',
  },
  paper: { en: 'Paper', zh: '試卷' },
  allPapers: { en: 'All papers', zh: '所有試卷' },
  paperOption: { en: (label: string, n: number) => `${label} (${n})`, zh: (label: string, n: number) => `${label}（${n} 題）` },
  paperHeading: { en: (label: string) => `${label}, in question order`, zh: (label: string) => `${label}（按題號排列）` },
  inTopic: { en: (topic: string) => `in ${topic}`, zh: (topic: string) => `屬「${topic}」` },
  pictures: { en: (n: number) => (n === 1 ? 'with a picture' : `with ${n} pictures`), zh: (n: number) => `附 ${n} 幅圖` },
  showsSoon: { en: 'Downloading its topic to show it…', zh: '正在下載所屬課題以顯示此題…' },
  notInTopic: {
    en: 'Not in its topic file, or it needs a newer version of Econ Studio.',
    zh: '所屬課題檔案中沒有此題，或需要較新版本的 Econ Studio。',
  },
  indexNote: {
    en: 'Every topic is searched; a question downloads its topic when you scroll to it.',
    zh: '已搜尋所有課題；捲動到某題時才會下載它所屬的課題。',
  },
  storageWarn: {
    en: (pct: number, mb: string) =>
      `Your browser’s storage for documents would be ${pct}% full (${mb} MB of about 5 MB). Pictures take the most room. The desktop app has no such limit.`,
    zh: (pct: number, mb: string) => `你瀏覽器的文件儲存空間將會用了 ${pct}%（約 5 MB 中的 ${mb} MB）。圖片最佔空間。桌面版沒有此限制。`,
  },
  storageFull: {
    en: (mb: string) =>
      `These would not fit: your browser keeps about 5 MB for all your documents and ${mb} MB is used. Pick fewer questions, move old documents to Trash and empty it, or use the desktop app.`,
    zh: (mb: string) => `放不下：你的瀏覽器只為所有文件保留約 5 MB，現已用了 ${mb} MB。請少選幾題、把舊文件移到垃圾桶並清空，或改用桌面版。`,
  },
  exam: { en: 'Exam', zh: '考試' },
  allExams: { en: 'All', zh: '全部' },
  years: { en: 'Years', zh: '年份' },
  yearFrom: { en: 'From year', zh: '由' },
  yearTo: { en: 'To year', zh: '至' },
  anyYear: { en: 'Any', zh: '不限' },
  showAnswers: { en: 'Show answers', zh: '顯示答案' },
  paperLanguage: { en: 'Paper language', zh: '試卷語言' },
  answer: { en: (letter: string) => `Answer ${letter}`, zh: (letter: string) => `答案 ${letter}` },
  shared: { en: 'Shared passage: goes in with this question', zh: '共用資料：會與此題一併加入' },
  shown: { en: (shown: number, total: number) => (shown === total ? (total === 1 ? '1 question' : `${total} questions`) : `${shown} of ${total} questions`), zh: (shown: number, total: number) => (shown === total ? `${total} 題` : `${total} 題中的 ${shown} 題`) },
  noneMatch: { en: 'No question matches. Clear the search or a filter.', zh: '沒有相符的題目。請清除搜尋或篩選。' },
  clearFilters: { en: 'Clear filters', zh: '清除篩選' },
  pickTitle: { en: (source: string) => `Pick ${source}`, zh: (source: string) => `選取 ${source}` },
  picked: { en: (n: number) => (n === 1 ? '1 picked' : `${n} picked`), zh: (n: number) => `已選 ${n} 題` },
  clear: { en: 'Clear', zh: '清除' },
  addTo: { en: 'Add to', zh: '加到' },
  // u-w7gs: keep each question's source (year + question number) on the paper.
  showSources: { en: 'Show source (year + question no.)', zh: '顯示出處（年份及題號）' },
  showSourcesTitle: {
    en: 'Prints each question\'s exam, year and question number in brackets on its own line above the question: on screen, in print, PDF and Word. A bilingual paper prints the short form, such as DSE2024/P1/Q38. Change it later in Setup → Page.',
    zh: '在每題上方獨立一行以括號印出其考試、年份及題號：畫面、列印、PDF 及 Word 皆同。中英對照試卷會印簡寫，例如 DSE2024/P1/Q38。之後可在「頁面設定 → 頁面」更改。',
  },
  showSourcesThisPaper: { en: 'Show sources on this paper', zh: '在此試卷顯示出處' },
  // u-z6ft: how the source prints. The examples are the labels themselves (paper words).
  sourceFormat: { en: 'Source format', zh: '出處格式' },
  sourceFormatFull: { en: 'Full: HKDSE 2019 Paper 1 Q12', zh: '完整：HKDSE 2019 Paper 1 Q12（中文卷印中文全稱）' },
  sourceFormatShort: { en: 'Short: DSE2019/P1/Q12', zh: '簡寫：DSE2019/P1/Q12' },
  sourceFormatShortRoman: { en: 'Short: DSE2019/I/Q12', zh: '簡寫：DSE2019/I/Q12' },
  newWorksheet: { en: 'New worksheet', zh: '新工作紙' },
  newPaper1: { en: 'New Paper 1', zh: '新 Paper 1' },
  recentPapers: { en: 'Your papers', zh: '你的試卷' },
  add: { en: 'Add', zh: '加入' },
  copyToBank: { en: 'Copy to my question bank', zh: '複製到我的題庫' },
  copied: {
    en: (n: number, already: number) =>
      `${n === 1 ? '1 question' : `${n} questions`} copied to your question bank${already ? `; ${already} already there` : ''}.`,
    zh: (n: number, already: number) => `已複製 ${n} 題到你的題庫${already ? `；${already} 題已在題庫中` : ''}。`,
  },
  copiedNone: {
    en: (already: number) => (already === 1 ? 'That question is already in your question bank.' : `All ${already} are already in your question bank.`),
    zh: (already: number) => (already === 1 ? '此題已在你的題庫中。' : `這 ${already} 題已全在你的題庫中。`),
  },
  copiedWithStimulus: {
    en: (n: number) => ` ${n === 1 ? 'Its shared passage went' : `${n} shared passages went`} with ${n === 1 ? 'it' : 'them'}, and come along when you insert those questions.`,
    zh: (n: number) => ` 共用資料（${n} 份）亦一併複製，插入這些題目時會一同加入。`,
  },
  added: {
    en: (n: number, skipped: number) => `${n === 1 ? '1 past paper question' : `${n} past paper questions`} added${skipped ? `; ${skipped} already in this paper` : ''}`,
    zh: (n: number, skipped: number) => `已加入 ${n} 題歷屆試題${skipped ? `；${skipped} 題已在此試卷中` : ''}`,
  },
  nothingAdded: {
    en: (n: number) => (n === 1 ? 'That question is already in this paper.' : `All ${n} are already in this paper.`),
    zh: (n: number) => (n === 1 ? '此題已在此試卷中。' : `這 ${n} 題已全在此試卷中。`),
  },
  readOnlyPaper: { en: 'This paper is read-only, so nothing was added.', zh: '此試卷為唯讀，因此沒有加入任何題目。' },
  newName: { en: 'Past paper questions', zh: '歷屆試題' },
  // States of the bank.
  loading: { en: 'Loading the list of topics…', zh: '正在載入課題清單…' },
  loadingTopic: { en: 'Downloading this topic…', zh: '正在下載此課題…' },
  off: {
    en: 'The past paper bank is switched off on this computer.',
    zh: '此電腦已關閉歷屆試題庫。',
  },
  turnOn: { en: 'Settings…', zh: '設定…' },
  disabled: {
    en: 'The past paper bank is not available at the moment. Your worksheets and the questions you took from it are not affected.',
    zh: '歷屆試題庫暫時無法使用。你的工作紙及你已取用的題目不受影響。',
  },
  error: {
    en: (reason: string) =>
      reason === 'offline'
        ? 'The past paper bank can’t be reached. Check the connection and try again; topics you opened before still work offline.'
        : reason === 'notFound'
          ? 'The past paper bank was not found at its address. Settings → Past paper bank shows where it is read from.'
          : 'The past paper bank could not be read. Try again later.',
    zh: (reason: string) =>
      reason === 'offline'
        ? '無法連接歷屆試題庫。請檢查網絡後再試；你以前開啟過的課題可離線使用。'
        : reason === 'notFound'
          ? '在其地址找不到歷屆試題庫。可在「設定 → 歷屆試題庫」查看讀取來源。'
          : '無法讀取歷屆試題庫，請稍後再試。',
  },
  topicError: { en: 'This topic could not be downloaded.', zh: '無法下載此課題。' },
  retry: { en: 'Try again', zh: '再試' },
  offline: { en: 'Offline: showing the copy kept on this computer.', zh: '離線：正在顯示保存在此電腦上的版本。' },
  skipped: {
    en: (n: number) => `${n === 1 ? '1 question needs' : `${n} questions need`} a newer version of Econ Studio and ${n === 1 ? 'is' : 'are'} not shown.`,
    zh: (n: number) => `${n} 題需要較新版本的 Econ Studio，因此未有顯示。`,
  },
  // The editor's 題庫 tab: which bank it shows.
  bankSwitch: { en: 'Which question bank', zh: '選擇題庫' },
  myBank: { en: 'My bank', zh: '我的題庫' },
  tabTopic: { en: 'Topic', zh: '課題' },
  insert: { en: 'Insert', zh: '插入' },
  insertTitle: { en: 'Insert a copy into this paper after the selected item', zh: '在選取項目後插入副本' },
  inPaper: { en: 'In this paper', zh: '已在此試卷' },
  // A long-question excerpt some of whose parts the paper already holds (identity by part).
  partsInPaper: { en: (held: number, of: number) => `${held} of ${of} parts in this paper`, zh: (held: number, of: number) => `此試卷已有 ${of} 個分題中的 ${held} 個` },
  // The MC / LQ switch (long questions in the bank, k-0738). MC and LQ stay English (ui-language.md).
  kindLabel: { en: 'Question type', zh: '題目類型' },
  kindMc: { en: 'MC', zh: 'MC' },
  kindLq: { en: 'LQ', zh: 'LQ' },
  marksFilter: { en: 'Marks', zh: '分' },
  anyMarks: { en: 'Any', zh: '任何' },
  upToMarks: { en: (n: number) => `≤ ${n}`, zh: (n: number) => `≤ ${n}` },
  marks: { en: (n: number) => (n === 1 ? '1 mark' : `${n} marks`), zh: (n: number) => `${n} 分` },
  // A long question's card (design § 3.2 items 2 and 4, k-0784).
  partOf: { en: (n: number) => `part of a ${n}-part question`, zh: (n: number) => `全題共 ${n} 個分題，此為其中部分` },
  // By year → LQ: every long question, a DRQ whole (k-0830, k-1083). DRQ stays English, as MC and LQ do.
  drqSources: {
    en: (first: string, last: string) => (first === last ? `DRQ · Source ${first}` : `DRQ · Sources ${first} to ${last}`),
    zh: (first: string, last: string) => (first === last ? `DRQ · 資料 ${first}` : `DRQ · 資料 ${first} 至 ${last}`),
  },
  drq: { en: 'DRQ', zh: 'DRQ' },
  wholeNote: {
    en: 'Long questions in question order. Parts filed under different topics are shown together; a DRQ the bank holds whole is shown whole, with every Source.',
    zh: '長題目按題號排列。分屬不同課題的分題會放在一起；題庫收錄了全題的資料回應題（DRQ）會完整列出，附全部資料。',
  },
  /** A long question's cards by year, under its number. */
  partsFromTopics: {
    en: (topics: number) => `Its parts are filed under ${topics === 1 ? '1 topic' : `${topics} topics`}.`,
    zh: (topics: number) => `各分題共屬 ${topics} 個課題。`,
  },
  takeParts: { en: 'Parts to take', zh: '選取分題' },
  takePart: { en: (letter: string, marks: number) => `Part (${letter}), ${marks === 1 ? '1 mark' : `${marks} marks`}`, zh: (letter: string, marks: number) => `分題 (${letter})，${marks} 分` },
  takePartTitle: { en: 'Take this part. Only the Sources it needs come with it.', zh: '選取此分題。只會連同所需的資料。' },
  partsTaken: { en: (taken: number, of: number) => `${taken} of ${of} parts`, zh: (taken: number, of: number) => `${of} 個分題中的 ${taken} 個` },
  scheme: { en: 'Marking scheme', zh: '評卷參考' },
  schemeShow: {
    en: 'Show the official answers and marking scheme under each part, as your teacher version prints them',
    zh: '在每個分題下顯示官方答案及評卷參考，與你的教師版所印的相同',
  },
  schemeHide: { en: 'Hide the marking scheme', zh: '隱藏評卷參考' },
  schemeNone: { en: 'No marking scheme for this question in the bank', zh: '題庫中沒有此題的評卷參考' },
  schemeOff: {
    en: (label: string, scheme: number, printed: number) =>
      `${label || 'The question'}: the marking scheme adds up to ${scheme}, the paper prints ${printed === 1 ? '1 mark' : `${printed} marks`}`,
    zh: (label: string, scheme: number, printed: number) => `${label || '此題'}：評卷參考合共 ${scheme} 分，試卷印 ${printed} 分`,
  },
  schemeStatesOff: {
    en: (label: string, scheme: number, printed: number) =>
      `${label || 'The question'}: the marking scheme states a maximum of ${scheme}, the paper prints ${printed === 1 ? '1 mark' : `${printed} marks`}`,
    zh: (label: string, scheme: number, printed: number) => `${label || '此題'}：評卷參考列明最高 ${scheme} 分，試卷印 ${printed} 分`,
  },
  writingRoom: { en: 'Answer space', zh: '答題空間' },
  writingRoomTitle: {
    en: 'Long questions go in with dotted lines from their marks, and blank axes where a part asks for a diagram',
    zh: '長題目放入時按分數加上虛線，分題要求以圖解釋時加上空白坐標軸',
  },
  newPaper2: { en: 'New Paper 2', zh: '新 Paper 2' },
  tabHint: { en: 'Read-only. Insert puts a copy in your paper.', zh: '唯讀。「插入」會把副本放進你的試卷。' },
});

/** Settings → Past paper bank. */
export const PAST_PAPER_SETTINGS_MESSAGES = defineMessages({
  label: { en: 'Past paper bank', zh: '歷屆試題庫' },
  hint: { en: 'Turn it on or off', zh: '開啟或關閉' },
  description: {
    en: "Past paper MC questions you can add to any worksheet. They download when you open the bank; you can't change the bank itself.",
    zh: '可加入任何工作紙的歷屆 MC 試題。開啟題庫時才下載；題庫本身不能修改。',
  },
  source: { en: 'Source', zh: '來源' },
  builtIn: { en: 'Built-in', zh: '內置' },
  builtInNote: { en: (host: string) => `Read from ${host}.`, zh: (host: string) => `從 ${host} 讀取。` },
  builtInGitHubNote: {
    en: (repo: string) =>
      `Downloaded from jsDelivr, a public service that mirrors ${repo} on GitHub, and from GitHub itself. Like any website, both see your computer's IP address.`,
    zh: (repo: string) => `從 jsDelivr（轉載 GitHub 上 ${repo} 的公共服務）及 GitHub 本身下載。與任何網站一樣，兩者都會看到你電腦的 IP 地址。`,
  },
  off: { en: 'Off', zh: '關閉' },
  offNote: {
    en: 'Hides the past paper bank on this computer. Questions you already took stay in your worksheets.',
    zh: '在這部電腦上隱藏歷屆試題庫。你已取用的題目會保留在你的工作紙中。',
  },
  custom: { en: 'Another address', zh: '其他地址' },
  /** Another address sits folded under this (k-0765): only developers use it. */
  advanced: { en: 'Advanced: another address', zh: '進階：其他地址' },
  customNote: {
    en: 'A folder holding manifest.json and topics/, on https, on this computer (http://localhost…), or a path on this app (/pastpaper-bank/).',
    zh: '存放 manifest.json 及 topics/ 的資料夾：https 地址、這部電腦上的地址（http://localhost…），或此程式內的路徑（/pastpaper-bank/）。',
  },
  address: { en: 'Address', zh: '地址' },
  invalid: { en: 'Not an address this can read from.', zh: '無法從此地址讀取。' },
  sent: {
    en: 'Opening the bank downloads its files from the source. Nothing of yours is sent.',
    zh: '開啟題庫時會從來源下載其檔案。你的任何資料都不會傳送出去。',
  },
  kept: { en: 'Downloaded bank files', zh: '已下載的題庫檔案' },
  keptSize: { en: (mb: string, files: number) => `${mb} MB in ${files} files`, zh: (mb: string, files: number) => `${files} 個檔案，共 ${mb} MB` },
  keptNone: { en: 'Nothing downloaded yet.', zh: '尚未下載任何檔案。' },
  clearKept: { en: 'Remove downloads', zh: '移除已下載檔案' },
  cleared: { en: 'Removed. Topics download again when opened.', zh: '已移除。再開啟課題時會重新下載。' },
});
