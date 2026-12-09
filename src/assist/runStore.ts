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
import type { VerbContext, VerbOutcome } from './types';

export type ReviewOutcome = Extract<VerbOutcome, { kind: 'inserted' | 'findings' | 'nothing' | 'report' }>;
type ItemOutcome = Extract<ReviewOutcome, { kind: 'inserted' | 'findings' }>;

/** An outcome with review cards (a report and "nothing" have none). */
export const hasItems = (outcome: ReviewOutcome): outcome is ItemOutcome =>
  outcome.kind === 'inserted' || outcome.kind === 'findings';

export type AiRunPhase =
  | { kind: 'idle' }
  | { kind: 'running'; verbId: string; label: string; done: number; total: number }
  /** `runId` names the run: a card's action replaces `outcome`, never the run. */
  | { kind: 'review'; verbId: string; runId: number; outcome: ReviewOutcome; index: number }
  | { kind: 'error'; verbId: string; error: AiErrorInfo };

export interface AiRunState {
  phase: AiRunPhase;
  /** Builds the context from the worksheet store and the menu's scope (else the selection),
   *  closes the menu and runs. Refused for a paused verb, while read-only or while another
   *  run is going. */
  startVerb(verbId: string, input?: string): Promise<void>;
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

/** The context a verb runs in. The menu's scope wins; else the editor's selection. */
export function buildVerbContext(): VerbContext {
  const ws = useWorksheetStore.getState();
  const open = useAiMenu.getState().open;
  const scope = open?.scope ?? scopeFromSelection(ws);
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

const itemCount = (phase: AiRunPhase): number =>
  phase.kind === 'review' && hasItems(phase.outcome) ? phase.outcome.items.length : 0;

export const useAiRun: UseBoundStore<StoreApi<AiRunState>> = create<AiRunState>((set, get) => ({
  phase: { kind: 'idle' },

  startVerb: async (verbId, input) => {
    const again = retrying;
    retrying = null;
    const verb = isPaused(verbId) ? undefined : verbById(verbId);
    if (!verb || controller || get().phase.kind === 'running') return;
    if (useWorksheetStore.getState().readOnly) return;
    const ctx = again ?? buildVerbContext();
    last = { verbId, ...(input !== undefined ? { input } : {}), scope: ctx.scope, scopeLabel: ctx.scopeLabel };
    useAiMenu.getState().close();
    const own = new AbortController();
    controller = own;
    const label = verb.label(ctx);
    set({ phase: { kind: 'running', verbId, label, done: 0, total: 0 } });
    const io = {
      signal: own.signal,
      progress: (done: number, total: number, progressLabel?: string) => {
        if (controller !== own) return;
        set({ phase: { kind: 'running', verbId, label: progressLabel ?? label, done, total } });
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
    set({ phase: { kind: 'review', verbId, runId: runs, outcome, index: 0 } });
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
    if (item.action.run() === false) return;
    const now = get().phase;
    if (now.kind !== 'review' || now.runId !== phase.runId || !hasItems(now.outcome)) return;
    const items = now.outcome.items.map((it, i) => (i === index ? { ...it, resolved: true as const } : it));
    let outcome: ReviewOutcome = { ...now.outcome, items };
    if (outcome.kind === 'findings' && outcome.refresh) {
      const { refresh } = outcome;
      const fresh = refresh();
      const dismissLabel = fresh.dismissLabel ?? outcome.dismissLabel;
      outcome = {
        kind: 'findings',
        summary: fresh.summary,
        items,
        refresh,
        ...(fresh.applyAll ? { applyAll: fresh.applyAll } : {}),
        ...(dismissLabel ? { dismissLabel } : {}),
      };
    }
    set({ phase: { ...now, outcome } });
  },

  dismiss: () => {
    if (get().phase.kind === 'running') return;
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
    set({ phase: { kind: 'idle' } });
  },
}));

/** Test seam: abandon any run and go idle. */
export function resetAiRunForTest(): void {
  controller?.abort();
  controller = null;
  last = null;
  retrying = null;
  useAiRun.setState({ phase: { kind: 'idle' } });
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
