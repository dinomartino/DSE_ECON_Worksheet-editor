'use client';

import { useState } from 'react';
import { useMessages } from '@/i18n/language';
import { trialKitAvailable, useStudioTrial } from '@/questionStudio/trial';
import { useChat } from '@/components/studio/chat/live';
import { savedChatCount } from '@/components/studio/chat/chatStorage';
import { usePaperChat } from '@/components/studio/panel/paperChat';
import { SettingsGroup } from '../../SettingsGroup';
import { AI_SECTION_MESSAGES } from './messages';

/**
 * Settings → AI → Chat history (k-0817, u-wx1z): one button that deletes every saved chat on
 * this computer: the ✦ Write sidebar's and the Econ Studio screen's, with the pictures they
 * kept. Loaded on its own (it brings the chat stores); shown while the studio is on or chats
 * are saved, so it never hides history that is still there.
 */
export default function ChatHistoryBlock() {
  const trialOn = useStudioTrial();
  const studioRuns = useChat((s) => s.run !== undefined);
  const panelRuns = usePaperChat((s) => s.run !== undefined);
  const running = studioRuns || panelRuns;
  const [count, setCount] = useState<number>();
  const [done, setDone] = useState(false);
  // Counted when the block is shown and after each delete; the confirm shows this number.
  const [seen, setSeen] = useState(() => savedChatCount());
  if (!trialOn && seen === 0 && !done) return null;
  return (
    <ChatHistoryView
      saved={seen}
      confirming={count}
      running={running}
      done={done}
      topics={trialKitAvailable()}
      onAsk={() => {
        setDone(false);
        setCount(savedChatCount());
      }}
      onCancel={() => setCount(undefined)}
      onDelete={() => {
        useChat.getState().clearAll();
        usePaperChat.getState().clearAll();
        setCount(undefined);
        setSeen(0);
        setDone(true);
      }}
    />
  );
}

export function ChatHistoryView({
  saved,
  confirming,
  running,
  done,
  topics = false,
  onAsk,
  onCancel,
  onDelete,
}: {
  saved: number;
  /** The count shown in the confirm; undefined while not asking. */
  confirming?: number;
  running: boolean;
  done: boolean;
  /** This build has the DRQ tab, whose topics these buttons leave alone (k-1078). */
  topics?: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const m = useMessages(AI_SECTION_MESSAGES);
  return (
    <SettingsGroup id="settings-ai-chat-history" title={m.chatHistoryHeading} description={m.chatHistoryBody}>
      <div className="space-y-2" data-chat-history>
        {confirming === undefined ? (
          <button
            type="button"
            onClick={onAsk}
            disabled={running || saved === 0}
            className="min-h-11 cursor-pointer rounded-lg border border-line px-3 text-xs font-medium text-danger hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50"
            data-chat-history-delete
          >
            {m.chatHistoryDelete}
          </button>
        ) : (
          <div className="rounded-lg border border-line p-3" role="alertdialog" aria-label={m.chatHistoryDelete} data-chat-history-confirm>
            <p className="text-xs text-ink">{m.chatHistoryAsk(confirming)}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={onDelete} disabled={running} className="min-h-11 cursor-pointer rounded-md bg-danger px-3 text-xs text-white disabled:opacity-50" data-chat-history-go>
                {m.chatHistoryGo(confirming)}
              </button>
              <button type="button" onClick={onCancel} className="min-h-11 cursor-pointer rounded-md px-3 text-xs text-ink-muted hover:bg-surface-hover hover:text-ink">
                {m.chatHistoryCancel}
              </button>
            </div>
          </div>
        )}
        {topics && <p className="text-xs text-ink-muted">{m.chatHistoryTopics}</p>}
        {running && <p className="text-xs text-ink-muted">{m.chatHistoryBusy}</p>}
        {!running && saved === 0 && !done && <p className="text-xs text-ink-muted">{m.chatHistoryNone}</p>}
        {done && <p className="text-xs text-ink-muted" role="status">{m.chatHistoryDone}</p>}
      </div>
    </SettingsGroup>
  );
}
