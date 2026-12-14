import { create } from 'zustand';
import { aiErrorInfo } from '@/ai/errors';
import { rewriteJob, type CreditJob } from '@/ai/credits';
import type { AiErrorInfo } from '@/ai/types';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { collectTexts } from '@/model/textWalk';
import type { Side } from '@/model/textSlots';
import type { Worksheet } from '@/model/types';
import { applyRewrite, questionText, rewriteQuestions, runRewrite, type RewriteChange, type RewriteDeps, type RewriteField, type RewriteMode, type RewriteQuestion, type RewriteResult } from '@/rewrite';
import { readAiStatus } from '@/settings/aiSettings';
import { useAppDialogs } from '@/store/appDialogs';
import { nextStamp, timelineAnchor, useQuestionChat, type ChatSession } from '@/components/questionChat/chatStore';
import { useWorksheetStore } from '@/store/worksheetStore';
import { REWRITE_MESSAGES } from './messages';

/**
 * The one ✦ Rewrite selected questions at a time (k-0687), shared by its doors (the ✦ AI menu
 * from the toolbar, ⌘J, the page's right-click): which questions, how (Change the focus /
 * Reword), the run, and each question's proposal beside its original with Accept (one commit,
 * Undo), Try again and Keep original. Nothing is written without Accept.
 *
 * Since k-0827 step 4 it runs in the ✦ Write chat, not a dialog: the questions are the
 * composer's attached chip (`studio/panel/AttachedComposer.tsx`), each run a thread in the timeline
 * (`studio/panel/RewriteThread.tsx`) at its `anchor`; a run replaced by the next request or
 * closed stays there (`past`, in memory only, without buttons). One target at a time: opening a
 * question's Draft / Modify ends this, and opening this ends that.
 */

export type EntryStatus = 'open' | 'accepted' | 'kept' | 'stale';

export interface ReviewEntry {
  questionId: string;
  where: string;
  /** MC or long, and every text as it was sent: the review shows the whole question. */
  mc: boolean;
  fields: RewriteField[];
  sides: Side[];
  result: RewriteResult | { kind: 'stopped'; questionId: string };
  status: EntryStatus;
  /** Accepted: undoes that commit while it is still the latest. */
  undo?: { run(): void; live(): boolean };
  /** Try again on this one question is running. */
  busy?: boolean;
}

export type RewriteState =
  | { phase: 'idle' }
  | { phase: 'ask'; ids: string[] }
  | { phase: 'running'; ids: string[]; done: number; total: number }
  | { phase: 'review'; ids: string[]; entries: ReviewEntry[] }
  | { phase: 'error'; ids: string[]; error: AiErrorInfo };

/** What a run was asked: the teacher's turn in the timeline. */
export interface RewriteRequest {
  mode: RewriteMode;
  focus: string;
}

/** A run that was replaced by the next request or closed (k-0827 step 4): on screen, never acted on again. */
export interface PastRewrite {
  key: string;
  paper: string;
  ids: string[];
  request: RewriteRequest;
  entries?: ReviewEntry[];
  error?: AiErrorInfo;
  anchor?: ChatSession['anchor'];
  stamp: number;
}

/** How many past runs the timeline keeps on screen. */
export const MAX_PAST_REWRITES = 12;

/** What the store needs from the app: the AI client and the glossary. Swapped in tests. */
export interface RewriteEnv {
  resolve(): Promise<{ ok: true; deps: RewriteDeps } | { ok: false; error: AiErrorInfo }>;
}

