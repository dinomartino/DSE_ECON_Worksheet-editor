import { create } from 'zustand';
import { aiErrorInfo } from '@/ai/errors';
import { isAiError, type AiErrorInfo } from '@/ai/types';
import { PAPER_NAME } from '@/generate/prompt';
import { recipeFor } from '@/generate/recipe';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import type { Worksheet } from '@/model/types';
import {
  applyDraft,
  applyModify,
  baselineOf,
  draftOnce,
  modifyOnce,
  readChatQuestion,
  type ChatAsk,
  type ChatDeps,
  type ChatExchange,
  type ChatMode,
  type ChatProposal,
  type ChatQuestion,
  type ChatResult,
  type DraftSetting,
} from '@/questionChat';
import { readAiStatus } from '@/settings/aiSettings';
import { useAppDialogs } from '@/store/appDialogs';
import { useWorksheetStore } from '@/store/worksheetStore';
import { QUESTION_CHAT_MESSAGES } from './messages';

/**
 * The one question chat at a time (u-x2xl), shared by its doors (the ✦ AI menu's Draft this
 * question / Modify this question rows, from a question's ✦ AI chip, the toolbar, ⌘J, ⌘K).
 * Every reply is a proposal for the same question; only the newest can be accepted, and a new
 * message refines it. Accept is one commit with Undo; nothing is written without it. After an
 * accept the chat goes on as Modify, on the question as it now stands.
 */

export type Outcome = 'open' | 'accepted' | 'discarded' | 'stale' | 'replaced';

export interface TeacherTurn {
  id: string;
  who: 'teacher';
  text: string;
}

export interface AiTurn {
  id: string;
  who: 'ai';
  /** Which request answered: Draft writes it whole, Modify edits it. */
  mode: ChatMode;
  /** The teacher's message it answers (Try again sends it again). */
  ask: ChatAsk;
  status: 'working' | 'done' | 'stopped' | 'error';
  result?: ChatResult;
  error?: AiErrorInfo;
  /** The question is no longer on the paper (deleted, or another paper opened). */
  gone?: true;
  /** A proposal's fate; absent until it is one. */
  outcome?: Outcome;
  /** The question as stored when it was sent: Accept writes only while it still reads so. */
  baseline?: string;
  /** The question as Modify read it then: the card shows its texts beside the changes. */
  question?: ChatQuestion;
  undo?: { run(): void; live(): boolean };
}

export type ChatTurn = TeacherTurn | AiTurn;

export interface ChatSession {
  questionId: string;
  worksheetId: string;
  /** The row it was opened from. */
  opened: ChatMode;
  turns: ChatTurn[];
}

/** What the store needs from the app: the AI client and the glossary. Swapped in tests. */
export interface QuestionChatEnv {
  resolve(): Promise<{ ok: true; deps: ChatDeps } | { ok: false; error: AiErrorInfo }>;
}

export const liveQuestionChatEnv: QuestionChatEnv = {
  async resolve() {
    const provider = readAiStatus().provider;
    try {
      const { createRunDeps } = await import('@/translate/deps');
      const resolved = await createRunDeps();
      if (!resolved.ok) return { ok: false, error: aiErrorInfo('notConfigured', resolved.provider) };
      const { client, preset, glossary } = resolved.deps;
      return { ok: true, deps: { client, preset, glossary } };
    } catch {
      return { ok: false, error: aiErrorInfo('notConfigured', provider) };
    }
  },
};

let env: QuestionChatEnv = liveQuestionChatEnv;
/** Test seam. */
export function setQuestionChatEnv(next: QuestionChatEnv | null): void {
  env = next ?? liveQuestionChatEnv;
}

const words = () => resolveMessages(QUESTION_CHAT_MESSAGES, uiLanguage());

/** The selected question as the paper holds it now, labelled in the interface language. */
export function chatQuestionNow(questionId: string): ChatQuestion | null {
  const { worksheet, mode } = useWorksheetStore.getState();
  return readChatQuestion(worksheet, questionId, mode.language, words().questionN);
}

/** The paper's kind, for a draft's register and a long question's usual marks. */
export function draftSetting(ws: Worksheet): DraftSetting & { answerSpace: boolean } {
  const recipe = recipeFor(ws);
  return { paper: PAPER_NAME[recipe.paper], ...(recipe.structured ? { marks: recipe.marks } : {}), answerSpace: recipe.answerSpace };
}

const proposalOf = (turn: ChatTurn | undefined): ChatProposal | undefined =>
  turn?.who === 'ai' && turn.result?.kind === 'proposal' ? turn.result.proposal : undefined;

