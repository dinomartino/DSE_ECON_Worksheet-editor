import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { spentClient } from '@/ai/spent';
import type { AiErrorInfo } from '@/ai/types';
import type { LanguageMode } from '@/model/types';
import type { PastPaperItem } from '@/pastpapers/pack';
import { sidesOf, type SheetDraft, type StudioEnv } from '@/questionStudio/session';
import type { Finding, SourceQuestion, StudioDeps, StudioDraft, StudioRequest } from '@/questionStudio/types';
import { computerCard, readCards } from '@/twins/card';
import { inTurn, TWIN_PARALLEL, writeTwin, type TwinVerdict } from '@/twins/run';
import { readTwinSettings, writeTwinSettings } from '@/twins/settings';
import type { ConceptCard, TwinOptions, TwinOriginal } from '@/twins/types';

/**
 * The Twin set tab's state (k-0983, plan § 1): the picked questions in the teacher's order, their
 * concept cards, and each one's twin. Pick → Set up (the cards are read as the teacher arrives,
 * and the set stops there to show them unless "Write straight away next time" is on, u-khma) →
 * Review (twins written two at a time; Accept, Reject, Another) → Build. In memory only: a set
 * lives until the app closes or the teacher clears it (saved sets are phase 3).
 */

/** The most questions in one set (a Paper 1 has 45; more is two sets). */
export const MAX_SET = 40;

export type TwinStep = 'pick' | 'setup' | 'review';
/** `unread` → `reading` → `read` (by the AI) or `computer` (the AI gave none). */
export type CardState = 'unread' | 'reading' | 'read' | 'computer';
export type Decision = 'open' | 'accepted' | 'rejected';

/** One picked question and its twin. */
export interface TwinEntry {
  original: TwinOriginal;
  /** The bank's printed form, to draw the original as it prints; absent for the teacher's own questions. */
  item?: PastPaperItem;
  card: ConceptCard;
  cardState: CardState;
  twin: TwinSlot;
}

export interface TwinSlot {
  state: 'idle' | 'waiting' | 'writing' | 'done' | 'failed';
  draft?: StudioDraft;
  request?: StudioRequest;
  findings: Finding[];
  verdict?: TwinVerdict;
  /** Why the last try failed: the AI's error, or no key point to write to. */
  error?: AiErrorInfo | 'noKeyPoint';
  /** Twins written for this question before (Another): the next one differs from these. */
  earlier: StudioDraft[];
  decision: Decision;
}

export interface TwinSetOptions {
  language: LanguageMode;
  diagrams: boolean;
  traps: boolean;
  writeAtOnce: boolean;
}

export interface TwinSetState {
  step: TwinStep;
  entries: TwinEntry[];
  options: TwinSetOptions;
  /** The new worksheet's name ('' = the screen's default). */
  name: string;
  busy?: 'cards' | 'twins';
  /** Credits DSEcon Mentor charged for this set, from its receipts (an own key: 0). */
  spent: number;
  /** The provider could not be reached or set up: shown on the step, not per question. */
  error?: AiErrorInfo;
  add(source: SourceQuestion, keyPoint?: string, item?: PastPaperItem): 'added' | 'already' | 'full';
  has(id: string): boolean;
  remove(id: string): void;
  move(id: string, by: -1 | 1): void;
  clear(): void;
  setOptions(patch: Partial<TwinSetOptions>): void;
  setName(name: string): void;
  editCard(id: string, patch: Partial<Pick<ConceptCard, 'concept' | 'note' | 'keyPoint' | 'traps'>>): void;
  goTo(step: TwinStep): void;
  /** To Set up: reads the cards not read yet; writes straight away when the teacher asked for that. */
  setUp(): Promise<void>;
  /** Writes every twin not written yet (or failed), two at a time. */
  write(): Promise<void>;
  /** One more twin of one question, different from the ones before. */
  another(id: string): Promise<void>;
  decide(id: string, decision: Decision): void;
  /** Reads one question's card again (the AI gave none, or the teacher wants a fresh one). */
  readAgain(id: string): Promise<void>;
  dismissError(): void;
  stop(): void;
  /** The accepted twins, in the set's order, as the studio's tray takes them. */
  accepted(): SheetDraft[];
}

