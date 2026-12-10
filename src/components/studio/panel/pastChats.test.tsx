import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { UiLanguageOverride } from '@/i18n/language';
import type { StudioEnv } from '@/questionStudio/session';
import { createMemoryPictureStore } from '../chat/chatPictures';
import { localChatStorage, MAX_CHATS, PAPER_CHATS_KEY, readChat } from '../chat/chatStorage';
import { createChatStore } from '../chat/chatStore';
import type { Chat } from '../chat/chatTypes';
import type { StudioEngine } from '../chat/engine';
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
      <PastChatsList chats={[A, B, OTHER]} paper="p1" activeId="b1" total={3} onOpen={() => {}} onDelete={() => {}} {...props} />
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
