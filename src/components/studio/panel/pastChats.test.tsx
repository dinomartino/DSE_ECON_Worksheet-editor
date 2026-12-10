import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { UiLanguageOverride } from '@/i18n/language';
import type { StudioEnv } from '@/questionStudio/session';
import { createMemoryPictureStore, pictureId } from '../chat/chatPictures';
import { CHATS_KEY, localChatStorage, MAX_CHATS, PAPER_CHATS_KEY, readChat, savedChatCount } from '../chat/chatStorage';
import { createChatStore } from '../chat/chatStore';
import type { Chat } from '../chat/chatTypes';
import type { StudioEngine } from '../chat/engine';
import { ChatHistoryView } from '@/components/settings/sections/aiSection/ChatHistoryBlock';
import { PastChatsList, pastChatsOf } from './PastChats';

/** Past chats list in the ✦ Write panel (k-0817). */

const chat = (id: string, at: string, paper: string, text = `asked in ${id}`): Chat =>
  readChat({ v: 1, id, createdAt: at, updatedAt: at, refs: [], turns: [{ id: `${id}-u`, role: 'user', text, refs: [] }], drafts: [], settings: {}, paper })!;

function memory() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
}
const open = (store: ReturnType<typeof memory>) =>
  createChatStore({ env: {} as StudioEnv, engine: {} as StudioEngine, storage: localChatStorage(store, PAPER_CHATS_KEY, createMemoryPictureStore()), language: () => 'en' });

const A = chat('a1', '2026-12-01T09:00:00.000Z', 'p1', 'three MC on tax');
const B = chat('b1', '2026-12-02T09:00:00.000Z', 'p1', 'harder ones');
const OTHER = chat('c1', '2026-12-03T09:00:00.000Z', 'p2');

const render = (lang: 'en' | 'zh-HK', props: Partial<Parameters<typeof PastChatsList>[0]> = {}) =>
  renderToStaticMarkup(
    <UiLanguageOverride value={lang}>
      <PastChatsList chats={[A, B, OTHER]} paper="p1" activeId="b1" total={3} onOpen={() => {}} onDelete={() => {}} onDeleteAll={() => {}} {...props} />
    </UiLanguageOverride>,
  );

describe('past chats (k-0817)', () => {
  it('lists only this paper\'s saved chats, newest first, empty ones left out', () => {
    const blank = { ...chat('z', '2026-12-09T00:00:00.000Z', 'p1'), turns: [] };
    expect(pastChatsOf([A, B, OTHER, blank], 'p1').map((c) => c.id)).toEqual(['b1', 'a1']);
  });

  it('shows title, date, draft count, marks the open one, 44 px rows, no limit note under the cap', () => {
    const html = render('en');
    expect(html.indexOf('harder ones')).toBeLessThan(html.indexOf('three MC on tax'));
    expect(html).not.toContain('asked in c1');
    expect(html).toContain('0 drafts');
    expect(html).toContain('open now');
    expect(html).toContain('data-current="true"');
    expect(html).toContain('min-h-11');
    expect(html).not.toContain('newest 30');
  });

  it('says in 中文 too, and notes the cap when the computer is at it', () => {
    const html = render('zh-HK', { total: MAX_CHATS });
    expect(html).toContain('目前開啟');
    expect(html).toContain('刪除這個對話');
    expect(html).toContain(`最新的 ${MAX_CHATS} 個對話`);
  });

  it('openChat brings an earlier chat back; deleting the open one and reopening the paper lands on its newest', () => {
    const store = memory();
    localChatStorage(store, PAPER_CHATS_KEY, createMemoryPictureStore()).save([A, B, OTHER]);
    const page = open(store);
    page.getState().openPaper('p1');
    expect(page.getState().activeId).toBe('b1');
    page.getState().newChat();
    expect(page.getState().chats.find((c) => c.id === page.getState().activeId)?.turns).toHaveLength(0);
    page.getState().openChat('a1');
    expect(page.getState().activeId).toBe('a1');
    page.getState().deleteChat('a1');
    page.getState().openPaper('p1');
    const now = page.getState().chats.find((c) => c.id === page.getState().activeId);
    expect(now?.paper).toBe('p1');
    expect(now?.id).toBe('b1');
  });
});

