import { defineMessages } from '@/i18n/catalogue';

/** The DRQ tab's saved topics (k-1078). English and Hong Kong 繁體中文; 題材 (the plan's picture), since a syllabus topic is 課題. */
export const TOPICS_MESSAGES = defineMessages({
  topics: { en: 'Topics', zh: '題材' },
  listLabel: { en: 'Saved topics', zh: '已儲存的題材' },
  newTopic: { en: 'New topic', zh: '新題材' },
  empty: { en: 'No saved topics yet. A topic is saved once it has What happened or a DRQ plan.', zh: '暫時未有已儲存的題材。整理事件經過或計劃 DRQ 後，題材便會自動儲存。' },
  untitled: { en: 'Untitled topic', zh: '未命名題材' },
  stageRead: { en: 'What happened only', zh: '只有事件經過' },
  stageGone: { en: 'DRQ discarded', zh: 'DRQ 已捨棄' },
  stagePlan: { en: 'Plan to check', zh: '計劃待檢查' },
  stageDrq: { en: (n: number) => (n === 1 ? 'DRQ' : `DRQ, ${n} versions`), zh: (n: number) => (n === 1 ? 'DRQ' : `DRQ，${n} 個版本`) },
  stageDrqs: { en: (n: number) => `${n} DRQs`, zh: (n: number) => `${n} 條 DRQ` },
  inBank: { en: '✓ In my 題庫', zh: '✓ 已在我的題庫' },
  notInBank: { en: 'Not in 題庫 yet', zh: '尚未存入題庫' },
  footer: {
    en: (n: number, max: number) => `${n} of ${max} topics, kept on this computer. Article text and links are never saved.`,
    zh: (n: number, max: number) => `${n} / ${max} 個題材，只儲存在這部電腦。報道文字及連結不會儲存。`,
  },
  full: {
    en: (max: number) => `There are already ${max} topics. Delete one to make room; nothing is deleted by itself.`,
    zh: (max: number) => `已有 ${max} 個題材。請刪除一個以騰出位置；程式不會自行刪除任何題材。`,
  },
  busy: { en: 'Wait until the AI has finished, or stop it', zh: '請待 AI 完成，或先停止' },
  rename: { en: 'Rename', zh: '重新命名' },
  renameLabel: { en: 'Name of this topic', zh: '題材名稱' },
  save: { en: 'Save', zh: '儲存' },
  cancel: { en: 'Cancel', zh: '取消' },
  remove: { en: (name: string) => `Delete “${name}”`, zh: (name: string) => `刪除「${name}」` },
  removeAsk: { en: 'Delete this topic?', zh: '刪除這個題材？' },
  removeAskDrq: { en: 'Its DRQ is not in 題庫 yet. Delete both?', zh: '當中的 DRQ 尚未存入題庫。一併刪除？' },
  removeGo: { en: 'Delete', zh: '刪除' },
  removed: { en: (name: string) => `Topic deleted: “${name}”.`, zh: (name: string) => `已刪除題材「${name}」。` },
  undo: { en: 'Undo', zh: '復原' },

  // Its DRQ.
  views: { en: 'What this topic has', zh: '這個題材的內容' },
  viewRead: { en: 'What happened', zh: '事件經過' },
  viewDrq: { en: 'Its DRQ', zh: '題目' },
  replies: { en: 'What was asked, and the AI’s replies', zh: '你的要求及 AI 的回覆' },
  planning: { en: 'The plan comes here. Check it before anything is written.', zh: '計劃會在此顯示。請先檢查，然後才開始擬寫。' },
  noPlan: { en: 'There is no plan yet. The reply on the left says why.', zh: '未有計劃。原因見左方回覆。' },
  changeLabel: { en: 'What should change in this DRQ', zh: '這條 DRQ 要改甚麼' },
  changeLater: { en: 'Once the DRQ is written, ask for changes here.', zh: 'DRQ 擬好後，可在此要求修改。' },
  changeGo: { en: 'Change it', zh: '修改' },
  stop: { en: 'Stop', zh: '停止' },

  problemTitle: { en: 'This topic is not saved', zh: '這個題材尚未儲存' },
  problemLimit: { en: (max: number) => `There are already ${max} topics. Delete one in Topics.`, zh: (max: number) => `已有 ${max} 個題材。請在「題材」刪除一個。` },
  problemFull: {
    en: 'This computer’s storage for the app is full. Delete a topic or some saved chats. Your last saved version is still there.',
    zh: '這部電腦上供本程式使用的儲存空間已滿。請刪除一個題材或部分已儲存的對話。上一次儲存的版本仍然保留。',
  },
  problemError: {
    en: 'The saved topics could not be read or changed. Another version of the app may have saved them. Nothing already saved was touched.',
    zh: '未能讀取或更改已儲存的題材，可能是由另一版本的程式儲存。已儲存的內容沒有改動。',
  },
});
