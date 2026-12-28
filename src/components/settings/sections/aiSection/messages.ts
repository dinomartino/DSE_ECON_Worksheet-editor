import type { AiErrorKind } from '@/ai/types';
import { defineMessages, type Messages, type TextKey } from '@/i18n/catalogue';
import { GLOSSARY_ATTRIBUTION } from '@/glossary/attribution';
import type { SecretStore } from '@/platform/secrets';

/** Settings → AI, and the provider badges the menu's SetupCard shares. */
export const AI_SECTION_MESSAGES = defineMessages({
  // Chat history (k-0817, u-wx1z)
  chatHistoryHeading: { en: 'Chat history', zh: '對話紀錄' },
  chatHistoryBody: {
    en: 'Your ✦ Write and Econ Studio chats are kept only on this computer, with the pictures in them.',
    zh: '你在 ✦ 擬題和 Econ Studio 的對話，連同其中的圖片，只儲存在這部電腦。',
  },
  chatHistoryTopics: {
    en: 'Topics in the studio’s DRQ tab are kept apart: deleting the chats leaves them. Delete a topic in Topics there.',
    zh: '工作室 DRQ 分頁的「題材」另行儲存，刪除對話不會影響它們。如要刪除題材，請在該處的「題材」刪除。',
  },
  chatHistoryDelete: { en: 'Delete all chat history on this computer', zh: '刪除這部電腦上的所有對話紀錄' },
  chatHistoryAsk: {
    en: (n: number) => `Delete ${n === 1 ? 'the 1 saved chat' : `all ${n} saved chats`} on this computer, in ✦ Write and Econ Studio, with their pictures? This can't be undone. Questions you already added to a paper stay in the paper.`,
    zh: (n: number) => `刪除這部電腦上 ✦ 擬題和 Econ Studio 的${n === 1 ? ' 1 個' : `全部 ${n} 個`}已儲存對話及其圖片？此操作無法復原。已加入試卷的題目會保留在試卷中。`,
  },
  chatHistoryGo: { en: (n: number) => `Delete ${n === 1 ? '1 chat' : `${n} chats`}`, zh: (n: number) => `刪除 ${n} 個對話` },
  chatHistoryCancel: { en: 'Cancel', zh: '取消' },
  chatHistoryBusy: { en: 'The AI is writing. Delete the history when it has finished.', zh: 'AI 正在撰寫。完成後才可刪除對話紀錄。' },
  chatHistoryNone: { en: 'No saved chats.', zh: '沒有已儲存的對話。' },
  chatHistoryDone: { en: 'All chat history on this computer was deleted.', zh: '這部電腦上的所有對話紀錄已刪除。' },
  unsavedKey: { en: "You haven't saved this key.", zh: '你還未儲存這個 API key。' },
  saveAndTest: { en: 'Save & test', zh: '儲存並測試' },
  moreProviders: { en: 'More providers', zh: '更多供應商' },
  // The names after More providers: product names stay English, Custom is translated, a 中文 list takes 、.
  customShort: { en: 'Custom', zh: '自訂' },
  listSeparator: { en: ', ', zh: '、' },
  providerGroup: { en: 'AI provider', zh: 'AI 供應商' },
  moreProviderGroup: { en: 'More AI providers', zh: '更多 AI 供應商' },
  includeTeacher: {
    en: 'Include answers, explanations and mark schemes when translating',
    zh: '翻譯時包括答案、解說和評卷參考',
  },
  geminiLight: {
    en: 'Use the cheaper Gemini Flash-Lite for simple jobs (translation, topic tagging, test)',
    zh: '簡單工作（翻譯、標記課題、測試連線）改用較便宜的 Gemini Flash-Lite',
  },
  geminiLightNote: {
    en: 'Uses your own Google quota. Answers may differ slightly from your chosen model.',
    zh: '會用你自己的 Google 配額。答案可能與你所選的模型略有不同。',
  },
  trialTitle: { en: 'Question studio trial', zh: '擬題工作室試用' },
  trialBody: {
    en: 'The trial for the Question studio: 30 invented briefs written with your AI key, your marks on each draft, the bar it has to reach, and a report to copy.',
    zh: '擬題工作室的試用：用你的 AI key 寫 30 個虛構題目要求，你為每份草稿評分，對照要達到的標準，並可複製報告。',
  },
  trialOpen: { en: 'Open the trial kit', zh: '開啟試用工具' },
  trialOff: { en: 'Turn the trial off', zh: '關閉試用' },
  privacyAndTerms: { en: 'What is sent, and where terms come from', zh: '會傳送甚麼及用詞來源' },
  // The tab's sub-headings and its "On this page" links (k-0765).
  onThisPage: { en: 'On this page:', zh: '在此頁：' },
  creditsHeading: { en: 'AI credits (DSEcon Mentor)', zh: 'AI 點數（DSEcon Mentor）' },
  creditsLink: { en: 'AI credits', zh: 'AI 點數' },
  ownKeyHeading: { en: 'Your own API key', zh: '自己的 API key' },
  translationHeading: { en: 'Translation', zh: '翻譯' },
  devTools: { en: 'Development tools', zh: '開發工具' },

  // The DSEcon Mentor account (k-0519): AI without a key, paid by credits.
  mentorTitle: { en: 'DSEcon Mentor account', zh: 'DSEcon Mentor 帳戶' },
  mentorBlurb: {
    en: 'Use AI without an API key. Sign in, then pay only for what you use. New accounts get free trial credits.',
    zh: '毋須 API key 即可使用 AI。登入後按用量付費。新帳戶可獲免費試用點數。',
  },
  mentorSignIn: { en: 'Sign in with DSEcon Mentor', zh: '以 DSEcon Mentor 登入' },
  mentorPrices: { en: 'Prices', zh: '收費' },
  mentorStarting: { en: 'Opening DSEcon Mentor…', zh: '正在開啟 DSEcon Mentor…' },
  mentorWaiting: {
    en: (code: string) => `In your browser, check that the code is ${code}, then press Allow. This updates by itself.`,
    zh: (code: string) => `請在瀏覽器確認代碼是 ${code}，然後按「允許」。這裏會自動更新。`,
  },
  mentorOpenAgain: { en: 'Open the page again', zh: '再次開啟頁面' },
  /** AI is set to the account and Mentor refused the sign-in (k-1109); `paidNote`: `ownKeyPaidNote`. */
  mentorSignInEnded: {
    en: (paidNote: string) => `You are signed out of DSEcon Mentor, so AI is waiting. Sign in again, or use your own key. ${paidNote}`,
    zh: (paidNote: string) => `你已登出 DSEcon Mentor，AI 正等待你的選擇。請重新登入，或改用自己的 API key。${paidNote}`,
  },
  mentorDenied: { en: 'Sign-in was not allowed.', zh: '登入未獲允許。' },
  mentorExpired: { en: 'The sign-in code expired. Sign in again.', zh: '登入代碼已過期，請重新登入。' },
  mentorKeychain: {
    en: "Couldn't keep the sign-in on this computer. Sign in again.",
    zh: '未能在這部電腦保存登入資料，請重新登入。',
  },
  mentorSignedIn: { en: 'Signed in', zh: '已登入' },
  mentorCredits: {
    en: (n: string) => `${n} credits left`,
    zh: (n: string) => `尚餘 ${n} 點`,
  },
  mentorPaused: {
    en: "DSEcon Mentor's AI is paused for today (a safety stop). It is back after midnight; until then, use your own key.",
    zh: 'DSEcon Mentor 的 AI 今日已暫停（安全上限），午夜後恢復；在此之前，請改用你自己的 API key。',
  },
  mentorOff: {
    en: "DSEcon Mentor's AI is switched off at the moment. Use your own key.",
    zh: 'DSEcon Mentor 的 AI 現已關閉。請改用你自己的 API key。',
  },
  mentorChecking: { en: 'Checking your credits…', zh: '正在查詢點數…' },
  mentorRefresh: { en: 'Refresh', zh: '重新整理' },
  mentorBuy: { en: 'Buy credits', zh: '購買點數' },
  mentorPacks: { en: 'Credit packs:', zh: '點數套裝：' },
  buyQuickPicks: { en: 'Amounts', zh: '金額' },
  buyAmount: { en: 'Amount', zh: '金額' },
  buyPreview: {
    en: (credits: string, questions: string) => `≈ ${credits} credits · ≈ ${questions} questions`,
    zh: (credits: string, questions: string) => `≈ ${credits} 點 · ≈ ${questions} 條題目`,
  },
  buyCredits: { en: (credits: string) => `≈ ${credits} credits`, zh: (credits: string) => `≈ ${credits} 點` },
  buyRange: {
    en: (min: string, max: string) => `Enter a whole amount from HK$${min} to HK$${max}.`,
    zh: (min: string, max: string) => `請輸入 HK$${min} 至 HK$${max} 的整數金額。`,
  },
  mentorPack: {
    en: (price: string, credits: string) => `HK$${price} · ${credits} credits`,
    zh: (price: string, credits: string) => `HK$${price} · ${credits} 點`,
  },
  mentorSignOut: { en: 'Sign out', zh: '登出' },
  mentorInUse: {
    en: 'AI uses your DSEcon Mentor account (Gemini Helium). No VPN needed.',
    zh: 'AI 正使用你的 DSEcon Mentor 帳戶（Gemini Helium），毋須 VPN。',
  },
  mentorNotInUse: { en: 'AI uses your own key now.', zh: '現時 AI 使用你自己的 API key。' },
  mentorUse: { en: 'Use my DSEcon Mentor account', zh: '改用 DSEcon Mentor 帳戶' },
  /** One line in the account card; the whole paragraph is under "What is sent" (k-0765). */
  mentorPrivacyShort: {
    en: 'Your text, and pictures for some features, go through DSEcon Mentor to Google Gemini. When you tag topics or use the AI chat, some text also goes to TypeSafe in the US. Neither uses it for training. Mentor keeps only a usage record, never your text or pictures.',
    zh: '你的文字（部分功能亦包括圖片）會經 DSEcon Mentor 傳送到 Google Gemini。標記課題或使用 AI 對話時，部分文字亦會傳送到美國的 TypeSafe。兩者都不會用這些內容訓練模型。Mentor 只保留使用紀錄，不會保留你的文字或圖片。',
  },
  mentorPrivacyHeading: { en: 'DSEcon Mentor credits', zh: 'DSEcon Mentor 點數' },
  mentorPrivacy: {
    en: "Your text goes to DSEcon Mentor's server and on to Google Gemini; questions you ask it to tag by topic, and your AI chat messages, with the first words of some questions and drafts on your paper, also go to TypeSafe (in the US) to choose the topics and tell what you're asking for. Neither uses them for training. Mentor keeps only a usage record (when, which feature, cost), never your text.",
    zh: '你的文字會傳送到 DSEcon Mentor 的伺服器，再轉交 Google Gemini；你要求標記課題的題目、你在 AI 對話輸入的訊息，以及試卷上部分題目和草稿的開首文字，亦會傳送到 TypeSafe（位於美國），以選出課題和理解你的要求。兩者都不會用這些內容訓練模型。Mentor 只保留使用紀錄（時間、功能、費用），不會保留你的文字。',
  },
  mentorNegative: {
    en: 'Your credit balance is below zero after a refund or dispute. Buy credits to continue.',
    zh: '因退款或爭議，你的點數結餘已低於零。請購買點數以繼續。',
  },
  mentorNoTrial: { en: 'No free trial on this account.', zh: '這個帳戶沒有免費試用。' },
  /** An admin account (CONTRACT v1.9, k-0769): shown instead of the credits left. */
  mentorUnlimited: { en: 'Admin account: unlimited credits', zh: '管理員帳戶：不限點數' },
  mentorGroundingOn: {
    en: 'Your teaching notes on DSEcon Mentor guide drafts, explanations, syllabus checks and topic tagging. The notes stay on Mentor. To work without them, turn off Use my notes beside the Draft or Send button in the ✦ Write tab.',
    zh: '你在 DSEcon Mentor 上的教學筆記會用於擬題、解釋、課程覆蓋檢查和課題標記。筆記只留在 Mentor。如不想使用，可在 ✦ 擬題分頁的「擬寫」或「傳送」按鈕旁關上「使用我的筆記」。',
  },
  mentorGroundingDesktop: {
    en: 'Using your teaching notes on DSEcon Mentor works in the desktop app only.',
    zh: '使用你在 DSEcon Mentor 上的教學筆記只限桌面版。',
  },
  mentorRevokeFailed: {
    en: 'Signed out on this computer, but DSEcon Mentor couldn’t be reached, so the sign-in still works there. To end it, open your account and press Sign out under “Econ Studio sign-ins”.',
    zh: '已在這部電腦登出，但未能連上 DSEcon Mentor，所以這次登入在 Mentor 仍然有效。如要結束，請打開你的帳戶，在「Econ Studio 登入」下按「登出」。',
  },
  mentorOpenAccount: { en: 'Open my account', zh: '打開我的帳戶' },
  mentorTabOnly: { en: 'Shared computer: keep me signed in only in this tab', zh: '共用電腦：只在這個分頁保持登入' },
  mentorKeptBrowser: {
    en: 'This browser keeps you signed in until you sign out, or for 14 days of no use. On a shared computer, sign out when you finish.',
    zh: '這個瀏覽器會保持登入，直至你登出，或 14 天沒有使用為止。在共用電腦上，用完請登出。',
  },
  mentorTestServer: {
    en: (host: string) => `Test build: uses the DSEcon Mentor at ${host}, not dseconmentor.com.`,
    zh: (host: string) => `測試版本：使用 ${host} 的 DSEcon Mentor，而不是 dseconmentor.com。`,
  },
  mentorKeptTab: { en: 'Signed in only in this tab: closing it signs you out.', zh: '只在這個分頁登入：關閉分頁即會登出。' },
  ownKeyAdvanced: { en: 'Your own API key (advanced)', zh: '自己的 API key（進階）' },

  yourKeys: { en: 'Saved keys', zh: '已儲存的 API key' },
  savedCount: { en: (n: number) => `${n} saved`, zh: (n: number) => `已儲存 ${n} 個` },
  forgetAllAsk: { en: 'Forget every AI key saved here?', zh: '要移除這裏儲存的所有 AI key 嗎？' },
  forgetAll: { en: 'Forget all', zh: '全部移除' },
  forgetRefused: {
    en: "The keychain did not let go of the key, so it is still saved on this computer. Try Forget again.",
    zh: '鑰匙圈未能移除該 API key，所以它仍儲存在這部電腦。請再按「移除」。',
  },
  forgetOneAsk: { en: 'Forget this key?', zh: '要移除這個 API key 嗎？' },
  forget: { en: 'Forget', zh: '移除' },
  cancel: { en: 'Cancel', zh: '取消' },
  /** Where a key is kept, inside a sentence (`storeLabel`). */
  storeKeychain: { en: 'your Keychain', zh: '你的鑰匙圈' },
  storeCredentialManager: { en: 'Windows Credential Manager', zh: 'Windows 認證管理員' },
  storeBrowser: { en: 'this browser', zh: '這個瀏覽器' },
  storeTab: { en: 'this tab only', zh: '只限這個分頁' },
  storeSession: { en: 'this session only', zh: '只限這次使用' },
  inStore: { en: (store: string) => `in ${store}`, zh: (store: string) => `存於${store}` },
  savedIn: { en: (store: string) => `Saved in ${store}`, zh: (store: string) => `儲存在${store}` },
  inUse: { en: 'In use', zh: '使用中' },

  test: { en: 'Test', zh: '測試' },
  testing: { en: 'Testing…', zh: '測試中…' },
  connected: { en: '✓ Connected', zh: '✓ 已連線' },
  notTested: { en: 'Not tested', zh: '未測試' },
  testFailed: { en: 'Test failed', zh: '測試失敗' },
  errRegion: { en: 'Not available here', zh: '此地區不可用' },
  errBadKey: { en: 'Key not accepted', zh: 'API key 不獲接受' },
  errKeyBlocked: { en: 'Key blocked', zh: 'API key 已被封鎖' },
  errNetworkOrKey: { en: 'No answer', zh: '沒有回應' },
  errNetwork: { en: 'No connection', zh: '未能連線' },
  errQuota: { en: 'Limit reached', zh: '已達用量上限' },
  errBilling: { en: 'No balance', zh: '餘額不足' },
  errModel: { en: 'Model not found', zh: '找不到模型' },
  errTimeout: { en: 'Timed out', zh: '逾時' },
  errServer: { en: 'Provider trouble', zh: '供應商出現問題' },
  errNotConfigured: { en: 'Not set up', zh: '未設定' },

  apiKey: { en: 'API key', zh: 'API key' },
  apiKeyFor: { en: (provider: string) => `${provider} API key`, zh: (provider: string) => `${provider} API key` },
  hide: { en: 'Hide', zh: '隱藏' },
  show: { en: 'Show', zh: '顯示' },
  pasteFirst: { en: 'Paste a key first', zh: '請先貼上 API key' },
  getKey: { en: 'Get a key ↗', zh: '取得 API key ↗' },
  testConnection: { en: 'Test connection', zh: '測試連線' },
  saveWithoutTesting: { en: 'Save without testing', zh: '不測試，直接儲存' },
  useWithoutTesting: { en: 'Use without testing', zh: '不測試，直接使用' },
  testAnyway: { en: 'Test anyway', zh: '仍然測試' },
  keychainDenied: {
    en: (os: string, store: string) => `${os} didn’t allow access to ${store}.`,
    zh: (os: string, store: string) => `${os} 不允許存取${store}。`,
  },
  keychainFailed: {
    en: (store: string) => `The key couldn’t be saved in ${store}.`,
    zh: (store: string) => `未能把 API key 儲存在${store}。`,
  },
  sessionOnlyAsk: { en: 'Use this key for this session only?', zh: '只在這次使用這個 API key？' },
  useForSession: { en: 'Use for this session', zh: '只用於這次' },
  tryAgain: { en: 'Try again', zh: '再試一次' },
  connectedLine: {
    en: (seconds: string, sample: string) => ` Connected · ${seconds} s · ${sample}`,
    zh: (seconds: string, sample: string) => ` 已連線 · ${seconds} 秒 · ${sample}`,
  },
  skippedGlossary: { en: ' · didn’t use the glossary term', zh: ' · 沒有採用詞彙表的用詞' },
  useDeepSeek: { en: 'Use DeepSeek', zh: '改用 DeepSeek' },
  useQwen: { en: 'Use Qwen', zh: '改用 Qwen' },

  rememberBrowser: { en: 'Remember this key in this browser', zh: '在這個瀏覽器記住這個 API key' },
  rememberWindows: { en: 'Remember in Windows Credential Manager', zh: '記住在 Windows 認證管理員' },
  rememberMac: { en: 'Remember on this Mac (Keychain)', zh: '在這部 Mac 記住（鑰匙圈）' },
  rememberOffTitle: {
    en: 'Left off, the key is forgotten when you close the tab.',
    zh: '不剔選的話，關閉分頁後便會忘記這個 API key。',
  },
  sharedComputer: { en: 'Leave off on a shared computer.', zh: '共用電腦請不要剔選。' },

  model: { en: 'Model', zh: '模型' },
  suggested: { en: 'Suggested', zh: '建議' },
  accountModels: { en: 'Models from your account', zh: '你帳戶中的模型' },
  otherModel: { en: 'Other…', zh: '其他…' },
  listModels: { en: '↻ List my models', zh: '↻ 列出我的模型' },
  modelId: { en: 'Model id', zh: '模型 ID' },
  modelIdPlaceholder: { en: 'Model id, e.g. qwen3:8b', zh: '模型 ID，例如 qwen3:8b' },
  modelIdChars: { en: 'Letters, digits and . _ : / @ - only.', zh: '只可使用英文字母、數字和 . _ : / @ -' },
  noModels: { en: 'No models were listed for this key.', zh: '這個 API key 沒有列出任何模型。' },
  keyInModel: {
    en: 'That looks like an API key. Paste it into the key field.',
    zh: '這看來是 API key，請貼到 API key 欄。',
  },

  workspaceHint: {
    en: 'Model Studio → Workspace Management → copy the API Host',
    zh: 'Model Studio → Workspace Management → 複製 API Host',
  },
  region: { en: 'Region', zh: '地區' },
  workspace: { en: 'Workspace', zh: 'Workspace' },
  workspacePlaceholder: { en: 'Workspace API Host or id', zh: 'Workspace API Host 或 ID' },
  notWorkspace: {
    en: (hint: string) => `That isn't a workspace for this region. ${hint}.`,
    zh: (hint: string) => `這不是此地區的 Workspace。${hint}。`,
  },
  /** The Custom key was saved for another address (k-1109): kept for it, never sent to the new one. */
  keyHeld: {
    en: (host: string) => `The server address has changed. Your saved key is for ${host}, so it is not sent to the new address. Paste the new address's key, or change the address back.`,
    zh: (host: string) => `伺服器位址已更改。已儲存的 API key 屬於 ${host}，不會傳送到新位址。請貼上新位址的 API key，或改回原來的位址。`,
  },
  keyHeldRow: {
    en: (host: string) => `Only for ${host}. Not sent to the new address.`,
    zh: (host: string) => `只用於 ${host}，不會傳送到新位址。`,
  },
  serverAddress: { en: 'Server address', zh: '伺服器位址' },
  badAddress: {
    en: 'Use an https:// address, or http:// on this computer only.',
    zh: '請使用 https:// 位址；http:// 只限這部電腦。',
  },

  whatIsSent: { en: 'With your own key', zh: '用自己的 API key 時' },
  sentBody: {
    en: (desktop: boolean, provider: string, privacy: string) =>
      `When you use an AI feature, the text it needs, and pictures for some features, go straight from this ${desktop ? 'computer' : 'browser'} to ${provider} with your key. Nothing is sent until you press a button that uses AI or send a message in an AI chat. A translation also sends nearby translated lines from the same question. Testing a key or listing models sends nothing from your papers. ${privacy}`,
    zh: (desktop: boolean, provider: string, privacy: string) =>
      `使用 AI 功能時，所需的文字（部分功能亦包括圖片）會連同你的 API key，由${desktop ? '這部電腦' : '這個瀏覽器'}直接傳送到 ${provider}。在你按下使用 AI 的按鈕，或在 AI 對話中傳送訊息之前，不會傳送任何內容。翻譯時，亦會傳送同一題目中附近已翻譯的句子。測試 API key 或列出模型時，不會傳送試卷內容。${privacy}`,
  },
  terminology: { en: 'Terminology', zh: '用詞' },
  termsBody: {
    en: (title: string, publisher: string, year: number, notice: string, licence: string) =>
      `Economics terms follow “${title}” (${publisher}, ${year}). ${notice}. ${licence}`,
    zh: (title: string, publisher: string, year: number, notice: string, licence: string) =>
      `經濟科用詞依照 “${title}”（${publisher}，${year}）。${notice}。${licence}`,
  },
  licence: { en: GLOSSARY_ATTRIBUTION.licence, zh: '僅供參考，不屬本 app 的 MIT 授權範圍。' },
  pasteNewKey: { en: 'Paste a new key to replace', zh: '貼上新的 API key 以取代' },
  pasteKey: { en: 'Paste your key', zh: '貼上你的 API key' },

  recommended: { en: 'Recommended', zh: '推薦' },
  availableInHk: { en: 'Available in Hong Kong', zh: '香港可用' },
  keySaved: { en: 'Key saved', zh: '已儲存 API key' },
  noKeyNeeded: { en: 'No key needed', zh: '毋須 API key' },

  refusedTry: {
    en: (provider: string) => `${provider} refused a request from your location. Try DeepSeek or Qwen.`,
    zh: (provider: string) => `${provider} 拒絕了來自你所在地區的要求。請試用 DeepSeek 或 Qwen。`,
  },
  refusedHk: {
    en: (provider: string) => `${provider} refused a request from your location. DeepSeek and Qwen work from Hong Kong.`,
    zh: (provider: string) => `${provider} 拒絕了來自你所在地區的要求。DeepSeek 和 Qwen 在香港可以使用。`,
  },

  noSavedKey: { en: 'No key is saved for this provider.', zh: '這個供應商沒有已儲存的 API key。' },
  chooseModel: { en: 'Choose a model first.', zh: '請先選擇模型。' },
  enterAddress: { en: 'Enter the server address first.', zh: '請先輸入伺服器位址。' },
});

/** A failed test's status, short enough for a key row; the full message sits under it. */
export const SHORT_ERROR_KEYS: Partial<Record<AiErrorKind, TextKey<typeof AI_SECTION_MESSAGES>>> = {
  region: 'errRegion',
  badKey: 'errBadKey',
  keyBlocked: 'errKeyBlocked',
  networkOrKey: 'errNetworkOrKey',
  network: 'errNetwork',
  quota: 'errQuota',
  billing: 'errBilling',
  model: 'errModel',
  timeout: 'errTimeout',
  server: 'errServer',
  notConfigured: 'errNotConfigured',
};

/** Same words as `secretStoreLabel`, in the interface language. */
export function storeLabel(
  m: Messages<typeof AI_SECTION_MESSAGES>,
  store: SecretStore,
  where: 'mac' | 'windows' | 'web',
): string {
  switch (store) {
    case 'keychain':
      return where === 'windows' ? m.storeCredentialManager : m.storeKeychain;
    case 'browser':
      return m.storeBrowser;
    case 'session':
      return m.storeTab;
    case 'memory':
      return where === 'web' ? m.storeTab : m.storeSession;
  }
}