export const liveRewriteEnv: RewriteEnv = {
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

let env: RewriteEnv = liveRewriteEnv;
/** Test seam. */
export function setRewriteEnv(next: RewriteEnv | null): void {
  env = next ?? liveRewriteEnv;
}

const words = () => resolveMessages(REWRITE_MESSAGES, uiLanguage());
const questionN = (n: number) => (uiLanguage() === 'en' ? `Question ${n}` : `第 ${n} 題`);

/** The questions as the paper holds them now. */
export function questionsFor(ws: Worksheet, ids: readonly string[]): RewriteQuestion[] {
  return ids.length ? rewriteQuestions(ws, { kind: 'questions', ids: [...ids] }, collectTexts(ws), questionN) : [];
}

/** What a run on these questions costs, about. */
export function jobFor(questions: readonly RewriteQuestion[]): CreditJob | null {
  return questions.length ? rewriteJob(questions.map((q) => ({ mc: q.question.type === 'mcq', text: questionText(q) }))) : null;
}

interface Store {
  state: RewriteState;
  mode: RewriteMode;
  focus: string;
  /** The paper the questions are in (the ✦ Write chat shows them only there). */
  paper: string | null;
  /** Bumped each time it opens: the sidebar turns to its ✦ Write tab. */
  opens: number;
  /** Where its threads sit in the timeline, and when it opened (k-0827). */
  anchor?: ChatSession['anchor'];
  stamp: number;
  /** What the current run was asked; absent before the first. */
  request?: RewriteRequest;
  past: PastRewrite[];
  open(ids: readonly string[]): void;
  /** Reword (the chat's quick button): sent at once. */
  reword(): void;
  setMode(mode: RewriteMode): void;
  setFocus(focus: string): void;
  run(): void;
  stop(): void;
  /** Try again: this question, or every one still open. The try not taken goes with it. */
  retry(questionId?: string): void;
  accept(questionId: string): void;
  acceptAll(): void;
  keep(questionId: string): void;
  undo(questionId: string): void;
  /** Back to the ask step, the request kept. */
  back(): void;
  close(): void;
}

let controller: AbortController | null = null;
let runWorksheetId: string | null = null;

const changesOf = (entry: ReviewEntry): RewriteChange[] => (entry.result.kind === 'proposal' ? entry.result.proposal.changes : []);

export const useRewrite = create<Store>((set, get) => {
  const paper = () => useWorksheetStore.getState();

  const patch = (questionId: string, next: Partial<ReviewEntry>) =>
    set((s) =>
      s.state.phase === 'review'
        ? { state: { ...s.state, entries: s.state.entries.map((e) => (e.questionId === questionId ? { ...e, ...next } : e)) } }
        : s,
    );

  async function start(ids: string[], previous: Map<string, RewriteChange[]>, only?: string): Promise<void> {
    const ws = paper().worksheet;
    const questions = questionsFor(ws, only ? [only] : ids);
    if (!questions.length) return set({ state: { phase: 'idle' } });
    controller?.abort();
    const own = new AbortController();
    controller = own;
    runWorksheetId = ws.id;
    if (only) patch(only, { busy: true });
    else set({ state: { phase: 'running', ids, done: 0, total: questions.length } });
    const resolved = await env.resolve();
    if (own.signal.aborted || controller !== own) return;
    if (!resolved.ok) {
      if (only) patch(only, { busy: false });
      return set({ state: { phase: 'error', ids, error: resolved.error } });
    }
    // What this run was asked (the box is cleared once it is sent; Try again asks the same).
    const { mode, focus } = get().request ?? get();
    const run = await runRewrite(
      questions,
      { mode, focus },
      resolved.deps,
      own.signal,
      (done, total) => {
        if (!only && controller === own) set((s) => (s.state.phase === 'running' ? { state: { ...s.state, done, total } } : s));
      },
      previous,
    );
    if (controller !== own) return;
    controller = null;
    if (run.fatal && !run.results.some((r) => r.kind !== 'failed')) {
      if (only) patch(only, { busy: false });
      return set({ state: { phase: 'error', ids, error: run.fatal } });
    }
    const byId = new Map(run.results.map((r) => [r.questionId, r]));
    const fresh = (q: RewriteQuestion): ReviewEntry => ({
      questionId: q.questionId,
      where: q.where,
      mc: q.question.type === 'mcq',
      fields: q.fields,
      sides: q.sides,
      result: byId.get(q.questionId) ?? { kind: 'stopped', questionId: q.questionId },
      status: 'open',
    });
    if (only) {
      const q = questions[0];
      return patch(only, { ...fresh(q), busy: false, undo: undefined });
    }
    set({ state: { phase: 'review', ids, entries: questions.map(fresh) } });
  }

  /** One commit for this entry's changes; false when nothing could be written. */
  function write(entry: ReviewEntry): boolean {
    const store = paper();
    const changes = changesOf(entry);
    if (store.readOnly || store.worksheet.id !== runWorksheetId || !changes.length) return false;
    let applied = 0;
    store.commit((draft) => {
      const result = applyRewrite(draft, changes);
      applied = result.applied;
      return result.worksheet;
    });
    return applied > 0;
  }

  /**
   * Undoes the commit just made, only while it is still the latest: judged by the history,
   * not the document object, which a save may restamp outside history (the origin id, k-0558).
   * Any later edit, Undo or Redo moves the history and retires it.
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

  let pastSeq = 0;
  /** The current run into the timeline's past (a run asked and answered, or failed). */
  const archived = (): PastRewrite[] => {
    const { state, request, past, paper: paperId, anchor, stamp } = get();
    if (!request || !paperId || (state.phase !== 'review' && state.phase !== 'error' && state.phase !== 'running')) return past;
    pastSeq += 1;
    const entries =
      state.phase === 'review'
        ? state.entries.map((e) => {
            const rest: ReviewEntry = { ...e, busy: undefined };
            delete rest.undo;
            return rest;
          })
        : undefined;
    const run: PastRewrite = { key: `r${pastSeq}`, paper: paperId, ids: state.ids, request, stamp, ...(anchor ? { anchor } : {}), ...(entries ? { entries } : {}), ...(state.phase === 'error' ? { error: state.error } : {}) };
    return [...past, run].slice(-MAX_PAST_REWRITES);
  };

  return {
    state: { phase: 'idle' },
    mode: 'focus',
    focus: '',
    paper: null,
    opens: 0,
    stamp: 0,
    past: [],

    open(ids) {
      if (paper().readOnly || !ids.length) return;
      controller?.abort();
      controller = null;
      const past = archived();
      // One target at a time in the ✦ Write chat: a question's Draft / Modify gives way.
      if (useQuestionChat.getState().session) useQuestionChat.getState().close();
      const ws = paper().worksheet.id;
      const anchor = timelineAnchor(ws);
      set((st) => ({ past, state: { phase: 'ask', ids: [...ids] }, paper: ws, request: undefined, focus: '', opens: st.opens + 1, stamp: nextStamp(), anchor }));
    },

    reword() {
      set({ mode: 'reword' });
      get().run();
    },
    setMode: (mode) => set({ mode }),
    setFocus: (focus) => set({ focus }),

    run() {
      const s = get();
      // A new request after a review (k-0827: the chat goes on): the last run stays in the timeline.
      if (s.state.phase !== 'ask' && s.state.phase !== 'error' && s.state.phase !== 'review') return;
      // Try again after an error with nothing new typed: the same request.
      if (s.state.phase === 'error' && s.request && !s.focus.trim()) {
        set({ mode: s.request.mode, focus: s.request.focus });
        return get().run();
      }
      if (s.mode === 'focus' && s.focus.trim().length < 3) return;
      const past = s.state.phase === 'ask' ? s.past : archived();
      const anchor = s.state.phase === 'ask' ? s.anchor : timelineAnchor(s.paper ?? paper().worksheet.id);
      set({ past, request: { mode: s.mode, focus: s.mode === 'focus' ? s.focus.trim() : '' }, ...(s.mode === 'focus' ? { focus: '' } : {}), anchor, stamp: s.state.phase === 'ask' ? s.stamp : nextStamp() });
      void start(s.state.ids, new Map());
    },

    stop() {
      controller?.abort();
    },

    retry(questionId) {
      const s = get().state;
      if (s.phase !== 'review') return;
      const open = s.entries.filter((e) => e.status === 'open' || e.status === 'stale');
      const previous = new Map(open.map((e) => [e.questionId, changesOf(e)]));
      if (questionId) return void start(s.ids, previous, questionId);
      const ids = open.map((e) => e.questionId);
      if (ids.length) void start(ids, previous);
    },

    accept(questionId) {
      const s = get().state;
      if (s.phase !== 'review') return;
      const entry = s.entries.find((e) => e.questionId === questionId);
      if (!entry || entry.status !== 'open') return;
      if (!write(entry)) return patch(questionId, { status: 'stale' });
      const undo = undoOfLatest();
      patch(questionId, { status: 'accepted', undo });
      useAppDialogs.getState().notify(words().acceptedNotice(entry.where), { label: words().undo, ...undo });
    },

    acceptAll() {
      const s = get().state;
      if (s.phase !== 'review') return;
      const open = s.entries.filter((e) => e.status === 'open' && changesOf(e).length);
      if (!open.length) return;
      const store = paper();
      if (store.readOnly || store.worksheet.id !== runWorksheetId) return;
      // One commit, one Undo, for every question accepted here.
      const written = new Set<string>();
      store.commit((draft) => {
        let ws = draft;
        for (const e of open) {
          const result = applyRewrite(ws, changesOf(e));
          if (result.applied) written.add(e.questionId);
          ws = result.worksheet;
        }
        return ws;
      });
      if (!written.size) return;
      const undo = undoOfLatest();
      set((st) =>
        st.state.phase === 'review'
          ? { state: { ...st.state, entries: st.state.entries.map((e) => (written.has(e.questionId) ? { ...e, status: 'accepted', undo } : open.some((o) => o.questionId === e.questionId) ? { ...e, status: 'stale' } : e)) } }
          : st,
      );
      const only = open.find((e) => written.has(e.questionId))!;
      useAppDialogs.getState().notify(written.size === 1 ? words().acceptedNotice(only.where) : words().acceptedMany(written.size), { label: words().undo, ...undo });
    },

    keep: (questionId) => patch(questionId, { status: 'kept' }),

    undo(questionId) {
      const s = get().state;
      if (s.phase !== 'review') return;
      const entry = s.entries.find((e) => e.questionId === questionId);
      if (!entry?.undo?.live()) return;
      entry.undo.run();
      // Accept all's one Undo reopens every question it wrote.
      const shared = entry.undo;
      set((st) =>
        st.state.phase === 'review'
          ? { state: { ...st.state, entries: st.state.entries.map((e) => (e.undo === shared ? { ...e, status: 'open', undo: undefined } : e)) } }
          : st,
      );
    },

    back() {
      const s = get().state;
      if (s.phase === 'review' || s.phase === 'error') set({ state: { phase: 'ask', ids: s.ids } });
    },

    close() {
      controller?.abort();
      controller = null;
      set({ past: archived(), state: { phase: 'idle' }, request: undefined });
    },
  };
});

// A question's Draft / Modify opening ends a rewrite (k-0827: one target at a time).
useQuestionChat.subscribe((s, prev) => {
  if (s.paneOpens !== prev.paneOpens && s.session && useRewrite.getState().state.phase !== 'idle') useRewrite.getState().close();
});

/** The rewrite shown in this paper's ✦ Write chat, if any. */
export const rewriteHere = (s: Pick<Store, 'state' | 'paper'>, worksheetId: string): boolean => s.state.phase !== 'idle' && s.paper === worksheetId;

/** What every door calls: these questions as the ✦ Write chat's target (the store reads the paper itself). */
export function openRewrite(ids: readonly string[]): void {
  useRewrite.getState().open(ids);
}
