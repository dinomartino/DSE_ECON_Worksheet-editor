import { create } from 'zustand';
import { aiErrorInfo } from '@/ai/errors';
import type { CreditJob } from '@/ai/credits';
import type { AiErrorInfo } from '@/ai/types';
import { RECREATE_AVAILABLE } from '@/diagramRecreate/available';
import { triageEstimate } from '@/diagramMake/estimate';
import { runJobs, type MakeDeps } from '@/diagramMake/run';
import { sideOf, triageQuestion } from '@/diagramMake/triage';
import type { Proposal, Skip, Triage } from '@/diagramMake/types';
import { needsBase, writeProposal } from '@/diagramMake/write';
import { newId } from '@/model/factories';
import type { Side } from '@/model/textSlots';
import type { LanguageMode, Worksheet } from '@/model/types';
import { studioTrialOn } from '@/questionStudio/trial';
import { readAiStatus } from '@/settings/aiSettings';
import { useWorksheetStore } from '@/store/worksheetStore';
import { pagePictureOf } from '@/components/diagramRecreate/pagePictures';

/**
 * ✦ Make diagrams for this question (k-0764): the one run at a time, its proposals, and Accept.
 * Every Accept is one commit (one ⌘Z); a drawing that goes on an earlier proposal is accepted
 * with it, and discarded with it. Develop builds with the Question studio on only (as Recreate
 * and Draw from the answer): the doors check `makeOn()`.
 */

/** Where the doors show: Recreate's flag (develop builds) and the Question studio switch. */
export const makeOn = (): boolean => RECREATE_AVAILABLE && studioTrialOn();

export type MakeState =
  | { phase: 'idle' }
  | {
      phase: 'run';
      questionId: string;
      questionNo: number;
      running: boolean;
      proposals: Proposal[];
      skips: Skip[];
      /** The error that stopped the run (no credits, no key); Continue runs what is left. */
      fatal?: AiErrorInfo;
      job: CreditJob | null;
      /** Proposals whose Accept was refused: the paper changed under them. */
      stale: string[];
    };

/** What the store needs from the app: the AI client (the studio's door, `createRunDeps`). Swapped in tests. */
export interface MakeEnv {
  resolve(): Promise<{ ok: true; deps: MakeDeps } | { ok: false; error: AiErrorInfo }>;
}

export const liveMakeEnv: MakeEnv = {
  async resolve() {
    const provider = readAiStatus().provider;
    try {
      const { createRunDeps } = await import('@/translate/deps');
      const resolved = await createRunDeps({ glossary: false });
      if (!resolved.ok) return { ok: false, error: aiErrorInfo('notConfigured', resolved.provider) };
      return { ok: true, deps: { client: resolved.deps.client, preset: resolved.deps.preset, page: (key) => pagePictureOf(key) } };
    } catch {
      return { ok: false, error: aiErrorInfo('notConfigured', provider) };
    }
  },
};

let env: MakeEnv = liveMakeEnv;
/** Test seam. */
export function setMakeEnv(next: MakeEnv | null): void {
  env = next ?? liveMakeEnv;
}

export const sidesOf = (language: LanguageMode): Side[] => (language === 'zh' ? ['zh'] : language === 'en' ? ['en'] : ['en', 'zh']);

const paper = () => {
  const s = useWorksheetStore.getState();
  return { worksheet: s.worksheet, sides: sidesOf(s.mode.language), readOnly: s.readOnly };
};

/** The reading and the estimate for one question, for the doors (menu count, ⌘K). */
export function triageFor(worksheet: Worksheet, questionId: string, language: LanguageMode): { triage: Triage; job: CreditJob | null } | null {
  const sides = sidesOf(language);
  const triage = triageQuestion(worksheet, questionId, sides);
  return triage ? { triage, job: triageEstimate(worksheet, triage, sides) } : null;
}

interface Store {
  state: MakeState;
  /** "Accept and edit": the diagram editor opens this block (EditorApp). */
  openCanvas: { blockId: string } | null;
  start(questionId: string): void;
  /** Ends the run after the call in progress; finished proposals stay. */
  stop(): void;
  /** Runs what a stop or an error left (never a finished or accepted job). */
  continueRun(): void;
  accept(jobId: string, edit?: boolean): void;
  /** Every proposal with no problem (and whose base has none), in one commit. */
  acceptAll(): void;
  discard(jobId: string): void;
  close(): void;
  canvasOpened(): void;
}

let controller: AbortController | null = null;
let runWorksheetId: string | null = null;

const open = (p: Proposal) => p.state === 'ready';
const clean = (p: Proposal) => open(p) && p.status === 'ok';

