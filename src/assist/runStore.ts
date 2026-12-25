import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { isAiError, type AiErrorInfo } from '@/ai/types';
import { genericError } from './fillRules';
import { keepCoverageReport } from '@/store/coverageReports';
import { useWorksheetStore } from '@/store/worksheetStore';
import { useAiMenu } from './menuStore';
import { paperSetFor } from './paperSetSource';
import { isPaused } from './paused';
import { verbById } from './registry';
import { scopeFromSelection, scopeLabel } from './scope';
import type { Question, Worksheet } from '@/model/types';
import type { ReviewItem, VerbContext, VerbOutcome } from './types';

export type ReviewOutcome = Extract<VerbOutcome, { kind: 'inserted' | 'findings' | 'nothing' | 'report' }>;
type ItemOutcome = Extract<ReviewOutcome, { kind: 'inserted' | 'findings' }>;

/** An outcome with review cards (a report and "nothing" have none). */
export const hasItems = (outcome: ReviewOutcome): outcome is ItemOutcome =>
  outcome.kind === 'inserted' || outcome.kind === 'findings';

export type AiRunPhase =
  | { kind: 'idle' }
  | { kind: 'running'; verbId: string; label: string; done: number; total: number }
  /**
   * `runId` names the run: a card's action replaces `outcome`, never the run. `spent`: the
   * credits its requests were charged (`VerbIO.spent`, k-0907), absent when none were.
   */
  | { kind: 'review'; verbId: string; runId: number; outcome: ReviewOutcome; index: number; spent?: number }
  | { kind: 'error'; verbId: string; error: AiErrorInfo };

export interface AiRunState {
  phase: AiRunPhase;
  /** Builds the context from the worksheet store and the menu's scope (else the selection),
   *  closes the menu and runs. Refused for a paused verb, while read-only or while another
   *  run is going. `scope` wins over both: a quick button in the ✦ Write chat runs on the
   *  chat's question(s) (k-0827 step 5). */
  startVerb(verbId: string, input?: string, scope?: VerbContext['scope']): Promise<void>;
  /** Aborts; a verb returns what already finished (inserted) on abort. */
  stop(): void;
  next(): void;
  prev(): void;
  /** Review: jump to item `index` (a click on its highlight, a tone chip). */
  goTo(index: number): void;
  /** Runs item `index`'s card action, marks it resolved and re-reads the bar (`refresh`). */
  act(index: number): void;
  /** Leaves review or error; the inserted text stays. */
  dismiss(): void;
  /** Reverts the run's one commit (when still live) and goes idle. */
  undoAll(): void;
  /** Runs the last verb again over the same scope (the error bar's Retry). */
  retry(): void;
}

export { genericError } from './fillRules';

let controller: AbortController | null = null;
let runs = 0;
/** The last run's verb, scope and input, for Retry. */
let last: { verbId: string; input?: string; scope: VerbContext['scope']; scopeLabel: string } | null = null;

/** The context a verb runs in. A given scope wins, then the menu's; else the editor's selection. */
export function buildVerbContext(given?: VerbContext['scope']): VerbContext {
  const ws = useWorksheetStore.getState();
  const open = given ? undefined : useAiMenu.getState().open;
  const scope = given ?? open?.scope ?? scopeFromSelection(ws);
  return {
    worksheet: ws.worksheet,
    mode: ws.mode,
    scope,
    scopeLabel: open?.scopeLabel ?? scopeLabel(ws.worksheet, scope),
    ...withPaperSet(ws.worksheet),
  };
}

/** `{ paperSet }` when the open paper's set is read, else nothing (the key stays absent). */
function withPaperSet(worksheet: VerbContext['worksheet']): Pick<VerbContext, 'paperSet'> {
  const paperSet = paperSetFor(worksheet);
  return paperSet ? { paperSet } : {};
}