/** The newest proposal still waiting for Accept or Discard, if any. */
export function pendingTurn(session: ChatSession): AiTurn | undefined {
  for (let i = session.turns.length - 1; i >= 0; i -= 1) {
    const turn = session.turns[i];
    if (turn.who === 'ai' && turn.outcome === 'open' && proposalOf(turn)) return turn;
  }
  return undefined;
}

/** What the next message asks for: refine the waiting proposal, or edit what is there now. */
export function nextMode(session: ChatSession, question: ChatQuestion | null): ChatMode {
  const pending = proposalOf(pendingTurn(session));
  if (pending) return pending.kind;
  const accepted = session.turns.some((t) => t.who === 'ai' && t.outcome === 'accepted');
  const mode = accepted ? 'modify' : session.opened;
  // Nothing to modify yet (an empty question, or one emptied since): write it.
  return mode === 'modify' && !question?.rewrite ? 'draft' : mode;
}

/** The exchanges so far, for the next message's context: the teacher's words and the AI's account. */
export function historyOf(turns: readonly ChatTurn[]): ChatExchange[] {
  const zh = uiLanguage() !== 'en';
  const out: ChatExchange[] = [];
  for (let i = 0; i < turns.length; i += 1) {
    const turn = turns[i];
    const next = turns[i + 1];
    if (turn.who !== 'teacher' || next?.who !== 'ai' || next.status !== 'done' || !next.result || next.result.kind === 'failed') continue;
    const summary = next.result.kind === 'proposal' ? next.result.proposal.summary : next.result.summary;
    const said = zh ? summary.zh || summary.en : summary.en || summary.zh;
    out.push({ teacher: turn.text, ai: said });
  }
  return out;
}

interface Store {
  session: ChatSession | null;
  /** The composer's text, kept while the chat is open. */
  text: string;
  open(questionId: string, mode: ChatMode): void;
  setText(text: string): void;
  /** Sends the composer's text. */
  send(): void;
  /** Sends that turn's message again (a failed or stopped reply, or a stale proposal). */
  retry(turnId: string): void;
  stop(): void;
  accept(turnId: string): void;
  discard(turnId: string): void;
  undo(turnId: string): void;
  close(): void;
}

let controller: AbortController | null = null;
let seq = 0;
const nextId = () => `t${(seq += 1)}`;

