import { defineMessages } from '@/i18n/catalogue';

/** The desktop app's Save / Don't Save / Cancel on closing with unsaved edits (k-0831, u-bq08). */
export const SAVE_BEFORE_CLOSE_MESSAGES = defineMessages({
  title: {
    en: (name: string) => `Save changes to “${name}” before closing?`,
    zh: (name: string) => `關閉前要儲存「${name}」的修改嗎？`,
  },
  untitled: { en: 'Untitled', zh: '未命名' },
  body: {
    en: 'Your latest changes are not saved yet. If you don’t save, they will be lost.',
    zh: '最新的修改尚未儲存。如不儲存，這些修改將會遺失。',
  },
  failed: {
    en: 'Couldn’t save. Try Save again, or choose Don’t Save to close without these changes.',
    zh: '未能儲存。請再按「儲存」，或選「不儲存」放棄這些修改並關閉。',
  },
  save: { en: 'Save', zh: '儲存' },
  saving: { en: 'Saving…', zh: '正在儲存…' },
  dontSave: { en: 'Don’t Save', zh: '不儲存' },
  cancel: { en: 'Cancel', zh: '取消' },
});