export type TwinEnv = Pick<StudioEnv, 'resolve' | 'figures'>;

const idleSlot = (): TwinSlot => ({ state: 'idle', findings: [], earlier: [], decision: 'open' });

/** `language`: the paper language a new set starts in, read when the set starts (Settings → Language → Papers). */
export function createTwinStore(env: TwinEnv, language: () => LanguageMode = () => 'en'): UseBoundStore<StoreApi<TwinSetState>> {
  let abort: AbortController | undefined;
  return create<TwinSetState>((set, get) => {
    const editEntry = (id: string, fn: (e: TwinEntry) => TwinEntry) => set((s) => ({ entries: s.entries.map((e) => (e.original.id === id ? fn(e) : e)) }));
    const editSlot = (id: string, fn: (t: TwinSlot) => TwinSlot) => editEntry(id, (e) => ({ ...e, twin: fn(e.twin) }));
    const twinOptions = (): TwinOptions => ({ sides: sidesOf(get().options.language), diagrams: get().options.diagrams, traps: get().options.traps });

    /** The provider, with each call's charge counted; the error lands on the set. */
    const resolve = async (signal: AbortSignal): Promise<StudioDeps | undefined> => {
      const resolved = await env.resolve();
      if (signal.aborted) return undefined;
      if (!resolved.ok) {
        set({ error: resolved.error });
        return undefined;
      }
      const client = spentClient(resolved.deps.client, (credits) => set((s) => ({ spent: s.spent + credits })));
      return { ...resolved.deps, client };
    };

    const startRun = (busy: 'cards' | 'twins'): AbortSignal | undefined => {
      if (get().busy) return undefined;
      abort = new AbortController();
      set({ busy, error: undefined });
      return abort.signal;
    };
    const endRun = () => {
      abort = undefined;
      set({ busy: undefined });
    };

    const readMissingCards = async (signal: AbortSignal, deps: StudioDeps): Promise<void> => {
      const unread = get().entries.filter((e) => e.cardState === 'unread');
      if (!unread.length) return;
      for (const e of unread) editEntry(e.original.id, (x) => ({ ...x, cardState: 'reading' }));
      const out = await readCards(
        unread.map((e) => e.original),
        deps,
        signal,
        env.figures ? (list) => env.figures!(list) : undefined,
      );
      for (const r of out.results) {
        // A card the teacher already changed while it was read stays theirs.
        editEntry(r.id, (e) => (e.cardState === 'reading' ? { ...e, card: r.card, cardState: r.read ? 'read' : 'computer' } : e));
      }
      if (out.error && out.error.kind !== 'cancelled') set({ error: out.error });
    };

    const writeOne = async (id: string, deps: StudioDeps, signal: AbortSignal): Promise<void> => {
      const entry = get().entries.find((e) => e.original.id === id);
      if (!entry || signal.aborted) return;
      editSlot(id, (t) => ({ ...t, state: 'writing', error: undefined }));
      const earlier = entry.twin.draft ? [...entry.twin.earlier, entry.twin.draft] : entry.twin.earlier;
      try {
        const out = await writeTwin(entry.original, entry.card, twinOptions(), deps, env, { signal }, earlier);
        if (out.ok) {
          editSlot(id, () => ({ state: 'done', draft: out.draft, request: out.request, findings: out.findings, verdict: out.verdict, earlier, decision: 'open' }));
        } else {
          editSlot(id, (t) => ({ ...t, state: 'failed', error: out.reason === 'noKeyPoint' ? 'noKeyPoint' : out.error }));
        }
      } catch {
        editSlot(id, (t) => ({ ...t, state: 'failed', error: undefined }));
      }
    };

    return {
      step: 'pick',
      entries: [],
      options: { language: language(), ...readTwinSettings() },
      name: '',
      spent: 0,

      add(source, keyPoint, item) {
        const id = source.id;
        if (get().entries.some((e) => e.original.id === id)) return 'already';
        if (get().entries.length >= MAX_SET) return 'full';
        const original: TwinOriginal = { id, source, ...(keyPoint ? { keyPoint } : {}) };
        // A new set starts in the paper language as Settings has it now.
        if (get().entries.length === 0) set((s) => ({ options: { ...s.options, language: language() } }));
        set((s) => ({ entries: [...s.entries, { original, ...(item ? { item } : {}), card: computerCard(original), cardState: 'unread', twin: idleSlot() }] }));
        return 'added';
      },
      has: (id) => get().entries.some((e) => e.original.id === id),
      remove(id) {
        if (get().busy) return;
        set((s) => ({ entries: s.entries.filter((e) => e.original.id !== id) }));
      },
      move(id, by) {
        const list = [...get().entries];
        const at = list.findIndex((e) => e.original.id === id);
        const to = at + by;
        if (at < 0 || to < 0 || to >= list.length) return;
        [list[at], list[to]] = [list[to], list[at]];
        set({ entries: list });
      },
      clear() {
        abort?.abort();
        abort = undefined;
        set({ step: 'pick', entries: [], name: '', busy: undefined, spent: 0, error: undefined });
      },
      setOptions(patch) {
        const { language: _language, ...kept } = patch;
        void _language;
        if (Object.keys(kept).length) writeTwinSettings(kept);
        set((s) => ({ options: { ...s.options, ...patch } }));
      },
      setName: (name) => set({ name }),
      editCard(id, patch) {
        // A teacher's change is theirs: a read still running never overwrites it.
        editEntry(id, (e) => ({ ...e, card: { ...e.card, ...patch }, cardState: e.cardState === 'reading' || e.cardState === 'unread' ? 'computer' : e.cardState }));
      },
      goTo(step) {
        if (get().busy && step !== 'review') return;
        if (step !== 'pick' && get().entries.length === 0) return;
        set({ step });
      },

      async setUp() {
        if (get().entries.length === 0) return;
        set({ step: 'setup' });
        if (!get().entries.some((e) => e.cardState === 'unread')) {
          if (get().options.writeAtOnce) await get().write();
          return;
        }
        const signal = startRun('cards');
        if (!signal) return;
        try {
          const deps = await resolve(signal);
          if (!deps) return;
          await readMissingCards(signal, deps);
        } finally {
          endRun();
        }
        if (get().options.writeAtOnce && !get().error && get().step === 'setup') await get().write();
      },

      async write() {
        const todo = get().entries.filter((e) => e.twin.state === 'idle' || e.twin.state === 'failed').map((e) => e.original.id);
        set({ step: 'review' });
        if (!todo.length) return;
        const signal = startRun('twins');
        if (!signal) return;
        try {
          const deps = await resolve(signal);
          if (!deps) return;
          // Cards first: a question picked after Set up was left unread.
          await readMissingCards(signal, deps);
          for (const id of todo) editSlot(id, (t) => ({ ...t, state: 'waiting', error: undefined }));
          await inTurn(todo, TWIN_PARALLEL, signal, (id) => writeOne(id, deps, signal));
        } finally {
          // Stopped: the ones not started go back to idle, ready for the next Write.
          for (const e of get().entries) if (e.twin.state === 'waiting' || e.twin.state === 'writing') editSlot(e.original.id, (t) => ({ ...t, state: t.draft ? 'done' : 'idle' }));
          endRun();
        }
      },

      async another(id) {
        const signal = startRun('twins');
        if (!signal) return;
        try {
          const deps = await resolve(signal);
          if (!deps) return;
          await writeOne(id, deps, signal);
        } finally {
          editSlot(id, (t) => (t.state === 'writing' ? { ...t, state: t.draft ? 'done' : 'idle' } : t));
          endRun();
        }
      },

      decide(id, decision) {
        editSlot(id, (t) => (t.state === 'done' ? { ...t, decision } : t));
      },
      async readAgain(id) {
        if (get().busy) return;
        editEntry(id, (e) => ({ ...e, card: { ...computerCard(e.original), note: e.card.note }, cardState: 'unread' }));
        const signal = startRun('cards');
        if (!signal) return;
        try {
          const deps = await resolve(signal);
          if (!deps) return;
          await readMissingCards(signal, deps);
        } finally {
          endRun();
        }
      },
      dismissError: () => set({ error: undefined }),
      stop() {
        abort?.abort();
      },
      accepted() {
        return get().entries.flatMap((e) => (e.twin.decision === 'accepted' && e.twin.draft && e.twin.request ? [{ draft: e.twin.draft, request: e.twin.request }] : []));
      },
    };
  });
}
