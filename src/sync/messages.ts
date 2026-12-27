import { defineMessages } from '@/i18n/catalogue';
import { providerCopyName } from './names';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Sync's interface text (`docs/design/library-folder.md` § 1.4): the names of the copies it
 * makes (`localNamer.ts`), this computer's default name, its notices, and why a folder
 * cannot be reached (Settings → Sync folder shows those too).
 * A copy's name is written into the document, in the language of the computer that made it.
 */
export const SYNC_MESSAGES = defineMessages({
  /** This computer's version of a document changed on both: `time` is "14:32". */
  conflictCopy: {
    en: (title: string, computer: string, day: number, month: number, time: string) =>
      `${title} (${computer}, ${day} ${MONTHS[month - 1] ?? month} ${time})`,
    zh: (title: string, computer: string, day: number, month: number, time: string) =>
      `${title}（${computer}，${month}月${day}日 ${time}）`,
  },
  /** One bilingual name in both: two computers in different languages must make the same copy. */
  providerCopy: { en: providerCopyName, zh: providerCopyName },
  computerMac: { en: 'Mac', zh: 'Mac' },
  computerWindows: { en: 'Windows PC', zh: 'Windows 電腦' },
  computerOther: { en: 'Computer', zh: '電腦' },
  reloaded: { en: 'Updated from your other computer.', zh: '已載入另一部電腦的修改。' },
  keptBoth: {
    en: (copy: string) =>
      `This worksheet was changed on your other computer while you were editing. Your edits are now a separate copy: “${copy}”.`,
    zh: (copy: string) => `你編輯期間，這份工作紙在另一部電腦被修改。你的修改已另存為副本：「${copy}」。`,
  },
  conflicts: {
    en: (count: number, copy: string) =>
      count === 1
        ? `A worksheet was changed on both computers. Both versions are kept; the copy is named “${copy}”.`
        : `${count} worksheets were changed on both computers. Both versions of each are kept; the copies are listed below.`,
    zh: (count: number, copy: string) =>
      count === 1
        ? `一份工作紙在兩部電腦上都有修改，兩個版本都已保留，副本名為「${copy}」。`
        : `有 ${count} 份工作紙在兩部電腦上都有修改，每份的兩個版本都已保留，副本如下。`,
  },
  review: { en: 'Review', zh: '查看' },
  refilled: {
    en: 'The cloud copy was empty, so it was refilled from this computer.',
    zh: '雲端副本是空的，所以已用這部電腦的內容重新填入。',
  },
  unreachable: {
    en: "Can't reach the storage folder. Your edits are kept on this computer and will be saved there when it is back.",
    zh: '無法連接儲存資料夾。你的修改已保留在這部電腦，資料夾恢復後會自動儲存。',
  },
  /** At launch, no folder chosen here, and a cloud folder holds one (`foundFolder.ts`). */
  found: {
    en: (label: string) => `Found your Econ Studio folder in ${label}. Use it on this computer too?`,
    zh: (label: string) => `在 ${label} 找到你的 Econ Studio 資料夾。要在這部電腦也使用嗎？`,
  },
  foundChoose: { en: 'Choose it…', zh: '選擇資料夾…' },
  openStorage: { en: 'Sync folder', zh: '同步資料夾' },
  /** Why the folder cannot be used:`LibraryUnavailableReason`, or `error` when a run failed. */
  reasonRootMissing: {
    en: 'The folder is not there. Your cloud drive may be signed out or still starting.',
    zh: '找不到資料夾。你的雲端硬碟可能已登出，或仍在啟動。',
  },
  reasonNotAFolder: { en: 'That place is no longer a folder.', zh: '該位置已不再是資料夾。' },
  reasonNoMarker: {
    en: 'This folder was not set up by Econ Studio. Choose the Econ Studio folder inside it, or choose a folder again.',
    zh: '這個資料夾不是由 Econ Studio 設定的。請選擇裏面的 Econ Studio 資料夾，或重新選擇資料夾。',
  },
  reasonNewerFormat: {
    en: 'A newer version of Econ Studio set up this folder. Update the app to use it.',
    zh: '這個資料夾由較新版本的 Econ Studio 設定。請先更新程式。',
  },
  reasonIo: { en: 'The folder could not be read.', zh: '未能讀取資料夾。' },
  reasonError: { en: 'Something went wrong while syncing. It will try again.', zh: '同步時出現問題，稍後會再試。' },
  // Encrypted cloud (k-0857, develop builds only): `encryptedCloud/source.ts` → CloudUnavailableReason.
  unreachableCloud: {
    en: "Can't reach Encrypted cloud. Your edits are kept on this computer and will be uploaded when it is back.",
    zh: '無法連接「加密雲端」。你的修改已保留在這部電腦，恢復連接後會自動上載。',
  },
  /** Nothing more goes up until the teacher does something (full, a new key, a failed check). */
  stoppedCloud: {
    en: 'Encrypted cloud is not saving new changes. Your edits are kept on this computer.',
    zh: '「加密雲端」現在未能儲存新的修改。你的修改已保留在這部電腦。',
  },
  cloudRemoved: {
    en: 'This computer was removed from Encrypted cloud on another computer. To use it again, turn it off in Settings → Storage, then set it up again.',
    zh: '這部電腦已在另一部電腦上從「加密雲端」移除。如要再次使用，請在「設定 → 儲存位置」關閉，然後重新設定。',
  },
  /** The computer's own password store (Keychain, Credential Manager) would not give the key at launch. */
  cloudKeyUnread: {
    en: 'Encrypted cloud could not start, because this computer’s keychain did not give its key. Your papers here are safe, but they are not being synced.',
    zh: '「加密雲端」未能啟動，因為這部電腦的鑰匙圈未有提供金鑰。這裏的試卷安全無恙，但暫時沒有同步。',
  },
  cloudKeyRetry: { en: 'Try again', zh: '再試一次' },
  sendingLast: { en: 'Sending your last changes…', zh: '正在傳送最後的修改…' },
  cloudOffline: { en: 'This computer is offline, or DSEcon Mentor can’t be reached.', zh: '這部電腦未連接網絡，或無法連接 DSEcon Mentor。' },
  cloudSignedOut: {
    en: 'Your DSEcon Mentor sign-in for Encrypted cloud has ended. Sign in again in Settings → Storage. Your cloud storage password is not needed.',
    zh: '你為「加密雲端」登入的 DSEcon Mentor 已結束。請在「設定 → 儲存位置」重新登入，不需要輸入雲端儲存密碼。',
  },
  cloudOff: { en: 'Encrypted cloud is not available on DSEcon Mentor right now.', zh: 'DSEcon Mentor 暫時未能提供「加密雲端」。' },
  cloudNoVault: {
    en: 'Your Encrypted cloud copy is no longer on DSEcon Mentor. Your papers here are safe.',
    zh: '你的「加密雲端」副本已不在 DSEcon Mentor。這部電腦上的試卷安全無恙。',
  },
  cloudServer: { en: 'DSEcon Mentor had a problem. It will try again.', zh: 'DSEcon Mentor 出現問題，稍後會再試。' },
  cloudBusy: { en: 'Too many requests for now. It will try again in a while.', zh: '暫時要求太多，稍後會再試。' },
  cloudQuota: {
    en: 'Your Encrypted cloud space is full. New edits stay on this computer.',
    zh: '你的「加密雲端」空間已滿。新的修改會保留在這部電腦。',
  },
  cloudUntrusted: {
    en: 'The cloud copy failed a safety check, so nothing was taken from it. Your papers here are safe.',
    zh: '雲端副本未能通過安全檢查，所以沒有從中取用任何內容。這部電腦上的試卷安全無恙。',
  },
  cloudRelock: {
    en: 'The Encrypted cloud key was changed on another computer. Type the new cloud storage password in Settings → Storage.',
    zh: '「加密雲端」的金鑰已在另一部電腦更改。請在「設定 → 儲存位置」輸入新的雲端儲存密碼。',
  },
  cloudReseal: {
    en: "DSEcon Mentor can't open your Encrypted cloud's keys. Restore them from Settings → Storage on a computer that is set up.",
    zh: 'DSEcon Mentor 無法開啟你的「加密雲端」金鑰。請在已設定的電腦上，於「設定 → 儲存位置」還原。',
  },
  // k-0858: Encrypted cloud's own reminders, raised by its controller (develop builds only).
  cloudSignInStays: {
    en: 'Encrypted cloud is off on this computer, but DSEcon Mentor couldn’t confirm that its sign-in has ended. To end it, open your account and press Sign out under “Econ Studio sign-ins”.',
    zh: '這部電腦的「加密雲端」已關閉，但未能確認 DSEcon Mentor 已結束它的登入。如要結束，請打開你的帳戶，在「Econ Studio 登入」下按「登出」。',
  },
  openMentorAccount: { en: 'Open my account', zh: '打開我的帳戶' },
  openCloudStorage: { en: 'Open Storage', zh: '開啟儲存位置' },
  cloudRememberDue: {
    en: 'Do you still remember your cloud storage password? Check it in Settings → Storage. It is checked on this computer only.',
    zh: '你仍記得雲端儲存密碼嗎？請在「設定 → 儲存位置」檢查。只會在這部電腦上檢查。',
  },
  cloudRecordsMismatch: {
    en: 'Your cloud storage password may not work on a new computer any more. Choose a new one in Settings → Storage while this computer still can.',
    zh: '你的雲端儲存密碼可能已無法在新電腦上使用。請趁這部電腦仍然可以，在「設定 → 儲存位置」設定新密碼。',
  },
  cloudCodeMismatch: {
    en: 'Your backup code may not work any more. Print a new one in Settings → Storage.',
    zh: '你的備用復原碼可能已無法使用。請在「設定 → 儲存位置」列印新的備用復原碼。',
  },
});
