import { create } from 'zustand';
import { aiErrorInfo } from '@/ai/errors';
import { groundAll, groundingTally } from '@/ai/grounding';
import type { AiErrorInfo, GroundLabels } from '@/ai/types';
import { recipeFor, sidesFor } from '@/generate/recipe';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { draftBuild, draftLongQuestion, findExamples, type DraftNote, type LqBank, type LqDraft, type LqDraftDeps, type LqExample, type OwnPapers } from '@/lqDraft';
import type { Side } from '@/model/textSlots';
import type { CorpusIndex } from '@/questionStudio/nearCopy';
import { usePastPaperBank } from '@/pastpapers/bank';
import { pickKeyPoints, type KeyPick } from '@/questionStudio/pick';
import { readAiStatus } from '@/settings/aiSettings';
import { notesClient, notesWanted } from '@/settings/grounding';
import { lookupCode } from '@/syllabus';
import { useAppDialogs } from '@/store/appDialogs';
import { useWorksheetStore } from '@/store/worksheetStore';
import { LQ_DRAFT_MESSAGES } from './messages';

/**
 * The one ✦ Draft a long question at a time (k-0797): what the teacher asks (their words and,
 * if they like, a total), then three steps shown as they run: the AI picks the key point (u-lm1c:
 * no topic picker; Change afterwards), real long questions on it are found (the Past paper bank's
 * and the teacher's own, u-qjry), and one request writes the question. The draft is shown as it
 * will print (Teacher version, scheme under each part) with its notes, then Add (one commit,
 * selected, Undo while it is still the latest), Try again (another question, the last one sent so
 * it differs) or Change the request. Nothing reaches the paper without Add.
 */

export type Step = 'pick' | 'examples' | 'write';

export interface Review {
  draft: LqDraft;
  notes: DraftNote[];
  model: string;
  /** Notes grounding (k-0806): how many of Mentor's note passages the draft was written with; absent = none. */
  grounded?: number;
  /** Added: undoes that commit while it is still the latest. */
  added?: { questionId: string; undo: { run(): void; live(): boolean } };
}

export type LqDraftState =
  | { phase: 'idle' }
  | { phase: 'ask' }
  | { phase: 'running'; step: Step }
  | { phase: 'review'; review: Review }
  /** The reply could not be built (no parts, empty text): said, with Try again. */
  | { phase: 'failed'; fails: string[] }
  | { phase: 'error'; error: AiErrorInfo };

/** What the store needs from the app: the AI client, the bank, the teacher's papers, the near-copy corpus. Swapped in tests. */
export interface LqDraftEnv {
  resolve(): Promise<{ ok: true; deps: LqDraftDeps } | { ok: false; error: AiErrorInfo }>;
  bank: LqBank;
  own: OwnPapers;
  corpus(): Promise<CorpusIndex | null>;
}

export const liveLqDraftEnv: LqDraftEnv = {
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
  bank: {
    open: () => usePastPaperBank.getState().open(),
    lq: () => usePastPaperBank.getState().manifest?.lq,
    items: async (topicId) => {
      const state = await usePastPaperBank.getState().topic(topicId);
      return state?.state === 'ready' ? state.data.items : undefined;
    },
  },
  own: {
    rows: async () => (await import('@/library/useBank')).bankRowsNow(),
    load: async (docId) => (await import('@/storage')).worksheetStore.load(docId),
  },
  async corpus() {
    try {
      const [{ studioCorpus }, { bankRowsNow }] = await Promise.all([import('@/questionStudio/corpus'), import('@/library/useBank')]);
      return studioCorpus(usePastPaperBank.getState().manifest?.lq?.search, await bankRowsNow()).index;
    } catch {
      return null;
    }
  },
};

let env: LqDraftEnv = liveLqDraftEnv;
/** Test seam. */
export function setLqDraftEnv(next: LqDraftEnv | null): void {
  env = next ?? liveLqDraftEnv;
}

const words = () => resolveMessages(LQ_DRAFT_MESSAGES, uiLanguage());

interface Store {
  state: LqDraftState;
  /** What the teacher typed. */
  text: string;
  /** The total asked; undefined = Any. */
  marks?: number;
  /** The key point(s): the AI's pick, or the teacher's change. */
  picks: KeyPick[];
  pickedBy: 'ai' | 'you';
  /** The key point changed since the examples were found: Try again finds them again. */
  examplesStale: boolean;
  /** The real long questions the draft was written like. */
  examples: LqExample[];
  /** The sides the draft is written in (the paper's, when the run started). */
  sides: Side[];
  open(): void;
  close(): void;
  /** Back to the request, keeping what was typed. */
  back(): void;
  setText(text: string): void;
  setMarks(marks: number | undefined): void;
  /** Pick, find, write. */
  run(): Promise<void>;
  /** Another question on the same key point, the last one sent so it differs. */
  tryAgain(): Promise<void>;
  /**
   * The teacher's own key point (the studio's Change: "changing it rewrites nothing until you
   * ask"): kept for Try again, which finds real questions on it and writes again; no new pick.
   */
  changePick(code: string): void;
  /** The draft into the paper, after the insert anchor, as one commit. */
  add(): void;
  /** Undo the Add while it is still the latest commit. */
  undo(): void;
  stop(): void;
}

let controller: AbortController | null = null;

/** What the write step asks Mentor's notes with (k-0806): the teacher's words and the key points, named. */
export function writeGrounding(text: string, keyPoints: readonly string[]): { query: string; keyPoints: string[] } | null {
  const codes = keyPoints.flatMap((code) => {
    const hit = lookupCode(code);
    return hit ? [hit.keyPoint] : [];
  });
  const query = [text.trim(), ...codes.map((k) => k.en)].filter(Boolean).join('\n');
  return query ? { query, keyPoints: codes.map((k) => k.code).slice(0, 4) } : null;
}

