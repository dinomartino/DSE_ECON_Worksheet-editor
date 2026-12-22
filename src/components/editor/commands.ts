import { OWN_KEY_AI_ENABLED } from '@/platform/ownKeyAi';
import { openAi, openChecks } from '@/assist/menuStore';
import { isMacPlatform } from '@/components/settings/shortcut';
import { resolveMessages, sideOf, type Catalogue, type Messages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import type { UiLanguage } from '@/settings/language';
import type { LanguageMode, Worksheet } from '@/model/types';
import { useAppDialogs } from '@/store/appDialogs';
import { useWorksheetStore } from '@/store/worksheetStore';
import { ADD_RAIL_MESSAGES } from './AddRail.messages';
import { COMMAND_PALETTE_MESSAGES } from './CommandPalette.messages';
import { DOCUMENT_SETTINGS_MESSAGES } from './DocumentSettings.messages';
import { EXPORT_MESSAGES } from './ExportDialog.messages';
import { TOOLBAR_MESSAGES } from './Toolbar.messages';
import type { Bilingual, SearchableCommand } from './commandSearch';
import { devReportAvailable } from '@/devReport/available';
import { RECREATE_AVAILABLE } from '@/diagramRecreate/available';
import { picturesIn } from '@/diagramRecreate/target';
import { RECREATE_MESSAGES } from '@/components/diagramRecreate/messages';
import { useRecreate } from '@/components/diagramRecreate/recreateStore';
import { MAKE_MESSAGES } from '@/components/diagramMake/messages';
import { makeOn, useMakeDiagrams } from '@/components/diagramMake/makeStore';
import { TOPIC_SCOPE_MESSAGES } from '@/components/topicScope/messages';
import { QUESTION_CHAT_MESSAGES } from '@/components/questionChat/messages';
import { openQuestionChat } from '@/components/questionChat/chatStore';
import { openWriteChat, questionHasWords, writeChatVerb } from '@/assist/verbs/writeChat';
import { buildVerbContext } from '@/assist/runStore';
import { WRITE_DOOR_MESSAGES } from '@/components/rewrite/messages';
import { LONG_CHAT_MESSAGES } from '@/components/studio/chat/long.messages';
import { regenerateExplanationIn } from '@/components/studio/panel/quickVerbs';
import { paperKind } from '@/model/documentShape';
import { ASSIST_MESSAGES } from '@/assist/messages';
import { isPaused } from '@/assist/paused';
import { readRegenerate } from '@/answers/regenerate';
import { studioTrialOn } from '@/questionStudio/trial';
import { DEV_REPORT_MESSAGES } from '@/devReport/devReport.messages';
import { requestDevReport, requestExport, requestFeedback, requestSetup, requestWhatsNew, type SetupTab } from './editorRequests';
import { buildInsertEntries, type InsertEntry } from './insertEntries';
import { keyTally } from '@/balanceKey/plan';
import { BALANCE_KEY_MESSAGES } from '@/components/balanceKey/messages';
import { useBalanceKey } from '@/components/balanceKey/balanceStore';
import { requestTableGrid } from './railRequest';

/**
 * Every command ⌘K finds (k-0201): the Question and Insert menus' entries (the rail's own,
 * `buildInsertEntries`), every Setup setting (`SETUP_INDEX`, guarded against the dialog by
 * `commands.test.ts`), every export, and the views. Names come from the catalogues in both
 * languages, so a translated or renamed entry is found by its new words.
 */

export interface Command extends SearchableCommand {
  /** Which menu it belongs to, shown beside it. */
  where: Bilingual;
  shortcut?: string;
  run: () => void;
}

type SettingKey = keyof typeof DOCUMENT_SETTINGS_MESSAGES;

/** Each Setup setting a teacher looks for, the tab it is on, and Word's words for it. */
export const SETUP_INDEX: ReadonlyArray<{ tab: SetupTab; key: SettingKey; keywords?: string }> = [
  { tab: 'document', key: 'title', keywords: 'title name 標題 名稱' },
  { tab: 'document', key: 'instructions', keywords: 'instructions rubric answer all questions 指示' },
  { tab: 'document', key: 'fonts', keywords: 'font fonts typeface times new roman 新細明體 標楷體 字型 字體' },
  { tab: 'document', key: 'textSize', keywords: 'font size text size points pt 字號 字體大小' },
  { tab: 'document', key: 'lineSpacing', keywords: 'line spacing leading 1.15 1.5 double single 行距 行間距 單倍 雙倍' },
  { tab: 'document', key: 'answerColour', keywords: 'answer colour color marking scheme blue red teacher 答案 顏色 評分 藍色 教師版' },
  { tab: 'document', key: 'justifyText', keywords: 'justify justified align alignment 對齊 左右對齊' },
  { tab: 'document', key: 'optionLayoutAll', keywords: 'options layout columns mc abcd 選項 排列' },
  { tab: 'document', key: 'versions', keywords: 'versions shuffle version a b 版本 亂序' },
  { tab: 'plan', key: 'tabPlan', keywords: 'paper plan plan blueprint topics target classes 規劃 試卷規劃' },
  { tab: 'plan', key: 'target', keywords: 'target marks time minutes 分數 時間' },
  { tab: 'plan', key: 'classes', keywords: 'class classes 班別' },
  { tab: 'plan', key: 'satOn', keywords: 'date exam date sat 日期' },
  { tab: 'plan', key: 'hideFromBank', keywords: 'bank hide 題庫 隱藏' },
  { tab: 'page', key: 'paperSize', keywords: 'paper size page size a4 a3 letter 紙張' },
  { tab: 'page', key: 'orientation', keywords: 'orientation landscape portrait 橫向 直向' },
  { tab: 'page', key: 'margins', keywords: 'margin margins 邊界' },
  { tab: 'page', key: 'betweenQuestions', keywords: 'space between questions mc spacing gap 空位 行距' },
  { tab: 'page', key: 'betweenLong', keywords: 'space between long questions lq structured answer lines spacing gap 空位 行距 長題目 結構題' },
  { tab: 'page', key: 'startEveryQuestion', keywords: 'page break new page every question 分頁 新頁' },
  { tab: 'furniture', key: 'tabFurniture', keywords: 'header footer page number page numbers 頁首 頁尾 頁碼' },
  { tab: 'furniture', key: 'ruleLine', keywords: 'rule line header line border 分隔線' },
  { tab: 'cover', key: 'coverHeading', keywords: 'cover mock exam cover page 封面' },
  { tab: 'cover', key: 'paperStyle', keywords: 'cover paper style 試卷 類型' },
  { tab: 'cover', key: 'instructionNumbers', keywords: 'instructions numbers 指示 編號' },
  { tab: 'cover', key: 'writeInBoxes', keywords: 'candidate number boxes write in 方格' },
  { tab: 'cover', key: 'examinerGrid', keywords: 'examiner marks grid 閱卷 評分' },
  { tab: 'cover', key: 'titleSection', keywords: 'title page 1 標題' },
  { tab: 'saved', key: 'tabSaved', keywords: 'saved settings preset template default reuse same style apply 設定 範本 預設 套用 已儲存' },
];

const TAB_KEY: Record<SetupTab, SettingKey> = {
  document: 'tabWorksheet',
  plan: 'tabPlan',
  page: 'tabPage',
  furniture: 'tabFurniture',
  cover: 'tabCover',
  saved: 'tabSaved',
};

/** Word's words for the Question and Insert menus' entries, by entry id. */
const INSERT_KEYWORDS: Record<string, string> = {
  mcq: 'multiple choice mc mcq 多項選擇題 選擇題',
  structured: 'structured long question lq parts 結構題 長題目 分題',
  fromBank: 'bank reuse copy 題庫',
  table: 'insert table grid cells 表格 插入表格',
  picture: 'insert picture image photo screenshot 圖片 相片 截圖',
  section: 'section restart numbering 部分 重新編號',
  partHeader: 'part header marks 分部',
  questionCount: 'question count there are 題目數量',
  stimulus: 'source passage shared data case 共用資料',
  heading: 'heading title 標題',
  text: 'text paragraph note instructions 文字 備註 段落',
  labelList: 'label list 列表',
  answerLines: 'ruled lines writing lines answer lines 橫線 答題線',
  answerSpace: 'dotted lines answer space qab 點線 答題空間',
  answerSpaceFill: 'dotted lines fill page end answer space 點線 頁尾',
  spacer: 'blank space gap spacer 留白 空白',
  divider: 'divider line rule horizontal line separator 分隔線',
  pageBreak: 'page break new page ctrl enter 分頁 新頁',
};

const both = <C extends Catalogue>(catalogue: C) => ({
  en: resolveMessages(catalogue, 'en'),
  zh: resolveMessages(catalogue, 'zh-HK'),
});
const pick = <C extends Catalogue>(m: { en: Messages<C>; zh: Messages<C> }, key: keyof C): Bilingual => ({
  en: m.en[key] as string,
  zh: m.zh[key] as string,
});

export interface CommandContext {
  worksheet: Worksheet;
  readOnly: boolean;
  afterId?: string;
  labelFor: (id: string | undefined) => string | undefined;
}

export function buildCommands({ worksheet, readOnly, afterId, labelFor }: CommandContext): Command[] {
  const store = useWorksheetStore.getState();
  const mac = isMacPlatform();
  const key = (letter: string) => (mac ? `⌘${letter}` : `Ctrl+${letter}`);
  const rail = both(ADD_RAIL_MESSAGES);
  const setup = both(DOCUMENT_SETTINGS_MESSAGES);
  const bar = both(TOOLBAR_MESSAGES);
  const own = both(COMMAND_PALETTE_MESSAGES);
  const commands: Command[] = [];

  if (!readOnly) {
    // The rail's entries, built once per language and paired by id.
    const built = (lang: UiLanguage) =>
      buildInsertEntries({
        m: resolveMessages(ADD_RAIL_MESSAGES, lang),
        english: lang === 'en',
        worksheet,
        afterId,
        labelFor,
        addQuestion: store.addQuestion,
        addLayoutElement: store.addLayoutElement,
        insertBlockAtAnchor: store.insertBlockAtAnchor,
      });
    const en = built('en');
    const zh = built('zh-HK');
    const add = (entries: InsertEntry[], zhEntries: InsertEntry[], where: Bilingual) => {
      entries.forEach((entry, index) => {
        const other = zhEntries[index];
        if (entry.choices) {
          add(entry.choices, other.choices ?? [], {
            en: `${where.en} › ${entry.label}`,
            zh: `${where.zh} › ${other.label}`,
          });
          return;
        }
        commands.push({
          id: `insert:${entry.id}`,
          label: { en: entry.label, zh: other.label },
          where,
          keywords: INSERT_KEYWORDS[entry.id],
          run: entry.pickTable ? requestTableGrid : () => entry.run?.(afterId),
        });
      });
    };
    add(en.questions, zh.questions, pick(rail, 'groupQuestion'));
    add(en.layout, zh.layout, pick(rail, 'groupElement'));

    const setupWhere = pick(bar, 'setup');
    for (const { tab, key: settingKey, keywords } of SETUP_INDEX) {
      const tabName = pick(setup, TAB_KEY[tab]);
      const label = pick(setup, settingKey);
      commands.push({
        id: `setup:${settingKey}`,
        label,
        where: { en: `${setupWhere.en} › ${tabName.en}`, zh: `${setupWhere.zh} › ${tabName.zh}` },
        keywords,
        // A tab named for itself opens the tab; a setting is shown inside it.
        run: () =>
          requestSetup(tab, settingKey === TAB_KEY[tab] ? undefined : (setup[sideOf(uiLanguage())][settingKey] as string)),
      });
    }
    // Balance answer key (k-0802): an action on the paper's MC options, beside Option layout in Setup.
    if (keyTally(worksheet).total > 0) {
      const tabName = pick(setup, 'tabWorksheet');
      commands.push({
        id: 'setup:balanceKey',
        label: pick(both(BALANCE_KEY_MESSAGES), 'command'),
        where: { en: `${setupWhere.en} › ${tabName.en}`, zh: `${setupWhere.zh} › ${tabName.zh}` },
        keywords: 'balance answer key spread distribution shuffle options order abcd letters even 平均 答案 分佈 選項 次序 調動 打亂',
        run: () => useBalanceKey.getState().openDialog(),
      });
    }
    commands.push({
      id: 'setup:open',
      label: pick(own, 'setupWhole'),
      where: setupWhere,
      keywords: 'setup page setup document settings 頁面設定',
      run: () => requestSetup('document'),
    });
    // The paper's topic scope (k-0689), found by name: Setup › Paper plan › Topics (k-0760).
    const scopeLabel = pick(both(TOPIC_SCOPE_MESSAGES), 'label');
    commands.push({
      id: 'setup:topicScope',
      label: scopeLabel,
      where: { en: `${setupWhere.en} › ${pick(setup, TAB_KEY.plan).en}`, zh: `${setupWhere.zh} › ${pick(setup, TAB_KEY.plan).zh}` },
      keywords: 'topics scope syllabus paper topics compulsory elective this term 課題 範圍 必修 選修',
      run: () => requestSetup('plan', scopeLabel[sideOf(uiLanguage())]),
    });
  }

  const exportWhere = pick(both(EXPORT_MESSAGES), 'title');
  const exportCommand = (id: keyof typeof COMMAND_PALETTE_MESSAGES, keywords: string, run: () => void) =>
    commands.push({ id: `export:${String(id)}`, label: pick(own, id), where: exportWhere, keywords, run });
  exportCommand('exportWord', 'word docx download save as 下載', () => requestExport('docx', 'paper'));
  exportCommand('exportPdf', 'pdf print 列印', () => requestExport('pdf', 'paper'));
  exportCommand('exportKey', 'answer key marking scheme mark scheme 評卷參考 答案', () => requestExport('docx', 'answerKey'));
  exportCommand('exportApps', 'csv kahoot blooket zipgrade 其他應用程式', () => requestExport('docx', 'apps'));
  exportCommand('exportJson', 'json backup save a copy worksheet file 備份', () => requestExport('json'));

  const view = pick(own, 'groupView');
  const more = pick(own, 'groupMore');
  const setLanguage = (language: LanguageMode) => () => store.setMode({ language });
  const viewCommands: Array<[keyof typeof TOOLBAR_MESSAGES, string, () => void, string?]> = [
    ['langEn', 'english 英文', setLanguage('en')],
    ['langZh', 'chinese 中文', setLanguage('zh')],
    ['langBoth', 'bilingual both english chinese 中英 雙語', setLanguage('bilingual')],
    ['student', 'student version hide answers 學生', () => {
      store.setDocumentView('paper');
      store.setMode({ version: 'student' });
    }],
    ['teacher', 'teacher version show answers 教師 答案', () => {
      store.setDocumentView('paper');
      store.setMode({ version: 'teacher' });
    }],
    ['markingScheme', 'marking scheme answer key mark scheme 評卷參考 答案', () => store.setDocumentView('answerKey')],
    ['preview', 'preview print preview 預覽', () => store.setPrintPreview(true)],
    ['edit', 'edit editing 編輯', () => store.setPrintPreview(false)],
  ];
  for (const [id, keywords, run] of viewCommands) {
    commands.push({ id: `view:${String(id)}`, label: pick(bar, id), where: view, keywords, run });
  }

  if (!readOnly) {
    commands.push(
      { id: 'more:save', label: pick(bar, 'saveNow'), where: more, keywords: 'save 儲存', shortcut: key('S'), run: () => void store.save().catch(() => {}) },
      { id: 'more:undo', label: pick(bar, 'undo'), where: more, keywords: 'undo 復原', run: store.undo },
      { id: 'more:redo', label: pick(bar, 'redo'), where: more, keywords: 'redo 重做', run: store.redo },
    );
    if (OWN_KEY_AI_ENABLED) {
      commands.push({ id: 'more:ai', label: pick(own, 'aiTools'), where: more, keywords: 'ai translate generate answers 翻譯', shortcut: key('J'), run: () => openAi() });
    } else {
      // A release build keeps the rules-only checks behind the same shortcut (k-0693).
      commands.push({ id: 'more:checks', label: pick(own, 'checks'), where: more, keywords: 'check terms edb glossary 檢查 用詞 詞彙', shortcut: key('J'), run: () => openChecks() });
    }
    // ✦ Write with AI… (k-0827 step 5, u-ilht 1a): the ✦ AI menu's one writing row, here too; it
    // opens the ✦ Write chat on the selection (nothing → new questions, one → Draft or Modify,
    // several → Rewrite). Draft, Modify and Draft an LQ keep their own names here, opening the
    // same chat; Rewrite's Change the focus / Reword are Modify's quick buttons (k-0808), so
    // Modify is found by their words too.
    const selected = store.selectedQuestionId;
    const keyView = store.documentView === 'answerKey';
    if (OWN_KEY_AI_ENABLED && !isPaused(writeChatVerb.id)) {
      const ctx = buildVerbContext();
      const offer = writeChatVerb.available(ctx);
      if (offer && offer.disabledReason === undefined) {
        commands.push({
          id: 'more:writeChat',
          label: pick(both(WRITE_DOOR_MESSAGES), 'command'),
          where: more,
          keywords: 'ai write chat new questions draft modify rewrite reword 擬題 擬寫 新題目 修改 改寫 對話',
          run: () => openWriteChat(buildVerbContext()),
        });
      }
    }
    if (OWN_KEY_AI_ENABLED && selected !== undefined && worksheet.questions.some((q) => q.id === selected)) {
      commands.push({
        id: 'more:draft',
        label: pick(both(QUESTION_CHAT_MESSAGES), 'draftCommand'),
        where: more,
        keywords: 'ai draft write chat empty question 擬寫 題目 對話',
        run: () => openQuestionChat(selected, 'draft'),
      });
      if (questionHasWords(worksheet, selected)) {
        commands.push({
          id: 'more:modify',
          label: pick(both(QUESTION_CHAT_MESSAGES), 'modifyCommand'),
          where: more,
          keywords: 'ai modify edit change chat question marks rewrite reword focus wording 修改 題目 對話 分數 改寫 考核重點 換個說法 字眼',
          run: () => openQuestionChat(selected, 'modify'),
        });
      }
      // ✦ Regenerate explanation (k-0801): an MC question with an explanation. Off the ✦ AI menu
      // since k-0827 step 5: the ✦ Write chat opens on the question and its New explanation runs.
      const mode = useWorksheetStore.getState().mode;
      if (!isPaused('write.explanation') && readRegenerate(worksheet, selected, mode).ok) {
        commands.push({
          id: 'more:regenerateExplanation',
          label: pick(both(ASSIST_MESSAGES), 'regenCommand'),
          where: more,
          keywords: 'ai regenerate rewrite new explanation rationale why answer mc 重寫 解釋 理據 原因 答案',
          run: () => regenerateExplanationIn(selected),
        });
      }
    }
    // ✦ Draft an LQ… (k-0797; a ✦ AI menu row until k-0827 step 5): the ✦ Write chat set to LQ, a
    // new question after the insert point. Not on Paper 1 (MC only) or the Marking scheme view.
    if (OWN_KEY_AI_ENABLED && !isPaused('write.chat') && !keyView && paperKind(worksheet) !== 'paper1') {
      commands.push({
        id: 'more:lqDraft',
        label: pick(both(LONG_CHAT_MESSAGES), 'command'),
        where: more,
        keywords: 'ai draft lq long question write marks scheme 草擬 長題目 擬寫 評卷參考',
        run: () => void import('@/components/studio/panel/paperChat').then(({ openLongChat }) => openLongChat()),
      });
    }
    // ✦ Recreate as diagram (k-0670): develop builds with the studio on, a paper with pictures.
    if (RECREATE_AVAILABLE && studioTrialOn() && picturesIn(worksheet).length > 0) {
      commands.push({
        id: 'more:recreate',
        label: pick(both(RECREATE_MESSAGES), 'command'),
        where: more,
        keywords: 'ai recreate redraw picture image diagram editable import 重繪 圖片 圖表 可編輯',
        run: () => useRecreate.getState().pick(),
      });
    }
    // ✦ Make diagrams for this question (k-0764): the selected question, where Recreate is.
    if (makeOn() && selected !== undefined && worksheet.questions.some((q) => q.id === selected)) {
      commands.push({
        id: 'more:makeDiagrams',
        label: pick(both(MAKE_MESSAGES), 'command'),
        where: more,
        keywords: 'ai make draw diagrams model answer figure picture recreate 製作 繪製 圖表 參考答案 圖片',
        run: () => useMakeDiagrams.getState().start(selected),
      });
    }
    // ✦ Make diagrams for the whole paper (k-0764 step 2): its confirm list, nothing sent from here.
    if (makeOn() && worksheet.questions.length > 0) {
      commands.push({
        id: 'more:makeDiagramsPaper',
        label: pick(both(MAKE_MESSAGES), 'paperCommand'),
        where: more,
        keywords: 'ai make draw diagrams whole paper all questions model answer figure picture recreate 整份 試卷 製作 繪製 圖表 參考答案',
        run: () => useMakeDiagrams.getState().startPaper(),
      });
    }
  }
  commands.push(
    { id: 'more:settings', label: pick(own, 'settings'), where: more, keywords: 'settings preferences appearance dark language watermark terms sync credits api key 設定 外觀 語言 AI 點數 浮水印 用詞 翻譯 同步 歷屆試題庫', shortcut: key(','), run: () => useAppDialogs.getState().openSettings() },
    { id: 'more:whatsNew', label: pick(bar, 'whatsNew'), where: more, keywords: 'whats new changes release notes 最新', run: requestWhatsNew },
    { id: 'more:feedback', label: pick(bar, 'sendFeedback'), where: more, keywords: 'feedback bug report problem 意見 回饋', run: requestFeedback },
  );
  // Develop builds only (u-tu9w): never in a release build.
  if (devReportAvailable()) {
    commands.push({
      id: 'more:devReport',
      label: pick(both(DEV_REPORT_MESSAGES), 'command'),
      where: more,
      keywords: 'dev debug troubleshoot export log bug zip agent 開發 排解 問題 匯出',
      run: requestDevReport,
    });
  }
  return commands;
}