function applyView(outcome: Extract<VerbOutcome, { kind: 'inserted' | 'findings' }>): void {
  const store = useWorksheetStore.getState();
  const { language, version } = store.mode;
  if (outcome.kind === 'inserted' && outcome.showSide && language !== 'bilingual' && language !== outcome.showSide) {
    store.setMode({ language: outcome.showSide });
  }
  if (outcome.showTeacher && version !== 'teacher') store.setMode({ version: 'teacher' });
}

/** Set by `retry` for the one `startVerb` it calls. */
let retrying: VerbContext | null = null;

/**
 * What each accepted card wrote (k-0809): the document right after its one commit, so an Undo
 * of it (that state in `future`) opens the suggestion again and a Redo closes it; and, per
 * question, every version of it this review's own cards made, so a change by anything else
 * (another AI tool, typing) fades the accepted mark. Belongs to the review in `phase`: cleared
 * whenever it ends or a new run starts.
 */
interface Accepted {
  after: Worksheet;
  /** Seen in `future`: undone, until it is the document (or in `past`) again. */
  undone: boolean;
}
const accepted = new Map<string, Accepted>();
const ownVersions = new Map<string, Set<Question>>();
/** True while a card's action runs: its own commit is not someone else's change. */
let acting = false;

function forgetAccepted(): void {
  accepted.clear();
  ownVersions.clear();
}

const questionIn = (ws: Worksheet, id: string | undefined): Question | undefined =>
  id === undefined ? undefined : ws.questions.find((q) => q.id === id);

function noteOwnVersion(ws: Worksheet, questionId: string | undefined): void {
  const q = questionIn(ws, questionId);
  if (!q || questionId === undefined) return;
  const seen = ownVersions.get(questionId) ?? new Set<Question>();
  seen.add(q);
  ownVersions.set(questionId, seen);
}

/** The bar after the items changed, re-read from the paper (a findings bar's `refresh`). Only the
 *  fresh `dismissLabel` counts: none means nothing is left, so the bar ends on Done (k-0809). */
function reread(outcome: ItemOutcome, items: ReviewItem[]): ReviewOutcome {
  if (outcome.kind !== 'findings' || !outcome.refresh) return { ...outcome, items };
  const { refresh } = outcome;
  const fresh = refresh();
  return {
    kind: 'findings',
    summary: fresh.summary,
    items,
    refresh,
    ...(fresh.applyAll ? { applyAll: fresh.applyAll } : {}),
    ...(fresh.dismissLabel ? { dismissLabel: fresh.dismissLabel } : {}),
  };
}

/**
 * A change outside history rewrites every snapshot one for one (the origin id stamped at the
 * first save, `forSave`; a report kept with its paper, `adoptSavedElsewhere`): the accepted
 * states move to their rewritten copies, so an Undo after a save is still recognised. A commit
 * (`past` grows), Undo or Redo (lengths move) and a typing run (same `past`) are not rewrites.
 */
type History = { worksheet: Worksheet; past: readonly Worksheet[]; future: readonly Worksheet[] };
function followRewrite(state: History, prev: History): void {
  if (state.past === prev.past || state.past.length !== prev.past.length || state.future.length !== prev.future.length) return;
  const moved = new Map<Worksheet, Worksheet>([[prev.worksheet, state.worksheet]]);
  prev.past.forEach((was, i) => moved.set(was, state.past[i]));
  prev.future.forEach((was, i) => moved.set(was, state.future[i]));
  for (const record of accepted.values()) record.after = moved.get(record.after) ?? record.after;
}

/** Each accepted item as the document now has it: undone (open again), redone, or faded. */
function syncAccepted(item: ReviewItem, ws: Worksheet, past: readonly Worksheet[], future: readonly Worksheet[]): ReviewItem {
  const record = accepted.get(item.id);
  if (!record) return item;
  if (future.includes(record.after)) record.undone = true;
  else if (ws === record.after || past.includes(record.after)) record.undone = false;
  const rest: ReviewItem = { ...item };
  delete rest.resolved;
  delete rest.faded;
  if (record.undone) return rest;
  const q = questionIn(ws, item.questionId);
  const own = item.questionId === undefined || (q !== undefined && ownVersions.get(item.questionId)?.has(q) === true);
  return { ...rest, resolved: true, ...(own ? {} : { faded: true as const }) };
}

