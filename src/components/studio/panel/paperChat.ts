import { recipeFor } from '@/generate/recipe';
import { draftBuild } from '@/lqDraft/build';
import type { QuestionBuild } from '@/store/worksheetStore';
import { buildsOf, insertIntoOpenPaper, type InsertResult } from '@/questionStudio/deliver';
import { liveEnv, useTrialLog } from '@/questionStudio/live';
import { liveTrace } from '../review/live';
import { MINE } from '@/questionStudio/trialLog';
import { flowOf } from '@/model/flow';
import { setSessionAnchor, useQuestionChat } from '@/components/questionChat/chatStore';
import { useRewrite } from '@/components/rewrite/rewriteStore';
import { useWorksheetStore } from '@/store/worksheetStore';
import { localChatStorage, PAPER_CHATS_KEY } from '../chat/chatStorage';
import { createChatStore } from '../chat/chatStore';
import type { Chat } from '../chat/chatTypes';
import { liveEngine } from '../chat/engine';
import { longAcceptable } from '../chat/longChat';
import { liveLongEngine } from '../chat/longEngine';
import { acceptable } from './ghosts';
import { useWritePanel } from './writePanelState';

export { acceptable, useWritePanel };

/**
 * The editor's ✦ Write panel (k-0516 package B): the studio's chat, docked beside the paper it
 * writes for. Its own store and its own saved list (`PAPER_CHATS_KEY`), each chat naming its
 * paper, so the studio's Chats ▾ and the panel never trade places. The drafts are written in
 * the paper's language and shown on the page where Accept will put them (`ghosts.ts`).
 */
export const usePaperChat = createChatStore({
  env: liveEnv,
  engine: liveEngine,
  storage: localChatStorage(undefined, PAPER_CHATS_KEY),
  language: () => useWorksheetStore.getState().mode.language,
  onRun: (info) => useTrialLog.getState().record({ label: MINE, ...info }),
  trace: liveTrace,
  long: liveLongEngine,
});

export const activePaperChat = (): Chat => {
  const s = usePaperChat.getState();
  return s.chats.find((c) => c.id === s.activeId) ?? s.chats[0];
};

// Draft / Modify this question run in the same ✦ Write chat (k-0827 step 3): each sits in the
// timeline after the paper chat's turns as they were when it opened.
setSessionAnchor((worksheetId) => {
  const s = usePaperChat.getState();
  const chat = s.chats.find((c) => c.id === s.activeId);
  return chat && chat.paper === worksheetId ? { chatId: chat.id, after: chat.turns.length } : undefined;
});


/**
 * These drafts into the open paper at its insert anchor (the cursor), in draft order, one
 * commit and one ⌘Z (`insertIntoOpenPaper`). Only the paper the chat writes for.
 */
export function acceptDrafts(ids: readonly string[]): InsertResult {
  const chat = activePaperChat();
  if (chat.paper !== useWorksheetStore.getState().worksheet.id) return { ok: false, reason: 'otherDocument' };
  const wanted = new Set(ids);
  // MC drafts and long questions (k-0827) alike, in draft order.
  const answerSpace = recipeFor(useWorksheetStore.getState().worksheet).answerSpace;
  const entries: { id: string; no: number; build: QuestionBuild }[] = [
    ...chat.drafts.filter((d) => wanted.has(d.id) && acceptable(d)).map((d) => ({ id: d.id, no: d.no, build: buildsOf([d.entry])[0] })),
    ...(chat.longDrafts ?? []).filter((d) => wanted.has(d.id) && longAcceptable(d)).map((d) => ({ id: d.id, no: d.no, build: draftBuild(d.draft, { keyPoint: d.keyPoints[0], answerSpace }) })),
  ]
    .filter((e) => e.build !== undefined)
    .sort((a, b) => a.no - b.no);
  // Where they went, so an undo can put the cursor back there with the drafts.
  const after = useWorksheetStore.getState().insertAnchorId;
  const result = insertIntoOpenPaper(entries.map((e) => e.build));
  if (!result.ok) return result;
  // The cursor stays after what went in (the first is selected), so the drafts left follow it.
  const last = result.ids[result.ids.length - 1];
  if (last) useWorksheetStore.getState().setInsertAnchor(last);
  usePaperChat.getState().delivered(entries.map((d) => d.id));
  const placed = { ...useWritePanel.getState().placed };
  entries.forEach((d, i) => {
    if (result.ids[i]) placed[d.id] = { paper: chat.paper as string, question: result.ids[i], ...(after ? { after } : {}) };
  });
  useWritePanel.setState({ placed });
  return result;
}

/**
 * Accepted drafts whose question is no longer in `paper` (⌘Z, or deleted) go back on the
 * page as drafts. Returns the draft ids it reopened.
 */
export function reopenUndone(paper: string, questionIds: ReadonlySet<string>): string[] {
  const { placed } = useWritePanel.getState();
  const gone = Object.entries(placed)
    .filter(([, at]) => at.paper === paper && !questionIds.has(at.question))
    .map(([d]) => d);
  if (gone.length === 0) return [];
  usePaperChat.getState().undelivered(gone);
  // The undo also took the cursor (it was on the question that went): back where the drafts were written.
  const editor = useWorksheetStore.getState();
  const after = placed[gone[0]].after;
  if (after && editor.insertAnchorId === undefined && editor.worksheet.id === paper && flowOf(editor.worksheet).some((item) => item.id === after)) editor.setInsertAnchor(after);
  const next = { ...placed };
  for (const id of gone) delete next[id];
  useWritePanel.setState({ placed: next });
  return gone;
}

/**
 * MC or LQ for this paper's chat (k-0827): one request writes one kind, so references of the
 * other kind are set aside (taken out of the composer). Returns how many were.
 */
export function setChatKind(kind: 'mc' | 'lq'): number {
  const store = usePaperChat.getState();
  const chat = activePaperChat();
  const other = kind === 'lq' ? chat.refs.filter((r) => r.who === 'you').map((r) => r.source.id) : (chat.longRefs ?? []).map((r) => r.example.id);
  for (const id of other) store.removeReference(id);
  if ((chat.settings.kind ?? 'mc') !== kind) store.setSettings({ kind });
  return other.length;
}

/**
 * ✦ AI → Draft an LQ… (k-0827): this paper's chat on LQ, and the ✦ Write tab opened on it. An
 * open Draft / Modify this question or Rewrite selected questions gives the target chip back to
 * ＋ New (its turns stay in the timeline).
 */
export function openLongChat(): void {
  if (useQuestionChat.getState().session) useQuestionChat.getState().close();
  if (useRewrite.getState().state.phase !== 'idle') useRewrite.getState().close();
  const paper = useWorksheetStore.getState().worksheet.id;
  usePaperChat.getState().openPaper(paper);
  setChatKind('lq');
  useWritePanel.getState().requestOpen();
}
