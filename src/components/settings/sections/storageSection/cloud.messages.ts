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
  choiceDeviceHint: { en: 'Only on this computer. Free, and only you can read it.', zh: '只存於這部電腦，免費，只有你能查閱。' },
  choiceFolder: { en: 'My own cloud folder', zh: '我自己的雲端資料夾' },
  choiceFolderHint: {
    en: 'A folder in your iCloud Drive, OneDrive, Google Drive or Dropbox. You and that company can read it.',
    zh: '你的 iCloud Drive、OneDrive、Google Drive 或 Dropbox 內的資料夾。你和該公司都能查閱。',
  },
  choiceCloud: { en: "Encrypted cloud (we can't read it)", zh: '加密雲端（我們無法查閱）' },
  choiceCloudHint: {
    en: 'Locked on this computer before it is uploaded to DSEcon Mentor. Only you can read it.',
    zh: '上載到 DSEcon Mentor 前已在這部電腦加密，只有你能查閱。',
  },
  devBadge: { en: 'Preview', zh: '預覽' },
  deviceOnly: {
    en: 'Your papers are kept only on this computer.',
    zh: '你的試卷只儲存在這部電腦。',
  },

  // § 4 step 1: explain
  explainTitle: { en: 'Encrypted cloud', zh: '加密雲端' },
  explainWhat: {
    en: 'Your papers are locked on this computer with a cloud storage password you choose, then a copy is uploaded, so your other computers can have them too.',
    zh: '你的試卷會先在這部電腦用你設定的雲端儲存密碼加密，再上載一份副本，讓你的其他電腦也可使用。',
  },
  explainCant: {
    en: 'Nobody, including DSEcon Mentor support, can reset your cloud storage password or recover the cloud copy.',
    zh: '任何人，包括 DSEcon Mentor 客服，都無法重設你的雲端儲存密碼，也無法救回雲端副本。',
  },
  explainCode: {
    en: 'Setup ends with a backup code you print or save. You cannot finish without it.',
    zh: '設定的最後一步，是列印或儲存一組備用復原碼。未有復原碼，便無法完成設定。',
  },
  explainAi: {
    en: 'AI tools still send the text you ask them to work on, as they do today.',
    zh: 'AI 工具仍會傳送你要求處理的文字，與現時一樣。',
  },
  explainSchool: {
    en: "On a computer your school manages, the school's IT can read what is on it.",
    zh: '如這部電腦由學校管理，學校的 IT 人員可以查閱電腦上的內容。',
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
    zh: '這個密碼只用來加密你的「加密雲端」副本，不作其他用途。請設定一個新密碼：不要用你的 Google 密碼，也不要用你在其他地方用過的密碼。任何人，包括 DSEcon Mentor 客服，都無法重設這個密碼。',
  },
  tick: {
    en: 'This is a new password, not my Google password or one I use elsewhere',
    zh: '這是新密碼，不是我的 Google 密碼，也不是我在其他地方用過的密碼',
  },
  obligationWarning: {
    en: 'Read this before you continue: this Encrypted cloud is zero-knowledge. If you lose the password and the backup code and have no computer still set up, nobody can decrypt your cloud copy, including DSEcon Mentor. It cannot be recovered.',
    zh: '請先閱讀：這個「加密雲端」不會讓任何人代為解密。如果你遺失了密碼和備用復原碼，又沒有任何已設定的電腦，任何人（包括 DSEcon Mentor）都無法解密你的雲端副本，亦無法救回。',
  },
  obligationTick: {
    en: "I understand that I'm responsible for keeping my cloud storage password and backup code safe. If I lose both and have no set-up computer, nobody, including DSEcon Mentor, can open my cloud copy, and it can't be recovered.",
    zh: '我明白我有責任妥善保管雲端儲存密碼及備用復原碼。如兩者都遺失，又沒有已設定的電腦，任何人（包括 DSEcon Mentor）都無法開啟我的雲端副本，亦無法救回。',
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
    en: (n: number) => `At least 10 characters (${n} so far).`,
    zh: (n: number) => `最少 10 個字元（現有 ${n} 個）。`,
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
  unlocking: { en: 'Unlocking… (about a second)', zh: '正在解密…（約一秒）' },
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
    zh: '今天輸錯太多次，DSEcon Mentor 已暫停解密。請在 DSEcon Mentor 網站登入以重新開放。',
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
    en: 'This computer stops syncing, forgets its key and ends its cloud sign-in at DSEcon Mentor. Your papers here and the cloud copy are both kept. To turn it on again here, you will need your cloud storage password.',
    zh: '這部電腦會停止同步、忘記金鑰，並結束在 DSEcon Mentor 的雲端登入。這部電腦上的試卷和雲端副本都會保留。日後要在這部電腦重新開啟，便需要你的雲端儲存密碼。',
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

  // Phase 5 (k-0858): computers
  computersTitle: { en: 'Computers', zh: '電腦' },
  computersLoading: { en: 'Loading the computers…', zh: '正在載入電腦列表…' },
  computersFailed: { en: "Couldn't load the list of computers.", zh: '未能載入電腦列表。' },
  computerUnnamed: { en: "A computer whose name can't be read", zh: '一部無法讀取名稱的電腦' },
  thisComputer: { en: 'This computer', zh: '這部電腦' },
  lastSeen: { en: (date: string) => `Last seen ${date}`, zh: (date: string) => `最後上線：${date}` },
  computerRemoved: { en: 'Removed', zh: '已移除' },
  computerMoved: { en: 'Moved to the new key', zh: '已轉用新金鑰' },
  computerNotMoved: { en: "Hasn't moved to the new key yet", zh: '尚未轉用新金鑰' },
  removeComputer: { en: 'Remove this computer', zh: '移除這部電腦' },
  removeComputerTitle: { en: 'Remove this computer from Encrypted cloud?', zh: '從「加密雲端」移除這部電腦？' },
  removeComputerBody: {
    en: 'It is signed out of your Encrypted cloud and stops syncing. It still holds the papers it already had and the old key, so a full key change is offered next.',
    zh: '它會登出你的「加密雲端」並停止同步。它仍保存著原有的試卷和舊金鑰，所以接著會建議你進行完整的金鑰更換。',
  },
  removeComputerConfirm: { en: 'Remove', zh: '移除' },
  removeComputerFailed: { en: "Couldn't remove it. Try again.", zh: '未能移除，請再試。' },
  removedLine: {
    en: 'That computer was removed. It still has the old key, so we suggest changing the key now.',
    zh: '該電腦已移除。它仍有舊金鑰，所以建議你現在更換金鑰。',
  },
  changeKeyNow: { en: 'Change the key now', zh: '立即更換金鑰' },

  // Password buttons (§ 3.6, word for word) and their screens
  changePassword: { en: 'Change cloud storage password', zh: '更改雲端儲存密碼' },
  forgotPassword: { en: 'Forgot your cloud storage password?', zh: '忘記雲端儲存密碼？' },
  leakedPassword: { en: 'My cloud storage password may have leaked', zh: '我的雲端儲存密碼可能已外洩' },
  changeCurrentTitle: { en: 'Type your current cloud storage password', zh: '輸入目前的雲端儲存密碼' },
  /** The line went as the password was changed, and Mentor couldn't be asked. */
  passwordUnknown: {
    en: "The connection dropped, so we can't tell if your password was changed. Keep both for now: next time you are asked, try the new one first, then the old one.",
    zh: '連線中斷，未能確定密碼是否已更改。請暫時記住兩個密碼：下次需要輸入時，先試新密碼，再試舊密碼。',
  },
  keyChangeUnknown: {
    en: "The connection dropped at the last step, so we can't tell if the key was changed. If this computer asks for a password, type the new one. Then print a new backup code, because your old one may no longer work.",
    zh: '連線在最後一步中斷，未能確定金鑰是否已更換。如這部電腦要求輸入密碼，請輸入新密碼，然後列印新的備用復原碼，因為舊的可能已經失效。',
  },
  passwordChanged: {
    en: 'Your cloud storage password was changed. Your other computers keep working without asking.',
    zh: '雲端儲存密碼已更改。你的其他電腦無需重新輸入，可繼續使用。',
  },
  samePassword: {
    en: 'That is your current cloud storage password. Choose a new one.',
    zh: '這是你目前的雲端儲存密碼，請設定一個新的。',
  },
  wrongCurrent: { en: "That isn't your current cloud storage password.", zh: '這不是你目前的雲端儲存密碼。' },
  forgotBody: {
    en: "Your cloud storage password can't be reset by anyone, including DSEcon Mentor support, because we never have it. This computer still holds the key, so you can choose a new one here. On a computer that isn't set up, a forgotten cloud storage password can only be replaced with your backup code, if you printed one.",
    zh: '雲端儲存密碼任何人都無法重設，包括 DSEcon Mentor 客服，因為我們從來沒有這個密碼。這部電腦仍保存著金鑰，所以你可以在這裡設定新密碼。在未設定的電腦上，忘記雲端儲存密碼便只能用你列印的備用復原碼（如有）來重設。',
  },
  forgotConfirmTitle: { en: 'Confirm on the DSEcon Mentor website', zh: '在 DSEcon Mentor 網站確認' },
  forgotConfirmBody: {
    en: 'To set a new cloud storage password without the old one, allow it on the page that opened in your browser. Check it shows this code.',
    zh: '如要在沒有舊密碼的情況下設定新的雲端儲存密碼，請在瀏覽器開啟的網頁上允許。請確認網頁顯示這個代碼。',
  },
  forgotDone: {
    en: 'Your new cloud storage password is set. Use it on any computer you add.',
    zh: '新的雲端儲存密碼已設定。日後新增電腦時，請使用這個密碼。',
  },
  forgotByCodeBody: {
    en: 'Your backup code worked. A backup code always leads to a new cloud storage password, so choose one now.',
    zh: '備用復原碼正確。使用備用復原碼後必須設定新的雲端儲存密碼，請現在設定。',
  },
  notConfirmed: { en: "It wasn't confirmed on the website. Nothing changed.", zh: '網站上未獲確認，沒有任何改動。' },
  working: { en: 'Working…', zh: '處理中…' },

  // Full key change
  keyChangeTitle: { en: 'Change the key', zh: '更換金鑰' },
  keyChangeLeaked: {
    en: "An old copy of your password's record may survive in backups, so a new password alone is not enough. A full key change locks everything again with a new key.",
    zh: '舊的密碼記錄可能仍保留在備份中，所以只更改密碼並不足夠。完整更換金鑰會用新金鑰重新加密所有內容。',
  },
  keyChangeCodeSeen: {
    en: 'Anyone who has seen your backup code could unlock the cloud copy. A full key change makes that code useless.',
    zh: '任何看過你備用復原碼的人都可能解密雲端副本。完整更換金鑰後，那組復原碼便會失效。',
  },
  keyChangeRemoved: {
    en: 'A computer you removed knew the old keys. A full key change makes them useless.',
    zh: '你移除的電腦知道舊金鑰。完整更換金鑰後，舊金鑰便會失效。',
  },
  keyChangeAll: {
    en: 'Every paper in the cloud is locked again with a new key and uploaded again.',
    zh: '雲端上的每份試卷都會用新金鑰重新加密並重新上載。',
  },
  keyChangePassword: {
    en: 'You choose a new cloud storage password. The old one stops working.',
    zh: '你需要設定新的雲端儲存密碼，舊密碼將不能再使用。',
  },
  keyChangeCode: {
    en: 'Your backup code is replaced by a new one, which you print.',
    zh: '你的備用復原碼會換成新的一組，並需要列印。',
  },
  keyChangeOthers: {
    en: 'Your other computers ask for the new cloud storage password once.',
    zh: '你的其他電腦會要求輸入一次新的雲端儲存密碼。',
  },
  keyChangeTime: {
    en: 'It can take a few minutes. Keep the app open.',
    zh: '可能需要數分鐘，請保持程式開啟。',
  },
  keyChangeStart: { en: 'Choose a new password', zh: '設定新密碼' },
  relocking: {
    en: (done: number, total: number) => `Re-locking papers: ${done} of ${total}`,
    zh: (done: number, total: number) => `正在重新加密試卷：${done} / ${total}`,
  },
  relockingStart: { en: 'Starting the key change…', zh: '正在開始更換金鑰…' },
  keyChangeDone: {
    en: 'Done. Your papers in the cloud are locked with a new key.',
    zh: '完成。雲端上的試卷已用新金鑰加密。',
  },
  keyChangeDoneCode: {
    en: 'Print your new backup code. The old one no longer works.',
    zh: '請列印新的備用復原碼，舊的復原碼已不能使用。',
  },
  keyChangeBusy: {
    en: 'Other computers kept saving; nothing changed. Try again in a few minutes.',
    zh: '其他電腦一直在儲存，沒有任何改動。請數分鐘後再試。',
  },
  keyChangeUnreadable: {
    en: "One paper in the cloud couldn't be read, so nothing was changed. Try again later.",
    zh: '雲端上有一份試卷無法讀取，所以沒有任何改動。請稍後再試。',
  },

  // Backup code
  backupTitle: { en: 'Backup code', zh: '備用復原碼' },
  backupSuggested: { en: 'Backup code (suggested, can be skipped)', zh: '備用復原碼（建議設定，可略過）' },
  backupOffer: {
    en: 'If you ever forget your cloud storage password and have no computer still set up, this code is the only other way in.',
    zh: '如果你忘記了雲端儲存密碼，而且沒有任何電腦仍然設定好，這組復原碼便是唯一的另一個途徑。',
  },
  backupNudge: {
    en: 'This Encrypted cloud has no backup code. If you forget the password and no computer is still set up, nobody can decrypt the cloud copy, including us. Make a backup code now.',
    zh: '這個「加密雲端」還沒有備用復原碼。如果你忘記密碼，而且沒有任何電腦仍然設定好，任何人都無法解密雲端副本，包括我們。請現在製作一組備用復原碼。',
  },
  backupNudgeMake: { en: 'Make a backup code', zh: '製作備用復原碼' },
  backupNudgeDismiss: { en: 'Not now', zh: '暫時不要' },
  backupPrint: { en: 'Print a backup code', zh: '列印備用復原碼' },
  backupHave: { en: 'A backup code is kept for this Encrypted cloud.', zh: '這個「加密雲端」已有備用復原碼。' },
  backupNew: { en: 'Replace with a new code', zh: '以新復原碼取代' },
  backupNewNote: {
    en: 'Use this if your backup code may have been seen. Your old code keeps working until you have typed two groups of the new one back; only then does the old code stop working.',
    zh: '如果你的備用復原碼可能已被看到，請使用這項。在你輸入新復原碼的其中兩組核對之前，舊的復原碼仍然有效；核對完成後，舊的復原碼才會失效。',
  },
  backupSeen: { en: 'My backup code may have been seen', zh: '我的備用復原碼可能已被看到' },
  /** The line went as the new code was saved, and Mentor couldn't be asked. */
  backupUnknown: {
    en: "The connection dropped, so we can't tell if this new code was saved. Try again. Until it works, keep this sheet and your old one.",
    zh: '連線中斷，未能確定新的備用復原碼是否已儲存。請再試；成功之前，請同時保留這張紙和舊的那張。',
  },
  backupFailed: { en: "Couldn't do that. Nothing was changed. Try again.", zh: '未能完成，沒有任何改動。請再試。' },
  sheetTitle: { en: 'Your backup code', zh: '你的備用復原碼' },
  sheetWhat: {
    en: 'If you ever forget your cloud storage password and have no computer still set up, this code is the only other way in.',
    zh: '如果你忘記了雲端儲存密碼，而且沒有任何電腦仍然設定好，這組復原碼便是唯一的另一個途徑。',
  },
  sheetRequiredWhy: {
    en: 'This step is required. Without the password, this code or a computer that is already set up, nobody can decrypt your cloud copy, including us. Print the code or save it in a password manager, then type two groups back to finish.',
    zh: '這一步必須完成。如果沒有密碼、這組復原碼，也沒有已設定好的電腦，任何人都無法解密你的雲端副本，包括我們。請列印復原碼，或存入密碼管理工具，然後輸入其中兩組以完成設定。',
  },
  sheetKeep: {
    en: 'Print it and keep the paper somewhere safe. Anyone who has it and your DSEcon Mentor sign-in can open your Encrypted cloud.',
    zh: '請列印出來，把紙張放在安全的地方。任何人只要有這組復原碼和你的 DSEcon Mentor 登入，便能開啟你的「加密雲端」。',
  },
  sheetWarning: {
    en: 'A file on this computer or in a synced folder can be stolen with it. A printed sheet is safer.',
    zh: '存放在這部電腦或同步資料夾內的檔案，可能會連同電腦或資料夾一併被盜。列印的紙張更安全。',
  },
  sheetPrint: { en: 'Print', zh: '列印' },
  sheetPdf: { en: 'Save as PDF', zh: '儲存為 PDF' },
  sheetPdfHint: { en: 'In the print window, choose Save as PDF.', zh: '在列印視窗中選擇「儲存為 PDF」。' },
  /** The desktop's suggested file name, without `.pdf` (k-0917): Save as PDF writes the file itself there. */
  sheetPdfFile: { en: 'Encrypted cloud backup code', zh: '加密雲端備用復原碼' },
  sheetPdfSaved: {
    en: (name: string) => `Saved ${name}. Check that the code is in it.`,
    zh: (name: string) => `已儲存「${name}」。請打開檔案，確認復原碼在內。`,
  },
  sheetCopy: { en: 'Copy', zh: '複製' },
  sheetCopied: { en: 'Copied.', zh: '已複製。' },
  sheetCopyFailed: { en: "Couldn't copy it.", zh: '未能複製。' },
  sheetPrintFailed: { en: "Couldn't open the print window.", zh: '未能開啟列印視窗。' },
  sheetGroup: { en: (n: number) => `group ${n}`, zh: (n: number) => `第 ${n} 組` },
  sheetTypeBack: {
    en: 'Check you have it right: type these two groups from the sheet.',
    zh: '請確認你已正確抄寫：從紙張輸入這兩組。',
  },
  sheetGroupLabel: { en: (n: number) => `Group ${n}`, zh: (n: number) => `第 ${n} 組` },
  sheetSave: { en: 'Check and save', zh: '核對並儲存' },
  sheetCheck: { en: 'Check', zh: '核對' },
  sheetMismatch: {
    en: (a: number, b: number) => `That doesn't match. Look at group ${a} and group ${b} on the sheet again.`,
    zh: (a: number, b: number) => `不相符。請再看看紙張上的第 ${a} 組和第 ${b} 組。`,
  },
  sheetSaved: {
    en: 'Your backup code is saved. An older one, if there was one, no longer works.',
    zh: '備用復原碼已儲存。舊的復原碼（如有）已不能使用。',
  },
  sheetChecked: { en: 'That matches. Keep the sheet safe.', zh: '相符。請妥善保管這張紙。' },
  sheetSkip: { en: 'Skip for now', zh: '暫時略過' },
  sheetClose: { en: 'Done', zh: '完成' },
  sheetPageTitle: { en: 'Encrypted cloud · backup code', zh: '加密雲端 · 備用復原碼' },

  // Start over
  startOver: { en: 'Start over', zh: '重新開始' },
  startOverTitle: { en: 'Start over with a new Encrypted cloud?', zh: '以新的「加密雲端」重新開始？' },
  startOverBody: {
    en: "This deletes the cloud copy for every computer. DSEcon Mentor keeps it for 30 days, and it can only be brought back by email. The papers on this computer stay, and your other computers will stop syncing.",
    zh: '這會為所有電腦刪除雲端副本。DSEcon Mentor 會保留 30 天，只可透過電郵要求還原。這部電腦上的試卷會保留，你的其他電腦會停止同步。',
  },
  startOverUnlockBody: {
    en: 'Only if nobody remembers the cloud storage password and there is no backup code. This deletes the cloud copy for every computer, and it can only be brought back by email within 30 days. The papers on your computers stay.',
    zh: '只適用於沒有人記得雲端儲存密碼、也沒有備用復原碼的情況。這會為所有電腦刪除雲端副本，30 天內只可透過電郵要求還原。你電腦上的試卷會保留。',
  },
  startOverConfirm: { en: 'Delete the cloud copy', zh: '刪除雲端副本' },
  startOverConfirmTitle: { en: 'Confirm on the DSEcon Mentor website', zh: '在 DSEcon Mentor 網站確認' },
  startOverConfirmBody: {
    en: 'To delete the cloud copy, allow it on the page that opened in your browser. Check it shows this code.',
    zh: '如要刪除雲端副本，請在瀏覽器開啟的網頁上允許。請確認網頁顯示這個代碼。',
  },
  startOverDone: {
    en: 'The cloud copy was deleted. You can set up Encrypted cloud again.',
    zh: '雲端副本已刪除。你可以重新設定「加密雲端」。',
  },
  dangerTitle: { en: 'Danger area', zh: '危險區域' },

  // Records check and the 30-day reminder
  recordsPassword: {
    en: 'Your cloud storage password may not work on a new computer any more.',
    zh: '你的雲端儲存密碼在新電腦上可能已不能使用。',
  },
  recordsCode: { en: 'Your backup code may not work any more.', zh: '你的備用復原碼可能已不能使用。' },
  chooseNew: { en: 'Choose a new one', zh: '設定新的' },
  rememberTitle: { en: 'Check you still remember your cloud storage password', zh: '確認你仍記得雲端儲存密碼' },
  rememberBody: {
    en: 'Type it here. It is checked on this computer and nothing is sent anywhere.',
    zh: '請在這裡輸入。只會在這部電腦上核對，不會傳送到任何地方。',
  },
  rememberCheck: { en: 'Check', zh: '核對' },
  rememberLater: { en: 'Not now', zh: '稍後' },
  rememberNever: { en: "Don't ask again", zh: '不再詢問' },
  rememberOk: { en: "Thanks, that's right.", zh: '正確，謝謝。' },
  rememberWrong: { en: "That doesn't match.", zh: '不相符。' },
  rememberWrongHelp: { en: 'Choose a new one while this computer still can.', zh: '趁這部電腦仍可以，請設定一個新的。' },

  // Another computer changed the key
  relockTitle: { en: 'Sync stopped', zh: '同步已停止' },
  relockBody: {
    en: 'Your cloud storage password was changed on another computer. Type the new one to keep syncing.',
    zh: '你的雲端儲存密碼已在另一部電腦上更改。請輸入新密碼以繼續同步。',
  },
  relockRemoved: {
    en: 'This computer was removed from Encrypted cloud on another computer.',
    zh: '這部電腦已在另一部電腦上被移出「加密雲端」。',
  },

  // Backup code instead of the password
  useCode: { en: 'Use your backup code instead', zh: '改用備用復原碼' },
  usePassword: { en: 'Use the cloud storage password instead', zh: '改用雲端儲存密碼' },
  codeLabel: { en: 'Backup code', zh: '備用復原碼' },
  codeHint: {
    en: 'The 28 characters on your printed sheet. Dashes are optional.',
    zh: '列印紙張上的 28 個字元，連字號可有可無。',
  },
  codeMistyped: {
    en: 'That backup code has a typo. Check it against the sheet. Nothing was sent.',
    zh: '備用復原碼有輸入錯誤，請對照紙張檢查。沒有傳送任何內容。',
  },
  codeWrong: {
    en: (n: number) => `That isn't your backup code. ${n} ${n === 1 ? 'try' : 'tries'} left this hour.`,
    zh: (n: number) => `備用復原碼不正確。本小時尚餘 ${n} 次機會。`,
  },
  codeWrongNoCount: { en: "That isn't your backup code.", zh: '備用復原碼不正確。' },
  noCode: { en: 'This account has no backup code.', zh: '這個帳戶沒有備用復原碼。' },
  codeNeedsNewPassword: {
    en: 'A backup code always leads to a new cloud storage password.',
    zh: '使用備用復原碼後必須設定新的雲端儲存密碼。',
  },
  keyChangeConfirmBody: {
    en: 'To change the key, allow it on the page that opened in your browser. Check it shows this code.',
    zh: '如要更換金鑰，請在瀏覽器開啟的網頁上允許。請確認網頁顯示這個代碼。',
  },
  keyChangeSame: {
    en: 'That is your current cloud storage password. A key change needs a new one.',
    zh: '這是你目前的雲端儲存密碼。更換金鑰必須使用新密碼。',
  },
  // k-0858, u-ks0v: DSEcon Mentor lost the key that seals the records (Mentor docs/VAULT.md § 13).
  resealTitle: { en: "DSEcon Mentor can't open your Encrypted cloud's keys", zh: 'DSEcon Mentor 無法開啟你的「加密雲端」金鑰' },
  resealBody: {
    en: "DSEcon Mentor can no longer open the records it keeps for your Encrypted cloud, so new computers can't join and this computer can't save to the cloud. Your papers are safe. This computer still holds the key and can give them back: type your cloud storage password, then allow it on the website.",
    zh: 'DSEcon Mentor 再無法開啟它為你的「加密雲端」保存的記錄，所以新電腦無法加入，這部電腦也無法把內容儲存到雲端。你的試卷安全無恙。這部電腦仍保存著金鑰，可以把記錄交回：請輸入雲端儲存密碼，然後在網站上允許。',
  },
  resealButton: { en: 'Restore the keys', zh: '還原金鑰' },
  resealConfirmBody: {
    en: 'To restore the keys, allow it on the page that opened in your browser. Check it shows this code.',
    zh: '如要還原金鑰，請在瀏覽器開啟的網頁上允許。請確認網頁顯示這個代碼。',
  },
  resealWorking: { en: 'Restoring the keys…', zh: '正在還原金鑰…' },
  resealDone: {
    en: 'Restored. Encrypted cloud works again. Your backup code stopped working: print a new one.',
    zh: '已還原，「加密雲端」回復正常。你的備用復原碼已失效，請列印新的備用復原碼。',
  },
  resealDoneNoCode: { en: 'Restored. Encrypted cloud works again.', zh: '已還原，「加密雲端」回復正常。' },
  resealNoRecord: {
    en: "This computer doesn't keep the record needed to restore the keys. Use another computer that is set up, or Start over.",
    zh: '這部電腦沒有保存還原金鑰所需的記錄。請使用另一部已設定的電腦，或重新開始。',
  },
  resealNotNeeded: { en: 'DSEcon Mentor can open the keys again. Nothing needed restoring.', zh: 'DSEcon Mentor 已能再次開啟金鑰，毋須還原。' },

  // k-1132: Re-publish from this computer (esv1 § 8.7).
  republishTitle: { en: 'The cloud copy went back to an earlier version', zh: '雲端副本回到了較早的版本' },
  republishBody: {
    en: "DSEcon Mentor's list of your papers no longer matches what this computer last saw. This can happen after DSEcon Mentor restores a backup. Your papers here are safe, but they won't sync until you re-publish.",
    zh: 'DSEcon Mentor 的試卷清單與這部電腦上次看到的不符。DSEcon Mentor 還原備份後，可能會出現這種情況。這部電腦上的試卷安全無恙，但重新發佈後才能繼續同步。',
  },
  republishKeeps: {
    en: 'Papers from this computer and from the cloud are both kept. If a paper differs, you get both versions. A paper you deleted recently may come back.',
    zh: '這部電腦和雲端的試卷都會保留。如同一份試卷有不同內容，兩個版本都會保留。你最近刪除的試卷可能會再次出現。',
  },
  republishOthers: { en: 'Your other computers may show this too. Re-publish once on each.', zh: '你的其他電腦也可能出現這個提示，請在每部電腦重新發佈一次。' },
  republishButton: { en: 'Re-publish from this computer', zh: '從這部電腦重新發佈' },
  republishWorking: { en: 'Re-publishing…', zh: '正在重新發佈…' },
  republishConfirmBody: {
    en: 'To re-publish, allow it on the page that opened in your browser. Check it shows this code.',
    zh: '如要重新發佈，請在瀏覽器開啟的網頁上允許。請確認網頁顯示這個代碼。',
  },
  republishDone: {
    en: 'Re-published. Your papers are syncing again. If you recently changed your cloud storage password or removed a computer, check both below.',
    zh: '已重新發佈，試卷正在繼續同步。如你最近更改過雲端儲存密碼或移除過電腦，請在下方檢查。',
  },
  republishNotNeeded: { en: 'The cloud copy matches again. Nothing needed re-publishing.', zh: '雲端副本已再次相符，毋須重新發佈。' },
  republishBusy: { en: 'Another computer is saving to the cloud. Try again in a minute.', zh: '另一部電腦正在儲存到雲端，請稍後再試。' },
  republishFailed: { en: "That didn't finish. Your papers here are safe. Check your connection and try again.", zh: '未能完成。這部電腦上的試卷安全無恙。請檢查網絡連線，然後再試。' },

  // k-0864: adding a computer by approval (DESIGN § 6; esv1 § 11.4). N = the new computer, A = the one that approves.
  startAgain: { en: 'Start again', zh: '重新開始' },
  closeCard: { en: 'Close', zh: '關閉' },
  joinChoiceTitle: { en: 'Your Encrypted cloud is already set up', zh: '你的加密雲端已經設定好' },
  joinChoiceBody: { en: 'Choose how this computer gets the key:', zh: '請選擇這部電腦取得金鑰的方法：' },
  joinOptionApprove: { en: "Use a computer that's already set up", zh: '用已設定好的電腦批准' },
  joinOptionApproveBody: {
    en: 'Approve this computer from another computer where Encrypted cloud is on. No password needed.',
    zh: '在另一部已開啟加密雲端的電腦上批准這部電腦，不用輸入密碼。',
  },
  joinOptionPassword: { en: 'Type my cloud storage password', zh: '輸入雲端儲存密碼' },
  joinOptionCode: { en: 'Use my backup code', zh: '使用備用復原碼' },
  joinWaitingBody: {
    en: 'On your other computer, open **Settings → Storage → Add a computer**. This request lasts 10 minutes.',
    zh: '請在另一部電腦打開「**設定 → 儲存位置 → 加入電腦**」。這個請求在 10 分鐘內有效。',
  },
  joinWaitingStatus: { en: 'Waiting for your other computer…', zh: '正在等待另一部電腦…' },
  joinCodeTitle: { en: 'Type this code on your other computer', zh: '在另一部電腦輸入這個號碼' },
  joinCodeThen: { en: 'Then type the code your other computer shows you:', zh: '然後輸入另一部電腦顯示的號碼：' },
  joinButton: { en: 'Join', zh: '加入' },
  pairSmallPrint: {
    en: 'Only type these codes on your own computers, in front of you. DSEcon Mentor never asks for them.',
    zh: '只在你面前、屬於你的電腦輸入這些號碼。DSEcon Mentor 永遠不會向你索取。',
  },
  pairNeedsSix: { en: 'The code needs six digits.', zh: '號碼需要六位數字。' },
  joinReceiving: { en: 'Receiving the key…', zh: '正在接收金鑰…' },
  joinDone: {
    en: 'This computer is set up. It can now open your papers in Encrypted cloud.',
    zh: '這部電腦已設定好。現在可以開啟加密雲端內的試卷。',
  },
  joinWrongCode: {
    en: "That code doesn't match, so nothing was received. Start again on both computers.",
    zh: '號碼不相符，所以沒有接收任何資料。請在兩部電腦上重新開始。',
  },
  joinReplaced: {
    en: "A newer request replaced this one. If you didn't start it, someone else may be signed in to your DSEcon Mentor account: sign out of devices you don't use on dseconmentor.com.",
    zh: '較新的請求已取代這個請求。如果不是你發出的，可能有其他人登入了你的 DSEcon Mentor 帳戶：請在 dseconmentor.com 登出你不再使用的裝置。',
  },
  joinStopped: {
    en: 'Your other computer stopped this request. Start again, or type your cloud storage password instead.',
    zh: '另一部電腦已停止這個請求。請重新開始，或改為輸入雲端儲存密碼。',
  },
  pairExpired: { en: 'The request ran out of time (10 minutes).', zh: '請求已逾時（10 分鐘）。' },
  joinRateLimited: {
    en: 'Too many requests this hour. Try again later, or type your cloud storage password.',
    zh: '本小時的請求太多。請稍後再試，或輸入雲端儲存密碼。',
  },
  joinFailed: {
    en: 'Something went wrong receiving the key, so nothing was kept. Start again on both computers.',
    zh: '接收金鑰時出錯，所以沒有保留任何資料。請在兩部電腦上重新開始。',
  },
  addComputer: { en: 'Add a computer', zh: '加入電腦' },
  addWaitingBody: {
    en: "On the new computer, sign in to DSEcon Mentor and choose **Use a computer that's already set up**. Its request appears here.",
    zh: '在新電腦登入 DSEcon Mentor，然後選擇「**用已設定好的電腦批准**」。它的請求會在這裡出現。',
  },
  addWaitingStatus: { en: 'Waiting for a request…', zh: '正在等待請求…' },
  addRequestTitle: { en: 'A computer asks to join', zh: '有電腦要求加入' },
  addRequestUnnamed: { en: 'A computer', zh: '一部電腦' },
  addRequestLine: {
    en: (label: string, minutes: number | null) =>
      minutes === null ? `${label}.` : minutes < 1 ? `${label}, signed in just now.` : `${label}, signed in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago.`,
    zh: (label: string, minutes: number | null) => (minutes === null ? `${label}。` : minutes < 1 ? `${label}，剛剛登入。` : `${label}，${minutes} 分鐘前登入。`),
  },
  addCodeLabel: { en: 'Type the code shown on the new computer:', zh: '輸入新電腦上顯示的號碼：' },
  addApprove: { en: 'Approve', zh: '批准' },
  addNotMine: { en: 'Not mine', zh: '不是我的電腦' },
  addWarning: {
    en: 'Only approve a computer that is in front of you. It will be able to read every paper in your Encrypted cloud. DSEcon Mentor never asks for this code.',
    zh: '只批准你面前的電腦。獲批准的電腦可以查閱你加密雲端內的所有試卷。DSEcon Mentor 永遠不會向你索取這個號碼。',
  },
  addApprovedTitle: { en: 'Approved.', zh: '已批准。' },
  addApprovedBody: { en: 'Now type this code on the new computer:', zh: '現在在新電腦輸入這個號碼：' },
  addFinishing: { en: 'Waiting for the new computer to finish…', zh: '正在等待新電腦完成…' },
  addNeedsSync: {
    en: "This computer can't sync with Encrypted cloud right now, so it can't approve another computer.",
    zh: '這部電腦目前未能與加密雲端同步，所以不能批准其他電腦。',
  },
  addBehind: { en: 'Type the new cloud storage password on this computer first.', zh: '請先在這部電腦輸入新的雲端儲存密碼。' },
  addWrongCode: {
    en: "That isn't the code on the new computer, so nothing was sent. If you typed it correctly, someone may be interfering: type your cloud storage password on the new computer instead.",
    zh: '這不是新電腦上顯示的號碼，所以沒有傳送任何資料。如果你輸入無誤，可能有人干擾：請改為在新電腦輸入雲端儲存密碼。',
  },
  addDone: { en: "The new computer has joined. It's now in your computers list.", zh: '新電腦已加入，並已列在你的電腦列表。' },
  addTaken: { en: 'Another of your computers already answered this request.', zh: '你的另一部電腦已回應這個請求。' },
  addNotMineDone: {
    en: "Request stopped. If you didn't start it, someone else may be signed in to your DSEcon Mentor account: sign out of devices you don't use on dseconmentor.com.",
    zh: '請求已停止。如果不是你發出的，可能有其他人登入了你的 DSEcon Mentor 帳戶：請在 dseconmentor.com 登出你不再使用的裝置。',
  },
  addBadReveal: {
    en: "This request couldn't be checked, so it was stopped. Start again on the new computer.",
    zh: '無法核對這個請求，已停止。請在新電腦重新開始。',
  },
  addWrongVault: {
    en: "This request is for a different Encrypted cloud, so it can't be approved here.",
    zh: '這個請求屬於另一個加密雲端，不能在這裡批准。',
  },
  addReplaced: {
    en: 'A newer request replaced this one. Start again on the new computer.',
    zh: '較新的請求已取代這個請求。請在新電腦重新開始。',
  },
  addStopped: { en: 'The new computer stopped this request.', zh: '新電腦已停止這個請求。' },
  addUnfinished: {
    en: "The key was sent, but the new computer didn't finish joining. If it wasn't your computer, change the key now: choose “My cloud storage password may have leaked” below.",
    zh: '金鑰已經送出，但新電腦未完成加入。如果那不是你的電腦，請立即更換金鑰：選擇下方的「我的雲端儲存密碼可能已外洩」。',
  },
});