const itemCount = (phase: AiRunPhase): number =>
  phase.kind === 'review' && hasItems(phase.outcome) ? phase.outcome.items.length : 0;

export const useAiRun: UseBoundStore<StoreApi<AiRunState>> = create<AiRunState>((set, get) => ({
  phase: { kind: 'idle' },

  startVerb: async (verbId, input, scope) => {
    const again = retrying;
    retrying = null;
    const verb = isPaused(verbId) ? undefined : verbById(verbId);
    if (!verb || controller || get().phase.kind === 'running') return;
    if (useWorksheetStore.getState().readOnly) return;
    const ctx = again ?? buildVerbContext(scope);
    last = { verbId, ...(input !== undefined ? { input } : {}), scope: ctx.scope, scopeLabel: ctx.scopeLabel };
    useAiMenu.getState().close();
    const own = new AbortController();
    controller = own;
    const label = verb.label(ctx);
    set({ phase: { kind: 'running', verbId, label, done: 0, total: 0 } });
    // What this run's requests were charged, even after Stop: the credits are gone either way.
    let spent = 0;
    const io = {
      signal: own.signal,
      progress: (done: number, total: number, progressLabel?: string) => {
        if (controller !== own) return;
        set({ phase: { kind: 'running', verbId, label: progressLabel ?? label, done, total } });
      },
      spent: (credits: number) => {
        if (Number.isFinite(credits) && credits > 0) spent += credits;
      },
    };
    let outcome: VerbOutcome;
    try {
      outcome = await verb.run(ctx, io, input);
    } catch (err) {
      outcome = { kind: 'error', error: isAiError(err) ? err.info : genericError(err) };
    }
    if (controller !== own) return;
    controller = null;
    if (outcome.kind === 'error') {
      set({ phase: { kind: 'error', verbId, error: outcome.error } });
      return;
    }
    if (outcome.kind === 'inserted' || outcome.kind === 'findings') applyView(outcome);
    // A finished coverage check is kept with its paper(s) at once (k-0489 v2), before the
    // report is even read: closing it without downloading loses nothing.
    if (outcome.kind === 'report' && outcome.fresh) void keepCoverageReport(outcome.record);
    runs += 1;
    forgetAccepted();
    set({ phase: { kind: 'review', verbId, runId: runs, outcome, index: 0, ...(spent > 0 ? { spent } : {}) } });
  },

  stop: () => controller?.abort(),

  next: () => {
    const phase = get().phase;
    const count = itemCount(phase);
    if (phase.kind === 'review' && count > 0) set({ phase: { ...phase, index: (phase.index + 1) % count } });
  },

  prev: () => {
    const phase = get().phase;
    const count = itemCount(phase);
    if (phase.kind === 'review' && count > 0) set({ phase: { ...phase, index: (phase.index - 1 + count) % count } });
  },

  goTo: (index) => {
    const phase = get().phase;
    if (phase.kind === 'review' && index >= 0 && index < itemCount(phase)) set({ phase: { ...phase, index } });
  },

  act: (index) => {
    const phase = get().phase;
    if (phase.kind !== 'review' || !hasItems(phase.outcome)) return;
    const item = phase.outcome.items[index];
    if (!item?.action || item.resolved) return;
    const before = useWorksheetStore.getState().worksheet;
    acting = true;
    let ran: boolean | void;
    try {
      ran = item.action.run();
    } finally {
      acting = false;
    }
    if (ran === false) return;
    const now = get().phase;
    if (now.kind !== 'review' || now.runId !== phase.runId || !hasItems(now.outcome)) return;
    const after = useWorksheetStore.getState().worksheet;
    if (after !== before) {
      // The question as it was, and as this card left it, are both this review's own.
      noteOwnVersion(before, item.questionId);
      noteOwnVersion(after, item.questionId);
      accepted.set(item.id, { after, undone: false });
      watchHistory();
    }
    const items = now.outcome.items.map((it, i) => (i === index ? { ...it, resolved: true as const } : it));
    set({ phase: { ...now, outcome: reread(now.outcome, items) } });
  },

  dismiss: () => {
    if (get().phase.kind === 'running') return;
    forgetAccepted();
    set({ phase: { kind: 'idle' } });
  },

  retry: () => {
    if (!last || get().phase.kind === 'running') return;
    const ws = useWorksheetStore.getState();
    retrying = { worksheet: ws.worksheet, mode: ws.mode, scope: last.scope, scopeLabel: last.scopeLabel, ...withPaperSet(ws.worksheet) };
    void get().startVerb(last.verbId, last.input);
  },

  undoAll: () => {
    const phase = get().phase;
    if (phase.kind !== 'review') return;
    if (phase.outcome.kind === 'inserted' && phase.outcome.undo?.live()) phase.outcome.undo.run();
    forgetAccepted();
    set({ phase: { kind: 'idle' } });
  },
}));

