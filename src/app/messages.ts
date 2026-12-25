import { defineMessages } from '@/i18n/catalogue';

/** What the app's host says itself: a paper that can't be shown, and one left with unsaved edits. */
export const HOST_MESSAGES = defineMessages({
  crashedTitle: { en: 'This paper can’t be shown', zh: '未能顯示這份試卷' },
  crashedBody: {
    en: 'Something in it stopped the page. The saved paper has not been deleted. Go back to your papers, or try to open it again.',
    zh: '當中有內容令頁面無法顯示。已儲存的試卷並沒有刪除。你可返回試卷列表，或再試一次開啟。',
  },
  crashedHome: { en: 'Back to my papers', zh: '返回試卷列表' },
  crashedRetry: { en: 'Try again', zh: '再試一次' },
  keptUnsaved: {
    en: (name: string) => `The latest changes to “${name}” could not be saved. They are kept while the app stays open.`,
    zh: (name: string) => `未能儲存「${name}」的最新修改。在程式關閉前，這些修改會保留。`,
  },
  staysOpen: {
    en: (name: string) => `“${name}” could not be saved, so it stays open. Your changes are still here. Check that this computer has free space, then try again.`,
    zh: (name: string) => `未能儲存「${name}」，因此試卷會繼續開啟，你的修改仍然保留。請確認這部電腦有足夠空間，然後再試。`,
  },
  keptUntitled: { en: 'Untitled', zh: '未命名' },
  keptRetry: { en: 'Try saving again', zh: '再試一次儲存' },
  keptOpen: { en: 'Go back to it', zh: '返回該試卷' },
  keptAsCopy: { en: (name: string) => `${name} (unsaved changes)`, zh: (name: string) => `${name}（未儲存的修改）` },
  crashedCopy: {
    en: (name: string) => `Your last changes to “${name}” are in a separate copy. The saved paper is as it was.`,
    zh: (name: string) => `你對「${name}」的最後修改已另存為副本，已儲存的試卷維持不變。`,
  },
  keptSaved: { en: (name: string) => `Saved “${name}”.`, zh: (name: string) => `已儲存「${name}」。` },
});
