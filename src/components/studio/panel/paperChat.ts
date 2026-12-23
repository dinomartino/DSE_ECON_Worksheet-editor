import { aiLongAnswerSpace } from '@/generate/recipe';
import { drqBuild } from '@/drqDraft';
import { draftBuild } from '@/lqDraft/build';
import type { QuestionBuild } from '@/store/worksheetStore';
import { buildsOf, insertIntoOpenPaper, type InsertResult } from '@/questionStudio/deliver';
import { liveEnv, useTrialLog } from '@/questionStudio/live';
import { liveTrace } from '../review/live';
import { MINE } from '@/questionStudio/trialLog';
import { flowOf } from '@/model/flow';
import { contentWidth, pageSetupOf } from '@/model/page';
import { chatQuestionNow, savedTurns, setSessionAnchor, useQuestionChat, type PastSession } from '@/components/questionChat/chatStore';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { useRewrite, type PastRewrite } from '@/components/rewrite/rewriteStore';
import { useWorksheetStore } from '@/store/worksheetStore';
import { localChatStorage, PAPER_CHATS_KEY } from '../chat/chatStorage';
import { createChatStore } from '../chat/chatStore';
import { drqShown, drqsOf, type Chat, type SavedThread } from '../chat/chatTypes';
import { liveEngine } from '../chat/engine';
import { longAcceptable } from '../chat/longChat';
import { liveLongEngine } from '../chat/longEngine';
import { drqAcceptable } from '../chat/drqChat';
import { liveDrqEngine } from '../chat/drqEngine';
import { DRQ_CHAT } from '../drq/flag';
import { acceptable } from './ghosts';
import { WRITE_PANEL_MESSAGES } from './panel.messages';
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
  ...(DRQ_CHAT ? { drq: liveDrqEngine } : {}),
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

/** The paper's chat a thread with no anchor belongs to: the open one if it is that paper's, else its newest. */
function chatFor(worksheetId: string): string | undefined {
  const s = usePaperChat.getState();
  const open = s.chats.find((c) => c.id === s.activeId);
  if (open?.paper === worksheetId) return open.id;
  return s.chats.filter((c) => c.paper === worksheetId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]?.id;
}

const threadWords = () => resolveMessages(WRITE_PANEL_MESSAGES, uiLanguage());

/** A closed question chat, kept where it opened (k-0876 step 1). */
export function keepQuestionThread(p: PastSession): void {
  const chatId = p.anchor?.chatId ?? chatFor(p.worksheetId);
  if (!chatId) return;
  const { key: _key, anchor, stamp: _stamp, ...rest } = p;
  void _key;
  void _stamp;
  const thread: SavedThread = { kind: 'question', ...rest, turns: savedTurns(rest.turns) };
  const where = [...p.turns].reverse().find((t): t is Extract<typeof t, { who: 'ai' }> => t.who === 'ai' && t.question !== undefined)?.question?.where ?? chatQuestionNow(p.questionId)?.where ?? '';
  const accepted = p.turns.some((t) => t.who === 'ai' && t.outcome === 'accepted');
  usePaperChat.getState().keepThread(chatId, anchor?.chatId === chatId ? anchor.after : undefined, thread, threadWords().threadQuestion(where, accepted));
}

/** A rewrite run that was replaced or closed, kept where it opened (k-0876 step 1). */
export function keepRewriteThread(r: PastRewrite): void {
  const chatId = r.anchor?.chatId ?? chatFor(r.paper);
  if (!chatId) return;
  // An entry's Undo only works in the session that made it: the kept one is history.
  const entries = r.entries?.map(({ undo: _undo, busy: _busy, ...entry }) => (void _undo, void _busy, entry));
  const thread: SavedThread = { kind: 'rewrite', paper: r.paper, ids: r.ids, request: r.request, ...(entries ? { entries } : {}), ...(r.error ? { error: r.error } : {}), ...(r.spent ? { spent: r.spent } : {}), ...(r.grounded ? { grounded: r.grounded } : {}) };
  const accepted = (r.entries ?? []).filter((e) => e.status === 'accepted').length;
  usePaperChat.getState().keepThread(chatId, r.anchor?.chatId === chatId ? r.anchor.after : undefined, thread, threadWords().threadRewrite(r.ids.length, accepted));
}