/** How long leaving the paper waits for a stopped run to hand in what it already has. */
const SETTLE_CAP_MS = 3000;

/**
 * Leaving the paper (home, the bank, a restart): stop a run that is going, wait for what it had
 * already finished to land in the paper, so the save that follows holds it, then clear the bar.
 * A run that ended after the editor was gone wrote into a copy nobody saved.
 */
export async function settleAiRun(capMs = SETTLE_CAP_MS): Promise<void> {
  if (useAiRun.getState().phase.kind === 'running') {
    let stopWatching: () => void = () => undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ended = new Promise<void>((resolve) => {
      stopWatching = useAiRun.subscribe((state) => {
        if (state.phase.kind !== 'running') resolve();
      });
      timer = setTimeout(resolve, capMs);
    });
    useAiRun.getState().stop();
    await ended;
    clearTimeout(timer);
    stopWatching();
  }
  useAiRun.getState().dismiss();
}

/** Test seam: abandon any run and go idle. */
export function resetAiRunForTest(): void {
  controller?.abort();
  controller = null;
  last = null;
  retrying = null;
  forgetAccepted();
  useAiRun.setState({ phase: { kind: 'idle' } });
}

/**
 * Every edit, Undo and Redo re-reads the accepted cards (k-0809), from the first accepted card on
 * (subscribed then, never at import: tests and the prerender load this module with a stand-in store): an accepted change taken back
 * by Undo is a suggestion again, with its mark and Accept; anything else that changes its
 * question takes its blue mark off, so a mark never stays on text the card did not write.
 */
let watching = false;
function watchHistory(): void {
  if (watching) return;
  watching = true;
  useWorksheetStore.subscribe((state, prev) => {
    if (acting || accepted.size === 0) return;
    if (state.worksheet === prev.worksheet && state.past === prev.past && state.future === prev.future) return;
    followRewrite(state, prev);
    const phase = useAiRun.getState().phase;
    if (phase.kind !== 'review' || !hasItems(phase.outcome)) return;
    const items = phase.outcome.items.map((item) => syncAccepted(item, state.worksheet, state.past, state.future));
    const same = items.every((item, i) => {
      const was = (phase.outcome as ItemOutcome).items[i];
      return item === was || (item.resolved === was.resolved && item.faded === was.faded);
    });
    if (same) return;
    useAiRun.setState({ phase: { ...phase, outcome: reread(phase.outcome, items) } });
  });
}

/**
 * A verb that only opens its own dialog or tab (k-0687: Rewrite question…, Write new
 * questions…) returns `nothing`; its bar line would sit behind the dialog, so it is taken
 * down as soon as the run settles.
 */
export function dismissOpenedBar(verbId: string): void {
  setTimeout(() => {
    const phase = useAiRun.getState().phase;
    if (phase.kind === 'review' && phase.verbId === verbId && phase.outcome.kind === 'nothing') useAiRun.getState().dismiss();
  }, 0);
}
