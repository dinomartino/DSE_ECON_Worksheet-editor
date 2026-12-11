import { defineMessages } from '@/i18n/catalogue';

/**
 * Settings → Storage with Encrypted cloud (k-0857, develop builds only; PLAN § 1, § 3.6, § 4).
 * The Cloud storage password wording is PLAN § 3.6's table word for word (u-67v8): never just
 * "password", and the line under the field on every screen that asks for it.
 */
export const CLOUD_MESSAGES = defineMessages({
  // § 1: the three choices
  whereTitle: { en: 'Where your papers are kept', zh: '試卷儲存位置' },
  choiceDevice: { en: 'This device', zh: '只在這部電腦' },
  choiceDeviceHint: { en: 'Only on this computer. Free, and only you can read it.', zh: '只存於這部電腦，免費，只有你能閱讀。' },
  choiceFolder: { en: 'My own cloud folder', zh: '我自己的雲端資料夾' },
  choiceFolderHint: {
    en: 'A folder in your iCloud Drive, OneDrive, Google Drive or Dropbox. You and that company can read it.',
    zh: '你的 iCloud Drive、OneDrive、Google Drive 或 Dropbox 內的資料夾。你和該公司都能閱讀。',
  },
  choiceCloud: { en: "Encrypted cloud (we can't read it)", zh: '加密雲端（我們無法閱讀）' },
  choiceCloudHint: {
    en: 'Locked on this computer before it is uploaded to DSEcon Mentor. Only you can read it.',
    zh: '上載到 DSEcon Mentor 前已在這部電腦上鎖，只有你能閱讀。',
  },
  devBadge: { en: 'Preview', zh: '預覽' },
  oneAtATime: {
    en: 'One copy at a time: stop the one in use first.',
    zh: '每次只可用一種副本：請先停用正在使用的一種。',
  },
  deviceOnly: {
    en: 'Your papers are kept only on this computer.',
    zh: '你的試卷只儲存在這部電腦。',
  },

  // § 4 step 1: explain
  explainTitle: { en: 'Encrypted cloud', zh: '加密雲端' },
  explainWhat: {
    en: 'Your papers are locked on this computer with a cloud storage password you choose, then a copy is uploaded, so your other computers can have them too.',
    zh: '你的試卷會先在這部電腦用你設定的雲端儲存密碼上鎖，再上載一份副本，讓你的其他電腦也可使用。',
  },
  explainCant: {
    en: 'Nobody, including DSEcon Mentor support, can reset your cloud storage password or recover the cloud copy.',
    zh: '任何人，包括 DSEcon Mentor 客服，都無法重設你的雲端儲存密碼，也無法救回雲端副本。',
  },
  explainAi: {
    en: 'AI tools still send the text you ask them to work on, as they do today.',
    zh: 'AI 工具仍會傳送你要求處理的文字，與現時一樣。',
  },
  explainSchool: {
    en: "On a computer your school manages, the school's IT can read what is on it.",
    zh: '如這部電腦由學校管理，學校的 IT 人員可以閱讀電腦上的內容。',
  },
  explainContinue: { en: 'Sign in with DSEcon Mentor', zh: '以 DSEcon Mentor 登入' },
  cancel: { en: 'Cancel', zh: '取消' },
  continue: { en: 'Continue', zh: '繼續' },
  back: { en: 'Back', zh: '返回' },

  // Sign-in (link code)
  signInTitle: { en: 'Sign in with DSEcon Mentor', zh: '以 DSEcon Mentor 登入' },
  signInBody: {
    en: 'A page opened in your browser. Check it shows this code, then allow Encrypted cloud there.',
    zh: '瀏覽器已開啟一個網頁。請確認網頁顯示這個代碼，然後在該處允許「加密雲端」。',
  },
  signInOpen: { en: 'Open the page again', zh: '再次開啟網頁' },
  signInWaiting: { en: 'Waiting for you to allow it…', zh: '正在等待你允許…' },
  signInDenied: { en: 'The sign-in was not allowed. Nothing changed.', zh: '登入未獲允許，沒有任何改動。' },
  signInExpired: { en: 'The code expired. Try again.', zh: '代碼已過期，請再試。' },
  signInKeychain: {
    en: "This computer's keychain would not keep the sign-in. Try again.",
    zh: '這部電腦的鑰匙圈未能保存登入資料，請再試。',
  },
  signInFailed: { en: "Couldn't reach DSEcon Mentor. Check the connection and try again.", zh: '無法連接 DSEcon Mentor。請檢查網絡後再試。' },
  checking: { en: 'Checking your account…', zh: '正在檢查你的帳戶…' },
  checkOff: { en: 'Encrypted cloud is not available on DSEcon Mentor yet.', zh: 'DSEcon Mentor 暫未提供「加密雲端」。' },
  tryAgain: { en: 'Try again', zh: '再試' },

  // § 3.6 the Cloud storage password
  passwordLabel: { en: 'Cloud storage password', zh: '雲端儲存密碼' },
  passwordAgain: { en: 'Type it again', zh: '再輸入一次' },
  passwordNotMentor: {
    en: "Only for Encrypted cloud in this editor. It is not your DSEcon Mentor or Google password and doesn't sign you in anywhere.",
    zh: '只用於本編輯器的「加密雲端」。這不是你的 DSEcon Mentor 或 Google 密碼，也不會用來登入任何地方。',
  },
  chooseTitle: { en: 'Choose a cloud storage password', zh: '設定雲端儲存密碼' },
  chooseBody: {
    en: 'This password locks your Encrypted cloud copy and is used for nothing else. Pick a new one: not your Google password, not one you use anywhere else. Nobody, including DSEcon Mentor support, can reset it.',
    zh: '這個密碼只用來鎖上你的「加密雲端」副本，不作其他用途。請設定一個新密碼：不要用你的 Google 密碼，也不要用你在其他地方用過的密碼。任何人，包括 DSEcon Mentor 客服，都無法重設這個密碼。',
  },
  tick: {
    en: 'This is a new password, not my Google password or one I use elsewhere',
    zh: '這是新密碼，不是我的 Google 密碼，也不是我在其他地方用過的密碼',
  },
  neverAsk: { en: 'We will never ask for this on a website or by message.', zh: '我們絕不會在網站或訊息中要求你提供這個密碼。' },
  suggest: { en: 'Suggest a passphrase', zh: '建議一組密碼短語' },
  suggestNote: {
    en: 'Five random words. Keep them or change them, and write them somewhere safe.',
    zh: '五個隨機英文字。可保留或修改，並寫在安全的地方。',
  },
  show: { en: 'Show', zh: '顯示' },
  hide: { en: 'Hide', zh: '隱藏' },
  tooShort: {
    en: (n: number) => `At least 15 characters (${n} so far).`,
    zh: (n: number) => `最少 15 個字元（現有 ${n} 個）。`,
  },
  notStrong: { en: 'It must reach Strong.', zh: '強度必須達到「強」。' },
  noMatch: { en: "The two don't match.", zh: '兩次輸入不相同。' },
  fullWidth: {
    en: 'It has full-width letters or spaces. They are allowed, but type it the same way on every computer.',
    zh: '密碼含有全形字母或空格。這是容許的，但每部電腦都要以相同方式輸入。',
  },

  // Meter (PLAN § 3.6): four plain steps and one line
  meterLine: { en: (level: string) => `Strength: ${level}`, zh: (level: string) => `強度：${level}` },
  level0: { en: 'Too weak', zh: '太弱' },
  level1: { en: 'Weak', zh: '弱' },
  level2: { en: 'Good', zh: '良好' },
  level3: { en: 'Strong', zh: '強' },
  guess0: { en: 'Could be guessed quickly', zh: '很快便可能被猜中' },
  guess1: { en: 'Could be guessed in a few days', zh: '數天內可能被猜中' },
  guess2: { en: 'Would take a long time to guess', zh: '需要很長時間才能猜中' },
  guess3: { en: 'Would take a very long time to guess', zh: '需要極長時間才能猜中' },
  // zxcvbn's warnings, in our own words (it has no zh-HK)
  warnStraightRow: { en: 'Keys in a row on the keyboard are easy to guess.', zh: '鍵盤上連成一行的按鍵很容易被猜中。' },
  warnKeyPattern: { en: 'Short keyboard patterns are easy to guess.', zh: '簡短的鍵盤圖案很容易被猜中。' },
  warnSimpleRepeat: { en: 'Repeated characters like "aaa" are easy to guess.', zh: '重複的字元（例如「aaa」）很容易被猜中。' },
  warnExtendedRepeat: { en: 'Repeated patterns like "abcabc" are easy to guess.', zh: '重複的組合（例如「abcabc」）很容易被猜中。' },
  warnSequences: { en: 'Sequences like "abc" or "123" are easy to guess.', zh: '順序排列（例如「abc」或「123」）很容易被猜中。' },
  warnRecentYears: { en: 'Recent years are easy to guess.', zh: '近年的年份很容易被猜中。' },
  warnDates: { en: 'Dates are easy to guess.', zh: '日期很容易被猜中。' },
  warnCommon: { en: 'This is a commonly used password.', zh: '這是常見的密碼。' },
  warnSimilarToCommon: { en: 'This is close to a commonly used password.', zh: '這與常見的密碼很相似。' },
  warnWordByItself: { en: 'A single word is easy to guess. Use several.', zh: '單一個字很容易被猜中，請用幾個字。' },
  warnNames: { en: 'Names are easy to guess.', zh: '姓名很容易被猜中。' },
  warnUserInputs: {
    en: 'Words about you, DSEcon Mentor or this app are easy to guess.',
    zh: '與你、DSEcon Mentor 或本程式有關的字詞很容易被猜中。',
  },
  warnOther: { en: 'Add more words to make it harder to guess.', zh: '加入更多字詞，令它更難被猜中。' },

  // Website confirmation (create)
  confirmTitle: { en: 'Confirm on the DSEcon Mentor website', zh: '在 DSEcon Mentor 網站確認' },
  confirmBody: {
    en: 'To turn on Encrypted cloud, allow it on the page that opened in your browser. Check it shows this code.',
    zh: '如要開啟「加密雲端」，請在瀏覽器開啟的網頁上允許。請確認網頁顯示這個代碼。',
  },
  confirmDenied: { en: 'It was not allowed on the website. Nothing was made.', zh: '網站上未獲允許，沒有建立任何內容。' },
  confirmExpired: { en: 'The confirmation expired. Try again.', zh: '確認已過期，請再試。' },
  making: { en: 'Making your key… (about a second)', zh: '正在建立你的金鑰…（約一秒）' },
  exists: {
    en: 'Your account already has Encrypted cloud. Type its cloud storage password instead.',
    zh: '你的帳戶已有「加密雲端」，請改為輸入它的雲端儲存密碼。',
  },
  failed: { en: 'Something went wrong. Nothing was changed. Try again.', zh: '出現問題，沒有任何改動。請再試。' },

  // § 4 Adding a computer: unlock
  unlockTitle: { en: 'Type your cloud storage password', zh: '輸入雲端儲存密碼' },
  unlockBody: {
    en: 'The one you chose when you turned on Encrypted cloud, not your DSEcon Mentor or Google password.',
    zh: '即你開啟「加密雲端」時設定的密碼，不是你的 DSEcon Mentor 或 Google 密碼。',
  },
  unlocking: { en: 'Unlocking… (about a second)', zh: '正在解鎖…（約一秒）' },
  wrong: {
    en: (n: number) =>
      `That isn't your cloud storage password. ${n} ${n === 1 ? 'try' : 'tries'} left this hour. (Your DSEcon Mentor sign-in is fine.)`,
    zh: (n: number) => `雲端儲存密碼不正確。本小時尚餘 ${n} 次機會。（你的 DSEcon Mentor 登入沒有問題。）`,
  },
  wrongNoCount: {
    en: "That isn't your cloud storage password. (Your DSEcon Mentor sign-in is fine.)",
    zh: '雲端儲存密碼不正確。（你的 DSEcon Mentor 登入沒有問題。）',
  },
  forgotHint: {
    en: 'Forgot it? Use a computer that is already set up.',
    zh: '忘記了？請使用已設定好的電腦。',
  },
  rateLimited: {
    en: 'Too many wrong tries this hour. Try again later. Your papers here are safe.',
    zh: '本小時輸錯太多次，請稍後再試。這部電腦上的試卷安全無恙。',
  },
  locked: {
    en: 'Too many wrong tries today, so DSEcon Mentor has locked new unlocks. Sign in on the DSEcon Mentor website to unlock it again.',
    zh: '今天輸錯太多次，DSEcon Mentor 已暫停解鎖。請在 DSEcon Mentor 網站登入以重新開放。',
  },
  noVault: {
    en: 'Your account has no Encrypted cloud yet. Choose a cloud storage password to make one.',
    zh: '你的帳戶尚未有「加密雲端」。請設定雲端儲存密碼來建立。',
  },

  // On: status
  statusUpToDate: {
    en: (n: number) => `Encrypted cloud · up to date · ${n} ${n === 1 ? 'computer' : 'computers'}`,
    zh: (n: number) => `加密雲端 · 已是最新 · ${n} 部電腦`,
  },
  statusSyncing: { en: 'Encrypted cloud · syncing…', zh: '加密雲端 · 同步中…' },
  statusPaused: { en: 'Encrypted cloud · paused', zh: '加密雲端 · 已暫停' },
  statusStarting: { en: 'Encrypted cloud · starting…', zh: '加密雲端 · 啟動中…' },
  papersInCloud: {
    en: (n: number) => `${n} ${n === 1 ? 'paper' : 'papers'} in the cloud copy`,
    zh: (n: number) => `雲端副本有 ${n} 份試卷`,
  },
  syncNow: { en: 'Sync now', zh: '立即同步' },
  signInAgain: { en: 'Sign in again', zh: '重新登入' },
  turnOff: { en: 'Turn off on this computer', zh: '在這部電腦關閉' },
  turnOffTitle: { en: 'Turn off Encrypted cloud on this computer?', zh: '在這部電腦關閉「加密雲端」？' },
  turnOffBody: {
    en: 'This computer stops syncing and forgets its key. Your papers here and the cloud copy are both kept. To turn it on again here, you will need your cloud storage password.',
    zh: '這部電腦會停止同步並忘記金鑰。這部電腦上的試卷和雲端副本都會保留。日後要在這部電腦重新開啟，便需要你的雲端儲存密碼。',
  },
  turnOffConfirm: { en: 'Turn off', zh: '關閉' },
  turnOffFailed: { en: "Couldn't turn it off. Try again.", zh: '未能關閉，請再試。' },
  folderFirst: {
    en: 'Stop syncing with your cloud folder first (My own cloud folder).',
    zh: '請先停止與雲端資料夾同步（我自己的雲端資料夾）。',
  },
  cloudFirst: {
    en: 'Turn off Encrypted cloud on this computer first.',
    zh: '請先在這部電腦關閉「加密雲端」。',
  },
});
