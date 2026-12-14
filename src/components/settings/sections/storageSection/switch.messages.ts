import { defineMessages } from '@/i18n/catalogue';

/**
 * Settings → Storage: moving from the copy in use to another one in one step (k-0903, u-605x). Its
 * own catalogue so it never collides with edits to `cloud.messages.ts`. 加密／解密 and 查閱 wording
 * as in the rest of Storage (u-ru9z, u-ds3g).
 */
export const SWITCH_MESSAGES = defineMessages({
  oneAtATime: {
    en: 'One copy at a time: choosing another stops the one in use on this computer first.',
    zh: '每次只可用一種副本：選擇另一種時，會先在這部電腦停用正在使用的一種。',
  },

  // The confirm card, by where the teacher is going.
  toDevice: { en: 'Switch to This device?', zh: '轉用「只在這部電腦」？' },
  toFolder: { en: 'Switch to My own cloud folder?', zh: '轉用「我自己的雲端資料夾」？' },
  toCloud: { en: 'Switch to Encrypted cloud?', zh: '轉用「加密雲端」？' },

  /** What is on now, named in the pop-up. */
  onNow: { en: 'On now:', zh: '現正使用：' },
  /** Two pieces side by side: a space in English, none after Chinese punctuation. */
  join: { en: (a: string, b: string) => `${a} ${b}`, zh: (a: string, b: string) => `${a}${b}` },
  // What stops, by where the teacher is coming from.
  fromFolder: {
    en: (folder: string) =>
      `Syncing with “${folder}” stops on this computer. The folder and your papers on this computer stay as they are.`,
    zh: (folder: string) => `這部電腦會停止與「${folder}」同步。該資料夾和這部電腦上的試卷都會保持原狀。`,
  },
  fromCloud: {
    en: 'Encrypted cloud stops syncing on this computer and forgets its key. Your papers on this computer and the cloud copy stay as they are. To turn it on again here, you will need your cloud storage password.',
    zh: '這部電腦會停止「加密雲端」同步並忘記金鑰。這部電腦上的試卷和雲端副本都會保持原狀。日後要在這部電腦重新開啟，便需要你的雲端儲存密碼。',
  },
  // What happens next, by where the teacher is going.
  nextFolder: { en: 'Then choose the folder to use.', zh: '然後選擇要使用的資料夾。' },
  nextCloud: { en: 'Then set up Encrypted cloud.', zh: '然後設定「加密雲端」。' },

  switch: { en: 'Turn off and switch', zh: '關閉並轉用' },
  switching: { en: 'Switching…', zh: '正在轉用…' },

  // From the folder, Switch syncs once first (u-g0n1).
  syncingFirst: {
    en: (folder: string) => `Syncing with “${folder}” first, so papers from your other computers come along…`,
    zh: (folder: string) => `正在先與「${folder}」同步，讓其他電腦的試卷一併帶過來…`,
  },
  syncFailedTitle: {
    en: (folder: string) => `Couldn't sync with “${folder}” first`,
    zh: (folder: string) => `未能先與「${folder}」同步`,
  },
  syncFailedBody: {
    en: 'Nothing was switched. Papers another computer put in the folder may not be on this computer yet.',
    zh: '沒有轉用任何設定。其他電腦放進資料夾的試卷，可能仍未在這部電腦上。',
  },
  syncTimeout: { en: 'The sync took too long.', zh: '同步時間過長。' },
  tryAgain: { en: 'Try again', zh: '再試一次' },
  switchAnyway: { en: 'Switch anyway', zh: '仍然轉用' },
  anywayNote: {
    en: "Switch anyway stops syncing now: papers that are only in the folder won't come along to this computer. They stay in the folder.",
    zh: '「仍然轉用」會立即停止同步：只在資料夾內的試卷不會帶到這部電腦，但會留在資料夾內。',
  },
  cancel: { en: 'Cancel', zh: '取消' },
  failed: { en: 'That did not work. Please try again.', zh: '未能完成，請再試一次。' },

  // After the switch, until the new copy is on: where the papers are now.
  stoppedFolder: {
    en: (folder: string) => `Syncing with “${folder}” has stopped on this computer. For now your papers are kept only on this computer.`,
    zh: (folder: string) => `這部電腦已停止與「${folder}」同步。你的試卷暫時只儲存在這部電腦。`,
  },
  stoppedCloud: {
    en: 'Encrypted cloud has stopped on this computer. For now your papers are kept only on this computer.',
    zh: '這部電腦已停止「加密雲端」同步。你的試卷暫時只儲存在這部電腦。',
  },
});
