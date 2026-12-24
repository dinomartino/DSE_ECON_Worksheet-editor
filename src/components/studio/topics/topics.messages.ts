import { defineMessages } from '@/i18n/catalogue';

/** The DRQ tab's saved topics (k-1078). English and Hong Kong 繁體中文; 主題, since a syllabus topic is 課題. */
export const TOPICS_MESSAGES = defineMessages({
  topics: { en: 'Topics', zh: '主題' },
  listLabel: { en: 'Saved topics', zh: '已儲存的主題' },
  newTopic: { en: 'New topic', zh: '新主題' },
  empty: { en: 'No saved topics yet. A topic is saved once it has What happened.', zh: '暫時未有已儲存的主題。整理事件經過後，主題便會自動儲存。' },
  untitled: { en: 'Untitled topic', zh: '未命名主題' },
  facts: { en: (n: number) => (n === 1 ? '1 fact' : `${n} facts`), zh: (n: number) => `${n} 項事實` },
  footer: {
    en: (n: number, max: number) => `${n} of ${max} topics, kept on this computer. Article text and links are never saved.`,
    zh: (n: number, max: number) => `${n} / ${max} 個主題，只儲存在這部電腦。報道文字及連結不會儲存。`,
  },
  full: {
    en: (max: number) => `There are already ${max} topics. Delete one to make room; nothing is deleted by itself.`,
    zh: (max: number) => `已有 ${max} 個主題。請刪除一個以騰出位置；程式不會自行刪除任何主題。`,
  },
  busy: { en: 'Wait until the reading is done, or stop it', zh: '請待整理完成，或先停止' },
  rename: { en: 'Rename', zh: '重新命名' },
  renameLabel: { en: 'Name of this topic', zh: '主題名稱' },
  save: { en: 'Save', zh: '儲存' },
  cancel: { en: 'Cancel', zh: '取消' },
  remove: { en: (name: string) => `Delete “${name}”`, zh: (name: string) => `刪除「${name}」` },
  removeAsk: { en: 'Delete this topic?', zh: '刪除這個主題？' },
  removeGo: { en: 'Delete', zh: '刪除' },
  removed: { en: (name: string) => `Topic deleted: “${name}”.`, zh: (name: string) => `已刪除主題「${name}」。` },
  undo: { en: 'Undo', zh: '復原' },
  problemTitle: { en: 'This topic is not saved', zh: '這個主題尚未儲存' },
  problemLimit: { en: (max: number) => `There are already ${max} topics. Delete one in Topics.`, zh: (max: number) => `已有 ${max} 個主題。請在「主題」刪除一個。` },
  problemFull: {
    en: 'This computer’s storage for the app is full. Delete a topic or some saved chats. Your last saved version is still there.',
    zh: '這部電腦上供本程式使用的儲存空間已滿。請刪除一個主題或部分已儲存的對話。上一次儲存的版本仍然保留。',
  },
  problemError: {
    en: 'The saved topics could not be read or changed. Another version of the app may have saved them. Nothing already saved was touched.',
    zh: '未能讀取或更改已儲存的主題，可能是由另一版本的程式儲存。已儲存的內容沒有改動。',
  },
});