export const useMakeDiagrams = create<Store>((set, get) => {
  const patch = (fn: (s: Extract<MakeState, { phase: 'run' }>) => Partial<Extract<MakeState, { phase: 'run' }>>) => {
    const state = get().state;
    if (state.phase === 'run') set({ state: { ...state, ...fn(state) } });
  };

  async function run(questionId: string, only?: Set<string>): Promise<void> {
    const { worksheet, sides, readOnly } = paper();
    if (readOnly) return;
    const triage = triageQuestion(worksheet, questionId, sides);
    if (!triage) return set({ state: { phase: 'idle' } });
    const before = get().state;
    const prior = before.phase === 'run' && before.questionId === questionId ? before.proposals : [];
    const todo: Triage = only ? { ...triage, jobs: triage.jobs.filter((j) => only.has(j.id)) } : triage;
    controller?.abort();
    const own = new AbortController();
    controller = own;
    runWorksheetId = worksheet.id;
    const keep = prior.filter((p) => !todo.jobs.some((j) => j.id === p.job.id));
    const fresh: Proposal[] = todo.jobs.map((job) => ({ job, state: 'waiting', findings: [] }));
    set({
      state: {
        phase: 'run',
        questionId,
        questionNo: triage.questionNo,
        running: todo.jobs.length > 0,
        proposals: order(triage, [...keep, ...fresh]),
        skips: triage.skips,
        job: triageEstimate(worksheet, todo, sides),
        stale: before.phase === 'run' && before.questionId === questionId ? before.stale : [],
      },
    });
    if (!todo.jobs.length) return;
    const resolved = await env.resolve();
    if (own.signal.aborted || controller !== own) return;
    if (!resolved.ok) {
      const error = resolved.error;
      return patch((s) => ({ running: false, fatal: error, proposals: s.proposals.map((p) => (p.state === 'waiting' ? { ...p, state: 'notRun' as const } : p)) }));
    }
    const update = (p: Proposal) => {
      if (controller !== own) return;
      patch((s) => ({ proposals: s.proposals.map((x) => (x.job.id === p.job.id ? p : x)) }));
    };
    const result = await runJobs(worksheet, todo, sides, resolved.deps, own.signal, update, keep);
    if (controller !== own) return;
    controller = null;
    patch(() => ({ running: false, ...(result.fatal ? { fatal: result.fatal } : { fatal: undefined }) }));
  }

  /** Writes these proposals (bases first) in one commit; refused whole when any write is stale. */
  function write(ids: string[], editId?: string): void {
    const state = get().state;
    if (state.phase !== 'run') return;
    const store = useWorksheetStore.getState();
    if (store.readOnly || store.worksheet.id !== runWorksheetId) return;
    const side = sideOf(paper().sides);
    const byId = new Map(state.proposals.map((p) => [p.job.id, p]));
    // A drawing on an earlier proposal brings it along when it is not in the paper yet.
    const wanted = new Set(ids);
    for (const id of ids) {
      const base = byId.get(id)?.dependsOn;
      if (base && byId.get(base)?.state === 'ready') wanted.add(base);
    }
    const list = state.proposals.filter((p) => wanted.has(p.job.id) && open(p));
    const copyIds = new Map(list.map((p) => [p.job.id, newId()]));
    const apply = (worksheet: Worksheet): { worksheet: Worksheet; blocks: Map<string, string> } | { stale: string[] } => {
      let ws = worksheet;
      const blocks = new Map<string, string>();
      const staleIds: string[] = [];
      for (const p of list) {
        const base = needsBase(p.write) ? byId.get(p.write.baseJobId) : undefined;
        const done = writeProposal(ws, p, side, base, copyIds.get(p.job.id));
        if ('stale' in done) staleIds.push(p.job.id);
        else {
          ws = done.worksheet;
          blocks.set(p.job.id, done.blockId);
        }
      }
      return staleIds.length ? { stale: staleIds } : { worksheet: ws, blocks };
    };
    const check = apply(store.worksheet);
    if ('stale' in check) return patch((s) => ({ stale: [...new Set([...s.stale, ...check.stale])] }));
    // One commit = one undo step.
    store.commit((draft) => {
      const done = apply(draft);
      return 'worksheet' in done ? done.worksheet : draft;
    });
    const accepted = new Set(list.map((p) => p.job.id));
    patch((s) => ({ proposals: s.proposals.map((p) => (accepted.has(p.job.id) ? { ...p, state: 'accepted' as const } : p)) }));
    const editBlock = editId ? check.blocks.get(editId) : undefined;
    if (editBlock) set({ openCanvas: { blockId: editBlock } });
  }

  return {
    state: { phase: 'idle' },
    openCanvas: null,

    start(questionId) {
      if (paper().readOnly) return;
      void run(questionId);
    },

    stop() {
      controller?.abort();
    },

    continueRun() {
      const state = get().state;
      if (state.phase !== 'run' || state.running) return;
      const left = state.proposals.filter((p) => p.state === 'notRun' || p.state === 'error').map((p) => p.job.id);
      if (left.length) void run(state.questionId, new Set(left));
    },

    accept(jobId, edit = false) {
      const state = get().state;
      if (state.phase !== 'run') return;
      const p = state.proposals.find((x) => x.job.id === jobId);
      if (!p || !open(p)) return;
      write([jobId], edit ? jobId : undefined);
    },

    acceptAll() {
      const state = get().state;
      if (state.phase !== 'run') return;
      const byId = new Map(state.proposals.map((p) => [p.job.id, p]));
      const ids = state.proposals
        .filter((p) => clean(p) && (!p.dependsOn || clean(byId.get(p.dependsOn)!) || byId.get(p.dependsOn)?.state === 'accepted'))
        .map((p) => p.job.id);
      if (ids.length) write(ids);
    },

    discard(jobId) {
      patch((s) => {
        // A drawing on this proposal goes with it.
        const gone = new Set([jobId, ...s.proposals.filter((p) => p.dependsOn === jobId && p.state !== 'accepted').map((p) => p.job.id)]);
        return { proposals: s.proposals.map((p) => (gone.has(p.job.id) && p.state !== 'accepted' ? { ...p, state: 'discarded' as const } : p)) };
      });
    },

    close() {
      controller?.abort();
      controller = null;
      set({ state: { phase: 'idle' } });
    },

    canvasOpened() {
      set({ openCanvas: null });
    },
  };
});

/** Proposals in the triage's order of work (a continued run keeps its finished ones in place). */
function order(triage: Triage, proposals: Proposal[]): Proposal[] {
  const rank = new Map(triage.jobs.map((j, i) => [j.id, i]));
  return [...proposals].sort((a, b) => (rank.get(a.job.id) ?? 0) - (rank.get(b.job.id) ?? 0));
}
