'use client';

import { useState } from 'react';
import { useMessages } from '@/i18n/language';
import { STUDIO_CHAT_MESSAGES } from '../chat/chat.messages';
import { MAX_CHATS } from '../chat/chatStorage';
import { summaryOf, type Chat } from '../chat/chatTypes';
import { WRITE_PANEL_MESSAGES } from './panel.messages';

/** This paper's saved chats, newest first (an empty chat is not a past chat). */
export const pastChatsOf = (chats: readonly Chat[], paper: string): Chat[] =>
  chats.filter((c) => c.paper === paper && c.turns.length > 0).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

/**
 * "Past chats · 過往對話" (k-0817): the open paper's saved chats under the bar, so a chat left by
 * ＋ New chat can be opened again. Rows are 44 px tall; delete asks first. The list is in the
 * page flow (not a floating menu) so a narrow sidebar, Split View or a phone never clips it.
 */
export function PastChatsList({
  chats,
  paper,
  activeId,
  total,
  onOpen,
  onDelete,
  onDeleteAll,
}: {
  chats: readonly Chat[];
  paper: string;
  activeId: string;
  /** Every saved chat on this computer, all papers: the storage keeps the newest `MAX_CHATS`. */
  total: number;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  /** Every chat of this paper (after the list's own confirm). */
  onDeleteAll: () => void;
}) {
  const m = useMessages(WRITE_PANEL_MESSAGES);
  const c = useMessages(STUDIO_CHAT_MESSAGES);
  const [asking, setAsking] = useState<string>();
  const [askingAll, setAskingAll] = useState(false);
  const list = pastChatsOf(chats, paper);
  return (
    <div className="max-h-[50%] shrink-0 overflow-y-auto border-b border-line bg-surface p-1.5" role="group" aria-label={m.pastChatsLabel} data-past-chats-list>
      {list.map((chat) => {
        const s = summaryOf(chat);
        const current = chat.id === activeId;
        return (
          <div key={chat.id} className={`flex min-h-11 items-stretch gap-1 rounded-lg ${current ? 'bg-accent-soft' : 'hover:bg-surface-hover'}`} data-past-chat={chat.id} data-current={current || undefined}>
            <button type="button" onClick={() => onOpen(chat.id)} aria-current={current || undefined} className="flex min-h-11 min-w-0 flex-1 cursor-pointer flex-col justify-center px-2.5 py-1 text-left">
              <span className="block truncate text-[12.5px] font-medium text-ink">
                {s.title || (s.like ? c.likeTitle(s.like) : c.untitled)}
                {current && <span className="ml-1.5 text-[11px] font-normal text-ink-muted">· {m.pastChatNow}</span>}
              </span>
              <span className="block truncate text-[11.5px] text-ink-muted">
                {new Date(s.updatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} · {c.chatMeta(s.drafts, s.added)}
                {s.changed > 0 && ` · ${m.changedMeta(s.changed)}`}
              </span>
            </button>
            {asking === chat.id ? (
              <button
                type="button"
                onClick={() => {
                  setAsking(undefined);
                  onDelete(chat.id);
                }}
                title={c.deleteChatAsk}
                aria-label={`${c.deleteChat}: ${c.deleteChatAsk}`}
                className="my-1 min-h-11 shrink-0 cursor-pointer rounded-md bg-danger px-2.5 text-[11.5px] text-white"
              >
                {c.deleteChat}
              </button>
            ) : (
              <button type="button" aria-label={c.deleteChat} title={c.deleteChat} onClick={() => setAsking(chat.id)} className="flex min-h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-subtle hover:text-ink">
                ✕
              </button>
            )}
          </div>
        );
      })}
      {askingAll ? (
        <div className="mt-1 rounded-lg border border-line p-2.5" role="alertdialog" aria-label={m.deleteAllPaper} data-past-chats-confirm>
          <p className="text-[12px] text-ink">{m.deleteAllPaperAsk(list.length)}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setAskingAll(false);
                onDeleteAll();
              }}
              className="min-h-11 cursor-pointer rounded-md bg-danger px-3 text-[12px] text-white"
              data-past-chats-delete-all-go
            >
              {m.deleteAllPaperGo(list.length)}
            </button>
            <button type="button" onClick={() => setAskingAll(false)} className="min-h-11 cursor-pointer rounded-md px-3 text-[12px] text-ink-muted hover:bg-surface-hover hover:text-ink">
              {m.cancel}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAskingAll(true)} className="mt-0.5 flex min-h-11 w-full cursor-pointer items-center rounded-lg px-2.5 text-left text-[12px] text-danger hover:bg-surface-hover" data-past-chats-delete-all>
          {m.deleteAllPaper}
        </button>
      )}
      {total >= MAX_CHATS && <p className="px-2.5 pb-1 pt-1.5 text-[11px] text-ink-subtle">{m.pastChatsFull(MAX_CHATS)}</p>}
    </div>
  );
}