export const useQuestionChat = create<Store>((set, get) => {
  const paper = () => useWorksheetStore.getState();

  const patchTurn = (id: string, next: Partial<AiTurn>) =>
    set((s) => (s.session ? { session: { ...s.session, turns: s.session.turns.map((t) => (t.id === id && t.who === 'ai' ? { ...t, ...next } : t)) } } : s));

  /**
   * Undoes the commit just made, only while it is still the latest: judged by the history (as
   * Rewrite question does), so any later edit, Undo or Redo retires it.
   */
  const undoOfLatest = () => {
    const after = paper();
    const depth = after.past.length;
    const id = after.worksheet.id;
    const live = () => {
      const now = useWorksheetStore.getState();
      return now.worksheet.id === id && now.past.length === depth && now.future.length === 0;
    };
    return { live, run: () => void (live() && useWorksheetStore.getState().undo()) };
  };

  async function ask(ask: ChatAsk): Promise<void> {
    const s = get().session;
    if (!s) return;
    const question = chatQuestionNow(s.questionId);
    const turnId = nextId();
    const live = paper().worksheet.questions.find((q) => q.id === s.questionId);
    if (!question || !live) {
      set({ session: { ...s, turns: [...s.turns, { id: turnId, who: 'ai', mode: s.opened, ask, status: 'error', gone: true }] } });
      return;
    }
    const pending = pendingTurn(s);
    const mode = nextMode(s, question);
    const previous = proposalOf(pending);
    const turn: AiTurn = { id: turnId, who: 'ai', mode, ask, status: 'working', baseline: baselineOf(live), question };
    set({ session: { ...s, turns: [...s.turns, turn] } });
    controller?.abort();
    const own = new AbortController();
    controller = own;
    const resolved = await env.resolve();
    if (own.signal.aborted || controller !== own) return;
    if (!resolved.ok) {
      controller = null;
      return patchTurn(turnId, { status: 'error', error: resolved.error });
    }
    let result: ChatResult;
    try {
      if (mode === 'modify' && question.rewrite) {
        result = await modifyOnce(question.rewrite, ask, resolved.deps, own.signal, previous?.kind === 'modify' ? previous : undefined);
      } else {
        result = await draftOnce(question, ask, draftSetting(paper().worksheet), resolved.deps, own.signal, previous?.kind === 'draft' ? previous.draft : undefined);
      }
    } catch (error) {
      if (controller !== own) return;
      controller = null;
      if (own.signal.aborted || (isAiError(error) && error.info.kind === 'cancelled')) return patchTurn(turnId, { status: 'stopped' });
      return patchTurn(turnId, { status: 'error', error: isAiError(error) ? error.info : aiErrorInfo('badOutput', resolved.deps.preset.id) });
    }
    if (controller !== own) return;
    controller = null;
    if (own.signal.aborted) return patchTurn(turnId, { status: 'stopped' });
    // A new proposal takes the waiting one's place: only the newest is ever accepted.
    if (result.kind === 'proposal' && pending?.outcome === 'open') patchTurn(pending.id, { outcome: 'replaced' });
    patchTurn(turnId, { status: 'done', result, ...(result.kind === 'proposal' ? { outcome: 'open' as const } : {}) });
  }

  const busy = () => get().session?.turns.some((t) => t.who === 'ai' && t.status === 'working') ?? false;

  return {
    session: null,
    text: '',

    open(questionId, mode) {
      const store = paper();
      if (store.readOnly || !store.worksheet.questions.some((q) => q.id === questionId)) return;
      controller?.abort();
      controller = null;
      set({ session: { questionId, worksheetId: store.worksheet.id, opened: mode, turns: [] }, text: '' });
    },

    setText: (text) => set({ text }),

    send() {
      const s = get().session;
      const text = get().text.trim();
      if (!s || !text || busy()) return;
      const history = historyOf(s.turns);
      set({ session: { ...s, turns: [...s.turns, { id: nextId(), who: 'teacher', text }] }, text: '' });
      void ask({ message: text, history });
    },

    retry(turnId) {
      const s = get().session;
      if (!s || busy()) return;
      const turn = s.turns.find((t): t is AiTurn => t.id === turnId && t.who === 'ai');
      if (!turn) return;
      if (turn.outcome === 'stale') patchTurn(turnId, { outcome: 'replaced' });
      void ask(turn.ask);
    },

    stop() {
      controller?.abort();
      const s = get().session;
      const working = s?.turns.find((t): t is AiTurn => t.who === 'ai' && t.status === 'working');
      if (working) patchTurn(working.id, { status: 'stopped' });
      controller = null;
    },

    accept(turnId) {
      const s = get().session;
      if (!s) return;
      const turn = s.turns.find((t): t is AiTurn => t.id === turnId && t.who === 'ai');
      const proposal = proposalOf(turn);
      if (!turn || !proposal || turn.outcome !== 'open') return;
      const store = paper();
      if (store.readOnly || store.worksheet.id !== s.worksheetId) return patchTurn(turnId, { outcome: 'stale' });
      const result =
        proposal.kind === 'draft'
          ? applyDraft(store.worksheet, proposal, turn.baseline ?? '', { answerSpace: draftSetting(store.worksheet).answerSpace })
          : applyModify(store.worksheet, proposal);
      if (!result.applied) return patchTurn(turnId, { outcome: 'stale' });
      store.commit(() => result.worksheet);
      const undo = undoOfLatest();
      patchTurn(turnId, { outcome: 'accepted', undo });
      const where = turn.question?.where ?? '';
      useAppDialogs.getState().notify(words().acceptedNotice(where), { label: words().undo, ...undo });
    },

    discard(turnId) {
      const turn = get().session?.turns.find((t): t is AiTurn => t.id === turnId && t.who === 'ai');
      if (turn?.outcome === 'open') patchTurn(turnId, { outcome: 'discarded' });
    },

    undo(turnId) {
      const turn = get().session?.turns.find((t): t is AiTurn => t.id === turnId && t.who === 'ai');
      if (!turn || turn.outcome !== 'accepted' || !turn.undo?.live()) return;
      turn.undo.run();
      // The question reads as it did when this was proposed: it can be accepted again, and a
      // later proposal (made on the accepted version) no longer fits.
      set((st) => {
        if (!st.session) return st;
        const at = st.session.turns.findIndex((t) => t.id === turnId);
        const turns = st.session.turns.map((t, i): ChatTurn => {
          if (t.who !== 'ai') return t;
          if (t.id === turnId) return { ...t, outcome: 'open', undo: undefined };
          return i > at && t.outcome === 'open' ? { ...t, outcome: 'stale' } : t;
        });
        return { session: { ...st.session, turns } };
      });
    },

    close() {
      controller?.abort();
      controller = null;
      set({ session: null, text: '' });
    },
  };
});

/** What every door calls: the chat for this question (the store reads the paper itself). */
export function openQuestionChat(questionId: string, mode: ChatMode): void {
  useQuestionChat.getState().open(questionId, mode);
}