// Every thread the question and rewrite stores close goes into the chat it opened in, once.
const kept = new Set<string>();
useQuestionChat.subscribe((s, prev) => {
  if (s.past === prev.past) return;
  for (const p of s.past) if (!prev.past.includes(p) && !kept.has(`q:${p.key}`)) {
    kept.add(`q:${p.key}`);
    keepQuestionThread(p);
  }
});
useRewrite.subscribe((s, prev) => {
  if (s.past === prev.past) return;
  for (const r of s.past) if (!prev.past.includes(r) && !kept.has(`r:${r.key}`)) {
    kept.add(`r:${r.key}`);
    keepRewriteThread(r);
  }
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
  // k-0969: an AI-drafted LQ gets lines from its marks on every paper but a Paper 1.
  const answerSpace = aiLongAnswerSpace(useWorksheetStore.getState().worksheet);
  const entries: { id: string; no: number; build: QuestionBuild }[] = [
    ...chat.drafts.filter((d) => wanted.has(d.id) && acceptable(d)).map((d) => ({ id: d.id, no: d.no, build: buildsOf([d.entry])[0] })),
    ...(chat.longDrafts ?? []).filter((d) => wanted.has(d.id) && longAcceptable(d)).map((d) => ({ id: d.id, no: d.no, build: draftBuild(d.draft, { keyPoint: d.keyPoints[0], ...(d.topic ? { topic: d.topic } : {}), answerSpace }) })),
    ...drqsOf(chat).flatMap((d) => (wanted.has(d.id) && drqAcceptable(d) ? [{ id: d.id, no: d.no, build: drqBuild(drqShown(d)!.draft, { answerSpace, contentWidthTwips: contentWidth(pageSetupOf(useWorksheetStore.getState().worksheet)) }) }] : [])),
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
 * ⚙ New questions for this paper's chat (k-0827; k-0876 step 4, decision 4a): pinned to MC or
 * LQ, or `undefined` = Auto (the plan reads it from the words, the section at the cursor and the
 * references). References of either kind stay (u-hojd: a teacher drafting an LQ may follow MC
 * references and the other way round; each reaches the AI in its own shape).
 */
export function setChatKind(kind: 'mc' | 'lq' | undefined): void {
  if (activePaperChat().settings.kind !== kind) usePaperChat.getState().setSettings({ kind });
}

/**
 * ✦ AI → Draft an LQ… (k-0827): this paper's chat on LQ, and the ✦ Write tab opened on it. An
 * open Draft / Modify this question or Rewrite selected questions gives the target chip back to
 * ＋ New (its turns stay in the timeline).
 */
export function openLongChat(): void {
  closeTargets();
  const paper = useWorksheetStore.getState().worksheet.id;
  usePaperChat.getState().openPaper(paper);
  setChatKind('lq');
  useWritePanel.getState().requestOpen();
}

/** An open question chat or rewrite run is closed: it goes into the chat's timeline where it opened (k-0876). */
export function closeTargets(): void {
  if (useQuestionChat.getState().session) useQuestionChat.getState().close();
  if (useRewrite.getState().state.phase !== 'idle') useRewrite.getState().close();
}

/** ＋ New chat (k-0876 step 1): what is open goes into this chat first, then a blank chat for the paper. */
export function startNewChat(): void {
  closeTargets();
  usePaperChat.getState().newChat();
}

/** A chat from History made the open one again (k-0876 step 1), after what is open now is kept in this one. */
export function reopenChat(id: string): void {
  closeTargets();
  usePaperChat.getState().openChat(id);
}