export const useLqDraft = create<Store>((set, get) => {
  const fresh = () => {
    controller?.abort();
    controller = new AbortController();
    return controller.signal;
  };

  /** Steps 2 and 3 (and 1 when `pick`), on the current request. */
  const go = async (opts: { pick: boolean; previous?: LqDraft }) => {
    const signal = fresh();
    const resolved = await env.resolve();
    if (signal.aborted) return;
    if (!resolved.ok) return set({ state: { phase: 'error', error: resolved.error } });
    const { deps } = resolved;
    const { text, marks } = get();
    const sides = sidesFor(useWorksheetStore.getState().mode.language);
    set({ sides });

    let picks = get().picks;
    if (opts.pick) {
      set({ state: { phase: 'running', step: 'pick' } });
      // Notes grounding (k-0806): Mentor's closest key points lead the pick's list, where the account
      // may and "Use my notes" is on (k-0812); off, no `/ai/ground` call at all.
      const labels = notesWanted() ? await groundAll(deps.client, [{ key: 'request', text }], 'studio.pick', signal) : new Map<string, GroundLabels>();
      if (signal.aborted) return;
      const hints = (labels.get('request')?.keyPoints ?? []).map((k) => k.code);
      const picked = await pickKeyPoints({ text, examples: [], ...(hints.length ? { hints } : {}) }, deps, signal);
      if (signal.aborted) return;
      if (!picked.ok) return set({ state: { phase: 'error', error: picked.error } });
      picks = picked.picks;
      set({ picks, pickedBy: 'ai' });
    }
    const keyPoints = picks.map((p) => p.code);

    let examples = get().examples;
    if (!opts.previous || get().examplesStale) {
      set({ state: { phase: 'running', step: 'examples' } });
      examples = await findExamples({ bank: env.bank, own: env.own }, keyPoints, marks, { signal });
      if (signal.aborted) return;
      set({ examples, examplesStale: false });
    }

    set({ state: { phase: 'running', step: 'write' } });
    const corpus = await env.corpus();
    const tally = groundingTally();
    const writer = { ...deps, client: notesClient(deps.client, writeGrounding(text, keyPoints), tally.seen) };
    const out = await draftLongQuestion({ text, marks, keyPoints, sides, examples, ...(opts.previous ? { previous: opts.previous } : {}) }, writer, { corpus }, signal);
    if (signal.aborted) return;
    const grounded = tally.passages();
    if (out.ok) return set({ state: { phase: 'review', review: { draft: out.draft, notes: out.notes, model: out.model, ...(grounded > 0 ? { grounded } : {}) } } });
    if ('fails' in out) return set({ state: { phase: 'failed', fails: out.fails } });
    set({ state: { phase: 'error', error: out.error } });
  };

  return {
    state: { phase: 'idle' },
    text: '',
    marks: undefined,
    picks: [],
    pickedBy: 'ai',
    examplesStale: false,
    examples: [],
    sides: ['en'],
    open() {
      controller?.abort();
      set({ state: { phase: 'ask' } });
    },
    close() {
      controller?.abort();
      // What was typed is kept for the next open; the draft is not.
      set({ state: { phase: 'idle' }, picks: [], examples: [] });
    },
    back() {
      controller?.abort();
      set({ state: { phase: 'ask' } });
    },
    setText(text) {
      set({ text });
    },
    setMarks(marks) {
      set({ marks });
    },
    async run() {
      if (get().text.trim().length < 3) return;
      set({ picks: [], examples: [], examplesStale: false });
      await go({ pick: true });
    },
    async tryAgain() {
      const state = get().state;
      const previous = state.phase === 'review' ? state.review.draft : undefined;
      if (!get().picks.length) return go({ pick: true });
      await go({ pick: false, ...(previous ? { previous } : {}) });
    },
    changePick(code) {
      if (get().picks[0]?.code === code) return;
      set({ picks: [{ code, reason: '', reasonZh: '' }], pickedBy: 'you', examplesStale: true });
    },
    add() {
      const state = get().state;
      if (state.phase !== 'review' || state.review.added) return;
      const store = useWorksheetStore.getState();
      if (store.readOnly) return useAppDialogs.getState().notify(words().readOnly);
      const build = draftBuild(state.review.draft, { keyPoint: get().picks[0]?.code, answerSpace: recipeFor(store.worksheet).answerSpace });
      const report = store.insertQuestionBatch([build], { worksheetId: store.worksheet.id });
      if (!report.ok) return useAppDialogs.getState().notify(words().notAdded);
      const questionId = report.questionIds[0];
      const after = useWorksheetStore.getState();
      const depth = after.past.length;
      const docId = after.worksheet.id;
      const live = () => {
        const now = useWorksheetStore.getState();
        return now.worksheet.id === docId && now.past.length === depth && now.future.length === 0;
      };
      const undo = { live, run: () => void (live() && useWorksheetStore.getState().undo()) };
      if (questionId) useWorksheetStore.getState().select(questionId);
      set({ state: { phase: 'review', review: { ...state.review, added: { questionId, undo } } } });
      useAppDialogs.getState().notify(words().addedNotice, { label: words().undo, ...undo });
    },
    undo() {
      const state = get().state;
      if (state.phase !== 'review' || !state.review.added?.undo.live()) return;
      state.review.added.undo.run();
      const { added: _gone, ...review } = state.review;
      void _gone;
      set({ state: { phase: 'review', review } });
    },
    stop() {
      controller?.abort();
      set({ state: { phase: 'ask' } });
    },
  };
});

/** Open ✦ Draft a long question (its doors: the ✦ AI menu row, once mounted beside k-0796's). */
export function openLqDraft(): void {
  useLqDraft.getState().open();
}