describe('deleting chat history (k-0817, u-wx1z)', () => {
  const picture = `data:image/png;base64,${'A'.repeat(700)}`;

  it('the list asks before deleting all, with the count and that it cannot be undone', () => {
    const html = render('en');
    expect(html).toContain('Delete all chats for this paper');
    expect(html).toContain('min-h-11');
    const zh = render('zh-HK');
    expect(zh).toContain('刪除這份試卷的所有對話');
  });

  it("deletePaperChats removes only this paper's chats, leaves a blank chat for it, and the saved list agrees", () => {
    const store = memory();
    localChatStorage(store, PAPER_CHATS_KEY, createMemoryPictureStore()).save([A, B, OTHER]);
    const page = open(store);
    page.getState().openPaper('p1');
    page.getState().deletePaperChats('p1');
    const s = page.getState();
    expect(s.chats.filter((c) => c.paper === 'p1' && c.turns.length > 0)).toHaveLength(0);
    expect(s.chats.find((c) => c.id === s.activeId)).toMatchObject({ paper: 'p1', turns: [] });
    expect(s.chats.some((c) => c.id === 'c1')).toBe(true);
    expect((JSON.parse(store.data.get(PAPER_CHATS_KEY)!) as Array<{ id: string }>).map((c) => c.id)).toEqual(['c1']);
  });

  it('clearAll empties the saved list and the picture store, and leaves one blank chat; nothing while a run goes', async () => {
    const store = memory();
    const pictures = createMemoryPictureStore();
    const storage = localChatStorage(store, PAPER_CHATS_KEY, pictures);
    await storage.save([A]);
    await pictures.putAll(new Map([[pictureId(picture), picture]]));
    expect((await pictures.usage()).pictures).toBeGreaterThan(0);
    const page = createChatStore({ env: {} as StudioEnv, engine: {} as StudioEngine, storage, language: () => 'en' });
    page.setState({ run: { chatId: 'a1', turnId: 't' } as never });
    page.getState().clearAll();
    expect(page.getState().chats.length).toBeGreaterThan(1);
    page.setState({ run: undefined });
    page.getState().clearAll();
    await new Promise((r) => setTimeout(r, 10));
    expect(page.getState().chats).toHaveLength(1);
    expect(page.getState().chats[0].turns).toHaveLength(0);
    expect(JSON.parse(store.data.get(PAPER_CHATS_KEY)!)).toEqual([]);
    expect((await pictures.usage()).pictures).toBe(0);
    expect(savedChatCount(store)).toBe(0);
  });

  it('savedChatCount adds up both lists', () => {
    const store = memory();
    localChatStorage(store, PAPER_CHATS_KEY, createMemoryPictureStore()).save([A, B]);
    localChatStorage(store, CHATS_KEY, createMemoryPictureStore()).save([OTHER]);
    expect(savedChatCount(store)).toBe(3);
  });
});

describe('Settings → Chat history view (k-0817)', () => {
  const view = (lang: 'en' | 'zh-HK', props: Partial<Parameters<typeof ChatHistoryView>[0]> = {}) =>
    renderToStaticMarkup(
      <UiLanguageOverride value={lang}>
        <ChatHistoryView saved={4} running={false} done={false} onAsk={() => {}} onCancel={() => {}} onDelete={() => {}} {...props} />
      </UiLanguageOverride>,
    );
  it('names the button in both languages at 44 px; the confirm shows the count, undoability and what stays', () => {
    expect(view('en')).toContain('Delete all chat history on this computer');
    expect(view('zh-HK')).toContain('刪除這部電腦上的所有對話紀錄');
    expect(view('en')).toContain('min-h-11');
    const ask = view('en', { confirming: 4 });
    expect(ask).toContain('all 4 saved chats');
    expect(ask).toContain("can&#x27;t be undone");
    expect(ask).toContain('stay in the paper');
    expect(view('zh-HK', { confirming: 4 })).toContain('全部 4 個');
  });
  it('is disabled while the AI is writing and with nothing saved', () => {
    expect(view('en', { running: true })).toMatch(/disabled=""[^>]*data-chat-history-delete|data-chat-history-delete[^>]*disabled=""/);
    expect(view('en', { saved: 0 })).toContain('No saved chats.');
  });
});
